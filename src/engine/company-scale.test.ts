import { describe, expect, it } from "vitest";
import type { BusinessProfile } from "./match-engine";
import { SCALE_NAME_FIELDS, scaleBasisOf, scaleFactOf, type ScaleField } from "./company-scale";

const NOW = new Date("2027-01-01T00:00:00Z");

/** 칸마다 판정이 갈릴 만한 값들 — 「모름」도 넣는다. */
const SAMPLES: Record<ScaleField, Partial<BusinessProfile>[]> = {
  employees: [undefined, 3, 7, 50, 500].map((employeeCount) => ({ employeeCount })),
  revenue: [undefined, 300_000_000, 5_000_000_000, 20_000_000_000, 200_000_000_000].map((lastYearRevenueKrw) => ({ lastYearRevenueKrw })),
  industry: [undefined, "도소매업", "금속 제조업"].map((industry) => ({ industry })),
  founded: [undefined, "2010-01-01", "2024-01-01"].map((foundedDate) => ({ foundedDate })),
  corp: [undefined, "111-81-11111", "111-22-11111"].map((bizno) => ({ bizno })),
};
const FIELDS = Object.keys(SAMPLES) as ScaleField[];

function everyProfile(): BusinessProfile[] {
  return FIELDS.reduce<BusinessProfile[]>((acc, f) => acc.flatMap((p) => SAMPLES[f].map((s) => ({ ...p, ...s }))), [{}]);
}

describe("규모 이름마다 판정이 보는 칸(SCALE_NAME_FIELDS)", () => {
  const profiles = everyProfile();

  it("적어 둔 칸이 scaleFactOf 가 실제로 보는 칸과 같다 — 한쪽만 고치면 화면이 엉뚱한 값을 보인다", () => {
    for (const [name, fields] of Object.entries(SCALE_NAME_FIELDS)) {
      const used = FIELDS.filter((f) => profiles.some((p) =>
        SAMPLES[f].some((s) => scaleFactOf(name, { ...p, ...s }, NOW) !== scaleFactOf(name, p, NOW))));
      expect([name, [...used].sort()]).toEqual([name, [...fields].sort()]);
    }
  });

  it("규모 판정이 모르는 이름은 표에도 없다", () => {
    for (const name of ["여성기업", "사회적기업", "대학교"]) {
      expect(scaleFactOf(name, { employeeCount: 3 }, NOW)).toBeNull();
      expect(scaleBasisOf([name], { employeeCount: 3 }, NOW)).toEqual([]);
    }
  });
});

describe("판정의 근거가 된 칸(scaleBasisOf)", () => {
  const p: BusinessProfile = { employeeCount: 3, lastYearRevenueKrw: 300_000_000, foundedDate: "2024-01-01", industry: "도소매업" };

  it("해당하는 이름이 있으면 그 이름이 본 칸만, 없으면 모든 이름이 본 칸이다", () => {
    expect(scaleBasisOf(["중견기업", "창업기업"], p, NOW)).toEqual(["founded"]);
    expect(scaleBasisOf(["중견기업", "예비창업자"], p, NOW)).toEqual(["revenue", "founded"]);
    expect(scaleBasisOf(["소기업(소상공인)"], p, NOW)).toEqual(["employees", "revenue", "industry"]);
  });
});

const EOK = 100_000_000;
const at = (name: string, eok: number) => scaleFactOf(name, { lastYearRevenueKrw: eok * EOK }, NOW);

describe("scaleFactOf — 2025-09-01 에 오른 매출 기준", () => {
  it("소기업은 업종별 15억~140억이라 그 사이는 모른다", () => {
    expect([15, 15.1, 140, 140.1].map((n) => at("소기업", n))).toEqual(["yes", "unknown", "unknown", "no"]);
  });

  it("중소기업은 업종별 400억~1,800억이라 그 사이는 모른다", () => {
    expect([400, 400.1, 1800, 1800.1].map((n) => at("중소기업", n))).toEqual(["yes", "unknown", "unknown", "no"]);
  });
});
