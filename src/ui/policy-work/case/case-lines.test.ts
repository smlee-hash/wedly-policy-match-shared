import { describe, expect, it } from "vitest";
import { workCase } from "../work.fixture";
import { draftName, pastLine, savedLine } from "./case-lines";

describe("pastLine — 고객 답 단계", () => {
  const go = { since: "2026-12-22" };

  it("고객이 답한 건과 담당자가 다시 도전하기로 한 건을 가른다", () => {
    const retried = pastLine(workCase("c1", "p1", 4, "go", { ...go, retry: { why: "서류를 보완함", by: "김담당" } }), 3);
    expect(retried).toMatchObject({ tag: "다시 도전하기로 함", text: "서류를 보완함 · 김담당", day: "2026-12-22" });
    expect(pastLine(workCase("c1", "p1", 4, "go", go), 3)?.tag).not.toBe("다시 도전하기로 함");
  });
});

describe("savedLine — 되돌린 단계", () => {
  it("노란 줄로 어느 단계부터 다시 적는지 말하고 비울 답은 없다", () => {
    const item = workCase("c1", "p1", 2, "found", { version: 2 });

    expect(savedLine({ id: item.id, version: 1, kind: "rewind", stage: 2, day: undefined, undo: undefined }, item, 2)).toEqual({
      tag: "되돌린 단계",
      tone: "yellow",
      text: "「안내」부터 다시 적습니다. 앞서 적은 기록은 그대로 있습니다.",
    });
    expect(draftName("rewind", item.id)).toBeNull();
  });
});
