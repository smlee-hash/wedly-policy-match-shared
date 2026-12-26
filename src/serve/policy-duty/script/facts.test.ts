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
