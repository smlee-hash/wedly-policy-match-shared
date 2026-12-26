import { afterEach, describe, expect, it, vi } from "vitest";
import type { DutyDone } from "../../serve/policy-work/duty";
import { buttonsWith, find, findAll, mountTree, textOf, type HostNode } from "../policy-deadline/test-kit";
import { Bench } from "./Bench";
import { dutyText } from "./duty-text";
import type { BenchProps, WorkView } from "./screen-types";
import { TodayTab } from "./TodayTab";
import { viewOf } from "./view.fixture";
import { calendarSideCounts } from "./work-calendar";
import { duties, duty, policy, state, TODAY, work, workCase } from "./work.fixture";
import { WorkDrawer } from "./WorkDrawer";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

const OPAQUE = [Bench, WorkDrawer];
const mount = (over: Partial<WorkView> = {}) => mountTree(<TodayTab view={viewOf(over)} />, { opaque: OPAQUE });
const benchOf = (tree: HostNode): BenchProps | undefined => find(tree, (node) => node.tag === "Bench")?.props as unknown as BenchProps | undefined;
const labelled = (tree: HostNode, ending: string): HostNode[] =>
  findAll(tree, (node) => node.tag === "button" && String(node.props["aria-label"] ?? "").endsWith(ending));

const first = duty("d1");
const second = duty("d2", { customerKey: "c2", companyName: "라마바테크", ownerName: "이담당" });
const third = duty("d3", { customerKey: "c3", companyName: "하하물산" });
const saved: DutyDone = { id: "d2", kind: "first_contact", customerKey: "c2", companyName: "라마바테크", ownerName: "김담당", bucketKey: null, at: `${TODAY}T01:00:00.000Z` };

describe("오늘 할 일 — 저장 뒤와 다음 고객", () => {
  it("저장해 줄이 빠져도 그 건에 머물고, 다음 고객은 저장 전 차례의 바로 뒤다", async () => {
    const go = vi.fn();
    const at = state({ dutyId: "d2" });
    const root = mount({ data: work({ duties: duties([first, second, third]) }), state: at, go });
    await root.settle();
    expect(benchOf(root.tree)?.duty?.id).toBe("d2");

    const after = work({ duties: duties([first, third], { doneToday: [saved] }) });
    root.update(<TodayTab view={viewOf({ data: after, state: at, go })} />);
    await root.settle();
    const bench = benchOf(root.tree)!;
    expect(bench.duty?.id).toBe("d2");
    expect(bench.done?.id).toBe("d2");
    expect(bench.after).toMatchObject({ left: 2, saved: 1 });

    await root.act(() => bench.after!.open());
    expect(go).toHaveBeenCalledWith({ dutyId: "d3" });
  });

  it("「기록하기」는 그 건의 적는 칸으로 가라고 넘기고, 다시 누르면 번호가 오른다", async () => {
    const root = mount({ data: work({ duties: duties([first]) }) });
    await root.settle();
    expect(benchOf(root.tree)?.start).toBeNull();
    await root.click(labelled(root.tree, "기록하기")[0]);
    expect(benchOf(root.tree)?.start).toEqual({ kind: "record", at: 1 });
    await root.click(labelled(root.tree, "기록하기")[0]);
    expect(benchOf(root.tree)?.start).toEqual({ kind: "record", at: 2 });
  });

  it("휴대폰은 저절로 열지 않고, 줄을 누르면 뒤로 갈 수 있게 연다", async () => {
    vi.stubGlobal("window", { scrollY: 0, scrollTo: vi.fn() });
    const go = vi.fn();
    const root = mount({ data: work({ duties: duties([first]) }), wide: false, go });
    expect(benchOf(root.tree)).toBeUndefined();
    // 기한 칩이 단추 안에 있는 것이 목록의 줄이다(맨 위 「지금 할 일 하나」는 칩이 단추 밖에 있다).
    await root.click(find(root.tree, (node) => node.tag === "button" && textOf(node).includes("오늘까지")));
    expect(go).toHaveBeenCalledWith({ dutyId: "d1" }, "push");
  });
});

describe("오늘 할 일 — 지금 할 일 하나", () => {
  it.each([
    [true, false],
    [false, true],
  ])("까닭과 기한과 누를 단추가 함께 보이고, 파란 단추는 화면에 하나다(넓은 화면 %s)", (wide, blue) => {
    vi.stubGlobal("window", { scrollY: 0, scrollTo: vi.fn() });
    const root = mount({ data: work({ duties: duties([first]) }), wide });
    const card = find(root.tree, (node) => node.tag === "div" && textOf(node).startsWith("지금 할 일 하나") && textOf(node).endsWith("바로 하기"));
    expect(textOf(card!)).toContain(dutyText(first).why);
    expect(textOf(card!)).toContain("오늘까지");
    expect(String(find(root.tree, (node) => node.tag === "button" && textOf(node) === "바로 하기")!.props.className).split(" ").includes("bg-wedly-accent")).toBe(blue);
  });
});

describe("오늘 할 일 — 빠지는 줄이 없게", () => {
  it("할 일이 1,001줄이어도 잘리지 않는다", () => {
    const many = Array.from({ length: 1001 }, (_, i) => duty(`d${i}`));
    const root = mount({ data: work({ duties: duties(many) }) });
    expect(labelled(root.tree, "기록하기")).toHaveLength(1001);
  });

  it("할 일을 읽지 못하면 빈 목록이나 다 끝냈다고 말하지 않는다", async () => {
    const reload = vi.fn();
    const root = mount({ data: work({ duties: null }), reload });
    expect(textOf(root.tree)).toContain("할 일을 읽지 못했습니다");
    expect(textOf(root.tree)).not.toContain("오늘 할 일이 없습니다");
    expect(textOf(root.tree)).not.toContain("다 끝냈");
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("못 읽은 고객이 있으면 다 끝냈다고 말하지 않는다", () => {
    const data = work({ duties: duties([], { failed: [{ customerKey: "c2", companyName: "라마바테크", part: "duty" }] }) });
    const root = mount({ data });
    expect(textOf(root.tree)).toContain("일부 고객의 할 일을 읽지 못했습니다");
    expect(textOf(root.tree)).not.toContain("오늘 할 일이 없습니다");
  });
});

describe("오늘 할 일 — 빈 화면", () => {
  it("할 일이 생긴 적이 없으면 그렇게 말하고, 쉬는 날이면 앞에 한 줄을 더한다", () => {
    expect(textOf(mount().tree)).toContain("아직 오늘 할 일이 없습니다새 정책을 찾거나 기한이 되면 여기에 나옵니다.");
    const holiday = mount({ data: work({ today: "2026-12-25" }), today: "2026-12-25" });
    expect(textOf(holiday.tree)).toContain("오늘은 쉬는 날입니다. 새 정책을 찾거나");
  });

  it("할 일이 생긴 적이 없으면 「다음 7일 보기」가 있다", () => {
    const root = mount();
    expect(buttonsWith(root.tree, "다음 7일 보기")).toHaveLength(1);
    expect(buttonsWith(root.tree, "고객사 보기")).toHaveLength(0);
  });
});

describe("오늘 할 일 — 답해야 할 팀채팅방", () => {
  it("한 고객사의 방 여럿은 가장 오래 기다린 한 줄이고 곳으로 센다", () => {
    const room = (id: string, waitedMinutes: number) => ({ id, customerKey: "c1", companyName: "가나다식품", ownerName: "김담당", waitedMinutes, last: `마지막 말 ${id}` });
    const root = mount({ rooms: { waiting: [room("r1", 30), room("r2", 200)], Panel: () => null } });
    expect(textOf(root.tree)).toContain("답해야 할 팀채팅방1곳");
    expect(textOf(root.tree)).toContain("마지막 말 r2");
    expect(textOf(root.tree)).not.toContain("마지막 말 r1");
  });
});

describe("오늘 할 일 — 미루기", () => {
  const promise = duty("d1", { kind: "promise", group: "contact" });
  const closing = duty("d2", {
    kind: "guide",
    group: "policy",
    customerKey: "c2",
    companyName: "라마바테크",
    bucketKey: "p1",
    policyTitle: "정책 p1",
    applyEnd: TODAY,
  });
  const data = work({ policies: [policy("p1", { applyEnd: TODAY })], cases: [workCase("c2", "p1", 2, "found")], duties: duties([promise, closing]) });

  it("미룰 날이 없는 건에는 「미루기」가 없다", () => {
    const root = mount({ data, endpoints: { work: "/api/work", duty: "/api/duty", journey: "/api/journey" } });
    expect(labelled(root.tree, "미루기").map((node) => node.props["aria-label"])).toEqual([expect.stringContaining("가나다식품")]);
  });

  it("저장할 통로가 없으면 「미루기」가 없다", () => {
    const root = mount({ data, endpoints: { work: "/api/work" } });
    expect(labelled(root.tree, "미루기")).toHaveLength(0);
  });
});

describe("오늘 할 일 — 날이 옮겨진 할 일", () => {
  it("「오늘 끝낸 일」에 다시 나올 날을 적는다. 다시 나오지 않는 줄은 끝냄이다", async () => {
    const moved = duty("d2", { customerKey: "c2", companyName: "라마바테크", dueOn: "2026-12-29" });
    const ended: DutyDone = { ...saved, id: "d9", companyName: "하하물산", customerKey: "c3" };
    const data = work({ duties: duties([first, moved], { doneToday: [saved, ended] }) });
    const root = mount({ data });
    await root.settle();
    await root.click(findAll(root.tree, (node) => node.tag === "button" && textOf(node).startsWith("오늘 끝낸"))[0]);
    const text = textOf(root.tree);
    expect(text).toContain("12/29에 다시");
    expect(text).toContain("저장한 것: 다시 볼 날 12/29");
    expect(text).toContain("끝냄");
  });

  it("끝낸 고객 할 일에는 정책 이름을 붙이지 않고 정책 건에만 붙인다", async () => {
    const done = (id: string, kind: string): DutyDone => ({ ...saved, id, kind, bucketKey: "p1" });
    const data = work({ policies: [policy("p1")], duties: duties([], { doneToday: [done("g", "guide"), done("m", "paid")] }) });
    const root = mount({ data });
    await root.settle();
    await root.click(findAll(root.tree, (node) => node.tag === "button" && textOf(node).startsWith("오늘 끝낸"))[0]);
    expect(textOf(root.tree).split("정책 p1")).toHaveLength(2);
  });
});

describe("오늘 할 일 — 안내 기한이 없는 건", () => {
  const data = work({
    policies: [policy("p1"), policy("p2"), policy("p3", { applyEnd: "2026-12-20" }), policy("p4")],
    waiting: { c1: { ready: [0, 1, 2], materials: [3] } },
    duties: duties([duty("guide", { kind: "first_guide", bucketKey: "p2", policyTitle: "정책 p2" })]),
  });
  const rowsOf = (tree: HostNode) => labelled(tree, "기록하기").map((button) => String(button.props["aria-label"]));

  it("「아직 차례 아님」에 까닭과 함께 나오고, 할 일 있는 건 · 접수 끝난 건 · 자료 건은 뺀다. 캘린더의 「날짜 없음」 수와 같다", async () => {
    const root = mount({ data, state: state({ when: "later" }) });
    await root.settle();
    expect(textOf(root.tree)).toContain("아직 차례 아님1건");
    expect(textOf(root.tree)).toContain("앞선 정책부터 안내합니다. 차례가 되면 나옵니다");
    expect(rowsOf(root.tree)).toEqual(["가나다식품 정책 p2 기록하기", "가나다식품 정책 p1 기록하기"]);
    expect(calendarSideCounts(viewOf({ data }).index, state(), TODAY)!.undated).toBe(1);
  });

  it("줄을 누르면 그 건의 작업판이 열린다", async () => {
    const go = vi.fn();
    const root = mount({ data, state: state({ when: "later", dutyId: "c1|p1" }), go });
    await root.settle();
    const bench = benchOf(root.tree)!;
    expect([bench.item?.id, bench.duty]).toEqual(["c1|p1", null]);
    await root.click(labelled(root.tree, "정책 p1 기록하기")[0]);
    expect(go).toHaveBeenCalledWith({ dutyId: "c1|p1" });
    expect(benchOf(root.tree)?.start).toEqual({ kind: "record", at: 1 });
  });
});
