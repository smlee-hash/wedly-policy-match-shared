// 결과 칸의 판단 — 결과 → 탈락한 이유 → 날 → 금액 차례로 빠지거나 틀린 것 하나만 알린다.
import type { JourneyResult } from "../../../serve/policy-journey/rules";
import type { ResultDraft } from "../drafts";
import type { PickedFile, SlotAction } from "../journey-api";

export const DATE_LABEL: Record<JourneyResult, string> = { approved: "선정된 날", rejected: "탈락한 날", dropped: "포기한 날" };

export const OTHER_REASON = "기타";

export interface ResultCheck {
  why: string;
  /** 빠지거나 틀린 칸. */
  empty: "result" | "reason" | "day" | "amount" | null;
  /** 저장할 본문. 올릴 파일의 번호는 저장할 때 `uploadIds` 에 넣는다. */
  action: Extract<SlotAction, { action: "result" }> | null;
  file: PickedFile | null;
}

const lacking = (why: string, empty: ResultCheck["empty"]): ResultCheck => ({ why, empty, action: null, file: null });

/** 원 단위로 적은 금액. 안 적었으면 null, 숫자로 읽을 수 없으면 undefined — 「5000만원」을 5,000원으로 저장하지 않는다. */
function wonOf(text: string): string | null | undefined {
  const bare = text.replace(/\s/g, "");
  if (!bare) return null;
  const digits = bare.replace(/원$/, "");
  return /^(\d+|\d{1,3}(,\d{3})+)$/.test(digits) ? digits.replace(/,/g, "") : undefined;
}

export interface ResultGiven {
  today: string;
  /** 신청한 날. 모르면 null. */
  appliedOn: string | null;
}

export function checkResult(draft: ResultDraft, { today, appliedOn }: ResultGiven): ResultCheck {
  const { result, category, file } = draft;
  if (result === null) return lacking("결과를 골라 주세요.", "result");
  const on = draft.day ?? today;
  let wrongDay = "";
  if (!on) wrongDay = `${DATE_LABEL[result]}을 골라 주세요.`;
  else if (on > today) wrongDay = "결과 날짜는 오늘까지만 고를 수 있습니다.";
  else if (appliedOn && on < appliedOn) wrongDay = "결과 날짜는 신청 날짜보다 앞설 수 없습니다.";
  const ready = (action: ResultCheck["action"], upload: PickedFile | null): ResultCheck => ({ why: "", empty: null, action, file: upload });

  if (result === "rejected") {
    if (category === null) return lacking("탈락한 이유를 골라 주세요.", "reason");
    if (wrongDay) return lacking(wrongDay, "day");
    // 탈락에는 파일 칸이 없다 — 「선정」을 골랐을 때 붙인 파일을 모르게 싣지 않는다.
    return ready({ action: "result", result, on, reason: { category, said: draft.said.trim() }, uploadIds: [] }, null);
  }
  if (wrongDay) return lacking(wrongDay, "day");
  if (result === "approved") {
    const amount = wonOf(draft.amount);
    if (amount === undefined) return lacking("받는 금액은 원 단위 숫자로만 적어 주세요. 예: 50000000", "amount");
    return ready({ action: "result", result, on, amount, uploadIds: [] }, file);
  }
  const memo = draft.dropWhy === OTHER_REASON ? draft.dropMemo.trim() : "";
  const said = memo ? `${OTHER_REASON}: ${memo}` : draft.dropWhy;
  return ready({ action: "result", result, on, reason: said ? { said } : null, uploadIds: [] }, null);
}
