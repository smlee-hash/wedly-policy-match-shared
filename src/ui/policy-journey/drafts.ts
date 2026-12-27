// 저장하기 전의 글. 화면 보관함(`work-drafts`)에 두므로 단계를 옮겼다 와도, 되돌려도 남는다.
// `fresh…` 는 늘 같은 함수여야 한다 — `useDraft` 가 함수가 바뀌면 다시 만든다.
import type { FailureCategory } from "../../customer-outcome/failure";
import type { OutcomeKind } from "../../customer-outcome/judgment";
import type { BlockerKind } from "../../serve/policy-journey/codes";
import type { JourneyResult } from "../../serve/policy-journey/rules";
import type { PickedFile } from "./journey-api";

/** 날짜 칸. null 이면 손대지 않아 미리 채운 날을 쓰고, 빈 글이면 지운 것이다. */
type DayDraft = string | null;

export interface ApplyDraft {
  mode: "apply" | "exclude";
  file: PickedFile | null;
  receiptNo: string;
  day: DayDraft;
  kind: OutcomeKind | null;
  /** 신청하지 않는 이유와 「기타」에 적은 글. */
  why: string;
  memo: string;
}

export const freshApply = (): ApplyDraft => ({ mode: "apply", file: null, receiptNo: "", day: null, kind: null, why: "", memo: "" });

export interface ResultDraft {
  result: JourneyResult | null;
  /** 올라온 파일 물음에 「네」라고 답해 고른 결과인가. */
  fromFile: boolean;
  /** 탈락한 이유. 큰 묶음만 골랐으면 그 묶음의 값이다. */
  category: FailureCategory | null;
  /** 포기한 이유와 「기타」에 적은 글. */
  dropWhy: string;
  dropMemo: string;
  day: DayDraft;
  amount: string;
  /** 기관이 말한 내용. */
  said: string;
  file: PickedFile | null;
}

export const freshResult = (): ResultDraft => ({
  result: null,
  fromFile: false,
  category: null,
  dropWhy: "",
  dropMemo: "",
  day: null,
  amount: "",
  said: "",
  file: null,
});

export interface ReviewText {
  blockerKinds: BlockerKind[];
  blockerNote: string;
  solvedNote: string;
  tip: string;
}

export interface ReviewDraft {
  /** null 이면 저장된 돌아보기를 보이고, 저장된 것이 없으면 적는 칸을 보인다. */
  mode: "edit" | "retry" | null;
  /** null 이면 손대지 않은 것이라 저장된 돌아보기의 글로 채운다. */
  text: ReviewText | null;
  /** 다시 도전할 때 달라진 점. */
  reason: string;
}

export const freshReview = (): ReviewDraft => ({ mode: null, text: null, reason: "" });
