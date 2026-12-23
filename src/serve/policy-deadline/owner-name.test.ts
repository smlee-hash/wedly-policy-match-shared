// 전화번호로 묶인 단계 줄의 주인 가리기(NO.1061) — 규칙은 관제실(ERP policy-journey-owner)과 같아야 한다.
import { describe, expect, it } from "vitest";
import { journeyOwnerName, normalizeOwnerName, ownsJourney, phoneOf, shownCompanyName } from "./owner-name";

describe("normalizeOwnerName", () => {
  it.each([
    ["㈜한빛 테크", "한빛테크"],
    ["주식회사 한빛테크", "한빛테크"],
    ["한빛테크（주）", "한빛테크"],
    ["(유)한빛-테크", "한빛테크"],
    ["A.B.C Korea", "abckorea"],
    ["  ", ""],
  ])("%s → %s", (name, expected) => {
    expect(normalizeOwnerName(name)).toBe(expected);
  });
});

describe("journeyOwnerName", () => {
  it("전화번호 열쇠에만 상호를 적는다", () => {
    expect(journeyOwnerName("p:01011112222", "㈜한빛테크")).toBe("한빛테크");
    expect(journeyOwnerName("b:1234567890", "㈜한빛테크")).toBe("");
  });
});

describe("ownsJourney", () => {
  const phone = (ownerName: string) => ({ customerKey: "p:01011112222", ownerName });

  it("사업자번호 열쇠는 상호와 상관없이 이 업체 줄이다", () => {
    expect(ownsJourney({ customerKey: "b:1234567890", ownerName: "" }, "한빛테크")).toBe(true);
  });

  it("전화번호 열쇠는 상호가 같거나 한쪽이 다른 쪽을 품을 때만 이 업체 줄이다", () => {
    expect(ownsJourney(phone("한빛테크"), "㈜한빛 테크")).toBe(true);
    expect(ownsJourney(phone("한빛"), "한빛테크")).toBe(true);
    expect(ownsJourney(phone("다른상사"), "한빛테크")).toBe(false);
    expect(ownsJourney(phone("한"), "한빛테크")).toBe(false);
  });

  it("상호를 모르는 전화번호 줄은 상호가 있는 업체의 것으로 보지 않는다", () => {
    expect(ownsJourney(phone(""), "한빛테크")).toBe(false);
    expect(ownsJourney(phone("한빛테크"), "")).toBe(false);
    expect(ownsJourney(phone(""), "")).toBe(false);
  });
});

describe("shownCompanyName", () => {
  it("상호가 있으면 그대로 보인다", () => {
    expect(shownCompanyName("b:1234567890", "㈜한빛 테크")).toBe("㈜한빛 테크");
  });

  it("상호가 비면 사업자번호로 알아보게 한다", () => {
    expect(shownCompanyName("b:1234567890", " ")).toBe("상호 없음 (사업자번호 123-45-67890)");
  });

  it("전화번호 열쇠는 비워 둔다 — 지어낸 이름으로 남의 표시를 제 것으로 보지 않는다", () => {
    expect(shownCompanyName("p:01011112222", "")).toBe("");
    expect(ownsJourney({ customerKey: "p:01011112222", ownerName: "" }, shownCompanyName("p:01011112222", ""))).toBe(false);
  });
});

describe("phoneOf — 대표 전화", () => {
  const company = (customerKey: string, aliases: string[] = []) => ({ customerKey, aliases });

  it("본 열쇠의 전화번호를 먼저 쓰고, 없으면 별칭에서 찾는다", () => {
    expect(phoneOf(company("p:01033334444", ["p:01011112222"]))).toBe("01033334444");
    expect(phoneOf(company("b:1234567890", ["b:1112233333", "p:0212345678"]))).toBe("0212345678");
  });

  it("전화번호 열쇠가 없거나 자릿수가 맞지 않으면 null 이다", () => {
    expect(phoneOf(company("b:1234567890", ["b:1112233333"]))).toBeNull();
    expect(phoneOf(company("p:12345678", ["p:010111122223", "x:01011112222"]))).toBeNull();
  });
});
