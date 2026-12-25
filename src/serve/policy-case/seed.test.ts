import { describe, expect, it } from "vitest";
import { fakeDb } from "./knowhow.fixture";
import { WEDLY_CATEGORIES } from "../../engine/wedly-category";
import { hasSeedCards, seedCardsWhere, seedDomainOf } from "./seed";

const card = { id: "k1", domain: "policy-fund", kind: "trap", confidence: "confirmed", archivedAt: null, taskRef: null };

describe("씨앗 카드", () => {
  it("확정·보관 안 함·업무 참조 없는 함정·절차·요건 카드만 센다", () => {
    expect(seedCardsWhere("policy-fund")).toEqual({
      domain: "policy-fund",
      kind: { in: ["trap", "process", "requirement"] },
      confidence: "confirmed",
      archivedAt: null,
      taskRef: null,
    });
  });

  it("맞는 카드가 있으면 참", async () => {
    const { db } = fakeDb({ cards: [card] });
    expect(await hasSeedCards(db, "정책자금")).toBe(true);
    expect(await hasSeedCards(db, "고용·인력")).toBe(false);
  });

  it("정책 분야마다 이을 카드 분야를 정해 두고, 뜻이 갈리는 분야는 잇지 않는다", () => {
    expect(Object.fromEntries(WEDLY_CATEGORIES.map((category) => [category, seedDomainOf(category)]))).toEqual({
      인증제도: "cert",
      "R&D·기술": null,
      수출: null,
      "고용·인력": "hr",
      정책자금: "policy-fund",
      무상지원금: null,
      채무조정: "policy-fund",
      기타: null,
    });
  });

  it.each([
    { ...card, kind: "case" },
    { ...card, confidence: "needs-check" },
    { ...card, archivedAt: new Date() },
    { ...card, taskRef: "t1" },
    { ...card, domain: "cert" },
  ])("조건이 하나라도 다르면 거짓", async (bad) => {
    const { db } = fakeDb({ cards: [bad] });
    expect(await hasSeedCards(db, "정책자금")).toBe(false);
  });

  it.each(["", "수출", "모르는 분야", "toString"])("이을 분야가 없으면 DB 를 읽지 않고 거짓: %s", async (category) => {
    const { db, calls } = fakeDb({ cards: [card] });
    expect(await hasSeedCards(db, category)).toBe(false);
    expect(calls).toEqual([]);
  });
});
