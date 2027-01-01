// 하루 집계 줄의 여분 칸(daily)에 실린 「이번 달 받은 성공보수」를 읽는다. ERP 와 컨설턴트 앱이 같은 함수를 쓴다.
import type { KpiPaid, KpiPaidSides } from "./types";

const isWon = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

const sumOf = (value: unknown): { amount: number; undated: number } | null => {
  const { amount, undated } = (value ?? {}) as Record<string, unknown>;
  return isWon(amount) && isWon(undated) ? { amount, undated } : null;
};

/** 소속별 합계를 모으기 전의 줄이면 칸이 없다. */
function sidesOf(value: unknown): KpiPaidSides | null {
  const { wedly, external } = (value ?? {}) as Record<string, unknown>;
  const [ours, theirs] = [sumOf(wedly), sumOf(external)];
  return ours && theirs ? { wedly: ours, external: theirs } : null;
}

/** 아직 모으지 않은 줄이거나 모양이 다르면 null — 0원으로 읽지 않는다. */
export function paidOf(daily: unknown): KpiPaid | null {
  const paid = (daily as { paid?: Partial<Record<keyof KpiPaid, unknown>> | null } | null | undefined)?.paid;
  if (!paid || typeof paid.month !== "string" || !/^\d{4}-\d{2}$/.test(paid.month)) return null;
  const all = sumOf(paid);
  const sides = sidesOf(paid.sides);
  return all && { month: paid.month, ...all, ...(sides && { sides }) };
}
