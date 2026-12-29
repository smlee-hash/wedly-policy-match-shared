// 신청하기의 몸통 — 3단계와 4단계 오가기, 끝내기가 잠기는 까닭, 신청 화면 주소, 길을 못 읽은 때.
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("../kit/design.stub")).segmented);
vi.mock("@wedly/ui-shared/design/input", async () => {
  const { Children, cloneElement, isValidElement } = await import("react");
  type Held = { value?: string; onChange?: (value: string) => void };
  return {
    TextField: ({ value, onChange, children }: Held & { children?: ReactNode }) => (
      <div>{Children.map(children, (child) => (isValidElement(child) ? cloneElement(child as ReactElement<Held>, { value, onChange }) : child))}</div>
    ),
    Label: ({ children }: { children?: ReactNode }) => <label>{children}</label>,
    InputBase: ({ value, onChange, type }: Held & { type?: string }) => <input type={type} value={value} onChange={(event) => onChange?.(event.target.value)} />,
  };
});
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { buttonsWith, byTag, findAll, mountTree, propOf, type Root, textOf } from "../../policy-deadline/test-kit";
import type { GuideStep } from "../guide/guide-types";
import type { CallWords } from "../kit";
import { DayApply } from "./DayApply";
import { APPLIED } from "./day-outs";
import type { DayApplyWork, DayDesk, DayRoad } from "./day-types";

const SEND_FIRST = "카톡을 보내고 「보냈어요」를 누르세요.";
const NEED_NUMBER = "접수 번호를 적으세요.";
const AFTER = "오늘 신청서를 내겠습니다.";
const MISSED_TEXT = "대표님, 통화가 어려우셔서 적어 드려요.";
const APPLY_URL = "https://example.go.kr/apply";
const LOCKED = "볼 수만 있는 계정입니다.";

const IDS = ["rules", "lacks", "form", "send", "wait", "promise", "cash", "fee"] as const;
const NAMES = ["조건 확인", "모자란 것 받기", "신청서 쓰기", "신청서 내기", "심사 기다리기", "약정 맺기", "입금 확인", "성공보수 받기"];
const STEPS: GuideStep[] = IDS.map((id, i) => ({ id, name: NAMES[i], days: null, goal: "", todo: [{ who: "us", text: `${i + 1}번째 단계의 할 일` }], screen: null, careful: null }));
const ROAD: DayRoad = { steps: STEPS, state: "ready", retry: null, onOpen: () => {} };

const WORDS: CallWords = { say: ["대표님, 안녕하세요."], needs: [], end: null, talk: { after: AFTER, missed: MISSED_TEXT } };
const onWrote = vi.fn();
const WORK: DayApplyWork = { type: "apply", start: 3, onWrote, words: WORDS, fields: [{ id: "receipt", label: "접수 번호", kind: "text", value: "" }], url: APPLY_URL, label: "신청했어요" };
const HEAD = { name: "서울상사", phone: "010-1234-5678" };

const finish = vi.fn();
const desk = (over: Partial<DayDesk> = {}): DayDesk => ({ busy: false, locked: null, finish, again: "내일", askBy: "2026-12-30", today: "2026-12-28", ...over });
const mount = (work: Partial<DayApplyWork> = {}, over: Partial<DayDesk> = {}, road: DayRoad = ROAD) => {
  finish.mockClear();
  onWrote.mockClear();
  return mountTree(<DayApply head={HEAD} work={{ ...WORK, ...work }} desk={desk(over)} road={road} />);
};

const press = (root: Root, name: string | RegExp) => root.click(buttonsWith(root.tree, name)[0]);
const doneOf = (root: Root) => buttonsWith(root.tree, "신청했어요")[0];
const linksTo = (root: Root, href: string) => findAll(root.tree, (node) => node.tag === "a" && node.props.href === href);
const type = (root: Root, value: string) =>
  root.act(() => (propOf(byTag(root.tree, "input")[0], "onChange") as (event: { target: { value: string } }) => void)({ target: { value } }));

describe("3단계와 4단계", () => {
  it("처음에는 3단계다. 그림과 「다 적었어요」만 있고 말 · 글 · 입력 칸 · 끝내기는 없다 (apply-01, apply-02)", () => {
    const root = mount();
    const text = textOf(root.tree);
    expect(text).toContain("신청서 쓰기지금 여기");
    expect(text).toContain("3단계신청서 쓰기");
    expect(text).toContain("3번째 단계의 할 일");
    expect(text).not.toContain("전화로 이렇게 말하세요");
    expect(byTag(root.tree, "input")).toHaveLength(0);
    expect(buttonsWith(root.tree, "다 적었어요")).toHaveLength(1);
    expect(buttonsWith(root.tree, "신청했어요")).toHaveLength(0);
    expect(buttonsWith(root.tree, "신청서 다시 보기")).toHaveLength(0);
  });
  it("「다 적었어요」로 4단계에 가고 「신청서 다시 보기」로 돌아온다. 저장은 한 번만 부르고, 말과 글에 번호가 없다 (apply-03, apply-04, apply-08)", async () => {
    const root = mount();
    await press(root, "다 적었어요");
    expect(onWrote).toHaveBeenCalledTimes(1);
    expect(textOf(root.tree)).toContain("4단계신청서 내기");
    expect(textOf(root.tree)).toMatch(/전화로 이렇게 말하세요[\s\S]*카카오톡으로 정리해서 보내세요/);
    expect(textOf(root.tree)).not.toMatch(/\d\.(전화로|카카오톡으로)/);
    await press(root, "신청서 다시 보기");
    expect(textOf(root.tree)).toContain("3단계신청서 쓰기");
    expect(textOf(root.tree)).not.toContain("전화로 이렇게 말하세요");
    expect(onWrote).toHaveBeenCalledTimes(1);
    expect(finish).not.toHaveBeenCalled();
  });
  it("저장할 곳이 없으면 이 화면에서만 4단계로 넘어간다", async () => {
    const root = mount({ onWrote: null });
    await press(root, "다 적었어요");
    expect(textOf(root.tree)).toContain("4단계신청서 내기");
  });
});

describe("끝내기", () => {
  it("보내기 전, 접수 번호가 빈 때 차례로 잠기고, 다 되면 신청함을 넘긴다. 「보냈어요」는 3단계에 갔다 와도 남는다 (apply-05, apply-06)", async () => {
    const root = mount({ start: 4 });
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain(SEND_FIRST);
    expect(textOf(root.tree)).not.toContain(NEED_NUMBER);
    await press(root, "보냈어요");
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    expect(textOf(root.tree)).toContain(NEED_NUMBER);
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    await type(root, "2027-0001");
    expect(propOf(doneOf(root), "disabled")).toBe(false);
    await press(root, "신청서 다시 보기");
    await press(root, "다 적었어요");
    expect(propOf(buttonsWith(root.tree, "보냈어요")[0], "aria-pressed")).toBe(true);
    await root.click(doneOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: APPLIED, values: { receipt: "2027-0001" }, sent: { way: "after", text: AFTER } }]]);
  });
  it("안 받을 때를 골라도 끝내기 단추는 남고, 미루면 안 받은 글을 넘긴다 (apply-04)", async () => {
    const root = mount({ start: 4 });
    await press(root, "전화를 안 받을 때");
    expect(buttonsWith(root.tree, "신청했어요")).toHaveLength(1);
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    await press(root, "보냈어요, 내일 다시 전화하기");
    expect(finish.mock.calls).toEqual([[{ how: "missed", sent: { way: "missed", text: MISSED_TEXT } }]]);
  });
  it("보낼 글이 없으면 말과 글 없이 접수 번호만으로 끝낸다", async () => {
    const root = mount({ start: 4, words: null });
    expect(textOf(root.tree)).not.toContain("전화로 이렇게 말하세요");
    await type(root, "7");
    await root.click(doneOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: APPLIED, values: { receipt: "7" }, sent: null }]]);
  });
  it("볼 수만 있으면 그 까닭이 먼저고, 「다 적었어요」 · 끝내기 · 미루기가 모두 잠긴다", async () => {
    const early = mount({}, { locked: LOCKED });
    expect(propOf(buttonsWith(early.tree, "다 적었어요")[0], "disabled")).toBe(true);
    const root = mount({ start: 4 }, { locked: LOCKED });
    expect(propOf(doneOf(root), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain(LOCKED);
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    await press(root, "전화를 안 받을 때");
    expect(propOf(buttonsWith(root.tree, "보냈어요, 내일 다시 전화하기")[0], "disabled")).toBe(true);
  });
  it("저장하는 동안에는 「저장하는 중」으로 잠긴다", () => {
    const root = mount({ start: 4 }, { busy: true });
    expect(buttonsWith(root.tree, "신청했어요")).toHaveLength(0);
    expect(propOf(buttonsWith(root.tree, "저장하는 중")[0], "disabled")).toBe(true);
  });
});

describe("신청 화면 주소", () => {
  it("주소가 있으면 3 · 4단계 모두 새 탭으로 연다 (apply-07)", async () => {
    const root = mount();
    const open = () => linksTo(root, APPLY_URL).map((node) => [textOf(node), node.props.target, node.props.rel]);
    expect(open()).toEqual([["신청 화면 열기", "_blank", "noopener noreferrer"]]);
    await press(root, "다 적었어요");
    expect(open()).toEqual([["신청 화면 열기", "_blank", "noopener noreferrer"]]);
  });
  it("주소가 없으면 단추 대신 자료에 없다고 적는다 (apply-07)", () => {
    const root = mount({ url: null });
    expect(textOf(root.tree)).toContain("신청 화면: 자료에 주소 없음");
    expect(textOf(root.tree)).not.toContain("신청 화면 열기");
    expect(byTag(root.tree, "a")).toHaveLength(0);
  });
});

describe("여덟 단계를 못 읽은 때", () => {
  it("까닭과 다시 읽기를 보이고, 3단계부터 끝내기까지 그대로 할 수 있다", async () => {
    const retry = vi.fn();
    const root = mount({}, {}, { steps: null, state: "failed", retry, onOpen: () => {} });
    expect(textOf(root.tree)).toContain("여덟 단계를 읽지 못했습니다. 아래 일은 그대로 할 수 있습니다.");
    await press(root, "다시 읽기");
    expect(retry).toHaveBeenCalledTimes(1);
    await press(root, "다 적었어요");
    await press(root, "보냈어요");
    await type(root, "1");
    await root.click(doneOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: APPLIED, values: { receipt: "1" }, sent: { way: "after", text: AFTER } }]]);
  });
  it("읽는 중이면 그렇게 적고 「다 적었어요」는 눌린다", () => {
    const root = mount({}, {}, { steps: null, state: "loading", retry: null, onOpen: () => {} });
    expect(textOf(root.tree)).toContain("여덟 단계를 읽는 중입니다.");
    expect(propOf(buttonsWith(root.tree, "다 적었어요")[0], "disabled")).toBe(false);
  });
  it("길을 읽어 올 곳이 없으면 길 자리를 그리지 않는다", () => {
    const root = mount({}, {}, { steps: null, state: "none", retry: null, onOpen: () => {} });
    expect(textOf(root.tree)).not.toContain("여덟 단계");
    expect(textOf(root.tree)).not.toContain("지금 여기");
    expect(buttonsWith(root.tree, "다 적었어요")).toHaveLength(1);
  });
});
