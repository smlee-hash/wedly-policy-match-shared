/**
 * 할 일에 걸린 돈(NO.1092) — 들어올 지원금과 받을 성공보수. 모르는 값은 null 이고 어림하지 않는다.
 * 비율은 정산 줄이나 계약 조건에 적힌 것만 쓴다. 기본 요율 표로 채우면 약속하지 않은 금액을 고객에게 말하게 된다.
 */
import { parseLegacySettlements } from "../../customer-outcome/dashboard-view";
import { KIND_BUCKET, type OutcomeKind } from "../../customer-outcome/judgment";
import type { DutyFound } from "./load-context";

export interface DutyMoney {
  grant: number | null;
  /** 퍼센트 — 10 이면 10%. */
  rate: number | null;
  fee: number | null;
  /** 성공보수 가운데 먼저 들어온 돈. 다 들어왔거나 하나도 안 들어왔으면 null. */
  paid: number | null;
}

/** 고객 한 곳에 걸린 성공보수 — 금액을 아는 정책만 더한다. */
export interface DutyStake {
  sum: number;
  /** 금액을 아는 정책 수. */
  known: number;
  /** 돈이 걸린 정책 수. */
  total: number;
}

/** 정산 차수에 적힌 비율과 성공보수. */
export type TierFee = Pick<DutyMoney, "rate" | "fee">;

/** 비율 칸의 0 은 아직 안 적은 칸이다. */
export function tierFeeOf(tier: unknown): TierFee {
  const [read] = parseLegacySettlements("", [tier]);
  return { rate: read?.rate || null, fee: read?.feeAmount ?? null };
}

/** 정산 차수의 성공보수. 매출 칸이 비어 있으면 총액 × 요율로 계산한다. */
export function reckonedFee(amount: number | null, { rate, fee }: TierFee): number | null {
  if (fee !== null) return fee;
  return amount !== null && rate !== null ? Math.round((amount * rate) / 100) : null;
}

function agreedRate(feeRates: unknown, kind: string): number | null {
  const bucket = KIND_BUCKET[kind as OutcomeKind];
  const rate = bucket ? (feeRates as Record<string, unknown> | null | undefined)?.[bucket] : null;
  return typeof rate === "number" && rate >= 0 && rate <= 100 ? rate : null;
}

/** 성공보수를 받을 수 있는 돈에만 쓴다. `feeRates` 는 계약 조건에 저장된 그대로다. */
export function successFeeOf({ kind, amount }: { kind: string; amount: number | null }, feeRates: unknown, tier?: TierFee): TierFee {
  const rate = tier?.rate ?? agreedRate(feeRates, kind);
  const reckoned = amount === null || rate === null ? null : Math.round((amount * rate) / 100);
  return { rate, fee: tier?.fee ?? reckoned };
}

/** 지원금이나 성공보수의 금액이 걸린 종류. */
export const MONEY_KINDS: readonly string[] = ["received", "invoice", "paid"];

/** 할 일 한 줄에 걸린 돈. */
export function dutyMoneyOf({ line: { kind, ref }, facts }: Pick<DutyFound, "line" | "facts">): DutyMoney | null {
  if (!ref || !MONEY_KINDS.includes(kind)) return null;
  if (kind !== "paid") return facts?.outcomes?.find((one) => one.id === ref.id)?.money ?? null;
  // 정산에 이어진 성과는 청구 줄이 아직 없어 성과를 가리킨다.
  const claimId = ref.kind === "outcome" ? `settle:${ref.id}` : ref.id;
  return facts?.claims?.find((one) => one.id === claimId)?.money ?? null;
}
