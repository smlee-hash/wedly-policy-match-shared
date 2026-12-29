/**
 * 서류 준비 마감(NO.1061) — 필요한 서류는 공고 마감 14일 전까지 모두 받는다(2026-12-29 대표 결정).
 * 그날이 쉬는 날이면 앞 영업일로 당기고, 그 3영업일 전부터는 다 모일 때까지 매일 챙긴다.
 */
import { addDays, subBusinessDays, type IsDayOff } from "./business-days";

export const DOCS_DUE_RULES = {
  /** 공고 마감에서 앞으로 당기는 날수. 할 일(`policy-duty`)도 이 값을 쓴다. */
  leadDays: 14,
  /** 서류 마감 몇 영업일 전부터 매일 챙기나. */
  watchDays: 3,
} as const;

/** 서류 준비 마감일. 마감이 없는 상시 공고는 null. */
export function docsDueOf(applyEnd: string | null, isDayOff: IsDayOff): string | null {
  if (applyEnd === null) return null;
  const due = addDays(applyEnd, -DOCS_DUE_RULES.leadDays);
  return isDayOff(due) ? subBusinessDays(due, 1, isDayOff) : due;
}

/** 매일 챙기기 시작하는 날. */
export const docsWatchFrom = (due: string, isDayOff: IsDayOff): string => subBusinessDays(due, DOCS_DUE_RULES.watchDays, isDayOff);

/** 서류 준비 상태 — ready 다 됨, late 서류 마감이 지남, soon 매일 챙길 때, ok 여유 있음, open 마감 없는 공고. */
export type DocsPace = "ready" | "late" | "soon" | "ok" | "open";

/** left 는 아직 준비 안 된 서류 수. */
export function docsPaceOf(input: { due: string | null; left: number; today: string; isDayOff: IsDayOff }): DocsPace {
  const { due, left, today, isDayOff } = input;
  if (left === 0) return "ready";
  if (due === null) return "open";
  if (due < today) return "late";
  return docsWatchFrom(due, isDayOff) <= today ? "soon" : "ok";
}
