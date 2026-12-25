/**
 * 한 정책의 숫자 — 저장하지 않고 사례 줄을 읽을 때 센다(설계 2.4 · 6.3).
 *
 * 부르는 쪽이 같은 정책의 줄만 넘긴다. 셈의 대상은 결과가 있고 숨기지 않은 줄뿐이다.
 */
import { BLOCKERS } from "./blockers";
import type {
  BlockerKind,
  BlockerView,
  CaseCounts,
  CaseResult,
  CaseRow,
  FailureGroupOf,
  RejectView,
  WarningView,
  WorkStage,
} from "./types";

/** 끝난 건이 이보다 적으면 선정 · 탈락 숫자를 내지 않는다. */
export const MIN_CLOSED = 3;
/** 돌아보기가 이보다 적으면 막힌 점 건수와 경고를 내지 않는다. */
export const MIN_REVIEWED = 3;
/** 경고 한 줄은 그 분류가 이만큼은 있어야 낸다. */
export const MIN_WARNING = 2;

const MAX_WARNINGS = 2;
const STAGES: readonly WorkStage[] = ["found", "guided", "decided", "applied", "closed"];
const MAX_SOLUTIONS = 3;
const ETC_LABEL = "기타";

function counted(rows: readonly CaseRow[]): CaseRow[] {
  return rows.filter((row) => row.result !== null && row.hiddenAt === null);
}

/** 돌아보기를 남긴 끝난 건. 「신청 안 함」은 끝난 건이 아니므로 뺀다 — 그래서 이 수는 끝난 건 수를 넘지 않는다. */
export function reviewedRows(rows: readonly CaseRow[]): (CaseRow & { reviewedAt: Date })[] {
  return counted(rows).filter(
    (row): row is CaseRow & { reviewedAt: Date } => row.reviewedAt !== null && row.result !== "excluded",
  );
}

export function countsOf(rows: readonly CaseRow[]): CaseCounts {
  const byResult: Record<CaseResult, number> = { approved: 0, rejected: 0, dropped: 0, excluded: 0 };
  for (const row of counted(rows)) {
    if (row.result !== null) byResult[row.result] += 1;
  }
  return {
    closed: byResult.approved + byResult.rejected + byResult.dropped,
    approved: byResult.approved,
    rejected: byResult.rejected,
    dropped: byResult.dropped,
    excluded: byResult.excluded,
    reviewed: reviewedRows(rows).length,
  };
}

export function publicCounts(rows: readonly CaseRow[]): CaseCounts | null {
  const counts = countsOf(rows);
  return counts.closed < MIN_CLOSED ? null : counts;
}

/** 늦게 확인한 것이 앞. 같으면 번호 차례. */
function byConfirmedRecent(a: CaseRow, b: CaseRow): number {
  const gap = (b.confirmedAt?.getTime() ?? 0) - (a.confirmedAt?.getTime() ?? 0);
  return gap !== 0 ? gap : a.id.localeCompare(b.id);
}

type KindCount = Pick<BlockerView, "kind" | "count" | "stages">;

/** 건수가 많은 것이 앞. 정렬은 같은 값의 차례를 지키므로 같은 건수면 분류 차례가 남고, 「기타」는 건수와 상관없이 맨 뒤다. */
function byCount(a: KindCount, b: KindCount): number {
  return Number(a.kind === "other") - Number(b.kind === "other") || b.count - a.count;
}

/** 그 단계에 낼 경고. `views` 는 `byCount` 차례여야 한다. */
function pickWarnings<T extends KindCount>(views: readonly T[], stage: WorkStage): T[] {
  return views.filter((view) => view.count >= MIN_WARNING && view.stages.includes(stage)).slice(0, MAX_WARNINGS);
}

/** 어느 단계에서든 경고로 떠 있을 분류. 글은 보지 않고 돌아보기 수와 분류별 수만으로 고른다. */
export function warningKindsOf(reviewed: number, counts: ReadonlyMap<string, number>): Set<BlockerKind> {
  if (reviewed < MIN_REVIEWED) return new Set();
  const views = BLOCKERS.map(({ kind, stages }) => ({ kind, stages, count: counts.get(kind) ?? 0 })).sort(byCount);
  return new Set(STAGES.flatMap((stage) => pickWarnings(views, stage).map((view) => view.kind)));
}

export function blockersOf(rows: readonly CaseRow[]): BlockerView[] | null {
  const reviewed = reviewedRows(rows);
  if (reviewed.length < MIN_REVIEWED) return null;
  const views = BLOCKERS.map(({ kind, label, stages }) => {
    const hit = reviewed.filter((row) => row.blockerKinds.includes(kind)).sort(byConfirmedRecent);
    const solutions = hit
      .flatMap((row) => {
        const text = row.shared?.solution ?? "";
        return text.trim() ? [{ caseId: row.id, text }] : [];
      })
      .slice(0, MAX_SOLUTIONS);
    return { kind, label, count: hit.length, stages: [...stages], solutions };
  }).filter((view) => view.count > 0);
  return views.sort(byCount);
}

export function warningsOf(rows: readonly CaseRow[], stage: WorkStage): WarningView[] {
  const of = reviewedRows(rows).length;
  return pickWarnings(blockersOf(rows) ?? [], stage).map((view) => ({
    kind: view.kind,
    label: view.label,
    count: view.count,
    of,
    solution: view.solutions[0]?.text ?? "",
    caseId: view.solutions[0]?.caseId ?? null,
  }));
}

/** 단계마다의 막히는 곳. 단계를 옮겨 볼 때마다 다시 묻지 않게 한 번에 낸다. */
export function warningsByStageOf(rows: readonly CaseRow[]): Record<WorkStage, WarningView[]> {
  return {
    found: warningsOf(rows, "found"),
    guided: warningsOf(rows, "guided"),
    decided: warningsOf(rows, "decided"),
    applied: warningsOf(rows, "applied"),
    closed: warningsOf(rows, "closed"),
  };
}

/**
 * 탈락 이유를 묶음으로 센다. 묶는 표는 여기 두지 않고 성과 규칙의 함수를 받는다.
 * 이유가 비었거나 이유가 아닌 값(포기)이면 「기타」에 넣지 않고 모르는 건으로 센다.
 */
export function rejectsOf(
  rows: readonly CaseRow[],
  groupOf: FailureGroupOf,
): { kinds: RejectView[]; unknown: number } {
  const groups = new Map<string, number>();
  let unknown = 0;
  for (const row of counted(rows)) {
    if (row.result !== "rejected") continue;
    const label = row.rejectKind === "" ? null : groupOf(row.rejectKind);
    if (label === null) unknown += 1;
    else groups.set(label, (groups.get(label) ?? 0) + 1);
  }
  const kinds = [...groups]
    .map(([label, count]) => ({ label, count }))
    .sort(
      (a, b) =>
        Number(a.label === ETC_LABEL) - Number(b.label === ETC_LABEL) ||
        b.count - a.count ||
        a.label.localeCompare(b.label, "ko"),
    );
  return { kinds, unknown };
}

/** 같은 업체 · 같은 정책에서 앞 도전이 탈락하고 뒤 도전이 선정된 수. */
export function retryWinsOf(rows: readonly CaseRow[]): number {
  const journeys = new Map<string, { firstRejected: number; lastApproved: number }>();
  for (const row of counted(rows)) {
    const key = JSON.stringify([row.customerKey, row.ownerName, row.bucketKey]);
    const seen = journeys.get(key) ?? { firstRejected: Infinity, lastApproved: -Infinity };
    if (row.result === "rejected") seen.firstRejected = Math.min(seen.firstRejected, row.attempt);
    if (row.result === "approved") seen.lastApproved = Math.max(seen.lastApproved, row.attempt);
    journeys.set(key, seen);
  }
  return [...journeys.values()].filter((j) => j.firstRejected < j.lastApproved).length;
}
