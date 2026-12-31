/**
 * 고객 단계 · 정책 단계와, 오늘까지의 줄이 말과 글을 만들 재료(NO.1092 새 시안).
 * 화면은 여기서 정한 값을 그대로 보이고 다시 세지 않는다.
 */
import { addBusinessDays, addDays, daysBeforeClose, lastChanceOn, subBusinessDays } from "../policy-deadline/business-days";
import { docsDueOf } from "../policy-deadline/docs-due";
import { placeOf } from "../policy-journey/rules";
import type { CustomerFacts, DutyClock, JourneyFact, OutcomeFact, PromiseFact, Ready } from "./facts";
import { awaited, firstContactOn, hasGuaranteeStage, isLive, redated, workdayFrom, type OpenLine } from "./kinds/define";
import { joinKey } from "./id";
import { guidable, openCommonDocs } from "./kinds/drafts";
import { hasEarned, interviewedOn, lastSeenOn, readsInterview, settledOn } from "./kinds/meet";
import { isTold, ofOutcome, sameTry } from "./kinds/money";
import { DUTY_LIMITS } from "./limits";
import { lacksAny, needsOf, prepOf, rowsOf } from "./prep";
import { quietOf } from "./silent";
import type { CustomerStage, DutyBrief, NeedDoc, PolicyAt, PolicyBrief, PolicyStep, WordDays } from "./today-types";
import type { DutyLine } from "./types";
import { promiseSay } from "./words";

type Days = Pick<DutyClock, "today" | "isDayOff">;
type Read = Ready<"journeys" | "outcomes">;
type Where = Pick<PolicyAt, "step" | "ended">;
/** 정책 한 건 — 단계 줄과 성과 기록 가운데 있는 것. 둘 다 없으면 이름만 안다. */
interface Spot {
  row: JourneyFact | null;
  outcome: OutcomeFact | null;
  name?: string;
}

/** 한 달 뒤. 그달에 없는 날이면 그달의 마지막 날이다. */
function monthLater(day: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date, last))).toISOString().slice(0, 10);
}

/** 다시 연락할 날 — 7일 안의 마지막 근무일. 접수 마감이 있으면 그 하루 전까지다. */
function againOn({ today, isDayOff }: Days, tomorrow: string, applyEnd: string | null): string {
  const week = subBusinessDays(addDays(today, DUTY_LIMITS.silentDays + 1), 1, isDayOff);
  const soon = week > today ? week : tomorrow;
  if (applyEnd === null || applyEnd < today) return soon;
  const before = daysBeforeClose(applyEnd, 1, isDayOff);
  const day = before < soon ? before : soon;
  if (day > today) return day;
  const last = lastChanceOn(applyEnd, isDayOff);
  return last > today ? last : tomorrow;
}

/** 부탁한 것을 받을 날 — 근무일로 이틀 뒤. 신청 마감 2주 전이 그보다 먼저 오면 그날이다. */
function askBy({ today, isDayOff }: Days, applyEnd: string | null): string {
  const soon = addBusinessDays(today, DUTY_LIMITS.askWorkdays, isDayOff);
  const due = docsDueOf(applyEnd, isDayOff);
  return due !== null && due > today && due < soon ? due : soon;
}

/** 말과 글에 넣을 날짜. 접수 마감을 넘기면 다시 연락할 날이 그보다 앞이다. */
export function wordDays({ today, isDayOff }: Days, applyEnd: string | null = null): WordDays {
  const tomorrow = addBusinessDays(today, 1, isDayOff);
  return {
    today,
    tomorrow,
    askBy: askBy({ today, isDayOff }, applyEnd),
    againOn: againOn({ today, isDayOff }, tomorrow, applyEnd),
    careOn: workdayFrom(monthLater(today), isDayOff),
    paidCheckOn: workdayFrom(addDays(today, DUTY_LIMITS.paidDays), isDayOff),
  };
}

const termsOf = (bucketKey: string, { terms }: Pick<CustomerFacts, "terms">) => terms?.find((one) => one.bucketKey === bucketKey);

/** 성과 기록이 말하는 자리. */
function outcomeAt(o: OutcomeFact, facts: Read, { today, isDayOff }: Days): Where {
  if (o.failedOn !== null || o.stage === "failed") return { step: "wait", ended: "lost" };
  if (o.stage === "received") {
    if (o.noMoney) return { step: "fee", ended: "done" };
    // 청구 기록을 못 읽었거나 수령 정보 · 미수금 계산서가 남았으면 끝났다고 하지 않는다.
    if (facts.claims === null || o.receivedOn === null || o.needsClaim || o.feeOpen) return { step: "fee", ended: null };
    const open = facts.claims.some(
      (c) => c.paidOn === null && (c.outcomeId === o.id || c.pairedOutcomeId === o.id || c.unsettled?.outcomeId === o.id),
    );
    return { step: "fee", ended: !open ? "done" : null };
  }
  if (o.stage === "guaranteed") return { step: "cash", ended: null };
  if (o.stage !== "selected") return { step: "wait", ended: null };
  if (o.noMoney) return { step: "promise", ended: "done" };
  if (hasGuaranteeStage(o) || o.selectedOn === null) return { step: "promise", ended: null };
  // 약정이 없는 종류는 선정을 알렸거나 두 주가 지나면 돈을 기다리는 자리다.
  const told =
    isTold({ ...ofOutcome(o, facts.journeys), since: o.selectedOn }, facts) ||
    today >= workdayFrom(addDays(o.selectedOn, DUTY_LIMITS.resultDays), isDayOff);
  return { step: told ? "cash" : "promise", ended: null };
}

/** 단계 줄이 말하는 자리. 보일 것이 없는 줄이면 null. */
function rowAt(row: JourneyFact, facts: CustomerFacts, today: string): Where | null {
  const place = placeOf(row);
  switch (place) {
    case "unknown":
      return null;
    case "applied":
      return { step: "wait", ended: null };
    case "won":
      return { step: "promise", ended: null };
    case "lost":
      return { step: "wait", ended: "lost" };
    case "declined":
      return { step: "rules", ended: "declined" };
  }
  if (row.applyEnd !== null && row.applyEnd < today) return { step: "rules", ended: "closed" };
  if (place === "found" && row.gone) return null;
  // 신청하기로 한 정책은 목록에서 빠져도 신청할 일이 남아 있다.
  if (row.fit === "not-fit" || termsOf(row.bucketKey, facts)?.notFit || (row.gone && place !== "go")) return { step: "rules", ended: "not_fit" };
  if (place !== "go" && !row.addedOn) return { step: "rules", ended: null };
  // 서류 목록을 못 읽었으면 다 받았다고 하지 않는다.
  if (facts.policyDocs === null || lacksAny(needsOf(row.bucketKey, facts))) return { step: "lacks", ended: null };
  return { step: (termsOf(row.bucketKey, facts)?.wroteOn ?? row.wroteOn) ? "send" : "form", ended: null };
}

const BEFORE_APPLY: ReadonlySet<PolicyStep> = new Set(["rules", "lacks", "form", "send"]);
const isApplied = ({ row, outcome }: Spot): boolean => outcome !== null || (row !== null && ["applied", "won", "lost"].includes(placeOf(row)));

function policyOf(spot: Spot, facts: CustomerFacts, owedOn: string | null): PolicyBrief {
  const { row, outcome, name = "" } = spot;
  const bucketKey = row?.bucketKey ?? outcome?.bucketKey ?? "";
  const terms = termsOf(bucketKey, facts);
  const needs = needsOf(bucketKey, facts);
  const heard = terms?.heard;
  const heardKeys = new Set((heard ?? []).map((one) => one.key));
  const signs = facts.policyDocs?.find((one) => one.bucketKey === bucketKey)?.signs ?? [];
  return {
    bucketKey,
    name: row?.title ?? outcome?.name ?? name,
    pays: row?.pays ?? (outcome !== null && hasGuaranteeStage(outcome) ? "loan" : "grant"),
    amount: row?.amount ?? null,
    closeOn: row?.applyEnd ?? null,
    closeNote: terms?.closeNote ?? null,
    answers: isApplied(spot) ? [] : needs.answers.filter((one) => !heardKeys.has(one.key)),
    ...(heard && { heard }),
    docs: needs.docs,
    ...(signs.length > 0 && !isApplied(spot) && { signs }),
    owedOn,
    resultOn: terms?.resultOn ?? null,
    reviewText: terms?.reviewText ?? null,
    payText: terms?.payText ?? null,
    promiseText: terms?.promiseText ?? null,
    ...(terms?.applyUrl !== undefined && { applyUrl: terms.applyUrl }),
    // 금액은 볼 수 있는 사람의 화면이 `withFee` 로 넣는다.
    fee: null,
  };
}

/** 전체 읽기에는 이름과 받았는지만 싣는다. 나머지는 오늘 줄의 `brief` 에 있다. */
const slim = ({ answers, heard, docs, ...rest }: PolicyBrief): PolicyBrief => ({
  ...rest,
  answers: answers.map(({ key, name }) => ({ key, name, ask: "", more: null, why: null, good: null, bad: null })),
  ...(heard && { heard: heard.map(({ key, name, value }) => ({ key, name, value, ask: "", more: null, why: null, good: null, bad: null })) }),
  docs: docs.map(({ key, name, got }) => ({ key, name, got, source: null, how: [], look: [], tell: null, why: null, workdays: null })),
});

/** 정책 한 건을 준비 · 신청하거나 그 뒤를 보는 일. 안내 전화와 끊긴 고객 전화는 아니다. */
const POLICY_KINDS: ReadonlySet<string> = new Set(["apply", "review", "contract", "received", "invoice", "paid"]);

/** 그 줄이 보는 성과 기록의 번호. */
function outcomeIdOf({ ref }: Pick<DutyLine, "ref">, { claims }: Pick<CustomerFacts, "claims">): string | null {
  if (ref?.kind === "outcome") return ref.id;
  if (ref?.kind !== "claim") return null;
  const claim = claims?.find((one) => one.id === ref.id);
  return claim?.outcomeId ?? claim?.pairedOutcomeId ?? null;
}

const STEP_ORDER: Record<PolicyStep, number> = { rules: 0, lacks: 1, form: 2, send: 3, wait: 4, promise: 5, cash: 6, fee: 7 };

/** 같은 도전에 성과가 여럿(분할 입금)이면 아직 끝나지 않은 것을 먼저 고른다. */
function pickOutcome(matched: readonly OutcomeFact[], read: Read, clock: Days): { outcome: OutcomeFact; at: Where } | null {
  if (matched.length === 0) return null;
  const ranked = matched.map((outcome) => ({ outcome, at: outcomeAt(outcome, read, clock) }));
  const rank = ({ at }: { at: Where }): number => (at.ended === null ? 0 : at.ended === "done" ? 1 : 2);
  return ranked.sort((a, b) => rank(a) - rank(b) || STEP_ORDER[a.at.step] - STEP_ORDER[b.at.step])[0]!;
}

/** 정책 건마다 지금 선 자리. 단계나 성과를 못 읽었으면 없다. */
export function stepsOf(facts: CustomerFacts, open: readonly OpenLine[], clock: DutyClock): PolicyAt[] {
  const { customer, journeys, outcomes } = facts;
  if (journeys === null || outcomes === null) return [];
  const read: Read = { ...facts, journeys, outcomes };
  const today = open.flatMap(({ line }) => (line.dueOn <= clock.today && POLICY_KINDS.has(line.kind) ? [line] : []));
  return journeys.flatMap((row): PolicyAt[] => {
    const matched = outcomes.filter((o) => sameTry(row, o));
    const picked = pickOutcome(matched, read, clock);
    const outcome = picked?.outcome ?? null;
    const at = picked ? picked.at : rowAt(row, facts, clock.today);
    if (at === null) return [];
    const policy = policyOf({ row, outcome }, facts, row.askedBy ?? null);
    const terms = termsOf(row.bucketKey, facts);
    const ids = new Set(matched.map((o) => o.id));
    const duty = today.find(
      (line) =>
        (line.bucketKey === row.bucketKey && line.attempt === row.attempt) || (ids.size > 0 && ids.has(outcomeIdOf(line, facts) ?? "")),
    );
    return [
      {
        ...slim(policy),
        customerKey: customer.key,
        attempt: row.attempt,
        ...at,
        notFit: at.ended === "not_fit" ? (terms?.notFit ?? null) : null,
        conds: terms?.conds ?? null,
        papers: terms?.papers ?? (facts.policyDocs?.find((one) => one.bucketKey === row.bucketKey)?.docs.length ?? null),
        allRead: terms?.allRead ?? false,
        dutyId: duty?.id ?? null,
        prep: at.ended === null && BEFORE_APPLY.has(at.step) ? (prepOf(row.applyEnd, policy.docs, clock)?.prep ?? null) : null,
      },
    ];
  });
}

/** 고객 한 곳의 지금 단계. 끝난 고객이거나 읽지 못해 모르면 null. */
export function stageOf(facts: CustomerFacts, steps: readonly Where[], clock: Days): CustomerStage | null {
  const { customer, contacts, journeys, outcomes, interview, feedback } = facts;
  if (customer.finished || contacts === null || journeys === null || outcomes === null) return null;
  const read = { ...facts, contacts, journeys, outcomes };
  // 단계 줄에 잇지 않은 성과와 분할 입금 성과도 모두 함께 본다.
  const fromOutcomes = outcomes.map((o) => outcomeAt(o, read, clock));
  const going = new Set([...steps, ...fromOutcomes].flatMap(({ step, ended }) => (ended === null ? [step] : [])));
  const has = (...list: PolicyStep[]): boolean => list.some((step) => going.has(step));
  // 성과 줄에 잇지 않은 청구도 입금을 기다리는 돈이다.
  if (has("promise", "cash", "fee") || facts.claims?.some((one) => one.paidOn === null)) return "paid";
  if (has("wait")) return "review";
  if (has("lacks", "form", "send")) return "docs";
  const settled = feedback ? settledOn({ feedback, marks: facts.marks }) : null;
  if (journeys.some((row) => row.guidedAt !== null) || outcomes.length > 0 || hasEarned(facts) || settled !== null) return "guide";
  if (interview === null) return null;
  const talked = quietOf(read).talked !== null;
  if (!readsInterview(facts)) return talked ? "guide" : "assigned";
  if (interviewedOn(facts) !== null) {
    if (feedback === null) return null;
    return feedback === undefined ? "guide" : "feedback";
  }
  return talked ? "interview" : "assigned";
}

const byClose = (a: JourneyFact, b: JourneyFact): number => (a.applyEnd ?? "9999").localeCompare(b.applyEnd ?? "9999");
/** 안내했고 답을 기다리는 정책. 마감이 가까운 것부터. */
const talking = (journeys: readonly JourneyFact[], today: string): JourneyFact[] =>
  journeys.filter((row) => isLive(row, today) && ["guided", "hold"].includes(placeOf(row))).sort(byClose);

const MEET_KINDS: ReadonlySet<string> = new Set(["interview", "first_contact"]);
const FEEDBACK_KINDS: ReadonlySet<string> = new Set(["ai_feedback", "coach_feedback", "merge_feedback"]);

/** 그 줄이 말하는 정책. */
export function spotOf(line: DutyLine, facts: CustomerFacts, today: string): Spot | null {
  const journeys = facts.journeys ?? [];
  const outcomes = facts.outcomes ?? [];
  const withRow = (row: JourneyFact | undefined): Spot | null => (row ? { row, outcome: outcomes.find((o) => sameTry(row, o)) ?? null } : null);
  if (line.bucketKey !== null) return withRow(journeys.find((row) => row.bucketKey === line.bucketKey && row.attempt === line.attempt));
  const outcomeId = outcomeIdOf(line, facts);
  const outcome = outcomes.find((o) => o.id === outcomeId);
  if (outcome) return { row: journeys.find((row) => sameTry(row, outcome)) ?? null, outcome };
  const { ref } = line;
  if (ref?.kind === "claim") return { row: null, outcome: null, name: facts.claims?.find((one) => one.id === ref.id)?.name };
  switch (line.kind) {
    case "docs": {
      const asked = line.asks.filter((ask) => !ask.got);
      const keys = new Set(asked.map((ask) => ask.factKey));
      const wanting = journeys.filter((row) => isLive(row, today) && rowsOf(row.bucketKey, facts).some((one) => keys.has(one.factKey)));
      if (wanting.length !== 1) return null;
      const only = wanting[0]!;
      const mine = new Set(rowsOf(only.bucketKey, facts).map((one) => one.factKey));
      return asked.every((ask) => mine.has(ask.factKey)) ? withRow(only) : null;
    }
    case "promise":
      // 하기로 한 일 · 안부 약속은 약속한 말로 이야기한다.
      return line.reason === "promised_contact" ? withRow(talking(journeys, today)[0]) : null;
    case "check_in":
      return withRow(talking(journeys, today)[0]);
    case "guide":
    case "first_guide":
      return withRow(guidable(journeys, today)[0]);
    case "next_chance":
      return withRow(guidable(journeys, today)[0] ?? talking(journeys, today)[0]);
    default:
      return null;
  }
}

/** 부탁한 것을 받기로 한 날. 실제로 부탁한 기록이 있을 때만 안다. */
function owedOf(line: DutyLine, row: JourneyFact | null, { marks }: Pick<CustomerFacts, "marks">): string | null {
  const mark = marks?.find((one) => one.key === line.markKey && one.state === "later" && one.outcome === "asked_again");
  return mark?.until ?? row?.askedBy ?? null;
}

/** 열린 약속 가운데 가장 이른 것 한 줄. */
function promiseOf(facts: CustomerFacts, { isDayOff }: Days): string | null {
  const { contacts, promises, marks } = facts;
  const seen = (p: PromiseFact): string | null => (contacts ? lastSeenOn({ ...facts, contacts }, p) : null);
  const [next] = (promises ?? [])
    .map((p) => redated(p, marks))
    .flatMap((p) => (p.dueOn !== null && awaited(p, seen(p), isDayOff) ? [{ ...p, dueOn: p.dueOn }] : []))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  return next ? promiseSay(next.dueOn, next.dueTime, next.kind === "contact" ? "다시 전화하기" : next.what) : null;
}

/** 미리 부탁할 공통 서류 — 처음 이야기하는 전화와, 그 뒤에 자료를 받는 일에서만 부탁한다. */
function papersOf({ kind }: DutyLine, facts: CustomerFacts, today: string): NeedDoc[] {
  const { contacts } = facts;
  const isFirstTalk = MEET_KINDS.has(kind) && contacts !== null && firstContactOn({ ...facts, contacts }) === null;
  return kind === "basics" || isFirstTalk ? openCommonDocs(facts, today) : [];
}

/** 오늘까지의 줄이 말과 글을 만들 재료. */
export function briefOf(line: DutyLine, facts: CustomerFacts, clock: Days): DutyBrief {
  const { today } = clock;
  const isMeet = MEET_KINDS.has(line.kind) || (line.kind === "promise" && line.reason === "promised_care");
  const isFeedback = FEEDBACK_KINDS.has(line.kind);
  const spot = isMeet || isFeedback ? null : spotOf(line, facts, today);
  const journeys = facts.journeys ?? [];
  const { interview, feedback, contacts } = facts;
  const others = [...guidable(journeys, today), ...talking(journeys, today)].filter((row) => row !== spot?.row).sort(byClose);
  const papers = papersOf(line, facts, today);
  return {
    ...wordDays(clock, spot?.row?.applyEnd ?? null),
    policy: spot && policyOf(spot, facts, owedOf(line, spot.row, facts)),
    others: others.map(({ bucketKey, title, amount = null, applyEnd }) => ({ bucketKey, name: title, amount, closeOn: applyEnd })),
    interview:
      interview && isMeet
        ? {
            filled: interview.filled,
            total: interview.total,
            left: interview.asks.filter(({ key }) => !interview.heard?.includes(key)).length,
            greet: contacts !== null && quietOf({ ...facts, contacts }).talked === null,
          }
        : null,
    feedback: feedback && isFeedback ? { ai: feedback.ai, coach: feedback.coach, points: feedback.points } : null,
    ...(papers.length > 0 && { papers }),
    promise: promiseOf(facts, clock),
  };
}

/** 끝내면 이어지는 일 → 그 앞 일. */
const BEFORE: Readonly<Record<string, readonly string[]>> = {
  interview: ["first_contact"],
  ai_feedback: ["interview"],
  coach_feedback: ["ai_feedback"],
  merge_feedback: ["coach_feedback"],
  first_guide: ["merge_feedback"],
  guide: ["merge_feedback"],
  apply: ["docs", "answer", "guide", "first_guide", "next_chance", "promise", "check_in"],
  review: ["apply"],
  contract: ["review"],
  received: ["contract", "review"],
  invoice: ["received"],
  paid: ["invoice"],
};
/** 정책이 아니라 고객 한 곳의 일이라 정책을 견주지 않는다. */
const CUSTOMER_WIDE: ReadonlySet<string> = new Set(["interview", "ai_feedback", "coach_feedback", "merge_feedback", "first_guide", "guide"]);

/** 오늘 끝낸 앞 일의 줄 번호. 이어진 일이 아니면 null. `standing` 은 오늘까지 서 있는 줄 번호다. */
export function followsOf(line: DutyLine, facts: CustomerFacts, today: string, standing: ReadonlySet<string>): string | null {
  // 한 달 뒤의 안부 전화(`promise`)에서 바로 인터뷰하기로 하면 그 통화가 앞 일이다.
  const kinds = [...(BEFORE[line.kind] ?? []), ...(line.reason === "agreed_now" ? ["promise"] : [])];
  const done = (facts.doneToday ?? []).filter((one) => one.againOn === null && kinds.includes(one.kind)).sort((a, b) => b.at.localeCompare(a.at));
  if (done.length === 0) return null;
  // 끝낸 뒤에 다시 열린 앞 일은 아직 끝난 것이 아니다.
  if (CUSTOMER_WIDE.has(line.kind)) return done.find((one) => !standing.has(one.id))?.id ?? null;
  const outcomeId = outcomeIdOf(line, facts);
  const outcome = facts.outcomes?.find((o) => o.id === outcomeId);
  // 입금 줄은 청구 번호로 서므로, 짝지은 성과의 자리로 바꿔 견준다.
  const at = outcome && ofOutcome(outcome, facts.journeys ?? []);
  const [who, , target, attempt] = line.id.split("|");
  const ends = new Set([[target, attempt].join("|"), ...(at ? [joinKey(at.target, at.policy?.attempt ?? 1)] : [])]);
  const bucketKey = line.bucketKey ?? at?.policy?.bucketKey ?? null;
  const same = done.find(
    (one) =>
      [...ends].some((end) => one.id === [who, one.kind, end].join("|")) ||
      (bucketKey !== null && one.bucketKey === bucketKey) ||
      // 고객 한 곳과 한 통화에서 신청하기로 정한 정책이다.
      (line.kind === "apply" && one.bucketKey === null && line.facts.decidedOn === today),
  );
  return same?.id ?? null;
}
