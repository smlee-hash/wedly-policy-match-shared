/**
 * 정책별 고객사 「맞을 확률 순」 비교(NO.789) — 서버 읽기와 화면(종류로 거를 때 다시 줄 세우기)이 같은 순서를 쓰도록 한 곳에 둔다.
 * 순수 함수다. 다른 모듈은 tier.ts 와 지원 형태 순위(engine/support-type)만 가져온다.
 */
import { SUPPORT_TYPE_RANK, type SupportType } from "../../engine/support-type";
import { TIER_RANK, type DeadlineTier } from "./tier";
import type { ContactKind } from "./types";

/** 줄 세울 때 보는 칸 — applyEnd 는 YYYY-MM-DD 글자(상시 null). checkCount 는 참고(ref)를 뺀 확인 항목 수. */
export interface TierOrderKey {
  dismissed: boolean;
  unstructured: boolean;
  tier: DeadlineTier;
  checkCount: number;
  applyEnd: string | null;
  tierScore: number;
  name: string;
  key: string;
}

/** 글자 순 비교 — 로케일 비교는 맥 로케일(LANG=ko)에 따라 순서가 달라져 기본 비교로 고정한다. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 마감 가까운 순 — 상시(null)는 날짜 마감 뒤. YYYY-MM-DD 글자라 글자 순이 곧 날짜 순이다. */
function compareApplyEnd(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return compareText(a, b);
}

/**
 * 맞을 확률 순 — 해당 없음은 뒤 → 조건 정리 전은 뒤 → 단계(높음 먼저) → 확인 항목 적은 순 → 마감 가까운 순(상시는 뒤)
 * → 점수 높은 순 → 이름 글자 순 → 열쇠 글자 순. 모든 칸이 같으면 0.
 */
export function compareByTier(a: TierOrderKey, b: TierOrderKey): number {
  return (
    Number(a.dismissed) - Number(b.dismissed) ||
    Number(a.unstructured) - Number(b.unstructured) ||
    TIER_RANK[a.tier] - TIER_RANK[b.tier] ||
    a.checkCount - b.checkCount ||
    compareApplyEnd(a.applyEnd, b.applyEnd) ||
    b.tierScore - a.tierScore ||
    compareText(a.name, b.name) ||
    compareText(a.key, b.key)
  );
}

/**
 * 연락 예정 무상지원금 종류의 지원 형태 대표 후보(NO.1061) — 화면이 고른 단계 안에서 대표를 바꿀 때 쓴다.
 * 단계(높음 → 보통 → 낮음)마다 지원 형태 순위가 가장 앞인 줄(같으면 compareByTier 순)을 고르고, 가장 높은 단계의 줄보다 순위가 더 좋을 때만 넣는다
 * (사이 단계를 끄고 볼 수도 있어 사이 단계와는 견주지 않는다).
 * 조건 정리 전 줄은 보지 않는다. 고른 것이 없거나 best 한 줄뿐이면 undefined(응답 크기 — NO.762).
 */
export function supportPicksOf<T>(
  lines: readonly T[],
  keyOf: (line: T) => TierOrderKey & { support: SupportType | null },
  best: T,
): T[] | undefined {
  const keyed = lines.map((line) => {
    const key = keyOf(line);
    return { line, key, rank: SUPPORT_TYPE_RANK[key.support ?? "unknown"] };
  });
  const picks: T[] = [];
  let first = Infinity;
  for (const tier of ["high", "mid", "low"] as const) {
    let top: (typeof keyed)[number] | undefined;
    for (const item of keyed) {
      if (item.key.unstructured || item.key.tier !== tier) continue;
      if (!top || (item.rank - top.rank || compareByTier(item.key, top.key)) < 0) top = item;
    }
    if (!top || top.rank >= first) continue;
    if (picks.length === 0) first = top.rank;
    picks.push(top.line);
  }
  return picks.length === 0 || (picks.length === 1 && picks[0] === best) ? undefined : picks;
}

/** 단계별 수와 그중 가장 가까운 D-n — 조건을 정리하기 전 줄은 따로 세고, 한 건도 없는 단계는 싣지 않는다. */
export function byTierOf(lines: readonly { tier: DeadlineTier; unstructured: boolean; dDay: number }[]): NonNullable<ContactKind["byTier"]> {
  const out: NonNullable<ContactKind["byTier"]> = {};
  for (const line of lines) {
    const key = line.unstructured ? ("unstructured" as const) : line.tier;
    const had = out[key];
    out[key] = { count: (had?.count ?? 0) + 1, nearestDDay: Math.min(had?.nearestDDay ?? Infinity, line.dDay) };
  }
  return out;
}
