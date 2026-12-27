/**
 * 성공보수 청구 줄 쓰기. 청구 줄은 고객 계약 조건 줄의 `feeClaims` 목록에 있다.
 * 다른 화면이 적은 칸이 지워지지 않게 저장된 줄은 모양을 고치지 않고 그대로 옮긴다.
 *
 * 권한 검사는 부르는 쪽이 한다.
 */
import { effectiveFeeClaimsOf } from "../../customer-outcome/fee-invoices";
import { isValidDate } from "../../customer-outcome/judgment";
import type { FeeClaim, FeeInvoice } from "../../customer-outcome/types";
import { isRealBizno } from "../policy-deadline/company-files";
import { badInput, changedFirst, refuse } from "../policy-journey/action-types";
import type { Json } from "../policy-journey/fields";
import type { OutcomeActor } from "./store";

const HISTORY_LIMIT = 200;
const MAX_CLAIMS = 200;
const CLOBE = "clobe:";
const TERMS_SELECT = { customerKey: true, feeClaims: true, version: true, history: true } as const;
const INVOICE_SELECT = {
  id: true,
  reportingDate: true,
  issueDate: true,
  supplyValue: true,
  totalAmount: true,
  paidAmount: true,
  paidAt: true,
  createdAt: true,
} as const;

type TermsKey = { customerKey: string; version: number };
type TermsWrite = { feeClaims: Json[]; history: Json[]; updatedById: string; updatedByName: string };
type TermsRow = TermsKey & { feeClaims: unknown; history: unknown };
type InvoiceRow = {
  id: string;
  reportingDate: string;
  issueDate: string | null;
  supplyValue: bigint;
  totalAmount: bigint;
  paidAmount: bigint;
  paidAt: string | null;
  createdAt: Date;
};

export interface FeeClaimDb {
  customerContractTerms: {
    findMany(args: { where: { customerKey: { in: string[] } }; select: typeof TERMS_SELECT }): PromiseLike<TermsRow[]>;
    createMany(args: { data: Array<{ customerKey: string } & TermsWrite>; skipDuplicates: true }): PromiseLike<{ count: number }>;
    updateMany(args: { where: TermsKey; data: TermsWrite & { version: { increment: number } } }): PromiseLike<{ count: number }>;
    deleteMany(args: { where: TermsKey }): PromiseLike<{ count: number }>;
  };
  clobeFeeInvoice: {
    findMany(args: { where: { bizno: { in: string[] } }; select: typeof INVOICE_SELECT }): PromiseLike<InvoiceRow[]>;
  };
}

/** 되돌리기가 쓰는 앞 값. `version` 은 저장 직후의 판 번호고, `before` 가 null 이면 그 저장이 만든 줄이다. */
export interface FeeClaimSave extends TermsKey {
  before: Json[] | null;
}

/** 이번에 들어온 성공보수. `before` 는 앞서 들어온 돈, `due` 는 받을 금액이고 모르면 null 이다. */
export interface FeeArrival {
  amount: number;
  before: number;
  due: number | null;
}

/** 입금 칸. 들어온 금액을 안 적으면 다 받은 것이다. */
function arrived(
  { amount, paidAmount }: Pick<FeeClaim, "amount" | "paidAmount">,
  paidAt: string,
  arrival: FeeArrival | null | undefined,
): Partial<FeeClaim> {
  if (!arrival) return { paidAt, paidAmount: amount ?? paidAmount };
  const { before, due } = arrival;
  const got = before + arrival.amount;
  // 청구 금액이 빈 줄은 받을 금액을 알 때만 함께 적어 남은 돈과 계산서 짝짓기를 맞추고, 받을 금액을 모르면 null 을 유지한다.
  return { paidAt, paidAmount: got, ...(amount === null && due !== null && { amount: due }) };
}

const gone = () => refuse(409, "CONFLICT", "청구 기록을 찾을 수 없습니다. 새로 고친 뒤 다시 저장해 주세요.");

/** 읽는 쪽과 같은 줄 — `customerKeys` 차례로 앞선 열쇠의 줄. */
async function termsRow(db: FeeClaimDb, customerKeys: readonly string[]): Promise<TermsRow | undefined> {
  const rows = await db.customerContractTerms.findMany({ where: { customerKey: { in: [...customerKeys] } }, select: TERMS_SELECT });
  return customerKeys.flatMap((key) => rows.filter((row) => row.customerKey === key))[0];
}

function linesOf<Line = Json>(row: TermsRow | undefined): Line[] {
  if (!row) return [];
  if (!Array.isArray(row.feeClaims)) {
    throw refuse(409, "CONFLICT", "청구 기록을 읽을 수 없어 저장하지 않았습니다. 고객사 상세의 성과 탭에서 확인해 주세요.");
  }
  return row.feeClaims;
}

/** 성과 탭이 청구 목록을 만들 때 읽는 그 계산서들. */
async function invoicesOf(db: FeeClaimDb, customerKeys: readonly string[]): Promise<FeeInvoice[]> {
  const biznos = customerKeys.flatMap((key) => (key.startsWith("b:") && isRealBizno(key.slice(2)) ? [key.slice(2)] : []));
  const rows = await db.clobeFeeInvoice.findMany({ where: { bizno: { in: biznos } }, select: INVOICE_SELECT });
  return rows.map(({ createdAt, ...row }) => ({
    ...row,
    firstSeenAt: createdAt.toISOString(),
    item: "",
    status: "",
    supplyValue: Number(row.supplyValue),
    totalAmount: Number(row.totalAmount),
    paidAmount: Number(row.paidAmount),
  }));
}

/** 할 일이 「입금 확인」을 접는 기준과 같다 — 받은 날이 있고 청구한 만큼 들어왔다. */
function isPaidUp({ amount, paidAt, paidAmount }: FeeClaim): boolean {
  return isValidDate(paidAt) && (amount === null || paidAmount === null || paidAmount >= amount);
}

const stamped = (history: unknown, actor: OutcomeActor) => ({
  history: [
    ...(Array.isArray(history) ? history : []),
    { at: new Date().toISOString(), byId: actor.id, byName: actor.name, fields: ["feeClaims"] },
  ].slice(-HISTORY_LIMIT),
  updatedById: actor.id,
  updatedByName: actor.name,
});

async function writeLines(db: FeeClaimDb, row: TermsRow, feeClaims: Json[], actor: OutcomeActor): Promise<void> {
  const { count } = await db.customerContractTerms.updateMany({
    where: { customerKey: row.customerKey, version: row.version },
    data: { feeClaims, ...stamped(row.history, actor), version: { increment: 1 } },
  });
  if (count !== 1) throw changedFirst();
}

async function append(
  db: FeeClaimDb,
  customerKeys: readonly string[],
  row: TermsRow | undefined,
  claim: Omit<FeeClaim, "id">,
  actor: OutcomeActor,
): Promise<FeeClaimSave> {
  const before = linesOf(row);
  if (before.length >= MAX_CLAIMS) throw badInput(`청구 기록은 ${MAX_CLAIMS}줄까지 남길 수 있습니다.`);
  const feeClaims = [...before, { id: crypto.randomUUID(), ...claim }];
  if (row) {
    await writeLines(db, row, feeClaims, actor);
    return { customerKey: row.customerKey, version: row.version + 1, before };
  }
  const customerKey = customerKeys[0]!;
  const data = [{ customerKey, feeClaims, ...stamped([], actor) }];
  const { count } = await db.customerContractTerms.createMany({ data, skipDuplicates: true });
  if (count !== 1) throw changedFirst();
  return { customerKey, version: 1, before: null };
}

export async function addFeeClaim(
  db: FeeClaimDb,
  input: { customerKeys: readonly string[]; claimedAt: string; amount?: number | null; memo: string; outcomeId: string },
  actor: OutcomeActor,
): Promise<FeeClaimSave> {
  const { customerKeys, claimedAt, amount = null, memo, outcomeId } = input;
  const row = await termsRow(db, customerKeys);
  const line = { claimedAt, amount, paidAt: null, paidAmount: null, memo, outcomeId, savedAt: new Date().toISOString() };
  return append(db, customerKeys, row, line, actor);
}

/** 정산에서 청구한 성과의 성공보수가 들어온 것을 적는다. 정산 줄은 관리자가 고친다. */
export async function addFeePaid(
  db: FeeClaimDb,
  input: { customerKeys: readonly string[]; paidAt: string; arrival?: FeeArrival | null; memo: string; outcomeId: string },
  actor: OutcomeActor,
): Promise<FeeClaimSave> {
  const { customerKeys, paidAt, arrival, memo, outcomeId } = input;
  const row = await termsRow(db, customerKeys);
  const blank = { claimedAt: null, amount: null, paidAt: null, paidAmount: null };
  const line = { ...blank, ...arrived(blank, paidAt, arrival), memo, outcomeId, savedAt: new Date().toISOString() };
  return append(db, customerKeys, row, line, actor);
}

/** 들어온 돈을 적는다. 계산서에서 온 청구는 저장된 줄이 없어 그 계산서를 가리키는 줄을 만든다. 합쳐 둔 손 청구가 있으면 그 줄을 계산서에 이어 고친다. */
export async function payFeeClaim(
  db: FeeClaimDb,
  input: {
    customerKeys: readonly string[];
    claimId: string;
    paidAt: string;
    arrival?: FeeArrival | null;
    mergeIntoId?: string;
    /** 읽는 쪽에서 확인한 짝 계산서 id. 금액 미상 청구의 완납 저장 시 계산서 총액을 채우는 데 쓴다. */
    invoiceId?: string;
    /** 읽는 쪽에서 확인한 받을 금액(계산서 총액 등). 금액 미상 청구를 금액 없이 완납 저장할 때 쓴다. */
    due?: number | null;
    /** 직접 호출자가 Pass 3 매칭까지 재현해야 할 때 넘기는 성과 목록(생략 가능). */
    outcomes?: Parameters<typeof effectiveFeeClaimsOf>[0]["outcomes"];
  },
  actor: OutcomeActor,
): Promise<FeeClaimSave> {
  const { customerKeys, claimId, paidAt, arrival, mergeIntoId, invoiceId: knownInvoiceId, due: knownDue, outcomes } = input;
  const row = await termsRow(db, customerKeys);

  if (claimId.startsWith(CLOBE)) {
    // 손 입력과 짝지어졌거나 취소된 계산서는 화면의 청구 목록에 없다. 여기서는 계약일을 알 수 없어 그 앞 계산서를 거르지 않는다.
    const claim = effectiveFeeClaimsOf({
      contractDate: null,
      feeInvoices: await invoicesOf(db, customerKeys),
      terms: { feeClaims: linesOf<FeeClaim>(row) },
    }).find((one) => one.id === claimId);
    if (!claim) throw gone();
    if (isPaidUp(claim)) throw refuse(409, "CONFLICT", "이미 다 받은 청구입니다. 새로 고친 뒤 확인해 주세요.");
    const invoiceId = claimId.slice(CLOBE.length);
    if (mergeIntoId) {
      const before = linesOf(row);
      const index = before.findIndex((one) => (one as Partial<FeeClaim> | null)?.id === mergeIntoId);
      if (!row || index < 0) throw gone();
      const existing = (row.feeClaims as FeeClaim[])[index]!;
      const base = { claimedAt: existing.claimedAt ?? claim.claimedAt, amount: claim.amount, paidAmount: existing.paidAmount };
      const updated = { ...existing, ...base, ...arrived(base, paidAt, arrival), invoiceId };
      await writeLines(db, row, before.map((one, i) => (i === index ? updated : one)), actor);
      return { customerKey: row.customerKey, version: row.version + 1, before };
    }
    const { claimedAt, amount } = claim;
    const blank = { claimedAt, amount, paidAt: null, paidAmount: amount };
    const line = { ...blank, ...arrived(blank, paidAt, arrival), memo: "", invoiceId };
    return append(db, customerKeys, row, line, actor);
  }

  const before = linesOf(row);
  const index = before.findIndex((line) => (line as Partial<FeeClaim> | null)?.id === claimId);
  if (!row || index < 0) throw gone();
  const line = (row.feeClaims as FeeClaim[])[index]!;
  // 계산서와 짝지어진 손 청구를 입금 저장할 때 invoiceId 와 계산서 총액(amount 미상인 경우)도 함께 고정해
  // 완납 저장 시 잔액 누락·할 일 미종료를 막고 어떤 화면에서도 짝이 풀리지 않게 한다.
  const invoices = await invoicesOf(db, customerKeys);
  const matchedInvoice =
    (line.invoiceId ? invoices.find((inv) => inv.id === line.invoiceId) : undefined) ??
    (knownInvoiceId ? invoices.find((inv) => inv.id === knownInvoiceId) : undefined) ??
    effectiveFeeClaimsOf({
      contractDate: null,
      feeInvoices: invoices,
      terms: { feeClaims: linesOf<FeeClaim>(row) },
      ...(outcomes ? { outcomes } : {}),
    }).find((one) => one.id === claimId)?.invoice;
  const matchedInvoiceId = line.invoiceId ?? knownInvoiceId ?? matchedInvoice?.id;
  const resolvedAmount = line.amount ?? matchedInvoice?.totalAmount ?? (knownDue ?? null);
  const paid = {
    ...line,
    ...(!arrival && line.amount === null && resolvedAmount !== null ? { amount: resolvedAmount } : {}),
    ...arrived(
      !arrival && line.amount === null && resolvedAmount !== null ? { ...line, amount: resolvedAmount } : line,
      paidAt,
      arrival ? { ...arrival, due: arrival.due ?? resolvedAmount } : arrival,
    ),
    ...(matchedInvoiceId ? { invoiceId: matchedInvoiceId } : {}),
  };
  await writeLines(db, row, before.map((one, i) => (i === index ? paid : one)), actor);
  return { customerKey: row.customerKey, version: row.version + 1, before };
}

export async function restoreFeeClaims(db: FeeClaimDb, saved: FeeClaimSave, actor: OutcomeActor): Promise<void> {
  const { customerKey, version, before } = saved;
  if (before === null) {
    const { count } = await db.customerContractTerms.deleteMany({ where: { customerKey, version } });
    if (count !== 1) throw changedFirst();
    return;
  }
  const row = await termsRow(db, [customerKey]);
  if (row?.version !== version) throw changedFirst();
  await writeLines(db, row, before, actor);
}
