/**
 * 비슷한 사례 고르기와 밖으로 나가는 모양 만들기(설계 3.2 · 6.1).
 */
import { kstDateKey, kstParts } from "../policy-deadline/kst";
import { BAND_LABEL, readBands, sameBands } from "./bands";
import { isBlockerKind } from "./blockers";
import type { CaseBands, CaseRow, CaseView, WorkContext } from "./types";

/** 「비슷한 사례」라고 부르는 기준: 같은 확인할 것 1개 이상이거나 같은 범주 2개 이상. */
const SIMILAR_CHECK_KEYS = 1;
const SIMILAR_BANDS = 2;

/** 사례로 보일 수 있는 줄인가: 확인된 글이 있고, 끝났고, 숨기지 않았다. */
export function isShowable(row: CaseRow): boolean {
  const hasText = Boolean(row.shared?.blocker.trim() || row.shared?.solution.trim());
  return hasText && row.result !== null && row.hiddenAt === null;
}

/**
 * 범주는 화면에 보이는 것(`shownBands` 가 준 가린 범주)으로만 견준다.
 * 가려진 범주로 묶음이나 차례를 정하면, 그 사례가 놓인 자리만 보고도 가려진 값을 짐작할 수 있다.
 */
export function rankCases(
  rows: readonly CaseRow[],
  ctx: WorkContext,
  shownBands: (row: CaseRow) => CaseBands,
): { similar: CaseRow[]; sameBucket: CaseRow[]; near: CaseRow[] } {
  const wanted = new Set(ctx.checkKeys);
  const scored = rows
    .filter(isShowable)
    .filter(
      (row) =>
        !(row.customerKey === ctx.customerKey && row.ownerName === ctx.ownerName && row.bucketKey === ctx.bucketKey),
    )
    .map((row) => ({
      row,
      keys: new Set(row.checkKeys.filter((key) => wanted.has(key))).size,
      bands: sameBands(shownBands(row), ctx.bands).length,
    }))
    .sort(
      (a, b) =>
        b.keys - a.keys ||
        b.bands - a.bands ||
        (b.row.closedAt?.getTime() ?? 0) - (a.row.closedAt?.getTime() ?? 0) ||
        a.row.id.localeCompare(b.row.id),
    );

  const similar: CaseRow[] = [];
  const sameBucket: CaseRow[] = [];
  const near: CaseRow[] = [];
  for (const { row, keys, bands } of scored) {
    if (row.bucketKey === ctx.bucketKey) {
      (keys >= SIMILAR_CHECK_KEYS || bands >= SIMILAR_BANDS ? similar : sameBucket).push(row);
    } else if (ctx.category && ctx.agency && row.category === ctx.category && row.agency === ctx.agency) {
      near.push(row);
    }
  }
  return { similar, sameBucket, near };
}

/** 끝난 날은 한국 날짜의 분기까지만 알린다. */
function quarterOf(at: Date | null): string {
  if (!at) return "";
  const { y, m } = kstParts(at);
  return `${y}년 ${Math.ceil(m / 3)}분기`;
}

/**
 * 밖으로 나가는 사례 하나. `bands` 는 가림을 거친 것만 받는다.
 * 줄을 펼쳐 담지 않고 칸을 하나씩 적는다 — 줄에 새 칸이 생겨도 저절로 새지 않는다.
 */
export function toCaseView(
  row: CaseRow,
  options: { bands: CaseBands; ctxBands: CaseBands | null; showTitle: boolean },
): CaseView {
  if (row.result === null) throw new Error("결과가 없는 줄은 사례로 만들 수 없습니다.");
  const bands = readBands(options.bands);
  const view: CaseView = {
    id: row.id,
    result: row.result,
    period: quarterOf(row.closedAt),
    same: options.ctxBands ? sameBands(bands, options.ctxBands).map((key) => BAND_LABEL[key]) : [],
    bands,
    blockerKinds: [...new Set(row.blockerKinds.filter(isBlockerKind))],
    blocker: row.shared?.blocker ?? "",
    solution: row.shared?.solution ?? "",
    confirmedAt: row.confirmedAt ? kstDateKey(row.confirmedAt) : "",
  };
  if (options.showTitle) view.policyTitle = row.policyTitle;
  return view;
}
