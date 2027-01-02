/**
 * 할 일의 돈 사실(NO.1092) — 성과 · 성공보수 청구 · 계약 근거 · 확정 전 계획.
 * 금액은 `money` 에만 싣는다.
 */
import { createHash } from "node:crypto";
import { editionFromContractDate, effectiveEdition } from "../../customer-outcome/dashboard-view";
import { type EffectiveFeeClaim, MATCH_DAYS, bestPairs, effectiveFeeClaimsOf, netFeeInvoices } from "../../customer-outcome/fee-invoices";
import {
  type CustomerTerms,
  KIND_BUCKET,
  type OutcomeKind,
  type OutcomeStage,
  daysBetween,
  endsAtSelection,
  isValidDate,
  lineStatus,
} from "../../customer-outcome/judgment";
import type { FeeClaim, FeeInvoice, TermsDto } from "../../customer-outcome/types";
import { isRealBizno } from "../policy-deadline/company-files";
import { byCustomerKey, keysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, normalizeOwnerName } from "../policy-deadline/owner-name";
import { type DutyMoney, type DutyStake, type TierFee, reckonedFee, successFeeOf, tierFeeOf } from "./fee-money";
import { type CoreReaders, type MoneyContext, type OwnedCompany, perLoad } from "./load-context";
import { type LooseTier, type Sheet, type SheetRow, feeDayOf, matchTiers, readSheets, tierKey } from "./settled-tiers";

type In = { in: string[] };

interface OutcomeRecord {
  id: string;
  customerKey: string;
  companyName: string;
  kind: string;
  policyName: string;
  stage: string;
  appliedAt: string | null;
  selectedAt: string | null;
  guaranteedAt: string | null;
  receivedAt: string | null;
  failedAt: string | null;
  amount: bigint | null;
  needsReview: boolean;
  version: number;
  bucketKey: string | null;
  bucketAttempt: number | null;
  files: unknown;
  createdAt: Date;
  updatedAt: Date;
}

/** 읽은 성과 한 줄 — 금액은 원 단위 숫자다. */
export type SavedOutcome = Omit<OutcomeRecord, "amount"> & { amount: number | null };

interface TermsRecord {
  customerKey: string;
  edition: string;
  editionSource: string;
  signedAt: string | null;
  modusignDocumentId: string | null;
  feeRates: unknown;
  feeClaims: unknown;
  version: number;
  updatedAt: Date;
}

interface InvoiceRecord {
  id: string;
  bizno: string;
  reportingDate: string;
  issueDate: string | null;
  supplyValue: bigint;
  totalAmount: bigint;
  paidAmount: bigint;
  paidAt: string | null;
  createdAt: Date;
}

export interface OutcomeReadDb {
  customerOutcome: {
    findMany(args: {
      where: { customerKey: In; deletedAt: null };
      select: {
        id: true;
        customerKey: true;
        companyName: true;
        kind: true;
        policyName: true;
        stage: true;
        appliedAt: true;
        selectedAt: true;
        guaranteedAt: true;
        receivedAt: true;
        failedAt: true;
        amount: true;
        needsReview: true;
        version: true;
        bucketKey: true;
        bucketAttempt: true;
        files: true;
        createdAt: true;
        updatedAt: true;
      };
    }): PromiseLike<OutcomeRecord[]>;
  };
}

export interface MoneyReadDb extends OutcomeReadDb {
  customerContractTerms: {
    findMany(args: {
      where: { customerKey: In };
      select: {
        customerKey: true;
        edition: true;
        editionSource: true;
        signedAt: true;
        modusignDocumentId: true;
        feeRates: true;
        feeClaims: true;
        version: true;
        updatedAt: true;
      };
    }): PromiseLike<TermsRecord[]>;
  };
  clobeFeeInvoice: {
    findMany(args: {
      where: { bizno: In };
      select: {
        id: true;
        bizno: true;
        reportingDate: true;
        issueDate: true;
        supplyValue: true;
        totalAmount: true;
        paidAmount: true;
        paidAt: true;
        createdAt: true;
      };
    }): PromiseLike<InvoiceRecord[]>;
  };
  customerOutcomeSettlementLink: {
    findMany(args: { where: { outcomeId: In } | { entryId: In }; select: typeof LINK_SELECT }): PromiseLike<SettlementLink[]>;
  };
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): PromiseLike<T>;
  consultingPlan: {
    findMany(args: {
      where: { customerKey: In; status: "draft" };
      select: { id: true; customerKey: true; companyName: true; createdAt: true };
    }): PromiseLike<{ id: string; customerKey: string; companyName: string; createdAt: Date }[]>;
  };
}

const LINK_SELECT = { outcomeId: true, entryId: true, tierId: true, status: true } as const;
type SettlementLink = Record<keyof typeof LINK_SELECT, string>;
type SettlementEntry = { id: string; tiers: unknown; updatedAt: Date };

/** 정산 줄의 차수 칸만 가져온다. 휴지통의 줄과 다른 줄로 합친 줄은 없는 줄이다. */
const TIERS_SQL = `
  SELECT "id", "data"->'정산정보' AS "tiers", "updatedAt"
  FROM "PolicyFundEntry"
  WHERE "id" = ANY($1::text[])
    AND COALESCE("data"->>'_deletedAt', '') = ''
    AND COALESCE("data"->>'_mergedInto', '') = ''`;

/** 고객의 정산 줄 모두 — 성과에 이어지지 않은 차수도 받은 돈이다. 식은 ERP 색인(customer-360 lookup)과 맞춘다. */
function sheetSql(table: "PolicyFundEntry" | "LaborSubsidyEntry", bizno: string, phone: string, name: string): string {
  const digits = (field: string) => `regexp_replace("data"->>'${field}', '[^0-9]', '', 'g')`;
  return `
  SELECT "id", "data"->'정산정보' AS "tiers", "updatedAt", ${name} AS "companyName",
    ${digits(bizno)} AS "bizno", ${digits(phone)} AS "phone"
  FROM "${table}"
  WHERE (${digits(bizno)} = ANY($1::text[]) OR ${digits(phone)} = ANY($2::text[]))
    AND COALESCE("data"->>'_deletedAt', '') = ''
    AND COALESCE("data"->>'_mergedInto', '') = ''`;
}
const POLICY_SHEETS_SQL = sheetSql("PolicyFundEntry", "04사업자번호", "03대표연락처", `"data"->>'01업체명'`);
const LABOR_SHEETS_SQL = sheetSql("LaborSubsidyEntry", "사업자번호", "연락처", `COALESCE("data"->>'상호명', "data"->>'업체명')`);
/** 고용지원금 정산의 보관함 값 — 열쇠가 있으면 빈 배열이어도 이 값이 정본이다(ERP 와 같은 규칙). */
const STORED_SQL = `SELECT "key", "value", "updatedAt" FROM "JsonCache" WHERE "key" = ANY($1::text[])`;
const storedKey = (bizno: string) => `secstore:${bizno}:labor-subsidy:settlement`;
type SheetRecord = SheetRow & { companyName: string | null; bizno: string | null; phone: string | null };

const unique = (values: string[]): string[] => [...new Set(values)];

/** 정확히 담지 못하는 금액으로는 판단하지 않는다. */
function exactWon(value: bigint): number {
  const won = Number(value);
  if (!Number.isSafeInteger(won)) throw new Error("금액이 안전한 정수 범위를 넘습니다");
  return won;
}

const namedKeys = (ctx: MoneyContext): string[] => unique(ctx.companies.flatMap((company) => keysOf(company.row)));

/** 상호가 적힌 줄 — 별칭까지 보고, 전화번호 줄은 상호가 같아야 이 업체 것이다. 본 열쇠 줄이 먼저다. */
function namedRowsOf<T extends { customerKey: string; companyName: string }>(company: OwnedCompany, grouped: ReadonlyMap<string, T[]>): T[] {
  return keysOf(company.row)
    .flatMap((key) => grouped.get(key) ?? [])
    .filter((row) => isOwnRow({ customerKey: row.customerKey, ownerName: normalizeOwnerName(row.companyName) }, company.row));
}

/** 고객마다의 성과 줄 — 성과 · 청구 · 정책이 나눠 읽는다. */
export function outcomeRows(db: OutcomeReadDb, mayUseKind?: (customerKey: string, kind: OutcomeKind) => boolean) {
  return perLoad(async (ctx: MoneyContext) => {
    const keys = namedKeys(ctx);
    const rows =
      keys.length === 0
        ? []
        : await db.customerOutcome.findMany({
            where: { customerKey: { in: keys }, deletedAt: null },
            select: {
              id: true,
              customerKey: true,
              companyName: true,
              kind: true,
              policyName: true,
              stage: true,
              appliedAt: true,
              selectedAt: true,
              guaranteedAt: true,
              receivedAt: true,
              failedAt: true,
              amount: true,
              needsReview: true,
              version: true,
              bucketKey: true,
              bucketAttempt: true,
              files: true,
              createdAt: true,
              updatedAt: true,
            },
          });
    const grouped = byCustomerKey(rows.map((row): SavedOutcome => ({ ...row, amount: row.amount === null ? null : exactWon(row.amount) })));
    const seen = (customerKey: string, row: SavedOutcome) => !mayUseKind || mayUseKind(customerKey, row.kind as OutcomeKind);
    return new Map(ctx.companies.map((company) => [company.key, namedRowsOf(company, grouped).filter((row) => seen(company.key, row))]));
  });
}

const isDateOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
const isWonOrNull = (value: unknown): value is number | null => value === null || Number.isFinite(value);

/** 깨진 줄을 건너뛰면 청구한 돈이 「청구 전」으로 보인다. 오류에는 내용을 싣지 않고, 메모는 가져오지 않는다. */
function feeClaimsOf(raw: unknown): FeeClaim[] {
  const broken = () => new Error("청구 기록 모양이 맞지 않습니다");
  if (!Array.isArray(raw)) throw broken();
  return raw.map((line: unknown) => {
    const { id, claimedAt, amount, paidAt, paidAmount, invoiceId, outcomeId, savedAt } = (line ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || !isDateOrNull(claimedAt) || !isDateOrNull(paidAt) || !isWonOrNull(amount) || !isWonOrNull(paidAmount)) {
      throw broken();
    }
    return {
      id,
      claimedAt,
      amount,
      paidAt,
      paidAmount,
      memo: "",
      ...(typeof invoiceId === "string" && { invoiceId }),
      ...(typeof outcomeId === "string" && { outcomeId }),
      ...(typeof savedAt === "string" && { savedAt }),
    };
  });
}

const NO_TERMS: TermsDto = {
  customerKey: "",
  edition: "unknown",
  editionSource: "",
  signedAt: null,
  feeRates: {},
  faultChecked: false,
  faultReasons: [],
  faultMemo: "",
  feeClaims: [],
  refundRequests: [],
  refundExempt: [],
  version: 0,
  updatedAt: null,
  updatedByName: "",
};

/** 날짜를 모르는 청구는 날짜 있는 청구를 모두 짝지은 다음에 붙인다. */
const UNDATED_COST = 100_000;
/** 청구할 수 없는 성과는 청구할 수 있는 성과를 모두 짝지은 다음에 붙인다 — 어떤 날짜 차이보다도 크다. */
const UNBILLABLE_COST = 10_000_000;
/** 날짜 차이가 하루라도 다르면 늘 날짜가 먼저다. 이보다 작은 몫은 차이가 같을 때 고르는 데만 쓴다. */
const ONE_DAY = 1_000_000;
/** 정산에 적은 수금일은 통장에 찍힌 날과 며칠 어긋난다. 이 일수 안이면 같은 입금으로 본다 — 달마다 받는 돈은 이보다 멀다. */
const SAME_PAY_DAYS = 7;

/**
 * 청구한 날. 안 적었으면 맞은 계산서의 날짜로 본다.
 * 입금된 날은 청구한 날이 아니다 — 그날로 견주면 입금을 적는 순간 짝이 다른 성과로 옮겨 가 안 들어온 돈이 빠진다.
 */
function claimDateOf({ claimedAt, invoice }: EffectiveFeeClaim): string | undefined {
  return [claimedAt, invoice?.reportingDate].find(isValidDate) ?? undefined;
}

/** 화면의 금액 칸은 만 원 단위라 계산서와 끝자리가 다를 수 있다. 그보다 크게 다르면 다른 돈이다. */
const ROUNDED_OFF = 10_000;
const sameBill = ({ amount }: FeeClaim, { totalAmount, supplyValue }: FeeInvoice): boolean =>
  amount === null || [totalAmount, supplyValue].some((billed) => Math.abs(billed - amount) < ROUNDED_OFF);

/** 청구(또는 그 계산서)의 금액이 정산 차수에 적힌 성공보수와 같은가. */
function isFeeOf({ amount, invoice }: EffectiveFeeClaim, fee: number | null): boolean {
  if (fee === null) return false;
  return [amount, invoice?.totalAmount, invoice?.supplyValue].some((won) => typeof won === "number" && Math.abs(won - fee) < ROUNDED_OFF);
}

const latestOf = (days: (string | null | undefined)[]): string | null => days.filter(isValidDate).sort().pop() ?? null;

/** 실제 청구 금액. 손 입력 금액이 비었으면 짝지어진 클로브 계산서 총액을 쓴다. */
function billedAmountOf(claim: EffectiveFeeClaim): number | null {
  return claim.amount ?? claim.invoice?.totalAmount ?? null;
}

/** 계산서보다 먼저 적은 입금은 계산서 줄이 이어받는다. 손 입력에 이미 일부 입금이 있으면 계산서 전액으로 조용히 닫지 않아 미수금 증발·이중 집계를 막는다. */
function billedLine(claim: EffectiveFeeClaim, line: EffectiveFeeClaim): EffectiveFeeClaim {
  const billed = billedAmountOf(claim);
  const linePaid = paidSoFar(line);
  const lineShort = paidOnOf(line) === null || (billed !== null && linePaid !== null && linePaid < billed);
  if (lineShort && linePaid !== null) {
    if (line.amount !== null) return { ...claim, paidAt: line.paidAt ?? claim.paidAt, paidAmount: linePaid };
    const claimPaid = paidSoFar(claim) ?? 0;
    const paidAmount = Math.max(linePaid, claimPaid);
    const paidAt = claimPaid > linePaid ? (claim.paidAt ?? line.paidAt) : (line.paidAt ?? claim.paidAt);
    return { ...claim, paidAt, paidAmount };
  }
  const paidAmount = lineShort ? Math.max(claim.paidAmount ?? 0, line.paidAmount ?? 0) || null : claim.paidAmount;
  return { ...claim, paidAt: claim.paidAt ?? line.paidAt, paidAmount };
}

/** 청구 하나와 그 성과. 성과는 못 찾았을 수 있다. */
interface PairedClaim {
  claim: EffectiveFeeClaim;
  outcome: SavedOutcome | undefined;
  /** 날짜로 짐작한 짝이 아니라 사람이 고른 성과다. */
  picked: boolean;
  /** 계산서 줄(`clobe:<id>`)이 대신한 기존 손 입력 청구 id. */
  mergedClaimId?: string;
}

/** 받은 것이 확인된 성과 — 청구나 정산 차수와 짝지을 수 있다. */
const isReceived = (o: SavedOutcome): boolean =>
  o.stage === "received" && !o.needsReview && Boolean(KIND_BUCKET[o.kind as OutcomeKind]) && isValidDate(o.receivedAt);

/** 정산에서 읽은 돈과 성과마다 받을 돈. */
interface CompanyMoney {
  /** 청구할 수 있는 성과. */
  billable: ReadonlySet<string>;
  /** 정산에서 청구한 성과와 그 정산. */
  settled: ReadonlyMap<string, Settlement>;
  moneyOf: ReadonlyMap<string, DutyMoney>;
}

/**
 * 받은 성과와 청구를 짝짓는다. 답은 청구 하나에 한 줄이다 — 날짜만 적은 줄과 그 계산서를 둘 다 내면 같은 돈을 두 번 받으라고 한다.
 * 성과 번호가 적힌 청구는 그 성과의 것이다 — 그 성과를 못 찾아도 다른 성과에 붙이지 않는다. 나머지만 날짜로 하나씩 짝짓는다.
 * 청구할 수 없는 성과가 청구를 가져가면 이미 청구한 성과를 또 청구하라고 한다. 앞 계약의 청구가 이번 계약의 성과에 붙으면 청구할 돈을 놓친다.
 */
function pairClaims(
  outcomes: readonly SavedOutcome[],
  claims: readonly EffectiveFeeClaim[],
  { contractDate, billable, settled, moneyOf }: Pick<CompanyMoney, "billable" | "settled" | "moneyOf"> & { contractDate: string | null },
): PairedClaim[] {
  const paired = new Map<number, SavedOutcome>();
  claims.forEach(({ outcomeId }, c) => {
    const outcome = outcomeId && outcomes.find((o) => o.id === outcomeId);
    if (outcome) paired.set(c, outcome);
  });
  const named = new Set([...paired.values()].map((o) => o.id));
  const byReceived = [...outcomes].sort((a, b) => ((a.receivedAt ?? "") + a.id < (b.receivedAt ?? "") + b.id ? -1 : 1));
  const received = byReceived.filter((o) => isReceived(o) && !named.has(o.id));
  const all = claims.map((_, c) => c);
  /** 입금을 적으면 줄 번호가 바뀐다. 계산서 번호로 세워야 같은 날 끊은 청구의 차례가 그대로다. */
  const turnId = (c: number) => claims[c]!.invoice?.id ?? claims[c]!.id;
  const left = all
    .filter((c) => !claims[c]!.outcomeId)
    .map((c) => ({ c, at: claimDateOf(claims[c]!) ?? "" }))
    .sort((a, b) => (a.at + turnId(a.c) < b.at + turnId(b.c) ? -1 : 1))
    .map(({ c }) => c);
  /** 계산서보다 먼저 손으로 적은 청구. 그 청구의 계산서가 다른 성과로 가지 않게 여기서 받는다. */
  const awaiting = all.filter((c) => claims[c]!.outcomeId && !claims[c]!.invoice);

  /** 청구 금액이 이 성과의 성공보수와 같은가. */
  const isSameFee = (id: string, claim: EffectiveFeeClaim): boolean => isFeeOf(claim, settled.get(id)?.fee ?? moneyOf.get(id)?.fee ?? null);
  /** 금액이 이 성과의 성공보수와는 다르고, 받은 다른 성과의 것과 같은 청구인가. 성공보수를 모르는 성과만 있으면 가르지 않는다. */
  const isOthersFee = (id: string, claim: EffectiveFeeClaim): boolean => !isSameFee(id, claim) && received.some((other) => isSameFee(other.id, claim));
  /** 청구일 없는 청구가 이 성과의 것일 만한 차례. 정산과 같은 날 들어온 돈 → 금액이 성공보수와 같은 성과 → 나머지이고, 같은 차례면 정산에 없는 성과가 먼저다. */
  const undatedTurn = (id: string, claim: EffectiveFeeClaim): number => {
    const settlement = settled.get(id);
    const isSame = isSameFee(id, claim);
    if (settlement?.paidOn && settlement.paidOn === claim.paidAt && (isSame || billedAmountOf(claim) === null)) return 0;
    return (isSame ? 1 : 3) + (settlement ? 1 : 0);
  };
  const outcomeCost = ({ id, receivedAt }: SavedOutcome, claim: EffectiveFeeClaim): number | null => {
    const claimedOn = claimDateOf(claim);
    // 며칠 사이에 받은 성과가 둘이면 날짜만으로는 남의 청구를 가져간다. 그러면 아직 청구하지 않은 성과가 청구한 것이 된다.
    const days = claimedOn
      ? Math.abs(daysBetween(receivedAt!, claimedOn)) + (isOthersFee(id, claim) ? MATCH_DAYS : 0)
      : UNDATED_COST + undatedTurn(id, claim);
    // 청구일을 몰라도 계약 앞에 들어온 돈은 앞 계약의 것이다.
    const from = claimedOn ?? claim.paidAt;
    if (isValidDate(from) && isValidDate(contractDate) && from < contractDate) return billable.has(id) ? null : days;
    return billable.has(id) ? days : UNBILLABLE_COST + days;
  };
  /**
   * 적은 뒤에 들어온 계산서만 날짜로 견준다. 적기 전부터 있던 계산서는 이미 다른 성과의 청구로 보이던 것이다 —
   * 가져가면 청구한 성과를 또 청구하라고 하므로, 가져갈 성과가 하나도 없을 때만 한 줄로 합친다.
   * 손으로 따로 적은 청구는 사람이 나눠 적은 것이다. 계산서가 붙었어도 이 줄을 대신하지 않는다.
   */
  const awaitingCost = (c: number, claim: EffectiveFeeClaim): number | null => {
    const line = claims[c]!;
    const { invoice } = claim;
    const from = [claimDateOf(line), line.paidAt].find(isValidDate);
    const typedApart = claim.source === "manual" && !claim.invoiceId;
    if (!invoice || !from || typedApart || !sameBill(line, invoice)) return null;
    const issued = [invoice.reportingDate, invoice.issueDate].filter(isValidDate);
    const days = Math.min(...issued.map((on) => Math.abs(daysBetween(from, on))));
    if (days > MATCH_DAYS) return null;
    const outcome = paired.get(c);
    // 청구일 없는 정산 입금 기록: 부분 입금은 계산서와 합치지 않고(미수 증발·혼합 차단), 완납 기록도 다른 미청구 성과가 없을 때만(UNDATED_COST) 흡수한다.
    const hasClaimDate = isValidDate(claimDateOf(line));
    if (!hasClaimDate && paidOnOf(line) === null) return null;
    // 금액이 적힌 청구(Pass 2A)와 금액 미상 일부 입금 청구(Pass 2B)는 effectiveFeeClaimsOf 에서 이미 적격 짝짓기를 마쳤다.
    // 거절된 건을 여기서 다시 합치면 선행 완납 계산서·타 invoiceId 청구와 섞여 미수금 왜곡·영구 409·타 청구 덮어쓰기가 생긴다.
    if (line.amount !== null || (line.paidAmount ?? 0) > 0) return null;
    if (hasClaimDate && outcome && (line.savedAt ?? "") < (invoice.firstSeenAt ?? "")) return days;
    if (isValidDate(outcome?.receivedAt) && outcomeCost(outcome, claim) === null) return null;
    return UNDATED_COST + days;
  };
  /**
   * 날짜 차이의 합이 같을 때 고르는 몫. 앞선 줄이 앞선 청구를 갖는다 — 먼저 받은 성과가 먼저 청구한 것이다.
   * 이미 적은 줄은 안 적은 성과보다 앞선다. 다른 성과의 할 일이 사라지는 쪽보다 안전하다.
   * 차례는 청구를 적어도 안 바뀐다 — 바뀌면 청구를 하나 적을 때 남은 성과끼리 계산서를 맞바꾼다.
   */
  const tie = (turn: number, i: number) => turn * left.length + (2 * outcomes.length - turn) * i;
  const pairs = bestPairs(received.length + awaiting.length, left.length, (r, i) => {
    const claim = claims[left[i]!]!;
    const line = awaiting[r - received.length];
    const outcome = line === undefined ? received[r]! : paired.get(line);
    const turn = outcome ? byReceived.indexOf(outcome) : 0;
    const cost = line === undefined ? outcomeCost(received[r]!, claim) : awaitingCost(line, claim);
    return cost === null ? null : cost * ONE_DAY + tie(line === undefined ? outcomes.length + turn : turn, i);
  });
  /** 계산서가 들어온 줄 → 그 계산서. 계산서가 그 줄을 대신한다. */
  const billedBy = new Map<number, number>();
  for (const [r, i] of pairs) {
    const line = awaiting[r - received.length];
    if (line !== undefined) billedBy.set(line, left[i]!);
    const outcome = line === undefined ? received[r] : paired.get(line);
    if (outcome) paired.set(left[i]!, outcome);
  }
  const lineOf = new Map([...billedBy].map(([line, bill]) => [bill, claims[line]!]));
  return claims.flatMap((claim, c) => {
    if (billedBy.has(c)) return [];
    const line = lineOf.get(c);
    return [
      {
        claim: line ? billedLine(claim, line) : claim,
        outcome: paired.get(c),
        picked: Boolean(claim.outcomeId ?? line?.outcomeId),
        ...(line && claim.source === "clobe" ? { mergedClaimId: line.id } : {}),
      },
    ];
  });
}

/** 성공보수를 청구할 수 있는 수령인가 — 계약 안의 확인된 돈. */
function isBillable(terms: CustomerTerms, row: SavedOutcome): boolean {
  if (!KIND_BUCKET[row.kind as OutcomeKind]) return false;
  const status = lineStatus(terms, {
    kind: row.kind as OutcomeKind,
    stage: row.stage as OutcomeStage,
    amount: row.amount,
    receivedAt: row.receivedAt,
    needsReview: row.needsReview,
  });
  return status === "counted" || status === "fee-only";
}

/** 정산 줄에 이어진 성과의 성공보수 수금일. `paidOn` 이 null 이면 아직 안 들어왔고, `dueOn` 은 미리 적어 둔 들어올 날이다. */
interface Settlement extends TierFee {
  paidOn: string | null;
  dueOn: string | null;
}

/**
 * 이어진 차수의 「정산일」(성공보수 수금일)을 읽는다. 차수를 못 찾거나, 돈이 안 들어온 채 이음이 풀렸으면 null — 이어지지 않은 성과다.
 * 줄을 마지막으로 고친 날보다 뒤의 날짜는 미리 적은 것이다. 그날이 지나도 사람이 확인하기 전에는 받은 돈이 아니다.
 * 모양이 깨졌으면 던진다. 빈 칸으로 읽으면 받은 돈을 또 확인하라고 하고, 없는 줄로 읽으면 또 청구하라고 한다.
 */
function settlementOf(link: SettlementLink, entry: SettlementEntry | undefined): Settlement | null {
  if (!entry) return null;
  const saved = typeof entry.tiers === "string" ? entry.tiers.trim() : entry.tiers;
  const tiers: unknown = typeof saved === "string" && saved !== "" ? JSON.parse(saved) : saved || [];
  if (!Array.isArray(tiers) || tiers.some((tier) => tier === null || typeof tier !== "object" || Array.isArray(tier))) {
    throw new Error("정산 차수 모양이 맞지 않습니다");
  }
  const tier = (tiers as Record<string, unknown>[]).find(({ id }) => String(id ?? "").trim() === link.tierId);
  if (!tier) return null;
  const { paidOn, dueOn } = feeDayOf(tier["정산일"], entry.updatedAt);
  if (paidOn !== null) return { ...tierFeeOf(tier), paidOn, dueOn: null };
  return link.status === "active" ? { ...tierFeeOf(tier), paidOn: null, dueOn } : null;
}

/** 지금까지 들어온 돈 — `effectiveFeeClaimsOf` 가 계산서 입금까지 합쳐 준 값을 그대로 써, 매출 집계와 할 일이 어긋나지 않게 한다. */
function paidSoFar({ paidAmount }: EffectiveFeeClaim): number | null {
  return paidAmount && paidAmount > 0 ? paidAmount : null;
}

/** 청구 줄 판 번호 — 계약 조건 판이나 계산서 입금액·입금일이 바뀌면 달라져 동기화·타 화면 수정 직후 이중 합산을 막는다. */
function claimVersion(termsVersion: number, { invoice }: EffectiveFeeClaim): number {
  const paidAmount = invoice?.paidAmount ?? 0;
  const paidAt = invoice?.paidAt ?? "";
  if (paidAmount === 0 && paidAt === "") return termsVersion;
  return parseInt(createHash("sha256").update(JSON.stringify([termsVersion, paidAmount, paidAt])).digest("hex").slice(0, 12), 16);
}

/** 다 받은 청구만 받은 날이 있다 — 일부만 들어왔으면 아직 받을 돈이 있다. */
function paidOnOf(claim: EffectiveFeeClaim): string | null {
  const billed = billedAmountOf(claim);
  const { paidAt, paidAmount } = claim;
  const short = billed !== null && paidAmount !== null && (paidSoFar(claim) ?? 0) < billed;
  return isValidDate(paidAt) && !short ? paidAt : null;
}

/** 청구일이 이 날들의 사이이거나 그 앞뒤 한 달 안인가 — 받은 뒤 청구하고 그 뒤에 입금되는 것이 보통이다. 청구일을 모르면 입금일로 보고, 둘 다 모르면 멀다고 하지 않는다. */
function isNear(claim: EffectiveFeeClaim, days: readonly (string | null | undefined)[]): boolean {
  const on = [claimDateOf(claim), claim.paidAt].find(isValidDate);
  const known = days.filter(isValidDate).sort();
  return !on || (known.length > 0 && daysBetween(known[0]!, on) >= -MATCH_DAYS && daysBetween(known.at(-1)!, on) <= MATCH_DAYS);
}

/** 성과 탭이 보여 주는 그 조건 줄 — 본 열쇠의 줄, 없으면 옛 열쇠의 줄. 다른 줄을 보면 화면에 적힌 청구를 또 하라고 한다. */
// 이 표에는 상호가 없어 여러 업체가 함께 쓰는 번호로는 찾지 않는다.
export function contractTerms(db: Pick<MoneyReadDb, "customerContractTerms">) {
  return perLoad(async (ctx: MoneyContext) => {
    const keys = unique(ctx.companies.flatMap((company) => company.keys));
    const rows =
      keys.length === 0
        ? []
        : await db.customerContractTerms.findMany({
            where: { customerKey: { in: keys } },
            select: {
              customerKey: true,
              edition: true,
              editionSource: true,
              signedAt: true,
              modusignDocumentId: true,
              feeRates: true,
              feeClaims: true,
              version: true,
              updatedAt: true,
            },
          });
    const grouped = byCustomerKey(rows);
    return new Map(ctx.companies.map((company) => [company.key, company.keys.flatMap((key) => grouped.get(key) ?? [])[0]]));
  });
}

export function moneyReaders(
  db: MoneyReadDb,
  outcomes: ReturnType<typeof outcomeRows> = outcomeRows(db),
  termsRow: ReturnType<typeof contractTerms> = contractTerms(db),
): Pick<CoreReaders, "outcomes" | "claims" | "contract" | "plans"> & {
  /** 고객마다 아직 안 들어온 성공보수. 걸린 돈이 없는 고객과 기록이 깨진 고객은 답에 없다. */
  stakes(ctx: MoneyContext): Promise<ReadonlyMap<string, DutyStake>>;
} {
  const invoiceRows = perLoad(async (ctx: MoneyContext) => {
    const biznosOf = (company: OwnedCompany) =>
      company.keys.map((key) => (key.startsWith("b:") ? key.slice(2) : "")).filter(isRealBizno);
    const biznos = unique(ctx.companies.flatMap(biznosOf));
    const rows =
      biznos.length === 0
        ? []
        : await db.clobeFeeInvoice.findMany({
            where: { bizno: { in: biznos } },
            select: {
              id: true,
              bizno: true,
              reportingDate: true,
              issueDate: true,
              supplyValue: true,
              totalAmount: true,
              paidAmount: true,
              paidAt: true,
              createdAt: true,
            },
          });
    const grouped = new Map<string, FeeInvoice[]>();
    for (const { bizno, createdAt, ...row } of rows) {
      const invoice: FeeInvoice = {
        ...row,
        firstSeenAt: createdAt.toISOString(),
        item: "",
        status: "",
        supplyValue: exactWon(row.supplyValue),
        totalAmount: exactWon(row.totalAmount),
        paidAmount: exactWon(row.paidAmount),
      };
      grouped.set(bizno, [...(grouped.get(bizno) ?? []), invoice]);
    }
    return new Map(ctx.companies.map((company) => [company.key, biznosOf(company).flatMap((bizno) => grouped.get(bizno) ?? [])]));
  });

  /** 고객마다의 정산 칸(정책자금 · 고용지원금). 못 푼 고객은 null. */
  const sheets = perLoad(async (ctx: MoneyContext) => {
    const keys = namedKeys(ctx);
    const biznos = keys.flatMap((key) => (key.startsWith("b:") && isRealBizno(key.slice(2)) ? [key.slice(2)] : []));
    const phones = keys.flatMap((key) => (key.startsWith("p:") ? [key.slice(2)] : []));
    const rowsOf = async (query: string) => {
      const found = biznos.length + phones.length === 0 ? [] : await db.$queryRawUnsafe<SheetRecord[]>(query, biznos, phones);
      return byCustomerKey(
        found.map((row) => ({ ...row, customerKey: isRealBizno(row.bizno ?? "") ? `b:${row.bizno}` : `p:${row.phone}`, companyName: row.companyName ?? "" })),
      );
    };
    const [policy, labor, stored] = await Promise.all([
      rowsOf(POLICY_SHEETS_SQL),
      rowsOf(LABOR_SHEETS_SQL),
      biznos.length === 0 ? [] : db.$queryRawUnsafe<{ key: string; value: unknown; updatedAt: Date }[]>(STORED_SQL, biznos.map(storedKey)),
    ]);
    const storedBy = new Map(stored.map((row) => [row.key, row]));
    return new Map(
      ctx.companies.map((company): [string, Sheet | null] => {
        const kept = keysOf(company.row).flatMap((key) => {
          const row = key.startsWith("b:") ? storedBy.get(storedKey(key.slice(2))) : undefined;
          return row ? [{ customerKey: key, id: row.key, tiers: row.value, updatedAt: row.updatedAt }] : [];
        });
        const replaced = new Set(kept.map((row) => row.customerKey));
        // 보관함이 있으면 사업자번호 없는 옛 줄도 이 업체의 옛 기록이다. 함께 읽으면 보관함에서 지운 돈이 되살아난다.
        const isStale = (key: string) => replaced.has(key) || (kept.length > 0 && key.startsWith("p:"));
        const laborRows = namedRowsOf(company, labor).filter((row) => !isStale(row.customerKey));
        try {
          return [company.key, readSheets(namedRowsOf(company, policy), [...kept, ...laborRows])];
        } catch (error) {
          console.error("[policy-duty] 이어지지 않은 정산 읽기 실패", error instanceof Error ? error.name : "Unknown");
          return [company.key, null];
        }
      }),
    );
  });

  /** 기록이 깨진 고객은 답에서 빠진다 — 그 고객만 「못 읽음」이 되고 다른 고객의 돈 할 일은 그대로 나온다. */
  const billing = perLoad(async (ctx: MoneyContext) => {
    const [saved, terms, invoices, sheetOf] = await Promise.all([outcomes(ctx), termsRow(ctx), invoiceRows(ctx), sheets(ctx)]);
    const read = ctx.companies.flatMap((company) => {
      const row = terms.get(company.key);
      let feeClaims: FeeClaim[];
      try {
        feeClaims = row ? feeClaimsOf(row.feeClaims) : [];
      } catch (error) {
        console.error("[policy-duty] 청구 기록 읽기 실패", error instanceof Error ? error.name : "Unknown");
        return [];
      }
      const stored: TermsDto = {
        ...NO_TERMS,
        edition: (row?.edition ?? NO_TERMS.edition) as TermsDto["edition"],
        editionSource: (row?.editionSource ?? NO_TERMS.editionSource) as TermsDto["editionSource"],
        signedAt: row?.signedAt ?? null,
        feeClaims,
        version: row?.version ?? 0,
      };
      const contractDate = company.signal?.contractDate ?? null;
      const { edition } = effectiveEdition({ terms: stored, editionGuess: editionFromContractDate(contractDate) });
      const judged: CustomerTerms = {
        contractDate,
        contractFee: null,
        edition,
        signedAt: stored.signedAt,
        feeRates: {},
        faultChecked: false,
        faultReasons: [],
        faultMemo: "",
        refundSettled: false,
      };
      const rows = saved.get(company.key)!;
      const companyInvoices = invoices.get(company.key)!;
      const billable = new Set(rows.filter((o) => isBillable(judged, o)).map((o) => o.id));
      // 아직 안 들어온 지원금은 오늘 들어왔다고 치고 가린다. 금액을 아직 몰라도 약속한 비율은 안다.
      const arrived = (o: SavedOutcome) => ({ ...o, stage: "received", receivedAt: ctx.today, needsReview: false, amount: o.amount ?? 1 });
      const waiting = (o: SavedOutcome) => o.stage !== "received" && o.stage !== "failed" && isBillable(judged, arrived(o));
      const owed = new Set(rows.filter((o) => billable.has(o.id) || waiting(o)).map((o) => o.id));
      const changedOn = kstDateKey(row?.updatedAt ?? ctx.now);
      const { version } = stored;
      const sheet = sheetOf.get(company.key) ?? null;
      const one = { rows, stored, sheet, companyInvoices, billable, owed, feeRates: row?.feeRates, contractDate, version, changedOn };
      return [[company.key, one] as const];
    });
    const billableIds = new Set(read.flatMap(([, one]) => [...one.billable]));
    // 차수와 짝지을 수 있는 받은 성과의 이음, 그리고 읽은 정산 줄에 걸린 이음 — 이미 이어진 차수를 다른 성과에 또 쓰지 않는다.
    const outcomeIds = unique([...billableIds, ...read.flatMap(([, one]) => one.rows.filter(isReceived).map((o) => o.id))]);
    const rowIds = unique(read.flatMap(([, one]) => (one.sheet?.tiers ?? []).flatMap((t) => (t.from === "policy" ? [t.rowId] : []))));
    const linksBy = async (where: { outcomeId: In } | { entryId: In }, ids: string[]) =>
      ids.length === 0 ? [] : await db.customerOutcomeSettlementLink.findMany({ where, select: LINK_SELECT });
    const [links, rowLinks] = await Promise.all([
      linksBy({ outcomeId: { in: outcomeIds } }, outcomeIds),
      linksBy({ entryId: { in: rowIds } }, rowIds),
    ]);
    const linkedKeys = new Set([...links, ...rowLinks].map((link) => tierKey(link.entryId, link.tierId)));
    const activeIds = new Set(links.filter((link) => link.status === "active").map((link) => link.outcomeId));
    const entryIds = unique(links.filter((link) => billableIds.has(link.outcomeId)).map((link) => link.entryId));
    const entries = entryIds.length === 0 ? [] : await db.$queryRawUnsafe<SettlementEntry[]>(TIERS_SQL, entryIds);
    const entryById = new Map(entries.map((entry) => [entry.id, entry]));
    const linkOf = new Map(links.map((link) => [link.outcomeId, link]));
    return new Map(
      read.flatMap(([key, { billable, owed, feeRates, contractDate, stored, sheet, companyInvoices, ...one }]) => {
        // 정산에 이어진 성과는 정산에서 청구한다. 성공보수가 들어온 날까지 적혀 있어야 끝난 것이다.
        const linked = new Map<string, Settlement>();
        try {
          for (const id of billable) {
            const link = linkOf.get(id);
            const settlement = link ? settlementOf(link, entryById.get(link.entryId)) : null;
            if (settlement) linked.set(id, settlement);
          }
        } catch (error) {
          console.error("[policy-duty] 정산 차수 읽기 실패", error instanceof Error ? error.name : "Unknown");
          return [];
        }
        const effectiveClaims = effectiveFeeClaimsOf({
          contractDate,
          feeInvoices: companyInvoices,
          terms: stored,
        });
        // 이어진 정산이 없는 받은 성과를, 아무 성과에도 이어지지 않은 차수와 날 · 금액으로 짝짓는다.
        const pool = one.rows.filter((o) => isReceived(o) && !linked.has(o.id) && (billable.has(o.id) || !activeIds.has(o.id)));
        const matched = matchTiers(pool, sheet?.tiers ?? [], linkedKeys);
        const tiers = new Map(linked);
        for (const [id, { fee, paidOn, dueOn }] of matched) tiers.set(id, { ...fee, paidOn, dueOn });
        const settled = new Map([...tiers].filter(([id]) => billable.has(id)));
        const moneyOf = new Map(
          one.rows.map((row): [string, DutyMoney] => {
            const fee = owed.has(row.id) ? successFeeOf(row, feeRates, linked.get(row.id)) : { rate: null, fee: null };
            return [row.id, { grant: row.amount, ...fee, paid: null }];
          }),
        );
        const claims = pairClaims(one.rows, effectiveClaims, { contractDate, billable, settled, moneyOf });
        const billed = new Set(claims.map(({ outcome }) => outcome?.id));
        const open = [...billable].filter((id) => !billed.has(id) && !settled.get(id)?.paidOn);
        const unbilled = new Set(open.filter((id) => !settled.has(id)));
        const unsettled = open.flatMap((id) => {
          const row = settled.has(id) && one.rows.find((o) => o.id === id);
          return row ? [{ row, dueOn: settled.get(id)!.dueOn }] : [];
        });
        // 청구 줄이 있는 성과는 청구가 받은 날을 정한다. 청구가 하나뿐이고 입금 흔적이 없을 때만 차수의 수금일로 닫는다.
        const paidByTier = new Map<string, string>();
        /** 날짜로 짐작해 닫은 청구와 그 근거 차수. 같은 수금을 설명하는 완납 청구가 따로 있으면 아래에서 되돌린다. */
        const guessed: { claimId: string; tier: Pick<LooseTier, "amount" | "receivedOn" | "paidOn" | "fee"> }[] = [];
        /** 짝지은 성과의 수금으로는 닫지 못해 남는 차수와 다시 견줄 청구. 그 수금이 다른 완납 청구의 것이면 그 청구, 금액이나 날짜가 맞지 않으면 null 을 적는다. */
        const rematch = new Map<string, EffectiveFeeClaim | null>();
        /** 이 청구보다 앞 계약의 돈인가. 계약일 전에 받은 지원금은 수금이 계약 뒤여도 앞 계약의 것이라, 사람이 고르지 않으면 이번 청구를 닫지 않는다. */
        const isPast = (claim: EffectiveFeeClaim, days: readonly (string | null | undefined)[]): boolean => {
          const on = claimDateOf(claim);
          return isValidDate(contractDate) && on !== undefined && on >= contractDate && days.some((day) => isValidDate(day) && day < contractDate);
        };
        for (const { claim, outcome, picked } of claims) {
          if (!outcome || paidSoFar(claim) !== null) continue;
          const tier = tiers.get(outcome.id);
          const days = [outcome.receivedAt, tier?.paidOn];
          // 짐작으로 이은 차수는 차수에 적힌 수령일이 그 돈을 받은 날이다.
          const receivedOn = matched.get(outcome.id)?.receivedOn ?? outcome.receivedAt;
          // 날짜로 짐작한 청구는 금액까지 같아야 같은 돈이다. 매출 칸이 비었으면 총액 × 요율로 견준다.
          if (!picked && !(tier && isFeeOf(claim, reckonedFee(outcome.amount, tier)) && isNear(claim, days) && !isPast(claim, [receivedOn, tier.paidOn]))) {
            rematch.set(claim.id, null);
            continue;
          }
          if (!tier?.paidOn || claims.filter((x) => x.outcome?.id === outcome.id).length > 1) continue;
          paidByTier.set(claim.id, tier.paidOn);
          if (!picked && paidOnOf(claim) === null) guessed.push({ claimId: claim.id, tier: { amount: outcome.amount, receivedOn: outcome.receivedAt, paidOn: tier.paidOn, fee: tier } });
        }
        // 성과 줄과 짝지어지지 않은 미입금 청구(예: 옛 열쇠·상호 변경으로 성과가 빠진 계산서)도 같은 업체 정산정보의
        // 미사용 차수와 금액·날짜가 1:1로 맞고 수금일이 있으면 완납으로 닫는다. 일부 입금은 덮어쓰지 않는다.
        const usedTierKeys = new Set<string>([
          ...[...linked.keys()].flatMap((id) => {
            const link = linkOf.get(id);
            return link ? [tierKey(link.entryId, link.tierId)] : [];
          }),
          ...[...matched.values()].map((tier) => tierKey(tier.rowId, tier.tierId)),
        ]);
        const allSheetTiers = sheet?.tiers ?? [];
        const isUsedTier = (tier: (typeof allSheetTiers)[number]) => usedTierKeys.has(tierKey(tier.rowId, tier.tierId));
        const tierCopyKey = ({ amount, receivedOn }: { amount: number | null; receivedOn: string | null }) =>
          amount !== null && receivedOn ? `${amount}|${receivedOn}` : null;
        // matchTiers 와 같은 사본 차단: 이미 쓰인 차수와 금액·수령일이 같은 다른 줄의 사본도 비워 둔다.
        const takenCopies = new Set<string>(
          allSheetTiers
            .filter(isUsedTier)
            .map(tierCopyKey)
            .filter((copy): copy is string => copy !== null),
        );
        // 이번 계약에서 청구할 수 없는 성과(앞 계약의 것 등)에 이어진 차수는 그 성과에 붙은 청구의 수금이다. 사본도 같다.
        const held = claims.flatMap(({ claim, outcome, picked }) => {
          const link = outcome && !tiers.has(outcome.id) ? linkOf.get(outcome.id) : undefined;
          const tier = link && allSheetTiers.find((one) => one.from === "policy" && one.rowId === link.entryId && one.tierId === link.tierId);
          return tier && (picked || isFeeOf(claim, reckonedFee(tier.amount, tier.fee))) ? [{ claimId: claim.id, tier }] : [];
        });
        const isHeldByOther = (claim: EffectiveFeeClaim, tier: (typeof allSheetTiers)[number]) => {
          const copy = tierCopyKey(tier);
          const holders = held.filter((one) => one.tier === tier || (copy !== null && tierCopyKey(one.tier) === copy));
          return holders.length > 0 && !holders.some((one) => one.claimId === claim.id);
        };
        const looseCost = (claim: EffectiveFeeClaim, tier: (typeof allSheetTiers)[number]): number | null => {
          const on = claimDateOf(claim);
          if (!on || isHeldByOther(claim, tier) || isPast(claim, [tier.receivedOn, tier.paidOn])) return null;
          if (!isFeeOf(claim, reckonedFee(tier.amount, tier.fee))) return null;
          const tierDates = [tier.receivedOn, tier.paidOn].filter(isValidDate);
          if (tierDates.length === 0) return null;
          const days = Math.min(...tierDates.map((day) => Math.abs(daysBetween(on, day))));
          return days <= MATCH_DAYS ? days : null;
        };
        const seenSheetCopy = new Map<string, string>();
        let freeTiers = allSheetTiers.filter((tier) => {
          if (isUsedTier(tier)) return false;
          const copy = tierCopyKey(tier);
          if (copy !== null && takenCopies.has(copy)) return false;
          // 서로 다른 정산 줄에 금액·수령일·수금일이 모두 같은 차수가 중복 저장된 사본은 한 번만 센다.
          if (copy !== null) {
            const sig = `${tier.from}|${copy}|${tier.paidOn ?? ""}`;
            const firstRow = seenSheetCopy.get(sig);
            if (firstRow !== undefined && firstRow !== tier.rowId) return false;
            if (firstRow === undefined) seenSheetCopy.set(sig, tier.rowId);
          }
          return true;
        });
        // 이미 입금 기록이 있는 청구(완납 · 일부 입금 모두, 다른 성과와 날짜로만 짝지어진 경우 포함)가
        // 자신이 설명하는 수금 차수(및 그 사본)를 먼저 소진해야, 같은 금액의 뒤따른 미입금 청구가 잘못 닫히지 않는다.
        const paidExplaining = claims.filter(({ claim, outcome, picked }) => {
          const ownTier = outcome && tiers.get(outcome.id);
          const isOwn = (own: TierFee & { paidOn: string | null }, { amount, receivedAt }: SavedOutcome) =>
            picked || (isFeeOf(claim, reckonedFee(amount, own)) && isNear(claim, [receivedAt, own.paidOn]));
          if (outcome && ownTier?.paidOn && isOwn(ownTier, outcome)) return false;
          if (paidSoFar(claim) === null && paidOnOf(claim) === null) return false;
          const paidDay = paidOnOf(claim) ?? (isValidDate(claim.paidAt) ? claim.paidAt : undefined);
          // 앞 계약 때 청구했어도 이번 계약에 들어와서 받았으면, 그 수금은 이 청구의 것이다.
          const on = latestOf([claimDateOf(claim), paidDay]);
          return !(isValidDate(contractDate) && on && on < contractDate);
        });
        const paidCost = (claim: EffectiveFeeClaim, tier: (typeof guessed)[number]["tier"]): number | null => {
          if (!tier.paidOn) return null;
          if (isValidDate(contractDate) && tier.paidOn < contractDate) return null;
          if (!isFeeOf(claim, reckonedFee(tier.amount, tier.fee))) return null;
          const paidDay = paidOnOf(claim) ?? (isValidDate(claim.paidAt) ? claim.paidAt : undefined);
          const refs = [claimDateOf(claim), paidDay].filter(isValidDate);
          const tierDates = [tier.receivedOn, tier.paidOn].filter(isValidDate);
          if (refs.length === 0 || tierDates.length === 0) return null;
          const days = Math.min(...refs.flatMap((a) => tierDates.map((b) => Math.abs(daysBetween(a, b)))));
          if (days > MATCH_DAYS) return null;
          return paidDay && tier.paidOn === paidDay ? days : days + ONE_DAY;
        };
        if (paidExplaining.length > 0 && freeTiers.length + guessed.length > 0) {
          const paidFree = freeTiers.filter((tier) => tier.paidOn !== null);
          /**
           * 완납 청구가 짐작으로 닫은 청구의 차수를 설명하는가. 입금 한 번으로 청구 둘을 닫지 않는다.
           * 입금한 날이 수금일과 맞을 때만 같은 입금이다 — 다른 달에 따로 받은 같은 금액이, 이미 받은 청구를 다시 열지 않게 한다.
           * 입금한 날을 모르면(통장 짝 없이 정산 완료로만 적힌 계산서) 청구일로 견주되, 다른 성과 곁에 붙어 있으면 그 성과의 돈으로 본다.
           * 사람이 고른 짝은 그대로 믿는다.
           */
          const guessedCost = ({ claim, outcome, picked }: PairedClaim, { tier }: (typeof guessed)[number]): number | null => {
            if (picked) return null;
            const paidDay = paidOnOf(claim) ?? (isValidDate(claim.paidAt) ? claim.paidAt : null);
            if (!paidDay && outcome && isNear(claim, [outcome.receivedAt, tiers.get(outcome.id)?.paidOn])) return null;
            const day = paidDay ?? claimDateOf(claim);
            return day && Math.abs(daysBetween(day, tier.paidOn!)) <= SAME_PAY_DAYS ? paidCost(claim, tier) : null;
          };
          const consumedRefs = new Set<(typeof paidFree)[number]>();
          const consumedCopies = new Set<string>();
          const explained = bestPairs(paidExplaining.length, paidFree.length + guessed.length, (r, c) => {
            const one = paidExplaining[r]!;
            const costOf = (tier: (typeof paidFree)[number]) => (isHeldByOther(one.claim, tier) ? null : paidCost(one.claim, tier));
            const isBefore = (tier: (typeof paidFree)[number]) => isPast(one.claim, [tier.receivedOn, tier.paidOn]);
            const free = paidFree[c];
            if (!free) return guessedCost(one, guessed[c - paidFree.length]!);
            const cost = costOf(free);
            // 입금한 날까지 같은 앞 계약 차수가 아니면 이번 계약의 남는 차수가 먼저다. 남는 것이 없으면 더하지 않는다 — 이미 닫은 청구의 수금을 빼앗지 않는다.
            const isLater = isBefore(free) && paidFree.some((tier) => !isBefore(tier) && costOf(tier) !== null);
            return cost !== null && isLater ? cost + ONE_DAY : cost;
          });
          for (const [r, c] of explained) {
            if (c >= paidFree.length) {
              const { claimId } = guessed[c - paidFree.length]!;
              paidByTier.delete(claimId);
              rematch.set(claimId, paidExplaining[r]!.claim);
              continue;
            }
            const used = paidFree[c]!;
            consumedRefs.add(used);
            const copy = tierCopyKey(used);
            if (copy !== null) consumedCopies.add(copy);
          }
          freeTiers = freeTiers.filter((tier) => {
            if (consumedRefs.has(tier)) return false;
            const copy = tierCopyKey(tier);
            return copy === null || !consumedCopies.has(copy);
          });
        }
        const openUnmatched = claims.filter(({ claim, outcome }) => {
          if ((outcome && !rematch.has(claim.id)) || paidOnOf(claim) !== null || paidSoFar(claim) !== null || paidByTier.has(claim.id)) return false;
          const on = claimDateOf(claim);
          return on ? !(isValidDate(contractDate) && on < contractDate) : Boolean(rematch.get(claim.id));
        });
        /** 수금을 완납 청구에 내준 청구는 그 완납 청구의 것이었을 차수도 받는다. 제 날짜로 맞는 청구가 늘 먼저다. */
        const openCost = ({ claim }: PairedClaim, tier: (typeof freeTiers)[number]): number | null => {
          const given = rematch.get(claim.id);
          const isOthers = isHeldByOther(claim, tier) || isPast(claim, [tier.receivedOn, tier.paidOn]);
          const swapped = given && !isOthers ? paidCost(given, tier) : null;
          return looseCost(claim, tier) ?? (swapped === null ? null : swapped + ONE_DAY);
        };
        if (openUnmatched.length > 0 && freeTiers.length > 0) {
          const pairs = bestPairs(openUnmatched.length, freeTiers.length, (r, c) => openCost(openUnmatched[r]!, freeTiers[c]!));
          const usedCols = new Set(pairs.map(([, c]) => c));
          for (const [r, c] of pairs) {
            const tier = freeTiers[c]!;
            if (!tier.paidOn) continue;
            const claim = openUnmatched[r]!.claim;
            // 같은 금액·기간 안에 수금일 없는 차수가 남아 있으면 어느 건인지 확정할 수 없어 닫지 않는다.
            const ambiguous = freeTiers.some(
              (other, u) => !usedCols.has(u) && other.paidOn === null && looseCost(claim, other) !== null,
            );
            if (!ambiguous) paidByTier.set(claim.id, tier.paidOn);
          }
        }
        // 돈을 받은 적이 있는 가장 늦은 날. 정산 칸을 못 풀었으면 답하지 않는다.
        const paidBeforeOn = sheet
          ? latestOf([
              ...sheet.paidDays,
              ...[...linked.values()].map((s) => s.paidOn),
              ...stored.feeClaims.filter((claim) => claim.paidAmount !== 0).map((claim) => claim.paidAt),
              // 앞 계약의 계산서 입금도 받은 적이다.
              ...netFeeInvoices(companyInvoices, null).filter((invoice) => invoice.paidAmount > 0).map((invoice) => invoice.paidAt),
            ])
          : undefined;
        return [[key, { ...one, claims, owed, billed, unbilled, unsettled, linked, settled, paidByTier, paidBeforeOn, moneyOf }] as const];
      }),
    );
  });

  type Billing = Awaited<ReturnType<typeof billing>> extends Map<string, infer One> ? One : never;

  /** 청구 하나의 돈과 다 받은 날. */
  function claimMoney({ claims, linked, moneyOf, paidByTier }: Billing, { claim, outcome, picked }: PairedClaim): { paidOn: string | null; money: DutyMoney } {
    // 날짜로 짐작한 짝은 다른 돈일 수 있어 정산에서 받은 날로 끝내지 않는다.
    const mine = picked ? outcome : undefined;
    const ofMine = mine ? claims.filter((one) => one.outcome?.id === mine.id) : [];
    // 입금을 청구마다 적기 시작했으면 그 기록이 먼저다. 정산의 수금일 하나로 남은 금액까지 받은 것으로 하지 않는다.
    const byClaim = ofMine.some((one) => paidSoFar(one.claim) !== null || paidOnOf(one.claim) !== null);
    const paidOn = paidOnOf(claim) ?? (mine && !byClaim ? (linked.get(mine.id)?.paidOn ?? null) : null) ?? paidByTier.get(claim.id) ?? null;
    const known = mine && moneyOf.get(mine.id);
    // 나눠 청구한 정책은 이 청구가 그 가운데 얼마인지 모른다.
    const split = ofMine.length > 1;
    const fee = billedAmountOf(claim) ?? (split ? null : (known?.fee ?? null));
    return { paidOn, money: { grant: known?.grant ?? null, rate: known?.rate ?? null, fee, paid: paidOn === null ? paidSoFar(claim) : null } };
  }

  return {
    async outcomes(ctx) {
      const byCompany = await billing(ctx);
      return new Map(
        [...byCompany].map(([key, one]) => [
          key,
          one.rows.map((row) => {
            const noMoney = endsAtSelection(row.kind, row.amount);
            const feeOpen =
              row.stage === "received" &&
              !noMoney &&
              Boolean(KIND_BUCKET[row.kind as OutcomeKind]) &&
              (row.needsReview ||
                !isValidDate(row.receivedAt) ||
                row.amount === null ||
                row.amount <= 0 ||
                one.unbilled.has(row.id) ||
                one.unsettled.some((u) => u.row.id === row.id) ||
                one.claims.some((paired) => paired.outcome?.id === row.id && claimMoney(one, paired).paidOn === null));
            return {
              id: row.id,
              name: row.policyName,
              kind: row.kind,
              stage: row.stage,
              appliedOn: row.appliedAt,
              selectedOn: row.selectedAt,
              guaranteedOn: row.guaranteedAt,
              receivedOn: row.receivedAt,
              failedOn: row.failedAt,
              bucketKey: row.bucketKey,
              attempt: row.bucketAttempt,
              needsClaim: one.unbilled.has(row.id),
              ...(feeOpen && { feeOpen: true }),
              claimsVersion: one.version,
              noMoney,
              changedOn: kstDateKey(row.updatedAt),
              version: row.version,
              money: one.moneyOf.get(row.id)!,
            };
          }),
        ]),
      );
    },

    async claims(ctx) {
      const byCompany = await billing(ctx);
      return new Map(
        [...byCompany].map(([key, one]) => [
          key,
          [
            ...one.claims.map((paired) => {
              const { claim, outcome, picked, mergedClaimId } = paired;
              const claimedOn = isValidDate(claim.claimedAt) ? claim.claimedAt : null;
              return {
                id: claim.id,
                name: outcome?.policyName ?? "",
                claimedOn,
                since: claimedOn ?? outcome?.receivedAt ?? claimDateOf(claim) ?? one.changedOn,
                ...(!claimDateOf(claim) && !outcome?.receivedAt ? { undated: true as const } : {}),
                dueOn: null,
                version: claimVersion(one.version, claim),
                ...(outcome && picked ? { outcomeId: outcome.id } : {}),
                ...(outcome && !picked ? { pairedOutcomeId: outcome.id } : {}),
                ...(mergedClaimId ? { mergedClaimId } : {}),
                ...(claim.source === "manual" && claim.invoice ? { invoiceId: claim.invoice.id } : {}),
                ...claimMoney(one, paired),
              };
            }),
            ...one.unsettled.map(({ row, dueOn }) => ({
              id: `settle:${row.id}`,
              name: row.policyName,
              claimedOn: null,
              since: row.receivedAt!,
              dueOn,
              paidOn: null,
              // 입금을 적어도 성과의 판은 그대로다. 같은 화면에서 두 번 적지 못하게 청구 줄의 판도 본다.
              version: row.version + one.version,
              unsettled: { outcomeId: row.id, receivedOn: row.receivedAt! },
              money: one.moneyOf.get(row.id)!,
            })),
          ],
        ]),
      );
    },

    async stakes(ctx) {
      const byCompany = await billing(ctx);
      return new Map(
        [...byCompany].flatMap(([key, one]) => {
          /** 정책마다 남은 돈. 나눠 청구한 정책은 하나이고, 한쪽 금액을 모르면 그 정책의 금액은 모르는 것이다. */
          const left = new Map<string, number | null>();
          const add = (policy: string, { fee, paid }: DutyMoney) => {
            const before = left.get(policy);
            const now = fee === null ? null : Math.max(fee - (paid ?? 0), 0);
            left.set(policy, before === null || now === null ? null : (before ?? 0) + now);
          };
          for (const paired of one.claims) {
            const { paidOn, money } = claimMoney(one, paired);
            if (paidOn === null) add(paired.outcome?.id ?? paired.claim.id, money);
          }
          // 청구 줄이 있는 정책은 위에서 셌다.
          for (const id of one.owed) if (!one.billed.has(id) && !one.settled.get(id)?.paidOn) add(id, one.moneyOf.get(id)!);
          const known = [...left.values()].filter((won) => won !== null);
          return left.size === 0 ? [] : [[key, { sum: known.reduce((all, won) => all + won, 0), known: known.length, total: left.size }] as const];
        }),
      );
    },

    async contract(ctx) {
      // 돈 기록을 못 읽어도 계약 근거는 답한다 — 읽기 실패는 성과 · 청구가 알린다.
      const [terms, byCompany] = await Promise.all([termsRow(ctx), billing(ctx).catch(() => null)]);
      return new Map(
        ctx.companies.map((company) => {
          const row = terms.get(company.key);
          const paidBeforeOn = byCompany?.get(company.key)?.paidBeforeOn;
          const hasBasis = Boolean(company.signal?.contractDate || row?.signedAt || row?.modusignDocumentId);
          return [company.key, { hasBasis, ...(paidBeforeOn !== undefined && { paidBeforeOn }) }];
        }),
      );
    },

    async plans(ctx) {
      const keys = namedKeys(ctx);
      const rows =
        keys.length === 0
          ? []
          : await db.consultingPlan.findMany({
              where: { customerKey: { in: keys }, status: "draft" },
              select: { id: true, customerKey: true, companyName: true, createdAt: true },
            });
      const grouped = byCustomerKey(rows);
      return new Map(
        ctx.companies.map((company) => [
          company.key,
          namedRowsOf(company, grouped).map((row) => ({ id: row.id, name: "컨설팅 계획", madeOn: kstDateKey(row.createdAt), version: 0 })),
        ]),
      );
    },
  };
}
