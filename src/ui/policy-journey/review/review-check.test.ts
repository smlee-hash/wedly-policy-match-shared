import { describe, expect, it } from "vitest";
import type { ReviewText } from "../drafts";
import { againOf, filledNote, knownKinds, NOTE_MAX, retryCheck, reviewCheck, savedText, shownOf } from "./review-check";

const text = (over: Partial<ReviewText> = {}): ReviewText => ({ blockerKinds: [], blockerNote: "", solvedNote: "", tip: "", ...over });

describe("돌아보기 저장 — 요령 하나만 필수", () => {
  it("요령이 비었거나 빈칸뿐이면 까닭과 빠진 칸을 말하고 저장할 것이 없다", () => {
    for (const tip of ["", "   "]) {
      expect(reviewCheck(text({ tip, blockerKinds: ["docs"], solvedNote: "적음" }), null)).toEqual({
        why: "다음에 쓸 요령을 한 줄 적어 주세요.",
        empty: "tip",
        action: null,
      });
    }
  });

  it("요령만 있으면 저장한다. 글 앞뒤 빈칸은 뗀다", () => {
    expect(reviewCheck(text({ tip: " 미리 받기 " }), null)).toEqual({
      why: "",
      empty: null,
      action: { action: "review", blockerKinds: [], blockerNote: "", solvedNote: "", tip: "미리 받기", reviewVersion: null },
    });
    const filled = text({ tip: "미리 받기", blockerKinds: ["docs"], blockerNote: " 서류 ", solvedNote: " 전화 " });
    expect(reviewCheck(filled, 3).action).toEqual({ action: "review", blockerKinds: ["docs"], blockerNote: "서류", solvedNote: "전화", tip: "미리 받기", reviewVersion: 3 });
  });
});

describe("다시 도전 저장 — 달라진 점 하나만 필수", () => {
  it("비면 까닭을 말한다", () => {
    expect(retryCheck("  ")).toEqual({ why: "달라진 점을 한 줄 적어 주세요.", empty: "reason", action: null });
  });

  it("적으면 빈칸을 떼고 저장한다", () => {
    expect(retryCheck(" 서류를 갖췄다 ")).toEqual({ why: "", empty: null, action: { action: "retry", reason: "서류를 갖췄다" } });
  });
});

describe("끝난 건에서 다시 하는 단추", () => {
  it("탈락 · 포기는 다시 도전, 선정은 없다", () => {
    expect(againOf({ place: "lost", result: "rejected" }, null)).toBe("retry");
    expect(againOf({ place: "lost", result: "dropped" }, null)).toBe("retry");
    expect(againOf({ place: "lost", result: null }, { result: "rejected" })).toBe("retry");
    expect(againOf({ place: "won", result: "approved" }, { result: "approved" })).toBe(null);
  });

  it("신청 안 함은 결과에 「포기」가 적혀 있어도 다시 열기다", () => {
    expect(againOf({ place: "declined", result: null }, { result: "dropped" })).toBe("reopen");
  });
});

describe("어느 모습을 그리나", () => {
  const lost = { place: "lost", finished: false, result: "rejected" } as const;
  const done = { place: "lost", finished: true, result: "rejected" } as const;
  const declined = { place: "declined", finished: true, result: null } as const;
  const loading = { status: "loading", view: null, row: null } as const;
  const failed = { status: "error", view: null, row: null } as const;

  it("끝난 단계가 아니면 그리지 않는다", () => {
    for (const place of ["found", "guided", "hold", "go", "applied", "unknown"] as const) {
      expect(shownOf({ place, finished: false, result: null }, loading, null)).toBe("none");
    }
  });

  it("끝나지 않은 건은 읽는 중에도 적는 칸, 끝난 건은 자리표시다", () => {
    expect(shownOf(lost, loading, null)).toBe("form");
    expect(shownOf(done, loading, null)).toBe("wait");
    expect(shownOf(declined, loading, null)).toBe("wait");
  });

  it("끝난 건을 못 읽었으면 빈 칸을 보이지 않는다. 신청 안 함은 다시 열 수 있어야 해 그린다", () => {
    expect(shownOf(done, failed, null)).toBe("none");
    expect(shownOf(declined, failed, null)).toBe("form");
    expect(shownOf(lost, failed, null)).toBe("form");
  });
});

describe("저장된 글 읽기", () => {
  it("모르는 막힌 점은 「기타」로 읽지 않고 뺀다. 차례는 정해진 차례다", () => {
    expect(knownKinds(["other", "zzz", "docs"])).toEqual(["docs", "other"]);
  });

  it("저장된 것이 없거나 글이 빠져 있으면 빈 글이다", () => {
    expect(savedText(null)).toEqual(text());
    expect(savedText({ version: 1, blockerKinds: ["budget"] })).toEqual(text({ blockerKinds: ["budget"] }));
    expect(savedText({ version: 1, blockerKinds: [], blockerNote: "가", solvedNote: "나", tip: "다" })).toEqual(text({ blockerNote: "가", solvedNote: "나", tip: "다" }));
  });
});

describe("푼 방법 붙이기 · 되돌리기", () => {
  const add = (text: string) => ({ text, undo: false });
  const take = (text: string) => ({ text, undo: true });

  it("빈 칸에는 그대로, 글이 있으면 줄을 바꿔 붙인다", () => {
    expect(filledNote("", add("참고"))).toBe("참고");
    expect(filledNote(" 이미 적음 ", add("참고"))).toBe("이미 적음\n참고");
  });

  it("500자를 넘으면 붙이지 않는다", () => {
    expect(filledNote("가".repeat(NOTE_MAX - 3), add("나나"))).toBe(`${"가".repeat(NOTE_MAX - 3)}\n나나`);
    expect(filledNote("가".repeat(NOTE_MAX - 2), add("나나"))).toBe(null);
  });

  it("되돌리면 붙인 글만 빼고, 사람이 고쳐 못 찾으면 못 한다", () => {
    expect(filledNote("이미 적음\n참고\n더 적음", take("참고"))).toBe("이미 적음\n더 적음");
    expect(filledNote("참 고", take("참고"))).toBe(null);
  });

  it("붙일 글이 없으면 하지 않는다", () => {
    expect(filledNote("가", add(""))).toBe(null);
  });
});
