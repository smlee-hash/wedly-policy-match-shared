// 하루 집계 줄의 여분 칸(daily)에 실린 「이번 달 받은 성공보수」를 읽는다. ERP 와 컨설턴트 앱이 같은 함수를 쓴다.
import type { KpiPaid } from "./types";

const isWon = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

/** 아직 모으지 않은 줄이거나 모양이 다르면 null — 0원으로 읽지 않는다. */
export function paidOf(daily: unknown): KpiPaid | null {
  const paid = (daily as { paid?: Partial<Record<keyof KpiPaid, unknown>> | null } | null | undefined)?.paid;
  if (!paid || typeof paid.month !== "string" || !/^\d{4}-\d{2}$/.test(paid.month)) return null;
  return isWon(paid.amount) && isWon(paid.undated) ? { month: paid.month, amount: paid.amount, undated: paid.undated } : null;
}
