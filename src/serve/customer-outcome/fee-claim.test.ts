import { describe, expect, it, vi } from "vitest";
import { paidFeeSummaryOf } from "../../customer-outcome/dashboard-view";
import { effectiveFeeClaimsOf } from "../../customer-outcome/fee-invoices";
import type { FeeClaim, FeeInvoice } from "../../customer-outcome/types";
import { addFeeClaim, addFeePaid, payFeeClaim, restoreFeeClaims, type FeeArrival, type FeeClaimDb } from "./fee-claim";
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

const INVOICE = {
  id: "inv-1",
  bizno: "1112223333",
  reportingDate: "2026-12-01",
  issueDate: null as string | null,
  supplyValue: BigInt(2_000_000),
  totalAmount: BigInt(2_200_000),
  paidAmount: BigInt(0),
  paidAt: null as string | null,
  createdAt: new Date("2026-12-02T00:00:00.000Z"),
};
const invoice = (over: Partial<typeof INVOICE> = {}) => ({ ...INVOICE, ...over });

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
    clobeFeeInvoice: {
      findMany: async ({ where }: { where: { bizno: { in: string[] } } }) => invoices.filter((one) => where.bizno.in.includes(one.bizno)),
    },
  };
  return { db, terms, race };
}

const add = (db: FeeClaimDb, customerKeys = [MAIN, OLD], amount?: number | null) =>
  addFeeClaim(db, { customerKeys, claimedAt: "2026-12-20", memo: "성장 자금", outcomeId: "o1", amount }, actor);
const pay = (db: FeeClaimDb, claimId: string, arrival?: FeeArrival, mergeIntoId?: string) =>
  payFeeClaim(db, { customerKeys: [MAIN, OLD], claimId, paidAt: "2026-12-22", arrival, mergeIntoId }, actor);
const paidOnly = (db: FeeClaimDb, arrival?: FeeArrival) =>
  addFeePaid(db, { customerKeys: [MAIN, OLD], paidAt: "2026-12-22", memo: "성장 자금", outcomeId: "o1", arrival }, actor);
const claimsOf = (terms: Row[], at = 0) => terms[at]!.feeClaims as FeeClaim[];
const NEW_LINE = { claimedAt: "2026-12-20", amount: null, paidAt: null, paidAmount: null, memo: "성장 자금", outcomeId: "o1", savedAt: expect.any(String) as string };

/** ISO 시각에서 KST 날짜(YYYY-MM-DD)를 구한다. */
const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);

/** 화면이 세는 청구 목록. */
const readClaims = (terms: Row[], invoices: (typeof INVOICE)[]) =>
  effectiveFeeClaimsOf({
    contractDate: null,
    feeInvoices: invoices.map(
      (one): FeeInvoice => ({
        ...one,
        firstSeenAt: one.createdAt.toISOString(),
        item: "",
        status: "",
        supplyValue: Number(one.supplyValue),
        totalAmount: Number(one.totalAmount),
        paidAmount: Number(one.paidAmount),
      }),
    ),
    terms: { feeClaims: claimsOf(terms) },
  });
const received = (terms: Row[], invoices: (typeof INVOICE)[]) =>
  readClaims(terms, invoices).reduce((sum, one) => sum + (one.paidAmount ?? 0), 0);

describe("청구 줄 더하기", () => {
  it("입금만 적은 줄에도 적은 때가 남는다 — 전부터 있던 다른 성과의 계산서를 가져가지 않게", async () => {
    const { db, terms } = fake([row()]);
    await paidOnly(db);
    expect(claimsOf(terms)[1]).toEqual({ id: expect.stringMatching(UUID), ...NEW_LINE, claimedAt: null, paidAt: "2026-12-22" });
  });

  it("있던 줄은 그대로 두고 뒤에 더하며 이력과 판 번호를 남긴다", async () => {
    const { db, terms } = fake([row()]);
    expect(await add(db)).toEqual({ customerKey: MAIN, version: 4, before: [STORED] });
    expect(claimsOf(terms)).toEqual([STORED, { id: expect.stringMatching(UUID), ...NEW_LINE }]);
    expect(terms[0]).toMatchObject({ version: 4, updatedById: "u1", updatedByName: "김담당" });
    expect(terms[0]!.history).toEqual([{ at: expect.any(String), byId: "u1", byName: "김담당", fields: ["feeClaims"] }]);
  });

  it("청구한 금액을 알면 함께 남긴다", async () => {
    const { db, terms } = fake([row()]);
    await add(db, undefined, 2_500_000);
    await add(db, undefined, null);
    expect(claimsOf(terms).map((one) => one.amount)).toEqual([STORED.amount, 2_500_000, null]);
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

  it.each([
    ["처음 들어온 일부", STORED, { amount: 400_000, before: 0, due: 1_100_000 }, { paidAmount: 400_000 }],
    ["앞서 들어온 돈에 더한 것", { ...STORED, paidAt: "2026-12-01", paidAmount: 400_000 }, { amount: 700_000, before: 400_000, due: 1_100_000 }, { paidAmount: 1_100_000 }],
    ["청구보다 많이 들어온 것", STORED, { amount: 1_200_000, before: 0, due: 1_100_000 }, { paidAmount: 1_200_000 }],
    ["청구 금액이 따로 적힌 것", STORED, { amount: 400_000, before: 0, due: 1_000_000 }, { paidAmount: 400_000 }],
    // 청구 금액이 비어 있으면 받을 금액을 알 때 함께 적고, 받을 금액을 모르면 null 을 유지한다.
    ["금액 없는 청구의 일부", { ...STORED, amount: null }, { amount: 400_000, before: 0, due: 1_000_000 }, { amount: 1_000_000, paidAmount: 400_000 }],
    ["금액 없는 청구의 전부", { ...STORED, amount: null }, { amount: 1_000_000, before: 0, due: 1_000_000 }, { amount: 1_000_000, paidAmount: 1_000_000 }],
    ["받을 금액을 모르는 청구", { ...STORED, amount: null }, { amount: 400_000, before: 0, due: null }, { paidAmount: 400_000 }],
  ])("들어온 금액을 적는다 — %s", async (_name, line, arrival, left) => {
    const { db, terms } = fake([row({ feeClaims: [line] })]);
    const saved = await pay(db, "c1", arrival);
    expect(claimsOf(terms)).toEqual([{ ...line, paidAt: "2026-12-22", ...left }]);
    await restoreFeeClaims(db, saved, actor);
    expect(claimsOf(terms)).toEqual([line]);
  });

  it("계산서에 일부만 들어온 청구는 새 줄에 들어온 돈만 적혀, 읽을 때 받을 돈이 남는다", async () => {
    const { db, terms } = fake([row({ feeClaims: [] })]);
    await pay(db, "clobe:inv-1", { amount: 1_200_000, before: 0, due: 2_200_000 });
    expect(claimsOf(terms)).toMatchObject([{ amount: 2_200_000, paidAt: "2026-12-22", paidAmount: 1_200_000, invoiceId: "inv-1" }]);
    const [read] = readClaims(terms, [INVOICE]);
    await pay(db, read!.id, { amount: 1_000_000, before: 1_200_000, due: 2_200_000 });
    expect(claimsOf(terms)).toMatchObject([{ amount: 2_200_000, paidAmount: 2_200_000 }]);
  });

  it("정산에서 청구한 성과는 덜 들어왔을 때 받을 금액을, 다 들어왔을 때 들어온 금액을 적는다", async () => {
    const { db, terms } = fake([row({ feeClaims: [] })]);
    await paidOnly(db, { amount: 1_000_000, before: 0, due: 2_500_000 });
    await paidOnly(db, { amount: 2_500_000, before: 0, due: 2_500_000 });
    expect(claimsOf(terms)).toMatchObject([
      { claimedAt: null, amount: 2_500_000, paidAt: "2026-12-22", paidAmount: 1_000_000 },
      { claimedAt: null, amount: 2_500_000, paidAt: "2026-12-22", paidAmount: 2_500_000 },
    ]);
  });

  it.each([
    ["전액 입금", { amount: 1_800_000, before: 0, due: 1_800_000 }, 1_800_000, 1_800_000, 1_980_000, 1_800_000],
    ["예정액 미상 전액 입금", { amount: 1_800_000, before: 0, due: null }, 1_980_000, 1_800_000, 1_980_000, 1_800_000],
    ["예정액 미상 일부 입금", { amount: 400_000, before: 0, due: null }, 1_100_000, 1_000_000, 1_100_000, 400_000],
  ])("금액 없는 청구를 %s한 뒤 계산서가 들어와도 두 번 세지 않는다", async (_name, arrival, expectedAmount, supply, total, paid) => {
    const { db, terms } = fake([row({ feeClaims: [] })]);
    await addFeeClaim(db, { customerKeys: [terms[0]!.customerKey], claimedAt: "2026-12-20", amount: null, memo: "", outcomeId: "o1" }, actor);
    const id = claimsOf(terms)[0]!.id;
    await pay(db, id, arrival);
    const savedOn = kstDate(String((claimsOf(terms)[0] as { savedAt?: string }).savedAt ?? "2026-12-27T00:00:00.000Z"));
    const lateInvoice = invoice({
      id: "inv-late",
      reportingDate: savedOn,
      issueDate: savedOn,
      supplyValue: BigInt(supply),
      totalAmount: BigInt(total),
      paidAmount: BigInt(paid),
      paidAt: "2026-12-22",
      createdAt: new Date(Date.now() + 60_000),
    });
    const claims = readClaims(terms, [lateInvoice]);
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ source: "manual", amount: expectedAmount, paidAmount: paid });
    expect(received(terms, [lateInvoice])).toBe(paid);
  });

  it("KST 01:00 경계에서 확정 예정액 일부 입금(Pass 2A)과 예정액 미상 동일 입금액(Pass 2B)은 1:1 합쳐지고, 미상·불일치 계산서는 추정 합병하지 않는다", async () => {
    vi.useFakeTimers();
    try {
      // KST 01:00(UTC 전날 16:00) 경계에서도 KST 날짜 처리가 흔들리지 않는지 함께 검증한다.
      vi.setSystemTime(new Date("2026-12-27T16:00:00.000Z"));
      const summaryOf = (terms: Row[], lateInvoice: typeof INVOICE, invPaid: number) =>
        paidFeeSummaryOf({
          contractDate: null,
          contractFee: null,
          editionGuess: "unknown",
          refundRecorded: false,
          settlementRates: {},
          outcomes: [
            {
              id: "o1",
              customerKey: MAIN,
              companyName: "테스트",
              policyName: "성장 자금",
              kind: "fund",
              stage: "received",
              amount: 50_000_000,
              appliedAt: null,
              selectedAt: null,
              guaranteedAt: null,
              receivedAt: "2026-12-20",
              failedAt: null,
              files: [],
              memo: "",
              needsReview: false,
              source: "manual",
              createdAt: "",
              updatedAt: "",
              createdByName: "",
              createdApp: "",
              updatedByName: "",
              updatedApp: "",
              version: 1,
            },
          ],
          laborSettlements: [],
          legacySettlements: [],
          legacyRefunds: [],
          feeInvoices: [
            {
              ...lateInvoice,
              firstSeenAt: lateInvoice.createdAt.toISOString(),
              item: "",
              status: "",
              supplyValue: 1_000_000,
              totalAmount: 1_100_000,
              paidAmount: invPaid,
            },
          ],
          terms: {
            customerKey: MAIN,
            edition: "unknown",
            editionSource: "",
            signedAt: null,
            feeRates: {},
            faultChecked: false,
            faultReasons: [],
            faultMemo: "",
            feeClaims: claimsOf(terms),
            refundRequests: [],
            refundExempt: [],
            version: 1,
            updatedAt: null,
            updatedByName: "",
          },
        });

      // 1) 예정액 확정(due: 1_100_000) 일부 입금(40만) 뒤 계산서 입금이 0·30·40·70·110만 원이어도 Pass 2A 로 1:1 짝이 유지되고 매출이 중복 집계되지 않는다.
      const known = fake([row({ feeClaims: [] })]);
      await addFeeClaim(known.db, { customerKeys: [known.terms[0]!.customerKey], claimedAt: "2026-12-28", amount: null, memo: "", outcomeId: "o1" }, actor);
      await pay(known.db, claimsOf(known.terms)[0]!.id, { amount: 400_000, before: 0, due: 1_100_000 });
      const knownSavedOn = kstDate(String((claimsOf(known.terms)[0] as { savedAt?: string }).savedAt));
      for (const invPaid of [0, 300_000, 400_000, 700_000, 1_100_000]) {
        const lateInvoice = invoice({
          id: "inv-known",
          reportingDate: knownSavedOn,
          issueDate: knownSavedOn,
          supplyValue: BigInt(1_000_000),
          totalAmount: BigInt(1_100_000),
          paidAmount: BigInt(invPaid),
          paidAt: invPaid > 0 ? "2026-12-29" : null,
          createdAt: new Date(Date.now() + 60_000),
        });
        const claims = readClaims(known.terms, [lateInvoice]);
        expect(claims).toHaveLength(1);
        expect(claims[0]).toMatchObject({ source: "manual", amount: 1_100_000, paidAmount: 400_000, paidAt: "2026-12-22" });
        expect(summaryOf(known.terms, lateInvoice, invPaid).totalPaid).toBe(400_000);
      }

      // 2) 예정액 미상(due: null) 일부 입금(40만)은 청구·정산 모두 동일 입금액(40만) 계산서만 Pass 2B 로 합쳐지고, 다른 금액 계산서는 추정 합병하지 않는다.
      for (const mode of ["billed", "settled"] as const) {
        const { db, terms } = fake([row({ feeClaims: [] })]);
        if (mode === "billed") {
          await addFeeClaim(db, { customerKeys: [terms[0]!.customerKey], claimedAt: "2026-12-28", amount: null, memo: "", outcomeId: "o1" }, actor);
          await pay(db, claimsOf(terms)[0]!.id, { amount: 400_000, before: 0, due: null });
        } else {
          await paidOnly(db, { amount: 400_000, before: 0, due: null });
        }
        const savedOn = kstDate(String((claimsOf(terms)[0] as { savedAt?: string }).savedAt));
        const exactInvoice = invoice({
          id: "inv-exact",
          reportingDate: savedOn,
          issueDate: savedOn,
          supplyValue: BigInt(1_000_000),
          totalAmount: BigInt(1_100_000),
          paidAmount: BigInt(400_000),
          paidAt: "2026-12-29",
          createdAt: new Date(Date.now() + 60_000),
        });
        const exactClaims = readClaims(terms, [exactInvoice]);
        expect(exactClaims).toHaveLength(1);
        expect(exactClaims[0]).toMatchObject({ source: "manual", amount: 1_100_000, paidAmount: 400_000, paidAt: "2026-12-22" });
        expect(summaryOf(terms, exactInvoice, 400_000).totalPaid).toBe(400_000);

        for (const otherPaid of [0, 300_000, 700_000, 1_100_000]) {
          const otherInvoice = invoice({
            id: "inv-other",
            reportingDate: savedOn,
            issueDate: savedOn,
            supplyValue: BigInt(1_000_000),
            totalAmount: BigInt(1_100_000),
            paidAmount: BigInt(otherPaid),
            paidAt: otherPaid > 0 ? "2026-12-29" : null,
            createdAt: new Date(Date.now() + 60_000),
          });
          expect(readClaims(terms, [otherInvoice]).map((c) => c.source)).toEqual(["manual", "clobe"]);
        }
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("계산서와 짝지어진 금액 미상 일부 입금 청구를 금액 없이 완납 저장하면 계산서 총액으로 완납되고 짝이 고정된다", async () => {
    const savedAt = "2026-12-10T01:00:00.000Z";
    const line = {
      id: "c1",
      outcomeId: "o1",
      claimedAt: "2026-12-10",
      amount: null,
      paidAt: "2026-12-10",
      paidAmount: 400_000,
      memo: "",
      savedAt,
    };
    const lateInvoice = invoice({
      id: "inv-late",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: BigInt(1_000_000),
      totalAmount: BigInt(1_100_000),
      paidAmount: BigInt(400_000),
      paidAt: "2026-12-11",
      createdAt: new Date("2026-12-12T00:00:00.000Z"),
    });
    const { db, terms } = fake([row({ feeClaims: [line] })], [lateInvoice]);
    await pay(db, "c1");
    expect(claimsOf(terms)).toEqual([
      { ...line, amount: 1_100_000, paidAt: "2026-12-22", paidAmount: 1_100_000, invoiceId: "inv-late" },
    ]);
    expect(received(terms, [lateInvoice])).toBe(1_100_000);
  });

  it("정산에서 청구한 성과의 전액 입금 뒤 계산서가 들어와도 두 번 세지 않는다", async () => {
    const { db, terms } = fake([row({ feeClaims: [] })]);
    await paidOnly(db, { amount: 2_750_000, before: 0, due: 2_500_000 });
    const savedOn = kstDate(String((claimsOf(terms)[0] as { savedAt?: string }).savedAt ?? "2026-12-27T00:00:00.000Z"));
    const lateInvoice = invoice({
      id: "inv-settled",
      reportingDate: savedOn,
      issueDate: savedOn,
      supplyValue: BigInt(2_500_000),
      totalAmount: BigInt(2_750_000),
      paidAmount: BigInt(2_750_000),
      paidAt: "2026-12-22",
      createdAt: new Date(Date.now() + 60_000),
    });
    expect(readClaims(terms, [lateInvoice])).toHaveLength(1);
    expect(received(terms, [lateInvoice])).toBe(2_750_000);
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
      {
        id: expect.stringMatching(UUID),
        claimedAt: "2026-12-01",
        amount: 2_200_000,
        paidAt: "2026-12-22",
        paidAmount: 2_200_000,
        memo: "",
        invoiceId: "inv-1",
      },
    ]);
    const read = readClaims(terms, [INVOICE]);
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({ source: "manual", paidAt: "2026-12-22", paidAmount: 2_200_000 });
    await restoreFeeClaims(db, saved, actor);
    expect(terms[0]!.feeClaims).toEqual([]);
  });

  it("합쳐 둔 손 청구(mergeIntoId)가 있으면 계산서 입금 시 새 줄을 더하지 않고 기존 줄을 계산서에 이어 고친다", async () => {
    const manual = { id: "m1", outcomeId: "o1", claimedAt: "2026-11-28", amount: null, paidAt: null, paidAmount: null, memo: "성장 자금", savedAt: "2026-11-28T01:00:00.000Z", from: "옛 칸" };
    const other = { ...STORED, id: "c2" };
    const { db, terms } = fake([row({ feeClaims: [manual, other] })]);

    // 부분 입금
    const saved = await pay(db, "clobe:inv-1", { amount: 1_000_000, before: 0, due: 2_200_000 }, "m1");
    expect(claimsOf(terms)).toEqual([
      { ...manual, amount: 2_200_000, paidAt: "2026-12-22", paidAmount: 1_000_000, invoiceId: "inv-1" },
      other,
    ]);
    await restoreFeeClaims(db, saved, actor);
    expect(claimsOf(terms)).toEqual([manual, other]);

    // 금액 미입력 전액 입금
    await pay(db, "clobe:inv-1", undefined, "m1");
    expect(claimsOf(terms)[0]).toMatchObject({ id: "m1", outcomeId: "o1", amount: 2_200_000, paidAt: "2026-12-22", paidAmount: 2_200_000, invoiceId: "inv-1" });

    // 없는 mergeIntoId 나 조건 줄 없음은 409
    const { db: db2 } = fake([row({ feeClaims: [other] })]);
    await expect(pay(db2, "clobe:inv-1", undefined, "missing")).rejects.toMatchObject({ status: 409 });
    const { db: db3 } = fake([]);
    await expect(pay(db3, "clobe:inv-1", undefined, "m1")).rejects.toMatchObject({ status: 409 });
  });

  it("계산서와 짝지어진 손 청구의 입금을 저장하면 invoiceId 도 함께 고정하고, 적기 전부터 있던 계산서(createdAt < savedAt)와는 짝짓지 않는다", async () => {
    const afterClaim = { id: "m1", outcomeId: "o1", claimedAt: "2026-11-29", amount: 2_000_000, paidAt: null, paidAmount: null, memo: "", savedAt: "2026-11-29T01:00:00.000Z" };
    const { db, terms } = fake([row({ feeClaims: [afterClaim] })]);
    await pay(db, "m1");
    expect(claimsOf(terms)[0]).toMatchObject({ id: "m1", paidAmount: 2_000_000, invoiceId: "inv-1" });

    // 계산서가 손 청구보다 먼저 수집됐으면(createdAt < savedAt) 짝짓지 않아 invoiceId 가 붙지 않는다.
    const lateClaim = { ...afterClaim, savedAt: "2026-12-05T01:00:00.000Z" };
    const { db: db2, terms: terms2 } = fake([row({ feeClaims: [lateClaim] })]);
    await pay(db2, "m1");
    expect(claimsOf(terms2)[0]).not.toHaveProperty("invoiceId");
  });

  it("없는 계산서와 다른 업체의 계산서는 409", async () => {
    const { db, terms } = fake([row()], [invoice({ bizno: "9998887777" })]);
    await expect(pay(db, "clobe:inv-1")).rejects.toMatchObject({ status: 409 });
    await expect(pay(db, "clobe:none")).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual([row()]);
  });

  it("같은 계산서를 다시 적으면 409 이고 받은 금액은 한 번치다", async () => {
    const { db, terms } = fake([row({ feeClaims: [] })]);
    await pay(db, "clobe:inv-1");
    const once = structuredClone(terms);
    await expect(pay(db, "clobe:inv-1")).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual(once);
    expect(received(terms, [INVOICE])).toBe(2_200_000);
  });

  it("손 입력 줄과 이미 짝지어진 계산서는 409", async () => {
    const typed = { ...STORED, claimedAt: "2026-12-03", amount: 2_200_000 };
    const { db, terms } = fake([row({ feeClaims: [typed] })]);
    await expect(pay(db, "clobe:inv-1")).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual([row({ feeClaims: [typed] })]);
  });

  it.each([
    ["취소(음수) 계산서", "clobe:inv-9"],
    ["취소된 원본 계산서", "clobe:inv-1"],
  ])("%s 는 409 이고 아무것도 안 쓴다", async (_name, claimId) => {
    const cancel = invoice({ id: "inv-9", reportingDate: "2026-12-05", totalAmount: BigInt(-2_200_000) });
    const { db, terms } = fake([row()], [INVOICE, cancel]);
    await expect(pay(db, claimId)).rejects.toMatchObject({ status: 409 });
    expect(terms).toEqual([row()]);
  });

  it("날짜 · 금액이 같은 계산서 둘은 각각 한 번씩 된다", async () => {
    const both = [INVOICE, invoice({ id: "inv-2" })];
    const { db, terms } = fake([row({ feeClaims: [] })], both);
    await pay(db, "clobe:inv-1");
    await pay(db, "clobe:inv-2");
    await expect(pay(db, "clobe:inv-1")).rejects.toMatchObject({ status: 409 });
    await expect(pay(db, "clobe:inv-2")).rejects.toMatchObject({ status: 409 });
    expect(claimsOf(terms)).toHaveLength(2);
    expect(received(terms, both)).toBe(4_400_000);
  });

  it("같은 금액의 이미 받은 계산서가 가까이 있어도 적은 계산서가 받은 것이 된다", async () => {
    const both = [invoice({ id: "inv-0", reportingDate: "2026-11-25", paidAmount: BigInt(2_200_000), paidAt: "2026-12-20" }), INVOICE];
    const { db, terms } = fake([row({ feeClaims: [] })], both);
    await pay(db, "clobe:inv-1");
    expect(readClaims(terms, both).map(({ source, invoice: of, paidAt }) => [source, of?.id, paidAt])).toEqual([
      ["manual", "inv-1", "2026-12-22"],
      ["clobe", "inv-0", "2026-12-20"],
    ]);
    await expect(pay(db, "clobe:inv-1")).rejects.toMatchObject({ status: 409 });
    expect(received(terms, both)).toBe(4_400_000);
  });

  it("계산서에 다 들어온 것으로 적힌 청구는 409", async () => {
    const paid = invoice({ paidAmount: BigInt(2_200_000), paidAt: "2026-12-10" });
    const { db, terms } = fake([row()], [paid]);
    await expect(pay(db, "clobe:inv-1")).rejects.toMatchObject({ status: 409, message: "이미 다 받은 청구입니다. 새로 고친 뒤 확인해 주세요." });
    expect(terms).toEqual([row()]);
  });

  it.each([
    ["일부만 들어온", { paidAmount: BigInt(1_000_000), paidAt: "2026-12-10" }],
    ["받은 날을 모르는", { paidAmount: BigInt(2_200_000), paidAt: null }],
  ])("%s 계산서는 다 받은 것으로 적는다", async (_name, over) => {
    const { db, terms } = fake([row({ feeClaims: [] })], [invoice(over)]);
    await pay(db, "clobe:inv-1");
    expect(claimsOf(terms)).toMatchObject([{ amount: 2_200_000, paidAt: "2026-12-22", paidAmount: 2_200_000 }]);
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
