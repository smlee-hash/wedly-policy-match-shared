// 6단계에서 무엇을 그리고, 무엇이 빠졌고, 무엇을 저장할지.
import { BLOCKER_KINDS, type BlockerKind } from "../../../serve/policy-journey/codes";
import type { JourneyViewRow, ReviewView } from "../../../serve/policy-journey/read";
import type { WorkCase } from "../../../serve/policy-work/types";
import type { ReviewDraft, ReviewText } from "../drafts";
import type { SlotAction } from "../journey-api";
import type { CaseRead } from "../types";

export const NOTE_MAX = 500;

interface Check<Field extends string> {
  why: string;
  empty: Field | null;
  action: SlotAction | null;
}

/** 저장된 열쇠 가운데 아는 것만, 정해진 차례로. */
export const knownKinds = (kinds: readonly string[]): BlockerKind[] => BLOCKER_KINDS.filter((kind) => kinds.includes(kind));

export const savedText = (review: ReviewView | null): ReviewText => ({
  blockerKinds: knownKinds(review?.blockerKinds ?? []),
  blockerNote: review?.blockerNote ?? "",
  solvedNote: review?.solvedNote ?? "",
  tip: review?.tip ?? "",
});

export function reviewCheck(text: ReviewText, reviewVersion: number | null): Check<"tip"> {
  const tip = text.tip.trim();
  if (!tip) return { why: "다음에 쓸 요령을 한 줄 적어 주세요.", empty: "tip", action: null };
  return {
    why: "",
    empty: null,
    action: {
      action: "review",
      blockerKinds: text.blockerKinds,
      blockerNote: text.blockerNote.trim(),
      solvedNote: text.solvedNote.trim(),
      tip,
      reviewVersion,
    },
  };
}

export function retryCheck(reason: string): Check<"reason"> {
  const trimmed = reason.trim();
  if (!trimmed) return { why: "달라진 점을 한 줄 적어 주세요.", empty: "reason", action: null };
  return { why: "", empty: null, action: { action: "retry", reason: trimmed } };
}

/** 끝난 건을 다시 하는 길. 신청하지 않은 건은 도전한 적이 없어 고객 답부터 다시 받는다. */
export function againOf(item: Pick<WorkCase, "place" | "result">, row: Pick<JourneyViewRow, "result"> | null): "retry" | "reopen" | null {
  if (item.place === "declined") return "reopen";
  const result = row?.result ?? item.result;
  return result === "rejected" || result === "dropped" ? "retry" : null;
}

export type ReviewShown = "none" | "wait" | "form" | "done" | "retry";

export function shownOf(
  item: Pick<WorkCase, "place" | "finished" | "result">,
  read: Pick<CaseRead, "status" | "view" | "row">,
  mode: ReviewDraft["mode"],
): ReviewShown {
  if (item.place !== "lost" && item.place !== "won" && item.place !== "declined") return "none";
  // 끝난 건은 저장된 돌아보기가 곧 온다. 못 읽었으면 빈 칸을 보이지 않되, 「신청 안 함」은 다시 열 수 있어야 한다.
  if (!read.view && item.finished) {
    if (read.status === "loading") return "wait";
    if (item.place !== "declined") return "none";
  }
  if (mode === "retry" && againOf(item, read.row) === "retry") return "retry";
  return read.row?.review && mode !== "edit" ? "done" : "form";
}

/** 「푼 방법 가져오기」로 붙이거나 되돌린 뒤의 글. 할 수 없으면 null. */
export function filledNote(now: string, { text, undo }: { text: string; undo: boolean }): string | null {
  if (!text) return null;
  if (undo) return now.includes(text) ? now.replace(text, "").replace(/\n{2,}/g, "\n").trim() : null;
  const next = [now.trim(), text].filter(Boolean).join("\n");
  return next.length > NOTE_MAX ? null : next;
}
