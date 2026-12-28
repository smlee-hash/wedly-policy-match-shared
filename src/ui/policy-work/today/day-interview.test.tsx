// 인터뷰 카드 — 표시한 답에 따라 막대·카톡 글·끝내기 줄이 바뀌고, 저장할 수 없을 때는 잠긴다.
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

import { buttonsWith, find, mountTree, propOf, textOf, type Root } from "../../policy-deadline/test-kit";
import { DayInterview } from "./DayInterview";
import type { DayDesk, DayInterviewWork } from "./day-types";

const ASKS = [
  { key: "people", name: "직원 수", ask: "지금 직원이 몇 명인가요?", why: "지원 대상이 직원 수로 갈립니다." },
  { key: "debt", name: "대출", ask: "남은 대출이 얼마인가요?", why: "보증 한도를 봅니다." },
];
const WORK: DayInterviewWork = {
  type: "interview",
  filled: 3,
  total: 8,
  asks: ASKS,
  heard: [],
  onHeard: () => {},
  words: {
    say: ["대표님, 안녕하세요. WEDLY 담당자입니다."],
    needs: [],
    end: "시간 내 주셔서 감사합니다.",
    talk: { after: "여쭤볼 것: 직원 수, 대출", missed: "언제 통화가 편하세요?" },
  },
  label: "인터뷰 마쳤어요",
};
const DESK: DayDesk = { busy: false, locked: null, finish: () => {}, again: "내일", askBy: "2026-12-30", today: "2026-12-28" };
const HEARD_ONE = { ...WORK, heard: ["people"], words: { ...WORK.words, talk: { after: "여쭤볼 것: 대출", missed: "언제 통화가 편하세요?" } } };

const card = (work: Partial<DayInterviewWork> = {}, desk: Partial<DayDesk> = {}) => <DayInterview name="서울상사" phone="010-1234-5678" work={{ ...WORK, ...work }} desk={{ ...DESK, ...desk }} />;
const open = (work?: Partial<DayInterviewWork>, desk?: Partial<DayDesk>) => mountTree(card(work, desk));

const bar = (root: Root) => find(root.tree, (node) => node.props.role === "progressbar");
const button = (root: Root, name: string | RegExp) => buttonsWith(root.tree, name)[0];
const tellSent = (root: Root) => root.click(button(root, "보냈어요"));
const FINISH = "인터뷰 마쳤어요";
const WAIT = "남은 답은 12월 30일에 확인하기";

describe("인터뷰 카드", () => {
  it("맨 위에 채운 칸 막대와 빈칸 이름이 보인다 (interview-01, interview-02)", () => {
    const root = open();
    expect([propOf(bar(root), "aria-label"), propOf(bar(root), "aria-valuenow"), propOf(bar(root), "aria-valuemax")]).toEqual(["기업상태표 채운 칸", 3, 8]);
    expect(textOf(bar(root)!)).toBe("기업상태표 3/8칸 빈칸은 직원 수, 대출입니다.");
  });

  it("들은 답이 늘면 채운 칸 수와 막대가 함께 늘고, 질문에 없는 표시는 세지 않는다 (interview-03)", () => {
    const root = open();
    root.update(card({ heard: ["people", "debt", "gone"] }));
    expect(propOf(bar(root), "aria-valuenow")).toBe(5);
    expect(textOf(bar(root)!)).toContain("5/8칸");
  });

  it("전화로 할 말, 묻는 칸, 카톡 글이 1·2·3 차례로 보인다 (interview-04, interview-05)", () => {
    const text = textOf(open().tree);
    const order = ["1.전화로 이렇게 말하세요", "2.하나씩 묻고 답을 들으면 표시하세요", "3.카카오톡으로 정리해서 보내세요"].map((title) => text.indexOf(title));
    expect(order.every((at, i) => at > (i === 0 ? -1 : order[i - 1]))).toBe(true);
    expect(text).toContain("대표님, 안녕하세요. WEDLY 담당자입니다.");
    expect(text).toContain("시간 내 주셔서 감사합니다.");
    for (const ask of ASKS) expect(text).toContain(`${ask.ask} — ${ask.why}`);
  });

  it("답을 표시하면 저장을 부르고, 카톡 글은 받은 글로 바뀐다 (interview-06)", async () => {
    const onHeard = vi.fn();
    const root = open({ onHeard });
    expect(textOf(root.tree)).toContain("여쭤볼 것: 직원 수, 대출");
    await root.click(button(root, /^지금 직원이/));
    expect(onHeard.mock.calls).toEqual([["people", true]]);
    root.update(card(HEARD_ONE));
    expect(textOf(root.tree)).not.toContain("여쭤볼 것: 직원 수, 대출");
    expect(textOf(root.tree)).toContain("여쭤볼 것: 대출");
  });

  it("답 표시를 바꾸면 글이 다시 같아져도 「보냈어요」가 풀린다 (interview-07)", async () => {
    const root = open();
    await tellSent(root);
    expect(propOf(button(root, "보냈어요"), "aria-pressed")).toBe(true);
    await root.click(button(root, /^지금 직원이/));
    expect(propOf(button(root, "보냈어요"), "aria-pressed")).toBe(false);
  });

  it("다른 곳에서 글이 바뀌어도 「보냈어요」가 풀린다 (interview-07)", async () => {
    const root = open();
    await tellSent(root);
    root.update(card(HEARD_ONE));
    expect(propOf(button(root, "보냈어요"), "aria-pressed")).toBe(false);
  });

  it("전화를 안 받으면 그 글을 보냈다고 남기고 끝낸다 (interview-08)", async () => {
    const finish = vi.fn();
    const root = open({}, { finish });
    await root.click(button(root, "전화를 안 받을 때"));
    await root.click(button(root, "보냈어요, 내일 다시 전화하기"));
    expect(finish.mock.calls).toEqual([[{ how: "missed", sent: { way: "missed", text: "언제 통화가 편하세요?" } }]]);
  });

  it("남은 질문이 있으면 끝내기가 잠기고 몇 개 남았는지 적는다 (interview-09)", () => {
    const root = open({ heard: ["people"] });
    expect(propOf(button(root, FINISH), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain("답을 1개 더 들으면 끝낼 수 있습니다.");
  });

  it("다 들으면 끝내기가 열리고, 까닭과 미루는 단추는 없다 (interview-10)", async () => {
    const finish = vi.fn();
    const root = open({ heard: ["people", "debt"] }, { finish });
    await tellSent(root);
    expect(textOf(root.tree)).not.toContain("더 들으면");
    expect(textOf(root.tree)).not.toContain("남은 답은");
    await root.click(button(root, FINISH));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: { way: "after", text: "여쭤볼 것: 직원 수, 대출" } }]]);
  });

  it("카톡을 보냈다고 표시하지 않고 끝내면 보낸 글이 없다 (interview-10)", async () => {
    const finish = vi.fn();
    const root = open({ heard: ["people", "debt"] }, { finish });
    await root.click(button(root, FINISH));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: null }]]);
  });

  it("남은 답 확인하기는 하나 이상 듣고 카톡을 보낸 뒤에만 나온다 (interview-11)", async () => {
    const none = open();
    await tellSent(none);
    expect(buttonsWith(none.tree, WAIT)).toEqual([]);
    const some = open({ heard: ["people"] });
    expect(buttonsWith(some.tree, WAIT)).toEqual([]);
    await tellSent(some);
    expect(buttonsWith(some.tree, WAIT).length).toBe(1);
  });

  it("남은 답 확인하기를 누르면 보낸 글과 함께 기다림으로 끝낸다 (interview-12)", async () => {
    const finish = vi.fn();
    const root = open({ heard: ["people"] }, { finish });
    await tellSent(root);
    await root.click(button(root, WAIT));
    expect(finish.mock.calls).toEqual([[{ how: "wait", sent: { way: "after", text: "여쭤볼 것: 직원 수, 대출" } }]]);
  });

  it("칸이 하나도 없어도 막대가 깨지지 않는다 (interview-01)", () => {
    const root = open({ filled: 0, total: 0, asks: [] });
    expect([propOf(bar(root), "aria-valuenow"), propOf(bar(root), "aria-valuemax")]).toEqual([0, 1]);
    expect(textOf(bar(root)!)).toContain("0/0칸");
    expect(textOf(bar(root)!)).not.toContain("빈칸은");
  });

  it("저장할 곳이 없으면 표시가 눌리지 않고 까닭을 적는다", async () => {
    const root = open({ onHeard: null });
    expect(textOf(root.tree)).toContain("지금은 답 표시를 저장할 수 없습니다.");
    await tellSent(root);
    await root.click(button(root, /^지금 직원이/));
    expect(propOf(button(root, /^지금 직원이/), "aria-checked")).toBe(false);
    expect(propOf(button(root, "보냈어요"), "aria-pressed")).toBe(true);
  });

  it("볼 수만 있으면 표시·미루기·끝내기가 모두 잠기고 까닭이 보인다", async () => {
    const onHeard = vi.fn();
    const root = open({ heard: ["people"], onHeard }, { locked: "볼 수만 있습니다." });
    await root.click(button(root, /^남은 대출이/));
    expect(onHeard).toHaveBeenCalledTimes(0);
    await tellSent(root);
    expect(propOf(button(root, WAIT), "disabled")).toBe(true);
    expect(propOf(button(root, FINISH), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain("볼 수만 있습니다.");
    await root.click(button(root, "전화를 안 받을 때"));
    expect(propOf(button(root, "보냈어요, 내일 다시 전화하기"), "disabled")).toBe(true);
  });

  it("저장하는 동안에는 끝내는 단추를 다시 누를 수 없다", async () => {
    const root = open({ heard: ["people"] }, { busy: true });
    await tellSent(root);
    expect(propOf(button(root, "저장하는 중"), "disabled")).toBe(true);
    expect(propOf(button(root, WAIT), "disabled")).toBe(true);
    await root.click(button(root, "전화를 안 받을 때"));
    expect(propOf(button(root, "보냈어요, 내일 다시 전화하기"), "disabled")).toBe(true);
  });
});
