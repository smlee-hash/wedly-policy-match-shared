import { describe, expect, it } from "vitest";
import { KPI_DEFS, KPI_KEYS, KPI_TODO_FILTER } from "./defs";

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
