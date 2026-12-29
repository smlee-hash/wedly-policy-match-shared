/**
 * 고객마다 걸린 정책 줄을 고객 하나에 한 줄로 모아 읽는다(NO.1092).
 * 관리자 화면은 판정 줄 십만 개를 읽는다. 줄마다 조건 이름을 싣고 오면 읽는 데만 몇 초가 걸려,
 * 화면이 쓰는 값(단계 · 금액 · 맞은 수)만 DB 가 셈해 묶어 보낸다. 규칙이 쓰는 낱말은 값으로 넘겨 규칙과 어긋나지 않게 한다.
 */
import { GENERIC_TO_CHECK, PRE_STRUCTURE_TO_CHECK } from "../../funding/funding-map";
import { isPreStructureMatch, lineTierOf } from "./read";
import { isPlaceUnknown, PLACE_LABELS, type TierConfig } from "./tier";
import type { DeadlineTier, MatchLine, ReadMatchKey } from "./types";

export interface MatchLineDb {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): PromiseLike<T>;
}

/** 거르기 칸만 읽은 줄을 화면이 쓰는 값으로. 아래 질의와 같은 규칙이다. */
export function matchLineOf(m: ReadMatchKey, config: TierConfig): MatchLine {
  return {
    customerKey: m.customerKey,
    bucketKey: m.bucketKey,
    tier: lineTierOf(m, config),
    unstructured: isPreStructureMatch(m),
    amountMaxWon: m.amountMaxWon ?? null,
    fitCount: m.fitLabels.length,
    placeUnknown: isPlaceUnknown(m.toCheck),
  };
}

/** 단계를 저장하기 전의 옛 줄. 단계를 계산할 재료를 그대로 받는다. */
type OldLine = Pick<ReadMatchKey, "fitLabels" | "toCheck"> & { verdict: string };
type PackedLine = [bucketKey: string, tier: DeadlineTier | OldLine, unstructured: boolean, amountMaxWon: number | null, fitCount: number, placeUnknown: boolean];

const LINES_SQL = `
  SELECT "customerKey", json_agg(json_build_array(
      "bucketKey",
      CASE WHEN "tier" IN ('high', 'mid', 'low') THEN to_json("tier")
        ELSE json_build_object('verdict', "verdict", 'fitLabels', "fitLabels", 'toCheck', "toCheck") END,
      "verdict" <> 'fit' AND ("toCheck" <@ $3::text[] OR $4::text = ANY("toCheck")),
      "amountMaxWon",
      cardinality("fitLabels"),
      "toCheck" && $5::text[]
    ))::text AS "lines"
  FROM "PolicyDeadlineMatch"
  WHERE "customerKey" = ANY($1::text[]) AND ($2::text[] IS NULL OR "bucketKey" = ANY($2::text[]))
  GROUP BY "customerKey"`;

export async function readMatchLines(
  db: MatchLineDb,
  { customerKeys, bucketKeys }: { customerKeys: string[]; bucketKeys?: string[] },
  config: TierConfig,
): Promise<MatchLine[]> {
  if (customerKeys.length === 0 || bucketKeys?.length === 0) return [];
  const rows = await db.$queryRawUnsafe<{ customerKey: string; lines: string }[]>(
    LINES_SQL,
    customerKeys,
    bucketKeys ?? null,
    [...GENERIC_TO_CHECK],
    PRE_STRUCTURE_TO_CHECK,
    [...PLACE_LABELS],
  );
  return rows.flatMap(({ customerKey, lines }) =>
    (JSON.parse(lines) as PackedLine[]).map(([bucketKey, tier, unstructured, amountMaxWon, fitCount, placeUnknown]): MatchLine => ({
      customerKey,
      bucketKey,
      tier:
        typeof tier === "string"
          ? tier
          : lineTierOf({ customerKey, bucketKey, ...tier, verdict: tier.verdict === "fit" ? "fit" : "unverified" }, config),
      unstructured,
      amountMaxWon,
      fitCount,
      placeUnknown,
    })),
  );
}
