// 신청 칸의 판정 — 무엇이 빠졌는지 하나와, 다 채웠으면 저장할 몸.
import type { ApplyDraft } from "../drafts";
import type { SlotAction } from "../journey-api";

export type ApplyMissing = "file" | "day" | "kind" | "reason" | "memo";

export interface ApplyGiven {
  today: string;
  /** 이은 신청에 적힌 날. 잇지 않았거나 날이 없으면 null. */
  linkedDay: string | null;
  /** 정책 분야로도 이은 신청으로도 종류를 알 수 없어 사람에게 묻는가. */
  askKind: boolean;
}

export interface ApplyCheck {
  /** 아직 저장할 수 없는 까닭. 저장할 수 있으면 빈 글. */
  why: string;
  empty: ApplyMissing | null;
  /** 파일을 아직 안 올렸으면 `uploadId` 는 저장할 때 채운다. */
  action: Extract<SlotAction, { action: "apply" | "decide" }> | null;
}

/** 날짜 칸에 보이는 날. */
export const appliedDay = (draft: ApplyDraft, given: Pick<ApplyGiven, "today" | "linkedDay">): string => draft.day ?? given.linkedDay ?? given.today;

const lack = (empty: ApplyMissing, why: string): ApplyCheck => ({ why, empty, action: null });

function excludeCheck({ why, memo }: ApplyDraft): ApplyCheck {
  if (!why) return lack("reason", "이유를 골라 주세요.");
  const other = why === "기타" ? memo.trim() : "";
  if (why === "기타" && !other) return lack("memo", "어떤 이유인지 적어 주세요.");
  return { why: "", empty: null, action: { action: "decide", decision: "exclude", dismissReason: why, ...(other && { memo: other }) } };
}

export function applyCheck(draft: ApplyDraft, given: ApplyGiven): ApplyCheck {
  if (draft.mode === "exclude") return excludeCheck(draft);
  const receiptNo = draft.receiptNo.trim();
  if (!draft.file && !receiptNo) return lack("file", "접수증 파일이나 접수 번호를 넣어야 신청으로 바뀝니다.");
  const appliedOn = appliedDay(draft, given);
  if (!appliedOn) return lack("day", "신청한 날을 골라 주세요.");
  if (appliedOn > given.today) return lack("day", "신청 날짜는 오늘까지만 고를 수 있습니다.");
  if (given.askKind && !draft.kind) return lack("kind", "정책 종류를 골라 주세요.");
  return {
    why: "",
    empty: null,
    action: { action: "apply", uploadId: draft.file?.id ?? null, receiptNo, appliedOn, kind: given.askKind ? draft.kind : null },
  };
}
