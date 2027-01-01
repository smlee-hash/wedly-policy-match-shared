/** 할 일에 걸린 돈의 셈(NO.1092). */
import { describe, expect, it } from "vitest";
import { customerFacts } from "./every-state.fixture";
import { dutyMoneyOf, reckonedFee, successFeeOf, tierFeeOf, type DutyMoney } from "./fee-money";
import type { DutyLine } from "./types";

const fund = { kind: "fund", amount: 50_000_000 };
const rates = (over: Record<string, unknown> = {}) => ({ policy: 5, grant: 10, ...over });

describe("정산 차수에 적힌 값", () => {
  const tier = (over: Record<string, unknown>) => ({ id: "t1", 총액: "50,000,000", 수령일: "2026-12-10", ...over });

  it.each([
    ["3", 3],
    ["3.5%", 3.5],
    [10, 10],
    ["0", null],
    ["", null],
    [undefined, null],
    ["101", null],
    ["협의", null],
  ])("비율 칸 %j → %j", (typed, rate) => {
    expect(tierFeeOf(tier({ 성공보수_수수료율: typed })).rate).toBe(rate);
  });

  it("매출이 없으면 성공보수 총액을 본다", () => {
    expect(tierFeeOf(tier({ 매출: "2,500,000", 성공보수총액: "2,750,000" })).fee).toBe(2_500_000);
    expect(tierFeeOf(tier({ 매출: "", 성공보수총액: "2,750,000" })).fee).toBe(2_750_000);
    expect(tierFeeOf(tier({})).fee).toBeNull();
  });

  it("금액도 수령일도 없는 차수는 모르는 것이다", () => {
    expect(tierFeeOf({ id: "t1", 성공보수_수수료율: "3", 매출: "100" })).toEqual({ rate: null, fee: null });
  });

  it("매출 칸이 비어 있으면 총액과 요율로 차수의 성공보수를 계산한다", () => {
    expect(reckonedFee(100_000_000, { rate: 3, fee: null })).toBe(3_000_000);
    expect(reckonedFee(100_000_000, { rate: 3, fee: 2_800_000 })).toBe(2_800_000);
    expect(reckonedFee(100_000_000, { rate: null, fee: null })).toBeNull();
    expect(reckonedFee(null, { rate: 3, fee: null })).toBeNull();
  });
});

describe("받을 성공보수", () => {
  it("약속한 비율로 세고 원 단위로 반올림한다", () => {
    expect(successFeeOf(fund, rates())).toEqual({ rate: 5, fee: 2_500_000 });
    expect(successFeeOf({ kind: "grant", amount: 12_345_678 }, rates({ grant: 3.3 }))).toEqual({ rate: 3.3, fee: 407_407 });
  });

  it("정산 차수에 적힌 값이 먼저다", () => {
    expect(successFeeOf(fund, rates(), { rate: 3, fee: null })).toEqual({ rate: 3, fee: 1_500_000 });
    expect(successFeeOf(fund, rates(), { rate: null, fee: 2_000_000 })).toEqual({ rate: 5, fee: 2_000_000 });
    expect(successFeeOf(fund, null, { rate: null, fee: 2_000_000 })).toEqual({ rate: null, fee: 2_000_000 });
  });

  it("지원금을 모르면 비율만 안다", () => {
    expect(successFeeOf({ kind: "fund", amount: null }, rates())).toEqual({ rate: 5, fee: null });
  });

  it("받지 않기로 한 0% 는 0원이다", () => {
    expect(successFeeOf(fund, rates({ policy: 0 }))).toEqual({ rate: 0, fee: 0 });
  });

  it.each([null, undefined, {}, [], "5", { policy: "5" }, { policy: Number.NaN }, { policy: -1 }, { policy: 101 }, { grant: 10 }])(
    "약속한 비율을 모르면(%j) 어림하지 않는다",
    (saved) => {
      expect(successFeeOf(fund, saved)).toEqual({ rate: null, fee: null });
    },
  );

  it.each(["cert", "other", "모르는 종류"])("성공보수가 없는 종류(%s)는 비율이 없다", (kind) => {
    expect(successFeeOf({ kind, amount: 1_000_000 }, rates())).toEqual({ rate: null, fee: null });
  });
});

describe("할 일 한 줄에 걸린 돈", () => {
  const money = (grant: number): DutyMoney => ({ grant, rate: null, fee: null, paid: null });
  const facts = customerFacts({
    outcomes: [{ id: "x1", money: money(1) }, { id: "x2" }] as never,
    claims: [{ id: "c1", money: money(2) }, { id: "settle:x1", money: money(3) }] as never,
  });
  const of = (kind: string, ref: DutyLine["ref"]) => dutyMoneyOf({ line: { kind, ref } as DutyLine, facts });

  it.each<[string, DutyLine["ref"], number | null]>([
    ["received", { kind: "outcome", id: "x1" }, 1],
    ["invoice", { kind: "outcome", id: "x1" }, 1],
    ["paid", { kind: "claim", id: "c1" }, 2],
    // 정산에 이어진 성과의 입금은 청구 줄이 아직 없어 성과를 가리킨다.
    ["paid", { kind: "outcome", id: "x1" }, 3],
    ["received", { kind: "outcome", id: "x2" }, null],
    ["received", { kind: "outcome", id: "없음" }, null],
    ["paid", null, null],
    ["contract", { kind: "outcome", id: "x1" }, null],
  ])("%s %j → %j", (kind, ref, grant) => {
    expect(of(kind, ref)).toEqual(grant === null ? null : money(grant));
  });
});
