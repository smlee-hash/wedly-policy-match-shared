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

/** 오늘 일을 마친 정책. */
function savedKeys(events: readonly LoggedEvent[], today: string): Set<string> {
  const byPolicy = new Map<string, LoggedEvent[]>();
  for (const event of events) byPolicy.set(event.bucketKey, [...(byPolicy.get(event.bucketKey) ?? []), event]);
  return new Set([...byPolicy].filter(([, own]) => doneOn(movesOf(own), today)).map(([bucketKey]) => bucketKey));
}

/** 그날 목록에 없는 고객사는 오늘 저장한 건을 저장 앞의 단계로 두고 고른다 — 그래야 처음 보인 건이 그대로다. */
function pickedKeys(matches: readonly GuideMatch[], events: readonly LoggedEvent[], today: string): string[] {
  const first = new Map<string, LoggedEvent>();
  for (const event of events) if (!first.has(event.bucketKey)) first.set(event.bucketKey, event);
  const policies = matches.map((match) => {
    const event = first.get(match.bucket.bucketKey);
    const before = event && beforeOf(event);
    return planPolicyOf(before ? { ...match, stage: fieldsFrom(before), inProgress: false, dismissed: false } : match);
  });
  return pickPolicies(policies, today).map((policy) => policy.bucketKey);
}

/** 열린 건의 「다시 볼 날」. */
const followUpOf = (row: Pick<JourneyFields, "followUpAt"> & NonNullable<Parameters<typeof openPlaceOf>[0]>): string[] => (row.followUpAt && openPlaceOf(row) !== null ? [kstDateKey(row.followUpAt)] : []);

/**
 * 고객과 잡은 날 — 지금 값부터 거슬러 올라가, 정책의 「다시 볼 날」에서 온 날과 되돌린 저장이 적은 날을 뺀 첫 값.
 * `events` 는 오늘 기록 전부, `live` 는 그 가운데 되돌리지 않은 것, `policyDays` 는 저장 앞뒤의 정책 날짜다.
 */
function agreedDay(stored: string | null, events: readonly LoggedEvent[], live: readonly LoggedEvent[], policyDays: readonly string[]): string | null {
  const saves = events.flatMap((event) => {
    const state = savedAlongOf(event)?.company;
    return state ? [{ event, day: state.nextContact }] : [];
  });
  const skip = new Set<string | null>(policyDays);
  saves.forEach(({ event, day }, at) => {
    const after = at + 1 < saves.length ? saves[at + 1]!.day : stored;
    // 여러 정책을 함께 저장했으면 하나라도 남아 있는 동안은 그 저장이 적은 날을 지킨다.
    if (after !== day && !live.some((other) => other.at.getTime() === event.at.getTime())) skip.add(after);
  });
  return [stored, ...saves.map((save) => save.day).reverse()].find((day) => !skip.has(day)) ?? null;
}

/** 돌려주는 값은 고객사 줄의 새 판 번호. `was` 는 저장하기 전의 단계 줄이다. */
export async function settleCompany(tx: CompanyDb, company: LockedCompany, was: JourneyFields | null, ctx: CompanyContext): Promise<number> {
  const { customer } = ctx;
  const today = kstDateKey(ctx.now);
  const source = sourceOf(tx, ctx);
  const [[{ company: guide, stages }], days, events] = await Promise.all([
    loadGuideCompanies([customer], source),
    source.days(today),
    tx.consultingPolicyJourneyEvent.findMany({
      where: { customerKey: { in: keysOf(customer) }, at: { gte: new Date(`${today}T00:00:00+09:00`) } },
      orderBy: [{ at: "asc" }, { seq: "asc" }],
    }),
  ]);
  const rows = [...stages.values()];
  // 전화번호 열쇠는 다른 업체도 같이 써서, 이 업체 단계 줄의 기록만 남긴다.
  const own = new Set(rows.map((row) => row.id));
  const logged = events.filter((event) => own.has(event.journeyId));
  const live = liveEvents(logged);

  const saved = savedKeys(live, today);
  const shown = listedBucketKeys(days, customer) ?? pickedKeys(guide.matches, logged, today);
  const policies = new Map(guide.matches.map((match) => [match.bucket.bucketKey, planPolicyOf(match)]));
  const followUps = rows.flatMap(followUpOf);
  const earlier = [was, ...logged.map((event) => fieldsFrom(beforeOf(event) ?? {}))].flatMap((fields) => (fields ? followUpOf(fields) : []));
  const next = companyAfter({
    today,
    before: logged.map(savedAlongOf).find((along) => along?.company)?.company ?? company.stored,
    agreed: agreedDay(company.stored.nextContact, logged, live, [...followUps, ...earlier]),
    contacts: live.filter((event) => CONTACTS.has(event.action) && !event.via.startsWith("auto-")).map((event) => event.action),
    followUps,
    unsaved: shown.some((bucketKey) => {
      const policy = policies.get(bucketKey);
      return policy !== undefined && !saved.has(bucketKey) && policy.state !== "closed" && isOpenOn(policy, today) && !isPostponed(policy, today);
    }),
  });
  if (STATE_FIELDS.every((field) => next[field] === company.stored[field])) return company.version;
  await writeGuideState(tx, { ...companyKeyOf(ctx), staleKeys: company.staleKeys, version: company.version, state: next, updatedBy: ctx.actor.name });
  return company.version + 1;
}
