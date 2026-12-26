import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../kinds";
import { factsOf } from "./facts";
import { hasScript } from "./key";

const used = DUTY_KINDS.flatMap(({ kind, reasons }) =>
  reasons.filter((reason) => hasScript(kind, reason)).map((reason) => ({ kind, reason })),
);
const COMMON = factsOf("없는 종류", "x").length;

describe("바로 답할 수 있는 사실", () => {
  it.each(used)("$kind.$reason — 그 일에만 맞는 사실이 셋 이상이다", ({ kind, reason }) => {
    expect(factsOf(kind, reason).length - COMMON).toBeGreaterThanOrEqual(3);
  });

  it("까닭에 맞는 사실이 있으면 그것을 쓴다", () => {
    expect(factsOf("received", "guaranteed_waiting").join(" ")).toContain("은행 대출이 실행되면");
    expect(factsOf("received", "selected_waiting").join(" ")).not.toContain("은행 대출");
  });

  it("숫자와 미루는 말이 없다", () => {
    const all = used.flatMap(({ kind, reason }) => factsOf(kind, reason)).join(" ");
    expect(all).not.toMatch(/\p{N}/u);
    expect(all).not.toContain("확인한 뒤");
  });
});

describe("고객 상황에 따라 틀린 말이 되지 않는 사실", () => {
  const facts = (kind: string, reason: string, slots: readonly string[] = []) => factsOf(kind, reason, slots).join(" ");
  const CLOSES = ["신청 마감일", "지원금 이름"];

  it.each(["first_guide", "guide", "answer", "apply"])("%s — 마감일이 있으면 마감일을 말하고 미루라고 하지 않는다", (kind) => {
    const said = facts(kind, "x", CLOSES);
    expect(said).toContain("{{신청 마감일}}");
    expect(said).not.toMatch(/바로 정하지|회사 일정에 맞춰/);
  });

  it.each(["first_guide", "guide", "answer", "apply"])("%s — 마감일이 없으면 예산이 다 쓰여 일찍 끝날 수 있다고 말한다", (kind) => {
    const said = facts(kind, "x", ["지원금 이름"]);
    expect(said).toContain("예산이 다 쓰이면 일찍 끝날 수 있다");
    expect(said).not.toMatch(/바로 정하지|회사 일정에 맞춰/);
  });

  it("정책 이름을 모르면 마감이 없다고 하지 않는다", () => {
    expect(facts("guide", "turn")).toContain("마감이 있는 정책이면");
    expect(facts("guide", "turn")).not.toContain("바로 정하지");
  });

  it.each(used)("$kind.$reason — 서류가 없다고 하지 않고, 약정·보증서는 그 순서가 있는 일에만 있다", ({ kind, reason }) => {
    const said = facts(kind, reason, CLOSES) + facts(kind, reason);
    expect(said).not.toMatch(/(?:서류|준비하실 것)[^.]*없(?:다|습니다)/);
    if (kind !== "contract" && reason !== "guaranteed_waiting") expect(said).not.toMatch(/약정|보증서/);
  });

  it("입금 확인 문서의 쓰임은 금액까지 말하고, 성공보수는 비율을 알 때만 말한다", () => {
    expect(facts("received", "selected_waiting")).toContain("날과 금액");
    expect(facts("received", "selected_waiting")).not.toContain("성공보수");
    expect(facts("received", "guaranteed_waiting", ["성공보수 비율"])).toContain("성공보수도 이 금액으로 계산");
  });
});
