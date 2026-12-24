// 전화번호로 묶인 줄의 주인 가리기(NO.1061) — 적는 이름은 관제실(ERP policy-journey-owner)과 같아야 한다.
import { describe, expect, it } from "vitest";
import { isOwnRow, journeyOwnerName, normalizeOwnerName, phoneOf, shownCompanyName } from "./owner-name";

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

describe("isOwnRow", () => {
  const PHONE = "p:01011112222";
  const phone = (ownerName: string) => ({ customerKey: PHONE, ownerName });
  const company = (companyName: string, customerKey = "b:1234567890") => ({ customerKey, companyName });

  it("사업자번호 열쇠는 상호와 상관없이 이 업체 줄이다", () => {
    expect(isOwnRow({ customerKey: "b:1112233333", ownerName: "" }, company("한빛테크"))).toBe(true);
  });

  it("전화번호 열쇠는 상호가 똑같을 때만 이 업체 줄이다 — 한쪽이 다른 쪽을 품어도 다른 업체다", () => {
    for (const customerKey of ["b:1234567890", PHONE]) {
      expect(isOwnRow(phone("한빛테크"), company("㈜한빛 테크", customerKey))).toBe(true);
      expect(isOwnRow(phone("한빛테크"), company("한빛테크 부산지점", customerKey))).toBe(false);
      expect(isOwnRow(phone("한빛테크부산지점"), company("한빛테크", customerKey))).toBe(false);
      expect(isOwnRow(phone("다른상사"), company("한빛테크", customerKey))).toBe(false);
      expect(isOwnRow(phone(""), company("한빛테크", customerKey))).toBe(false);
      expect(isOwnRow(phone("한빛테크"), company("", customerKey))).toBe(false);
    }
  });

  it("상호를 모르는 업체는 본 열쇠에 상호 없이 적힌 줄만 제 것으로 본다", () => {
    expect(isOwnRow(phone(""), company("", PHONE))).toBe(true);
    expect(isOwnRow(phone(""), company("", "b:1234567890"))).toBe(false);
    expect(isOwnRow(phone(""), company("", "p:01033334444"))).toBe(false);
  });
});

describe("shownCompanyName", () => {
  it("상호가 있으면 그대로 보인다", () => {
    expect(shownCompanyName("b:1234567890", "㈜한빛 테크")).toBe("㈜한빛 테크");
  });

  it("상호가 비면 사업자번호로 알아보게 한다", () => {
    expect(shownCompanyName("b:1234567890", " ")).toBe("상호 없음 (사업자번호 123-45-67890)");
  });

  it("전화번호 열쇠는 비워 둔다 — 지어낸 이름이 줄의 주인으로 적히지 않는다", () => {
    expect(shownCompanyName("p:01011112222", "")).toBe("");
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
