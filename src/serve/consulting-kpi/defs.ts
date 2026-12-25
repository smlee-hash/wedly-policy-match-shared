// 지표 정의표 — 이름·방향·세는 단위. 순위·색·평균 대비가 모두 이 표를 읽는다. 화면도 가져다 쓰므로 실행 의존을 두지 않는다.
import type { KpiBetter, KpiDef, KpiKey, KpiPeerMetric } from "./types";

export const KPI_DEFS: Readonly<Record<KpiKey, KpiDef & { unit: "곳" | "건" }>> = {
  fee60: { key: "fee60", label: "성공보수 수령 비율", better: "high", unit: "곳" },
  fee90: { key: "fee90", label: "성공보수 수령 비율", better: "high", unit: "곳" },
  feeAll: { key: "feeAll", label: "성공보수 수령 비율", better: "high", unit: "곳" },
  contact7: { key: "contact7", label: "고객 연락 비율", better: "high", unit: "곳" },
  contact14: { key: "contact14", label: "고객 연락 비율", better: "high", unit: "곳" },
  guide: { key: "guide", label: "정책 안내 실행률", better: "high", unit: "건" },
  followup: { key: "followup", label: "팔로업 준수율", better: "high", unit: "건" },
  promise: { key: "promise", label: "후속 약속 이행률", better: "high", unit: "건" },
  risk: { key: "risk", label: "위험 고객 비율", better: "low", unit: "곳" },
};

export const KPI_KEYS: readonly KpiKey[] = [
  "fee60",
  "fee90",
  "feeAll",
  "contact7",
  "contact14",
  "guide",
  "followup",
  "promise",
  "risk",
];

export function isKpiKey(value: string): value is KpiKey {
  return (KPI_KEYS as readonly string[]).includes(value);
}

/** 지표에서 관제실로 갈 때 쓰는 거르기 값. */
export const KPI_TODO_FILTER: Readonly<Record<KpiKey, string>> = {
  fee60: "fee_wait",
  fee90: "fee_wait",
  feeAll: "fee_wait",
  contact7: "contact",
  contact14: "contact",
  guide: "policy",
  followup: "followup",
  promise: "promise",
  risk: "risk",
};

/** 연락·위험은 여러 날의 「곳」 수를 더한 값이다 — 하루 평균으로 되돌린다. 날 수가 없으면 하루치다. */
export const perDay = (total: number, days?: number): number => total / Math.max(1, days ?? 1);

/** 하루 평균 분모가 이보다 작으면 순위·1위에서 뺀다. */
export const KPI_MIN_RANK_DENOMINATOR = 5;

export function isRankable(metric: Pick<KpiPeerMetric, "rate" | "d" | "uncollected" | "days">): boolean {
  return !metric.uncollected && metric.rate !== null && perDay(metric.d, metric.days) >= KPI_MIN_RANK_DENOMINATOR;
}

/** 같은 비율은 같은 등수(1, 2, 2, 4). */
export function rankOf(rate: number, rates: readonly number[], better: KpiBetter): number {
  return 1 + rates.filter((other) => (better === "high" ? other > rate : other < rate)).length;
}
