// 전화하는 일의 몸통 — 결과와 카톡 글이 함께 움직이는지, 「보냈어요」와 저장이 언제 열리는지.
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("../kit/design.stub")).segmented);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("../kit/design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/radio", async () => ({
  ...(await import("../kit/design.stub")).radio,
  Radio: ({ children, checked, pick }: { children: ReactNode; checked?: boolean; pick?: () => void }) => (
    <button type="button" role="radio" aria-checked={checked} onClick={pick}>
      {children}
    </button>
  ),
}));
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

import { buttonsWith, byTag, find, findAll, mountTree, propOf, type Root, textOf } from "../../policy-deadline/test-kit";
import type { CallWords } from "../kit";
import { DayCall } from "./DayCall";
import type { DayCallWork, DayDesk, DayValues } from "./day-types";

const MISSED_TEXT = "대표님, 언제 통화가 편하세요?";
const NO_TEXT = "지금 바로 인터뷰를 하면 보낼 글이 없습니다. 인터뷰를 마친 뒤에 보냅니다.";
const SEND_FIRST = "카톡을 보내고 「보냈어요」를 누르세요.";
const PICK_FIRST = "통화 결과를 먼저 고르세요.";

const after = (id: string | null, values: DayValues): string | null => {
  if (id === "now") return null;
  if (id === "think") return `${values.day}에 다시 전화드릴게요.`;
  return id === "go" ? "서류를 부탁드려요." : "통화 내용을 정리해 드려요.";
};
const words = (id: string | null, values: DayValues): CallWords => ({ say: ["대표님, 안녕하세요."], needs: [], end: null, talk: { after: after(id, values), missed: MISSED_TEXT } });

const WORK: DayCallWork = {
  type: "call",
  plan: [
    { name: "신청할지 전화로 묻기", text: "마감이 8일 남았습니다." },
    { name: "답과 서류 받기", text: "물을 것과 받을 서류가 있습니다." },
    { name: "신청하기", text: "서류를 다 받으면 이어집니다." },
  ],
  choices: [
    { id: "go", title: "신청하기로 함", desc: "신청에 필요한 답과 서류를 받을 일이 바로 이어집니다." },
    {
      id: "think",
      title: "더 생각해 보겠다고 함",
      desc: "1월 4일에 다시 전화할 일로 넣습니다.",
      fields: [{ id: "day", label: "날짜", kind: "day", value: "2027-01-04", min: "2026-12-29", max: null }],
    },
    { id: "now", title: "지금 인터뷰하기로 함", desc: "인터뷰할 일이 바로 이어집니다.", none: NO_TEXT },
    { id: "miss", title: "전화를 안 받음", desc: "내일 다시 전화할 일로 넣습니다." },
  ],
  missedId: "miss",
  words,
  label: "통화 결과 저장",
};
const HEAD = { name: "서울상사", phone: "010-1234-5678" };

const finish = vi.fn();
const desk = (over: Partial<DayDesk> = {}): DayDesk => ({ busy: false, locked: null, finish, again: "내일", askBy: "2026-12-30", today: "2026-12-28", ...over });
const card = (work: Partial<DayCallWork> = {}, over: Partial<DayDesk> = {}) => <DayCall head={HEAD} work={{ ...WORK, ...work }} desk={desk(over)} />;
const mount = (work: Partial<DayCallWork> = {}, over: Partial<DayDesk> = {}) => {
  finish.mockClear();
  return mountTree(card(work, over));
};

const press = (root: Root, name: string | RegExp) => root.click(buttonsWith(root.tree, name)[0]);
const saveOf = (root: Root) => buttonsWith(root.tree, "통화 결과 저장")[0];
const sentOf = (root: Root) => buttonsWith(root.tree, "보냈어요");
/** 한 고르기 묶음에서 눌려 있는 것의 글. */
const checkedIn = (root: Root, label: string) => {
  const group = find(root.tree, (node) => node.props.role === "radiogroup" && node.props["aria-label"] === label);
  return findAll(group ?? root.tree, (node) => node.props["aria-checked"] === true).map((node) => textOf(node).split(" — ")[0]);
};
const picked = (root: Root) => checkedIn(root, "결과 고르기");
const way = (root: Root) => checkedIn(root, "카톡 글 고르기");
const typeDay = (root: Root, value: string) =>
  root.act(() => (propOf(byTag(root.tree, "input")[0], "onChange") as (event: { target: { value: string } }) => void)({ target: { value } }));

describe("처음 화면", () => {
  it("차례 세 칸이 번호와 함께 보이고 첫 칸만 지금 단계다 (quiet-01, quiet-02, quiet-03)", () => {
    const root = mount();
    const steps = byTag(root.tree, "li");
    expect(textOf(root.tree)).toContain("이 차례로 하세요");
    expect(steps.map(textOf)).toEqual(["1신청할지 전화로 묻기마감이 8일 남았습니다.", "2답과 서류 받기물을 것과 받을 서류가 있습니다.", "3신청하기서류를 다 받으면 이어집니다."]);
    expect(steps.map((step) => propOf(step, "aria-current"))).toEqual(["step", undefined, undefined]);
    expect(String(propOf(byTag(root.tree, "ol")[0], "className"))).toContain("sm:grid-cols-3");
  });
  it("차례가 없는 전화에는 「이 차례로 하세요」 칸을 그리지 않는다", () => {
    expect(textOf(mount({ plan: [] }).tree)).not.toContain("이 차례로 하세요");
  });
  it("전화 말 · 결과 고르기 · 카톡 글이 1 · 2 · 3번으로 이어진다 (call-01, call-02, call-03)", () => {
    const text = textOf(mount().tree);
    expect(text).toContain("1.전화로 이렇게 말하세요");
    expect(text).toContain("2.통화 결과를 하나만 고르세요");
    expect(text).toContain("고른 결과에 맞는 카톡 글이 아래에 나옵니다.");
    expect(text).toContain("3.카카오톡으로 정리해서 보내세요");
  });
  it("결과를 고르기 전에는 「보냈어요」도 입력 칸도 없고 저장이 잠긴다 (call-08, call-10)", () => {
    const root = mount();
    expect(picked(root)).toEqual([]);
    expect(sentOf(root)).toHaveLength(0);
    expect(byTag(root.tree, "input")).toHaveLength(0);
    expect(propOf(saveOf(root), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain(PICK_FIRST);
  });
});

describe("결과와 카톡 글", () => {
  it("결과를 고르면 글이 바뀌고 「보냈어요」가 나오며, 누르기 전에는 저장이 잠긴다 (call-04, call-08, call-11)", async () => {
    const root = mount();
    await press(root, /^신청하기로 함/);
    expect(textOf(root.tree)).toContain("서류를 부탁드려요.");
    expect(textOf(root.tree)).not.toContain("통화 내용을 정리해 드려요.");
    expect(sentOf(root)).toHaveLength(1);
    expect(propOf(saveOf(root), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain(SEND_FIRST);
  });
  it("「보냈어요」를 누르고 저장하면 고른 결과와 화면에 보인 글을 넘긴다 (call-13)", async () => {
    const root = mount();
    await press(root, /^신청하기로 함/);
    await press(root, "보냈어요");
    expect(propOf(saveOf(root), "disabled")).toBe(false);
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    await root.click(saveOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "go", values: {}, sent: { way: "after", text: "서류를 부탁드려요." } }]]);
  });
  it("「전화를 안 받음」을 고르면 안 받을 때 글이 보이고 그 결과로 끝낸다 (call-05)", async () => {
    const root = mount();
    await press(root, /^전화를 안 받음/);
    expect(way(root)).toEqual(["전화를 안 받을 때"]);
    expect(textOf(root.tree)).toContain(MISSED_TEXT);
    await press(root, "보냈어요");
    await root.click(saveOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "miss", values: {}, sent: { way: "missed", text: MISSED_TEXT } }]]);
  });
  it("카톡 칸에서 「전화를 안 받을 때」를 누르면 결과도 「전화를 안 받음」이 된다 (call-06)", async () => {
    const root = mount();
    await press(root, "전화를 안 받을 때");
    expect(picked(root)).toEqual(["전화를 안 받음"]);
    expect(way(root)).toEqual(["전화를 안 받을 때"]);
  });
  it("안 받음 상태에서 「통화한 뒤」를 누르면 결과가 풀린다 (call-07)", async () => {
    const root = mount();
    await press(root, /^전화를 안 받음/);
    await press(root, "통화한 뒤");
    expect(picked(root)).toEqual([]);
    expect(way(root)).toEqual(["통화한 뒤"]);
    expect(sentOf(root)).toHaveLength(0);
    expect(textOf(root.tree)).toContain(PICK_FIRST);
  });
  it("다른 결과를 고른 채 「통화한 뒤」를 다시 눌러도 결과와 「보냈어요」는 그대로다", async () => {
    const root = mount();
    await press(root, /^신청하기로 함/);
    await press(root, "보냈어요");
    await press(root, "통화한 뒤");
    expect(picked(root)).toEqual(["신청하기로 함"]);
    expect(propOf(sentOf(root)[0], "aria-pressed")).toBe(true);
  });
  it("결과를 바꾸면 「보냈어요」가 풀리고, 돌아와도 다시 눌러야 한다 (call-09)", async () => {
    const root = mount();
    await press(root, /^신청하기로 함/);
    await press(root, "보냈어요");
    await press(root, /^더 생각해 보겠다고 함/);
    expect(propOf(sentOf(root)[0], "aria-pressed")).toBe(false);
    await press(root, /^신청하기로 함/);
    expect(propOf(sentOf(root)[0], "aria-pressed")).toBe(false);
    expect(propOf(saveOf(root), "disabled")).toBe(true);
  });
  it("「보냈어요」를 누른 뒤 글이 달라지면 다시 눌러야 한다 (call-09)", async () => {
    const root = mount();
    await press(root, /^신청하기로 함/);
    await press(root, "보냈어요");
    root.update(card({ words: () => ({ ...words("go", {}), talk: { after: "새로 바뀐 글", missed: MISSED_TEXT } }) }));
    expect(propOf(sentOf(root)[0], "aria-pressed")).toBe(false);
    expect(propOf(saveOf(root), "disabled")).toBe(true);
  });
  it("보낼 글이 없는 결과는 「보냈어요」 없이 저장한다 (call-12)", async () => {
    const root = mount();
    await press(root, /^지금 인터뷰하기로 함/);
    expect(textOf(root.tree)).toContain(NO_TEXT);
    expect(sentOf(root)).toHaveLength(0);
    expect(propOf(saveOf(root), "disabled")).toBe(false);
    await root.click(saveOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "now", values: {}, sent: null }]]);
  });
});

describe("결과에 딸린 칸", () => {
  it("고른 결과에 칸이 있을 때만 미리 채운 값으로 보인다", async () => {
    const root = mount();
    await press(root, /^더 생각해 보겠다고 함/);
    expect(byTag(root.tree, "input").map((input) => propOf(input, "value"))).toEqual(["2027-01-04"]);
    expect(textOf(root.tree)).toContain("2027-01-04에 다시 전화드릴게요.");
    await press(root, /^신청하기로 함/);
    expect(byTag(root.tree, "input")).toHaveLength(0);
  });
  it("값을 바꾸면 글이 바뀌고 「보냈어요」가 풀리며, 저장에는 바꾼 값이 간다 (call-09)", async () => {
    const root = mount();
    await press(root, /^더 생각해 보겠다고 함/);
    await press(root, "보냈어요");
    await typeDay(root, "2027-01-06");
    expect(textOf(root.tree)).toContain("2027-01-06에 다시 전화드릴게요.");
    expect(propOf(sentOf(root)[0], "aria-pressed")).toBe(false);
    await press(root, "보냈어요");
    await root.click(saveOf(root));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "think", values: { day: "2027-01-06" }, sent: { way: "after", text: "2027-01-06에 다시 전화드릴게요." } }]]);
  });
  it("칸이 비었으면 그 까닭을 「보냈어요」 까닭보다 먼저 적는다", async () => {
    const root = mount();
    await press(root, /^더 생각해 보겠다고 함/);
    await typeDay(root, "");
    expect(textOf(root.tree)).toContain("날짜를 적으세요.");
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    await press(root, "보냈어요");
    expect(propOf(saveOf(root), "disabled")).toBe(true);
  });
  it("칸을 채웠어도 저장할 수 없는 날이면 그 까닭을 적고 잠근다", async () => {
    const root = mount({ miss: (id, values) => (id === "think" && values.day === "2027-01-09" ? "1월 9일은 쉬는 날입니다." : null) });
    await press(root, /^더 생각해 보겠다고 함/);
    expect(textOf(root.tree)).not.toContain("쉬는 날");
    await typeDay(root, "2027-01-09");
    await press(root, "보냈어요");
    expect(textOf(root.tree)).toContain("1월 9일은 쉬는 날입니다.");
    expect(propOf(saveOf(root), "disabled")).toBe(true);
  });
  it("다른 결과에 갔다 오면 미리 채운 값으로 돌아간다", async () => {
    const root = mount();
    await press(root, /^더 생각해 보겠다고 함/);
    await typeDay(root, "2027-01-06");
    await press(root, /^신청하기로 함/);
    await press(root, /^더 생각해 보겠다고 함/);
    expect(propOf(byTag(root.tree, "input")[0], "value")).toBe("2027-01-04");
  });
});

describe("저장할 수 없을 때", () => {
  it("볼 수만 있으면 다른 까닭보다 먼저 그 글을 적고 저장을 잠근다", async () => {
    const locked = "볼 수만 있어 저장할 수 없습니다.";
    const root = mount({}, { locked });
    expect(textOf(root.tree)).toContain(locked);
    expect(textOf(root.tree)).not.toContain(PICK_FIRST);
    await press(root, /^지금 인터뷰하기로 함/);
    expect(textOf(root.tree)).toContain(locked);
    expect(propOf(saveOf(root), "disabled")).toBe(true);
  });
  it("저장하는 동안에는 끝내기 단추를 다시 누를 수 없다", () => {
    const root = mount({}, { busy: true });
    expect(propOf(buttonsWith(root.tree, "저장하는 중")[0], "disabled")).toBe(true);
    expect(buttonsWith(root.tree, "통화 결과 저장")).toHaveLength(0);
  });
});
