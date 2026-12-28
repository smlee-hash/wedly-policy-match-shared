// 다섯 탭이 함께 쓰는 이름과 날짜 글. 같은 날짜가 탭마다 다른 말로 보이지 않게 한 곳에서 만든다.
import { daysBetween, isValidDate } from "../../../customer-outcome/judgment";
import { CUSTOMER_STAGES } from "../../../serve/policy-duty/today-types";
import { CARD_LABEL, CUSTOMER_STAGE_LABEL } from "../duty-text";
import { longDay } from "../work-format";

/** 「오늘 할 일」 위쪽 단추가 서는 차례와 이름. */
export { DUTY_CARDS as KIND_ORDER } from "../../../serve/policy-duty/today-types";

export const KIND_NAME = CARD_LABEL;

/** 고객이 지나는 일곱 단계. */
export const STAGES: readonly string[] = CUSTOMER_STAGES.map((stage) => CUSTOMER_STAGE_LABEL[stage]);

const WEEK = ["일", "월", "화", "수", "목", "금", "토"] as const;
/** 12월 28일(월) */
export const dayText = (day: string): string => `${longDay(day)}(${WEEK[new Date(`${day}T00:00:00Z`).getUTCDay()]})`;

/** 지난 이야기의 날짜. 오늘이면 「오늘」, 아니면 요일 없이 「12월 24일」. */
export const talkDayText = (day: string, today: string): string => (day === today ? "오늘" : longDay(day));

/** 「오늘」 「3일 남음」 「2일 지남」. */
export function leftText(day: string, today: string): string {
  const n = daysBetween(today, day);
  if (n === 0) return "오늘";
  return n > 0 ? `${n}일 남음` : `${-n}일 지남`;
}

export type CloseTone = "rose" | "yellow" | "neutral";
/** 마감이 3일 안이면(지났어도) 빨강, 10일 안이면 노랑, 그보다 멀면 회색. */
export function closeTone(day: string, today: string): CloseTone {
  const n = daysBetween(today, day);
  if (n <= 3) return "rose";
  return n <= 10 ? "yellow" : "neutral";
}

/** 마감이 가까운 차례. 마감 날짜가 없는 것은 맨 뒤이고, 같은 날이면 온 차례 그대로다. */
export function byClose<T extends { close: string | null }>(items: readonly T[]): T[] {
  const key = ({ close }: T): string => (isValidDate(close) ? close : "9999-12-31");
  return [...items].sort((a, b) => key(a).localeCompare(key(b)));
}

/** 앞말의 받침에 맞는 토씨. 숫자·영문으로 끝나 소리를 모르면 받침이 없는 쪽을 쓴다. */
export function josa(word: string, withFinal: string, without: string): string {
  const code = word.trim().charCodeAt(word.trim().length - 1);
  const hangul = code >= 0xac00 && code <= 0xd7a3;
  return hangul && (code - 0xac00) % 28 > 0 ? withFinal : without;
}
