// 결과 확인의 몸통 — 말이 먼저인 일과 결과가 먼저인 일의 차례, 「보냈어요」, 잠긴 까닭, 금액 칸, 빠진 날짜.
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("../kit/design.stub")).segmented);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("../kit/design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/radio", async () => (await import("../kit/design.stub")).radio);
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

import { buttonsWith, byTag, find, mountTree, propOf, type Root, textOf } from "../../policy-deadline/test-kit";
import type { GuideStep } from "../guide/guide-types";
import type { CallWords } from "../kit";
import { DayFill, DayPick, DayStep } from "./DayCheck";
import type { DayDesk, DayFillWork, DayPickWork, DayRoad, DayStepWork } from "./day-types";

const SEND_FIRST = "카톡을 보내고 「보냈어요」를 누르세요.";
const PICK_FIRST = "결과를 먼저 고르세요.";
const AFTER = "결과를 알려 드려요.";
const MISSED_TEXT = "대표님, 통화가 어려우셔서 적어 드려요.";
const LOCKED = "볼 수만 있는 계정입니다.";

const IDS = ["rules", "lacks", "form", "send", "wait", "promise", "cash", "fee"] as const;
const NAMES = ["조건 확인", "모자란 것 받기", "신청서 쓰기", "신청서 내기", "심사 기다리기", "약정 맺기", "입금 확인", "성공보수 받기"];
const STEPS: GuideStep[] = IDS.map((id, i) => ({ id, name: NAMES[i], days: null, goal: "", todo: [], screen: null, careful: null }));
const ROAD: DayRoad = { steps: STEPS, state: "ready", retry: null, onOpen: () => {} };
const WORDS: CallWords = { say: ["대표님, 안녕하세요."], needs: [], end: null, talk: { after: AFTER, missed: MISSED_TEXT } };
const HEAD = { name: "서울상사", phone: "010-1234-5678" };

const finish = vi.fn();
const desk = (over: Partial<DayDesk> = {}): DayDesk => ({ busy: false, locked: null, finish, again: "내일", askBy: "2026-12-30", today: "2026-12-28", ...over });

/** 결과가 먼저인 일 — 심사 결과. 「떨어짐」만 알릴 말이 있다. */
const REVIEW: DayPickWork = {
  type: "pick",
  now: 5,
  ask: "결과를 보고 하나만 누르세요",
  choices: [
    { id: "won", title: "선정됨", desc: "약정을 맺는 일이 바로 이어집니다." },
    { id: "lost", title: "떨어짐", desc: "내일 다음 정책을 안내할 일로 넣습니다." },
    { id: "waiting", title: "아직 발표 전", desc: "내일 다시 확인할 일로 넣습니다." },
  ],
  words: (id) => (id === "lost" ? WORDS : null),
  label: "결과 저장",
};

/** 말이 먼저인 일 — 성공보수 입금 확인. */
const PAID: DayPickWork = {
  type: "pick",
  now: 8,
  ask: "대표님 답을 듣고 하나만 누르세요",
  choices: [
    {
      id: "paid",
      title: "성공보수가 들어옴",
      desc: "이 정책을 끝내고 다음 정책을 준비합니다.",
      fields: [
        { id: "date", label: "들어온 날", kind: "day", value: "2026-12-28", min: "2026-01-01", max: "2026-12-28" },
        { id: "amount", label: "들어온 금액", kind: "won", value: "" },
      ],
    },
    { id: "unpaid", title: "아직 안 들어옴", desc: "내일 다시 확인할 일로 넣습니다." },
  ],
  words: () => WORDS,
  label: "확인 결과 저장",
};

const STEP: DayStepWork = { type: "step", now: 6, words: WORDS, label: "대표님께 알렸어요" };
const FILL: DayFillWork = { type: "fill", fields: [{ id: "date", label: "받은 날", kind: "day", value: "", min: "2026-01-01", max: "2026-12-28" }], label: "날짜 저장" };

const mount = (node: ReactElement) => {
  finish.mockClear();
  return mountTree(node);
};
const pick = (work: DayPickWork, over: Partial<DayDesk> = {}) => mount(<DayPick head={HEAD} work={work} desk={desk(over)} road={ROAD} />);
const step = (work: Partial<DayStepWork> = {}, over: Partial<DayDesk> = {}) => mount(<DayStep head={HEAD} work={{ ...STEP, ...work }} desk={desk(over)} road={ROAD} />);

const press = (root: Root, name: string | RegExp) => root.click(buttonsWith(root.tree, name)[0]);
const buttonOf = (root: Root, label: string) => buttonsWith(root.tree, label)[0];
const sentOn = (root: Root) => propOf(buttonsWith(root.tree, "보냈어요")[0], "aria-pressed");
const type = (root: Root, index: number, value: string) =>
  root.act(() => (propOf(byTag(root.tree, "input")[index], "onChange") as (event: { target: { value: string } }) => void)({ target: { value } }));
/** 글들이 화면에 이 차례로 나오는가. */
const inOrder = (root: Root, ...parts: string[]) => {
  const text = textOf(root.tree);
  const at = parts.map((part) => text.indexOf(part));
  expect(at.filter((i) => i < 0)).toEqual([]);
  expect(at).toEqual([...at].sort((a, b) => a - b));
};
/** 화면에 적힌 잠긴 까닭. */
const reason = (root: Root, text: string) => find(root.tree, (node) => node.tag === "p" && textOf(node) === text);

describe("말이 먼저인 일", () => {
  it("길 · 그 단계 · 말과 글 · 결과 고르기 차례다. 말과 글에 번호가 없다 (check-04, check-05, check-06, check-07)", () => {
    const root = pick(PAID);
    inOrder(root, "지금 여기", "8단계성공보수 받기", "전화로 이렇게 말하세요", "대표님 답을 듣고 하나만 누르세요", "성공보수가 들어옴");
    expect(textOf(root.tree)).not.toContain("1.전화로");
  });
  it("잠긴 까닭은 결과 고르기 → 보내기 → 그 결과의 까닭 → 빈 칸 차례다. 금액을 적으면 끝낸다 (check-08, check-09, check-21)", async () => {
    let blocked = true;
    const root = pick({ ...PAID, miss: () => (blocked ? "쉬는 날은 고를 수 없습니다." : null) });
    expect(reason(root, PICK_FIRST)).toMatchObject({ tag: "p" });
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    await press(root, /^성공보수가 들어옴/);
    expect(reason(root, SEND_FIRST)).toMatchObject({ tag: "p" });
    await press(root, "보냈어요");
    expect(reason(root, "쉬는 날은 고를 수 없습니다.")).toMatchObject({ tag: "p" });
    blocked = false;
    await type(root, 1, "0");
    expect(textOf(root.tree)).toContain("들어온 금액은 0보다 커야 합니다.");
    await type(root, 1, "");
    expect(textOf(root.tree)).toContain("들어온 금액을 적으세요.");
    expect(propOf(buttonOf(root, "확인 결과 저장"), "disabled")).toBe(true);
    await type(root, 1, "1,100,000");
    expect(propOf(buttonOf(root, "확인 결과 저장"), "disabled")).toBe(false);
    expect(sentOn(root)).toBe(true);
    await root.click(buttonOf(root, "확인 결과 저장"));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "paid", values: { date: "2026-12-28", amount: "1100000" }, sent: { way: "after", text: AFTER } }]]);
  });
  it("보낼 글이 필요 없는 결과를 고르면 「보냈어요」 없이 끝낸다. 다른 결과로 바꾸면 다시 잠긴다", async () => {
    const root = pick({ ...PAID, choices: PAID.choices.map((choice) => (choice.id === "paid" ? { ...choice, noTalk: true } : choice)) });
    expect(reason(root, PICK_FIRST)).toMatchObject({ tag: "p" });
    await press(root, /^성공보수가 들어옴/);
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    // 카톡이 필요 없어도 금액은 적어야 한다.
    expect(textOf(root.tree)).toContain("들어온 금액을 적으세요.");
    await press(root, /^아직 안 들어옴/);
    expect(reason(root, SEND_FIRST)).toMatchObject({ tag: "p" });
    await press(root, /^성공보수가 들어옴/);
    await type(root, 1, "1,100,000");
    await root.click(buttonOf(root, "확인 결과 저장"));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "paid", values: { date: "2026-12-28", amount: "1100000" }, sent: null }]]);
  });
  it("결과를 바꿔도 「보냈어요」는 남는다", async () => {
    const root = pick(PAID);
    await press(root, "보냈어요");
    await press(root, /^성공보수가 들어옴/);
    await press(root, /^아직 안 들어옴/);
    expect(sentOn(root)).toBe(true);
    await root.click(buttonOf(root, "확인 결과 저장"));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "unpaid", values: {}, sent: { way: "after", text: AFTER } }]]);
  });
  it("안 받으면 미루고 안 받은 글을 넘긴다 (check-06)", async () => {
    const root = pick(PAID);
    await press(root, "전화를 안 받을 때");
    await press(root, "보냈어요, 내일 다시 전화하기");
    expect(finish.mock.calls).toEqual([[{ how: "missed", sent: { way: "missed", text: MISSED_TEXT } }]]);
  });
  it("볼 수만 있으면 그 까닭이 먼저고 끝내기와 미루기가 잠긴다", async () => {
    const root = pick(PAID, { locked: LOCKED });
    expect(reason(root, LOCKED)).toMatchObject({ tag: "p" });
    expect(textOf(root.tree)).not.toContain(SEND_FIRST);
    expect(propOf(buttonOf(root, "확인 결과 저장"), "disabled")).toBe(true);
    await press(root, "전화를 안 받을 때");
    expect(propOf(buttonOf(root, "보냈어요, 내일 다시 전화하기"), "disabled")).toBe(true);
  });
});

describe("결과가 먼저인 일", () => {
  it("고르기 전에는 말이 없고 끝내기가 잠긴다 (check-07, check-08)", () => {
    const root = pick(REVIEW);
    inOrder(root, "지금 여기", "5단계심사 기다리기", "결과를 보고 하나만 누르세요", PICK_FIRST);
    expect(textOf(root.tree)).not.toContain("전화로 이렇게 말하세요");
    expect(propOf(buttonOf(root, "결과 저장"), "disabled")).toBe(true);
  });
  it("알릴 말이 없는 결과는 바로 끝낸다 (check-10)", async () => {
    const root = pick(REVIEW);
    await press(root, /^선정됨/);
    expect(textOf(root.tree)).not.toContain("전화로 이렇게 말하세요");
    await root.click(buttonOf(root, "결과 저장"));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "won", values: {}, sent: null }]]);
  });
  it("「떨어짐」은 고르기 칸 아래에 말과 글이 나오고 보낸 뒤에 끝낸다. 미루기는 없다 (check-11)", async () => {
    const root = pick(REVIEW);
    await press(root, /^떨어짐/);
    inOrder(root, "결과를 보고 하나만 누르세요", "전화로 이렇게 말하세요", AFTER, "결과 저장");
    expect(buttonsWith(root.tree, "결과 저장")).toHaveLength(1);
    expect(reason(root, SEND_FIRST)).toMatchObject({ tag: "p" });
    await press(root, "보냈어요");
    expect(propOf(buttonOf(root, "결과 저장"), "disabled")).toBe(false);
    await root.click(buttonOf(root, "결과 저장"));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "lost", values: {}, sent: { way: "after", text: AFTER } }]]);
  });
  it("결과를 바꾸면 「보냈어요」가 풀린다 (check-12)", async () => {
    const root = pick(REVIEW);
    await press(root, /^떨어짐/);
    await press(root, "보냈어요");
    await press(root, /^선정됨/);
    await press(root, /^떨어짐/);
    expect(sentOn(root)).toBe(false);
    expect(propOf(buttonOf(root, "결과 저장"), "disabled")).toBe(true);
  });
  it("안 받을 때 글을 보냈다고 표시하면 그 글로 기록한다", async () => {
    const root = pick(REVIEW);
    await press(root, /^떨어짐/);
    await press(root, "전화를 안 받을 때");
    expect(buttonsWith(root.tree, /다시 전화하기/)).toHaveLength(0);
    await press(root, "보냈어요");
    await press(root, "통화한 뒤");
    expect(sentOn(root)).toBe(false);
    await root.click(buttonOf(root, "결과 저장"));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "lost", values: {}, sent: { way: "missed", text: MISSED_TEXT } }]]);
  });
  it("말이 먼저인 일에서 로딩 중 「보냈어요」를 눌렀다가 금액이 도착해 글이 바뀌면 다시 확인해야 한다", async () => {
    const root = pick(PAID);
    await press(root, /^아직 안 들어옴/);
    await press(root, "보냈어요");
    expect(sentOn(root)).toBe(true);
    expect(propOf(buttonOf(root, "확인 결과 저장"), "disabled")).toBe(false);

    const updated: DayPickWork = {
      ...PAID,
      words: () => ({ ...WORDS, talk: { after: "성공보수 100만 원 입금 확인 부탁드려요.", missed: MISSED_TEXT } }),
    };
    root.update(<DayPick head={HEAD} work={updated} desk={desk()} road={ROAD} />);
    await root.settle();
    expect(sentOn(root)).toBe(false);
    expect(propOf(buttonOf(root, "확인 결과 저장"), "disabled")).toBe(true);
  });
});

describe("그림대로 하고 알리는 일", () => {
  it("길 · 단계 · 말과 글 차례이고 말과 글에 번호가 없다. 보낸 뒤에 「대표님께 알렸어요」가 열린다 (check-01, check-02, check-03)", async () => {
    const root = step();
    inOrder(root, "지금 여기", "6단계약정 맺기", "전화로 이렇게 말하세요", "카카오톡으로 정리해서 보내세요", "대표님께 알렸어요");
    expect(textOf(root.tree)).not.toMatch(/\d\.(전화로|카카오톡으로)/);
    expect(propOf(buttonOf(root, "대표님께 알렸어요"), "disabled")).toBe(true);
    expect(reason(root, SEND_FIRST)).toMatchObject({ tag: "p" });
    await press(root, "보냈어요");
    await root.click(buttonOf(root, "대표님께 알렸어요"));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: { way: "after", text: AFTER } }]]);
  });
  it("안 받을 때를 고르면 끝내기 단추가 숨고, 미루면 안 받은 글을 넘긴다 (check-01)", async () => {
    const root = step();
    await press(root, "전화를 안 받을 때");
    expect(buttonsWith(root.tree, "대표님께 알렸어요")).toHaveLength(0);
    await press(root, "보냈어요, 내일 다시 전화하기");
    expect(finish.mock.calls).toEqual([[{ how: "missed", sent: { way: "missed", text: MISSED_TEXT } }]]);
  });
  it("알릴 말이 없으면 끝내기만 있고 바로 끝낸다", async () => {
    const root = step({ words: null });
    expect(textOf(root.tree)).not.toContain("전화로 이렇게 말하세요");
    await root.click(buttonOf(root, "대표님께 알렸어요"));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: null }]]);
  });
});

describe("빠진 날짜", () => {
  it("날짜를 적기 전에는 잠기고, 적으면 그 날짜를 넘긴다", async () => {
    const root = mount(<DayFill work={FILL} desk={desk()} />);
    expect(textOf(root.tree)).toContain("빠진 날짜를 적으세요");
    expect(propOf(buttonOf(root, "날짜 저장"), "disabled")).toBe(true);
    expect(reason(root, "받은 날을 적으세요.")).toMatchObject({ tag: "p" });
    await type(root, 0, "2026-12-20");
    await root.click(buttonOf(root, "날짜 저장"));
    expect(finish.mock.calls).toEqual([[{ how: "result", id: "got_all", values: { date: "2026-12-20" }, sent: null }]]);
  });
  it("볼 수만 있으면 잠기고 까닭이 보인다", () => {
    const root = mount(<DayFill work={FILL} desk={desk({ locked: LOCKED })} />);
    expect(propOf(buttonOf(root, "날짜 저장"), "disabled")).toBe(true);
    expect(reason(root, LOCKED)).toMatchObject({ tag: "p" });
  });
});
