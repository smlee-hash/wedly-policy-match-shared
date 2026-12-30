// 「오늘 할 일」 왼쪽 목록 — 세 묶음, 거르기, 앞 10건, 다음에 할 일, 끝낸 일.
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

import { RiArrowGoBackLine } from "@remixicon/react";
import { byTag, buttonsWith, find, findAll, type HostNode, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import { DayList, type DayListProps } from "./DayList";
import type { DayPast, DayRow, DayWait } from "./day-types";

const row = (id: string, over: Partial<DayRow> = {}): DayRow => ({ id, kind: "talk", name: `회사${id}`, title: `할 일 ${id}`, pill: null, section: "today", ...over });
const many = (n: number, over: Partial<DayRow> = {}): DayRow[] => Array.from({ length: n }, (_, i) => row(String(i + 1), over));
const wait = (key: string, over: Partial<DayWait> = {}): DayWait => ({ key, name: `대기${key}`, what: `다음 일 ${key}`, day: null, by: null, ...over });
const past = (id: string, over: Partial<DayPast> = {}): DayPast => ({ id, name: `끝${id}`, title: `끝낸 제목 ${id}`, picked: "신청하기로 함", undo: () => {}, ...over });

const PROPS: DayListProps = { rows: [], kind: null, picked: null, onPick: () => {}, onAll: () => {}, waits: [], past: [], busy: false };
const mount = (over: Partial<DayListProps> = {}) => mountTree(<DayList {...PROPS} {...over} />);

const classOf = (node: HostNode | undefined): string[] => String(node?.props.className ?? "").split(" ");
/** 화면 낭독 이름이 붙은 구역. */
const area = (tree: HostNode, label: string): HostNode | undefined => find(tree, (node) => node.tag === "section" && node.props["aria-label"] === label);
const turn = (tree: HostNode): HostNode => area(tree, "오늘 할 차례") as HostNode;
const heads = (tree: HostNode): string[] => byTag(turn(tree), "h3").map(textOf);
const names = (tree: HostNode): string[] => findAll(turn(tree), (node) => node.tag === "span" && classOf(node).includes("truncate")).map(textOf);
const rowButtons = (tree: HostNode): HostNode[] => byTag(turn(tree), "li").map((li) => byTag(li, "button")[0]);
const opener = (tree: HostNode, label: string): HostNode | undefined => find(tree, (node) => node.tag === "button" && node.props["aria-label"] === label);
const openers = (tree: HostNode): unknown[] => byTag(tree, "button").map((one) => propOf(one, "aria-label")).filter((label) => label !== undefined);

const MIXED: DayRow[] = [
  row("하", { section: "today" }),
  row("파", { section: "first" }),
  row("카", { section: "quiet", kind: "quiet" }),
  row("가", { section: "first" }),
  row("나", { section: "today" }),
];

describe("오늘 할 차례", () => {
  it("남은 일이 고객 이름 줄로 보이고, 줄마다 종류 색 그림, 굵은 말줄임 이름, 낱말에서 바뀌는 제목이 있다 (list-01, list-11, list-12, list-15)", () => {
    const tree = mount({ rows: [row("가", { kind: "docs", name: "예시인쇄", title: "서류 세 가지 받기" })] }).tree;
    const [one] = rowButtons(tree);
    expect(textOf(one)).toBe("예시인쇄서류 세 가지 받기");
    const tile = find(one, (node) => node.tag === "span" && propOf(node, "aria-hidden") === true);
    expect(classOf(tile)).toEqual(expect.arrayContaining(["bg-status-orange-background", "text-status-orange-text", "rounded-full"]));
    const name = find(one, (node) => node.tag === "span" && textOf(node) === "예시인쇄" && classOf(node).includes("truncate"));
    expect(classOf(name)).toContain("text-body-semibold");
    const title = find(one, (node) => node.tag === "span" && textOf(node) === "서류 세 가지 받기");
    expect(classOf(title)).toContain("break-keep");
  });

  it("세 묶음을 「가장 먼저, 연락 끊긴 고객, 오늘 안에」 차례로 세우고 묶음 안은 받은 차례 그대로다 (list-04, list-05, list-07)", () => {
    const tree = mount({ rows: MIXED }).tree;
    expect(heads(tree)).toEqual(["가장 먼저2", "연락 끊긴 고객1", "오늘 안에2"]);
    expect(names(tree)).toEqual(["회사파", "회사가", "회사카", "회사하", "회사나"]);
  });

  it("묶음 제목 옆 숫자는 줄 수와 같고, 줄이 없는 묶음은 제목도 없다 (list-08, list-09)", () => {
    const tree = mount({ rows: many(3) }).tree;
    expect(heads(tree)).toEqual(["오늘 안에3"]);
    expect(byTag(turn(tree), "li")).toHaveLength(3);
    expect(textOf(tree)).not.toContain("가장 먼저");
    expect(textOf(turn(tree))).not.toContain("연락 끊긴 고객");
  });

  it("연락 끊긴 고객 묶음이 있을 때만 규칙 날수를 넣은 설명이 보인다 (list-06)", () => {
    const note = "7일 동안 나눈 이야기도 없고 다음 일정도 없습니다. 오늘 모두 연락하세요.";
    expect(textOf(mount({ rows: MIXED }).tree)).toContain(note);
    expect(textOf(mount({ rows: many(2) }).tree)).not.toContain("동안 나눈 이야기도 없고");
  });

  it("보이는 일이 하나도 없으면 모두 끝냈다고 적고, 하나라도 있으면 적지 않는다 (list-10)", () => {
    const done = "오늘 할 일을 모두 끝냈습니다.";
    expect(textOf(turn(mount().tree))).toBe(done);
    expect(textOf(turn(mount({ rows: many(1), kind: "money" }).tree))).toContain(done);
    expect(textOf(mount({ rows: many(1) }).tree)).not.toContain(done);
  });

  it("종류를 고르면 그 종류만 보이고 무엇만 보는 중인지 맨 위에 적는다 (list-02)", () => {
    const tree = mount({ rows: MIXED, kind: "quiet" }).tree;
    expect(textOf(turn(tree)).startsWith("연락 끊긴 고객만 보는 중모두 보기")).toBe(true);
    expect(names(tree)).toEqual(["회사카"]);
    expect(heads(tree)).toEqual(["연락 끊긴 고객1"]);
    const all = mount({ rows: MIXED }).tree;
    expect(textOf(all)).not.toContain("만 보는 중");
    expect(buttonsWith(all, "모두 보기")).toHaveLength(0);
  });

  it("거르기 옆 「모두 보기」를 누르면 거르기를 풀라고 알린다 (list-03)", async () => {
    const onAll = vi.fn();
    const root = mount({ rows: MIXED, kind: "talk", onAll });
    await root.click(buttonsWith(root.tree, "모두 보기")[0]);
    expect(onAll).toHaveBeenCalledTimes(1);
  });

  it("꼬리표는 있을 때만 붙고 약속과 새 일은 파랑, 늦음은 빨강, 곧 마감은 노랑, 보통은 회색이다 (list-13, list-14)", () => {
    const tones = [
      ["now", "14:00", "bg-status-blue-background"],
      ["new", "새 고객", "bg-status-blue-background"],
      ["late", "3일 늦음", "bg-status-rose-background"],
      ["soon", "2일 남음", "bg-status-yellow-background"],
      ["plain", "오늘", "bg-background-tertiary-default"],
    ] as const;
    const rows = [...tones.map(([tone, text]) => row(tone, { pill: { tone, text } })), row("none")];
    const got = rowButtons(mount({ rows }).tree);
    tones.forEach(([, text, color], i) => {
      const chip = find(got[i], (node) => node.tag === "span" && textOf(node) === text);
      expect(classOf(chip)).toContain(color);
    });
    expect(textOf(got[5])).toBe("회사none할 일 none");
  });

  it("줄을 누르면 그 일의 번호를 알리고, 지금 연 줄만 강조색과 현재 위치 표시가 있다 (list-16, list-17)", async () => {
    const onPick = vi.fn();
    const root = mount({ rows: many(3), picked: "2", onPick });
    const got = rowButtons(root.tree);
    await root.click(got[2]);
    expect(onPick.mock.calls).toEqual([["3"]]);
    expect(got.map((one) => propOf(one, "aria-current"))).toEqual([undefined, true, undefined]);
    expect(got.map((one) => classOf(one).includes("border-accent-500"))).toEqual([false, true, false]);
    expect(classOf(got[1])).toContain("bg-pill-tab-blue-selected-background");
  });
});

describe("앞 10건", () => {
  it("묶음마다 앞 10건만 보이고 건수는 전체이며, 단추를 누르면 그 묶음만 모두 편다 (list-08)", async () => {
    const rows = [...many(12), ...many(11, { section: "first" }).map((one) => ({ ...one, id: `f${one.id}`, name: `먼저${one.id}` }))];
    const root = mount({ rows });
    expect(heads(root.tree)).toEqual(["가장 먼저11", "오늘 안에12"]);
    expect(names(root.tree)).toHaveLength(20);
    expect(openers(root.tree)).toEqual(["가장 먼저 11건 모두 보기", "오늘 안에 12건 모두 보기"]);
    await root.click(opener(root.tree, "오늘 안에 12건 모두 보기"));
    expect(names(root.tree)).toHaveLength(22);
    expect(names(root.tree).at(-1)).toBe("회사12");
    expect(openers(root.tree)).toEqual(["가장 먼저 11건 모두 보기"]);
    expect(heads(root.tree)).toEqual(["가장 먼저11", "오늘 안에12"]);
  });

  it("10건까지는 펴는 단추가 없다", () => {
    const tree = mount({ rows: many(10), waits: Array.from({ length: 10 }, (_, i) => wait(String(i))), past: Array.from({ length: 10 }, (_, i) => past(String(i))) }).tree;
    expect(names(tree)).toHaveLength(10);
    expect(openers(tree)).toEqual([]);
    expect(buttonsWith(tree, "모두 보기")).toHaveLength(0);
  });

  it("고른 줄이 10번째 뒤에 있으면 그 묶음은 처음부터 편 채로 보인다", () => {
    expect(names(mount({ rows: many(12), picked: "11" }).tree)).toHaveLength(12);
    expect(openers(mount({ rows: many(12), picked: "11" }).tree)).toEqual([]);
    expect(names(mount({ rows: many(12), picked: "10" }).tree)).toHaveLength(10);
  });

  it("다음에 할 일과 끝낸 일도 앞 10건만 보이고, 단추를 누르면 모두 편다 (list-24)", async () => {
    const root = mount({ waits: Array.from({ length: 13 }, (_, i) => wait(String(i))), past: Array.from({ length: 11 }, (_, i) => past(String(i))) });
    const count = (label: string) => byTag(area(root.tree, label) as HostNode, "li").length;
    expect([count("다음에 할 일"), count("끝낸 일")]).toEqual([10, 10]);
    expect(textOf(area(root.tree, "끝낸 일") as HostNode).startsWith("끝낸 일11")).toBe(true);
    await root.click(opener(root.tree, "다음에 할 일 13건 모두 보기"));
    expect([count("다음에 할 일"), count("끝낸 일")]).toEqual([13, 10]);
    await root.click(opener(root.tree, "끝낸 일 11건 모두 보기"));
    expect([count("다음에 할 일"), count("끝낸 일")]).toEqual([13, 11]);
    expect(openers(root.tree)).toEqual([]);
  });
});

describe("다음에 할 일", () => {
  it("설명과 함께 받은 차례대로 날짜, 늦어도, 확인 중 가운데 하나를 적는다 (list-18, list-19, list-20, list-21, list-22)", () => {
    const waits = [wait("a", { day: "2026-12-30", by: "2027-01-04" }), wait("b", { by: "2027-01-04" }), wait("c")];
    const box = area(mount({ waits }).tree, "다음에 할 일") as HostNode;
    expect(textOf(box)).toContain("날이 되면 「오늘 할 일」로 저절로 올라옵니다.");
    expect(byTag(box, "li").map(textOf)).toEqual(["대기a다음 일 a12월 30일(수)", "대기b다음 일 b늦어도 1월 4일(월)", "대기c다음 일 c확인 중"]);
  });

  it("다음에 할 일이 0건이면 목록 대신 모든 고객에게 오늘 할 일이 있다는 한 줄을 보인다 (list-23)", () => {
    const box = area(mount({ rows: many(1) }).tree, "다음에 할 일") as HostNode;
    expect(byTag(box, "ul")).toHaveLength(0);
    expect(textOf(box)).toBe("다음에 할 일날이 되면 「오늘 할 일」로 저절로 올라옵니다.0모든 고객에게 오늘 할 일이 있습니다. 끝내면 다음 할 일이 여기에 나옵니다.");
    const line = find(box, (node) => node.tag === "p" && textOf(node).startsWith("모든 고객에게"));
    expect(classOf(line)).toEqual(expect.arrayContaining(["text-body-regular", "text-text-secondary", "break-keep"]));
    expect(textOf(mount({ waits: [wait("a")] }).tree)).not.toContain("모든 고객에게 오늘 할 일이 있습니다.");
    const loose = textOf(mount({ rows: many(1), waits: [], loose: true }).tree);
    expect(loose).toContain("담당 없는 일 가운데 나중에 할 일이 없습니다.");
    expect(loose).not.toContain("모든 고객에게");
  });

  it("제목 옆 숫자는 접힌 줄까지 센 전체 건수다", () => {
    const box = area(mount({ waits: Array.from({ length: 13 }, (_, i) => wait(String(i))) }).tree, "다음에 할 일") as HostNode;
    expect(textOf(box).startsWith("다음에 할 일날이 되면 「오늘 할 일」로 저절로 올라옵니다.13대기0")).toBe(true);
    expect(byTag(box, "li")).toHaveLength(10);
  });

  it("오늘 할 일과 기다리는 고객이 모두 없으면 이 칸이 없다", () => {
    expect(area(mount().tree, "다음에 할 일")).toBe(undefined);
    expect(area(mount({ past: [past("1")] }).tree, "다음에 할 일")).toBe(undefined);
    expect(area(mount({ waits: [wait("a")] }).tree, "다음에 할 일")?.tag).toBe("section");
  });
});

describe("끝낸 일", () => {
  it("끝낸 일이 있을 때만 건수와 함께 보이고, 받은 차례대로 이름과 「제목: 고른 결과」를 적는다 (list-24, list-25)", () => {
    expect(area(mount().tree, "끝낸 일")).toBe(undefined);
    const box = area(mount({ past: [past("2"), past("1", { picked: "전화를 안 받음" })] }).tree, "끝낸 일") as HostNode;
    expect(textOf(box).startsWith("끝낸 일2")).toBe(true);
    expect(byTag(box, "li").map(textOf)).toEqual(["끝2끝낸 제목 2: 신청하기로 함되돌리기", "끝1끝낸 제목 1: 전화를 안 받음되돌리기"]);
    for (const li of byTag(box, "li")) expect(findAll(li, (node) => node.tag === "svg" && classOf(node).includes("text-accent-500"))).toHaveLength(1);
  });

  it("되돌리기는 화살표 그림이 있고 휴대폰에서 40px이며, 누르면 그 일의 되돌리기만 부른다 (list-26)", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const root = mount({ past: [past("1", { undo: first }), past("2", { undo: second })] });
    const got = buttonsWith(root.tree, "되돌리기");
    expect(classOf(got[1])).toEqual(expect.arrayContaining(["max-sm:h-10", "shrink-0"]));
    const arrow = byTag(mountTree(<RiArrowGoBackLine />).tree, "path")[0].props.d;
    expect(byTag(got[1], "path")[0].props.d).toBe(arrow);
    await root.click(got[1]);
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
  });

  it("되돌릴 수 없는 일에는 단추가 없고, 저장하는 동안에는 잠근다 (list-26)", () => {
    const tree = mount({ past: [past("1", { undo: null }), past("2")] }).tree;
    expect(buttonsWith(tree, "되돌리기")).toHaveLength(1);
    expect(propOf(buttonsWith(tree, "되돌리기")[0], "disabled")).toBe(false);
    expect(propOf(buttonsWith(mount({ past: [past("2")], busy: true }).tree, "되돌리기")[0], "disabled")).toBe(true);
  });
});
