import { describe, expect, it, vi } from "vitest";
import type { CaseFit } from "../../../serve/policy-work/types";
import { mountTree, textOf } from "../../policy-deadline/test-kit";
import { policy } from "../work.fixture";
import { type AnswerDraft, answerCheck, EMPTY_DRAFT, StageInfo } from "./StageForm";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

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

describe("StageInfo 판정 글", () => {
  const info = (stage: 1 | 2, fit: CaseFit) => textOf(mountTree(<StageInfo stage={stage} fit={fit} policy={policy("p1")} onMissed={null} />).tree);

  it("판정이 끝난 건만 신청할 수 있다고 한다", () => {
    expect(info(1, "can-apply")).toContain("신청할 수 있습니다");
    expect(info(1, "reading")).toContain("AI가 조건을 확인하고 있습니다");
    expect(info(1, "not-fit")).toContain("지금 조건으로는 맞지 않습니다");
    for (const fit of ["reading", "not-fit"] as const) expect(info(1, fit)).not.toContain("모두 확인했습니다");
  });

  it("안내 단계라도 판정이 안 끝났거나 안 맞게 된 정책은 알려 주라고 하지 않는다", () => {
    expect(info(2, "can-apply")).toContain("전화해서 이 정책을 알려 주세요");
    for (const fit of ["reading", "not-fit"] as const) expect(info(2, fit)).not.toContain("알려 주세요");
  });
});
