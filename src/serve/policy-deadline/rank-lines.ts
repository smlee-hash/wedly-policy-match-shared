/**
 * 연락 예정·요약이 줄을 고를 때 쓰는 값만 묶음 하나에 한 줄로 모아 읽는다(NO.762).
 * 연락 예정은 판정 줄 팔만 개를 읽는다. 전 칸을 싣고 오면 읽는 데만 10초가 걸려,
 * DB 가 고르는 값만 셈해 묶어 보낸다. 규칙이 쓰는 낱말은 값으로 넘겨 규칙과 어긋나지 않게 한다.
 */
import { GENERIC_TO_CHECK, PRE_STRUCTURE_TO_CHECK } from "../../funding/funding-map";
import type { MatchLineDb } from "./match-lines";
import { matchOf, type MatchRow } from "./match-row";
import { rankLineOf } from "./read";
import type { TierConfig } from "./tier";
import type { DeadlineTier, RankLine } from "./types";

export type RankLineDb = MatchLineDb;

/** 저장 값만으로 못 정하는 줄. 읽을 때 계산할 재료를 그대로 받는다. */
type OldRow = Pick<MatchRow, "verdict" | "fitLabels" | "toCheck" | "tier" | "tierScore" | "checkItems">;
type PackedLine =
  | [customerKey: string, unjudged: boolean, unstructured: boolean, tier: DeadlineTier, tierScore: number | null, checkCount: number]
  | [customerKey: string, old: OldRow];

/** 「조건 정리 전」 줄 — `isPreStructureJudgement` 와 같은 규칙이다. */
const UNSTRUCTURED_SQL = `("verdict" <> 'fit' AND ("toCheck" <@ $2::text[] OR $3::text = ANY("toCheck")))`;

/**
 * 저장 값을 그대로 쓰는 줄은 값만, 읽을 때 계산해야 하는 줄(`tierViewOf`)은 재료를 보낸다.
 * 조건 정리 전인데 셀 확인 항목이 없는 줄은 저장 점수를 쓸지 JS 가 정하게 재료로 보낸다.
 * 확인 항목을 세는 조건은 `match-row` 의 isCheckItem 에서 참고(ref)를 뺀 것이다.
 */
function linesSql(byCustomer: boolean): string {
  return `
  SELECT "bucketKey", json_agg(
      CASE WHEN "tier" IN ('high', 'mid', 'low') AND jsonb_typeof("checkItems") = 'array'
          AND ("counted"."n" > 0 OR NOT ${UNSTRUCTURED_SQL})
        THEN json_build_array(
          "customerKey",
          "verdict" <> 'fit' AND "toCheck" <@ $2::text[],
          ${UNSTRUCTURED_SQL},
          "tier",
          "tierScore",
          "counted"."n")
        ELSE json_build_array(
          "customerKey",
          json_build_object('verdict', "verdict", 'fitLabels', "fitLabels", 'toCheck', "toCheck",
            'tier', "tier", 'tierScore', "tierScore", 'checkItems', "checkItems")) END
    )::text AS "lines"
  FROM "PolicyDeadlineMatch"
  CROSS JOIN LATERAL (
    SELECT count(*) AS "n"
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof("checkItems") = 'array' THEN "checkItems" ELSE '[]'::jsonb END) AS e("item")
    WHERE jsonb_typeof("item" -> 'label') = 'string'
      AND jsonb_typeof("item" -> 'what') = 'string'
      AND "item" ->> 'group' IN ('company', 'notice')
      AND jsonb_typeof("item" -> 'rank') = 'number'
      AND jsonb_typeof("item" -> 'where') = 'string'
  ) AS "counted"
  WHERE "bucketKey" = ANY($1::text[])${byCustomer ? ` AND "customerKey" = ANY($4::text[])` : ""}
  GROUP BY "bucketKey"`;
}

export async function readRankLines(
  db: RankLineDb,
  { customerKeys, bucketKeys }: { customerKeys: string[] | null; bucketKeys: string[] },
  config: TierConfig,
): Promise<RankLine[]> {
  if (customerKeys?.length === 0 || bucketKeys.length === 0) return [];
  const rows = await db.$queryRawUnsafe<{ bucketKey: string; lines: string }[]>(
    linesSql(customerKeys !== null),
    bucketKeys,
    [...GENERIC_TO_CHECK],
    PRE_STRUCTURE_TO_CHECK,
    ...(customerKeys === null ? [] : [customerKeys]),
  );
  return rows.flatMap(({ bucketKey, lines }) =>
    (JSON.parse(lines) as PackedLine[]).map((line): RankLine => {
      if (line.length === 2) {
        const [customerKey, old] = line;
        return rankLineOf(matchOf({ customerKey, bucketKey, repAnnouncementId: "", gaps: [], ...old }), config);
      }
      const [customerKey, unjudged, unstructured, tier, tierScore, checkCount] = line;
      return { customerKey, bucketKey, unjudged, unstructured, tier, tierScore: tierScore ?? 0, checkCount };
    }),
  );
}
