// 목록 · 작업판 · 달력이 함께 쓰는 짧은 글 — 같은 날짜가 자리마다 다른 말로 보이지 않게 한 곳에서 만든다.
import { daysBetween, isValidDate } from "../../customer-outcome/judgment";
import { WORK_STAGES } from "../../serve/policy-work/stage";
import type { CaseFit, WorkCase } from "../../serve/policy-work/types";

export type BitTone = "blue" | "green" | "red" | "yellow" | "gray";
export interface BitText {
  text: string;
  tone: BitTone;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

/** 12/24 */
export const shortDay = (day: string): string => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
/** 12/24(목) */
export const dayWithWeek = (day: string): string => `${shortDay(day)}(${WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]})`;
/** 12월 24일 */
export const longDay = (day: string): string => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;

export function dueText(dueOn: string | null, today: string): BitText {
  if (!isValidDate(dueOn)) return { text: "기한 없음", tone: "gray" };
  const left = daysBetween(today, dueOn);
  if (left < 0) return { text: `${-left}일 지남`, tone: "red" };
  return left === 0 ? { text: "오늘까지", tone: "yellow" } : { text: `${shortDay(dueOn)}까지`, tone: "gray" };
}

export const RESULT_TEXT: Record<NonNullable<WorkCase["result"]>, BitText> = {
  approved: { text: "선정", tone: "green" },
  rejected: { text: "탈락", tone: "red" },
  dropped: { text: "포기", tone: "yellow" },
};

export const stageLabel = (stage: WorkCase["stage"]): string => WORK_STAGES[stage - 1].label;

/** 한 건이 어디에 있는지 한 낱말로. */
export function stageText(item: WorkCase): BitText {
  if (item.result) return RESULT_TEXT[item.result];
  if (item.finished) return { text: "신청 안 함", tone: "yellow" };
  if (item.fit === "need-materials" && item.stage <= 2) return { text: "자료 받으면 정해짐", tone: "yellow" };
  if (item.stuck) return { text: "멈춤", tone: "yellow" };
  return { text: stageLabel(item.stage), tone: "blue" };
}

/** 판정마다 첫 단계의 제목과 설명. 「자료 받으면 정해짐」의 설명은 받을 자료가 있을 때만 낸다. */
export const FIT_INFO: Record<CaseFit, { title: string; sub: string }> = {
  "can-apply": { title: "신청할 수 있습니다", sub: "조건은 AI가 모두 확인했습니다. 따로 따져 볼 것은 없습니다." },
  "need-materials": {
    title: "이 자료를 받으면 정해집니다",
    sub: "나머지 조건은 AI가 다 확인했습니다. 고객에게 아래 자료만 받으면 AI가 바로 정합니다.",
  },
  reading: { title: "AI가 조건을 확인하고 있습니다", sub: "확인이 끝나면 신청할 수 있는지 여기에 나옵니다." },
  "not-fit": { title: "지금 조건으로는 맞지 않습니다", sub: "고객 상황이 바뀌면 AI가 다시 확인합니다." },
};

export const RETRY_TAG = "다시 도전하기로 함";

/** 다시 도전의 「까닭 · 담당자」. 적지 않은 값은 뺀다. */
export const retryText = (retry: NonNullable<WorkCase["retry"]>): string => [retry.why, retry.by].filter(Boolean).join(" · ");

/** 「안내 3일째」의 뒷말. 시작한 날을 모르면 null. */
export function sinceText(since: string | null, today: string): string | null {
  if (!isValidDate(since)) return null;
  const days = daysBetween(since, today);
  return days <= 0 ? "오늘 시작" : `${days + 1}일째`;
}

export function waitText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}시간 ${minutes % 60}분째 기다림` : `${minutes}분째 기다림`;
}
