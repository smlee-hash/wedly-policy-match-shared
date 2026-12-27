/**
 * NO.722 대시보드용 순수 함수 — 업무표 칸을 계산 입력으로 바꾸고, 저장된 조건을 판단 계산 입력으로 바꾼다.
 * 서버(대시보드 서비스)와 화면(요율을 바꾸면 바로 다시 계산)이 같은 함수를 쓴다.
 */
import { toDateKey, toTierArray } from "./value-parse";
import {
  BUCKET_LABEL,
  DEFAULT_FEE_RATES,
  EDITION_KNOWN_FROM,
  KIND_BUCKET,
  daysBetween,
  formatWon,
  isValidDate,
  judgeCustomer,
  rateFor,
  yearEnd,
  type ContractEdition,
  type CustomerTerms,
  type FeeBucket,
  type FeeRateDefaults,
  type Judgment,
  type OutcomeLine,
  type RefundDone,
} from "./judgment";
import { certEvidenceKey } from "./cert-evidence-key";
import { bestPairs, effectiveFeeClaimsOf, type EffectiveFeeClaim } from "./fee-invoices";
import type { CertEvidence, DashboardCustomer, LaborSettlement, LegacyRefund, LegacySettlement } from "./types";

/** 계약일로 판을 짐작한다. 서명본 판·관리자가 고른 판이 있으면 그쪽이 먼저다. */
export function editionFromContractDate(date: string | null): ContractEdition {
  if (!date || date < EDITION_KNOWN_FROM) return "unknown";
  if (date <= "2026-03-16") return "v1";
  if (date <= "2026-05-11") return "v2";
  if (date <= "2026-06-04") return "v3";
  return "v4";
}

/** 07계약금 같은 금액 칸 → 원 단위 정수. 쉼표·「원」·₩ 를 지운다. 0 이하·숫자 아님은 null. */
export function wonOf(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  if (typeof value !== "string") return null;
  const s = value.replace(/[,\s원₩]/g, "");
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  return n > 0 && Number.isSafeInteger(n) ? n : null;
}

/** 0원 면제도 유효 값으로 유지하는 금액 파서(고용지원금 확정 수수료 등). 음수·빈칸·숫자 아님은 null. */
export function wonOrZeroOf(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 && Number.isSafeInteger(Math.round(value)) ? Math.round(value) : null;
  if (typeof value !== "string") return null;
  const s = value.replace(/[,\s원₩]/g, "");
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  return n >= 0 && Number.isSafeInteger(n) ? n : null;
}

export interface ContractSourceRow {
  id: string;
  contractDate: unknown;
  contractAmount: unknown;
  tiers: unknown;
}

function tierObjects(raw: unknown): Record<string, unknown>[] {
  return toTierArray(raw).filter((t): t is Record<string, unknown> => !!t && typeof t === "object" && !Array.isArray(t));
}

/**
 * 업체의 첫 계약일·그 계약금. 계약 근거 판별(contractEvidence)과 같은 칸을 읽는다:
 * 줄의 06계약일·07계약금, 계약정보_차수의 계약일·계약서작성일·계약금.
 * 날짜가 같은 차수는 한 계약으로 본다. 날짜가 다른 계약이 더 있으면 extraContract.
 */
export function firstContract(rows: ContractSourceRow[]): { contractDate: string | null; contractFee: number | null; extraContract: boolean } {
  const items: { date: string | null; fee: number | null }[] = [];
  for (const row of rows) {
    items.push({ date: toDateKey(row.contractDate), fee: wonOf(row.contractAmount) });
    for (const t of tierObjects(row.tiers)) {
      const date = toDateKey(t["계약일"]) ?? toDateKey(t["계약서작성일"]) ?? toDateKey(t["06계약일"]) ?? toDateKey(t["19계약서작성일"]);
      items.push({ date, fee: wonOf(t["계약금"]) ?? wonOf(t["07계약금"]) });
    }
  }
  const dated = items.filter((i): i is { date: string; fee: number | null } => !!i.date).sort((a, b) => a.date.localeCompare(b.date));
  const dates = new Set(dated.map((i) => i.date));
  if (!dated.length) {
    const fee = items.find((i) => i.fee !== null)?.fee ?? null;
    return { contractDate: null, contractFee: fee, extraContract: false };
  }
  const first = dated[0].date;
  // 같은 날 계약의 금액이 칸마다 따로 적혀 있으면 처음 적힌 값을 쓴다(줄의 07계약금 → 차수 순).
  const fee = dated.find((i) => i.date === first && i.fee !== null)?.fee ?? items.find((i) => !i.date && i.fee !== null)?.fee ?? null;
  return { contractDate: first, contractFee: fee, extraContract: dates.size > 1 };
}

function parseJsonArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function rateValue(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value.replace(/[%\s]/g, "")) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** PolicyFundEntry 정산정보(문자열 JSON 배열) → 금액·수령일이 있는 차수만(기존 수수료율·백필 계약 유지). */
export function parseLegacySettlements(entryId: string, raw: unknown): LegacySettlement[] {
  return parseJsonArray(raw).flatMap((tier, index) => {
    if (!tier || typeof tier !== "object" || Array.isArray(tier)) return [];
    const t = tier as Record<string, unknown>;
    const amount = wonOf(t["총액"]) ?? wonOf(t["정책자금총액"]);
    const receivedAt = toDateKey(t["수령일"]);
    if (amount === null && !receivedAt) return [];
    return [
      {
        entryId,
        tierId: str(t.id) || `i${index}`,
        label: str(t.label) || `${index + 1}차`,
        amount,
        receivedAt,
        rate: rateValue(t["성공보수_수수료율"]),
        feePaidAt: toDateKey(t["정산일"]),
        feeAmount: wonOf(t["매출"]) ?? wonOf(t["성공보수총액"]),
        note: str(t["내역"]).slice(0, 200),
      },
    ];
  });
}

/** DB 상세창 고용지원금 정산정보(공용 보관함 우선, 없으면 LaborSubsidyEntry 정산정보) → 값이 있는 차수만. */
export function parseLaborSettlements(raw: unknown, idPrefix = ""): LaborSettlement[] {
  return parseJsonArray(raw).flatMap((tier, index) => {
    if (!tier || typeof tier !== "object" || Array.isArray(tier)) return [];
    const t = tier as Record<string, unknown>;
    const amount = wonOf(t["확정_노무지원금"]) ?? wonOf(t["총액"]);
    const receivedAt = toDateKey(t["지원금_수령일"]) ?? toDateKey(t["수령일"]);
    const successFee = wonOrZeroOf(t["확정_수수료"]) ?? wonOrZeroOf(t["매출"]);
    const feePaidAt = toDateKey(t["수수료_수금일"]) ?? toDateKey(t["정산일"]);
    if (amount === null && !receivedAt && successFee === null && !feePaidAt) return [];
    const rawId = str(t.id) || `i${index}`;
    return [
      {
        tierId: idPrefix ? `${idPrefix}:${rawId}` : rawId,
        label: str(t.label) || `${index + 1}차 정산`,
        amount,
        receivedAt,
        successFee,
        feePaidAt,
        note: str(t["내역"]).slice(0, 200),
      },
    ];
  });
}

/**
 * 성과 탭 줄과 고용지원금 정산정보 차수를 1:1 매칭한다(동일자·동일금액 다건 소실 방지).
 * - 이미 성과 탭에 확정 등록된 무상지원금 줄과 1:1로 겹치는 고용지원금 차수는 새 줄을 추가하지 않되,
 *   그 성과 줄에 확정 수수료(fixedSuccessFee)와 고용지원금 표식(fromLaborSettlement)을 이어 준다.
 * - 수령일이 없는 고용지원금 차수는 「신청(applied)」으로 두어 진행 중·30일 멈춤 건 경보를 오염시키지 않는다.
 */
function reconcileLaborOutcomes(customer: Pick<DashboardCustomer, "outcomes" | "laborSettlements">): {
  outcomes: OutcomeLine[];
  unmatchedLabor: Array<OutcomeLine & { labor: LaborSettlement }>;
} {
  const laborList = customer.laborSettlements ?? [];
  const baseOutcomes = customer.outcomes ?? [];
  const laborBuckets = new Map<string, LaborSettlement[]>();
  const matchedLabors = new Set<LaborSettlement>();

  for (const s of laborList) {
    const received = (s.amount ?? 0) > 0 && isValidDate(s.receivedAt);
    if (!received) continue;
    const key = `${s.receivedAt}|${s.amount}`;
    const list = laborBuckets.get(key) ?? [];
    list.push(s);
    laborBuckets.set(key, list);
  }

  const enrichedOutcomes: OutcomeLine[] = baseOutcomes.map((o) => {
    if (!o.needsReview && o.stage === "received" && o.kind === "grant" && o.receivedAt && typeof o.amount === "number") {
      const key = `${o.receivedAt}|${o.amount}`;
      const queue = laborBuckets.get(key);
      const match = queue?.shift();
      if (match) {
        matchedLabors.add(match);
        return { ...o, fixedSuccessFee: match.successFee, fromLaborSettlement: true };
      }
    }
    return o;
  });

  const unmatchedLabor: Array<OutcomeLine & { labor: LaborSettlement }> = [];
  for (const s of laborList) {
    if (matchedLabors.has(s)) continue;
    const received = (s.amount ?? 0) > 0 && isValidDate(s.receivedAt);
    unmatchedLabor.push({
      kind: "grant",
      stage: received ? "received" : "applied",
      amount: s.amount,
      appliedAt: received ? null : s.receivedAt,
      selectedAt: null,
      guaranteedAt: null,
      receivedAt: received ? s.receivedAt : null,
      failedAt: null,
      needsReview: false,
      deletedAt: null,
      fixedSuccessFee: s.successFee,
      fromLaborSettlement: true,
      labor: s,
    });
  }

  return { outcomes: [...enrichedOutcomes, ...unmatchedLabor], unmatchedLabor };
}

/** 성과 탭과 겹치지 않는 고용지원금 정산정보 줄(옆 창 추가 행·성과 모아 보기용). */
export function laborSettlementOutcomeLines(
  customer: Pick<DashboardCustomer, "outcomes" | "laborSettlements">,
): Array<OutcomeLine & { labor: LaborSettlement }> {
  return reconcileLaborOutcomes(customer).unmatchedLabor;
}

/** 판단 계산에 넣는 고객 전체 성과 줄(성과 탭 줄 + 고용지원금 정산정보, 1:1 중복 정리 포함). */
export function effectiveOutcomesOf(customer: Pick<DashboardCustomer, "outcomes" | "laborSettlements">): OutcomeLine[] {
  return reconcileLaborOutcomes(customer).outcomes;
}

/** 고객이 정책자금·지원금을 받은 날짜 목록(중복 제거, 오래된 날부터). */
export function receivedDatesOf(customer: Pick<DashboardCustomer, "outcomes" | "laborSettlements">): string[] {
  const dates = new Set<string>();
  for (const o of customer.outcomes ?? []) {
    if (!o.needsReview && o.stage === "received" && isValidDate(o.receivedAt)) dates.add(o.receivedAt);
  }
  for (const s of customer.laborSettlements ?? []) {
    if (isValidDate(s.receivedAt)) dates.add(s.receivedAt);
  }
  return [...dates].sort();
}

/** 성공보수 수금 날짜 목록(청구 기록(클로브 계산서 입금 포함) 받음 날짜 + 고용지원금 수금일 + 정책자금 정산 수금일, 중복 제거). */
export function feePaidDatesOf(
  customer: Pick<DashboardCustomer, "terms" | "outcomes" | "laborSettlements" | "legacySettlements" | "contractDate" | "feeInvoices">,
): string[] {
  const dates = new Set<string>();
  for (const c of effectiveFeeClaimsOf(customer)) {
    if (isValidDate(c.paidAt)) dates.add(c.paidAt);
  }
  for (const s of customer.laborSettlements ?? []) {
    if (isValidDate(s.feePaidAt)) dates.add(s.feePaidAt);
  }
  for (const s of customer.legacySettlements ?? []) {
    if (isValidDate(s.feePaidAt)) dates.add(s.feePaidAt);
  }
  return [...dates].sort();
}

/** 클로브 입금과 정산정보 수금일이 이 일수 안이면 같은 수금으로 본다. */
const SETTLEMENT_NEAR_DAYS = 7;

/**
 * 청구 한 건의 받은 돈(paid)이 정산정보 수금 한 건과 같은 수금인가.
 * 계산서와 짝이 없는 순수 손 입력 건 = 금액이 같고, 날짜가 있으면 날짜도 같을 때(날짜가 비었으면 금액만).
 * 클로브 계산서와 연결된 건(계산서 단독·자동 채움·1:1 짝지워진 손 입력) = 금액이 입금액·총액·공급가 중 하나이고, 입금일이 있으면 7일 안일 때.
 */
function sameSettlementPayment(claim: EffectiveFeeClaim, paid: number, item: { amount: number; date: string }): boolean {
  const invoice = claim.invoice;
  if (!invoice) return isValidDate(claim.paidAt) ? item.amount === paid && item.date === claim.paidAt : item.amount === paid;
  const sameAmount = item.amount === paid || item.amount === invoice.totalAmount || item.amount === invoice.supplyValue;
  return sameAmount && (!isValidDate(claim.paidAt) || Math.abs(daysBetween(item.date, claim.paidAt)) <= SETTLEMENT_NEAR_DAYS);
}

/** 청구 입금 1건과 정산정보 수금 1건의 짝짓기 비용(작을수록 먼저). 전액 입금 → 가까운 날짜 → 금액 완전 일치 순. */
function settlementMatchCost(claim: EffectiveFeeClaim, paid: number, item: { amount: number; date: string }): number | null {
  if (!sameSettlementPayment(claim, paid, item)) return null;
  const days = isValidDate(claim.paidAt) ? Math.abs(daysBetween(item.date, claim.paidAt)) : 0;
  const partialPenalty = paid < item.amount ? (SETTLEMENT_NEAR_DAYS + 1) * 2 : 0;
  return partialPenalty + days * 2 + (item.amount === paid ? 0 : 1);
}

/** 받은 성공보수 한 건. 날짜를 적지 않은 입금은 date가 빈 글자다. */
type PaidFeeItem = { amount: number; date: string };

type PaidFeeCustomer = Pick<
  DashboardCustomer,
  | "contractDate"
  | "contractFee"
  | "editionGuess"
  | "refundRecorded"
  | "settlementRates"
  | "terms"
  | "outcomes"
  | "laborSettlements"
  | "legacySettlements"
  | "legacyRefunds"
  | "feeInvoices"
>;

const sumOf = (items: readonly PaidFeeItem[]) => items.reduce((sum, item) => sum + item.amount, 0);

/**
 * 받은 성공보수를 한 건씩 돌려준다(청구 기록 + 고용지원금·정부지원금 정산정보 수금분, 이중 합산·미확정 오염 차단).
 * - 고용지원금: 1년 안 수령 완료되고 수금일이 있는 차수의 성공보수(확정 수수료 없으면 요율 계산분).
 * - 정부지원금: 1년 안 확정 수령된 성과의 성공보수 합계를 종류 묶음별 상한으로 삼아,
 *   미확정 정산정보나 다른 종류의 수금이 그 성과 미수금을 「받음」으로 덮지 못하게 막는다.
 *   성과와 이어진 차수는 그 성과의 묶음으로, 이어지지 않은 차수는 정책자금으로 센다(인증·기타 차수는 성공보수가 없어 세지 않는다).
 *   고용지원금 정산정보와 겹친 성과에 이어진 차수는 고용지원금 수금으로 이미 셌으므로 세지 않는다.
 * - 옆 창 청구 기록은 손 입력(feeClaims)에 클로브 계산서 건을 합친 것(effectiveFeeClaimsOf)으로 센다.
 *   정산정보 수금 건과 금액·날짜가 모두 같은 손 입력 건(날짜 미입력 시 금액 일치)은 1:1 중복 소진해 이중 합산을 막는다.
 *   클로브 계산서에서 온 건은 금액이 입금액·총액·공급가 중 하나이고 입금일이 7일 안이면 같은 수금으로 본다.
 */
function paidFeeItemsOf(
  customer: PaidFeeCustomer,
  defaults: FeeRateDefaults = DEFAULT_FEE_RATES,
): { claims: PaidFeeItem[]; settlements: PaidFeeItem[] } {
  const end = yearEnd(customer.contractDate);
  const inYear = (date: string | null | undefined) =>
    end !== null && isValidDate(date) && date >= customer.contractDate! && date < end;
  const judgedTerms = customerTermsOf(customer as DashboardCustomer);

  const settlementPaidItems: Array<{ amount: number; date: string }> = [];

  // 1) 고용지원금 정산정보 수금 건(성과 탭과 겹친 차수 포함 — 모두 1년 안 수령 완료 + 수금일 있을 때만)
  for (const s of customer.laborSettlements ?? []) {
    if (!isValidDate(s.feePaidAt) || !inYear(s.receivedAt) || !((s.amount ?? 0) > 0)) continue;
    const fee =
      s.successFee !== null
        ? s.successFee
        : Math.round((s.amount! * rateFor(judgedTerms, "grant", defaults)) / 100);
    if (fee > 0) settlementPaidItems.push({ amount: fee, date: s.feePaidAt });
  }

  // 2) 묶음별 1년 안 확정 성과 성공보수 상한 — 고용지원금 정산정보와 겹친 성과는 1)에서 셌으므로 뺀다
  const budget: Partial<Record<FeeBucket, number>> = {};
  const countedAsLabor = new Set<string>();
  for (const o of effectiveOutcomesOf(customer)) {
    const outcomeId = (o as OutcomeLine & { id?: string }).id;
    if (o.fromLaborSettlement && outcomeId) countedAsLabor.add(outcomeId);
    const bucket = KIND_BUCKET[o.kind];
    if (!bucket || o.fromLaborSettlement || o.needsReview || o.stage !== "received") continue;
    if (!inYear(o.receivedAt) || typeof o.amount !== "number" || o.amount <= 0) continue;
    budget[bucket] = (budget[bucket] ?? 0) + Math.round((o.amount * rateFor(judgedTerms, bucket, defaults)) / 100);
  }
  for (const s of customer.legacySettlements ?? []) {
    // 고용지원금 수금으로 이미 센 성과의 차수다 — 다른 성과의 몫을 채우지 않게 한다
    if (s.outcomeId && countedAsLabor.has(s.outcomeId)) continue;
    const bucket = s.bucket === undefined ? "policy" : s.bucket;
    const left = bucket ? (budget[bucket] ?? 0) : 0;
    if (!bucket || left <= 0 || !isValidDate(s.feePaidAt)) continue;
    if (s.receivedAt ? !inYear(s.receivedAt) : !inYear(s.feePaidAt)) continue;
    const rawFee =
      s.feeAmount && s.feeAmount > 0
        ? s.feeAmount
        : s.amount && s.rate !== null
          ? Math.round((s.amount * s.rate) / 100)
          : s.amount
            ? Math.round((s.amount * rateFor(judgedTerms, bucket, defaults)) / 100)
            : 0;
    const capped = Math.min(left, rawFee);
    if (capped > 0) {
      settlementPaidItems.push({ amount: capped, date: s.feePaidAt });
      budget[bucket] = left - capped;
    }
  }

  // 3) 청구 기록(손 입력 + 클로브 계산서)과 정산정보 수금 건을 1:1 최적 중복 소진(배열 순서 무관).
  //    부분 입금된 청구가 정산정보 전액 수금과 맞으면 남은 차액을 같은 날짜 정산 항목으로 돌려,
  //    뒤따른 잔액 수기 입금·분할 계산서도 이중 합산 없이 차감하고 남은 차액은 그대로 보존한다.
  const paidClaims = effectiveFeeClaimsOf(customer).filter((c) => (c.paidAmount ?? 0) > 0);
  const claimDate = new Map<EffectiveFeeClaim, string>();
  let activeClaims = paidClaims;
  let activeSettlements = [...settlementPaidItems];
  while (activeClaims.length > 0 && activeSettlements.length > 0) {
    const pairs = bestPairs(activeClaims.length, activeSettlements.length, (r, c) =>
      settlementMatchCost(activeClaims[r], activeClaims[r].paidAmount ?? 0, activeSettlements[c]),
    );
    if (pairs.length === 0) break;
    const usedClaims = new Set<number>();
    const matchedBySettlement = new Map<number, number>();
    for (const [r, c] of pairs) {
      usedClaims.add(r);
      matchedBySettlement.set(c, r);
    }
    const nextSettlements: Array<{ amount: number; date: string }> = [];
    for (let c = 0; c < activeSettlements.length; c++) {
      const item = activeSettlements[c];
      const r = matchedBySettlement.get(c);
      if (r === undefined) {
        nextSettlements.push(item);
      } else {
        const claim = activeClaims[r];
        if (!isValidDate(claim.paidAt)) claimDate.set(claim, item.date);
        const rem = item.amount - (claim.paidAmount ?? 0);
        if (rem > 0) nextSettlements.push({ amount: rem, date: item.date });
      }
    }
    activeClaims = activeClaims.filter((_, r) => !usedClaims.has(r));
    activeSettlements = nextSettlements;
  }
  return {
    claims: paidClaims.map((c) => ({
      amount: c.paidAmount ?? 0,
      date: isValidDate(c.paidAt) ? c.paidAt : (claimDate.get(c) ?? ""),
    })),
    settlements: activeSettlements,
  };
}

/** 성공보수 수금 완료 총액. 세는 규칙은 paidFeeItemsOf 한 곳에만 있다. */
export function paidFeeSummaryOf(
  customer: PaidFeeCustomer,
  defaults: FeeRateDefaults = DEFAULT_FEE_RATES,
): { claimsPaid: number; settlementPaid: number; totalPaid: number } {
  const { claims, settlements } = paidFeeItemsOf(customer, defaults);
  const claimsPaid = sumOf(claims);
  const settlementPaid = sumOf(settlements);
  return { claimsPaid, settlementPaid, totalPaid: claimsPaid + settlementPaid };
}

/**
 * 한 달(「2026-12」) 동안 받은 성공보수. 총액과 같은 규칙으로 세므로 달마다 더하면 총액과 맞는다.
 * 입금일을 적지 않은 돈은 어느 달인지 알 수 없어 amount에 넣지 않고 undated로 따로 준다.
 */
export function paidFeeInMonth(
  customer: PaidFeeCustomer,
  month: string,
  defaults: FeeRateDefaults = DEFAULT_FEE_RATES,
): { amount: number; undated: number } {
  const { claims, settlements } = paidFeeItemsOf(customer, defaults);
  const items = [...claims, ...settlements];
  return {
    amount: sumOf(items.filter((item) => item.date.startsWith(`${month}-`))),
    undated: sumOf(items.filter((item) => item.date === "")),
  };
}

/** 표 「성과금액」 칸 아래 묶음별 내역 — 고용지원금 정산정보 반영분은 「고용지원금」으로 따로 보여 준다. */
export function perfBreakdownOf(j: Pick<Judgment, "perfByBucket" | "laborPerfTotal">): string {
  const parts: string[] = [];
  for (const [bucket, total] of Object.entries(j.perfByBucket) as Array<[FeeBucket, number]>) {
    if (!total) continue;
    if (bucket === "grant") {
      const labor = Math.min(j.laborPerfTotal, total);
      const otherGrant = total - labor;
      if (otherGrant > 0) parts.push(`${BUCKET_LABEL.grant} ${formatWon(otherGrant)}`);
      if (labor > 0) parts.push(`고용지원금 ${formatWon(labor)}`);
    } else {
      parts.push(`${BUCKET_LABEL[bucket]} ${formatWon(total)}`);
    }
  }
  return parts.join(" · ");
}

/** 환불정보_차수 → 환불일·환불 금액이 있는 차수만. */
export function parseLegacyRefunds(entryId: string, raw: unknown): LegacyRefund[] {
  return tierObjects(raw).flatMap((t) => {
    const refundedAt = toDateKey(t["환불일"]);
    const amount = wonOf(t["환불금액"]) ?? wonOf(t["환불금"]);
    return refundedAt || amount !== null ? [{ entryId, refundedAt, amount }] : [];
  });
}

/** 성과와 이어진 정산정보 차수(NO.985). autoRate 는 자동으로 넣은 요율(잇기만 했으면 undefined). */
export interface SettlementRateLink { entryId: string; tierId: string; bucket: FeeBucket | null; autoRate: unknown }

/**
 * 정산정보는 정책자금 정산이다. 차수 요율이 모두 같을 때만 그 값을 고객 요율 다음 순서로 쓴다.
 * 성과와 이어진 차수는 정책자금 종류이고 사람이 넣은 요율일 때만 센다 — 지원금 차수의 30% 가
 * 다음 정책자금 차수로 번지지 않게, 자동으로 넣은 요율은 이 계산이 낸 값이라 다시 읽지 않게.
 */
export function settlementRatesOf(list: LegacySettlement[], links: SettlementRateLink[] = []): Partial<Record<FeeBucket, number>> {
  const linkOf = new Map(links.map((l) => [`${l.entryId}:${l.tierId}`, l]));
  const own = list.filter((s) => {
    const l = linkOf.get(`${s.entryId}:${s.tierId}`);
    return !l || (l.bucket === "policy" && !(s.rate !== null && rateValue(l.autoRate) === s.rate));
  });
  const rates = [...new Set(own.map((s) => s.rate).filter((r): r is number => r !== null))];
  return rates.length === 1 && own.every((s) => s.rate !== null) ? { policy: rates[0] } : {};
}

/** 서명본·관리자가 고른 판이 먼저, 없으면 계약일로 짐작한 판. */
export function effectiveEdition(customer: Pick<DashboardCustomer, "terms" | "editionGuess">): { edition: ContractEdition; guessed: boolean } {
  const { terms } = customer;
  if (terms.version > 0 && (terms.editionSource === "manual" || terms.editionSource === "signed-pdf")) {
    return { edition: terms.edition, guessed: false };
  }
  return { edition: customer.editionGuess, guessed: customer.editionGuess !== "unknown" };
}

/**
 * 환불이 끝났다는 기록(NO.800) — 진행상태 환불·계약취하(refundRecorded), 환불정보 차수(legacyRefunds),
 * 옆 창 환불 요청 결과 「환불함」 가운데 하나라도 있으면 채운다. 「환불 안 함」·「검토 중」은 환불 완료가 아니다.
 */
export function refundDoneOf(customer: Pick<DashboardCustomer, "refundRecorded" | "legacyRefunds" | "terms">): RefundDone | null {
  const refundedRequests = customer.terms.refundRequests
    .filter((r) => r.result === "refunded")
    .map((r) => ({ decidedAt: r.decidedAt }));
  const refunds = customer.legacyRefunds.map((r) => ({ refundedAt: r.refundedAt, amount: r.amount }));
  if (!customer.refundRecorded && refunds.length === 0 && refundedRequests.length === 0) return null;
  return { refunds, statusOnly: customer.refundRecorded && refunds.length === 0, refundedRequests };
}

/** 대시보드 고객 한 줄 → 판단 계산 입력. */
export function customerTermsOf(customer: DashboardCustomer): CustomerTerms {
  const { terms } = customer;
  return {
    contractDate: customer.contractDate,
    contractFee: customer.contractFee,
    edition: effectiveEdition(customer).edition,
    // 요율 표는 서명 시점으로 고른다 — 서명본에서 읽은 서명일은 관리자가 계약서 판을 직접 골라도(manual) 그대로 쓴다.
    signedAt: terms.signedAt,
    feeRates: terms.feeRates,
    settlementRates: customer.settlementRates,
    faultChecked: terms.faultChecked,
    faultReasons: terms.faultReasons,
    faultMemo: terms.faultMemo,
    refundSettled: customer.refundRecorded || terms.refundRequests.some((r) => r.result !== ""),
    refundDone: refundDoneOf(customer),
    refundExempt: terms.refundExempt,
  };
}

/** 대시보드 고객 한 줄의 판단 — 화면 표와 같은 입력(조건·성과·기본 요율)으로 계산한다. */
export function judgeDashboardCustomer(customer: DashboardCustomer, today: string, defaults: FeeRateDefaults): Judgment {
  return judgeCustomer(customerTermsOf(customer), effectiveOutcomesOf(customer), today, defaults);
}

/** 사람이 확정을 풀 때 있던 근거(certAutoSkip)를 뺀 근거 — 순서는 그대로다. */
export function eligibleCertEvidence(customer: Pick<DashboardCustomer, "certEvidence" | "terms">): CertEvidence[] {
  const skip = new Set(customer.terms.certAutoSkip ?? []);
  return customer.certEvidence.filter((e) => !skip.has(certEvidenceKey(e)));
}

/**
 * 「기업인증 계약 확인 필요」 표시 — 사람이 풀지 않은 기업인증제도 계약 근거가 있는데 아직 그 사유로 확정하지 않았고,
 * 판단이 이미 환불 대상 아님·환불 완료가 아닐 때만 켠다. 이 조건이면서 칩에만 보이는 글(chipOnly)이 아닌 근거가 있으면
 * 서버가 목록을 열 때 자동 확정한다(NO.838, cert-auto.ts).
 */
export function certReviewNeeded(
  customer: Pick<DashboardCustomer, "certEvidence" | "terms">,
  judgment: Pick<Judgment, "code">,
): boolean {
  if (eligibleCertEvidence(customer).length === 0) return false;
  if (customer.terms.refundExempt.some((x) => x.code === "cert-contract")) return false;
  return judgment.code !== "not-refund" && judgment.code !== "refund-done";
}
