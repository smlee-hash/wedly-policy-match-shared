import { describe, expect, it } from "vitest";
import { scaleFactOf } from "./company-scale";

const EOK = 100_000_000;
const NOW = new Date("2027-01-01T00:00:00+09:00");
const at = (name: string, eok: number) => scaleFactOf(name, { lastYearRevenueKrw: eok * EOK }, NOW);

describe("scaleFactOf — 2025-09-01 에 오른 매출 기준", () => {
  it("소기업은 업종별 15억~140억이라 그 사이는 모른다", () => {
    expect([15, 15.1, 140, 140.1].map((n) => at("소기업", n))).toEqual(["yes", "unknown", "unknown", "no"]);
  });

  it("중소기업은 업종별 400억~1,800억이라 그 사이는 모른다", () => {
    expect([400, 400.1, 1800, 1800.1].map((n) => at("중소기업", n))).toEqual(["yes", "unknown", "unknown", "no"]);
  });
});
