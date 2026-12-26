// 「언제 다시 볼까요?」의 날짜 규칙 — 내일부터, 근무일만, 신청 마감 전 마지막 근무일까지. 서버의 근무일 함수를 그대로 쓴다.
import { isValidDate } from "../../customer-outcome/judgment";
import type { WorkStage } from "../../serve/policy-work/stage";
import { addBusinessDays, addDays, isWeekend, subBusinessDays, type IsDayOff } from "../../serve/policy-deadline/business-days";
import { type BitText, dayWithWeek, longDay } from "./work-format";

const YEAR = 365;
const isMonday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 1;

export const dayOffOf = (daysOff: readonly string[]): IsDayOff => {
  const off = new Set(daysOff);
  return (day) => isWeekend(day) || off.has(day);
};

/** 그날이 쉬는 날이면 다음 근무일. */
export const workFrom = (day: string, isDayOff: IsDayOff): string => (isDayOff(day) ? addBusinessDays(day, 1, isDayOff) : day);

/** 「다음 주쯤」 · 「다음 달쯤」 범위의 첫 근무일과 「날짜를 말하지 않음」의 근무일 20일 뒤 — 서버가 잡는 날과 같다. 저장은 날짜가 아니라 고른 말로 보낸다. */
export function whenDays(today: string, isDayOff: IsDayOff): Partial<Record<string, string>> {
  const monday = addDays(today, (8 - new Date(`${today}T00:00:00Z`).getUTCDay()) % 7 || 7);
  const [year, month] = today.split("-").map(Number) as [number, number];
  const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  return { next_week: workFrom(monday, isDayOff), next_month: workFrom(nextMonth, isDayOff), unknown: addBusinessDays(today, 20, isDayOff) };
}

/** 미룰 수 있는 마지막 날. 신청 전(1~4단계)이고 마감이 있으면 마감 전 마지막 근무일, 아니면 1년 안 마지막 근무일. */
export function lastDelayDay(at: { stage: WorkStage; applyEnd: string | null } | null, today: string, isDayOff: IsDayOff): { max: string; closesOn: string | null } {
  if (at && at.stage <= 4 && isValidDate(at.applyEnd)) {
    const max = subBusinessDays(at.applyEnd, 1, isDayOff);
    return { max: max < today ? today : max, closesOn: at.applyEnd };
  }
  return { max: subBusinessDays(addDays(today, YEAR + 1), 1, isDayOff), closesOn: null };
}

/** 할 일 판에서 미룰 때의 마감. 이미 지난 접수 마감은 미루기를 막지 않는다(서버와 같다). */
export const dutyDelayAt = (line: { applyEnd: string | null }, today: string): { stage: WorkStage; applyEnd: string } | null =>
  line.applyEnd !== null && line.applyEnd >= today ? { stage: 1, applyEnd: line.applyEnd } : null;

export interface DelayChoice {
  key: "am" | "pm" | "day" | "monday";
  name: string;
  day: string;
  part: "am" | "pm" | null;
  /** 마감을 넘겨 누를 수 없다. */
  off: boolean;
}

/** 바로 저장되는 단추들. `halves` 면 오전 · 오후로 나눈다. 다음 월요일이 앞의 날과 겹치거나 쉬는 날이면 그다음 월요일이다. */
export function delayChoices(today: string, max: string, isDayOff: IsDayOff, halves: boolean): DelayChoice[] {
  const next = addBusinessDays(today, 1, isDayOff);
  const near = !halves ? "다음 근무일" : next === addDays(today, 1) ? "내일" : "다음 근무일";
  let monday = addDays(today, 1);
  let skipped = false;
  while (!isMonday(monday) || monday === next || isDayOff(monday)) {
    skipped ||= isMonday(monday);
    monday = addDays(monday, 1);
  }
  const choice = (key: DelayChoice["key"], name: string, day: string, part: DelayChoice["part"] = null): DelayChoice => ({ key, name, day, part, off: day > max });
  return [
    ...(halves ? [choice("am", `${near} 오전`, next, "am"), choice("pm", `${near} 오후`, next, "pm")] : [choice("day", near, next)]),
    choice("monday", skipped ? "그다음 월요일" : "다음 월요일", monday),
  ];
}

/** 고를 수 없는 날이면 까닭 한 줄, 고를 수 있으면 빈 글. */
export function pickError(day: string, today: string, limit: { max: string; closesOn: string | null }, isDayOff: IsDayOff): string {
  if (!isValidDate(day)) return "날짜를 골라 주세요.";
  if (day <= today) return "내일부터 고를 수 있습니다.";
  if (day > limit.max) return `${limit.closesOn ? `신청 마감이 ${longDay(limit.closesOn)}이라 ` : ""}${dayWithWeek(limit.max)}까지만 고를 수 있습니다.`;
  if (!isDayOff(day)) return "";
  const next = workFrom(day, isDayOff);
  return `${dayWithWeek(day)}은 쉬는 날입니다. ${dayWithWeek(next > limit.max ? limit.max : next)}처럼 근무일을 골라 주세요.`;
}

/** 막힌 건을 다시 볼 날 — 3일 뒤. 쉬는 날이면 다음 근무일, 마감이 가까우면 마감 전 마지막 근무일. */
export function stuckDay(today: string, max: string, isDayOff: IsDayOff): string {
  const day = workFrom(addDays(today, 3), isDayOff);
  return day > max ? max : day;
}

/** 안내 기한은 미뤄도 바뀌지 않는다. 다시 볼 날이 그보다 뒤면 저장하기 전에 알려 준다. */
export function guideDueText(guideDue: string | null, today: string, day: string): BitText | null {
  if (!isValidDate(guideDue)) return null;
  if (guideDue < today) return { text: `안내 기한 ${longDay(guideDue)}이 이미 지났습니다`, tone: "red" };
  return day > guideDue ? { text: `안내 기한 ${longDay(guideDue)}을 넘깁니다`, tone: "yellow" } : { text: `안내 기한은 ${longDay(guideDue)}입니다`, tone: "gray" };
}
