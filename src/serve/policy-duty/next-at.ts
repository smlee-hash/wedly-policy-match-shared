/**
 * 고객과 정한 시각을 두 자리에 적고 읽는다.
 * 표시에는 글자로(`YYYY-MM-DD` 나 `YYYY-MM-DD HH:MM`, KST), 단계 줄에는 `followUpAt` 의 때로 적는다.
 */
import { isTime, kstTime } from "../policy-deadline/kst";

export const nextAtOf = (date: string, time: string | undefined): string => (time ? `${date} ${time}` : date);

/** 그 날짜에 정한 시각. 날짜가 다르거나 시각이 없으면 빈 글자다. */
export function timeOn(nextAt: string, on: string): string {
  const [date, time = ""] = nextAt.split(" ");
  return date === on && isTime(time) ? time : "";
}

/** 그 날짜를 정한 가장 새 표시의 시각. 뒤에 날짜만 다시 정했으면 앞의 시각은 버린다. */
export function stampedTime(marks: readonly { nextAt: string; updatedAt: Date }[], on: string): string {
  const [newest] = marks
    .filter((mark) => mark.nextAt.startsWith(on))
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  return newest ? timeOn(newest.nextAt, on) : "";
}

/** 단계 줄의 때는 시각을 안 골라도 오전 9시나 오후 1시다. 사람이 고른 시각은 초를 1로 적어 그 둘과 가른다. */
export const pickedAt = (date: string, time: string): Date => new Date(`${date}T${time}:01+09:00`);
export const pickedTimeOf = (at: Date): string => (at.getUTCSeconds() === 1 ? kstTime(at) : "");
