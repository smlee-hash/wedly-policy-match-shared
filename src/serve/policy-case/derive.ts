/**
 * 원본 한 벌 → 사례 줄(정책별 노하우, NO.1092). 저장된 줄과 달라진 것만 돌려준다.
 *
 * 지금 도전은 단계 줄이 정본이고, 지난 도전은 기록 줄과 성과 줄로 되짚는다.
 * 순수 함수다. 시각은 받아서 쓴다.
 */
import { kstDateKey } from "../policy-deadline/kst";
import { DISMISS_REASONS } from "../policy-deadline/types";
import { BAND_KEYS, bandsOf, checkKeysOf, parseDateKey } from "./bands";
import { isBlockerKind } from "./blockers";
import { countedEvents, firstOf, lastDecide, lastOf, lastResult } from "./ledger";
import type {
  CaseBands,
  CaseEvent,
  CaseFacts,
  CaseJourney,
  CaseOutcome,
  CaseResult,
  CaseReview,
  CaseSource,
  CaseWrite,
  StageDays,
  StoredCase,
} from "./types";

const WON_STAGES: ReadonlySet<string> = new Set(["selected", "guaranteed", "received"]);
const DAY_MS = 86_400_000;
const NO_DAYS: StageDays = { toDecide: null, toApply: null, toResult: null };

/**
 * 도전 하나의 상태.
 * open = 신청하기로 했거나 신청했고 아직 안 끝남 · unknown = 지난 도전인데 결과를 모름 · none = 사례 없음.
 */
type State = CaseResult | "open" | "unknown" | "none";

/** 도전 하나를 계산할 때 쓰는 것. */
interface Attempt {
  attempt: number;
  current: boolean;
  /** 이 도전의 유효한 기록 줄. */
  events: CaseEvent[];
  outcomes: CaseOutcome[];
  review: CaseReview | null;
  decide: CaseEvent | null;
  /** 유효한 결과 기록과 그 값. */
  recorded: { result: CaseResult; at: Date } | null;
}

function lastWhere<T>(list: readonly T[], test: (item: T) => boolean): T | null {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (test(list[i])) return list[i];
  }
  return null;
}

function recordedOf(event: CaseEvent | null): Attempt["recorded"] {
  if (!event) return null;
  const { result, at } = event;
  return result === "approved" || result === "rejected" || result === "dropped" ? { result, at } : null;
}

function attemptOf(source: CaseSource, events: readonly CaseEvent[], attempt: number): Attempt {
  return {
    attempt,
    current: attempt === source.journey.attempt,
    events: events.filter((event) => event.attempt === attempt),
    outcomes: source.outcomes.filter((outcome) => outcome.attempt === attempt),
    review: lastWhere(source.reviews, (review) => review.attempt === attempt),
    decide: lastDecide(events, attempt),
    recorded: recordedOf(lastResult(events, attempt)),
  };
}

/* ───────── 상태 ───────── */

function currentState(journey: CaseJourney): State {
  switch (journey.stage) {
    case "closed":
      if (journey.result === "approved" || journey.result === "rejected") return journey.result;
      if (journey.result === "dropped") return journey.appliedAt ? "dropped" : "excluded";
      return "open";
    case "decided":
      if (journey.decision === "exclude") return "excluded";
      return journey.decision === "go" ? "open" : "none";
    case "applied":
      return "open";
    default:
      return "none";
  }
}

/** 성과 줄에 적힌 신청한 날. 날짜로 읽히지 않는 글은 없는 것으로 본다. */
function outcomeAppliedDate(outcomes: readonly CaseOutcome[]): Date | null {
  return parseDateKey(lastWhere(outcomes, (outcome) => parseDateKey(outcome.appliedAt) !== null)?.appliedAt);
}

/** 결과가 정해진 성과 줄 가운데 마지막 것. */
function settledOutcome(outcomes: readonly CaseOutcome[]): CaseOutcome | null {
  return lastWhere(outcomes, (outcome) => outcome.stage === "failed" || WON_STAGES.has(outcome.stage));
}

function outcomeResult(outcome: CaseOutcome | null): CaseResult | null {
  if (!outcome) return null;
  if (outcome.stage !== "failed") return "approved";
  return outcome.failureCategory === "gaveup" ? "dropped" : "rejected";
}

function pastState(work: Attempt, stored: StoredCase | undefined): State {
  // 기록이 쌓이기 전에 끝난 옛 건은 되짚을 것이 없다. 다시 도전하면 단계 줄도 비므로 끝난 때 저장한 결과를 믿는다.
  if (stored?.result && !stored.outcomeId && work.events.length === 0 && work.outcomes.length === 0) {
    return stored.result;
  }
  const result =
    work.recorded?.result ??
    outcomeResult(settledOutcome(work.outcomes)) ??
    (work.decide?.decision === "exclude" ? "excluded" : null);
  if (result === "dropped") {
    const applied =
      lastOf(work.events, work.attempt, "apply") !== null || outcomeAppliedDate(work.outcomes) !== null;
    if (!applied) return "excluded";
  }
  return result ?? "unknown";
}

/* ───────── 칸 ───────── */

/** 지난 도전의 성과 줄에 적힌 끝난 날. */
function outcomeClosedDate(outcomes: readonly CaseOutcome[]): Date | null {
  const outcome = settledOutcome(outcomes);
  if (!outcome) return null;
  const [first, second] =
    outcome.stage === "failed" ? [outcome.failedAt, outcome.selectedAt] : [outcome.selectedAt, outcome.failedAt];
  return parseDateKey(first) ?? parseDateKey(second);
}

function closedAtOf(work: Attempt, state: State, journey: CaseJourney): Date | null {
  if (state === "open" || state === "none") return null;
  if (work.current) return journey.closedAt ?? (state === "excluded" ? journey.decidedAt : null);
  return (
    work.recorded?.at ??
    outcomeClosedDate(work.outcomes) ??
    work.decide?.at ??
    work.events[work.events.length - 1]?.at ??
    null
  );
}

/** 한국 달력 날짜의 차이. 한쪽을 모르거나 거꾸로면 null — 0 으로 메우지 않는다. */
function daysBetween(from: Date | null | undefined, to: Date | null | undefined): number | null {
  if (!from || !to) return null;
  const days = (Date.parse(kstDateKey(to)) - Date.parse(kstDateKey(from))) / DAY_MS;
  return days >= 0 ? days : null;
}

/** 신청한 날: 성과 줄 → (지금 도전이면) 단계 줄 → 신청 기록. */
function appliedDateOf(work: Attempt, journey: CaseJourney): Date | null {
  return (
    outcomeAppliedDate(work.outcomes) ??
    (work.current ? journey.appliedAt : null) ??
    lastOf(work.events, work.attempt, "apply")?.at ??
    null
  );
}

/** 안내한 날: 답이 있으면 그 답을 이끈(답보다 늦지 않은) 마지막 안내. */
function guidedDateOf(work: Attempt, journey: CaseJourney): Date | null {
  const answered = work.decide?.at.getTime() ?? Number.POSITIVE_INFINITY;
  const guide = lastWhere(work.events, (event) => event.action === "guide" && event.at.getTime() <= answered);
  return guide?.at ?? (work.current && work.attempt === 1 ? journey.guidedAt : null);
}

function stageDaysOf(work: Attempt, result: CaseResult | null, journey: CaseJourney, closedAt: Date | null): StageDays {
  const guided = guidedDateOf(work, journey);
  const applied = appliedDateOf(work, journey);
  return {
    toDecide: daysBetween(guided, work.decide?.at),
    toApply: work.decide?.decision === "go" ? daysBetween(work.decide.at, applied) : null,
    toResult: result !== null && result !== "excluded" ? daysBetween(applied, closedAt) : null,
  };
}

/** 「정한 이유: 자유 글」 꼴에서 정한 이유만. 자유 글에는 이름·연락처가 섞일 수 있어 옮기지 않는다. */
const dismissReasonIn = (text: string) => {
  const head = text.split(":", 1)[0].trim();
  return DISMISS_REASONS.find((reason) => reason === head) ?? "";
};

/**
 * 「신청 안 함」으로 고른 이유. 정한 이유로 읽히지 않으면 빈 글(모름)이다.
 * 답이 「신청 안 함」일 때 적은 글만 까닭이다 — 「신청하기로」나 「보류」에 적은 글은 까닭이 아니다.
 */
function dismissReasonOf(work: Attempt, journey: CaseJourney): string {
  const now = work.current && journey.decision === "exclude" ? dismissReasonIn(journey.decisionReason) : "";
  return now || (work.decide?.decision === "exclude" ? dismissReasonIn(work.decide.note) : "");
}

/** 사람이 확인하거나 고친 글, 또는 확인을 기다리는 글이 있는 줄. */
function hasText(row: StoredCase): boolean {
  return row.shareStatus !== "none" || row.confirmedAt !== null || row.editedAt !== null;
}

const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** 확인한 글이 바탕으로 삼은 원본이 달라졌는가. */
function sourceChanged(stored: StoredCase, result: CaseResult, reviewedAt: Date | null): boolean {
  const shownAgain = stored.hiddenAt !== null && hasText(stored);
  const resultMoved = stored.shareStatus === "shared" && stored.result !== null && stored.result !== result;
  const reviewedAfterConfirm =
    reviewedAt !== null &&
    stored.confirmedAt !== null &&
    !sameTime(stored.reviewedAt, reviewedAt) &&
    reviewedAt.getTime() > stored.confirmedAt.getTime();
  return shownAgain || resultMoved || reviewedAfterConfirm;
}

/** 결과와 결과에 딸린 칸을 비우고 감춘다. 다른 칸과 글은 그대로다. */
function hidden(facts: CaseFacts, now: Date): CaseFacts {
  return {
    ...facts,
    result: null,
    closedAt: null,
    rejectKind: "",
    dismissReason: "",
    outcomeId: null,
    stageDays: NO_DAYS,
    hiddenAt: facts.hiddenAt ?? now,
  };
}

function factsOf(
  source: CaseSource,
  work: Attempt,
  state: State,
  stored: StoredCase | undefined,
  now: Date,
): CaseFacts {
  const { journey, bucket, match, profile } = source;
  const result = state === "open" || state === "unknown" || state === "none" ? null : state;
  // 다시 도전해도 앞 줄은 끝난 때 그대로다. 결과가 뒤집힌 때만 새로 잰다.
  const kept = !work.current && stored && stored.result !== null && stored.result === result ? stored : null;
  const closedAt = kept ? kept.closedAt : closedAtOf(work, state, journey);

  // 범주 · 판정은 새 줄이거나, 새 답(없으면 첫 신청)이 왔거나, 끝난 때에만 다시 찍는다.
  const answeredAt = (work.decide ?? firstOf(work.events, work.attempt, "apply"))?.at;
  const answeredAnew =
    answeredAt !== undefined && answeredAt.getTime() > (stored?.stampedAt?.getTime() ?? Number.NEGATIVE_INFINITY);
  const closedAnew = result !== null && (stored?.result === null || !sameTime(stored?.closedAt ?? null, closedAt));
  const stamp = !kept && (stored === undefined || answeredAnew || closedAnew);

  const reviewedAt = work.review?.updatedAt ?? null;
  // 「중간에 그만둠」은 탈락한 까닭이 아니다.
  const failed = lastWhere(
    work.outcomes,
    (outcome) => outcome.stage === "failed" && outcome.failureCategory !== "gaveup",
  );
  const facts: CaseFacts = {
    attempt: work.attempt,
    policyTitle: bucket?.title ?? stored?.policyTitle ?? "",
    category: bucket?.category ?? stored?.category ?? "",
    agency: bucket?.agency ?? stored?.agency ?? "",
    result,
    closedAt,
    bands: stamp && profile ? bandsOf(profile, closedAt ?? now) : (stored?.bands ?? {}),
    tier: stamp && match ? (match.tier ?? "") : (stored?.tier ?? ""),
    checkKeys: stamp && match ? checkKeysOf(match.checkItems) : (stored?.checkKeys ?? []),
    stampedAt: stamp ? now : (stored?.stampedAt ?? null),
    blockerKinds: [...new Set((work.review?.blockerKinds ?? []).filter(isBlockerKind))],
    reviewedAt,
    rejectKind: result === "rejected" ? (failed?.failureCategory ?? "") : "",
    dismissReason: kept ? kept.dismissReason : result === "excluded" ? dismissReasonOf(work, journey) : "",
    outcomeId: work.outcomes[work.outcomes.length - 1]?.id ?? null,
    stageDays: kept ? kept.stageDays : stageDaysOf(work, result, journey, closedAt),
    hiddenAt: result === null ? (stored?.hiddenAt ?? null) : null,
    sourceChangedAt:
      result !== null && stored && sourceChanged(stored, result, reviewedAt) ? now : (stored?.sourceChangedAt ?? null),
  };
  return result === null && stored && hasText(stored) ? hidden(facts, now) : facts;
}

/* ───────── 저장된 줄과 견주기 ───────── */

const equalBands = (a: CaseBands, b: CaseBands) => BAND_KEYS.every((key) => a[key] === b[key]);
const equalList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);
const equalDays = (a: StageDays, b: StageDays) =>
  a.toDecide === b.toDecide && a.toApply === b.toApply && a.toResult === b.toResult;

type Changed = Extract<CaseWrite, { kind: "update" }>["changed"];

function changedOf(before: CaseFacts, after: CaseFacts): Changed {
  const changed: Changed = {};
  if (before.policyTitle !== after.policyTitle) changed.policyTitle = after.policyTitle;
  if (before.category !== after.category) changed.category = after.category;
  if (before.agency !== after.agency) changed.agency = after.agency;
  if (before.result !== after.result) changed.result = after.result;
  if (!sameTime(before.closedAt, after.closedAt)) changed.closedAt = after.closedAt;
  if (!equalBands(before.bands, after.bands)) changed.bands = after.bands;
  if (before.tier !== after.tier) changed.tier = after.tier;
  if (!equalList(before.checkKeys, after.checkKeys)) changed.checkKeys = after.checkKeys;
  if (!sameTime(before.stampedAt, after.stampedAt)) changed.stampedAt = after.stampedAt;
  if (!equalList(before.blockerKinds, after.blockerKinds)) changed.blockerKinds = after.blockerKinds;
  if (!sameTime(before.reviewedAt, after.reviewedAt)) changed.reviewedAt = after.reviewedAt;
  if (before.rejectKind !== after.rejectKind) changed.rejectKind = after.rejectKind;
  if (before.dismissReason !== after.dismissReason) changed.dismissReason = after.dismissReason;
  if (!equalDays(before.stageDays, after.stageDays)) changed.stageDays = after.stageDays;
  if (before.outcomeId !== after.outcomeId) changed.outcomeId = after.outcomeId;
  if (!sameTime(before.hiddenAt, after.hiddenAt)) changed.hiddenAt = after.hiddenAt;
  if (!sameTime(before.sourceChangedAt, after.sourceChangedAt)) changed.sourceChangedAt = after.sourceChangedAt;
  return changed;
}

/** 달라진 칸이 있을 때만 고치는 쓰기 하나. */
function updates(stored: StoredCase, facts: CaseFacts): CaseWrite[] {
  const changed = changedOf(stored, facts);
  return Object.keys(changed).length > 0 ? [{ kind: "update", id: stored.id, changed }] : [];
}

/** 이 건의 모든 도전 사례 줄을 다시 계산한다. */
export function deriveCases(source: CaseSource, now: Date): CaseWrite[] {
  const { journey, stored: rows } = source;
  const events = countedEvents(source.events);
  const writes: CaseWrite[] = [];

  for (let attempt = 1; attempt <= journey.attempt; attempt += 1) {
    const work = attemptOf(source, events, attempt);
    const stored = rows.find((row) => row.attempt === attempt);
    // 지난 도전에 남은 것이 하나도 없으면 줄을 만들지 않는다.
    if (!work.current && !stored && work.events.length === 0 && work.outcomes.length === 0) continue;

    const state = work.current ? currentState(journey) : pastState(work, stored);
    if (state === "none") {
      if (!stored) continue;
      if (hasText(stored)) writes.push(...updates(stored, hidden(stored, now)));
      else writes.push({ kind: "delete", id: stored.id });
      continue;
    }

    const facts = factsOf(source, work, state, stored, now);
    if (stored) writes.push(...updates(stored, facts));
    else writes.push({ kind: "create", facts });
  }

  // 「다시 도전」을 되돌려 없어진 도전.
  for (const row of rows) {
    if (row.attempt > journey.attempt) writes.push({ kind: "delete", id: row.id });
  }
  return writes;
}
