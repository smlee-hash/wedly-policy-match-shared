// ERP 원본(auto-sojt.ts toDateKey · ensure-default.ts toTierArray)을 옮긴 두 함수. 두 판이 같은지는 ERP value-parse-parity 시험이 본다.
import { describe, expect, it } from "vitest";
import { toDateKey, toTierArray } from "./value-parse";

describe("toDateKey", () => {
  it.each([
    ["2026-03-01", "2026-03-01"],
    [" 2026-03-01T09:00:00+09:00 ", "2026-03-01"],
    ["2026-13-45", null],
    ["2026-02-30", null],
    ["26.3.1", null],
    ["", null],
    [null, null],
    [20260301, null],
  ])("%s → %s", (input, expected) => {
    expect(toDateKey(input)).toBe(expected);
  });
});

describe("toTierArray", () => {
  const tier = { id: "t1", amount: 100 };
  it.each([
    ["배열", [tier], [tier]],
    ["글자 배열", JSON.stringify([tier]), [tier]],
    ["{ fields, tiers }", { fields: {}, tiers: [tier] }, [tier]],
    ["tiers 가 글자", { tiers: JSON.stringify([tier]) }, [tier]],
    ["tiers 가 이상한 값", { tiers: 3 }, []],
    ["한 줄짜리 객체", tier, [tier]],
    ["깨진 글자", "[{", []],
    ["빈 글자", "  ", []],
    ["없음", null, []],
    ["숫자", 7, []],
  ])("%s", (_name, input, expected) => {
    expect(toTierArray(input)).toEqual(expected);
  });
});
