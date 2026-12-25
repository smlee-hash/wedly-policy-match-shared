import { describe, expect, it } from "vitest";
import { type AnswerDraft, answerCheck, EMPTY_DRAFT } from "./StageForm";

const rule = { today: "2026-12-24", next: "2026-12-28", limit: { max: "2027-01-28", closesOn: "2027-01-29" }, isDayOff: (day: string) => ["2026-12-25", "2026-12-26", "2026-12-27"].includes(day) };
const check = (draft: Partial<AnswerDraft>) => answerCheck({ ...EMPTY_DRAFT, ...draft }, rule);

describe("answerCheck", () => {
  it("고르기 전에는 「저장하기」와 까닭만 있다", () => {
    expect(check({})).toMatchObject({ label: "저장하기", why: "고객 답을 골라 주세요.", save: null });
  });

  it("「기타」는 이유 글을 적어야 하고 메모 앞에 싣는다", () => {
    expect(check({ answer: "no", reason: "기타" }).why).toBe("기타 이유를 적어 주세요.");
    expect(check({ answer: "no", reason: "기타", other: "이전 계획", memo: "메모" }).save).toEqual({ action: "decide", decision: "exclude", dismissReason: "기타", memo: "이전 계획\n메모" });
    expect(check({ answer: "no", reason: "기타", other: "가".repeat(300), memo: "나".repeat(300) }).save).toBeNull();
  });

  it("다시 연락할 날은 쉬는 날이면 저장할 수 없다", () => {
    expect(check({ answer: "hold", day: "2026-12-25" })).toMatchObject({ label: "저장하기", save: null });
    expect(check({ answer: "hold", day: "" }).why).toBe("날짜를 골라 주세요.");
    expect(check({ answer: "hold", day: "2026-12-29" }).label).toBe("저장하고 12/29에 다시 보기");
  });
});
