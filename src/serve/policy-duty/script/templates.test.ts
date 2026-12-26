// 문장 틀을 고르는 차례 — 글 자료를 표식만 있는 가짜로 바꿔 본다.
import { describe, expect, it, vi } from "vitest";
import { key } from "./line.fixture";
import { templateOf } from "./templates";

vi.mock("./templates.data", () => {
  const made = (mark: string, extra = "") => ({ call: [mark, extra, "", ""], asks: [], sms: "", missed: "" });
  return {
    SCRIPT_TEMPLATES: {
      "docs.materials_missing.again": [made("까닭-다시")],
      "docs.again": [made("종류-다시")],
      "docs.materials_missing": [made("까닭")],
      docs: [made("종류-서류", "{{받을 서류}}"), made("종류")],
      "apply.apply_before_close": [made("마감", "{{신청 마감일}}")],
      바탕: [made("바탕")],
    },
  };
});

const chosen = (over: Parameters<typeof key>[0]) => templateOf(key(over)).call[0];

describe("고르는 차례", () => {
  it("다시 부탁이면 다시 글을 먼저 찾는다", () => {
    expect(chosen({ again: true })).toBe("까닭-다시");
    expect(chosen({ again: true, reason: "call_docs" })).toBe("종류-다시");
  });

  it("처음 부탁이면 까닭 글, 종류 글, 바탕 글 차례다", () => {
    expect(chosen({})).toBe("까닭");
    expect(chosen({ reason: "call_docs" })).toBe("종류-서류");
    expect(chosen({ kind: "guide", reason: "turn" })).toBe("바탕");
  });

  it("글이 쓰는 값이 없으면 다음 글로 넘어간다", () => {
    expect(chosen({ reason: "call_docs", slots: "담당자,상호" })).toBe("종류");
    expect(chosen({ kind: "apply", reason: "apply_before_close", slots: "담당자,상호" })).toBe("바탕");
    expect(chosen({ kind: "apply", reason: "apply_before_close", slots: "담당자,상호,신청 마감일" })).toBe("마감");
  });
});
