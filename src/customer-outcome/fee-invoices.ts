/**
 * NO.722 클로브 성공보수 계산서 합치기 — 서버·화면이 같이 쓰는 순수 모듈(DB 의존 없음).
 * 취소 상쇄 → 계약일 앞 제외 → 손 입력 청구와 1:1 짝짓기(적힌 계산서 먼저) → 짝 없는 계산서는 「클로브」 청구로 더한다.
 * 저장값(feeClaims)은 건드리지 않는다 — 합친 결과는 보여 주고 계산하는 데만 쓴다.
 */
import { daysBetween, isValidDate } from "./judgment";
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

/**
 * 손 입력 청구와 계산서가 같은 청구일 때의 비용(작을수록 먼저). 금액이 총액 또는 공급가와 다르거나 날짜가 멀면 null.
 * 입금 여부 일치 → 날짜 차이 → 총액 정확 일치 → 공급가 정확 일치 → (할 일 청구) 끝자리 반올림 일치 → 작성일·id 순(rank)으로 가린다.
 */
function matchCost(claim: FeeClaim, invoice: FeeInvoice, rank: number, count: number): number | null {
  if (claim.outcomeId) {
    // 정산 입금 기록(청구일 없음)은 일부 입금이면 클로브 계산서와 자동 연결하지 않는다(미수금 증발 차단).
    // 단 완납 기록(paidAt 있고 paidAmount >= amount, 또는 금액 없는 줄의 입금)은 뒤에 들어온 계산서와 한 건으로 합쳐 이중 집계를 막는다.
    const paidUp =
      isValidDate(claim.paidAt) &&
      (claim.amount !== null ? claim.paidAmount === null || claim.paidAmount >= claim.amount : (claim.paidAmount ?? 0) > 0);
    if (!isValidDate(claim.claimedAt) && !paidUp) return null;
    // 적기 전부터 이미 있던 계산서는 다른 성과의 청구일 수 있어 가로채지 않는다.
    // firstSeenAt 이 있으면 시각으로 가르고, 소비자가 firstSeenAt 을 싣지 않은 경우에는 발급·작성일이 저장일보다 앞선 계산서를 막는다.
    if (claim.savedAt) {
      if (invoice.firstSeenAt) {
        if (claim.savedAt >= invoice.firstSeenAt) return null;
      } else {
        const savedOn = kstDateFromIso(claim.savedAt);
        const issuedOn = [invoice.issueDate, invoice.reportingDate].find(isValidDate);
        if (savedOn && issuedOn && issuedOn < savedOn) return null;
      }
    }
  }
  let amountRank: number;
  if (claim.amount === null) {
    // 금액을 모르고 적은 할 일 청구에 입금이 기록된 경우, 뒤에 온 계산서의 입금액·총액·공급가와 맞거나
    // (청구일이 있는 줄에서) 계산서에 후속 입금·잔액 완납이 들어온 경우에도 한 건으로 합쳐 짝 이탈·이중 집계를 막는다.
    const paid = claim.paidAmount ?? 0;
    if (!claim.outcomeId || paid <= 0) return null;
    const exactPaid = invoice.paidAmount > 0 && paid === invoice.paidAmount;
    const exactTotal = paid === invoice.totalAmount;
    const exactSupply = paid === invoice.supplyValue;
    const roundedPaid = !exactPaid && invoice.paidAmount > 0 && Math.abs(invoice.paidAmount - paid) < ROUNDED_OFF;
    const roundedTotal = !exactTotal && !exactSupply && Math.abs(invoice.totalAmount - paid) < ROUNDED_OFF;
    const roundedSupply = !exactTotal && !exactSupply && !roundedTotal && Math.abs(invoice.supplyValue - paid) < ROUNDED_OFF;
    const partialWithInvoice = isValidDate(claim.claimedAt) && invoice.paidAmount > 0 && paid < invoice.totalAmount;
    if (!exactPaid && !exactTotal && !exactSupply && !roundedPaid && !roundedTotal && !roundedSupply && !partialWithInvoice) return null;
    amountRank = exactPaid
      ? 4 * count
      : exactTotal || exactSupply
        ? 5 * count
        : roundedPaid || roundedTotal || roundedSupply
          ? 6 * count
          : 7 * count;
  } else {
    const exactTotal = claim.amount === invoice.totalAmount;
    const exactSupply = claim.amount === invoice.supplyValue;
    const roundedTotal = !exactTotal && !exactSupply && Boolean(claim.outcomeId) && Math.abs(invoice.totalAmount - claim.amount) < ROUNDED_OFF;
    const roundedSupply = !exactTotal && !exactSupply && !roundedTotal && Boolean(claim.outcomeId) && Math.abs(invoice.supplyValue - claim.amount) < ROUNDED_OFF;
    if (!exactTotal && !exactSupply && !roundedTotal && !roundedSupply) return null;
    amountRank = exactTotal ? 0 : exactSupply ? count : roundedTotal ? 2 * count : 3 * count;
  }
  const days = nearestDays(claim, invoice);
  if (days > MATCH_DAYS) return null;
  const claimPaid = (claim.paidAmount ?? 0) > 0 || isValidDate(claim.paidAt);
  const paidMismatch = claimPaid !== isPaid(invoice) ? (MATCH_DAYS + 1) * 9 * count : 0;
  return paidMismatch + days * 9 * count + amountRank + rank;
}

/** 손 입력의 빈 받은 금액·받은 날을 계산서 입금으로 채운다. 예정액 미상 할 일 청구에 계산서 후속 입금이 더 커지면 최신 입금액을 반영한다. */
function manualWith(claim: FeeClaim, invoice: FeeInvoice): EffectiveFeeClaim {
  const base: EffectiveFeeClaim = { ...claim, source: "manual", invoice };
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
  customer: Pick<DashboardCustomer, "contractDate" | "feeInvoices"> & { terms: Pick<TermsDto, "feeClaims"> },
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
  for (const i of order) {
    const c = invoices.findIndex((invoice) => invoice.id === claims[i].invoiceId);
    if (c >= 0 && !usedInvoices.has(c)) pair(i, c);
  }
  // 금액도 입금액도 없는 줄은 어느 계산서와도 금액으로 못 맞춘다. 표에 자리만 차지하면 동점일 때 다른 청구의 짝이 바뀐다.
  const claimsLeft = order.filter((i) => !matched.has(i) && (claims[i].amount !== null || (Boolean(claims[i].outcomeId) && (claims[i].paidAmount ?? 0) > 0)));
  const invoicesLeft = invoices.map((_, c) => c).filter((c) => !usedInvoices.has(c));
  const cost = (r: number, c: number) => matchCost(claims[claimsLeft[r]], invoices[invoicesLeft[c]], c, invoicesLeft.length);
  for (const [r, c] of bestPairs(claimsLeft.length, invoicesLeft.length, cost)) pair(claimsLeft[r], invoicesLeft[c]);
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
