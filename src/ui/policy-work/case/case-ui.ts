// 한 건 화면이 기억하는 것 — 화면에서 보고 있는 것과, 보관함에 맡기는 적던 답의 처음 모양.
import type { WorkStage } from "../../../serve/policy-work/stage";
import { type AnswerDraft, EMPTY_DRAFT } from "./StageForm";

/** 한 건에서 보고 있는 것. 정책을 바꿨다 돌아와도 남는다. 적던 글은 `view.drafts` 에 둔다. */
export interface CaseUi {
  /** 눌러서 보는 단계. null 이면 지금 단계. */
  view: WorkStage | null;
  /** 「다음: 안내」 — 기록 없이 안내 단계로 넘어갔다. */
  advanced: boolean;
  reopened: boolean;
  /** 저장한 뒤에 다시 적기 시작했다. */
  touched: boolean;
  panel: "delay" | "stuck" | null;
  error: { text: string; stale: boolean } | null;
  log: boolean;
}

export const FRESH: CaseUi = { view: null, advanced: false, reopened: false, touched: false, panel: null, error: null, log: false };

/** 적던 답. `direct` 는 「전화를 안 받음」으로 온 고객 답 — 앞 단계 안내 글을 붙이지 않는다. */
export const freshAnswer = (): { draft: AnswerDraft; direct: boolean } => ({ draft: EMPTY_DRAFT, direct: false });
