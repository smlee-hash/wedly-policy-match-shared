/**
 * 「정책별 노하우」의 두 답(설계 4.2) — 건 기준과 정책 기준. DB 는 모른다.
 *
 * 화면과 통로는 이 두 함수가 돌려준 것만 내보낸다. 사례의 범주는 모두 가림을 거친다.
 */
import { kstDateKey } from "../policy-deadline/kst";
import { companyCounter, maskBands } from "./mask";
import { isShowable, rankCases, toCaseView } from "./similar";
import { blockersOf, publicCounts, rejectsOf, retryWinsOf, warningsByStageOf } from "./stats";
import type {
  CaseBands,
  CaseForPolicy,
  CaseForWork,
  CaseRow,
  CaseView,
  FailureGroupOf,
  WorkContext,
} from "./types";

export interface CaseReadInput {
  /** 같은 정책 줄 전부 + 같은 분야·기관의 다른 정책 줄 */
  rows: readonly CaseRow[];
  /** 계약 고객사 전체. 범주를 가릴 때 곳 수를 센다. */
  population: readonly { customerKey: string; ownerName: string; bands: CaseBands }[];
  failureGroupOf: FailureGroupOf;
  /** 이 정책이나 분야에 지식 자료실 카드가 있나 — level seed 를 정한다 */
  hasSeedCards: boolean;
  /** 사례 시계가 마지막으로 돈 때 */
  updatedAt: Date | null;
}

const WORK_LIMIT = 3;
const PAGE_MAX = 50;

/** 정수로 바꿔 범위 안으로 자른다. 숫자가 아니면 가장 작은 값이다. */
function clamp(value: number, min: number, max: number): number {
  return Number.isNaN(value) ? min : Math.min(max, Math.max(min, Math.floor(value)));
}

/** 줄마다 가린 범주. 고를 때와 보일 때 같은 값을 쓰고, 한 줄에 한 번만 센다. */
function maskedBands(input: CaseReadInput): (row: CaseRow) => CaseBands {
  const countOf = companyCounter(input.population);
  const known = new Map<CaseRow, CaseBands>();
  return (row) => {
    const bands = known.get(row) ?? maskBands(row.bands, countOf);
    known.set(row, bands);
    return bands;
  };
}

export function caseForWork(input: CaseReadInput, ctx: WorkContext, limit: number = WORK_LIMIT): CaseForWork {
  const size = clamp(limit, 0, PAGE_MAX);
  const shownBands = maskedBands(input);
  const viewOf = (showTitle: boolean) => (row: CaseRow): CaseView =>
    toCaseView(row, { bands: shownBands(row), ctxBands: ctx.bands, showTitle });
  const { similar, sameBucket, near } = rankCases(input.rows, ctx, shownBands);
  const bucketRows = input.rows.filter((row) => row.bucketKey === ctx.bucketKey);
  const warningsByStage = warningsByStageOf(bucketRows);
  const answer: CaseForWork = {
    level: input.hasSeedCards ? "seed" : "empty",
    counts: publicCounts(bucketRows),
    warnings: warningsByStage[ctx.stage],
    warningsByStage,
    cases: [],
    others: [],
    more: 0,
    updatedAt: input.updatedAt?.toISOString() ?? null,
  };

  if (similar.length > 0 || sameBucket.length > 0) {
    const cases = similar.slice(0, size).map(viewOf(false));
    const others = sameBucket.slice(0, size - cases.length).map(viewOf(false));
    const more = similar.length + sameBucket.length - cases.length - others.length;
    return { ...answer, level: "same", cases, others, more };
  }
  if (near.length > 0) {
    const others = near.slice(0, size).map(viewOf(true));
    return { ...answer, level: "near", others, more: near.length - others.length };
  }
  return answer;
}

/** 막 확인한 사례가 맨 앞이다 — 반영한 사람이 바로 볼 수 있어야 한다. 같으면 늦게 끝난 것부터. */
function byConfirmed(a: CaseRow, b: CaseRow): number {
  const time = (at: Date | null) => at?.getTime() ?? 0;
  return time(b.confirmedAt) - time(a.confirmedAt) || time(b.closedAt) - time(a.closedAt) || a.id.localeCompare(b.id);
}

/** 마지막으로 글을 확인한 사람과 한국 날짜. */
function lastConfirmed(rows: readonly CaseRow[]): CaseForPolicy["confirmed"] {
  let last: { name: string; at: Date } | null = null;
  for (const row of rows) {
    if (row.confirmedAt && (!last || row.confirmedAt > last.at)) {
      last = { name: row.confirmedByName, at: row.confirmedAt };
    }
  }
  return last ? { name: last.name, at: kstDateKey(last.at) } : null;
}

/** 다른 정책 줄이 이 정책과 같은 점. 부르는 쪽이 분야와 기관이 둘 다 같은 줄만 넘긴다(handler.ts nearRows). */
const NEAR_POINTS = ["분야", "기관"];

export function caseForPolicy(
  input: CaseReadInput,
  bucketKey: string,
  page: { offset: number; limit: number },
): CaseForPolicy {
  const bucketRows = input.rows.filter((row) => row.bucketKey === bucketKey);
  const textRows = bucketRows.filter(isShowable).sort(byConfirmed);
  const nearRows =
    textRows.length > 0
      ? []
      : input.rows.filter((row) => row.bucketKey !== bucketKey && isShowable(row)).sort(byConfirmed);
  const offset = clamp(page.offset, 0, textRows.length);
  const limit = clamp(page.limit, 1, PAGE_MAX);
  const counts = publicCounts(bucketRows);
  const shownBands = maskedBands(input);
  // 끝난 건이 적으면 이유별 수와 다시 도전 수도 내지 않는다 — 누구인지 짐작될 수 있다.
  const rejects = counts ? rejectsOf(bucketRows, input.failureGroupOf) : { kinds: [], unknown: 0 };
  return {
    counts,
    blockers: blockersOf(bucketRows),
    rejectKinds: rejects.kinds,
    rejectUnknown: rejects.unknown,
    retryWins: counts ? retryWinsOf(bucketRows) : 0,
    cases: textRows
      .slice(offset, offset + limit)
      .map((row) => toCaseView(row, { bands: shownBands(row), ctxBands: null, showTitle: false })),
    total: textRows.length,
    others: nearRows
      .slice(0, WORK_LIMIT)
      .map((row) => ({ ...toCaseView(row, { bands: shownBands(row), ctxBands: null, showTitle: true }), same: [...NEAR_POINTS] })),
    othersMore: Math.max(0, nearRows.length - WORK_LIMIT),
    confirmed: lastConfirmed(textRows),
    updatedAt: input.updatedAt?.toISOString() ?? null,
  };
}
