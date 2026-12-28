// 서류 받기의 몸통 — 방금 통화한 일과 아닌 일, 「보냈어요」가 남는지, 끝낼 때 무엇을 넘기는지.
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("../kit/design.stub")).segmented);
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { buttonsWith, mountTree, propOf, type Root, textOf } from "../../policy-deadline/test-kit";
import type { GuideLack, GuideStep } from "../guide/guide-types";
import type { CallWords } from "../kit";
import { DayDocs } from "./DayDocs";
import type { DayDesk, DayDocsWork, DayRoad } from "./day-types";

const SEND_FIRST = "카톡을 보내고 「보냈어요」를 누르세요.";
const TOLD_LINE = "오늘 통화하고 카톡으로 정리해 보냈습니다. 받는 대로 아래에 표시하세요.";
const AFTER = "체납 여부와 재무제표를 부탁드려요.";
const MISSED_TEXT = "대표님, 받을 서류를 적어 드려요.";
const LOCKED = "볼 수만 있는 계정입니다.";

const ITEMS: GuideLack[] = [
  { kind: "ask", id: "q1", short: "체납", name: "체납 여부", why: "신청 조건", ask: { q: "세금 체납이 있나요?", more: null, good: "없음", bad: "있음" } },
  { kind: "paper", id: "p1", short: "재무제표", name: "재무제표", why: "매출 확인", paper: null },
];
const ALL = { q1: "없음", p1: "받음" };

const IDS = ["rules", "lacks", "form", "send", "wait", "promise", "cash", "fee"] as const;
const NAMES = ["조건 확인", "모자란 것 받기", "신청서 쓰기", "신청서 내기", "심사 기다리기", "약정 맺기", "입금 확인", "성공보수 받기"];
const STEPS: GuideStep[] = IDS.map((id, i) => ({ id, name: NAMES[i], days: null, goal: "", todo: [], screen: null, careful: null }));
const ROAD: DayRoad = { steps: STEPS, state: "ready", retry: null, onOpen: () => {} };

const words = (after: string): CallWords => ({ say: ["대표님, 안녕하세요."], needs: [], end: null, talk: { after, missed: MISSED_TEXT } });
const onMark = vi.fn();
const WORK: DayDocsWork = { type: "docs", now: 2, told: false, items: ITEMS, marks: {}, onMark, words: words(AFTER), label: "모두 받았어요" };
const HEAD = { name: "서울상사", phone: "010-1234-5678" };

const finish = vi.fn();
const desk = (over: Partial<DayDesk> = {}): DayDesk => ({ busy: false, locked: null, finish, again: "내일", askBy: "2026-12-30", today: "2026-12-28", ...over });
const card = (work: Partial<DayDocsWork> = {}, over: Partial<DayDesk> = {}) => <DayDocs head={HEAD} work={{ ...WORK, ...work }} desk={desk(over)} road={ROAD} />;
const mount = (work: Partial<DayDocsWork> = {}, over: Partial<DayDesk> = {}) => {
  finish.mockClear();
  onMark.mockClear();
  return mountTree(card(work, over));
};

const press = (root: Root, name: string | RegExp) => root.click(buttonsWith(root.tree, name)[0]);
const doneOf = (root: Root) => buttonsWith(root.tree, "모두 받았어요")[0];
const laterOf = (root: Root) => buttonsWith(root.tree, /^못 받은 것은/);
const sentOf = (root: Root) => buttonsWith(root.tree, /^보냈어요/);

describe("방금 통화하고 글까지 보낸 일", () => {
  it("확인 줄이 보이고 말과 글은 접혀 있다. 펼쳐도 차례 번호 · 「보냈어요」 · 미루기가 없다 (docs-02, docs-03, docs-04)", async () => {
    const root = mount({ told: true });
    expect(textOf(root.tree)).toContain(TOLD_LINE);
    expect(textOf(root.tree)).not.toContain("전화로 이렇게 말하세요");
    await press(root, "말과 글 다시 보기");
    expect(textOf(root.tree)).toContain("전화로 이렇게 말하세요");
    expect(textOf(root.tree)).toContain(AFTER);
    expect(textOf(root.tree)).not.toContain("1.전화로");
    expect(textOf(root.tree)).not.toContain("2.카카오톡");
    expect(textOf(root.tree)).not.toContain("3.받은");
    expect(sentOf(root)).toHaveLength(0);
    await press(root, "전화를 안 받을 때");
    expect(textOf(root.tree)).toContain(MISSED_TEXT);
    expect(sentOf(root)).toHaveLength(0);
    await press(root, "말과 글 닫기");
    expect(textOf(root.tree)).not.toContain("전화로 이렇게 말하세요");
  });
  it("카톡 때문에 잠기지 않고, 다 받기 전에도 「못 받은 것은」 단추가 처음부터 보인다 (docs-04, docs-10)", async () => {
    const root = mount({ told: true });
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    expect(laterOf(root).map(textOf)).toEqual(["못 받은 것은 12월 30일에 확인하기"]);
    await root.click(laterOf(root)[0]);
    expect(finish.mock.calls).toEqual([[{ how: "wait", sent: null }]]);
  });
  it("다 받았으면 바로 끝낼 수 있고 보낸 글은 다시 넘기지 않는다 (docs-04, docs-08)", async () => {
    const root = mount({ told: true, marks: ALL });
    expect(propOf(doneOf(root), "disabled")).toBe(false);
    await root.click(doneOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: null }]]);
  });
});

describe("처음 부탁하는 일", () => {
  it("길 2단계 아래에 말 1번 · 글 2번 · 받을 것 3번이 이어진다 (docs-01, docs-05, docs-06)", () => {
    const text = textOf(mount().tree);
    expect(text).toContain("모자란 것 받기지금 여기");
    expect(text).toContain("1.전화로 이렇게 말하세요");
    expect(text).toContain("2.카카오톡으로 정리해서 보내세요");
    expect(text).toContain("3.받은 것을 하나씩 표시하세요");
    expect(text).not.toContain(TOLD_LINE);
  });
  it("「보냈어요」를 누르기 전에는 끝내기가 잠기고, 누른 뒤에는 보낸 글과 함께 끝낸다 (docs-07, docs-08)", async () => {
    const root = mount({ marks: ALL });
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain(SEND_FIRST);
    await press(root, "보냈어요");
    expect(propOf(doneOf(root), "disabled")).toBe(false);
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    await root.click(doneOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: { way: "after", text: AFTER } }]]);
  });
  it("받은 것을 표시해 글이 바뀌어도 「보냈어요」는 남고, 누를 때의 글을 넘긴다 (docs-07)", async () => {
    const root = mount();
    await press(root, "보냈어요");
    root.update(card({ marks: ALL, words: words("모두 잘 받았어요.") }));
    expect(textOf(root.tree)).toContain("모두 잘 받았어요.");
    expect(propOf(buttonsWith(root.tree, "보냈어요")[0], "aria-pressed")).toBe(true);
    await root.click(doneOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: { way: "after", text: AFTER } }]]);
  });
  it("「받았어요」를 누르면 바로 저장한다 (docs-06)", async () => {
    const root = mount();
    await press(root, "받았어요");
    expect(onMark.mock.calls).toEqual([["p1", "받음"]]);
  });
  it("안 되는 답이면 「이 정책 끝내기」가 그 답을 넘긴다 (docs-09)", async () => {
    const root = mount({ marks: { q1: "있음" } });
    await press(root, "보냈어요");
    await press(root, "이 정책 끝내기");
    expect(finish.mock.calls).toEqual([[{ how: "stop", answer: "있음", sent: { way: "after", text: AFTER } }]]);
  });
  it("보낸 뒤에야 「못 받은 것은」이 나오고 기다림으로 끝낸다 (docs-10)", async () => {
    const root = mount({ marks: { q1: "없음" } });
    expect(laterOf(root)).toHaveLength(0);
    await press(root, "보냈어요");
    await root.click(laterOf(root)[0]);
    expect(finish.mock.calls).toEqual([[{ how: "wait", sent: { way: "after", text: AFTER } }]]);
  });
  it("안 받을 때를 골라도 「모두 받았어요」는 잠긴 채 남고, 미루면 안 받은 글을 넘긴다 (docs-05)", async () => {
    const root = mount({ marks: ALL });
    await press(root, "전화를 안 받을 때");
    expect(buttonsWith(root.tree, "모두 받았어요")).toHaveLength(1);
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    await press(root, "보냈어요, 내일 다시 전화하기");
    expect(finish.mock.calls).toEqual([[{ how: "missed", sent: { way: "missed", text: MISSED_TEXT } }]]);
  });
  it("만들 말과 글이 없으면 목록이 1번이고 카톡 때문에 잠기지 않는다", async () => {
    const root = mount({ words: null, marks: ALL });
    expect(textOf(root.tree)).toContain("1.받은 것을 하나씩 표시하세요");
    expect(textOf(root.tree)).not.toContain("전화로 이렇게 말하세요");
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    await root.click(doneOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: null }]]);
  });
  it("정책이 없는 기본 자료면 길을 그리지 않는다", () => {
    expect(textOf(mount({ now: null }).tree)).not.toContain("지금 여기");
  });
});

describe("저장할 수 없는 때", () => {
  it("볼 수만 있으면 표시 단추가 없고, 끝내기와 미루기가 잠기며 까닭이 보인다", async () => {
    const root = mount({ marks: ALL }, { locked: LOCKED });
    expect(buttonsWith(root.tree, "받았어요")).toHaveLength(0);
    expect(buttonsWith(root.tree, "없음")).toHaveLength(0);
    expect(buttonsWith(root.tree, "모두 받았어요")).toHaveLength(1);
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain(LOCKED);
    await press(root, "전화를 안 받을 때");
    expect(propOf(buttonsWith(root.tree, "보냈어요, 내일 다시 전화하기")[0], "disabled")).toBe(true);
  });
  it("표시를 저장할 곳이 없으면 그 까닭을 적고 끝내기를 잠근다", () => {
    const root = mount({ onMark: null, marks: ALL });
    expect(buttonsWith(root.tree, "받았어요")).toHaveLength(0);
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain("받은 것을 저장할 수 없어 여기서는 끝낼 수 없습니다.");
  });
});
