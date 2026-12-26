import { describe, expect, it } from "vitest";
import type { SentLetter } from "../work-api";
import { letterToast, whenText } from "./today-letter";
import type { SavePlan } from "./today-outs";

const TODAY = "2026-12-24";
const plan = (label: string) => ({ label, after: "다음 할 일은 12월 28일(월)에 나와요." }) as SavePlan;
const sent = (state: SentLetter["state"], at: string): SentLetter => ({ sendId: "k1", state, at, cancelUntil: at });

describe("글이 나가는 시각", () => {
  it("한국 시각으로 오늘 · 내일 · 날짜를 말한다", () => {
    expect(whenText("2026-12-24T09:30:00.000Z", TODAY)).toBe("오늘 오후 6시 30분");
    expect(whenText("2026-12-25T00:00:00.000Z", TODAY)).toBe("내일 오전 9시");
    // 세계 표준시로는 아직 24일이지만 한국은 25일이다.
    expect(whenText("2026-12-24T15:30:00.000Z", TODAY)).toMatch(/^내일 /);
    expect(whenText("2026-12-28T00:00:00.000Z", TODAY)).toBe("12월 28일(월) 오전 9시");
  });

  it("모르는 시각은 지어내지 않는다", () => {
    expect([whenText(null, TODAY), whenText("곧", TODAY)]).toEqual(["", ""]);
  });
});

describe("저장한 뒤의 알림", () => {
  it("상호가 비면 가운뎃점부터 시작하지 않는다", () => {
    expect(letterToast("", plan("통화함"), null, TODAY).text).toBe("통화함");
    expect(letterToast(" ", plan("문자 보냄"), sent("scheduled", "2026-12-25T00:00:00.000Z"), TODAY).text).toBe("내일 오전 9시에 보내요");
  });

  it("바로 나가는 글만 보냈다고 말한다", () => {
    expect(letterToast("가나다식품", plan("문자 보냄"), sent("waiting", "2026-12-24T01:00:10.000Z"), TODAY).text).toBe("가나다식품 · 문자 보냄");
    expect(letterToast("가나다식품", plan("문자 보냄"), sent("scheduled", "2026-12-25T00:00:00.000Z"), TODAY).text).toBe("가나다식품 · 내일 오전 9시에 보내요");
    expect(letterToast("가나다식품", plan("문자 보냄"), sent("scheduled", "모름"), TODAY).text).toBe("가나다식품 · 아침에 보내요");
  });

  it("다른 결과와 함께 보낸 글은 결과를 먼저 말하고 나가는 때를 덧붙인다", () => {
    expect(letterToast("가나다식품", plan("떨어짐 · 문자로 알림"), sent("scheduled", "2026-12-25T00:00:00.000Z"), TODAY)).toEqual({
      text: "가나다식품 · 떨어짐 · 문자로 알림",
      note: "글은 내일 오전 9시에 가요. 다음 할 일은 12월 28일(월)에 나와요.",
    });
    expect(letterToast("가나다식품", plan("서류를 다 받음"), null, TODAY)).toEqual({ text: "가나다식품 · 서류를 다 받음", note: "다음 할 일은 12월 28일(월)에 나와요." });
  });
});
