/**
 * 요령과 제안의 상태 규칙(순수 함수). 밖으로 나가는 모양은 칸을 하나씩 적는다 — 누른 사람 이름은 싣지 않는다.
 */
import { readStrings } from "./bands";
import { parseCaseText, parseDraft, readFlags, type KnowhowCaseRecord, type KnowhowTipRecord } from "./db";
import type { CaseBands, CaseResult, CaseText } from "./types";

export const MAX_TIPS = 5;
/** 실행 계획 한 건에 넣는 요령 수. */
const PLAN_TIPS = 3;
/** 글 일감이 끝나지 않아도 돌아보기 뒤 이만큼 지나면 사람이 볼 수 있게 올린다. */
const DRAFT_WAIT_MS = 24 * 60 * 60 * 1000;

export interface TipView {
  id: string;
  text: string;
  status: "ok" | "recheck";
  flaggedAt?: string;
  flaggedByMe: boolean;
  version: number;
}

export interface TipProposal {
  id: string;
  kind: "tip";
  /** 고칠 요령일 때만 — 고칠 줄과 지금 문장. */
  tipId?: string;
  now?: string;
  next: string;
  basis?: { cases: number; flags: number };
  version: number;
}

export interface CaseProposal {
  id: string;
  kind: "case";
  result: CaseResult;
  bands: CaseBands;
  /** 돌아보기 원문. 관리자에게만 간다. */
  raw: CaseText;
  blocker: string;
  solution: string;
  /** 이미 「사례」에 보이는 줄을 다시 보는 제안인가. 반영하면 늘지 않고 글이 바뀐다. */
  isShared: boolean;
  version: number;
}

export function isShownTip(row: KnowhowTipRecord): boolean {
  return !row.retiredAt && (row.status === "ok" || row.status === "recheck");
}

export function tipView(row: KnowhowTipRecord, viewerKey: string): TipView {
  const view: TipView = {
    id: row.id,
    text: row.text,
    status: row.status === "recheck" ? "recheck" : "ok",
    flaggedByMe: readFlags(row.flags).some((flag) => flag.key === viewerKey),
    version: row.version,
  };
  if (view.status === "recheck" && row.flaggedAt) view.flaggedAt = row.flaggedAt.toISOString();
  return view;
}

/** 보이는 요령 줄. 차례는 sortOrder → 만든 때 → id, 다섯 줄까지. */
export function shownTipRows(rows: readonly KnowhowTipRecord[]): KnowhowTipRecord[] {
  return rows
    .filter(isShownTip)
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    )
    .slice(0, MAX_TIPS);
}

export function visibleTips(rows: readonly KnowhowTipRecord[], viewerKey: string): TipView[] {
  return shownTipRows(rows).map((row) => tipView(row, viewerKey));
}

/** 실행 계획에 넣는 요령 글. 화면에 보이는 줄 가운데 「확인됨」만 — 「확인 중」인 요령은 그동안 쓰지 않는다. */
export function confirmedTipTexts(rows: readonly KnowhowTipRecord[]): string[] {
  return shownTipRows(rows)
    .filter((row) => row.status === "ok")
    .map((row) => row.text.trim())
    .filter(Boolean)
    .slice(0, PLAN_TIPS);
}

export function hasTipProposal(row: KnowhowTipRecord): boolean {
  if (row.retiredAt) return false;
  return row.status === "proposed" || row.status === "recheck" || Boolean(row.nextText?.trim());
}

/** `showCounts` 가 false 면 근거 건수를 싣지 않는다. */
export function tipProposal(row: KnowhowTipRecord, showCounts: boolean): TipProposal {
  const next = row.nextText?.trim() ? row.nextText : row.text;
  const view: TipProposal =
    row.status === "proposed"
      ? { id: row.id, kind: "tip", next, version: row.version }
      : { id: row.id, kind: "tip", tipId: row.id, now: row.text, next, version: row.version };
  if (showCounts) {
    const cases = new Set(readStrings(row.sourceCaseIds));
    if (row.proposedFromCaseId) cases.add(row.proposedFromCaseId);
    view.basis = { cases: cases.size, flags: readFlags(row.flags).length };
  }
  return view;
}

/** 관리자가 봐야 하는 사례인가: 돌아보기 · 결과가 있고 숨기지 않았으며, 새 글이거나 원본이 바뀌었다. */
export function caseProposalDue(row: KnowhowCaseRecord, now: Date): boolean {
  if (!row.reviewedAt || !row.result || row.hiddenAt) return false;
  if (row.sourceChangedAt) return true;
  if (row.shareStatus !== "none" && row.shareStatus !== "draft") return false;
  if (row.writeStatus === "ready" || row.writeStatus === "failed") return true;
  return now.getTime() - row.reviewedAt.getTime() >= DRAFT_WAIT_MS;
}

/** 고쳐 낼 첫 글. 확인한 뒤에 새로 만든 초안이 있으면 초안, 아니면 확인한 글. */
export function proposalText(row: KnowhowCaseRecord): CaseText {
  const draft = parseDraft(row.draft);
  const fresh = !row.confirmedAt || (row.draftedAt !== null && row.draftedAt > row.confirmedAt);
  const shared = parseCaseText(row.shared);
  return (fresh ? (draft ?? shared) : (shared ?? draft)) ?? { blocker: "", solution: "" };
}
