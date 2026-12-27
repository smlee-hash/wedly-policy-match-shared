/**
 * 단계를 저장한 뒤의 고객사 연락 상태(NO.1092).
 * 오늘 기록을 통째로 다시 읽어 셈한다 — 같은 날 여러 건을 저장하거나 되돌려도 같은 값이 나온다.
 */
import { isOpenOn, isPostponed, pickPolicies } from "../policy-deadline/daily-plan";
import { deadlineReadSource, type DeadlineDb } from "../policy-deadline/db";
import { EMPTY_GUIDE_STATE, planPolicyOf, type GuideMatch, type GuideState } from "../policy-deadline/guide-day";
import { guideSource, writeGuideState, type GuideReadDb, type GuideWriteDb } from "../policy-deadline/guide-db";
import { keysOf, loadGuideCompanies } from "../policy-deadline/guide-load";
import { listedBucketKeys } from "../policy-deadline/guide-read";
import { guideStageSource, type GuideStageReadDb } from "../policy-deadline/guide-stage";
import type { GuideStateKey } from "../policy-deadline/guide-types";
import { kstDateKey } from "../policy-deadline/kst";
import { journeyOwnerName } from "../policy-deadline/owner-name";
import { readTierConfigRaw } from "../policy-deadline/store";
import type { JourneyContext } from "./action-types";
import { beforeOf, doneOn, liveEvents, movesOf, savedAlongOf, type LoggedEvent } from "./event-log";
import { fieldsFrom, type JourneyFields } from "./fields";
import { openPlaceOf } from "./rules";

export interface LockedCompany {
  /** 저장하기 전 연락 상태. 통화에서 읽은 약속은 합치지 않았다. */
  stored: GuideState;
  version: number;
  staleKeys: GuideStateKey[];
}

export type CompanyDb = GuideReadDb &
  GuideWriteDb &
  GuideStageReadDb &
  DeadlineDb & {
    policyGuideCompany: {
      createMany(args: { data: Array<GuideStateKey & { version: 1; updatedBy: string }>; skipDuplicates: true }): PromiseLike<unknown>;
      updateMany(args: { where: GuideStateKey; data: { version: { increment: 0 } } }): PromiseLike<unknown>;
    };
    consultingPolicyJourneyEvent: {
      findMany(args: {
        where: { customerKey: { in: string[] }; at: { gte: Date } };
        orderBy: Array<{ at: "asc" } | { seq: "asc" }>;
      }): PromiseLike<LoggedEvent[]>;
    };
  };

/** 고객사 줄을 잠그고 다시 셈하는 데 쓰는 것. */
export type CompanyContext = Pick<JourneyContext, "customer" | "actor" | "now">;

const sourceOf = (tx: CompanyDb, ctx: CompanyContext) =>
  guideSource(tx, {
    read: deadlineReadSource(tx, { tierConfig: () => readTierConfigRaw(tx) }),
    stages: guideStageSource(tx),
    // 연락 상태만 다시 셈한다 — 담당의 계정은 보지 않는다.
    appAccounts: async () => [],
    today: () => kstDateKey(ctx.now),
  });

const companyKeyOf = ({ customer: { customerKey, companyName } }: CompanyContext): GuideStateKey => ({
  customerKey,
  ownerName: journeyOwnerName(customerKey, companyName),
});

export async function lockCompany(tx: CompanyDb, ctx: CompanyContext): Promise<LockedCompany> {
  const key = companyKeyOf(ctx);
  // 판을 1 로 만든다. 0 이면 `writeGuideState` 가 줄이 없는 것으로 보고 다시 만들려다 부딪힌다.
  await tx.policyGuideCompany.createMany({ data: [{ ...key, version: 1, updatedBy: ctx.actor.name }], skipDuplicates: true });
  // 값을 바꾸지 않는 쓰기로 거래가 끝날 때까지 줄을 잡는다.
  await tx.policyGuideCompany.updateMany({ where: key, data: { version: { increment: 0 } } });
  const [{ state, stored = state, version, staleKeys }] = await sourceOf(tx, ctx).states([ctx.customer]);
  return { stored, version, staleKeys };
}

interface CompanyFacts {
  today: string;
  /** 오늘 첫 기록 앞의 값. */
  before: GuideState;
  /** 고객과 잡은 날. 정책의 「다시 볼 날」에서 온 날은 아니다. */
  agreed: string | null;
  /** 오늘 남아 있는 연락 기록 — 안내 · 고객 답 · 안 받음. */
  contacts: readonly string[];
  /** 열린 건의 「다시 볼 날」. */
  followUps: readonly string[];
  /** 오늘 보인 건 가운데 저장하지 않은 것이 있다. */
  unsaved: boolean;
}

export function companyAfter({ today, before, agreed, contacts, followUps, unsaved }: CompanyFacts): GuideState {
  const reached = contacts.some((action) => action !== "missed");
  const missedOnly = !reached && contacts.length > 0;
  const finished = reached && !unsaved;
  // 정책의 날은 할 일마다 따로 뜨지만, 고객과 잡은 날은 이 칸에만 있다. 연락한 뒤에만 지운다.
  const kept = agreed !== null && (agreed > today || contacts.length === 0) ? agreed : null;
  return {
    nextContact: kept ?? [...followUps].sort()[0] ?? null,
    lastContact: contacts.length > 0 ? today : before.lastContact,
    guidedOn: finished ? today : before.guidedOn,
    openSince: finished || missedOnly ? null : reached ? (before.openSince ?? today) : before.openSince,
    missed: reached ? 0 : missedOnly && before.lastContact !== today ? before.missed + 1 : before.missed,
  };
}

const CONTACTS = new Set(["guide", "decide", "missed"]);
const STATE_FIELDS = Object.keys(EMPTY_GUIDE_STATE) as (keyof GuideState)[];

const dayOf = (event: LoggedEvent): string => kstDateKey(event.at);

const contactsOf = (events: readonly LoggedEvent[]): LoggedEvent[] =>
  events.filter((event) => CONTACTS.has(event.action) && !event.via.startsWith("auto-"));

/** 그날 일을 마친 정책. */
function savedKeys(events: readonly LoggedEvent[], day: string): Set<string> {
  const byPolicy = new Map<string, LoggedEvent[]>();
  for (const event of events) byPolicy.set(event.bucketKey, [...(byPolicy.get(event.bucketKey) ?? []), event]);
  return new Set([...byPolicy].filter(([, own]) => doneOn(movesOf(own), day)).map(([bucketKey]) => bucketKey));
}

/** 그날 목록에 없는 고객사는 저장한 건을 그날 저장하기 앞의 단계로 두고 고른다 — 그래야 처음 보인 건이 그대로다. */
function pickedKeys(matches: readonly GuideMatch[], events: readonly LoggedEvent[], day: string): string[] {
  const first = new Map<string, LoggedEvent>();
  for (const event of events) if (!first.has(event.bucketKey)) first.set(event.bucketKey, event);
  const policies = matches.map((match) => {
    const event = first.get(match.bucket.bucketKey);
    const before = event && beforeOf(event);
    return planPolicyOf(before ? { ...match, stage: fieldsFrom(before), inProgress: false, dismissed: false } : match);
  });
  return pickPolicies(policies, day).map((policy) => policy.bucketKey);
}

/** 열린 건의 「다시 볼 날」. */
const followUpOf = (row: Pick<JourneyFields, "followUpAt"> & NonNullable<Parameters<typeof openPlaceOf>[0]>): string[] => (row.followUpAt && openPlaceOf(row) !== null ? [kstDateKey(row.followUpAt)] : []);

/**
 * 고객과 잡은 날 — 지금 값부터 저장마다 남긴 앞 값을 거슬러 올라가, 정책의 「다시 볼 날」에서 온 날과
 * 되돌린 저장이 바꾼 값을 뺀 첫 날. `live` 는 `events` 가운데 되돌리지 않은 것이다.
 */
function agreedDay(stored: string | null, events: readonly LoggedEvent[], live: readonly LoggedEvent[], policyDays: readonly string[]): string | null {
  const saves = events.flatMap((event) => {
    const along = savedAlongOf(event);
    return along?.company ? [{ event, day: along.company.nextContact, agreed: along.agreed }] : [];
  });
  const line = [...saves.map(({ day }) => ({ day, skip: false })), { day: stored, skip: false }];
  for (const at of line) at.skip = at.day !== null && policyDays.includes(at.day);

  saves.forEach(({ event: undo }, undoneAt) => {
    const from = undo.action === "undo" ? saves.findIndex(({ event }) => event.id === undo.refId) : -1;
    const gone = saves[from];
    // 여러 정책을 함께 저장했으면 하나라도 남아 있는 동안은 그 저장이 적은 날을 지킨다.
    if (!gone || live.some((event) => event.at.getTime() === gone.event.at.getTime())) return;
    const end = undoneAt === saves.length - 1 ? line.length : undoneAt + 1;
    // 그 사이에 다른 화면에서 새로 잡은 날은 남긴다.
    for (const at of line.slice(from + 1, end)) at.skip ||= at.day === null || at.day === gone.agreed;
  });

  const found = line.findLastIndex(({ skip }) => !skip);
  const day = line[found]?.day ?? null;
  const next = saves[found];
  // 앞날의 값을 되살릴 때, 잡은 날이 되어 이미 연락했으면 끝난 약속이다.
  const met = day !== null && next !== undefined && contactsOf(live).some((event) => event.at >= next.event.at && dayOf(event) >= day);
  return met ? null : day;
}

/** 돌려주는 값은 다시 셈한 고객사 줄. `was` 는 저장하기 전의 단계 줄이다. */
export async function settleCompany(tx: CompanyDb, company: LockedCompany, was: JourneyFields | null, ctx: CompanyContext): Promise<LockedCompany> {
  const { customer } = ctx;
  const today = kstDateKey(ctx.now);
  const source = sourceOf(tx, ctx);
  const eventsSince = (since: Date) =>
    tx.consultingPolicyJourneyEvent.findMany({
      where: { customerKey: { in: keysOf(customer) }, at: { gte: since } },
      orderBy: [{ at: "asc" }, { seq: "asc" }],
    });
  const [[{ company: guide, stages }], todays] = await Promise.all([
    loadGuideCompanies([customer], source),
    eventsSince(new Date(`${today}T00:00:00+09:00`)),
  ]);
  const rows = [...stages.values()];
  // 전화번호 열쇠는 다른 업체도 같이 써서, 이 업체 단계 줄의 기록만 남긴다.
  const own = new Set(rows.map((row) => row.id));
  const isOwn = (event: LoggedEvent) => own.has(event.journeyId);
  const logged = todays.filter(isOwn);
  const events = await withUndoneDays(logged, async () => (await eventsSince(new Date(0))).filter(isOwn));
  const live = liveEvents(events);

  const policies = new Map(guide.matches.map((match) => [match.bucket.bucketKey, planPolicyOf(match)]));
  const days = [...new Set([...events.map(dayOf), today])];
  const shown = new Map(
    await Promise.all(
      days.map(async (day) => {
        const listed = listedBucketKeys(await source.days(day), customer);
        return [day, listed ?? pickedKeys(guide.matches, events.filter((event) => dayOf(event) >= day), day)] as const;
      }),
    ),
  );
  const factsOn = (day: string, kept: readonly LoggedEvent[]) => {
    const own = kept.filter((event) => dayOf(event) === day);
    const saved = savedKeys(own, day);
    return {
      today: day,
      contacts: contactsOf(own).map((event) => event.action),
      unsaved: (shown.get(day) ?? []).some((bucketKey) => {
        const policy = policies.get(bucketKey);
        return policy !== undefined && !saved.has(bucketKey) && policy.state !== "closed" && isOpenOn(policy, day) && !isPostponed(policy, day);
      }),
    };
  };

  const followUps = rows.flatMap(followUpOf);
  const earlier = [was, ...events.map((event) => fieldsFrom(beforeOf(event) ?? {}))].flatMap((fields) => (fields ? followUpOf(fields) : []));
  const morning = firstCompany(logged) ?? company.stored;
  const stored = companyAfter({
    ...factsOn(today, live),
    before: withoutUndone(morning, events, live, days.filter((day) => day < today), factsOn),
    agreed: agreedDay(company.stored.nextContact, events, live, [...followUps, ...earlier]),
    followUps,
  });
  if (STATE_FIELDS.every((field) => stored[field] === company.stored[field])) return company;
  await writeGuideState(tx, { ...companyKeyOf(ctx), staleKeys: company.staleKeys, version: company.version, state: stored, updatedBy: ctx.actor.name });
  return { stored, version: company.version + 1, staleKeys: [] };
}

const firstCompany = (events: readonly LoggedEvent[]): GuideState | undefined =>
  events.map(savedAlongOf).find((along) => along?.company)?.company;

/** 오늘 기록. 앞날의 저장을 오늘 되돌렸으면 그날 기록부터 모두다. */
async function withUndoneDays(logged: LoggedEvent[], readAll: () => Promise<LoggedEvent[]>): Promise<LoggedEvent[]> {
  const ids = new Set(logged.map((event) => event.id));
  const undone = new Set(logged.flatMap(({ action, refId }) => (action === "undo" && refId !== null && !ids.has(refId) ? [refId] : [])));
  if (undone.size === 0) return logged;
  const all = await readAll();
  const first = all.find((event) => undone.has(event.id));
  return first ? all.filter((event) => dayOf(event) >= dayOf(first)) : logged;
}

/**
 * 오늘 아침의 연락 상태에서, 오늘 되돌린 앞날의 저장이 남긴 것을 뺀 값.
 * 그날부터 어제까지를 그 저장이 있던 대로 한 번, 없는 대로 한 번 셈한다. 있던 대로 셈한 값과 다른 칸은
 * 정책 기록 없이 다른 화면에서 고친 것이라 건드리지 않는다.
 */
function withoutUndone(
  morning: GuideState,
  events: readonly LoggedEvent[],
  live: readonly LoggedEvent[],
  days: readonly string[],
  factsOn: (day: string, kept: readonly LoggedEvent[]) => Pick<CompanyFacts, "today" | "contacts" | "unsaved">,
): GuideState {
  const start = firstCompany(events);
  if (days.length === 0 || !start) return morning;
  const replay = (kept: readonly LoggedEvent[]) =>
    days.reduce<GuideState>((before, day) => companyAfter({ ...factsOn(day, kept), before, agreed: null, followUps: [] }), start);
  const withIt = replay(liveEvents(events.filter((event) => days.includes(dayOf(event)))));
  const withoutIt = replay(live);
  const redo = <Field extends keyof GuideState>(field: Field): GuideState[Field] => (morning[field] === withIt[field] ? withoutIt : morning)[field];
  const next = { ...morning, guidedOn: redo("guidedOn") };
  // 기록에 없는 연락이 더 있으면 그 연락이 정한 칸이다.
  if (morning.lastContact !== withIt.lastContact) return next;
  return { ...next, lastContact: withoutIt.lastContact, openSince: redo("openSince"), missed: redo("missed") };
}
