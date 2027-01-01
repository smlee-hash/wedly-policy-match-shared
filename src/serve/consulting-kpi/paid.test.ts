import { describe, expect, it } from "vitest";
import { paidOf } from "./paid";

const PAID = { month: "2026-12", amount: 3_300_000, undated: 0 };

describe("paidOf", () => {
  it("달·금액·날짜 모르는 금액만 골라 돌려준다", () => {
    expect(paidOf({ risk: { n: 1, d: 2 }, paid: { ...PAID, memo: "버릴 값" } })).toEqual(PAID);
  });

  it("전사 줄의 소속별 합계는 두 소속이 모두 온전할 때만 읽는다", () => {
    const sides = { wedly: { amount: 2_000_000, undated: 0 }, external: { amount: 1_300_000, undated: 5 } };
    expect(paidOf({ paid: { ...PAID, sides } })).toEqual({ ...PAID, sides });
    expect(paidOf({ paid: { ...PAID, sides: { wedly: sides.wedly } } })).toEqual(PAID);
    expect(paidOf({ paid: { ...PAID, sides: { ...sides, external: { amount: -1, undated: 0 } } } })).toEqual(PAID);
  });

  it("받은 돈이 없는 줄은 0원이다", () => {
    expect(paidOf({ paid: { ...PAID, amount: 0 } })).toEqual({ ...PAID, amount: 0 });
  });

  it.each([
    ["아직 모으지 않은 줄", {}],
    ["빈 칸", null],
    ["칸이 없음", undefined],
    ["글자", "2026-12"],
    ["달이 없음", { paid: { amount: 1, undated: 0 } }],
    ["달 모양이 다름", { paid: { ...PAID, month: "2026-12-01" } }],
    ["금액이 글자", { paid: { ...PAID, amount: "3300000" } }],
    ["금액이 음수", { paid: { ...PAID, amount: -1 } }],
    ["날짜 모르는 금액이 없음", { paid: { month: "2026-12", amount: 1 } }],
  ])("%s 이면 0원이 아니라 모른다고 한다", (_name, daily) => {
    expect(paidOf(daily)).toBeNull();
  });
});
