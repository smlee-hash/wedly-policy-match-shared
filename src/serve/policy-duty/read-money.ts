/**
 * 할 일의 돈 사실(NO.1092) — 성과 · 성공보수 청구 · 계약 근거 · 확정 전 계획.
 * 금액은 판단에만 쓰고 결과에 싣지 않는다.
 */
import { editionFromContractDate, effectiveEdition } from "../../customer-outcome/dashboard-view";
import { type EffectiveFeeClaim, MATCH_DAYS, bestPairs, effectiveFeeClaimsOf } from "../../customer-outcome/fee-invoices";
import {
  type CustomerTerms,
  KIND_BUCKET,
  type OutcomeKind,
  type OutcomeStage,
  daysBetween,
  isValidDate,
  lineStatus,
} from "../../customer-outcome/judgment";
import type { FeeClaim, FeeInvoice, TermsDto } from "../../customer-outcome/types";
import { isRealBizno } from "../policy-deadline/company-files";
import { byCustomerKey, keysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, normalizeOwnerName } from "../policy-deadline/owner-name";
import { type DutyCompany, type FactReaders, type LoadContext, perLoad } from "./load-context";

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
    findMany(args: { where: { outcomeId: In }; select: { outcomeId: true } }): PromiseLike<{ outcomeId: string }[]>;
  };
  consultingPlan: {
    findMany(args: {
      where: { customerKey: In; status: "draft" };
      select: { id: true; customerKey: true; companyName: true; createdAt: true };
    }): PromiseLike<{ id: string; customerKey: string; companyName: string; createdAt: Date }[]>;
  };
}

const unique = (values: string[]): string[] => [...new Set(values)];

/** 정확히 담지 못하는 금액으로는 판단하지 않는다. */
function exactWon(value: bigint): number {
  const won = Number(value);
  if (!Number.isSafeInteger(won)) throw new Error("금액이 안전한 정수 범위를 넘습니다");
  return won;
}

const namedKeys = (ctx: LoadContext): string[] => unique(ctx.companies.flatMap((company) => keysOf(company.row)));

/** 상호가 적힌 줄 — 별칭까지 보고, 전화번호 줄은 상호가 같아야 이 업체 것이다. 본 열쇠 줄이 먼저다. */
function namedRowsOf<T extends { customerKey: string; companyName: string }>(company: DutyCompany, grouped: ReadonlyMap<string, T[]>): T[] {
  return keysOf(company.row)
    .flatMap((key) => grouped.get(key) ?? [])
    .filter((row) => isOwnRow({ customerKey: row.customerKey, ownerName: normalizeOwnerName(row.companyName) }, company.row));
}

/** 고객마다의 성과 줄 — 성과 · 청구 · 정책이 나눠 읽는다. */
export function outcomeRows(db: OutcomeReadDb, mayUseKind?: (customerKey: string, kind: OutcomeKind) => boolean) {
  return perLoad(async (ctx) => {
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
const UNBILLABLE_COST = 1_000_000_000;

/** 청구한 날. 안 적었으면 맞은 계산서의 날짜, 그것도 없으면 입금된 날로 본다. */
function claimDateOf({ claimedAt, invoice, paidAt }: EffectiveFeeClaim): string | undefined {
  return [claimedAt, invoice?.reportingDate, paidAt].find(isValidDate) ?? undefined;
}

/** 청구 하나와 그 성과. 성과는 못 찾았을 수 있다. */
interface PairedClaim {
  claim: EffectiveFeeClaim;
  outcome: SavedOutcome | undefined;
}

/**
 * 받은 성과와 청구를 짝짓는다. 답은 청구 하나에 한 줄이다 — 날짜만 적은 줄과 그 계산서를 둘 다 내면 같은 돈을 두 번 받으라고 한다.
 * 성과 번호가 적힌 청구는 그 성과의 것이다 — 그 성과를 못 찾아도 다른 성과에 붙이지 않는다. 나머지만 날짜로 하나씩 짝짓는다.
 * 청구할 수 없는 성과가 청구를 가져가면 이미 청구한 성과를 또 청구하라고 한다. 앞 계약의 청구가 이번 계약의 성과에 붙으면 청구할 돈을 놓친다.
 */
function pairClaims(
  outcomes: readonly SavedOutcome[],
  claims: readonly EffectiveFeeClaim[],
  { contractDate, billable, settled }: { contractDate: string | null; billable: ReadonlySet<string>; settled: ReadonlySet<string> },
): PairedClaim[] {
  const paired = new Map<number, SavedOutcome>();
  claims.forEach(({ outcomeId }, c) => {
    const outcome = outcomeId && outcomes.find((o) => o.id === outcomeId);
    if (outcome) paired.set(c, outcome);
  });
  const named = new Set([...paired.values()].map((o) => o.id));
  const received = outcomes
    .filter((o) => o.stage === "received" && !o.needsReview && KIND_BUCKET[o.kind as OutcomeKind] && isValidDate(o.receivedAt) && !named.has(o.id))
    .sort((a, b) => (a.receivedAt! + a.id < b.receivedAt! + b.id ? -1 : 1));
  const all = claims.map((_, c) => c);
  const left = all.filter((c) => !claims[c]!.outcomeId);
  /** 금액 없이 청구한 날만 적은 줄. 그 청구의 계산서가 다른 성과로 가지 않게 여기서 받는다. */
  const awaiting = all.filter((c) => claims[c]!.outcomeId && claims[c]!.amount === null && !claims[c]!.invoice);

  const outcomeCost = ({ id, receivedAt }: SavedOutcome, claimedOn: string | undefined): number | null => {
    const days = claimedOn ? Math.abs(daysBetween(receivedAt!, claimedOn)) : UNDATED_COST + (settled.has(id) ? 1 : 0);
    if (claimedOn && isValidDate(contractDate) && claimedOn < contractDate) return billable.has(id) ? null : days;
    return billable.has(id) ? days : UNBILLABLE_COST + days;
  };
  /**
   * 적은 뒤에 들어온 계산서와 청구한 바로 그날 끊은 계산서는 그 청구의 것이다. 손으로 따로 적은 청구는 그날 것이어도 아니다.
   * 적기 전부터 있던 다른 계산서는 다른 성과의 것일 수 있어, 적기 전과 똑같이 받은 날로 견준다. 같으면 다른 성과의 것이다.
   */
  const awaitingCost = (c: number, claim: EffectiveFeeClaim): number | null => {
    const line = claims[c]!;
    const { invoice } = claim;
    const from = claimDateOf(line);
    if (!invoice || !from) return null;
    const issued = [invoice.reportingDate, invoice.issueDate].filter(isValidDate);
    const days = Math.min(...issued.map((on) => Math.abs(daysBetween(from, on))));
    if (days > MATCH_DAYS) return null;
    const cameLater = (line.savedAt ?? "") < (invoice.firstSeenAt ?? "");
    const typedApart = claim.source === "manual" && !claim.invoiceId;
    if (cameLater || (days === 0 && !typedApart)) return days * 2;
    const outcome = paired.get(c);
    const claimedOn = claimDateOf(claim);
    if (!claimedOn || !isValidDate(outcome?.receivedAt)) return (UNDATED_COST + days) * 2;
    const cost = outcomeCost(outcome, claimedOn);
    // 받기도 전에 끊은 계산서는 그 성과의 것이 아니기 쉽다.
    return cost === null ? null : (cost + (claimedOn < outcome.receivedAt ? UNDATED_COST : 0)) * 2 + 2;
  };
  const pairs = bestPairs(received.length + awaiting.length, left.length, (r, i) => {
    const claim = claims[left[i]!]!;
    if (r >= received.length) return awaitingCost(awaiting[r - received.length]!, claim);
    const cost = outcomeCost(received[r]!, claimDateOf(claim));
    // 날짜 차이가 같으면 이미 적은 청구의 계산서로 본다 — 다른 성과의 할 일이 사라지는 쪽보다 안전하다.
    return cost === null ? null : cost * 2 + 1;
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
    // 계산서보다 먼저 적은 입금은 계산서 줄이 이어받는다.
    const paidAt = claim.paidAt ?? lineOf.get(c)?.paidAt ?? null;
    return [{ claim: { ...claim, paidAt }, outcome: paired.get(c) }];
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

/** 다 받은 청구만 받은 날이 있다 — 일부만 들어왔으면 아직 받을 돈이 있다. */
function paidOnOf({ amount, paidAt, paidAmount }: FeeClaim): string | null {
  const short = amount !== null && paidAmount !== null && paidAmount < amount;
  return isValidDate(paidAt) && !short ? paidAt : null;
}

/** 성과 탭이 보여 주는 그 조건 줄 — 본 열쇠의 줄, 없으면 옛 열쇠의 줄. 다른 줄을 보면 화면에 적힌 청구를 또 하라고 한다. */
// 이 표에는 상호가 없어 여러 업체가 함께 쓰는 번호로는 찾지 않는다.
export function contractTerms(db: Pick<MoneyReadDb, "customerContractTerms">) {
  return perLoad(async (ctx) => {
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
): Pick<FactReaders, "outcomes" | "claims" | "contract" | "plans"> {
  const invoiceRows = perLoad(async (ctx) => {
    const biznosOf = (company: DutyCompany) =>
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

  /** 기록이 깨진 고객은 답에서 빠진다 — 그 고객만 「못 읽음」이 되고 다른 고객의 돈 할 일은 그대로 나온다. */
  const billing = perLoad(async (ctx) => {
    const [saved, terms, invoices] = await Promise.all([outcomes(ctx), termsRow(ctx), invoiceRows(ctx)]);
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
      const claims = effectiveFeeClaimsOf({ contractDate, feeInvoices: invoices.get(company.key)!, terms: stored });
      const billable = new Set(rows.filter((o) => isBillable(judged, o)).map((o) => o.id));
      const changedOn = kstDateKey(row?.updatedAt ?? ctx.now);
      return [[company.key, { rows, claims, billable, contractDate, version: stored.version, changedOn }] as const];
    });
    // 정산에 이어진 돈은 정산에서 청구한다(해제 표시가 붙은 연결도 사람이 정리하기 전에는 이어진 것).
    const billableIds = unique(read.flatMap(([, one]) => [...one.billable]));
    const links =
      billableIds.length === 0
        ? []
        : await db.customerOutcomeSettlementLink.findMany({ where: { outcomeId: { in: billableIds } }, select: { outcomeId: true } });
    const settled = new Set(links.map((link) => link.outcomeId));
    return new Map(
      read.map(([key, { billable, contractDate, ...one }]) => {
        const claims = pairClaims(one.rows, one.claims, { contractDate, billable, settled });
        const billed = new Set(claims.map(({ outcome }) => outcome?.id));
        const unbilled = new Set([...billable].filter((id) => !billed.has(id) && !settled.has(id)));
        return [key, { ...one, claims, unbilled }] as const;
      }),
    );
  });

  return {
    async outcomes(ctx) {
      const byCompany = await billing(ctx);
      return new Map(
        [...byCompany].map(([key, one]) => [
          key,
          one.rows.map((row) => ({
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
            claimsVersion: one.version,
            changedOn: kstDateKey(row.updatedAt),
            version: row.version,
          })),
        ]),
      );
    },

    async claims(ctx) {
      const byCompany = await billing(ctx);
      return new Map(
        [...byCompany].map(([key, one]) => [
          key,
          one.claims.map(({ claim, outcome }) => {
            const claimedOn = isValidDate(claim.claimedAt) ? claim.claimedAt : null;
            return {
              id: claim.id,
              name: outcome?.policyName ?? "",
              claimedOn,
              since: claimedOn ?? outcome?.receivedAt ?? one.changedOn,
              dueOn: null,
              paidOn: paidOnOf(claim),
              version: claim.source === "manual" ? one.version : 0,
            };
          }),
        ]),
      );
    },

    async contract(ctx) {
      const terms = await termsRow(ctx);
      return new Map(
        ctx.companies.map((company) => {
          const row = terms.get(company.key);
          return [company.key, { hasBasis: Boolean(company.signal?.contractDate || row?.signedAt || row?.modusignDocumentId) }];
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
