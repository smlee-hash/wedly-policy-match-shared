/**
 * 연락 예정·요약이 줄을 고를 때 쓰는 값만 묶음 하나에 한 줄로 모아 읽는다(NO.762).
 * 연락 예정은 판정 줄 팔만 개를 본다. 판정 줄은 확인 항목이 커서 표를 읽으면 디스크를 수백 MB 읽는다.
 * 그래서 색인 PolicyDeadlineMatch_rank_idx 에 든 칸만 읽고, 그것으로 못 정하는 묶음만 표에서 읽는다.
 * 색인과 "checkCount" 칸은 ERP 부팅 SQL(policy-deadline-rank-index)이 만든다. 두 앱은 같은 DB 를 쓴다.
 * 규칙이 쓰는 낱말은 값으로 넘겨 규칙과 어긋나지 않게 한다.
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
 * 업체 거르기. 배열로 바로 견주면(= ANY) 같은 연결에서 되풀이해 부를 때 PostgreSQL 이 값을 모르는 공통 계획으로 바꾸고,
 * 줄마다 업체 목록을 처음부터 견주거나 기본 열쇠 색인으로 표를 읽는다.
 * 목록을 하위 조회로 주면 찾기표를 한 번 만들어 쓴다. IS TRUE 는 이 조건이 조인으로 풀리지 않게 한다.
 */
const inScope = (byCustomer: boolean) => (byCustomer ? ` AND ("customerKey" IN (SELECT unnest($4::text[]))) IS TRUE` : "");

/**
 * 표에서 읽는 자리. 저장 값을 그대로 쓰는 줄은 값만, 읽을 때 계산해야 하는 줄(`tierViewOf`)은 재료를 보낸다.
 * 조건 정리 전인데 셀 확인 항목이 없는 줄은 저장 점수를 쓸지 JS 가 정하게 재료로 보낸다.
 */
function wideLinesSql(buckets: string, byCustomer: boolean): string {
  return `
  SELECT "bucketKey", json_agg(
      CASE WHEN "tier" IN ('high', 'mid', 'low') AND "checkCount" IS NOT NULL
          AND ("checkCount" > 0 OR NOT ${UNSTRUCTURED_SQL})
        THEN json_build_array(
          "customerKey",
          "verdict" <> 'fit' AND "toCheck" <@ $2::text[],
          ${UNSTRUCTURED_SQL},
          "tier",
          "tierScore",
          "checkCount")
        ELSE json_build_array(
          "customerKey",
          json_build_object('verdict', "verdict", 'fitLabels', "fitLabels", 'toCheck', "toCheck",
            'tier', "tier", 'tierScore', "tierScore", 'checkItems', "checkItems")) END
    )::text AS "lines"
  FROM "PolicyDeadlineMatch"
  WHERE "bucketKey" = ANY(${buckets})${inScope(byCustomer)}
  GROUP BY "bucketKey"`;
}

/**
 * 색인만 읽어 묶고, 저장 값으로 못 정하는 줄이 하나라도 섞인 묶음은 표에서 다시 읽는다.
 * "checkCount" 는 `match-row` 의 isCheckItem 에서 참고(ref)를 뺀 확인 항목 수다. 항목이 목록이 아니면 비어 있다.
 */
function linesSql(byCustomer: boolean): string {
  return `
  WITH "packed" AS (
    SELECT "bucketKey",
      bool_and(NOT "unstructured" AND "checkCount" IS NOT NULL AND coalesce("tier" IN ('high', 'mid', 'low'), false)) AS "ready",
      json_agg(json_build_array("customerKey", false, false, "tier", "tierScore", "checkCount"))::text AS "lines"
    FROM "PolicyDeadlineMatch"
    WHERE "bucketKey" = ANY($1::text[])${inScope(byCustomer)}
    GROUP BY "bucketKey"
  )
  SELECT "bucketKey", "lines" FROM "packed" WHERE "ready"
  UNION ALL (${wideLinesSql(`ARRAY(SELECT "bucketKey" FROM "packed" WHERE NOT "ready")`, byCustomer)})`;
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
