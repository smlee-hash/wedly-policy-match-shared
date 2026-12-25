/**
 * 사례가 아직 없을 때 「지식 자료실에 읽을 카드가 있다」를 알리는 판단. 참·거짓만 낸다 — 카드 글은 통로에 싣지 않는다.
 */
import type { WedlyCategory } from "../../engine/wedly-category";
import type { KnowhowDb } from "./db";

/**
 * 정책 분야 → 자료실 카드 분야. 뜻이 하나로 정해지는 분야만 잇는다.
 * 나머지(수출·R&D·무상지원금·기타)는 잇지 않는다 — 다른 분야 카드를 이 정책 자료라고 알리지 않기 위해서다.
 */
const CARD_DOMAIN: Partial<Record<WedlyCategory, string>> = {
  정책자금: "policy-fund",
  채무조정: "policy-fund",
  "고용·인력": "hr",
  인증제도: "cert",
};

export const seedDomainOf = (category: string): string | null =>
  Object.hasOwn(CARD_DOMAIN, category) ? (CARD_DOMAIN[category as WedlyCategory] ?? null) : null;

export function seedCardsWhere(domain: string) {
  return {
    domain,
    kind: { in: ["trap", "process", "requirement"] },
    confidence: "confirmed",
    archivedAt: null,
    taskRef: null,
  };
}

export async function hasSeedCards(db: Pick<KnowhowDb, "consultingCard">, category: string): Promise<boolean> {
  const domain = seedDomainOf(category);
  if (!domain) return false;
  const found = await db.consultingCard.findFirst({ where: seedCardsWhere(domain), select: { id: true } });
  return found !== null;
}
