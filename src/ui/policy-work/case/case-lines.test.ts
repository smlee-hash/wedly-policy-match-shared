import { describe, expect, it } from "vitest";
import { workCase } from "../work.fixture";
import { pastLine } from "./case-lines";

describe("pastLine — 고객 답 단계", () => {
  const go = { since: "2026-12-22" };

  it("고객이 답한 건과 담당자가 다시 도전하기로 한 건을 가른다", () => {
    const retried = pastLine(workCase("c1", "p1", 4, "go", { ...go, retry: { why: "서류를 보완함", by: "김담당" } }), 3);
    expect(retried).toMatchObject({ tag: "다시 도전하기로 함", text: "서류를 보완함 · 김담당", day: "2026-12-22" });
    expect(pastLine(workCase("c1", "p1", 4, "go", go), 3)?.tag).not.toBe("다시 도전하기로 함");
  });
});
