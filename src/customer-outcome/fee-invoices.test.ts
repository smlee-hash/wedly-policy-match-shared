import { describe, expect, it } from "vitest";
import { feeState, sumClaims } from "../ui/customer-outcome/parts";
import { effectiveFeeClaimsOf, missingOutcomeInvoices, netFeeInvoices, type EffectiveFeeClaim } from "./fee-invoices";
import type { DashboardCustomer, FeeClaim, FeeInvoice, OutcomeDto, TermsDto } from "./types";

const inv = (over: Partial<FeeInvoice> & Pick<FeeInvoice, "id">): FeeInvoice => ({
  reportingDate: "2026-11-16",
  issueDate: null,
  item: "컨설팅 수수료",
  supplyValue: 1_500_000,
  totalAmount: 1_650_000,
  status: "ISSUED",
  paidAmount: 0,
  paidAt: null,
  ...over,
});

const claim = (over: Partial<FeeClaim> & Pick<FeeClaim, "id">): FeeClaim => ({
  claimedAt: null,
  amount: null,
  paidAt: null,
  paidAmount: null,
  memo: "",
  ...over,
});

type Source = Pick<DashboardCustomer, "contractDate" | "feeInvoices"> & { terms: Pick<TermsDto, "feeClaims"> };
const source = (feeInvoices: FeeInvoice[], feeClaims: FeeClaim[] = [], contractDate: string | null = "2026-08-06"): Source => ({
  contractDate,
  feeInvoices,
  terms: { feeClaims },
});

/** 입력 순서를 바꿔도 같은 결과여야 하는 시험용 — 같은 배열을 거꾸로·한 칸씩 돌려 여러 순서를 만든다. */
function orders<T>(list: T[]): T[][] {
  const out: T[][] = [list, [...list].reverse()];
  for (let i = 1; i < list.length; i++) out.push([...list.slice(i), ...list.slice(0, i)]);
  return out;
}

/** 손 입력 줄 id → 맞은 계산서 id(없으면 null), 그리고 클로브 줄 id 목록. 순서와 상관없는 비교용. */
function shape(list: EffectiveFeeClaim[]) {
  return {
    manual: Object.fromEntries(list.filter((c) => c.source === "manual").map((c) => [c.id, c.invoice?.id ?? null])),
    clobe: list.filter((c) => c.source === "clobe").map((c) => c.id).sort(),
  };
}

describe("netFeeInvoices — 취소 상쇄와 계약일 앞 제외", () => {
  it("+3,300,000(미입금)과 −3,300,000(발급일 뒤)은 서로 지워 0건이 된다", () => {
    const list = [
      inv({ id: "a", reportingDate: "2026-11-10", supplyValue: 3_000_000, totalAmount: 3_300_000 }),
      inv({ id: "b", reportingDate: "2026-11-12", supplyValue: -3_000_000, totalAmount: -3_300_000 }),
    ];
    expect(netFeeInvoices(list, "2026-08-06")).toEqual([]);
  });

  it("+141,900 과 −14,190 은 금액이 달라 안 지워지고, 짝 없는 음수는 무시한다", () => {
    const list = [
      inv({ id: "a", reportingDate: "2026-11-10", supplyValue: 129_000, totalAmount: 141_900 }),
      inv({ id: "b", reportingDate: "2026-11-12", supplyValue: -12_900, totalAmount: -14_190 }),
    ];
    expect(netFeeInvoices(list, "2026-08-06").map((i) => i.id)).toEqual(["a"]);
  });

  it("취소 계산서가 원본보다 앞선 날짜면 짝이 아니다", () => {
    const list = [
      inv({ id: "a", reportingDate: "2026-11-12", totalAmount: 3_300_000, supplyValue: 3_000_000 }),
      inv({ id: "b", reportingDate: "2026-11-10", totalAmount: -3_300_000, supplyValue: -3_000_000 }),
    ];
    expect(netFeeInvoices(list, "2026-08-06").map((i) => i.id)).toEqual(["a"]);
  });

  it("작성일이 같은 취소도 짝으로 본다", () => {
    const list = [inv({ id: "a" }), inv({ id: "b", totalAmount: -1_650_000, supplyValue: -1_500_000 })];
    expect(netFeeInvoices(list, "2026-08-06")).toEqual([]);
  });

  it("같은 금액이 둘이면 미입금 건을 먼저 지우고, 입금된 건이 남는다", () => {
    const list = [
      inv({ id: "paid", reportingDate: "2026-11-01", paidAmount: 1_650_000, paidAt: "2026-11-05" }),
      inv({ id: "unpaid", reportingDate: "2026-11-02" }),
      inv({ id: "cancel", reportingDate: "2026-11-20", totalAmount: -1_650_000, supplyValue: -1_500_000 }),
    ];
    expect(netFeeInvoices(list, "2026-08-06").map((i) => i.id)).toEqual(["paid"]);
  });

  it("입금 여부가 같으면 오래된 건을 먼저 지운다", () => {
    const list = [
      inv({ id: "new", reportingDate: "2026-11-03" }),
      inv({ id: "old", reportingDate: "2026-11-01" }),
      inv({ id: "cancel", reportingDate: "2026-11-20", totalAmount: -1_650_000, supplyValue: -1_500_000 }),
    ];
    expect(netFeeInvoices(list, "2026-08-06").map((i) => i.id)).toEqual(["new"]);
  });

  it("취소가 둘이면 각자 다른 원본을 지운다(날짜가 일러 한 건만 닿는 취소를 먼저 맞춘다)", () => {
    const list = [
      inv({ id: "p1", reportingDate: "2026-11-01" }),
      inv({ id: "p2", reportingDate: "2026-11-15" }),
      inv({ id: "c-late", reportingDate: "2026-11-20", totalAmount: -1_650_000, supplyValue: -1_500_000 }),
      inv({ id: "c-early", reportingDate: "2026-11-05", totalAmount: -1_650_000, supplyValue: -1_500_000 }),
    ];
    expect(netFeeInvoices(list, "2026-08-06")).toEqual([]);
  });

  it("계약일보다 앞선 계산서는 뺀다(계약일 당일은 넣는다)", () => {
    const list = [
      inv({ id: "before", reportingDate: "2026-08-05" }),
      inv({ id: "same", reportingDate: "2026-08-06" }),
      inv({ id: "after", reportingDate: "2026-08-07" }),
    ];
    expect(netFeeInvoices(list, "2026-08-06").map((i) => i.id)).toEqual(["same", "after"]);
  });

  it("계약일을 모르면 날짜로 거르지 않는다", () => {
    expect(netFeeInvoices([inv({ id: "a", reportingDate: "2020-01-01" })], null).map((i) => i.id)).toEqual(["a"]);
  });

  it("입력 순서가 달라도 결과가 같다", () => {
    const list = [
      inv({ id: "p1", reportingDate: "2026-11-01", paidAmount: 1_650_000, paidAt: "2026-11-02" }),
      inv({ id: "p2", reportingDate: "2026-11-01" }),
      inv({ id: "p3", reportingDate: "2026-11-03", totalAmount: 99_000, supplyValue: 90_000 }),
      inv({ id: "c1", reportingDate: "2026-11-10", totalAmount: -1_650_000, supplyValue: -1_500_000 }),
    ];
    const first = netFeeInvoices(list, "2026-08-06").map((i) => i.id);
    expect(first).toEqual(["p1", "p3"]);
    for (const order of orders(list)) expect(netFeeInvoices(order, "2026-08-06").map((i) => i.id)).toEqual(first);
  });

  it("계약일 이후 취소는 계약일 이전 옛 계산서가 아니라 계약일 이후 원본을 먼저 상쇄한다", () => {
    const cases = [
      // 둘 다 미입금
      [
        inv({ id: "old", reportingDate: "2026-01-15" }),
        inv({ id: "curr", reportingDate: "2026-11-10" }),
        inv({ id: "cancel", reportingDate: "2026-11-12", supplyValue: -1_500_000, totalAmount: -1_650_000 }),
      ],
      // 이전 미입금 + 이후 입금 후 취소
      [
        inv({ id: "old", reportingDate: "2026-01-15", paidAmount: 0 }),
        inv({ id: "curr", reportingDate: "2026-11-10", paidAmount: 1_650_000, paidAt: "2026-11-11" }),
        inv({ id: "cancel", reportingDate: "2026-11-12", supplyValue: -1_500_000, totalAmount: -1_650_000 }),
      ],
      // 둘 다 입금
      [
        inv({ id: "old", reportingDate: "2026-01-15", paidAmount: 1_650_000, paidAt: "2026-01-20" }),
        inv({ id: "curr", reportingDate: "2026-11-10", paidAmount: 1_650_000, paidAt: "2026-11-11" }),
        inv({ id: "cancel", reportingDate: "2026-11-12", supplyValue: -1_500_000, totalAmount: -1_650_000 }),
      ],
    ];
    for (const list of cases) {
      for (const order of orders(list)) expect(netFeeInvoices(order, "2026-08-06")).toEqual([]);
    }
    // 계약일 이전 원본을 계약일 직후 취소한 뒤, 별도의 이후 원본이 발급된 경우는 이후 원본이 그대로 남는다.
    const priorCancelThenNew = [
      inv({ id: "old", reportingDate: "2026-08-01" }),
      inv({ id: "cancel-old", reportingDate: "2026-08-07", supplyValue: -1_500_000, totalAmount: -1_650_000 }),
      inv({ id: "curr", reportingDate: "2026-11-10" }),
    ];
    expect(netFeeInvoices(priorCancelThenNew, "2026-08-06").map((i) => i.id)).toEqual(["curr"]);
  });
});

describe("effectiveFeeClaimsOf — 손 입력 청구와 클로브 계산서 합치기", () => {
  it("계산서를 가리키는 청구는 금액 · 날짜가 더 가까운 계산서가 있어도 그 계산서와 짝이 된다", () => {
    const near = inv({ id: "near", reportingDate: "2026-11-20", paidAmount: 1_650_000, paidAt: "2026-11-20" });
    const own = inv({ id: "own", reportingDate: "2026-11-10" });
    const claim: FeeClaim = { id: "c1", claimedAt: "2026-11-10", amount: 1_650_000, paidAt: "2026-11-20", paidAmount: 1_650_000, memo: "" };
    const pairs = (claims: FeeClaim[], list = [near, own]) => effectiveFeeClaimsOf(source(list, claims)).map(({ id, invoice }) => [id, invoice?.id]);

    expect(pairs([claim])).toEqual([["c1", "near"], ["clobe:own", "own"]]);
    expect(pairs([{ ...claim, invoiceId: "own" }])).toEqual([["c1", "own"], ["clobe:near", "near"]]);
    // 가리키던 계산서가 취소됐거나 다른 청구가 먼저 가리켰으면 금액 · 날짜로 찾는다.
    expect(pairs([{ ...claim, invoiceId: "gone" }])).toEqual([["c1", "near"], ["clobe:own", "own"]]);
    expect(pairs([{ ...claim, invoiceId: "own" }, { ...claim, id: "c2", invoiceId: "own" }])).toEqual([["c1", "own"], ["c2", "near"]]);
  });

  it("(가) 계산서만 있으면 클로브 청구 하나로 보인다", () => {
    const list = effectiveFeeClaimsOf(
      source([inv({ id: "i1", reportingDate: "2026-11-16", issueDate: "2026-11-16", paidAmount: 1_650_000, paidAt: "2026-11-20" })]),
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: "clobe:i1",
      source: "clobe",
      claimedAt: "2026-11-16",
      amount: 1_650_000,
      paidAmount: 1_650_000,
      paidAt: "2026-11-20",
      memo: "컨설팅 수수료",
    });
    expect(list[0].invoice?.id).toBe("i1");
  });

  it("입금이 없으면 받은 금액·받은 날은 비운다", () => {
    const [c] = effectiveFeeClaimsOf(source([inv({ id: "i1", paidAmount: 0, paidAt: "2026-11-20" })]));
    expect(c.paidAmount).toBeNull();
    expect(c.paidAt).toBeNull();
  });

  it("(마) 부분 입금 15,000 / 165,000 도 그대로 담는다", () => {
    const [c] = effectiveFeeClaimsOf(
      source([inv({ id: "i1", totalAmount: 165_000, supplyValue: 150_000, paidAmount: 15_000, paidAt: "2026-11-20" })]),
    );
    expect(c).toMatchObject({ amount: 165_000, paidAmount: 15_000, paidAt: "2026-11-20" });
  });

  it("(마) 계약일보다 앞선 계산서는 청구로 넣지 않는다", () => {
    expect(effectiveFeeClaimsOf(source([inv({ id: "i1", reportingDate: "2026-08-05" })]))).toEqual([]);
  });

  it("(라) 취소로 지워진 계산서는 청구로 넣지 않는다", () => {
    const list = [
      inv({ id: "a", reportingDate: "2026-11-10", totalAmount: 3_300_000, supplyValue: 3_000_000 }),
      inv({ id: "b", reportingDate: "2026-11-12", totalAmount: -3_300_000, supplyValue: -3_000_000 }),
    ];
    expect(effectiveFeeClaimsOf(source(list))).toEqual([]);
  });

  it("(나) 손 입력 1,650,000 청구·입금과 같은 계산서는 한 건으로 합친다 — 이중으로 세지 않는다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_650_000, paidAt: "2026-11-20", paidAmount: 1_650_000 });
    const list = effectiveFeeClaimsOf(
      source([inv({ id: "i1", paidAmount: 1_650_000, paidAt: "2026-11-20" })], [manual]),
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "m1", source: "manual", amount: 1_650_000, paidAmount: 1_650_000 });
    expect(list[0].invoice?.id).toBe("i1");
    expect(list[0].filledFromInvoice).toBeUndefined();
    expect(list.reduce((s, c) => s + (c.amount ?? 0), 0)).toBe(1_650_000);
    expect(list.reduce((s, c) => s + (c.paidAmount ?? 0), 0)).toBe(1_650_000);
  });

  it("손 입력 입금이 있으면 계산서 입금 값이 달라도 손 입력 값을 그대로 쓴다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_650_000, paidAt: "2026-11-18", paidAmount: 1_000_000 });
    const [c] = effectiveFeeClaimsOf(source([inv({ id: "i1", paidAmount: 1_650_000, paidAt: "2026-11-20" })], [manual]));
    expect(c).toMatchObject({ id: "m1", paidAmount: 1_000_000, paidAt: "2026-11-18" });
    expect(c.filledFromInvoice).toBeUndefined();
  });

  it("손 입력 입금액이 비었거나 0이고 계산서에 입금이 있으면 계산서 값으로 채운다", () => {
    for (const paidAmount of [null, 0]) {
      const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_650_000, paidAmount });
      const [c] = effectiveFeeClaimsOf(source([inv({ id: "i1", paidAmount: 1_650_000, paidAt: "2026-11-20" })], [manual]));
      expect(c).toMatchObject({ id: "m1", source: "manual", paidAmount: 1_650_000, paidAt: "2026-11-20", filledFromInvoice: true });
    }
  });

  it("손 입력 입금액은 있고 받은 날만 비었으면 받은 날만 계산서에서 채운다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_650_000, paidAmount: 1_650_000, paidAt: null });
    const [c] = effectiveFeeClaimsOf(source([inv({ id: "i1", paidAmount: 1_650_000, paidAt: "2026-11-20" })], [manual]));
    expect(c).toMatchObject({ paidAmount: 1_650_000, paidAt: "2026-11-20", filledFromInvoice: true });
  });

  it("성과 번호가 적힌 청구는 적기 전부터 있던 계산서 · 청구일 없는 정산 입금과 합쳐지지 않고, 뒤에 온 계산서(만 원 단위 반올림 · firstSeenAt 미전달 포함)와는 한 건으로 합친다", () => {
    const existing = inv({ id: "i1", reportingDate: "2026-12-05", supplyValue: 5_000_000, totalAmount: 5_500_000, paidAmount: 5_500_000, paidAt: "2026-12-05", firstSeenAt: "2026-12-06T00:00:00.000Z" });
    const existingNoSeen = inv({ ...existing, id: "i1b", firstSeenAt: undefined });
    const later = inv({ ...existing, id: "i2", reportingDate: "2026-12-11", firstSeenAt: "2026-12-11T00:00:00.000Z" });
    const laterNoSeen = inv({ ...later, id: "i3", firstSeenAt: undefined });
    const laterRounded = inv({ ...later, id: "i4", supplyValue: 5_003_000, totalAmount: 5_503_300, paidAmount: 5_503_300, firstSeenAt: undefined });
    const typed = claim({ id: "c1", outcomeId: "o1", claimedAt: "2026-12-10", amount: 5_000_000, savedAt: "2026-12-10T01:00:00.000Z" });
    const settled = claim({ id: "c2", outcomeId: "o1", claimedAt: null, amount: 5_000_000, paidAt: "2026-12-10", paidAmount: 1_000_000, savedAt: "2026-12-10T01:00:00.000Z" });

    // 적기 전 계산서(firstSeenAt 있음·없음 모두)와 정산 입금은 가로채지 않는다.
    expect(shape(effectiveFeeClaimsOf(source([existing], [typed])))).toEqual({ manual: { c1: null }, clobe: ["clobe:i1"] });
    expect(shape(effectiveFeeClaimsOf(source([existingNoSeen], [typed])))).toEqual({ manual: { c1: null }, clobe: ["clobe:i1b"] });
    expect(shape(effectiveFeeClaimsOf(source([later], [settled])))).toEqual({ manual: { c2: null }, clobe: ["clobe:i2"] });
    // 뒤에 발급된 계산서는 firstSeenAt 유무·만 원 단위 끝자리 차이와 무관하게 한 건으로 합쳐 2배 집계를 막는다.
    expect(shape(effectiveFeeClaimsOf(source([later], [typed])))).toEqual({ manual: { c1: "i2" }, clobe: [] });
    expect(shape(effectiveFeeClaimsOf(source([laterNoSeen], [typed])))).toEqual({ manual: { c1: "i3" }, clobe: [] });
    expect(shape(effectiveFeeClaimsOf(source([laterRounded], [{ ...typed, paidAt: "2026-12-11", paidAmount: 3_000_000 }])))).toEqual({ manual: { c1: "i4" }, clobe: [] });
    // outcomeId 없는 기존 성과 탭 손 청구는 끝자리 반올림을 허용하지 않는다(기존 규칙 유지).
    expect(shape(effectiveFeeClaimsOf(source([laterRounded], [claim({ id: "m1", claimedAt: "2026-12-10", amount: 5_000_000 })])))).toEqual({ manual: { m1: null }, clobe: ["clobe:i4"] });
  });

  it("계산서에도 입금이 없으면 손 입력 그대로 둔다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_650_000 });
    const [c] = effectiveFeeClaimsOf(source([inv({ id: "i1" })], [manual]));
    expect(c).toMatchObject({ id: "m1", paidAmount: null, paidAt: null });
    expect(c.filledFromInvoice).toBeUndefined();
  });

  it("(다) 계산서가 없으면 손 입력 청구 660,000·입금 600,000 을 그대로 쓴다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 660_000, paidAt: "2026-11-18", paidAmount: 600_000 });
    const list = effectiveFeeClaimsOf(source([], [manual]));
    expect(list).toEqual([{ ...manual, source: "manual" }]);
  });

  it("공급가와 같은 금액으로 적은 손 입력도 같은 계산서로 본다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_500_000 });
    const list = effectiveFeeClaimsOf(source([inv({ id: "i1" })], [manual]));
    expect(shape(list)).toEqual({ manual: { m1: "i1" }, clobe: [] });
  });

  it("날짜가 31일 넘게 벌어지면 다른 건이라 둘 다 보인다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-09-01", amount: 1_650_000 });
    const list = effectiveFeeClaimsOf(source([inv({ id: "i1", reportingDate: "2026-11-16" })], [manual]));
    expect(shape(list)).toEqual({ manual: { m1: null }, clobe: ["clobe:i1"] });
    // 정확히 31일은 같은 건이다.
    const edge = claim({ id: "m2", claimedAt: "2026-10-16", amount: 1_650_000 });
    expect(shape(effectiveFeeClaimsOf(source([inv({ id: "i1", reportingDate: "2026-11-16" })], [edge])))).toEqual({
      manual: { m2: "i1" },
      clobe: [],
    });
  });

  it("손 입력 날짜가 모두 비었으면 금액만 같아도 같은 건이다", () => {
    const manual = claim({ id: "m1", amount: 1_650_000 });
    expect(shape(effectiveFeeClaimsOf(source([inv({ id: "i1" })], [manual])))).toEqual({ manual: { m1: "i1" }, clobe: [] });
  });

  it("청구일이 멀어도 입금일이 계산서 입금일과 가까우면 같은 건이다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-05-01", amount: 1_650_000, paidAt: "2026-11-21", paidAmount: 1_650_000 });
    const list = effectiveFeeClaimsOf(source([inv({ id: "i1", paidAmount: 1_650_000, paidAt: "2026-11-20" })], [manual]));
    expect(shape(list)).toEqual({ manual: { m1: "i1" }, clobe: [] });
  });

  it("금액이 다르면 같은 건이 아니다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_000_000 });
    expect(shape(effectiveFeeClaimsOf(source([inv({ id: "i1" })], [manual])))).toEqual({ manual: { m1: null }, clobe: ["clobe:i1"] });
  });

  it("손 입력 하나는 계산서 하나에만 맞는다 — 같은 금액 계산서가 둘이면 하나는 클로브 청구로 남는다", () => {
    const manual = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_650_000 });
    const list = effectiveFeeClaimsOf(
      source([inv({ id: "i1", reportingDate: "2026-11-16" }), inv({ id: "i2", reportingDate: "2026-11-18" })], [manual]),
    );
    expect(shape(list)).toEqual({ manual: { m1: "i1" }, clobe: ["clobe:i2"] });
  });

  it("여러 계산서가 맞으면 날짜가 가장 가까운 것, 같으면 총액이 맞는 것, 그래도 같으면 작성일·id 순", () => {
    // 날짜 차이가 작은 쪽(i2)이 이긴다.
    const m = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_650_000 });
    expect(shape(effectiveFeeClaimsOf(source([inv({ id: "i1", reportingDate: "2026-11-10" }), inv({ id: "i2", reportingDate: "2026-11-15" })], [m]))).manual).toEqual({ m1: "i2" });
    // 날짜 차이가 같으면 총액이 같은 쪽이 이긴다(i1 은 공급가만 같다).
    const m2 = claim({ id: "m2", claimedAt: "2026-11-16", amount: 1_500_000 });
    const byTotal = effectiveFeeClaimsOf(
      source(
        [
          inv({ id: "i1", reportingDate: "2026-11-14", totalAmount: 1_650_000, supplyValue: 1_500_000 }),
          inv({ id: "i2", reportingDate: "2026-11-18", totalAmount: 1_500_000, supplyValue: 1_363_636 }),
        ],
        [m2],
      ),
    );
    expect(shape(byTotal).manual).toEqual({ m2: "i2" });
    // 모두 같으면 작성일이 이른 것, 작성일도 같으면 id 가 앞선 것.
    const m3 = claim({ id: "m3", amount: 1_650_000 });
    expect(shape(effectiveFeeClaimsOf(source([inv({ id: "z" }), inv({ id: "a" })], [m3]))).manual).toEqual({ m3: "a" });
    expect(
      shape(effectiveFeeClaimsOf(source([inv({ id: "a", reportingDate: "2026-11-20" }), inv({ id: "z", reportingDate: "2026-11-10" })], [m3]))).manual,
    ).toEqual({ m3: "z" });
  });

  it("청구 2건·계산서 2건이 엇갈려도 맞는 쌍을 최대한 찾는다(가까운 쌍부터 붙이는 방식이 놓치는 사례)", () => {
    // m1(1,500,000) 은 i1·i2 어느 쪽과도 맞고, m2(1,650,000) 는 i1 과만 맞는다.
    // m1–i1 이 가장 가깝지만 그걸 먼저 붙이면 m2 가 짝을 잃어 같은 돈이 두 번 잡힌다.
    const m1 = claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_500_000 });
    const m2 = claim({ id: "m2", claimedAt: "2026-11-20", amount: 1_650_000 });
    const i1 = inv({ id: "i1", reportingDate: "2026-11-16", totalAmount: 1_650_000, supplyValue: 1_500_000 });
    const i2 = inv({ id: "i2", reportingDate: "2026-11-25", totalAmount: 1_500_000, supplyValue: 1_363_636 });
    const list = effectiveFeeClaimsOf(source([i1, i2], [m1, m2]));
    expect(shape(list)).toEqual({ manual: { m1: "i2", m2: "i1" }, clobe: [] });
    expect(list).toHaveLength(2);
  });

  it("입력 순서가 달라도 같은 짝이 나온다", () => {
    const claims = [
      claim({ id: "m1", claimedAt: "2026-11-16", amount: 1_500_000 }),
      claim({ id: "m2", claimedAt: "2026-11-20", amount: 1_650_000 }),
      claim({ id: "m3", amount: 1_650_000 }),
      claim({ id: "m4", claimedAt: "2026-12-01", amount: 77_000 }),
    ];
    const invoices = [
      inv({ id: "i1", reportingDate: "2026-11-16", totalAmount: 1_650_000, supplyValue: 1_500_000 }),
      inv({ id: "i2", reportingDate: "2026-11-25", totalAmount: 1_500_000, supplyValue: 1_363_636 }),
      inv({ id: "i3", reportingDate: "2026-11-16", totalAmount: 1_650_000, supplyValue: 1_500_000 }),
      inv({ id: "i4", reportingDate: "2026-11-02", totalAmount: 88_000, supplyValue: 80_000 }),
    ];
    const first = shape(effectiveFeeClaimsOf(source(invoices, claims)));
    for (const c of orders(claims)) {
      for (const i of orders(invoices)) expect(shape(effectiveFeeClaimsOf(source(i, c)))).toEqual(first);
    }
  });

  it("손 입력 줄은 저장된 순서 그대로, 클로브 줄은 작성일 순으로 뒤에 붙는다", () => {
    const list = effectiveFeeClaimsOf(
      source(
        [inv({ id: "i2", reportingDate: "2026-11-20", totalAmount: 11_000, supplyValue: 10_000 }), inv({ id: "i1", reportingDate: "2026-11-10", totalAmount: 22_000, supplyValue: 20_000 })],
        [claim({ id: "m2", claimedAt: "2026-12-01", amount: 5_000 }), claim({ id: "m1", claimedAt: "2026-10-01", amount: 6_000 })],
      ),
    );
    expect(list.map((c) => c.id)).toEqual(["m2", "m1", "clobe:i1", "clobe:i2"]);
  });

  it("같은 금액 복수 청구 중 1건만 입금됐으면 입금 계산서는 입금된 손 입력과 우선 짝지워 입금액이 2배가 되지 않는다", () => {
    // 사례 1: 같은 날 2건 청구·2건 계산서(수기·클로브 모두 1건만 입금)
    const c1 = claim({ id: "fc-1", claimedAt: "2026-11-10", amount: 1_650_000, paidAt: "2026-11-12", paidAmount: 1_650_000 });
    const c2 = claim({ id: "fc-2", claimedAt: "2026-11-10", amount: 1_650_000 });
    const iUnpaid = inv({ id: "inv-1", reportingDate: "2026-11-10", totalAmount: 1_650_000, supplyValue: 1_500_000, paidAmount: 0, paidAt: null });
    const iPaid = inv({ id: "inv-2", reportingDate: "2026-11-10", totalAmount: 1_650_000, supplyValue: 1_500_000, paidAmount: 1_650_000, paidAt: "2026-11-12" });
    const case1 = effectiveFeeClaimsOf(source([iUnpaid, iPaid], [c1, c2]));
    expect(shape(case1)).toEqual({ manual: { "fc-1": "inv-2", "fc-2": "inv-1" }, clobe: [] });
    expect(case1.reduce((sum, c) => sum + (c.paidAmount ?? 0), 0)).toBe(1_650_000);
    expect(case1.find((c) => c.id === "fc-2")?.paidAmount).toBeNull();

    // 사례 2: 미입금 청구(11/10) + 입금 청구(11/11) + 입금 계산서 1건(11/10) — 날짜가 1일 멀어도 입금된 청구와 맞는다.
    const mUnpaid = claim({ id: "fc-1", claimedAt: "2026-11-10", amount: 1_650_000 });
    const mPaid = claim({ id: "fc-2", claimedAt: "2026-11-11", amount: 1_650_000, paidAt: "2026-11-13", paidAmount: 1_650_000 });
    const case2 = effectiveFeeClaimsOf(source([iPaid], [mUnpaid, mPaid]));
    expect(shape(case2)).toEqual({ manual: { "fc-1": null, "fc-2": "inv-2" }, clobe: [] });
    expect(case2.reduce((sum, c) => sum + (c.paidAmount ?? 0), 0)).toBe(1_650_000);
    expect(case2.find((c) => c.id === "fc-1")?.paidAmount).toBeNull();
  });

  it("금액 미상 일부 입금 청구는 정확 금액 청구를 절대 이기지 않고, 미완납 계산서와 미청구 성과 몫을 지킨다", () => {
    const outA = { id: "a", kind: "fund", stage: "received", receivedAt: "2026-12-01", needsReview: false };
    const outB = { id: "b", kind: "fund", stage: "received", receivedAt: "2026-12-01", needsReview: false };
    const c1 = claim({
      id: "c1",
      outcomeId: "a",
      claimedAt: "2026-12-11",
      amount: null,
      paidAt: "2026-12-11",
      paidAmount: 400_000,
      savedAt: "2026-12-10T01:00:00.000Z",
    });
    const invB = inv({
      id: "i-b",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: 5_000_000,
      totalAmount: 5_500_000,
      paidAmount: 5_500_000,
      paidAt: "2026-12-15",
      firstSeenAt: "2026-12-12T00:00:00.000Z",
    });
    const invAUnpaid = inv({
      id: "i-a",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: 1_000_000,
      totalAmount: 1_100_000,
      paidAmount: 0,
      paidAt: null,
      firstSeenAt: "2026-12-12T00:00:00.000Z",
    });

    // 사례 A-1: c2(정확 금액 550만, 기입금, 날짜 1일 차이) vs c1(금액 미상 40만, 날짜 0일 차이) → c2 가 무조건 i-b 를 차지한다.
    const c2Paid = claim({
      id: "c2",
      outcomeId: "b",
      claimedAt: "2026-12-10",
      amount: 5_500_000,
      paidAt: "2026-12-10",
      paidAmount: 5_500_000,
      savedAt: "2026-12-10T01:00:00.000Z",
    });
    const resA1 = effectiveFeeClaimsOf({ ...source([invB], [c1, c2Paid]), outcomes: [outA, outB] });
    expect(shape(resA1)).toEqual({ manual: { c1: null, c2: "i-b" }, clobe: [] });
    expect(resA1.reduce((sum, c) => sum + (c.paidAmount ?? 0), 0)).toBe(5_900_000);

    // 사례 A-2: c2 가 아직 미입금이어도 c1 이 i-b 를 가로채지 못한다.
    const c2Unpaid = claim({
      id: "c2",
      outcomeId: "b",
      claimedAt: "2026-12-11",
      amount: 5_500_000,
      savedAt: "2026-12-10T01:00:00.000Z",
    });
    const resA2 = effectiveFeeClaimsOf({ ...source([invB], [c1, c2Unpaid]), outcomes: [outA, outB] });
    expect(shape(resA2)).toEqual({ manual: { c1: null, c2: "i-b" }, clobe: [] });
    expect(resA2.reduce((sum, c) => sum + (c.paidAmount ?? 0), 0)).toBe(5_900_000);

    // 사례 B 본론: A 미입금 계산서 i-a 와 B 완납 계산서 i-b 가 함께 들어오면 c1 은 미완납 i-a 와 짝지어지고 i-b 는 남는다.
    const resB1 = effectiveFeeClaimsOf({ ...source([invAUnpaid, invB], [c1]), outcomes: [outA, outB] });
    expect(shape(resB1)).toEqual({ manual: { c1: "i-a" }, clobe: ["clobe:i-b"] });
    expect(resB1.reduce((sum, c) => sum + (c.paidAmount ?? 0), 0)).toBe(5_900_000);

    // 사례 B 괄호: i-a 없이 미청구 성과 B 와 i-b(550만 완납)만 있으면 c1 이 i-b 를 가로채지 않고 590만 원이 모두 보존된다.
    const resB2 = effectiveFeeClaimsOf({ ...source([invB], [c1]), outcomes: [outA, outB] });
    expect(shape(resB2)).toEqual({ manual: { c1: null }, clobe: ["clobe:i-b"] });
    expect(resB2.reduce((sum, c) => sum + (c.paidAmount ?? 0), 0)).toBe(5_900_000);

    // 5차 [P1 #1]: 성과 B 에 금액 없이 청구한 미입금 줄 c2 가 있으면 b 의 계산서 몫을 예약해 c1 이 i-b(완납/미입금)를 가로채지 못한다.
    const c2Blank = claim({
      id: "c2",
      outcomeId: "b",
      claimedAt: "2026-12-11",
      amount: null,
      paidAt: null,
      paidAmount: null,
      savedAt: "2026-12-11T01:00:00.000Z",
    });
    for (const invBCase of [invB, { ...invB, paidAmount: 0, paidAt: null }]) {
      const resBlank = effectiveFeeClaimsOf({ ...source([invBCase], [c1, c2Blank]), outcomes: [outA, outB] });
      expect(shape(resBlank)).toEqual({ manual: { c1: null, c2: null }, clobe: ["clobe:i-b"] });
      expect(resBlank.reduce((sum, c) => sum + (c.paidAmount ?? 0), 0)).toBe(400_000 + invBCase.paidAmount);
    }

    // 5차 [P1 #2] 재현 A: outcomeId 없는 기존 수기 청구(c-old ↔ inv-old)가 선행 성과(o-old)를 커버하면 새 성과(o-new)의 c-new ↔ inv-new 가 정상 합쳐진다.
    const outOld = { id: "old", kind: "fund", stage: "received", amount: 50_000_000, receivedAt: "2026-09-01", needsReview: false };
    const outNew = { id: "new", kind: "fund", stage: "received", amount: 30_000_000, receivedAt: "2026-12-01", needsReview: false };
    const cOld = claim({ id: "c-old", claimedAt: "2026-09-10", amount: 1_650_000, paidAt: "2026-09-12", paidAmount: 1_650_000 });
    const invOld = inv({
      id: "inv-old",
      reportingDate: "2026-09-10",
      supplyValue: 1_500_000,
      totalAmount: 1_650_000,
      paidAmount: 1_650_000,
      paidAt: "2026-09-12",
    });
    const cNew = claim({
      id: "c-new",
      outcomeId: "new",
      claimedAt: "2026-12-10",
      amount: null,
      paidAt: "2026-12-10",
      paidAmount: 400_000,
      savedAt: "2026-12-10T01:00:00.000Z",
    });
    for (const [invPaid, expectedPaid] of [
      [0, 400_000],
      [300_000, 400_000],
      [700_000, 700_000],
      [1_100_000, 1_100_000],
    ] as const) {
      const invNew = inv({
        id: "inv-new",
        reportingDate: "2026-12-11",
        issueDate: "2026-12-11",
        supplyValue: 1_000_000,
        totalAmount: 1_100_000,
        paidAmount: invPaid,
        paidAt: invPaid > 0 ? "2026-12-15" : null,
        firstSeenAt: "2026-12-12T00:00:00.000Z",
      });
      const resMulti = effectiveFeeClaimsOf({ ...source([invOld, invNew], [cOld, cNew]), outcomes: [outOld, outNew] });
      expect(shape(resMulti)).toEqual({ manual: { "c-old": "inv-old", "c-new": "inv-new" }, clobe: [] });
      expect(resMulti.reduce((sum, c) => sum + (c.paidAmount ?? 0), 0)).toBe(1_650_000 + expectedPaid);
    }

    // 5차 [P1 #4]: 금액 미상 청구에 계산서가 합쳐지면 amount 에 계산서 총액이 채워져 대시보드 sumClaims·feeState 가 「청구 전」으로 역전되지 않는다.
    for (const invPaid of [0, 400_000, 700_000]) {
      const iFee = inv({
        id: "i-fee",
        reportingDate: "2026-12-11",
        issueDate: "2026-12-11",
        supplyValue: 1_500_000,
        totalAmount: 1_650_000,
        paidAmount: invPaid,
        paidAt: invPaid > 0 ? "2026-12-15" : null,
        firstSeenAt: "2026-12-12T00:00:00.000Z",
      });
      const list = effectiveFeeClaimsOf({ ...source([iFee], [c1]), outcomes: [outA] });
      expect(list).toHaveLength(1);
      expect(list[0]!.amount).toBe(1_650_000);
      expect(sumClaims(list)).toMatchObject({ claimed: 1_650_000, paid: Math.max(400_000, invPaid) });
      expect(feeState(1_500_000, list, 0, false)?.label).toBe("청구함");
    }

    // 6차 [P1 #1] 경로 A: 정산 완료 선행 성과(o-old)의 과거 미매칭 계산서(inv-old)가 남아 있어도 부적격 계산서로 걸러져 c1 이 i-b 를 가로채지 못한다.
    const oOldSettled = { id: "o-old", kind: "fund", stage: "received", amount: 50_000_000, receivedAt: "2026-05-01", needsReview: false };
    const invOldUnmatched = inv({
      id: "inv-old",
      reportingDate: "2026-05-15",
      supplyValue: 5_000_000,
      totalAmount: 5_500_000,
      paidAmount: 5_500_000,
      paidAt: "2026-05-20",
      firstSeenAt: "2026-05-16T00:00:00.000Z",
    });
    for (const invBCase of [invB, { ...invB, paidAmount: 0, paidAt: null }]) {
      const resPathA = effectiveFeeClaimsOf({
        contractDate: "2026-04-01",
        feeInvoices: [invOldUnmatched, invBCase],
        terms: { feeClaims: [c1] },
        outcomes: [oOldSettled, outA, outB],
        settledOutcomeIds: new Set(["o-old"]),
      });
      expect(shape(resPathA)).toEqual({ manual: { c1: null }, clobe: ["clobe:i-b", "clobe:inv-old"] });
    }

    // 6차 [P1 #1] 경로 B: settledIds 의 o-old 와 outcomeId 없는 c-old 가 함께 있어도 이중 차감되지 않아 c1 이 i-b 를 가로채지 못한다.
    const cOldSameSettled = claim({
      id: "c-old",
      claimedAt: "2026-05-15",
      amount: 5_500_000,
      paidAt: "2026-05-20",
      paidAmount: 5_500_000,
    });
    for (const invBCase of [invB, { ...invB, paidAmount: 0, paidAt: null }]) {
      const resPathB = effectiveFeeClaimsOf({
        contractDate: "2026-04-01",
        feeInvoices: [invOldUnmatched, invBCase],
        terms: { feeClaims: [cOldSameSettled, c1] },
        outcomes: [oOldSettled, outA, outB],
        settledOutcomeIds: new Set(["o-old"]),
      });
      expect(shape(resPathB)).toEqual({ manual: { "c-old": "inv-old", c1: null }, clobe: ["clobe:i-b"] });
    }

    // 6차 [P1 #2]: 금액 확정 실패 청구·과거 정산 완납 청구가 있어도 새 성과 c2(40만) ↔ inv-2(110만) Pass 3 매칭이 막히지 않는다.
    const o1 = { id: "o1", kind: "fund", stage: "received", amount: 50_000_000, receivedAt: "2026-05-01", needsReview: false };
    const o2 = { id: "o2", kind: "fund", stage: "received", amount: 10_000_000, receivedAt: "2026-12-01", needsReview: false };
    const c2Part = claim({
      id: "c2",
      outcomeId: "o2",
      claimedAt: "2026-12-10",
      amount: null,
      paidAt: "2026-12-10",
      paidAmount: 400_000,
      savedAt: "2026-12-10T01:00:00.000Z",
    });
    const inv2 = inv({
      id: "inv-2",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: 1_000_000,
      totalAmount: 1_100_000,
      paidAmount: 700_000,
      paidAt: "2026-12-15",
      firstSeenAt: "2026-12-12T00:00:00.000Z",
    });
    for (const c1Other of [
      claim({ id: "c1", outcomeId: "o1", claimedAt: "2026-05-10", amount: 5_000_000, paidAt: "2026-05-15", paidAmount: 5_000_000, savedAt: "2026-05-10T01:00:00.000Z" }),
      claim({ id: "c1", outcomeId: "o1", claimedAt: null, amount: null, paidAt: "2026-09-12", paidAmount: null, savedAt: "2026-09-12T01:00:00.000Z" }),
      claim({ id: "c1", outcomeId: "o1", claimedAt: "2026-12-10", amount: 5_000_000, paidAt: null, paidAmount: null, savedAt: "2026-12-10T01:00:00.000Z" }),
    ]) {
      const resOther = effectiveFeeClaimsOf({
        contractDate: "2026-04-01",
        feeInvoices: [inv2],
        terms: { feeClaims: [c1Other, c2Part] },
        outcomes: [o1, o2],
      });
      expect(shape(resOther)).toEqual({ manual: { c1: null, c2: "inv-2" }, clobe: [] });
      expect(resOther.find((x) => x.id === "c2")?.paidAmount).toBe(700_000);
    }

    // 6차 [P1 #3]: outcomeId 없는 LaborSettlement(receivedAt|amount 일치, feePaidAt 있음)가 정산 완료된 grant 성과를 제외해 c2 ↔ inv-2 가 정상 합쳐진다.
    const oLabor = { id: "o-labor", kind: "grant", stage: "received", amount: 10_000_000, receivedAt: "2026-09-01", needsReview: false };
    const resLabor = effectiveFeeClaimsOf({
      contractDate: "2026-04-01",
      feeInvoices: [inv2],
      terms: { feeClaims: [c2Part] },
      outcomes: [oLabor, o2],
      laborSettlements: [{ amount: 10_000_000, receivedAt: "2026-09-01", feePaidAt: "2026-09-15" }],
    });
    expect(shape(resLabor)).toEqual({ manual: { c2: "inv-2" }, clobe: [] });
    expect(resLabor[0]!.paidAmount).toBe(700_000);

    // 7차 [P1 #1]: 클로브 단독 청구된 선행 성과(o-old ↔ inv-old)가 미청구 몫을 소비해 새 성과 c2 ↔ inv-2 가 정상 합쳐진다.
    const resSoloOld = effectiveFeeClaimsOf({
      contractDate: "2026-04-01",
      feeInvoices: [invOldUnmatched, inv2],
      terms: { feeClaims: [c2Part] },
      outcomes: [oOldSettled, o2],
    });
    expect(shape(resSoloOld)).toEqual({ manual: { c2: "inv-2" }, clobe: ["clobe:inv-old"] });
    expect(resSoloOld.reduce((sum, x) => sum + (x.paidAmount ?? 0), 0)).toBe(5_500_000 + 700_000);

    // 7차 [P1 #2]: 5월 정산 완료 성과(o-old)가 12월 익명 수기 청구(c-b ↔ inv-b)를 가로채지 않아 o-b 가 커버되고 c2 ↔ inv-2 가 정상 합쳐진다.
    const cBAnon = claim({ id: "c-b", claimedAt: "2026-12-10", amount: 1_650_000, paidAt: "2026-12-12", paidAmount: 1_650_000 });
    const invBAnon = inv({
      id: "inv-b",
      reportingDate: "2026-12-10",
      supplyValue: 1_500_000,
      totalAmount: 1_650_000,
      paidAmount: 1_650_000,
      paidAt: "2026-12-12",
    });
    const resNoStealOld = effectiveFeeClaimsOf({
      contractDate: "2026-04-01",
      feeInvoices: [invBAnon, inv2],
      terms: { feeClaims: [cBAnon, c2Part] },
      outcomes: [oOldSettled, outB, o2],
      settledOutcomeIds: new Set(["o-old"]),
    });
    expect(shape(resNoStealOld)).toEqual({ manual: { "c-b": "inv-b", c2: "inv-2" }, clobe: [] });

    // 7차 [P1 #3]: 다건 unknownPartial 공존 시 12월 미청구 o3 가 5월 완납 계산서 inv-1 을 소비해 c1 ↔ inv-1 짝을 깨지 않는다.
    const oMay = { id: "o1", kind: "fund", stage: "received", amount: 50_000_000, receivedAt: "2026-05-01", needsReview: false };
    const oDec2 = { id: "o2", kind: "fund", stage: "received", amount: 50_000_000, receivedAt: "2026-12-01", needsReview: false };
    const oDec3 = { id: "o3", kind: "fund", stage: "received", amount: 50_000_000, receivedAt: "2026-12-01", needsReview: false };
    const cMay = claim({
      id: "c1",
      outcomeId: "o1",
      claimedAt: "2026-05-10",
      amount: null,
      paidAt: "2026-05-10",
      paidAmount: 400_000,
      savedAt: "2026-05-10T01:00:00.000Z",
    });
    const invMay = inv({
      id: "inv-1",
      reportingDate: "2026-05-11",
      issueDate: "2026-05-11",
      supplyValue: 1_000_000,
      totalAmount: 1_100_000,
      paidAmount: 1_100_000,
      paidAt: "2026-05-20",
      firstSeenAt: "2026-05-12T00:00:00.000Z",
    });
    const invDec3 = inv({
      id: "inv-3",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: 5_000_000,
      totalAmount: 5_500_000,
      paidAmount: 0,
      paidAt: null,
      firstSeenAt: "2026-12-12T00:00:00.000Z",
    });
    const resMultiPartial = effectiveFeeClaimsOf({
      contractDate: "2026-04-01",
      feeInvoices: [invMay, invDec3],
      terms: { feeClaims: [cMay, c2Part] },
      outcomes: [oMay, oDec2, oDec3],
    });
    expect(shape(resMultiPartial)).toEqual({ manual: { c1: "inv-1", c2: null }, clobe: ["clobe:inv-3"] });
    expect(resMultiPartial.reduce((sum, x) => sum + (x.paidAmount ?? 0), 0)).toBe(1_500_000);

    // 7차 [P1 #4]: 금액 미상 입금일만 저장된 타 성과 청구 및 정산 일부 입금 타 성과 청구가 i-b 를 지켜 c1 가로채기를 막는다.
    for (const c2Other of [
      claim({ id: "c2", outcomeId: "b", claimedAt: "2026-12-11", amount: null, paidAt: "2026-12-12", paidAmount: null, savedAt: "2026-12-11T01:00:00.000Z" }),
      claim({ id: "c2", outcomeId: "b", claimedAt: null, amount: null, paidAt: "2026-12-12", paidAmount: null, savedAt: "2026-12-11T01:00:00.000Z" }),
      claim({ id: "c2", outcomeId: "b", claimedAt: null, amount: 5_000_000, paidAt: "2026-12-10", paidAmount: 1_000_000, savedAt: "2026-12-10T01:00:00.000Z" }),
    ]) {
      const resProtect = effectiveFeeClaimsOf({
        contractDate: "2026-04-01",
        feeInvoices: [invB],
        terms: { feeClaims: [c1, c2Other] },
        outcomes: [outA, outB],
      });
      expect(shape(resProtect)).toEqual({ manual: { c1: null, c2: null }, clobe: ["clobe:i-b"] });
    }

    // 7차 [P1 #5]: 성과 탭 미등록 미수금 고용지원금 정산(unmatchedLabor)이 i-labor 를 지켜 c1 가로채기를 막는다.
    const iLabor = inv({
      id: "i-labor",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: 3_000_000,
      totalAmount: 3_300_000,
      paidAmount: 3_300_000,
      paidAt: "2026-12-15",
      firstSeenAt: "2026-12-12T00:00:00.000Z",
    });
    const resUnmatchedLabor = effectiveFeeClaimsOf({
      contractDate: "2026-04-01",
      feeInvoices: [iLabor],
      terms: { feeClaims: [c1] },
      outcomes: [outA],
      laborSettlements: [{ amount: 10_000_000, receivedAt: "2026-12-01", feePaidAt: null }],
    });
    expect(shape(resUnmatchedLabor)).toEqual({ manual: { c1: null }, clobe: ["clobe:i-labor"] });
    expect(resUnmatchedLabor.reduce((sum, x) => sum + (x.paidAmount ?? 0), 0)).toBe(3_700_000);

    // 7차 [P2]: outcomeId 없는 legacySettlements 정산 완료 차수도 receivedAt|amount 로 선행 fund 성과를 제외해 c2 ↔ inv-2 를 합친다.
    const resLegacyUnlinked = effectiveFeeClaimsOf({
      contractDate: "2026-04-01",
      feeInvoices: [inv2],
      terms: { feeClaims: [c2Part] },
      outcomes: [oOldSettled, o2],
      legacySettlements: [{ amount: 50_000_000, receivedAt: "2026-05-01", feePaidAt: "2026-05-20" }],
    });
    expect(shape(resLegacyUnlinked)).toEqual({ manual: { c2: "inv-2" }, clobe: [] });
  });
});

describe("missingOutcomeInvoices — 계산서만 있고 성과 기록이 없는 고객", () => {
  type Missing = Parameters<typeof missingOutcomeInvoices>[0];
  const received = (over: Partial<OutcomeDto> = {}): OutcomeDto =>
    ({ id: "o1", stage: "received", needsReview: false, kind: "fund", amount: 50_000_000, receivedAt: "2026-11-09", ...over }) as OutcomeDto;
  const base = (over: Partial<Missing> = {}): Missing => ({
    contractDate: "2026-08-06",
    feeInvoices: [inv({ id: "i1" })],
    outcomes: [],
    laborSettlements: [],
    refundRecorded: false,
    legacyRefunds: [],
    terms: { refundRequests: [] },
    ...over,
  });

  it("(사) 계산서만 있고 성과가 하나도 없으면 그 계산서 목록을 돌려준다", () => {
    expect(missingOutcomeInvoices(base()).map((i) => i.id)).toEqual(["i1"]);
  });

  it("받은 성과 줄이 있으면 빈 목록이다", () => {
    expect(missingOutcomeInvoices(base({ outcomes: [received()] }))).toEqual([]);
  });

  it("확인 필요로 표시된 받은 줄도 성과 기록으로 센다", () => {
    expect(missingOutcomeInvoices(base({ outcomes: [received({ needsReview: true })] }))).toEqual([]);
  });

  it("신청·선정 단계 줄만 있으면 받은 성과가 아니라서 알린다", () => {
    expect(missingOutcomeInvoices(base({ outcomes: [received({ stage: "applied", receivedAt: null })] })).map((i) => i.id)).toEqual(["i1"]);
  });

  it("고용지원금 수령 정산이 있으면 빈 목록이다", () => {
    const labor = { tierId: "l1", label: "1차 정산", amount: 9_162_000, receivedAt: "2026-10-22", successFee: null, feePaidAt: null, note: "" };
    expect(missingOutcomeInvoices(base({ laborSettlements: [labor] }))).toEqual([]);
    // 수령일이 없는 정산 차수는 받은 것이 아니다.
    expect(missingOutcomeInvoices(base({ laborSettlements: [{ ...labor, receivedAt: null }] })).map((i) => i.id)).toEqual(["i1"]);
  });

  it("환불 완료면 빈 목록이다(진행상태·환불정보·환불 요청 「환불함」)", () => {
    expect(missingOutcomeInvoices(base({ refundRecorded: true }))).toEqual([]);
    expect(missingOutcomeInvoices(base({ legacyRefunds: [{ entryId: "e", refundedAt: "2026-11-30", amount: 1 }] }))).toEqual([]);
    const refunded = { id: "r", requestedAt: null, channel: "", memo: "", result: "refunded" as const, decidedAt: null };
    expect(missingOutcomeInvoices(base({ terms: { refundRequests: [refunded] } }))).toEqual([]);
    // 「환불 안 함」은 환불 완료가 아니다.
    expect(missingOutcomeInvoices(base({ terms: { refundRequests: [{ ...refunded, result: "not-refunded" }] } })).map((i) => i.id)).toEqual(["i1"]);
  });

  it("취소로 지워졌거나 계약일 앞선 계산서뿐이면 알리지 않는다", () => {
    expect(missingOutcomeInvoices(base({ feeInvoices: [inv({ id: "i1", reportingDate: "2026-08-05" })] }))).toEqual([]);
    const cancelled = [inv({ id: "a" }), inv({ id: "b", totalAmount: -1_650_000, supplyValue: -1_500_000, reportingDate: "2026-11-20" })];
    expect(missingOutcomeInvoices(base({ feeInvoices: cancelled }))).toEqual([]);
  });

  it("계산서가 없으면 빈 목록이다", () => {
    expect(missingOutcomeInvoices(base({ feeInvoices: [] }))).toEqual([]);
  });
});
