// 인터뷰 카드 — 전화로 하고 답은 기업상태표에 적는다. 질문은 늘어놓지 않고, 저장할 수 없을 때는 잠긴다.
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("../kit/design.stub")).segmented);
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("../kit/design.stub")).checkboxCard);
// 막대의 값과 글을 읽으려고 따로 둔 대역.
vi.mock("@wedly/ui-shared/design/progress", () => ({
  ProgressBar: (props: { value: number; maxValue: number; label: string; valueLabel: string; description?: string; "aria-label": string }) => (
    <div role="progressbar" aria-label={props["aria-label"]} aria-valuenow={props.value} aria-valuemax={props.maxValue}>
      {props.label} {props.valueLabel} {props.description}
    </div>
  ),
}));

import { customerFacts } from "../../../serve/policy-duty/every-state.fixture";
import { briefOf } from "../../../serve/policy-duty/steps";
import { buttonsWith, find, findAll, mountTree, propOf, textOf, type Root } from "../../policy-deadline/test-kit";
import { duty } from "../work.fixture";
import { DayInterview } from "./DayInterview";
import type { DayDesk, DayInterviewWork } from "./day-types";
import { dayWork } from "./day-work";

const WORK: DayInterviewWork = {
  type: "interview",
  filled: 3,
  total: 8,
  words: {
    say: ["대표님, 안녕하세요. WEDLY 담당자입니다."],
    needs: [],
    end: "시간 내 주셔서 감사합니다.",
    talk: { after: "회사 이야기를 들려주셔서 감사해요.", missed: "언제 통화가 편하세요?" },
  },
  label: "인터뷰 마쳤어요",
};
const DESK: DayDesk = { busy: false, locked: null, finish: () => {}, again: "내일", askBy: "2026-12-30", today: "2026-12-28" };
const CHANGED = { ...WORK, words: { ...WORK.words, talk: { after: "다른 곳에서 고친 글입니다.", missed: "언제 통화가 편하세요?" } } };

const card = (work: Partial<DayInterviewWork> = {}, desk: Partial<DayDesk> = {}, onSheet: (() => void) | null = () => {}) => (
  <DayInterview name="서울상사" phone="010-1234-5678" work={{ ...WORK, ...work }} desk={{ ...DESK, ...desk }} onSheet={onSheet} />
);
const open = (work?: Partial<DayInterviewWork>, desk?: Partial<DayDesk>, onSheet?: (() => void) | null) => mountTree(card(work, desk, onSheet));

const bar = (root: Root) => find(root.tree, (node) => node.props.role === "progressbar");
const button = (root: Root, name: string | RegExp) => buttonsWith(root.tree, name)[0];
const tellSent = (root: Root) => root.click(button(root, "보냈어요"));
const checkboxes = (root: Root) => findAll(root.tree, (node) => node.props.role === "checkbox");
const FINISH = "인터뷰 마쳤어요";
const SHEET = "기업상태표 열기";
const NO_SHEET = "고객 상세창의 기업상태표에 적으면 됩니다.";

describe("인터뷰 카드", () => {
  it("채운 칸 막대에는 칸 수만 보이고 빈칸 이름은 없다 (interview-01, interview-02)", () => {
    const root = open();
    expect([propOf(bar(root), "aria-label"), propOf(bar(root), "aria-valuenow"), propOf(bar(root), "aria-valuemax")]).toEqual(["기업상태표 채운 칸", 3, 8]);
    expect(textOf(bar(root)!).trim()).toBe("기업상태표 3/8칸");
    expect(textOf(root.tree)).not.toContain("빈칸은");
  });

  it("목록에서 빠진 뒤에도 열어 둔 카드에는 옛 칸 수를 그리지 않는다", () => {
    const root = mountTree(<DayInterview name="서울상사" phone={null} work={WORK} desk={DESK} kept onSheet={() => {}} />);
    expect(bar(root)).toBeUndefined();
    expect(textOf(root.tree)).not.toContain("3/8칸");
    expect([SHEET, FINISH].map((name) => buttonsWith(root.tree, name).length)).toEqual([1, 1]);
  });

  it("전화로 할 말, 기업상태표에 적기, 카톡 글이 1·2·3 차례로 보인다 (interview-04, interview-05)", () => {
    const text = textOf(open().tree);
    const order = ["1.전화로 이렇게 말하세요", "2.통화하면서 기업상태표에 답을 적으세요", "3.카카오톡으로 정리해서 보내세요"].map((title) => text.indexOf(title));
    expect(order.every((at, i) => at > (i === 0 ? -1 : order[i - 1]))).toBe(true);
    expect(text).toContain("대표님, 안녕하세요. WEDLY 담당자입니다.");
    expect(text).toContain("시간 내 주셔서 감사합니다.");
  });

  it("질문 66개가 있는 고객이어도 카드에 질문 목록도 답을 표시하는 칸도 없다", () => {
    const asks = Array.from({ length: 66 }, (_, i) => {
      const no = String(i + 1).padStart(2, "0");
      return { key: `q${no}`, name: `질문이름${no}`, ask: `질문말${no}`, why: `질문까닭${no}` };
    });
    const today = DESK.today;
    const isDayOff = () => false;
    const line = duty("c1|interview||1", { kind: "interview", bucketKey: null, policyTitle: null });
    const facts = customerFacts({ interview: { filled: 0, total: 66, asks, doneOn: null, version: 1 } });
    const brief = briefOf(line, facts, { today, isDayOff });
    const made = dayWork(
      { line: { ...line, brief }, staged: true, today, isDayOff },
      { stage: null, marks: {}, feedback: null, money: null, wrote: false, applyUrl: null, category: null },
      { onMark: null, runFeedback: null, onWrote: null },
    );
    if (made.type !== "interview") throw new Error(`인터뷰 카드가 아니라 ${made.type} 카드다`);
    const root = open(made);
    const text = textOf(root.tree);
    expect(textOf(bar(root)!)).toContain("0/66칸");
    expect(asks.flatMap(({ name, ask, why }) => [name, ask, why]).filter((word) => text.includes(word))).toEqual([]);
    expect(checkboxes(root)).toEqual([]);
  });

  it("「기업상태표 열기」를 누르면 여는 함수를 부른다", async () => {
    const onSheet = vi.fn();
    const root = open({}, {}, onSheet);
    expect(textOf(root.tree)).not.toContain(NO_SHEET);
    await root.click(button(root, SHEET));
    expect(onSheet).toHaveBeenCalledTimes(1);
  });

  it("상세창을 열 수 없는 자리에서는 단추 대신 어디에 적는지 알려 준다", () => {
    const root = open({}, {}, null);
    expect(buttonsWith(root.tree, SHEET)).toEqual([]);
    expect(textOf(root.tree)).toContain(NO_SHEET);
  });

  it("다른 곳에서 글이 바뀌면 「보냈어요」가 풀린다 (interview-07)", async () => {
    const root = open();
    await tellSent(root);
    expect(propOf(button(root, "보냈어요"), "aria-pressed")).toBe(true);
    root.update(card(CHANGED));
    expect(propOf(button(root, "보냈어요"), "aria-pressed")).toBe(false);
  });

  it("전화를 안 받으면 그 글을 보냈다고 남기고 끝낸다 (interview-08)", async () => {
    const finish = vi.fn();
    const root = open({}, { finish });
    await root.click(button(root, "전화를 안 받을 때"));
    await root.click(button(root, "보냈어요, 내일 다시 전화하기"));
    expect(finish.mock.calls).toEqual([[{ how: "missed", sent: { way: "missed", text: "언제 통화가 편하세요?" } }]]);
  });

  it("남은 칸이 있어도 끝내기가 열려 있고 남은 수를 따지지 않는다 (interview-09)", async () => {
    const finish = vi.fn();
    const root = open({ filled: 3, total: 8 }, { finish });
    expect(propOf(button(root, FINISH), "disabled")).toBe(false);
    expect(textOf(root.tree)).not.toContain("더 들으면");
    await root.click(button(root, FINISH));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: null }]]);
  });

  it("카톡을 보냈다고 표시하고 끝내면 그 글이 함께 남는다 (interview-10)", async () => {
    const finish = vi.fn();
    const root = open({}, { finish });
    await tellSent(root);
    await root.click(button(root, FINISH));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: { way: "after", text: "회사 이야기를 들려주셔서 감사해요." } }]]);
  });

  it("「남은 답은 … 확인하기」 단추는 카톡을 보낸 뒤에도 없다 (interview-11, interview-12)", async () => {
    const root = open();
    await tellSent(root);
    expect(buttonsWith(root.tree, /남은 답/)).toEqual([]);
  });

  it("칸이 하나도 없어도 막대가 깨지지 않는다 (interview-01)", () => {
    const root = open({ filled: 0, total: 0 });
    expect([propOf(bar(root), "aria-valuenow"), propOf(bar(root), "aria-valuemax")]).toEqual([0, 1]);
    expect(textOf(bar(root)!).trim()).toBe("기업상태표 0/0칸");
  });

  it("볼 수만 있으면 미루기·끝내기가 모두 잠기고 까닭이 보인다", async () => {
    const root = open({}, { locked: "볼 수만 있습니다." });
    await tellSent(root);
    expect(propOf(button(root, FINISH), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain("볼 수만 있습니다.");
    await root.click(button(root, "전화를 안 받을 때"));
    expect(propOf(button(root, "보냈어요, 내일 다시 전화하기"), "disabled")).toBe(true);
  });

  it("저장하는 동안에는 끝내는 단추를 다시 누를 수 없다", async () => {
    const root = open({}, { busy: true });
    await tellSent(root);
    expect(propOf(button(root, "저장하는 중"), "disabled")).toBe(true);
    await root.click(button(root, "전화를 안 받을 때"));
    expect(propOf(button(root, "보냈어요, 내일 다시 전화하기"), "disabled")).toBe(true);
  });
});
