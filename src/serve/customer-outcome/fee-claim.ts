/**
 * 성공보수 청구 줄 쓰기. 청구 줄은 고객 계약 조건 줄의 `feeClaims` 목록에 있다.
 * 다른 화면이 적은 칸이 지워지지 않게 저장된 줄은 모양을 고치지 않고 그대로 옮긴다.
 *
 * 권한 검사는 부르는 쪽이 한다.
 */
import type { FeeClaim } from "../../customer-outcome/types";
import { badInput, changedFirst, refuse } from "../policy-journey/action-types";
import type { Json } from "../policy-journey/fields";
import type { OutcomeActor } from "./store";

const HISTORY_LIMIT = 200;
const MAX_CLAIMS = 200;
const CLOBE = "clobe:";
const TERMS_SELECT = { customerKey: true, feeClaims: true, version: true, history: true } as const;

type TermsKey = { customerKey: string; version: number };
type TermsWrite = { feeClaims: Json[]; history: Json[]; updatedById: string; updatedByName: string };
type TermsRow = TermsKey & { feeClaims: unknown; history: unknown };

export interface FeeClaimDb {
  customerContractTerms: {
    findMany(args: { where: { customerKey: { in: string[] } }; select: typeof TERMS_SELECT }): PromiseLike<TermsRow[]>;
    createMany(args: { data: Array<{ customerKey: string } & TermsWrite>; skipDuplicates: true }): PromiseLike<{ count: number }>;
    updateMany(args: { where: TermsKey; data: TermsWrite & { version: { increment: number } } }): PromiseLike<{ count: number }>;
    deleteMany(args: { where: TermsKey }): PromiseLike<{ count: number }>;
  };
  clobeFeeInvoice: {
    findUnique(args: {
      where: { id: string };
      select: { bizno: true; reportingDate: true; totalAmount: true };
    }): PromiseLike<{ bizno: string; reportingDate: string; totalAmount: bigint } | null>;
  };
}

/** 되돌리기가 쓰는 앞 값. `version` 은 저장 직후의 판 번호고, `before` 가 null 이면 그 저장이 만든 줄이다. */
export interface FeeClaimSave extends TermsKey {
  before: Json[] | null;
}

const gone = () => refuse(409, "CONFLICT", "청구 기록을 찾을 수 없습니다. 새로 고친 뒤 다시 저장해 주세요.");

/** 읽는 쪽과 같은 줄 — `customerKeys` 차례로 앞선 열쇠의 줄. */
async function termsRow(db: FeeClaimDb, customerKeys: readonly string[]): Promise<TermsRow | undefined> {
  const rows = await db.customerContractTerms.findMany({ where: { customerKey: { in: [...customerKeys] } }, select: TERMS_SELECT });
  return customerKeys.flatMap((key) => rows.filter((row) => row.customerKey === key))[0];
}

function linesOf(row: TermsRow | undefined): Json[] {
  if (!row) return [];
  if (!Array.isArray(row.feeClaims)) {
    throw refuse(409, "CONFLICT", "청구 기록을 읽을 수 없어 저장하지 않았습니다. 고객사 상세의 성과 탭에서 확인해 주세요.");
  }
  return row.feeClaims;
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
  input: { customerKeys: readonly string[]; claimedAt: string; memo: string },
  actor: OutcomeActor,
): Promise<FeeClaimSave> {
  const { customerKeys, claimedAt, memo } = input;
  const row = await termsRow(db, customerKeys);
  return append(db, customerKeys, row, { claimedAt, amount: null, paidAt: null, paidAmount: null, memo }, actor);
}

/** 다 받았다고 적는다. 계산서에서 온 청구는 저장된 줄이 없어 그 계산서와 금액 · 날짜가 같은 줄을 만든다. */
export async function payFeeClaim(
  db: FeeClaimDb,
  input: { customerKeys: readonly string[]; claimId: string; paidAt: string },
  actor: OutcomeActor,
): Promise<FeeClaimSave> {
  const { customerKeys, claimId, paidAt } = input;
  const row = await termsRow(db, customerKeys);

  if (claimId.startsWith(CLOBE)) {
    const invoice = await db.clobeFeeInvoice.findUnique({
      where: { id: claimId.slice(CLOBE.length) },
      select: { bizno: true, reportingDate: true, totalAmount: true },
    });
    if (!invoice || !customerKeys.includes(`b:${invoice.bizno}`)) throw gone();
    const amount = Number(invoice.totalAmount);
    const claim = { claimedAt: invoice.reportingDate, amount, paidAt, paidAmount: amount, memo: "" };
    return append(db, customerKeys, row, claim, actor);
  }

  const before = linesOf(row);
  const index = before.findIndex((line) => (line as Partial<FeeClaim> | null)?.id === claimId);
  if (!row || index < 0) throw gone();
  const line = (row.feeClaims as FeeClaim[])[index]!;
  const paid = { ...line, paidAt, paidAmount: line.amount ?? line.paidAmount };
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
