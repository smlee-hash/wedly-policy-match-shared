import { describe, expect, it } from "vitest";
import { KPI_DEFS, KPI_KEYS, KPI_TODO_FILTER, isRankable } from "./defs";

describe("지표 정의표", () => {
  it("아홉 열쇠의 이름과 방향 — 위험 고객 비율만 낮을수록 좋다", () => {
    expect(KPI_KEYS).toEqual(["fee60", "fee90", "feeAll", "contact7", "contact14", "guide", "followup", "promise", "risk"]);
    expect(KPI_KEYS.map((key) => KPI_DEFS[key].label)).toEqual([
      "성공보수 수령 비율", "성공보수 수령 비율", "성공보수 수령 비율", "고객 연락 비율", "고객 연락 비율",
      "정책 안내 실행률", "팔로업 준수율", "후속 약속 이행률", "위험 고객 비율",
    ]);
    expect(KPI_KEYS.filter((key) => KPI_DEFS[key].better === "low")).toEqual(["risk"]);
    expect(KPI_KEYS.map((key) => KPI_DEFS[key].key)).toEqual(KPI_KEYS);
  });

  it("카드에서 가는 관제실 거르기 짝", () => {
    expect(KPI_TODO_FILTER).toEqual({
      fee60: "fee_wait", fee90: "fee_wait", feeAll: "fee_wait", contact7: "contact", contact14: "contact",
      guide: "policy", followup: "followup", promise: "promise", risk: "risk",
    });
  });
});

describe("순위에 넣는 기준 — 하루 평균 5곳", () => {
  const metric = (d: number, days?: number) => ({ rate: 50, d, uncollected: false, ...(days === undefined ? {} : { days }) });

  it.each([
    [4, undefined, false], [5, undefined, true], [5, 1, true], [6, 2, false], [9, 2, false], [10, 2, true], [150, 30, true], [149, 30, false],
  ])("분모 %s · 날 수 %s → %s", (d, days, expected) => {
    expect(isRankable(metric(d, days))).toBe(expected);
  });

  it("날 수가 1보다 작게 잘못 저장돼도 분모를 부풀리지 않는다", () => {
    expect(isRankable(metric(3, 0))).toBe(false);
  });
});
