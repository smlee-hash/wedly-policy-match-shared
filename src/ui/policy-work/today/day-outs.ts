// 새 「오늘 할 일」에서 고른 결과의 저장 — 결과마다 함께 적을 칸과, 저장할 것과, 다음 날짜에 올라올 일을 정한다. 그리지 않는다.
import { isValidDate, type OutcomeKind } from "../../../customer-outcome/judgment";
import { addBusinessDays, addDays } from "../../../serve/policy-deadline/business-days";
import { DISMISS_REASONS } from "../../../serve/policy-deadline/types";
import { DUTY_LIMITS } from "../../../serve/policy-duty/limits";
import type { DutyOutcomeId } from "../../../serve/policy-duty/today-types";
import { outcomeCards } from "../duty-say";
import { followUpAt, followUpOn, type DutySave, type DutyValues, type JourneySave } from "../work-api";
import { pickError, workFrom } from "../work-days";
import { longDay } from "../work-format";
import { missingField } from "./DayFields";
import type { DayField, DayFinish, DayValues } from "./day-types";
import { applyClosed, DECLINE_CHOICES, lastDay, LOST_CHOICES, payDay, type DueMoney, type OutPlace } from "./today-outs";

export type SaveWay = { via: "duty"; save: DutySave } | { via: "journey"; save: JourneySave };

/** 다음 날짜에 올라올 일. */
export interface DayNext {
  day: string;
  title: string;
}

export type DayPlan = SaveWay & {
  /** 「끝낸 일」과 알림에 적을 결과의 이름. */
  label: string;
  /** 바로 이어지는 일이 생기거나 정한 날이 없으면 null. */
  next: DayNext | null;
  outcome?: DutyOutcomeId;
  /** 고객에게 보냈다고 표시한 글. */
  sent?: string;
};

/** 신청을 마쳤다는 결과의 번호. 통화 결과가 아니라 서버의 결과 목록에는 없다. */
export const APPLIED = "applied";
/** 접수가 끝날 때까지 신청하지 못했다는 결과의 번호. */
export const NOT_APPLIED = "not_applied";

const NEXT_POLICY = "다음 정책 안내하기";
const CARE_CALL = "안부 전화하기";
const CALL_AGAIN = "다시 전화하기";
const PROMISED_CALL = "약속한 전화 하기";
const CALLBACK_BLANK = "다시 걸 날과 시각을 적으세요.";
const RESULT_CHECK = "심사 결과 확인하기";
const FEE_CHECK = "성공보수 입금 확인하기";
const NO_STAGE = "이 정책의 단계를 이 화면에서 바꿀 수 없습니다. 「정책」 탭에서 바꾸세요.";
const PICK_AGAIN = "이 일에는 그 결과를 저장할 수 없습니다. 결과를 다시 고르세요.";

/** 답을 정책 단계로 저장하는 종류. */
const ANSWER_KINDS: readonly string[] = ["guide", "first_guide", "answer"];
/** 정책이 붙어 있을 때 통화와 함께 정책 결정을 남기는 종류. */
const POLICY_DECIDE_KINDS: readonly string[] = ["promise", "check_in", "next_chance"];
/** 서버가 「안 받음」을 받지 않는 종류. 다음 근무일로 미룬다. */
const NO_MISSED: readonly string[] = ["fill"];
/** 부탁한 것을 받을 날을 저장하는 종류. */
const RECEIVE_KINDS: readonly string[] = ["docs", "basics"];

const onStage = ({ line, staged }: OutPlace): boolean => staged && ANSWER_KINDS.includes(line.kind);
const alsoDecides = ({ line }: OutPlace): boolean =>
  POLICY_DECIDE_KINDS.includes(line.kind) && Boolean(line.brief?.policy?.bucketKey);

const tomorrowOf = ({ line, today, isDayOff }: OutPlace): string => line.brief?.tomorrow ?? addBusinessDays(today, 1, isDayOff);
const againOf = ({ line, today, isDayOff }: OutPlace): string => line.brief?.againOn ?? addBusinessDays(today, DUTY_LIMITS.againWorkdays, isDayOff);
const careOf = ({ line, today, isDayOff }: OutPlace): string => line.brief?.careOn ?? workFrom(addDays(today, 30), isDayOff);

/** 부탁한 것을 확인할 날. 신청 마감을 넘기지 않는다. */
export function askByOf(place: OutPlace): string {
  const { line, today, isDayOff } = place;
  const day = line.brief?.askBy ?? addBusinessDays(today, DUTY_LIMITS.askWorkdays, isDayOff);
  const { max } = lastDay(place);
  return day > max ? max : day;
}

/** 고를 수 있는 마지막 날. 정책의 답을 기다릴 때만 마감이 코앞이어도 다음 근무일까지 한 번 준다. */
function limitOf(place: OutPlace, id: string): ReturnType<typeof lastDay> {
  const closeOn = place.line.applyEnd ?? (id === "think" && alsoDecides(place) ? (place.line.brief?.policy?.closeOn ?? null) : null);
  const target = closeOn !== place.line.applyEnd ? { ...place, line: { ...place.line, applyEnd: closeOn } } : place;
  const limit = lastDay(target);
  const next = tomorrowOf(place);
  return id === "think" && (onStage(place) || alsoDecides(place)) && limit.max < next ? { ...limit, max: next } : limit;
}

const tooLate = (closesOn: string | null): string =>
  closesOn ? `신청 마감이 ${longDay(closesOn)}이라 뒤로 미룰 수 없습니다. 오늘 다시 연락하세요.` : "뒤로 미룰 수 있는 날이 없습니다. 오늘 다시 연락하세요.";

/** 고객과 다시 이야기할 날을 고르는 결과. 고객이 말한 날은 우리가 짐작해 채우지 않으므로 `first` 가 없다. */
const DAY_RESULTS: Record<string, { label: string; first?: (place: OutPlace) => string; time: "must" | "may" | "none" }> = {
  think: { label: "다시 전화할 날", first: againOf, time: "may" },
  callback: { label: "고객이 말한 날", time: "must" },
  interview_later: { label: "인터뷰할 날", first: askByOf, time: "may" },
  interview_no: { label: "안부 전화할 날", first: careOf, time: "none" },
};

const wonField = (label: string, value?: number | null): DayField => ({ id: "amount", label, kind: "won", value: value ? String(value) : "" });

const pastField = (place: OutPlace, id: string, label: string, value = place.today): DayField => ({
  id,
  label,
  kind: "day",
  value,
  min: addDays(place.today, -365),
  max: place.today,
});

/** 결과를 고르면 바로 아래에 나올 칸. 적을 것이 없으면 빈 목록이다. */
export function dayFields(place: OutPlace, id: string, money: DueMoney | null = null): readonly DayField[] {
  const dated = DAY_RESULTS[id];
  if (dated) {
    const min = tomorrowOf(place);
    const last = limitOf(place, id).max;
    // 고를 날이 없어도 칸은 그린다. 저장할 수 없는 까닭은 `dayMiss` 가 말한다.
    const max = last < min ? min : last;
    const first = dated.first?.(place) ?? "";
    const value = first === "" ? "" : first < min ? min : first > max ? max : first;
    const day: DayField = { id: "date", label: dated.label, kind: "day", value, min, max };
    return dated.time === "none" ? [day] : [day, { id: "time", label: "시각", kind: "time", value: "", optional: dated.time === "may" }];
  }
  const { kind } = place.line;
  switch (id) {
    case "no":
      return onStage(place) || alsoDecides(place)
        ? [{ id: "reason", label: "안 하는 까닭", kind: "choice", value: "고객이 원하지 않음", choices: DECLINE_CHOICES }]
        : [];
    case NOT_APPLIED:
      return [{ id: "reason", label: "못 한 까닭", kind: "choice", value: "", choices: DECLINE_CHOICES }];
    case "won":
      return [{ id: "amount", label: "뽑힌 금액", kind: "won", value: "", zero: true, optional: true, placeholder: "모르면 비워 두세요" }];
    case "lost":
      // 틀린 까닭이 저장되지 않게 미리 고르지 않는다.
      return [{ id: "reason", label: "떨어진 까닭", kind: "choice", value: "", choices: LOST_CHOICES }];
    case "paid":
      return [pastField(place, "date", "들어온 날"), wonField("들어온 금액", kind === "received" ? money?.grant : money?.fee)];
    case "invoiced":
      return [wonField("청구한 금액", money?.fee)];
    case "got_all":
      // 빠진 날짜를 적는 일이다. 오늘로 짐작해 채우면 틀린 날이 저장된다.
      return kind === "fill" ? [pastField(place, "date", "실제로 한 날", "")] : [];
    default:
      return [];
  }
}

/** 신청을 마쳤을 때 적을 칸. 서버가 접수 번호를 꼭 받는다. */
export function applyFields(place: OutPlace, kinds: readonly { value: OutcomeKind; label: string }[] = []): readonly DayField[] {
  const { applyEnd } = place.line;
  return [
    { id: "receipt", label: "접수 번호", kind: "text", value: "", placeholder: "신청하고 받은 번호" },
    ...(applyClosed(place.line) ? [pastField(place, "on", "신청한 날", applyEnd ?? place.today)] : []),
    ...(kinds.length > 0 ? [{ id: "kind", label: "정책 종류", kind: "choice" as const, value: "", choices: kinds }] : []),
  ];
}

/** 적은 날로는 저장할 수 없는 까닭. 빈 칸은 칸마다 따로 알리므로 고객이 말한 날과 시각만 여기서 본다. */
export function dayMiss(place: OutPlace, id: string, values: DayValues): string | null {
  if (!DAY_RESULTS[id]) return null;
  const { today, isDayOff } = place;
  const limit = limitOf(place, id);
  if (limit.max <= today) return tooLate(limit.closesOn);
  const day = values.date ?? "";
  if (id === "callback" && (!day || !values.time)) return CALLBACK_BLANK;
  if (!day) return null;
  if (id === "think" && day > addDays(today, DUTY_LIMITS.delayMaxDays)) {
    return `다시 전화할 날은 ${DUTY_LIMITS.delayMaxDays}일 안에서 고르세요. 더 뒤로 미루면 오늘 할 일에 그대로 남습니다.`;
  }
  return pickError(day, today, limit, isDayOff) || null;
}

const byDuty = (save: DutySave, label: string, next: DayNext | null = null, outcome?: DutyOutcomeId): DayPlan => ({
  via: "duty",
  save,
  label,
  next,
  ...(outcome && { outcome }),
});
const byStage = (save: JourneySave, label: string, next: DayNext | null = null, outcome?: DutyOutcomeId): DayPlan => ({
  via: "journey",
  save,
  label,
  next,
  ...(outcome && { outcome }),
});
const finished = (label: string, outcome?: DutyOutcomeId, next: DayNext | null = null): DayPlan =>
  byDuty({ action: "save", values: {} }, label, next, outcome);
const later = (day: string, label: string, title: string, outcome?: DutyOutcomeId, time = ""): DayPlan =>
  byDuty({ action: "delay", values: { date: day, ...(time && { time }) } }, label, { day, title }, outcome);

const DUTY_MEMO_MAX = 1000;
const JOURNEY_MEMO_MAX = 500;

/** 통화 메모를 경로별 서버 상한에 맞게 다듬는다. */
const clampMemo = (text: string, max: number): string => (text.length > max ? text.slice(0, max) : text);

/** 이야기한 것을 기록한다. 서버가 받는 칸만 보낸다 — 다른 칸이 있으면 저장이 통째로 거절된다. */
function talkedPlan({ line }: OutPlace, label: string, outcome: DutyOutcomeId, next: DayNext | null, time = "", note = ""): DayPlan {
  const dated = line.fields.includes("date");
  if (next && !dated) return later(next.day, label, next.title, outcome, time);
  const trimmed = note.trim();
  const memoText = clampMemo(trimmed ? `통화 결과: ${label} — ${trimmed}` : `통화 결과: ${label}`, DUTY_MEMO_MAX);
  const values: DutyValues = {
    ...(line.fields.includes("memo") && { memo: memoText }),
    ...(next && { date: next.day, ...(time && { time }) }),
  };
  return byDuty({ action: "save", values }, label, next, outcome);
}

/** 고른 통화 결과에서 통화 메모를 서버로 실제 저장할 수 있는가. 저장하지 않는 결과에서는 입력란을 숨겨 유실을 막는다. */
export function callMemoSupported(place: OutPlace, id: string): boolean {
  const { line } = place;
  const stage = onStage(place);
  switch (id as DutyOutcomeId) {
    case "go":
      if (stage) return true;
      if (line.fields.includes("result")) return false;
      if (alsoDecides(place)) return line.fields.includes("memo");
      return line.fields.includes("memo");
    case "think":
      return stage || (line.fields.includes("date") && line.fields.includes("memo"));
    case "no":
      return stage || (alsoDecides(place) ? line.fields.includes("memo") : line.fields.includes("date") && line.fields.includes("memo"));
    case "missed":
      return line.kind !== "review" && line.bucketKey !== null && stage;
    case "interview_now":
    case "done":
      return line.fields.includes("memo");
    case "interview_later":
    case "interview_no":
      return line.fields.includes("date") && line.fields.includes("memo");
    default:
      return false;
  }
}

function missedPlan(place: OutPlace, note = ""): DayPlan | string {
  // 결과 발표는 기관이 정하는 일이라 전화를 안 받았다고 미루지 않는다.
  if (place.line.kind === "review") return PICK_AGAIN;
  const label = "전화를 안 받음";
  const next = { day: tomorrowOf(place), title: CALL_AGAIN };
  // 정책 번호가 없는 차례 안내는 고객사 전체의 부재라 할 일 표시로 내일 다시 올린다.
  if (place.line.bucketKey !== null && onStage(place)) {
    const trimmed = note.trim();
    return byStage(
      { action: "later", kind: "missed", followUpAt: followUpAt(next.day, "am"), ...(trimmed && { memo: clampMemo(trimmed, JOURNEY_MEMO_MAX) }) },
      label,
      next,
      "missed",
    );
  }
  if (NO_MISSED.includes(place.line.kind)) return later(next.day, label, next.title);
  return byDuty({ action: "missed", values: {} }, label, next, "missed");
}

/** 부탁하고 기다린다. 확인할 날에 다시 올라온다. */
function waitPlan(place: OutPlace): DayPlan | string {
  const { line, today } = place;
  const day = askByOf(place);
  if (day <= today) return tooLate(lastDay(place).closesOn);
  const label = "카톡으로 부탁하고 기다림";
  const title = "부탁한 것을 받았는지 확인하기";
  if (!RECEIVE_KINDS.includes(line.kind) || !line.fields.includes("date")) return later(day, label, title, "asked_again");
  return byDuty({ action: "save", values: { date: day } }, label, { day, title }, "asked_again");
}

function donePlan(place: OutPlace): DayPlan | string {
  switch (place.line.kind) {
    case "interview":
      return finished("인터뷰 마침");
    case "ai_feedback":
      return finished("AI 피드백 확인");
    case "coach_feedback":
      return finished(place.line.reason === "coach_waiting" ? "강사 답 확인함" : "강사에게 물어볼 것 없음");
    case "merge_feedback":
      return finished("넣을 할 일 없음");
    case "docs":
    case "basics":
    case "apply":
      return finished("모두 받음", "got_all");
    case "contract":
      // 선정 알림은 통화로 끝낸 기록을 남긴다. 비융자는 7단계(입금)로 넘어가고, 융자·보증은 다시 확인할 날에 올라온다.
      return finished("대표님께 알림");
    default:
      return PICK_AGAIN;
  }
}

function chosenPlan(place: OutPlace, count: number): DayPlan | string {
  const { line, today, isDayOff } = place;
  if (count === 0) return "하나 이상 고르세요.";
  if (line.kind === "merge_feedback") return finished(`할 일 ${count}개 넣음`);
  if (line.kind !== "coach_feedback") return PICK_AGAIN;
  return finished(`질문 ${count}개 보냄`, undefined, { day: addBusinessDays(today, DUTY_LIMITS.coachAnswerWorkdays, isDayOff), title: "강사 답 확인하기" });
}

/** 들은 답이 조건에 맞지 않아 이 정책을 끝낸다. */
function stopPlan(place: OutPlace, answer: string): DayPlan | string {
  if (!place.staged) return NO_STAGE;
  const label = `신청 안 함: ${answer}`;
  return byStage({ action: "decide", decision: "exclude", dismissReason: "자격이 안 됨", memo: label }, label, { day: tomorrowOf(place), title: NEXT_POLICY }, "no");
}

function appliedPlan(place: OutPlace, values: DayValues): DayPlan | string {
  const { line, staged, today, isDayOff } = place;
  if (!staged) return NO_STAGE;
  const receiptNo = (values.receipt ?? "").trim();
  if (!receiptNo) return "접수 번호를 적으세요.";
  if (receiptNo.length > 100) return "접수 번호는 100자까지 적을 수 있습니다.";
  const appliedOn = values.on || today;
  if (!isValidDate(appliedOn) || appliedOn > today) return "신청한 날은 오늘까지만 고를 수 있습니다.";
  const resultOn = line.brief?.policy?.resultOn;
  const day = resultOn && resultOn > today ? resultOn : workFrom(addDays(appliedOn, DUTY_LIMITS.resultDays), isDayOff);
  const kind = (values.kind || null) as OutcomeKind | null;
  return byStage({ action: "apply", uploadId: null, receiptNo, appliedOn, kind }, "신청함", { day: day > today ? day : tomorrowOf(place), title: RESULT_CHECK });
}

/** 남은 정책이 있으면 다음 근무일에 그 정책을 안내한다. */
function nextPolicyOf(place: OutPlace): DayNext | null {
  const other = place.line.brief?.others[0];
  return other ? { day: tomorrowOf(place), title: `${other.name} 안내하기` } : null;
}

/** 까닭을 적고 이 정책을 끝낸다. */
function endPolicyPlan(place: OutPlace, label: string, reason: string, outcome?: DutyOutcomeId, note = ""): DayPlan | string {
  if (!place.staged) return NO_STAGE;
  const dismissReason = DISMISS_REASONS.find((one) => one === reason);
  if (!dismissReason) return "안 하는 까닭을 고르세요.";
  const trimmed = note.trim();
  return byStage(
    { action: "decide", decision: "exclude", dismissReason, ...(trimmed && { memo: clampMemo(trimmed, JOURNEY_MEMO_MAX) }) },
    label,
    nextPolicyOf(place),
    outcome,
  );
}

/** 신청하지 않기로 했다. 남은 정책이 없으면 안부 전화할 날을 잡는다. */
function declinedPlan(place: OutPlace, label: string, reason: string, note = ""): DayPlan | string {
  if (onStage(place)) return endPolicyPlan(place, label, reason, "no", note);
  const next = nextPolicyOf(place) ?? { day: againOf(place), title: CARE_CALL };
  if (!alsoDecides(place)) return talkedPlan(place, label, "no", next, "", note);
  const dismissReason = DISMISS_REASONS.find((one) => one === reason);
  if (!dismissReason) return "안 하는 까닭을 고르세요.";
  const { line } = place;
  const trimmed = note.trim();
  const memoText = clampMemo(trimmed ? `통화 결과: ${label} — ${trimmed}` : `통화 결과: ${label}`, DUTY_MEMO_MAX);
  const values: DutyValues = {
    ...(line.fields.includes("memo") && { memo: memoText }),
    ...(line.fields.includes("date") && { date: next.day }),
    reason: dismissReason,
  };
  return byDuty({ action: "save", values }, label, next, "no");
}

function thinkPlan(place: OutPlace, label: string, day: string, time: string, note = ""): DayPlan {
  const next = { day, title: "생각해 봤는지 전화하기" };
  if (!onStage(place)) return talkedPlan(place, label, "think", next, time, note);
  const trimmed = note.trim();
  return byStage(
    {
      action: "decide",
      decision: "hold",
      followUpAt: time ? followUpOn(day, time) : followUpAt(day, "am"),
      ...(trimmed && { memo: clampMemo(trimmed, JOURNEY_MEMO_MAX) }),
    },
    label,
    next,
    "think",
  );
}

function resultPlan(place: OutPlace, id: string, values: DayValues): DayPlan | string {
  if (id === APPLIED || id === NOT_APPLIED) {
    if (place.line.kind !== "apply") return PICK_AGAIN;
    return id === APPLIED ? appliedPlan(place, values) : (missingField(dayFields(place, id), values) ?? endPolicyPlan(place, "신청하지 못함", values.reason ?? ""));
  }
  const label = outcomeCards(place.line).find((card) => card.id === id)?.title;
  if (!label) return PICK_AGAIN;
  const late = dayMiss(place, id, values) ?? missingField(dayFields(place, id), values);
  if (late) return late;

  const { line, today } = place;
  const { date = "", time = "", amount = "", reason = "", memo = "" } = values;
  const tomorrow = tomorrowOf(place);
  switch (id as DutyOutcomeId) {
    case "go":
      if (onStage(place)) {
        const trimmed = memo.trim();
        return byStage({ action: "decide", decision: "go", ...(trimmed && { memo: clampMemo(trimmed, JOURNEY_MEMO_MAX) }) }, label, null, "go");
      }
      // 답을 받는 일은 메모 대신 고른 답을 받는다.
      if (line.fields.includes("result")) return byDuty({ action: "save", values: { result: "go" } }, label, null, "go");
      if (alsoDecides(place)) return talkedPlan(place, label, "go", null, "", memo);
      return talkedPlan(place, label, "go", line.fields.includes("date") ? { day: askByOf(place), title: "부탁한 것을 받았는지 확인하기" } : null, "", memo);
    case "think":
      return thinkPlan(place, label, date, time, memo);
    case "no":
      return declinedPlan(place, label, reason, memo);
    case "callback":
      return byDuty({ action: "callback", values: { date, time } }, label, { day: date, title: PROMISED_CALL }, "callback");
    case "missed":
      return missedPlan(place, memo);
    case "interview_now":
      return talkedPlan(place, label, "interview_now", null, "", memo);
    case "interview_later":
      return talkedPlan(place, label, "interview_later", { day: date, title: "기업상태표 인터뷰 하기" }, time, memo);
    case "interview_no":
      return talkedPlan(place, label, "interview_no", { day: date, title: CARE_CALL }, "", memo);
    case "won":
      return byDuty({ action: "save", values: { result: "approved", ...(amount ? { amount } : {}) } }, label, null, "won");
    case "lost":
      return byDuty({ action: "save", values: { result: "rejected", reason } }, label, { day: tomorrow, title: NEXT_POLICY }, "lost");
    case "waiting":
      return later(tomorrow, label, RESULT_CHECK, "waiting");
    case "paid":
      // 지원금이면 청구할 일이 바로 이어지고, 성공보수면 이 정책이 끝나 다음 정책을 안내한다.
      return byDuty({ action: "save", values: { date, amount } }, label, line.kind === "received" ? null : { day: tomorrow, title: NEXT_POLICY }, "paid");
    case "unpaid":
      return later(tomorrow, label, line.kind === "paid" ? FEE_CHECK : "지원금 입금 확인하기", "unpaid");
    case "invoiced":
      return byDuty({ action: "save", values: { date: today, amount } }, label, { day: line.brief?.paidCheckOn ?? payDay(place), title: FEE_CHECK }, "invoiced");
    case "got_all":
      // 빠진 날짜를 적은 것은 고객과 나눈 이야기가 아니므로 결과를 함께 보내지 않는다.
      return line.kind === "fill" ? byDuty({ action: "save", values: { date } }, "날짜 적음") : donePlan(place);
    case "asked_again":
      return waitPlan(place);
    case "done":
      return talkedPlan(place, label, "done", null, "", memo);
  }
}

function planOf(place: OutPlace, end: DayFinish): DayPlan | string {
  switch (end.how) {
    case "result":
      return resultPlan(place, end.id, end.values);
    case "missed":
      return missedPlan(place);
    case "wait":
      return waitPlan(place);
    case "done":
      return donePlan(place);
    case "chosen":
      return chosenPlan(place, end.ids.length);
    case "stop":
      return stopPlan(place, end.answer);
  }
}

/** 끝낸 방법을 저장할 것으로 바꾼다. 저장할 수 없으면 그 까닭을 글로 돌려준다. */
export function dayPlan(place: OutPlace, end: DayFinish): DayPlan | string {
  const made = planOf(place, end);
  return typeof made === "string" || !end.sent ? made : { ...made, sent: end.sent.text };
}
