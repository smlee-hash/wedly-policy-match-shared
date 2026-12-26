import { describe, expect, it } from "vitest";
import { TODAY } from "../case.fixture";
import { freshResult, type ResultDraft } from "../drafts";
import { checkResult, type ResultGiven } from "./result-check";

const check = (over: Partial<ResultDraft> = {}, given: Partial<ResultGiven> = {}) =>
  checkResult({ ...freshResult(), ...over }, { today: TODAY, appliedOn: null, ...given });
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

describe("서버가 받지 않을 값은 저장하기 전에 알린다", () => {
  const LATE = "결과 날짜는 오늘까지만 고를 수 있습니다.";
  const EARLY = "결과 날짜는 신청 날짜보다 앞설 수 없습니다.";

  it.each(["approved", "rejected", "dropped"] as const)("%s 의 날은 신청한 날부터 오늘까지다", (result) => {
    const why = (day: string, appliedOn: string | null = "2026-12-10") => {
      const { why: text, empty, action } = check({ result, category: "score", day }, { today: "2026-12-26", appliedOn });
      expect([empty, action === null]).toEqual(text ? ["day", true] : [null, false]);
      return text;
    };
    expect([why("2026-12-27"), why("2026-12-26"), why("2026-12-10"), why("2026-12-09")]).toEqual([LATE, "", "", EARLY]);
    // 신청한 날을 못 읽었으면 서버에 맡긴다.
    expect(why("2026-12-09", null)).toBe("");
  });

  it.each(["5000만원", "1.5억", "5천만", "-1000", "1000.5", "원", "50,00", "1,2000", ",100", "약 100"])("금액 「%s」 은 숫자만 골라 저장하지 않는다", (amount) => {
    expect(check({ result: "approved", amount })).toEqual({ why: "받는 금액은 원 단위 숫자로만 적어 주세요. 예: 50000000", empty: "amount", action: null, file: null });
  });

  it.each([
    ["1,200,000원", "1200000"],
    [" 50000000 ", "50000000"],
    ["50 000 000", "50000000"],
    ["120,000", "120000"],
    ["   ", null],
  ])("금액 「%s」 은 %s", (amount, won) => {
    expect(check({ result: "approved", amount }).action).toMatchObject({ amount: won });
  });

  it("선정이 아니면 적다 만 금액을 보지 않는다", () => {
    expect(check({ result: "rejected", category: "score", amount: "5000만원" }).why).toBe("");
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

  it("선정: 적은 날을 쓰고 금액은 쉼표와 「원」을 뺀다", () => {
    expect(check({ result: "approved", day: "2026-12-20", amount: "1,200,000원" }).action).toEqual({
      action: "result",
      result: "approved",
      on: "2026-12-20",
      amount: "1200000",
      uploadIds: [],
    });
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
