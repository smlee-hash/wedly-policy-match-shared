/**
 * 판정 줄의 저장 값을 읽는 값으로 좁힌다. `db` 와 `rank-lines` 가 함께 쓴다 —
 * 두 모듈이 서로를 가져오지 않게 따로 둔다.
 */
import type { CheckItem, DeadlineTier, DeadlineVerdict, ReadMatch } from "./types";

/** DB 에서 읽은 판정 줄 — 저장 값은 믿지 않고 `matchOf` 가 칸마다 확인한다. */
export interface MatchRow {
  customerKey: string;
  bucketKey: string;
  repAnnouncementId: string;
  verdict: string;
  fitLabels: string[];
  toCheck: string[];
  gaps: string[];
  tier?: unknown;
  tierScore?: unknown;
  tierReason?: unknown;
  checkItems?: unknown;
  amountMaxWon?: unknown;
}

/** 저장 값이 "fit" 이 아니면 확인 필요로 읽는다(제외는 저장하지 않는다). */
export function verdictOf(verdict: string): DeadlineVerdict {
  return verdict === "fit" ? "fit" : "unverified";
}

/** 저장 값이 high·mid·low 가 아니면 null(칸이 비었거나 모르는 값). */
export function storedTierOf(tier: unknown): DeadlineTier | null {
  return tier === "high" || tier === "mid" || tier === "low" ? tier : null;
}

/** 확인 항목 한 줄의 필수 칸(label·what·group·rank·where)이 맞는가 — 선택 칸은 저장한 그대로 둔다. `rank-lines` 의 질의도 같은 조건이다. */
function isCheckItem(value: unknown): value is CheckItem {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.label === "string"
    && typeof r.what === "string"
    && (r.group === "company" || r.group === "notice" || r.group === "ref")
    && typeof r.rank === "number"
    && typeof r.where === "string"
  );
}

/** 저장한 확인 항목 — 배열이 아니면 null, 배열이면 모양이 맞는 줄만 남긴다. */
function checkItemsOf(value: unknown): CheckItem[] | null {
  return Array.isArray(value) ? value.filter(isCheckItem) : null;
}

/** 지원 금액 — 수·bigint(Prisma BigInt)는 수로, 그 밖은 null(금액을 모름). */
export function amountOf(value: unknown): number | null {
  if (typeof value === "bigint") return Number(value);
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 저장한 줄 → 읽는 줄. 단계·점수·근거·확인 항목은 모양이 맞을 때만 키를 만들고, 금액은 늘 싣는다. */
export function matchOf(r: MatchRow): ReadMatch {
  const tier = storedTierOf(r.tier);
  const checkItems = checkItemsOf(r.checkItems);
  return {
    customerKey: r.customerKey,
    bucketKey: r.bucketKey,
    repAnnouncementId: r.repAnnouncementId,
    verdict: verdictOf(r.verdict),
    fitLabels: r.fitLabels,
    toCheck: r.toCheck,
    gaps: r.gaps,
    ...(tier !== null ? { tier } : {}),
    ...(typeof r.tierScore === "number" ? { tierScore: r.tierScore } : {}),
    ...(typeof r.tierReason === "string" ? { tierReason: r.tierReason } : {}),
    ...(checkItems !== null ? { checkItems } : {}),
    amountMaxWon: amountOf(r.amountMaxWon),
  };
}
