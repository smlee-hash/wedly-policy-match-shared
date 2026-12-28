// 길잡이와 네 탭의 날짜 · 조사 · 빈 값 말투. 오늘 날짜는 늘 받아서 쓴다.
import type { Day } from "./guide-types";

/** 자료에 없는 값 자리에 적는 말. */
export const NONE = "자료에 없음";
export const NOT_IN_NOTICE = "공고에 적혀 있지 않음";
/** 정책마다 다른 신청서 칸을 모를 때. */
export const OPEN_FORM = "공고의 신청서를 여세요";
/** 돈이 들어올 날은 기관이 알려 줄 때 생긴다. */
export const NOT_TOLD_YET = "기관이 아직 알려 주지 않음";

const at = (day: Day) => new Date(`${day}T00:00:00Z`);
export const daysLeft = (day: Day, today: Day): number => Math.round((at(day).getTime() - at(today).getTime()) / 86_400_000);
/** 「12월 30일」 */
export const dayText = (day: Day): string => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;
/** 「12월 30일(수)」 */
export const weekText = (day: Day): string => `${dayText(day)}(${"일월화수목금토"[at(day).getUTCDay()]})`;
/** 「2026년 12월 30일」 */
export const fullText = (day: Day): string => `${day.slice(0, 4)}년 ${dayText(day)}`;
export function leftText(day: Day, today: Day): string {
  const n = daysLeft(day, today);
  return n === 0 ? "오늘" : n > 0 ? `${n}일 남음` : `${-n}일 지남`;
}

/** 받침이 있으면 앞의 것, 없으면 뒤의 것. 한글로 끝나지 않으면 `앞(뒤)` 로 적는다. */
export function josa(word: string, withFinal: string, without: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (!(code >= 0 && code < 11_172)) return `${withFinal}(${without})`;
  return code % 28 ? withFinal : without;
}

/** 새 탭으로 열어도 되는 원문 주소. 웹 주소가 아니면 null. */
export const webUrl = (url: string | null): string | null => (url && /^https?:\/\//i.test(url) ? url : null);
