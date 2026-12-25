import { describe, expect, it } from "vitest";
import { BLOCKERS, blockerLabel, isBlockerKind } from "./blockers";

describe("막힌 점 분류", () => {
  it("설계의 여덟 개를 정한 차례와 화면 이름으로 둔다", () => {
    expect(BLOCKERS.map((b) => [b.kind, b.label])).toEqual([
      ["eligibility", "자격·조건에 걸림"],
      ["finance", "체납·연체·신용·대출에 걸림"],
      ["docs", "서류가 늦거나 모자람"],
      ["customer", "고객 연락·결정이 늦음"],
      ["agency", "기관 답·심사가 늦음"],
      ["deadline", "마감이 촉박함"],
      ["budget", "예산이 먼저 끝남"],
      ["other", "기타"],
    ]);
  });

  it("분류마다 경고를 보일 「지금 할 차례」를 둔다", () => {
    expect(Object.fromEntries(BLOCKERS.map((b) => [b.kind, b.stages]))).toEqual({
      eligibility: ["found", "guided"],
      finance: ["found", "applied"],
      docs: ["applied"],
      customer: ["guided", "decided"],
      agency: ["applied", "closed"],
      deadline: ["applied"],
      budget: ["applied", "closed"],
      other: [],
    });
  });

  it("아는 값만 분류로 본다", () => {
    expect(BLOCKERS.every((b) => isBlockerKind(b.kind))).toBe(true);
    for (const value of ["", "gaveup", "DOCS", "toString", null, undefined, 1, {}]) {
      expect(isBlockerKind(value)).toBe(false);
    }
  });

  it("분류의 화면 이름을 준다", () => {
    expect(blockerLabel("finance")).toBe("체납·연체·신용·대출에 걸림");
    expect(blockerLabel("other")).toBe("기타");
  });
});
