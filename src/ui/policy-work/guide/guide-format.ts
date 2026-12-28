// 길잡이와 네 탭의 빈 값 말투와 원문 주소. 날짜와 토씨는 공용 부품(`../kit`)의 것을 쓴다.
import { longDay } from "../work-format";
import type { Day } from "./guide-types";

/** 자료에 없는 값 자리에 적는 말. */
export const NONE = "자료에 없음";
export const NOT_IN_NOTICE = "공고에 적혀 있지 않음";
/** 정책마다 다른 신청서 칸을 모를 때. */
export const OPEN_FORM = "공고의 신청서를 여세요";
export const NOT_IN_CONTRACT = "계약서에 적혀 있지 않음";

/** 「2026년 12월 30일」 */
export const fullText = (day: Day): string => `${day.slice(0, 4)}년 ${longDay(day)}`;

/** 새 탭으로 열어도 되는 원문 주소. 웹 주소가 아니면 null. */
export const webUrl = (url: string | null): string | null => (url && /^https?:\/\//i.test(url) ? url : null);
