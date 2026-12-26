import { describe, expect, it } from "vitest";
import { TODAY } from "../case.fixture";
import { freshResult, type ResultDraft } from "../drafts";
import { checkResult } from "./result-check";

const check = (over: Partial<ResultDraft> = {}) => checkResult({ ...freshResult(), ...over }, TODAY);
const attached = { name: "통보서_예시.pdf", id: "u1", file: null };
const chosen = () => ({ name: "승인서_예시.pdf", id: null, file: new File(["x"], "승인서_예시.pdf") });

describe("결과 저장에 빠진 것 — 결과 → 탈락한 이유 → 날 차례(b2-05)", () => {
  it("결과를 고르지 않았으면 결과부터 알린다", () => {
    expect(check()).toEqual({ why: "결과를 골라 주세요.", empty: "result", action: null, file: null });
  });

  it("탈락은 이유를 고르지 않았으면 날이 비어 있어도 이유부터 알린다", () => {
    expect(check({ result: "rejected", day: "" })).toEqual({ why: "탈락한 이유를 골라 주세요.", empty: "reason", action: null, file: null });
  });

  it.each([
    ["approved", "선정된 날을 골라 주세요."],
    ["rejected", "탈락한 날을 골라 주세요."],
    ["dropped", "포기한 날을 골라 주세요."],
  ] as const)("%s 는 날을 지우면 그 결과의 날을 알린다", (result, why) => {
    expect(check({ result, category: "score", day: "" })).toEqual({ why, empty: "day", action: null, file: null });
  });
});

describe("저장할 본문", () => {
  it("선정: 날은 손대지 않으면 오늘, 금액은 비면 null", () => {
    expect(check({ result: "approved" })).toEqual({
      why: "",
      empty: null,
      action: { action: "result", result: "approved", on: TODAY, amount: null, uploadIds: [] },
      file: null,
    });
  });

  it("선정: 적은 날을 쓰고 금액은 숫자만 남긴다", () => {
    expect(check({ result: "approved", day: "2026-12-20", amount: "1,200,000원" }).action).toEqual({
      action: "result",
      result: "approved",
      on: "2026-12-20",
      amount: "1200000",
      uploadIds: [],
    });
    expect(check({ result: "approved", amount: "원" }).action).toEqual({ action: "result", result: "approved", on: TODAY, amount: null, uploadIds: [] });
  });

  it("탈락: 이유는 고른 값과 기관이 말한 글이다", () => {
    expect(check({ result: "rejected", category: "credit", said: " 점수가 낮다고 함 " }).action).toEqual({
      action: "result",
      result: "rejected",
      on: TODAY,
      reason: { category: "credit", said: "점수가 낮다고 함" },
      uploadIds: [],
    });
  });

  it.each([
    ["", "", null],
    ["고객이 원하지 않음", "", { said: "고객이 원하지 않음" }],
    ["자격이 안 됨", "남은 글", { said: "자격이 안 됨" }],
    ["기타", "", { said: "기타" }],
    ["기타", "  사정이 생김 ", { said: "기타: 사정이 생김" }],
  ])("포기: 이유 「%s」·글 「%s」", (dropWhy, dropMemo, reason) => {
    expect(check({ result: "dropped", dropWhy, dropMemo }).action).toEqual({ action: "result", result: "dropped", on: TODAY, reason, uploadIds: [] });
  });
});

describe("함께 올릴 파일", () => {
  it("선정은 미리 붙은 파일과 사람이 고른 파일을 모두 싣는다", () => {
    const picked = chosen();
    expect(check({ result: "approved", file: attached }).file).toBe(attached);
    expect(check({ result: "approved", file: picked }).file).toBe(picked);
  });

  it("탈락에는 파일 칸이 없어 「선정」에서 붙인 파일도 싣지 않는다", () => {
    expect(check({ result: "rejected", category: "docs", file: attached }).file).toBe(null);
    expect(check({ result: "rejected", category: "docs", file: chosen() }).file).toBe(null);
  });

  it("포기에는 파일을 싣지 않는다", () => {
    expect(check({ result: "dropped", file: chosen() }).file).toBe(null);
  });
});
