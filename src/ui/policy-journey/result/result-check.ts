// 결과 칸의 판단 — 결과 → 탈락한 이유 → 날 차례로 빠진 것 하나만 알린다.
import type { JourneyResult } from "../../../serve/policy-journey/rules";
import type { ResultDraft } from "../drafts";
import type { PickedFile, SlotAction } from "../journey-api";

export const DATE_LABEL: Record<JourneyResult, string> = { approved: "선정된 날", rejected: "탈락한 날", dropped: "포기한 날" };

export const OTHER_REASON = "기타";

export interface ResultCheck {
  why: string;
  /** 빠진 칸. */
  empty: "result" | "reason" | "day" | null;
  /** 저장할 본문. 올릴 파일의 번호는 저장할 때 `uploadIds` 에 넣는다. */
  action: Extract<SlotAction, { action: "result" }> | null;
  file: PickedFile | null;
}

const lacking = (why: string, empty: ResultCheck["empty"]): ResultCheck => ({ why, empty, action: null, file: null });

export function checkResult(draft: ResultDraft, today: string): ResultCheck {
  const { result, category, file } = draft;
  if (result === null) return lacking("결과를 골라 주세요.", "result");
  const on = draft.day ?? today;
  const noDay = () => lacking(`${DATE_LABEL[result]}을 골라 주세요.`, "day");
  const ready = (action: ResultCheck["action"], upload: PickedFile | null): ResultCheck => ({ why: "", empty: null, action, file: upload });

  if (result === "rejected") {
    if (category === null) return lacking("탈락한 이유를 골라 주세요.", "reason");
    if (!on) return noDay();
    // 탈락에는 파일 칸이 없다 — 「선정」을 골랐을 때 붙인 파일을 모르게 싣지 않는다.
    return ready({ action: "result", result, on, reason: { category, said: draft.said.trim() }, uploadIds: [] }, null);
  }
  if (!on) return noDay();
  if (result === "approved") {
    return ready({ action: "result", result, on, amount: draft.amount.replace(/\D/g, "") || null, uploadIds: [] }, file);
  }
  const memo = draft.dropWhy === OTHER_REASON ? draft.dropMemo.trim() : "";
  const said = memo ? `${OTHER_REASON}: ${memo}` : draft.dropWhy;
  return ready({ action: "result", result, on, reason: said ? { said } : null, uploadIds: [] }, null);
}
