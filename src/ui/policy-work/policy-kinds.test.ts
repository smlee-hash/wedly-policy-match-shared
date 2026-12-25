import { describe, expect, it } from "vitest";
import { policyKinds } from "./policy-kinds";
import { policy, state, work } from "./work.fixture";
import { workIndex } from "./work-rows";

const index = workIndex(
  work({
    policies: [
      policy("fund"),
      policy("free", { category: "무상지원금", supportType: "cashFree" }),
      policy("noncash", { category: "무상지원금", supportType: "nonCash" }),
      policy("unknown", { category: "무상지원금", supportType: "unknown" }),
      policy("other", { category: "인증" }),
    ],
  }),
);

describe("policyKinds", () => {
  it("분야 수의 합은 전체와, 지원 형태 수의 합은 「무상지원금 전체」와 같다", () => {
    const options = policyKinds(index, state());
    const count = (value: string) => options.find((item) => item.value === value)!.count;
    const sum = (indent: boolean) => options.filter((item) => item.value && item.indent === indent).reduce((total, item) => total + item.count, 0);
    expect(count("")).toBe(5);
    expect(sum(false)).toBe(count(""));
    expect(sum(true)).toBe(count("무상지원금"));
  });

  it("0개인 종류는 빼고, 자료에 있는 다른 분야는 그 이름으로 더한다", () => {
    expect(policyKinds(index, state()).map((item) => item.label)).toEqual([
      "전체",
      "정책자금",
      "무상지원금 전체",
      "자부담 없는 현금 지원",
      "입주·교육 등 (현금 외)",
      "지원 방식 확인 필요",
      "인증",
    ]);
  });

  it("지금 고른 종류나 찾는 말로 다른 종류의 수가 줄지 않는다", () => {
    expect(policyKinds(index, state({ policyKind: "인증", q: "없는 말" }))).toEqual(policyKinds(index, state()));
  });
});
