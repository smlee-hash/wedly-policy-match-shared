/**
 * 고객 사실을 할 일 줄로 만든다(NO.1092). 무엇이 할 일인지는 `kinds.ts` 의 목록이 정하고,
 * 여기서는 사람의 표시 · 줄 합치기 · 맡은 사람 · 못 읽은 것 · 밀린 일의 하루 몫만 본다.
 */
import { createHash } from "node:crypto";
import { addBusinessDays } from "../policy-deadline/business-days";
import { arrange, cardOf, compare, ownerKey } from "./arrange";
import type { CustomerFacts, DoneFact, DutyClock, DutyInput, FactPart, MarkFact, Ready } from "./facts";
import { dutyId, joinKey } from "./id";
import { DUTY_KINDS, type DutyDraft, type DutyKind } from "./kinds";
import { awaitsOwner, beforeClose, beforeStart, ownerGap, type Agreed, type OpenLine } from "./kinds/define";
import { isChecking } from "./kinds/drafts";
import { DUTY_LIMITS } from "./limits";
import { docSourceOf } from "./script/doc-source";
import { firstWork, isSilent, placeOf, quietOf, raise, type Held } from "./silent";
import { briefOf, followsOf, spotOf, stageOf, stepsOf, wordDays } from "./steps";
import type { CustomerStage, DutyCard, PolicyAt } from "./today-types";
import type { DutyAsk, DutyLine, DutyResult } from "./types";

type Owner = Pick<DutyLine, "ownerName" | "ownerRole">;
type Customer = Owner & { key: string; name: string };
/** `spread` = 하루 몫으로 옮겨도 되는 줄. */
type Made = OpenLine & { spread: boolean };

const ADMIN: Owner = { ownerName: null, ownerRole: "admin" };
/** `brief.policy` 의 정책 결정을 한 거래로 함께 저장하는 종류 — 대상 정책과 단계 판 번호를 줄 판 번호에 고정한다. */
const POLICY_DECIDE_KINDS: ReadonlySet<string> = new Set(DUTY_KINDS.filter((one) => one.decidesPolicy).map((one) => one.kind));

function withBriefVersion(version: number, bucketKey: string, journeyVersion: number): number {
  return parseInt(
    createHash("sha256")
      .update(JSON.stringify([version, joinKey("brief-policy", bucketKey, journeyVersion)]))
      .digest("hex")
      .slice(0, 12),
    16,
  );
}
/** 고객이 그 서류를 떼는 곳을 함께 싣는다. 모르는 곳은 지어내지 않는다. */
function withSource(ask: DutyAsk): DutyAsk {
  const source = ask.source ?? docSourceOf(ask.doc);
  return source === null ? ask : { ...ask, source };
}

const ready = <P extends FactPart>(facts: CustomerFacts, needs: readonly P[]): facts is Ready<P> =>
  needs.every((part) => facts[part] !== null && facts[part] !== undefined);

/**
 * 줄의 판 번호 — 읽은 원본과 표시가 모두 그대로일 때만 같다.
 * 더한 값으로는 안 된다. 되돌리기가 표시를 지우면 그만큼 줄어, 원본이 오른 것을 가린다.
 */
function versionOf(drafts: readonly DutyDraft[], marks: readonly MarkFact[]): number {
  const seen = [
    ...drafts.map(({ ref, version = 0 }) => joinKey("source", ref?.kind ?? "", ref?.id ?? "", version)),
    ...new Set(marks.map((mark) => joinKey("mark", mark.key, mark.version, mark.at))),
  ];
  // 저장 약속의 `version` 은 숫자라, 정확히 담기는 48비트까지만 쓴다.
  return parseInt(createHash("sha256").update(JSON.stringify(seen.sort())).digest("hex").slice(0, 12), 16);
}

/** 「다시 보기」로 옮긴 날을 누가 정했나. 전화를 안 받았거나 막혀서 넘긴 날은 다음 일정이 아니다. */
function agreedBy(kind: DutyKind, { missed, blocked, wrote }: MarkFact): Agreed | undefined {
  if (wrote === "callback") return "customer";
  if (missed || (blocked && wrote !== "delay")) return undefined;
  return kind.agrees && wrote === "save" ? "customer" : "delayed";
}

/** 그 일을 실제로 해 보고 남긴 표시인가. 미루거나 안 하기로 한 것은 해 본 것이 아니다. */
const isTried = ({ state, missed, blocked, wrote }: MarkFact): boolean =>
  wrote !== "delay" && state !== "dropped" && (state === "done" || missed || blocked !== undefined || wrote !== undefined);

/** 끊긴 고객의 첫 할 일로 오늘 당겨도 되는가. 다시 걸 전화는 종류와 상관없이 당긴다. */
function pullOf(kind: DutyKind, line: DutyLine, dropped: boolean, actedOn: string | null, today: string): OpenLine["pull"] {
  const retry = line.reason === "not_answered" || line.reason === "stuck" || Boolean(line.missedCount) || line.blocked !== undefined;
  if (!(kind.raises || retry) || (dropped && kind.raises !== "always")) return "no";
  return actedOn === today ? "tomorrow" : "now";
}

const CARDS: ReadonlyMap<string, DutyCard> = new Map(DUTY_KINDS.map((kind) => [kind.kind, kind.card]));

const RECALLS: ReadonlySet<string> = new Set(DUTY_KINDS.filter((kind) => kind.recalls).map((kind) => kind.kind));

/** 고객과 정한 같은 전화가 줄에 남아 있으면, 다음 연락일에서 온 약속은 또 세우지 않는다. */
function onceOnly(open: readonly Made[]): Made[] {
  const fromNext = ({ line }: Made): boolean => line.ref?.id.startsWith("next:") === true;
  const chosen = ({ line, agreed }: Made): boolean => RECALLS.has(line.kind) && agreed === "customer" && line.movedFrom !== null;
  return open.filter((next) => !fromNext(next) || !open.some((one) => !fromNext(one) && chosen(one) && one.line.dueOn === next.line.dueOn));
}

/** 한 종류의 초안에 표시를 걸고, 같은 마디끼리 한 줄로 합친다. */
function toLines(
  kind: DutyKind,
  drafts: readonly DutyDraft[],
  customer: Customer,
  marks: readonly MarkFact[],
  { isDayOff, today }: DutyClock,
): Made[] {
  type Placed = Pick<DutyLine, "time" | "missedCount" | "blocked"> & {
    draft: DutyDraft;
    attempt: number;
    markKey: string;
    dueOn: string;
    /** 다시 볼 날을 저장한 줄이다. 그날이 우리 차례의 날과 우연히 같아도 저장한 날을 따른다. */
    chosen: boolean;
    missedOn: string | null;
    askedOn: string | null;
    marks: MarkFact[];
    agreed: Agreed | undefined;
    /** 이 일을 마지막으로 해 본 날. */
    actedOn: string | null;
    dropped: boolean;
  };
  const groups = new Map<string, Placed[]>();
  for (const draft of drafts) {
    const attempt = draft.policy?.attempt ?? 1;
    const markKey = joinKey(kind.markAs ?? kind.kind, draft.markTarget ?? draft.target, attempt);
    const keys = new Set([markKey, ...(draft.oldMarks ?? [])]);
    const mine = marks.filter((mark) => keys.has(mark.key));
    const latest = mine.reduce<MarkFact | null>((best, mark) => (best === null || mark.on > best.on ? mark : best), null);
    let dueOn = draft.dueOn;
    let chosen = false;
    let missedOn: string | null = null;
    let askedOn: string | null = null;
    let picked = draft.time;
    let { missedCount, blocked, agreed, actedOn = null } = draft;
    let dropped = false;
    if (latest !== null && latest.on >= draft.since && (!draft.stageAt || latest.at > draft.stageAt)) {
      ({ missedCount, blocked } = latest);
      dropped = latest.state === "dropped";
      if (isTried(latest) && (actedOn === null || latest.on > actedOn)) actedOn = latest.on;
      if (kind.retries && latest.missed) missedOn = latest.on;
      // 이미 부탁한 날 — 다음에는 다시 부탁하는 글을 쓴다. 「나중에 하기」는 연락 없이도 남아서 부탁한 것으로 치지 않는다.
      if (!latest.missed && latest.state === "done") askedOn = latest.on;
      if (latest.state === "later" && latest.until) {
        dueOn = latest.until;
        chosen = true;
        agreed = agreedBy(kind, latest);
        picked = latest.time ? { on: latest.until, at: latest.time } : undefined;
      } else {
        const days = dropped ? DUTY_LIMITS.droppedWorkdays : DUTY_LIMITS.againWorkdays;
        const again = addBusinessDays(latest.on, days, isDayOff);
        if (again > dueOn) {
          dueOn = again;
          agreed = undefined;
        }
      }
      // 표시로 접수 마감을 넘겨 미루지 않는다. 이미 지난 마감으로 되돌리면 표시가 걸리지 않은 것과 같다.
      if (draft.applyEnd && draft.applyEnd >= today) dueOn = beforeClose(dueOn, draft.applyEnd, isDayOff);
    }
    const key = joinKey(draft.target, attempt);
    // 다른 날로 옮겨진 줄에는 고객과 정한 시각이 맞지 않는다.
    const time = picked?.on === dueOn ? picked.at : undefined;
    const placed = { draft, attempt, markKey, dueOn, chosen, missedOn, askedOn, marks: mine, time, missedCount, blocked, agreed, actedOn, dropped };
    groups.set(key, [...(groups.get(key) ?? []), placed]);
  }

  return [...groups.values()].map((group) => {
    // 같은 날이면 저장한 날이 앞선다. 그래야 정한 시각이 남는다.
    const lead = group.reduce((best, next) =>
      next.dueOn < best.dueOn || (next.dueOn === best.dueOn && next.chosen && !best.chosen) ? next : best,
    );
    const { draft, attempt, markKey, dueOn, missedOn, askedOn, time, missedCount, blocked } = lead;
    const moved = dueOn !== draft.dueOn;
    const asks = new Map<string, DutyAsk>();
    for (const ask of group.flatMap((g) => g.draft.asks ?? [])) if (!asks.has(ask.factKey)) asks.set(ask.factKey, withSource(ask));
    const promises = group.flatMap((g) => g.draft.promise ?? []);
    const free = group.every((g) => g.draft.spread === true);
    const chosen = group.filter((g) => g.chosen);
    // 우리 차례인 줄. 저장한 날이 섞였으면 그날이 지나기 전까지만 우리 차례다.
    const ours = (draft.backlog || (free && chosen.length > 0)) && !chosen.some((g) => g.dueOn < today);
    const line: DutyLine = {
      id: dutyId({ customerKey: customer.key, kind: kind.kind, target: draft.target, attempt }),
      kind: kind.kind,
      group: draft.group ?? kind.group,
      card: cardOf(kind.card, [...asks.values()]),
      customerKey: customer.key,
      companyName: customer.name,
      ...(kind.admin ? ADMIN : { ownerName: customer.ownerName, ownerRole: customer.ownerRole }),
      bucketKey: draft.policy?.bucketKey ?? null,
      policyTitle: draft.policy?.title ?? null,
      journeyId: draft.policy?.journeyId ?? null,
      attempt,
      ref: draft.ref ?? null,
      markKey,
      reason: missedOn === null ? draft.reason : "not_answered",
      facts: { ...draft.facts, ...(missedOn !== null && { missedOn }), ...(askedOn !== null && { askedOn }), count: group.length },
      dueOn,
      dueAt: moved ? null : (draft.dueAt ?? null),
      movedFrom: moved ? draft.dueOn : null,
      applyEnd: group.flatMap((g) => (g.draft.applyEnd ? [g.draft.applyEnd] : [])).sort()[0] ?? null,
      asks: [...asks.values()],
      doneWhen: kind.doneWhen,
      contact: kind.contact,
      fields: kind.fields,
      version: versionOf(
        group.map((g) => g.draft),
        group.flatMap((g) => g.marks),
      ),
      ...(time && { time }),
      ...(missedCount && { missedCount }),
      ...(blocked && { blocked }),
      ...(ours && !moved && dueOn < today && { backlog: true }),
      ...(promises.length > 0 && { promises }),
      ...(draft.pill && !moved && { pill: draft.pill }),
    };
    // 마감이나 저장한 날이 하나라도 섞인 줄은 나누지 않는다. 뒷날로 옮기면 그날을 넘길 수 있다.
    return {
      line,
      agreed: lead.agreed,
      pull: pullOf(kind, line, lead.dropped, lead.actedOn, today),
      auto: kind.last === true,
      spread: free && chosen.length === 0,
    };
  });
}

export function buildDuties(input: DutyInput, clock: DutyClock): DutyResult {
  const finished = input.customers.flatMap(({ customer }) => (customer.finished ? customer.key : []));
  const result: DutyResult = { duties: [], doneToday: [], failed: [], noDuty: [], noOwner: [], notJudged: [], finished, checking: [] };
  const spreadable = new Set<DutyLine>();
  /** 담당마다 오늘 끝낸, 하루 몫에 드는 일의 수. */
  const finishedToday = new Map<string, number>();
  const spreading = new Set(DUTY_KINDS.filter((kind) => kind.spreads).map((kind) => kind.kind));
  const add = ({ line, spread }: Made): void => {
    result.duties.push(line);
    if (spread) spreadable.add(line);
  };
  const held: Held[] = [];
  const steps: PolicyAt[] = [];
  const stages: Record<string, CustomerStage> = {};
  const factsOf = new Map<string, CustomerFacts>();

  const finish = (owner: Owner, done: readonly DoneFact[]): void => {
    result.doneToday.push(...done.map(({ admin, ...item }) => ({ ...item, card: CARDS.get(item.kind), ownerName: admin ? null : owner.ownerName })));
    const count = done.filter((item) => spreading.has(item.kind)).length;
    finishedToday.set(ownerKey(owner), (finishedToday.get(ownerKey(owner)) ?? 0) + count);
  };

  for (const facts of input.customers) {
    const { customer, materials } = facts;
    if (beforeStart(customer)) continue;
    const owned = ownerGap(customer) === null;
    const owner: Owner = owned
      ? { ownerName: customer.external ? customer.external.reviewerName : customer.ownerName, ownerRole: "consultant" }
      : ADMIN;
    const marks = facts.marks ?? [];
    const done = facts.doneToday ?? [];
    const unread = new Set<FactPart>((["marks", "doneToday"] as const).filter((part) => facts[part] === null));
    const quiet = ready(facts, ["contacts"]) ? quietOf(facts) : null;
    const who: Customer = { key: customer.key, name: customer.name, ...owner };
    let open: Made[] = [];

    for (const kind of DUTY_KINDS) {
      for (const part of kind.uses ?? []) if (facts[part] === null) unread.add(part);
      if (!ready(facts, kind.needs)) {
        for (const part of kind.needs) if (facts[part] === null) unread.add(part);
        continue;
      }
      open.push(...toLines(kind, kind.find(facts, clock, open), who, marks, clock));
    }
    open = onceOnly(open);

    const silent = quiet !== null && isSilent(customer.finished, quiet, open, clock.today);
    const first = silent ? firstWork(open, clock.today) : null;
    if (first) {
      // 미룬 날이 앞에 있는데도 끊긴 고객이면, 왜 그날까지 기다리지 않는지 글로 말한다.
      const isDelayed = open.some(({ line, agreed }) => agreed === "delayed" && line.contact !== null && line.dueOn >= clock.today);
      if (isDelayed) first.line.facts = { ...first.line.facts, delays: quiet!.delays };
      raise(first, clock.today);
      // 하루 몫으로 미루지 않는다. 밀린 우리 차례라는 것은 그대로다.
      if (first.spread && first.line.movedFrom === null && first.line.dueOn < clock.today) first.line.backlog = true;
      first.spread = false;
    }
    const standing = new Set(open.flatMap(({ line }) => (line.dueOn <= clock.today ? line.id : [])));
    for (const { line } of open) {
      const before = line.dueOn <= clock.today ? followsOf(line, facts, clock.today, standing) : null;
      if (before !== null) line.follows = before;
    }
    open.forEach(add);

    for (const part of unread) result.failed.push({ customerKey: customer.key, companyName: customer.name, part });
    if (open.length === 0 && unread.size === 0) result.noDuty.push(customer.key);
    if (awaitsOwner(customer)) result.noOwner.push(customer.key);
    if (!customer.finished && materials?.state === "not-judged") result.notJudged.push(customer.key);
    const checking = isChecking(facts, clock);
    if (checking) result.checking.push({ customerKey: customer.key, ownerName: owner.ownerName });
    if (!customer.finished) {
      const named = { customerKey: customer.key, companyName: customer.name, ownerName: owner.ownerName };
      held.push({ customer: named, open, quiet, noRecord: facts.contacts?.noRecord === true, silent, first, checking });
    }
    const at = stepsOf(facts, open, clock);
    steps.push(...at);
    const stage = stageOf(facts, at, clock);
    if (stage !== null) stages[customer.key] = stage;
    factsOf.set(customer.key, facts);
    finish(owner, done);
  }

  if (input.loose === null) {
    result.failed.push({ customerKey: "", companyName: "", part: "calls" });
  } else {
    for (const kind of DUTY_KINDS) {
      if (!kind.loose) continue;
      const nobody = { key: "", name: "", ...ADMIN };
      toLines(kind, kind.loose(input.loose, clock), nobody, input.loose.marks, clock).forEach(add);
    }
    finish(ADMIN, input.loose.doneToday);
  }

  // 이미 지난 안부 · 채우기는 담당마다 하루 몫만 오늘에 두고 나머지를 다음 근무일부터 나눠 옮긴다.
  // 오늘 몫은 기한을 그대로 두고, 우리가 나눈 차례라는 표시만 붙인다.
  const queues = new Map<string, DutyLine[]>();
  for (const line of result.duties) {
    if (!spreadable.has(line) || line.movedFrom !== null || line.dueOn >= clock.today) continue;
    queues.set(ownerKey(line), [...(queues.get(ownerKey(line)) ?? []), line]);
  }
  for (const [key, queue] of queues) {
    const done = finishedToday.get(key) ?? 0;
    const quota = Math.max(Math.ceil((queue.length + done) / DUTY_LIMITS.spreadWorkdays), DUTY_LIMITS.spreadMin);
    const keep = Math.max(0, quota - done);
    let day = clock.today;
    queue.sort((a, b) => compare(a.dueOn, b.dueOn) || compare(a.id, b.id));
    for (const line of queue.slice(0, keep)) line.backlog = true;
    queue.slice(keep).forEach((line, index) => {
      if (index % quota === 0) day = addBusinessDays(day, 1, clock.isDayOff);
      line.movedFrom = line.dueOn;
      line.dueOn = day;
      line.dueAt = null;
      delete line.time;
    });
  }

  const places = held.map((one) => placeOf(one, clock.today));
  result.duties = arrange(result.duties, places, clock.today);
  const leadOf = new Map(result.duties.flatMap(({ id, under }) => (under ? [[id, under] as const] : [])));
  result.places = places.map((one) => (one.dutyId !== null && leadOf.has(one.dutyId) ? { ...one, dutyId: leadOf.get(one.dutyId)! } : one));
  const resolvedSteps = steps.map((at) => (at.dutyId !== null && leadOf.has(at.dutyId) ? { ...at, dutyId: leadOf.get(at.dutyId)! } : at));
  for (const line of result.duties) {
    const facts = factsOf.get(line.customerKey);
    if (!facts) continue;
    if (line.dueOn <= clock.today) line.brief = briefOf(line, facts, clock);
    // 앞날(dueOn > today)과 하루 몫 재조회에서도 같은 정책·판 번호를 고정해 409 불일치와 오기록을 함께 막는다.
    if (line.bucketKey === null && POLICY_DECIDE_KINDS.has(line.kind)) {
      const policyKey = line.brief ? (line.brief.policy?.bucketKey ?? null) : (spotOf(line, facts, clock.today)?.row?.bucketKey ?? null);
      if (policyKey) {
        const latest = facts.journeys
          ?.filter((row) => row.bucketKey === policyKey)
          .sort((a, b) => b.attempt - a.attempt)[0];
        line.version = withBriefVersion(line.version, policyKey, latest?.version ?? 0);
      }
    }
  }
  Object.assign(result, { steps: resolvedSteps, stages, days: wordDays(clock) } satisfies Partial<DutyResult>);
  return result;
}
