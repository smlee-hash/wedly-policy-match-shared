/**
 * 「정책별 노하우」 통로가 내는 답의 모양(설계 4.2) — 화면은 이 타입만 보고 그린다.
 *
 * 숫자를 볼 수 없는 사람의 답에는 숫자 칸이 아예 없다. 그래서 화면은 숫자가 있는지부터 보아야 한다.
 */
import type { FitProposal } from "./fit-check";
import type { CaseProposal, TipProposal, TipView } from "./tips";
import type { BlockerView, CaseForPolicy, CaseForWork, WarningView, WorkStage } from "./types";

export type ShownWarning = Omit<WarningView, "count" | "of"> & Partial<Pick<WarningView, "count" | "of">>;
export type ShownBlocker = Omit<BlockerView, "count"> & Partial<Pick<BlockerView, "count">>;

/** 건 기준 답 — 작업판의 「비슷한 사례」. */
export interface KnowhowForWork extends Omit<CaseForWork, "warnings" | "warningsByStage"> {
  warnings: ShownWarning[];
  warningsByStage: Record<WorkStage, ShownWarning[]>;
}

export interface KnowhowHead {
  /** 끝난 건 수. 3건 전이거나 숫자를 볼 수 없으면 null. */
  cases: number | null;
  updatedAt: string | null;
  /** 보이는 요령·사례를 마지막으로 확인한 날과 사람. */
  checkedAt: string | null;
  checkedByName: string | null;
}

/** 정책 기준 답 — 「정책」 탭의 노하우. */
export interface KnowhowForPolicy extends Omit<CaseForPolicy, "blockers"> {
  blockers: ShownBlocker[] | null;
  tips: TipView[];
  head: KnowhowHead;
  /** 새 제안. 반영할 수 있는 사람의 답에만 있다. */
  proposals?: (TipProposal | CaseProposal | FitProposal)[];
}
