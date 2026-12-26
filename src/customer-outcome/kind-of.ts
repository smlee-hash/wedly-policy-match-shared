import type { WedlyCategory } from "../engine/wedly-category";
import type { OutcomeKind } from "./judgment";

/** null 인 분야는 화면에서 고른 값을 쓴다. */
const DECIDED: Record<WedlyCategory, OutcomeKind | null> = {
  "인증제도": "cert",
  "R&D·기술": null,
  "수출": null,
  "고용·인력": null,
  "정책자금": "fund",
  "무상지원금": "grant",
  "채무조정": null,
  "기타": null,
};

export function kindOf(category: string, chosen: OutcomeKind | null): OutcomeKind | null {
  return DECIDED[category as WedlyCategory] ?? chosen;
}
