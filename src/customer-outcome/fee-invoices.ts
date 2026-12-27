/**
 * NO.722 클로브 성공보수 계산서 합치기 — 서버·화면이 같이 쓰는 순수 모듈(DB 의존 없음).
 * 취소 상쇄 → 계약일 앞 제외 → 손 입력 청구와 1:1 짝짓기(적힌 계산서 먼저) → 짝 없는 계산서는 「클로브」 청구로 더한다.
 * 저장값(feeClaims)은 건드리지 않는다 — 합친 결과는 보여 주고 계산하는 데만 쓴다.
 */
import { KIND_BUCKET, daysBetween, isValidDate, yearEnd, type OutcomeKind } from "./judgment";
import type { DashboardCustomer, FeeClaim, FeeInvoice, TermsDto } from "./types";

/** 손 입력 청구(manual)와 계산서만 있는 청구(clobe). clobe 줄은 id 가 `clobe:<계산서 id>` 이고 저장하지 않는다. */
export type EffectiveFeeClaim = FeeClaim & {
  source: "manual" | "clobe";
  /** 맞은(또는 clobe 줄의 바탕) 계산서. */
  invoice?: FeeInvoice;
  /** 손 입력의 비어 있던 받은 금액·받은 날을 계산서 입금으로 채웠다. */
  filledFromInvoice?: boolean;
};

/** 손 입력 날짜와 계산서 날짜가 이 일수 안이면 같은 청구로 본다. */
export const MATCH_DAYS = 31;

const isPaid = (invoice: FeeInvoice) => invoice.paidAmount > 0;

/** 작성일 → id 순. 짝짓기 전에 이 순서로 줄 세워 입력 순서가 달라도 같은 결과를 낸다. */
function byDateThenId(a: FeeInvoice, b: FeeInvoice): number {
  if (a.reportingDate !== b.reportingDate) return a.reportingDate < b.reportingDate ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

/**
 * 행·열을 1:1 로 짝짓는다 — 짝이 되는 수가 가장 많은 쪽을 먼저, 그다음 비용 합이 가장 작은 쪽(헝가리 방법).
 * cost 가 null 이면 짝이 될 수 없다. 가까운 것부터 붙이면 엇갈린 사례에서 짝을 놓친다.
 */
export function bestPairs(rows: number, cols: number, cost: (row: number, col: number) => number | null): Array<[number, number]> {
  if (rows === 0 || cols === 0) return [];
  const flip = rows > cols;
  const n = flip ? cols : rows;
  const m = flip ? rows : cols;
  const real: Array<Array<number | null>> = Array.from({ length: n }, (_, i) =>
    Array.from({ length: m }, (_, j) => (flip ? cost(j, i) : cost(i, j))),
  );
  let max = 0;
  for (const line of real) for (const v of line) if (v !== null && v > max) max = v;
  // 짝이 못 되는 칸은 어떤 짝 조합의 합보다도 비싸게 둬서 짝 수를 먼저 지킨다.
  const none = n * max + 1;
  const a = real.map((line) => line.map((v) => v ?? none));

  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(m + 1).fill(0);
  const p = new Array<number>(m + 1).fill(0);
  const way = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(m + 1).fill(Infinity);
    const used = new Array<boolean>(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = a[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const pairs: Array<[number, number]> = [];
  for (let j = 1; j <= m; j++) {
    const i = p[j] - 1;
    if (i < 0 || real[i][j - 1] === null) continue;
    pairs.push(flip ? [j - 1, i] : [i, j - 1]);
  }
  return pairs;
}

/**
 * 취소(음수) 계산서를 지우고 계약일 앞 계산서를 뺀 유효 계산서(작성일 순).
 * 취소는 총액 절댓값이 같고 작성일이 같거나 앞선 양수 한 건과 상쇄한다(미입금 먼저, 그다음 오래된 것). 짝 없는 음수는 무시한다.
 */
export function netFeeInvoices(invoices: FeeInvoice[], contractDate: string | null): FeeInvoice[] {
  const originals = invoices.filter((i) => i.totalAmount > 0).sort(byDateThenId);
  const cancels = invoices.filter((i) => i.totalAmount < 0).sort(byDateThenId);
  const hasContract = isValidDate(contractDate);
  const cancelled = new Set<number>();
  const pairs = bestPairs(cancels.length, originals.length, (c, o) => {
    const cancel = cancels[c];
    const original = originals[o];
    if (original.totalAmount !== -cancel.totalAmount || original.reportingDate > cancel.reportingDate) return null;
    // 계약일 이후 취소는 계약일 이후 원본을 먼저 상쇄한다 — 계약일 앞의 옛 계산서가 대신 지워져 취소된 건이 되살아나지 않게.
    const preContractPenalty =
      hasContract && cancel.reportingDate >= contractDate && original.reportingDate < contractDate ? originals.length * 2 : 0;
    return preContractPenalty + (isPaid(original) ? originals.length : 0) + o;
  });
  for (const [, o] of pairs) cancelled.add(o);
  return originals.filter((i, o) => !cancelled.has(o) && (!hasContract || i.reportingDate >= contractDate));
}

/** 손 입력 청구의 날짜(청구일·받은 날)와 계산서 날짜(작성일·발급일·입금일) 사이 가장 가까운 일수. 손 입력 날짜가 모두 비었으면 0. */
function nearestDays(claim: FeeClaim, invoice: FeeInvoice): number {
  const claimDates = [claim.claimedAt, claim.paidAt].filter(isValidDate);
  if (claimDates.length === 0) return 0;
  const invoiceDates = [invoice.reportingDate, invoice.issueDate, isPaid(invoice) ? invoice.paidAt : null].filter(isValidDate);
  let best = Infinity;
  for (const from of claimDates) for (const to of invoiceDates) best = Math.min(best, Math.abs(daysBetween(from, to)));
  return best;
}

/** 할 일에서 만 원 단위로 적은 청구 금액은 계산서와 1만 원 미만 끝자리가 다를 수 있다. */
const ROUNDED_OFF = 10_000;

/** ISO 시각 문자열에서 한국 날짜(YYYY-MM-DD)를 뽑는다. */
function kstDateFromIso(iso: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
}

/** outcomeId 가 적힌 청구가 계산서와 짝지어질 수 있는 기본 조건(정산 일부 입금 차단, 적기 전 계산서 차단). */
function canMatchOutcomeClaim(claim: FeeClaim, invoice: FeeInvoice): boolean {
  if (!claim.outcomeId) return true;
  // 정산 입금 기록(청구일 없음)은 금액을 알 때 일부 입금이면 클로브 계산서와 자동 연결하지 않는다(미수금 증발 차단).
  // 단 완납 기록(paidAt 있고 paidAmount >= amount)과 금액 없는 줄의 입금((paidAmount ?? 0) > 0)은 뒤에 온 계산서와 합칠 수 있다.
  const paidUp =
    isValidDate(claim.paidAt) &&
    (claim.amount !== null ? claim.paidAmount === null || claim.paidAmount >= claim.amount : (claim.paidAmount ?? 0) > 0);
  if (!isValidDate(claim.claimedAt) && !paidUp) return false;
  // 적기 전부터 이미 있던 계산서는 다른 성과의 청구일 수 있어 가로채지 않는다.
  // firstSeenAt 이 있으면 시각으로 가르고, 소비자가 firstSeenAt 을 싣지 않은 경우에는 발급·작성일이 저장일보다 앞선 계산서를 막는다.
  if (claim.savedAt) {
    if (invoice.firstSeenAt) {
      if (claim.savedAt >= invoice.firstSeenAt) return false;
    } else {
      const savedOn = kstDateFromIso(claim.savedAt);
      const issuedOn = [invoice.issueDate, invoice.reportingDate].find(isValidDate);
      if (savedOn && issuedOn && issuedOn < savedOn) return false;
    }
  }
  return true;
}

/**
 * 금액이 적힌 손 입력 청구와 계산서가 같은 청구일 때의 비용(작을수록 먼저). 금액이 총액 또는 공급가와 다르거나 날짜가 멀면 null.
 * 입금 여부 일치 → 날짜 차이 → 총액 정확 일치 → 공급가 정확 일치 → (할 일 청구) 끝자리 반올림 일치 → 작성일·id 순(rank)으로 가린다.
 */
function matchKnownAmountCost(claim: FeeClaim, invoice: FeeInvoice, rank: number, count: number): number | null {
  if (claim.amount === null || !canMatchOutcomeClaim(claim, invoice)) return null;
  const exactTotal = claim.amount === invoice.totalAmount;
  const exactSupply = claim.amount === invoice.supplyValue;
  const roundedTotal = !exactTotal && !exactSupply && Boolean(claim.outcomeId) && Math.abs(invoice.totalAmount - claim.amount) < ROUNDED_OFF;
  const roundedSupply =
    !exactTotal && !exactSupply && !roundedTotal && Boolean(claim.outcomeId) && Math.abs(invoice.supplyValue - claim.amount) < ROUNDED_OFF;
  if (!exactTotal && !exactSupply && !roundedTotal && !roundedSupply) return null;
  const amountRank = exactTotal ? 0 : exactSupply ? count : roundedTotal ? 2 * count : 3 * count;
  const days = nearestDays(claim, invoice);
  if (days > MATCH_DAYS) return null;
  const claimPaid = (claim.paidAmount ?? 0) > 0 || isValidDate(claim.paidAt);
  const paidMismatch = claimPaid !== isPaid(invoice) ? (MATCH_DAYS + 1) * 4 * count : 0;
  return paidMismatch + days * 4 * count + amountRank + rank;
}

/**
 * 금액 미상 할 일 청구(amount === null, paidAmount > 0) 중 계산서의 입금액·총액·공급가와 정확/반올림 일치할 때의 비용.
 * amount !== null 청구를 모두 짝지은 뒤(Pass 2B)에만 실행해 확실한 금액 청구를 절대 이기지 않는다.
 */
function matchUnknownExactCost(claim: FeeClaim, invoice: FeeInvoice, rank: number, count: number): number | null {
  const paid = claim.paidAmount ?? 0;
  if (claim.amount !== null || !claim.outcomeId || paid <= 0 || !canMatchOutcomeClaim(claim, invoice)) return null;
  const exactPaid = invoice.paidAmount > 0 && paid === invoice.paidAmount;
  const exactTotal = paid === invoice.totalAmount;
  const exactSupply = paid === invoice.supplyValue;
  const roundedPaid = !exactPaid && invoice.paidAmount > 0 && Math.abs(invoice.paidAmount - paid) < ROUNDED_OFF;
  const roundedTotal = !exactTotal && !exactSupply && Math.abs(invoice.totalAmount - paid) < ROUNDED_OFF;
  const roundedSupply = !exactTotal && !exactSupply && !roundedTotal && Math.abs(invoice.supplyValue - paid) < ROUNDED_OFF;
  if (!exactPaid && !exactTotal && !exactSupply && !roundedPaid && !roundedTotal && !roundedSupply) return null;
  const amountRank = exactPaid ? 0 : exactTotal || exactSupply ? count : 2 * count;
  const days = nearestDays(claim, invoice);
  if (days > MATCH_DAYS) return null;
  const claimPaid = (claim.paidAmount ?? 0) > 0 || isValidDate(claim.paidAt);
  const paidMismatch = claimPaid !== isPaid(invoice) ? (MATCH_DAYS + 1) * 3 * count : 0;
  return paidMismatch + days * 3 * count + amountRank + rank;
}

/**
 * 금액 미상 일부 입금 청구(amount === null, paidAmount > 0)의 잔여 계산서(미입금·후속 입금·잔액 완납) 비용(Pass 3).
 * 미완납 계산서 우선 → 날짜 근접 → 총액 근접 → 작성일·id 순으로 가린다.
 */
function matchUnknownPartialCost(
  claim: FeeClaim,
  invoice: FeeInvoice,
  rank: number,
  diffRank: number,
  count: number,
): number | null {
  const paid = claim.paidAmount ?? 0;
  if (claim.amount !== null || !claim.outcomeId || paid <= 0 || !canMatchOutcomeClaim(claim, invoice)) return null;
  if (paid >= invoice.totalAmount) return null;
  const days = nearestDays(claim, invoice);
  if (days > MATCH_DAYS) return null;
  const fullyPaid = invoice.paidAmount >= invoice.totalAmount ? 1 : 0;
  return fullyPaid * (MATCH_DAYS + 1) * count * count + days * count * count + diffRank * count + rank;
}

/** 손 입력의 빈 청구액·받은 금액·받은 날을 계산서 값으로 채운다. 예정액 미상 할 일 청구에 계산서 후속 입금이 더 커지면 최신 입금액을 반영한다. */
function manualWith(claim: FeeClaim, invoice: FeeInvoice): EffectiveFeeClaim {
  const filledAmount = claim.amount === null ? invoice.totalAmount : claim.amount;
  const base: EffectiveFeeClaim = { ...claim, amount: filledAmount, source: "manual", invoice };
  if (!isPaid(invoice)) return base;
  const growFromInvoice =
    Boolean(claim.outcomeId) && claim.amount === null && (claim.paidAmount ?? 0) > 0 && invoice.paidAmount > (claim.paidAmount ?? 0);
  const fillAmount = !claim.paidAmount || growFromInvoice;
  const fillDate = (!claim.paidAt || growFromInvoice) && invoice.paidAt !== null;
  if (!fillAmount && !fillDate) return base;
  return {
    ...base,
    paidAmount: fillAmount ? invoice.paidAmount : claim.paidAmount,
    paidAt: fillDate ? invoice.paidAt : claim.paidAt,
    filledFromInvoice: true,
  };
}

function clobeClaim(invoice: FeeInvoice): EffectiveFeeClaim {
  const paid = isPaid(invoice);
  return {
    id: `clobe:${invoice.id}`,
    claimedAt: invoice.reportingDate,
    amount: invoice.totalAmount,
    paidAt: paid ? invoice.paidAt : null,
    paidAmount: paid ? invoice.paidAmount : null,
    memo: invoice.item,
    source: "clobe",
    invoice,
  };
}

/**
 * 화면·계산이 쓰는 성공보수 청구 목록 — 손 입력 청구는 저장된 순서 그대로,
 * 손 입력과 짝이 안 맞은 유효 계산서는 「클로브」 청구로 작성일 순에 뒤따른다(같은 돈을 두 번 세지 않는다).
 */
export function effectiveFeeClaimsOf(
  customer: Pick<DashboardCustomer, "contractDate" | "feeInvoices"> & {
    terms: Pick<TermsDto, "feeClaims">;
    /** 받은 성과 목록이 있으면 미청구·대기 중인 다른 성과의 계산서를 금액 미상 청구가 가로채지 않게 몫을 남긴다. */
    outcomes?: ReadonlyArray<{
      id: string;
      kind: string;
      stage: string;
      amount?: number | null;
      receivedAt?: string | null;
      needsReview?: boolean;
    }>;
    /** 정산으로 이미 수금이 끝난 성과 목록(대시보드 소비자가 그대로 넘길 수 있도록 선택 필드로 받는다). */
    legacySettlements?: ReadonlyArray<{
      outcomeId?: string | null;
      amount?: number | null;
      receivedAt?: string | null;
      feePaidAt?: string | null;
    }>;
    laborSettlements?: ReadonlyArray<{ amount?: number | null; receivedAt?: string | null; feePaidAt?: string | null }>;
    /** 읽는 쪽에서 이미 확인한 정산 수금 완료 성과 id 집합. */
    settledOutcomeIds?: ReadonlySet<string>;
  },
): EffectiveFeeClaim[] {
  const invoices = netFeeInvoices(customer.feeInvoices, customer.contractDate);
  const claims = customer.terms.feeClaims;
  // 짝짓기는 id 순으로 줄 세운 청구로 한다 — 저장 순서가 달라도 같은 짝이 나온다.
  const order = claims.map((_, i) => i).sort((a, b) => (claims[a].id === claims[b].id ? a - b : claims[a].id < claims[b].id ? -1 : 1));
  const matched = new Map<number, number>();
  const usedInvoices = new Set<number>();
  const pair = (claim: number, invoice: number) => {
    matched.set(claim, invoice);
    usedInvoices.add(invoice);
  };
  // Pass 1: 명시적으로 계산서를 가리킨 청구 우선 고정.
  for (const i of order) {
    const c = invoices.findIndex((invoice) => invoice.id === claims[i].invoiceId);
    if (c >= 0 && !usedInvoices.has(c)) pair(i, c);
  }
  // Pass 2A: 금액이 적힌(amount !== null) 청구만 먼저 짝짓기 — 금액 미상 청구가 확실한 금액 청구를 절대 이기지 못한다.
  const knownLeft = order.filter((i) => !matched.has(i) && claims[i].amount !== null);
  const invoicesAfter1 = invoices.map((_, c) => c).filter((c) => !usedInvoices.has(c));
  const knownCost = (r: number, c: number) =>
    matchKnownAmountCost(claims[knownLeft[r]], invoices[invoicesAfter1[c]], c, invoicesAfter1.length);
  for (const [r, c] of bestPairs(knownLeft.length, invoicesAfter1.length, knownCost)) pair(knownLeft[r], invoicesAfter1[c]);

  // Pass 2B: 금액 미상 할 일 청구 중 계산서의 입금액·총액·공급가와 정확/반올림 일치하는 건을 짝짓기.
  const unknownExactLeft = order.filter(
    (i) => !matched.has(i) && claims[i].amount === null && Boolean(claims[i].outcomeId) && (claims[i].paidAmount ?? 0) > 0,
  );
  const invoicesAfter2A = invoices.map((_, c) => c).filter((c) => !usedInvoices.has(c));
  const unknownExactCost = (r: number, c: number) =>
    matchUnknownExactCost(claims[unknownExactLeft[r]], invoices[invoicesAfter2A[c]], c, invoicesAfter2A.length);
  for (const [r, c] of bestPairs(unknownExactLeft.length, invoicesAfter2A.length, unknownExactCost)) {
    pair(unknownExactLeft[r], invoicesAfter2A[c]);
  }

  // Pass 3: 성과 목록이 함께 주어졌을 때, 실제 Pass 3 후보 청구와 짝지을 수 있는 계산서(eligibleInvoices)에 대해
  // 미청구 성과·미수금 고용지원금 정산·다른 대기 청구(경쟁자, 비용 0)가 호환 계산서를 우선 예약하고 남는 계산서만 합친다.
  if (customer.outcomes) {
    const unknownPartialLeft = order.filter(
      (i) => !matched.has(i) && claims[i].amount === null && Boolean(claims[i].outcomeId) && (claims[i].paidAmount ?? 0) > 0,
    );
    const invoicesAfter2B = invoices.map((_, c) => c).filter((c) => !usedInvoices.has(c));
    const eligibleSet = new Set(
      invoicesAfter2B.filter((invIdx) =>
        unknownPartialLeft.some((claimIdx) => matchUnknownPartialCost(claims[claimIdx], invoices[invIdx], 0, 0, 1) !== null),
      ),
    );
    const eligibleInvoices = invoicesAfter2B.filter((invIdx) => eligibleSet.has(invIdx));
    if (unknownPartialLeft.length > 0 && eligibleInvoices.length > 0) {
      const end = yearEnd(customer.contractDate);
      const inContractYear = (receivedAt: string | null | undefined) => {
        if (!isValidDate(customer.contractDate)) return true;
        if (!isValidDate(receivedAt)) return false;
        return receivedAt >= customer.contractDate && (end === null || receivedAt < end);
      };
      const settledIds = new Set<string>(customer.settledOutcomeIds ?? []);
      const unlinkedLegacyPaidBuckets = new Map<string, number>();
      for (const s of customer.legacySettlements ?? []) {
        if (!isValidDate(s.feePaidAt)) continue;
        if (s.outcomeId) {
          settledIds.add(s.outcomeId);
        } else if ((s.amount ?? 0) > 0 && isValidDate(s.receivedAt)) {
          const k = `${s.receivedAt}|${s.amount}`;
          unlinkedLegacyPaidBuckets.set(k, (unlinkedLegacyPaidBuckets.get(k) ?? 0) + 1);
        }
      }
      // 고용지원금 정산(LaborSettlement)은 대시보드 reconcileLaborOutcomes 와 동일하게 receivedAt|amount 키로 grant 성과와 1:1 매칭한다.
      // 매칭된 차수가 수금 완료면 grant 성과를 settledIds 에 넣고, 매칭되지 않고 남은 미수금 차수는 미청구 경쟁자(unmatchedLaborUnpaid)로 보전한다.
      type LaborItem = { amount?: number | null; receivedAt?: string | null; feePaidAt?: string | null };
      const laborBuckets = new Map<string, LaborItem[]>();
      const matchedLabors = new Set<LaborItem>();
      for (const s of customer.laborSettlements ?? []) {
        if ((s.amount ?? 0) > 0 && isValidDate(s.receivedAt)) {
          const k = `${s.receivedAt}|${s.amount}`;
          const list = laborBuckets.get(k) ?? [];
          list.push(s);
          laborBuckets.set(k, list);
        }
      }
      for (const o of customer.outcomes) {
        if (o.needsReview || o.stage !== "received" || !isValidDate(o.receivedAt) || typeof o.amount !== "number") continue;
        const k = `${o.receivedAt}|${o.amount}`;
        if (o.kind === "grant") {
          const match = laborBuckets.get(k)?.shift();
          if (match) {
            matchedLabors.add(match);
            if (isValidDate(match.feePaidAt)) settledIds.add(o.id);
          }
        } else if (KIND_BUCKET[o.kind as OutcomeKind] === "policy") {
          const left = unlinkedLegacyPaidBuckets.get(k) ?? 0;
          if (left > 0) {
            unlinkedLegacyPaidBuckets.set(k, left - 1);
            settledIds.add(o.id);
          }
        }
      }
      const unmatchedLaborUnpaid: Array<{ receivedAt: string }> = [];
      for (const s of customer.laborSettlements ?? []) {
        if (matchedLabors.has(s) || isValidDate(s.feePaidAt)) continue;
        if ((s.amount ?? 0) > 0 && isValidDate(s.receivedAt) && inContractYear(s.receivedAt)) {
          unmatchedLaborUnpaid.push({ receivedAt: s.receivedAt });
        }
      }

      const unknownPartialSet = new Set(unknownPartialLeft);
      const claimOutcomeIds = new Set<string>();
      const otherWaitingClaims: FeeClaim[] = [];
      const anonymousClaimDates: string[] = [];
      claims.forEach((c, i) => {
        if (c.outcomeId) {
          claimOutcomeIds.add(c.outcomeId);
          if (!matched.has(i) && !unknownPartialSet.has(i)) {
            // (1) 금액·입금액 모두 빈 타 성과 청구(입금일만 적은 줄 포함) 또는
            // (2) Pass 2A 에서 정산 일부 입금으로 차단된 타 성과 청구 중 호환 계산서가 있는 건을 경쟁자로 등록한다.
            const isBlankOther =
              c.amount === null &&
              c.paidAmount === null &&
              (isValidDate(c.claimedAt) || isValidDate(c.paidAt)) &&
              eligibleInvoices.some((invIdx) => nearestDays(c, invoices[invIdx]) <= MATCH_DAYS);
            const isSettledPartialOther =
              c.amount !== null &&
              !isValidDate(c.claimedAt) &&
              eligibleInvoices.some(
                (invIdx) =>
                  nearestDays(c, invoices[invIdx]) <= MATCH_DAYS &&
                  ([invoices[invIdx].totalAmount, invoices[invIdx].supplyValue].some((v) => Math.abs(v - c.amount!) < ROUNDED_OFF)),
              );
            if (isBlankOther || isSettledPartialOther) otherWaitingClaims.push(c);
          }
        } else if (matched.has(i) || c.amount !== null || (c.paidAmount ?? 0) > 0) {
          const matchedInvDate = matched.has(i) ? invoices[matched.get(i)!].reportingDate : null;
          const claimDate = [c.claimedAt, matchedInvDate, c.paidAt].find(isValidDate) ?? null;
          if (claimDate !== null && (!isValidDate(customer.contractDate) || claimDate >= customer.contractDate)) {
            anonymousClaimDates.push(claimDate);
          }
        }
      });
      // Pass 3 후보와 무관한 과거 클로브 단독 계산서(ineligible)도 선행 성과를 커버한 청구로 함께 센다.
      for (const invIdx of invoicesAfter2B) {
        if (eligibleSet.has(invIdx)) continue;
        const on = invoices[invIdx].reportingDate;
        if (isValidDate(on) && (!isValidDate(customer.contractDate) || on >= customer.contractDate)) {
          anonymousClaimDates.push(on);
        }
      }

      // outcomeId 청구가 없는 청구 가능 수령 성과들을 정산 완료와 미청구로 나눠 익명 청구·과거 클로브 계산서와 1:1 짝짓는다.
      // 날짜 거리를 1순위로 두고 동점일 때만 정산 완료 성과를 우선해, 5월 정산 성과가 12월 익명 청구를 가로채지 못하게 한다.
      const billableNoClaim = customer.outcomes.filter(
        (o) =>
          o.stage === "received" &&
          !o.needsReview &&
          Boolean(KIND_BUCKET[o.kind as OutcomeKind]) &&
          (o.amount === undefined || (o.amount !== null && o.amount > 0)) &&
          inContractYear(o.receivedAt) &&
          !claimOutcomeIds.has(o.id),
      );
      const settledTargets = billableNoClaim.filter((o) => settledIds.has(o.id));
      const unclaimedTargets: Array<{ receivedAt?: string | null }> = [
        ...billableNoClaim.filter((o) => !settledIds.has(o.id)),
        ...unmatchedLaborUnpaid,
      ];
      let remainingUnclaimedTargets = unclaimedTargets;
      if (unclaimedTargets.length > 0 && anonymousClaimDates.length > 0) {
        const targets = [...settledTargets, ...unclaimedTargets];
        const settledEnd = settledTargets.length;
        const coverPairs = bestPairs(targets.length, anonymousClaimDates.length, (r, c) => {
          const target = targets[r];
          const claimDate = anonymousClaimDates[c];
          if (isValidDate(target.receivedAt) && claimDate < target.receivedAt && daysBetween(claimDate, target.receivedAt) > MATCH_DAYS) {
            return null;
          }
          const dist = isValidDate(target.receivedAt) ? Math.abs(daysBetween(target.receivedAt, claimDate)) : 50_000;
          return dist * 2 + (r < settledEnd ? 0 : 1);
        });
        const coveredUnclaimedIdx = new Set(coverPairs.filter(([r]) => r >= settledEnd).map(([r]) => r - settledEnd));
        remainingUnclaimedTargets = unclaimedTargets.filter((_, idx) => !coveredUnclaimedIdx.has(idx));
      }

      const count = eligibleInvoices.length;
      const diffRanks = unknownPartialLeft.map((claimIdx) => {
        const paid = claims[claimIdx].paidAmount ?? 0;
        const byDiff = eligibleInvoices
          .map((invIdx, c) => ({ c, diff: invoices[invIdx].totalAmount - paid }))
          .sort((a, b) => (a.diff !== b.diff ? a.diff - b.diff : a.c - b.c));
        const ranks = new Array<number>(count).fill(0);
        byDiff.forEach(({ c }, idx) => {
          ranks[c] = idx;
        });
        return ranks;
      });
      // 각 경쟁자(미청구 성과·미수금 고용지원금 정산·다른 대기 청구)는 자기와 호환되는 계산서에만 비용 0을 부여해,
      // 12월 미청구 성과가 5월 완납 계산서를 소비하거나 반대로 c1 이 타 성과 계산서를 가로채지 못하게 한다.
      const k = unknownPartialLeft.length;
      const uEnd = k + remainingUnclaimedTargets.length;
      const rows = uEnd + otherWaitingClaims.length;
      const partialCost = (r: number, c: number): number | null => {
        const inv = invoices[eligibleInvoices[c]];
        if (r < k) {
          const cost = matchUnknownPartialCost(claims[unknownPartialLeft[r]], inv, c, diffRanks[r][c], count);
          return cost === null ? null : 1 + cost;
        }
        if (r < uEnd) {
          const target = remainingUnclaimedTargets[r - k];
          if (isValidDate(target.receivedAt) && inv.reportingDate < target.receivedAt && daysBetween(inv.reportingDate, target.receivedAt) > MATCH_DAYS) {
            return null;
          }
          return 0;
        }
        const other = otherWaitingClaims[r - uEnd];
        if (nearestDays(other, inv) > MATCH_DAYS) return null;
        if (other.amount !== null) {
          return [inv.totalAmount, inv.supplyValue].some((v) => Math.abs(v - other.amount!) < ROUNDED_OFF) ? 0 : null;
        }
        return 0;
      };
      for (const [r, c] of bestPairs(rows, count, partialCost)) {
        if (r < k) pair(unknownPartialLeft[r], eligibleInvoices[c]);
      }
    }
  }

  const out: EffectiveFeeClaim[] = claims.map((claim, i) => {
    const c = matched.get(i);
    return c === undefined ? { ...claim, source: "manual" as const } : manualWith(claim, invoices[c]);
  });
  invoices.forEach((invoice, c) => {
    if (!usedInvoices.has(c)) out.push(clobeClaim(invoice));
  });
  return out;
}

/**
 * 계산서는 있는데 받은 성과 기록이 하나도 없는 고객 — 알릴 때만 유효 계산서 목록을, 아니면 빈 목록을 돌려준다.
 * 받은 성과 = 받은 단계 줄(확인 필요 줄 포함)이나 수령일이 있는 고용지원금 정산 차수. 환불이 끝난 고객은 알리지 않는다.
 */
export function missingOutcomeInvoices(
  customer: Pick<DashboardCustomer, "contractDate" | "feeInvoices" | "outcomes" | "laborSettlements" | "refundRecorded" | "legacyRefunds"> & {
    terms: Pick<TermsDto, "refundRequests">;
  },
): FeeInvoice[] {
  const invoices = netFeeInvoices(customer.feeInvoices, customer.contractDate);
  if (invoices.length === 0) return [];
  // refundDoneOf(dashboard-view)와 같은 조건 — 그쪽이 이 모듈을 쓰므로 여기서 다시 적는다.
  const refunded =
    customer.refundRecorded || customer.legacyRefunds.length > 0 || customer.terms.refundRequests.some((r) => r.result === "refunded");
  if (refunded) return [];
  const received = customer.outcomes.some((o) => o.stage === "received") || customer.laborSettlements.some((s) => isValidDate(s.receivedAt));
  return received ? [] : invoices;
}
