import { describe, expect, it } from "vitest";
import { WEDLY_CATEGORIES } from "../engine/wedly-category";
import { kindOf } from "./kind-of";

const FIXED = ["정책자금", "무상지원금", "인증제도"];

describe("분야 → 성과 종류", () => {
  it.each([
    ["정책자금", "fund"],
    ["무상지원금", "grant"],
    ["인증제도", "cert"],
  ] as const)("%s 는 화면이 무엇을 보내도 %s 다", (category, kind) => {
    expect(kindOf(category, "other")).toBe(kind);
    expect(kindOf(category, null)).toBe(kind);
  });

  it("그 밖의 다섯 분야는 받은 값을 쓰고, 없으면 정하지 못한다", () => {
    const rest = WEDLY_CATEGORIES.filter((category) => !FIXED.includes(category));
    expect(rest).toEqual(["R&D·기술", "수출", "고용·인력", "채무조정", "기타"]);
    expect(rest.map((category) => kindOf(category, "investment"))).toEqual(rest.map(() => "investment"));
    expect(rest.map((category) => kindOf(category, null))).toEqual(rest.map(() => null));
  });

  it("모르는 분야는 받은 값을 쓴다", () => {
    expect(kindOf("", "procurement")).toBe("procurement");
    expect(kindOf("", null)).toBe(null);
  });
});
