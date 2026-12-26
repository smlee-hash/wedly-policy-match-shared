// 「강사 질문함」 서랍 — 불러오는 중 · 못 읽음 · 0건 · 목록과, 기다린 날의 말.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

import type { WaitingQuestion, WaitingQuestions } from "../../serve/policy-work/types";
import { buttonsWith, byTag, find, mountTree, propOf, textOf, type Root } from "../policy-deadline/test-kit";
import { QuestionDrawer, waitedText } from "./QuestionDrawer";

beforeEach(() => {
  vi.stubGlobal("document", { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

const question = (id: string, over: Partial<WaitingQuestion> = {}): WaitingQuestion => ({
  id,
  customerKey: "c1",
  companyName: "가나다식품",
  bucketKey: "b1",
  policyTitle: "스마트공장 구축",
  text: `${id} 무엇부터 하면 될까요`,
  tried: "기관에 전화해 봤습니다",
  askedAt: "2026-12-24T01:00:00.000Z",
  ...over,
});

const listOf = (...rows: WaitingQuestion[]): WaitingQuestions => ({ today: "2026-12-26", rows });

function draw(over: Partial<Parameters<typeof QuestionDrawer>[0]> = {}) {
  const props = { list: listOf(), problem: null, reload: vi.fn(), onOpen: vi.fn(), onClose: vi.fn(), ...over };
  return { root: mountTree(<QuestionDrawer {...props} />), ...props };
}

const said = (root: Root) => textOf(root.tree);
const INTRO = (count: number) => `답을 기다리는 질문 ${count}건입니다. 건을 열고 「막혔어요」에서 물어보면 여기에 들어옵니다.`;

describe("waitedText", () => {
  it.each([
    ["2026-12-26T00:30:00.000Z", "오늘부터 기다림"],
    // 협정 시각으로는 25일이어도 한국은 26일이다.
    ["2026-12-25T15:00:00.000Z", "오늘부터 기다림"],
    ["2026-12-25T14:59:00.000Z", "이틀째 기다림"],
    ["2026-12-24T01:00:00.000Z", "3일째 기다림"],
    ["2026-12-16T01:00:00.000Z", "11일째 기다림"],
  ])("%s 에 물은 것은 「%s」", (askedAt, words) => {
    expect(waitedText(askedAt, "2026-12-26")).toBe(words);
  });
});

describe("QuestionDrawer", () => {
  it("제목은 「강사 질문함」이고 좁은 쪽 서랍이다", () => {
    const { root } = draw();
    const dialog = find(root.tree, (node) => propOf(node, "role") === "dialog")!;
    expect(textOf(byTag(dialog, "h2")[0]!)).toBe("강사 질문함");
    expect(propOf(dialog, "className")).toContain("sm:max-w-[600px]");
  });

  it("읽는 동안은 불러오는 중이라고만 한다 — 0건이라고 하지 않는다", () => {
    const { root } = draw({ list: null });

    expect(said(root)).toContain("불러오는 중입니다.");
    expect(said(root)).not.toContain("답을 기다리는 질문");
  });

  it("읽지 못하면 까닭과 「다시 불러오기」를 보이고 0건이라고 하지 않는다", async () => {
    const { root, reload } = draw({ list: null, problem: "강사 질문함을 읽지 못했습니다. 잠시 후 다시 시도해 주세요." });

    expect(textOf(find(root.tree, (node) => propOf(node, "role") === "alert")!)).toContain("강사 질문함을 읽지 못했습니다.");
    expect(said(root)).not.toContain("답을 기다리는 질문");
    expect(said(root)).not.toContain("불러오는 중");
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("0건이면 첫 줄을 0건으로 보인다", () => {
    const { root } = draw();

    expect(said(root)).toContain(INTRO(0));
    expect(byTag(root.tree, "li")).toHaveLength(0);
    expect(find(root.tree, (node) => propOf(node, "role") === "alert")).toBeUndefined();
  });

  it("질문 · 고객사와 정책 · 기다린 날 · 「건 열기」를 받은 차례대로 보이고, 답 칸은 없다", async () => {
    const rows = [question("q1"), question("q2", { companyName: "라마바테크", policyTitle: "", bucketKey: null, askedAt: "2026-12-26T01:00:00.000Z" })];
    const { root, onOpen } = draw({ list: listOf(...rows) });

    expect(said(root)).toContain(INTRO(2));
    const lines = byTag(root.tree, "li").map((line) => textOf(line));
    expect(lines).toEqual([
      "q1 무엇부터 하면 될까요가나다식품 · 스마트공장 구축3일째 기다림건 열기",
      "q2 무엇부터 하면 될까요라마바테크오늘부터 기다림건 열기",
    ]);
    expect([byTag(root.tree, "textarea"), byTag(root.tree, "input")]).toEqual([[], []]);
    await root.click(buttonsWith(root.tree, "건 열기")[1]);
    expect(onOpen).toHaveBeenCalledWith(rows[1]);
  });

  it("앱이 답변 칸을 꽂으면 줄마다 그 질문으로 그리고, 답한 뒤 목록을 다시 읽는다", async () => {
    const { root, reload } = draw({
      list: listOf(question("q1"), question("q2")),
      answer: (asked, answered) => (
        <button type="button" onClick={answered}>
          {`${asked.id} 답변 등록`}
        </button>
      ),
    });

    const lines = byTag(root.tree, "li");
    expect(lines.map((line) => buttonsWith(line, /./).map((node) => textOf(node)))).toEqual([
      ["건 열기", "q1 답변 등록"],
      ["건 열기", "q2 답변 등록"],
    ]);
    await root.click(buttonsWith(lines[1]!, "q2 답변 등록")[0]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("답을 저장하는 동안에는 닫기도 「건 열기」도 눌리지 않고, 끝나면 다시 눌린다", async () => {
    let hold!: (saving: boolean) => void;
    const { root } = draw({
      list: listOf(question("q1")),
      answer: (_asked, _answered, holdDrawer) => {
        hold = holdDrawer;
        return null;
      },
    });
    const stopped = () => ["닫기", "건 열기"].map((name) => propOf(buttonsWith(root.tree, name)[0], "disabled"));

    expect(stopped()).toEqual([false, false]);
    hold(true);
    await root.settle();
    expect(stopped()).toEqual([true, true]);
    hold(false);
    await root.settle();
    expect(stopped()).toEqual([false, false]);
  });

  it("답 둘을 함께 저장하면 하나가 먼저 끝나도 나머지가 끝날 때까지 떠나지 못한다", async () => {
    const hold: Record<string, (saving: boolean) => void> = {};
    const { root } = draw({
      list: listOf(question("q1"), question("q2")),
      answer: (asked, _answered, holdDrawer) => {
        hold[asked.id] = holdDrawer;
        return null;
      },
    });
    const stopped = () => propOf(buttonsWith(root.tree, "닫기")[0], "disabled");

    hold.q1(true);
    hold.q2(true);
    await root.settle();
    expect(stopped()).toBe(true);
    hold.q1(false);
    await root.settle();
    expect(stopped()).toBe(true);
    hold.q2(false);
    await root.settle();
    expect(stopped()).toBe(false);
  });

  it("저장 상태가 그대로면 다시 그리지 않는다 — 답 칸이 그릴 때마다 알려도 멈춘다", async () => {
    let drawn = 0;
    const { root } = draw({
      list: listOf(question("q1")),
      answer: (_asked, _answered, holdDrawer) => {
        if (++drawn < 20) holdDrawer(false);
        return null;
      },
    });
    await root.settle();
    expect(drawn).toBeLessThan(5);
  });

  it("받은 목록이 있는데 다시 읽기에 실패하면 목록은 두고 못 읽었다고 알린다", () => {
    const { root } = draw({ list: listOf(question("q1")), problem: "불러오지 못했습니다." });

    expect(textOf(find(root.tree, (node) => propOf(node, "role") === "alert")!)).toContain("불러오지 못했습니다.");
    expect(byTag(root.tree, "li")).toHaveLength(1);
  });
});
