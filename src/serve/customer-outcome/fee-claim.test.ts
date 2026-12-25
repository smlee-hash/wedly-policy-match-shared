import { describe, expect, it } from "vitest";
import { effectiveFeeClaimsOf } from "../../customer-outcome/fee-invoices";
import type { FeeClaim, FeeInvoice } from "../../customer-outcome/types";
import { addFeeClaim, payFeeClaim, restoreFeeClaims, type FeeClaimDb } from "./fee-claim";
import type { OutcomeActor } from "./store";

const actor: OutcomeActor = { id: "u1", name: "김담당", app: "erp" };
const MAIN = "b:1112223333";
const OLD = "p:01000000000";
const UUID = /^[0-9a-f-]{36}$/;

/** 화면이 모르는 칸이 있어도 그대로 남는지 본다. */
const STORED = { id: "c1", claimedAt: "2026-11-01", amount: 1_100_000, paidAt: null, paidAmount: null, memo: "첫 청구", from: "옛 화면" };

interface Row {
  customerKey: string;
  feeClaims: unknown;
  history: unknown;
  version: number;
  updatedById?: string;
  updatedByName?: string;
}

const row = (over: Partial<Row> = {}): Row => ({ customerKey: MAIN, feeClaims: [STORED], history: [], version: 3, ...over });

const INVOICE = { id: "inv-1", bizno: "1112223333", reportingDate: "2026-12-01", totalAmount: BigInt(2_200_000) };

function fake(rows: Row[] = [], invoices = [INVOICE]) {
  const terms = structuredClone(rows);
  /** 읽은 뒤 쓰기 전에 남이 끼어드는 것을 흉내 낸다. */
  const race: { afterRead?: () => void } = {};
  const at = (where: { customerKey: string; version: number }) =>
    terms.findIndex((one) => one.customerKey === where.customerKey && one.version === where.version);
  const db: FeeClaimDb = {
    customerContractTerms: {
      findMany: async ({ where }) => {
        const found = structuredClone(terms.filter((one) => where.customerKey.in.includes(one.customerKey)));
        race.afterRead?.();
        return found;
      },
      createMany: async ({ data }) => {
        const made = data.filter((one) => !terms.some((other) => other.customerKey === one.customerKey));
        terms.push(...made.map((one) => ({ version: 1, ...one })));
        return { count: made.length };
      },
      updateMany: async ({ where, data }) => {
        const i = at(where);
        if (i < 0) return { count: 0 };
        terms[i] = { ...terms[i]!, ...data, version: terms[i]!.version + data.version.increment };
        return { count: 1 };
      },
      deleteMany: async ({ where }) => {
        const i = at(where);
        if (i < 0) return { count: 0 };
        terms.splice(i, 1);
        return { count: 1 };
      },
    },
    clobeFeeInvoice: { findUnique: async ({ where }) => invoices.find((one) => one.id === where.id) ?? null },
  };
  return { db, terms, race };
}

const add = (db: FeeClaimDb, customerKeys = [MAIN, OLD]) => addFeeClaim(db, { customerKeys, claimedAt: "2026-12-20", memo: "성장 자금" }, actor);
const pay = (db: FeeClaimDb, claimId: string) => payFeeClaim(db, { customerKeys: [MAIN, OLD], claimId, paidAt: "2026-12-22" }, actor);
const claimsOf = (terms: Row[], at = 0) => terms[at]!.feeClaims as FeeClaim[];
const NEW_LINE = { claimedAt: "2026-12-20", amount: null, paidAt: null, paidAmount: null, memo: "성장 자금" };

describe("청구 줄 더하기", () => {
  it("있던 줄은 그대로 두고 뒤에 더하며 이력과 판 번호를 남긴다", async () => {
    const { db, terms } = fake([row()]);
    expect(await add(db)).toEqual({ customerKey: MAIN, version: 4, before: [STORED] });
    expect(claimsOf(terms)).toEqual([STORED, { id: expect.stringMatching(UUID), ...NEW_LINE }]);
    expect(terms[0]).toMatchObject({ version: 4, updatedById: "u1", updatedByName: "김담당" });
    expect(terms[0]!.history).toEqual([{ at: expect.any(String), byId: "u1", byName: "김담당", fields: ["feeClaims"] }]);
  });

  it("본 열쇠의 줄이 없으면 옛 열쇠의 줄에 더한다", async () => {
    const { db, terms } = fake([row({ customerKey: OLD })]);
    expect(await add(db)).toMatchObject({ customerKey: OLD, version: 4 });
    expect(terms).toHaveLength(1);
    expect(claimsOf(terms)).toHaveLength(2);
  });

  it("열쇠 차례로 앞선 줄에 더하고 다른 줄은 두며, 되돌리면 둘 다 처음 목록이다", async () => {
    const { db, terms } = fake([row({ customerKey: OLD, feeClaims: [] }), row()]);
    const saved = await add(db);
    expect(saved.customerKey).toBe(MAIN);
    await restoreFeeClaims(db, saved, actor);
    expect(terms.map((one) => one.feeClaims)).toEqual([[], [STORED]]);
    expect(terms[1]).toMatchObject({ version: 5 });
    expect(terms[1]!.history).toHaveLength(2);
  });

  it("줄이 없으면 맨 앞 열쇠로 만들고, 되돌리면 그 줄을 지운다", async () => {
    const { db, terms } = fake();
    const saved = await add(db);
    expect(saved).toEqual({ customerKey: MAIN, version: 1, before: null });
    expect(claimsOf(terms)).toEqual([{ id: expect.stringMatching(UUID), ...NEW_LINE }]);
    await restoreFeeClaims(db, saved, actor);
    expect(terms).toEqual([]);
  });

  it("처음 만들 때 남이 먼저 만들었으면 409", async () => {
    const { db, terms, race } = fake();
    race.afterRead = () => {
      terms.push(row());
    };
    await expect(add(db)).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual([row()]);
  });

  it("읽은 뒤 남이 고쳤으면 409 이고 아무것도 안 쓴다", async () => {
    const { db, terms, race } = fake([row()]);
    race.afterRead = () => {
      terms[0]!.version = 9;
    };
    await expect(add(db)).rejects.toMatchObject({ status: 409, message: "다른 사람이 먼저 저장했습니다. 지금 내용을 보고 다시 적어 주세요." });
    expect(terms).toEqual([row({ version: 9 })]);
  });

  it("목록이 아니면 409 로 멈춘다", async () => {
    const { db, terms } = fake([row({ feeClaims: { broken: true } })]);
    await expect(add(db)).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual([row({ feeClaims: { broken: true } })]);
  });

  it("200줄을 넘기지 않는다", async () => {
    const full = Array.from({ length: 200 }, (_, i) => ({ ...STORED, id: `c${i}` }));
    const { db, terms } = fake([row({ feeClaims: full })]);
    await expect(add(db)).rejects.toMatchObject({ status: 400 });
    expect(terms).toEqual([row({ feeClaims: full })]);
  });

  it("이력은 최근 200개만 남긴다", async () => {
    const old = Array.from({ length: 200 }, (_, i) => ({ at: String(i) }));
    const { db, terms } = fake([row({ history: old })]);
    await add(db);
    const history = terms[0]!.history as { at: string }[];
    expect(history).toHaveLength(200);
    expect(history[0]).toEqual({ at: "1" });
  });
});

describe("청구 입금 적기", () => {
  it("다 받은 것으로 적고 다른 칸은 두며, 되돌리면 처음 목록이다", async () => {
    const other = { ...STORED, id: "c2" };
    const { db, terms } = fake([row({ feeClaims: [STORED, other] })]);
    const saved = await pay(db, "c1");
    expect(claimsOf(terms)).toEqual([{ ...STORED, paidAt: "2026-12-22", paidAmount: 1_100_000 }, other]);
    await restoreFeeClaims(db, saved, actor);
    expect(terms[0]!.feeClaims).toEqual([STORED, other]);
  });

  it("청구 금액을 안 적은 줄은 받은 금액을 그대로 둔다", async () => {
    const line = { ...STORED, amount: null, paidAmount: 500_000 };
    const { db, terms } = fake([row({ feeClaims: [line] })]);
    await pay(db, "c1");
    expect(claimsOf(terms)).toEqual([{ ...line, paidAt: "2026-12-22" }]);
  });

  it("없는 청구는 409 이고 아무것도 안 쓴다", async () => {
    const { db, terms } = fake([row()]);
    await expect(pay(db, "gone")).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual([row()]);
  });

  it("계산서 청구는 새 줄로 남기고, 읽을 때 그 계산서와 한 건이 된다", async () => {
    const { db, terms } = fake([row({ feeClaims: [] })]);
    const saved = await pay(db, "clobe:inv-1");
    expect(claimsOf(terms)).toEqual([
      { id: expect.stringMatching(UUID), claimedAt: "2026-12-01", amount: 2_200_000, paidAt: "2026-12-22", paidAmount: 2_200_000, memo: "" },
    ]);
    const invoice: FeeInvoice = {
      id: "inv-1",
      reportingDate: "2026-12-01",
      issueDate: null,
      item: "",
      supplyValue: 2_000_000,
      totalAmount: 2_200_000,
      status: "",
      paidAmount: 0,
      paidAt: null,
    };
    const read = effectiveFeeClaimsOf({ contractDate: null, feeInvoices: [invoice], terms: { feeClaims: claimsOf(terms) } });
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({ source: "manual", paidAt: "2026-12-22", paidAmount: 2_200_000 });
    await restoreFeeClaims(db, saved, actor);
    expect(terms[0]!.feeClaims).toEqual([]);
  });

  it("없는 계산서와 다른 업체의 계산서는 409", async () => {
    const { db, terms } = fake([row()], [{ ...INVOICE, bizno: "9998887777" }]);
    await expect(pay(db, "clobe:inv-1")).rejects.toMatchObject({ status: 409 });
    await expect(pay(db, "clobe:none")).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual([row()]);
  });
});

describe("청구 되돌리기", () => {
  it("저장 뒤 판 번호가 달라졌으면 409 이고 아무것도 안 쓴다", async () => {
    const { db, terms } = fake([row()]);
    const saved = await add(db);
    terms[0]!.version += 1;
    const kept = structuredClone(terms);
    await expect(restoreFeeClaims(db, saved, actor)).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual(kept);
  });

  it("이 저장이 만든 줄도 남이 고쳤으면 지우지 않는다", async () => {
    const { db, terms } = fake();
    const saved = await add(db);
    terms[0]!.version = 2;
    await expect(restoreFeeClaims(db, saved, actor)).rejects.toMatchObject({ status: 409 });
    expect(terms).toHaveLength(1);
  });
});
