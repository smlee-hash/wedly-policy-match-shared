import { IoBusiness, IoCall, IoChatbubble, IoClipboard, IoDocumentText, IoFlag } from "react-icons/io5";
import { describe, expect, it } from "vitest";
import { dutyIcon } from "./duty-icon";

describe("할 일 제목 앞 그림", () => {
  it.each([
    [IoBusiness, ["owner"]],
    [IoCall, ["first_contact", "first_guide", "promise", "set_date", "check_in"]],
    [IoDocumentText, ["basics", "docs"]],
    [IoFlag, ["contract", "received", "invoice", "paid"]],
  ])("일의 종류로 고른다(%#)", (icon, kinds) => {
    // 연락 방법이 무엇이든 그림은 종류를 따른다.
    for (const kind of kinds) expect([dutyIcon({ kind, contact: "talk" }), dutyIcon({ kind, contact: null })]).toEqual([icon, icon]);
  });

  it("정해 두지 않은 일은 연락 방법을 따르고, 그것도 없으면 할 일 그림이다", () => {
    expect(dutyIcon({ kind: "proof", contact: "docs" })).toBe(IoDocumentText);
    expect(dutyIcon({ kind: "proof", contact: "talk" })).toBe(IoChatbubble);
    expect(dutyIcon({ kind: "새 종류", contact: null })).toBe(IoClipboard);
    expect(dutyIcon({ kind: "constructor", contact: null })).toBe(IoClipboard);
  });
});
