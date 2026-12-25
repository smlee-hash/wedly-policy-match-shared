import { describe, expect, it } from "vitest";
import { caseRecord, NOW, tipRecord } from "./knowhow.fixture";
import { caseProposalDue, confirmedTipTexts, hasTipProposal, proposalText, tipProposal, visibleTips } from "./tips";

describe("보이는 요령", () => {
  const flags = [{ key: "erp:10", name: "담당자", at: "2026-12-20T00:00:00.000Z" }];

  it("제안만인 줄과 내린 줄은 빼고 차례대로 다섯 줄까지", () => {
    const tips = [
      tipRecord({ id: "b", sortOrder: 2 }),
      tipRecord({ id: "p", status: "proposed" }),
      tipRecord({ id: "r", retiredAt: new Date() }),
      tipRecord({ id: "a", sortOrder: 1, createdAt: new Date("2026-12-02T00:00:00Z") }),
      tipRecord({ id: "z", sortOrder: 1 }),
      tipRecord({ id: "c", sortOrder: 3 }),
      tipRecord({ id: "d", sortOrder: 4 }),
      tipRecord({ id: "e", sortOrder: 5 }),
    ];
    expect(visibleTips(tips, "erp:10").map((t) => t.id)).toEqual(["z", "a", "b", "c", "d"]);
  });

  it("누른 사람 이름은 내보내지 않고 내가 눌렀는지만 알린다", () => {
    const tip = tipRecord({ id: "t", status: "recheck", flags, flaggedAt: new Date("2026-12-20T00:00:00Z"), nextText: "새 문장" });
    const [mine] = visibleTips([tip], "erp:10");
    const [theirs] = visibleTips([tip], "erp:11");
    expect(mine).toEqual({ id: "t", text: "요령 t", status: "recheck", flaggedAt: "2026-12-20T00:00:00.000Z", flaggedByMe: true, version: 1 });
    expect(theirs.flaggedByMe).toBe(false);
    expect(JSON.stringify(mine)).not.toContain("담당자");
  });
});

describe("실행 계획에 넣는 요령", () => {
  it("「확인됨」인 요령만 화면 차례로 세 줄까지 — 확인 중·제안·내린 줄은 넣지 않는다", () => {
    const tips = [
      tipRecord({ id: "넷", sortOrder: 6 }),
      tipRecord({ id: "셋", sortOrder: 5 }),
      tipRecord({ id: "확인중", sortOrder: 1, status: "recheck" }),
      tipRecord({ id: "제안", sortOrder: 1, status: "proposed" }),
      tipRecord({ id: "내림", sortOrder: 1, retiredAt: new Date() }),
      tipRecord({ id: "하나", sortOrder: 2, nextText: "아직 확인 전인 새 문장" }),
      tipRecord({ id: "둘", sortOrder: 3 }),
    ];
    expect(confirmedTipTexts(tips)).toEqual(["요령 하나", "요령 둘", "요령 셋"]);
  });

  it("화면에 안 보이는 여섯째 줄은 넣지 않고, 빈 글은 건너뛴다", () => {
    const waiting = ["a", "b", "c"].map((id, i) => tipRecord({ id, sortOrder: i, status: "recheck" }));
    const tips = [...waiting, tipRecord({ id: "빈", sortOrder: 4, text: "  " }), tipRecord({ id: "보임", sortOrder: 5 }), tipRecord({ id: "숨음", sortOrder: 6 })];
    expect(confirmedTipTexts(tips)).toEqual(["요령 보임"]);
    expect(confirmedTipTexts([])).toEqual([]);
  });
});

describe("요령 제안", () => {
  it("새 요령은 지금 문장이 없고, 고칠 요령은 지금 문장과 바꿀 문장이 있다", () => {
    const fresh = tipRecord({ id: "n", status: "proposed", text: "새 요령", proposedFromCaseId: "c1", sourceCaseIds: ["c1", "c2"] });
    expect(tipProposal(fresh, true)).toEqual({ id: "n", kind: "tip", next: "새 요령", basis: { cases: 2, flags: 0 }, version: 1 });
    const fix = tipRecord({ id: "f", text: "옛 문장", nextText: "바꿀 문장" });
    expect(tipProposal(fix, true)).toMatchObject({ tipId: "f", now: "옛 문장", next: "바꿀 문장" });
    expect(tipProposal(fix, false)).not.toHaveProperty("basis");
  });

  it("제안이 없는 줄과 내린 줄은 제안이 아니다", () => {
    expect(hasTipProposal(tipRecord({ id: "a" }))).toBe(false);
    expect(hasTipProposal(tipRecord({ id: "a", nextText: " " }))).toBe(false);
    expect(hasTipProposal(tipRecord({ id: "a", status: "proposed", retiredAt: new Date() }))).toBe(false);
    expect(hasTipProposal(tipRecord({ id: "a", status: "recheck" }))).toBe(true);
  });
});

describe("사례 제안", () => {
  const base = { id: "c", shareStatus: "none", reviewedAt: new Date("2026-12-25T03:00:00Z") };
  const due = (over: Record<string, unknown>) => caseProposalDue(caseRecord({ ...base, ...over }), NOW);

  it("돌아보기와 결과가 있고 숨기지 않은, 글 작업이 끝난 줄", () => {
    expect(due({ writeStatus: "ready" })).toBe(true);
    expect(due({ writeStatus: "failed", shareStatus: "draft" })).toBe(true);
    expect(due({ reviewedAt: null })).toBe(false);
    expect(due({ result: null })).toBe(false);
    expect(due({ hiddenAt: new Date() })).toBe(false);
    expect(due({ writeStatus: "ready", shareStatus: "shared" })).toBe(false);
    expect(due({ writeStatus: "ready", shareStatus: "dropped" })).toBe(false);
  });

  it("글을 기다리는 줄은 돌아보기 뒤 24시간이 지나야 올라온다", () => {
    expect(due({ writeStatus: "queued", reviewedAt: new Date("2026-12-25T03:00:01Z") })).toBe(false);
    expect(due({ writeStatus: "queued", reviewedAt: new Date("2026-12-25T03:00:00Z") })).toBe(true);
    expect(due({ writeStatus: "idle", reviewedAt: new Date("2026-12-01T00:00:00Z") })).toBe(true);
  });

  it("원본이 바뀐 줄은 확인했거나 버린 뒤에도 다시 올라온다", () => {
    expect(due({ shareStatus: "shared", sourceChangedAt: NOW })).toBe(true);
    expect(due({ shareStatus: "dropped", sourceChangedAt: NOW })).toBe(true);
  });

  it("작업기 글이 확인한 글보다 새것이면 작업기 글, 아니면 확인한 글", () => {
    const row = caseRecord({
      id: "c",
      draft: { blocker: "새 막힘", solution: "새 풀이" },
      draftedAt: new Date("2026-12-10T00:00:00Z"),
      confirmedAt: new Date("2026-12-01T00:00:00Z"),
    });
    expect(proposalText(row).blocker).toBe("새 막힘");
    expect(proposalText({ ...row, draftedAt: new Date("2026-11-01T00:00:00Z") }).blocker).toBe("서류가 늦었다");
    expect(proposalText({ ...row, shared: {}, draft: null })).toEqual({ blocker: "", solution: "" });
  });
});
