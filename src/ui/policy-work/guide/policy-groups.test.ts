import { describe, expect, it } from "vitest";
import type { SupportType } from "../../../engine/support-type";
import { WEDLY_CATEGORIES } from "../../../engine/wedly-category";
import { groupPolicies, POLICY_GROUPS, policyGroup } from "./policy-groups";

const of = (category: string, supportType: SupportType | null = null) => policyGroup({ category, supportType }, "grant");

describe("신청할 수 있는 정책의 종류", () => {
  it.each([
    ["정책자금", null, "정책자금"],
    ["무상지원금", "cashFree", "무상지원금 (자부담금 없음)"],
    ["무상지원금", "cashShared", "무상지원금 (자부담금 있음)"],
    ["무상지원금", "unknown", "무상지원금 (자부담금 확인 필요)"],
    ["무상지원금", null, "무상지원금 (자부담금 확인 필요)"],
    ["무상지원금", "nonCash", "입주·교육 등 (돈이 아닌 지원)"],
    ["고용·인력", null, "고용지원금"],
    ["수출", null, "수출"],
    ["기타", null, "그 밖의 지원"],
  ] as const)("%s · %s → %s", (category, supportType, name) => {
    expect(of(category, supportType)).toBe(name);
  });

  it("공고 목록에서 빠져 분야를 모르면 건에 적힌 돈의 종류로 정한다", () => {
    for (const policy of [undefined, { category: "", supportType: null }]) {
      expect(policyGroup(policy, "loan")).toBe("정책자금");
      expect(policyGroup(policy, "hire")).toBe("고용지원금");
      expect(policyGroup(policy, "grant")).toBe("그 밖의 지원");
    }
  });

  it("분야가 새로 생겨도 빠지는 정책이 없다", () => {
    for (const category of [...WEDLY_CATEGORIES, "처음 보는 분야"]) expect(POLICY_GROUPS).toContain(of(category));
  });

  it("대표님이 정한 차례로 묶고, 빈 묶음은 빼고, 묶음 안의 차례는 그대로 둔다", () => {
    const rows = [
      { id: 1, group: "고용지원금" },
      { id: 2, group: "무상지원금 (자부담금 있음)" },
      { id: 3, group: "정책자금" },
      { id: 4, group: "무상지원금 (자부담금 없음)" },
      { id: 5, group: "정책자금" },
    ] as const;
    expect(groupPolicies(rows).map(({ group, rows: list }) => [group, list.map(({ id }) => id)])).toEqual([
      ["정책자금", [3, 5]],
      ["무상지원금 (자부담금 없음)", [4]],
      ["무상지원금 (자부담금 있음)", [2]],
      ["고용지원금", [1]],
    ]);
  });
});
