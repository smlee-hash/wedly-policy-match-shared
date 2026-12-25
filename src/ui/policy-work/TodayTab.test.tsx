import { afterEach, describe, expect, it, vi } from "vitest";
import type { DutyDone } from "../../serve/policy-work/duty";
import { buttonsWith, find, findAll, mountTree, textOf, type HostNode } from "../policy-deadline/test-kit";
import { Bench } from "./Bench";
import { dutyText } from "./duty-text";
import type { BenchProps, WorkView } from "./screen-types";
import { TodayTab } from "./TodayTab";
import { viewOf } from "./view.fixture";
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
