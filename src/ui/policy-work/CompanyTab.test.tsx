import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CustomSelect from "../CustomSelect";
import { buttonsWith, byTag, find, findAll, mountTree, textOf, type HostNode } from "../policy-deadline/test-kit";
import { Bench } from "./Bench";
import { CompanyTab } from "./CompanyTab";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { WorkDrawer } from "./WorkDrawer";
import { workIndex } from "./work-rows";
import { duties, duty, policy, state, work, workCase } from "./work.fixture";
import type { WorkSignals } from "./work-signals";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

const SIGNALS: WorkSignals = {
  byCustomer: { c1: { level: "risk", reason: "", quick: [], workTypes: [], done: false, complaint: "환불을 요청했습니다" } },
  quicks: [],
  workTypes: [],
};

const mount = (over: Partial<WorkView> = {}) => {
  const view = viewOf({ state: state({ tab: "company" }), ...over });
  return mountTree(<CompanyTab view={view} />, { opaque: [Bench, WorkDrawer, CustomSelect] });
};

const listOf = (tree: HostNode): HostNode => find(tree, (node) => node.tag === "section" && node.props["aria-label"] === "목록")!;
const has = (tree: HostNode, label: string): boolean => !!find(tree, (node) => node.props["aria-label"] === label);

describe("고객사 탭 — 휴대폰 목록", () => {
  it("첫 줄을 칠해 두고, 보던 고객에서 돌아오면 그 줄을 칠한다. 작업판은 열지 않는다", async () => {
    vi.stubGlobal("window", { scrollY: 0, scrollTo: vi.fn() });
    const draw = (picked: string | null) => <CompanyTab view={viewOf({ wide: false, state: state({ tab: "company", company: picked }) })} />;
    const root = mountTree(draw(null), { opaque: [Bench, WorkDrawer, CustomSelect] });
    const names = () => findAll(listOf(root.tree), (node) => node.props["aria-current"] === "true").map(textOf);
    const all = findAll(listOf(root.tree), (node) => node.tag === "button" && node.props.type === "button").map(textOf);
    expect(names()).toEqual([expect.stringContaining("가나다식품")]);
    expect(all.some((name) => name.includes("라마바테크"))).toBe(true);
    expect(find(root.tree, (node) => node.tag === "Bench")).toBeUndefined();

    root.update(draw("c2"));
    await root.settle();
    root.update(draw(null));
    await root.settle();
    expect(names()).toEqual([expect.stringContaining("라마바테크")]);
    expect(find(root.tree, (node) => node.tag === "Bench")).toBeUndefined();
  });
});

describe("고객사 탭 — 못 읽은 것과 없는 것", () => {
  it("신호가 없는 앱에는 신호 자리가 없다", () => {
    const root = mount({ signals: undefined });
    expect(has(root.tree, "신호")).toBe(false);
    expect(textOf(root.tree)).not.toContain("신호를 읽지 못했습니다");
  });

  it("거르기 값만 넘긴 앱(`quickOnly`)에는 신호 칸도, 줄의 신호 표시도 없다", () => {
    const shown = mount({ signals: SIGNALS });
    expect(has(shown.tree, "신호")).toBe(true);
    expect(textOf(shown.tree)).toContain("환불을 요청했습니다");
    const root = mount({ signals: { ...SIGNALS, quickOnly: true } });
    expect(has(root.tree, "신호")).toBe(false);
    expect(textOf(root.tree)).not.toContain("환불을 요청했습니다");
    expect(textOf(root.tree)).not.toContain("신호를 읽지 못했습니다");
  });

  it("신호를 읽지 못하면 그렇게 말하고, 목록은 그대로 두고, 다시 읽게 한다", async () => {
    const reload = vi.fn();
    const retry = vi.fn();
    const root = mount({ signals: null, reload, retry });
    expect(textOf(root.tree)).toContain("신호를 읽지 못했습니다");
    expect(textOf(listOf(root.tree))).toContain("가나다식품");
    expect(textOf(listOf(root.tree))).toContain("라마바테크");
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it("신호를 읽었으면 네 칸의 수와 불만 줄이 나오고, 칸을 누르면 거른다", async () => {
    const go = vi.fn();
    const root = mount({ signals: SIGNALS, go });
    expect(textOf(listOf(root.tree))).toContain("환불을 요청했습니다");
    const risk = buttonsWith(root.tree, "위험1곳")[0];
    expect(risk?.tag).toBe("button");
    await root.click(risk);
    expect(go).toHaveBeenCalledWith({ signal: "risk" });
  });

  it("못 읽어 뺀 거르기는 이름을 말하고, 그 자료만 다시 읽게 한다", async () => {
    const reload = vi.fn();
    const retry = vi.fn();
    const root = mount({ signals: { ...SIGNALS, unread: ["팀채팅방 불만·환불", "정산 확인"] }, reload, retry });
    expect(textOf(root.tree)).toContain("「팀채팅방 불만·환불」 · 「정산 확인」 거르기를 읽지 못했습니다");
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(textOf(mount({ signals: { ...SIGNALS, unread: [] } }).tree)).not.toContain("거르기를 읽지 못했습니다");
  });

  it("할 일을 읽지 못하면 「남은 일이 없습니다」로 보이지 않는다", () => {
    const root = mount({ data: work({ duties: null }) });
    expect(textOf(root.tree)).toContain("할 일을 읽지 못했습니다");
    expect(textOf(root.tree)).not.toContain("남은 일이 없습니다");
  });

  it("할 일이 관리자 몫뿐인 고객은 일반 담당자에게 「남은 일이 없습니다」로 보이지 않는다", () => {
    const data = work({ duties: duties([duty("owner", { kind: "owner", customerKey: "c2", ownerName: null, ownerRole: "admin" })]) });
    const index = workIndex(data, false);
    const root = mount({ data: index.data, index });
    const [first, second] = byTag(listOf(root.tree), "button");
    expect(textOf(first!)).toContain("남은 일이 없습니다");
    expect(textOf(second!)).toContain("관리자가 담당을 정하는 중입니다");
    expect(textOf(second!)).not.toContain("담당 정하기");
  });

  it("그 고객의 판정만 못 했으면 그 줄에서 따로 말한다", () => {
    const data = work({ duties: duties([], { failed: [{ customerKey: "c2", companyName: "라마바테크", part: "duty" }] }) });
    const root = mount({ data });
    const [first, second] = byTag(listOf(root.tree), "button");
    expect(textOf(first!)).toContain("남은 일이 없습니다");
    expect(textOf(second!)).toContain("할 일을 읽지 못했습니다");
  });
});

describe("고객사 탭 — AI 가 맞는 정책을 확인하는 동안", () => {
  const CHECKING = "AI가 맞는 정책을 확인하고 있습니다";
  /** 첫 줄(가나다식품)의 글과 오른쪽까지 더한 화면 전체의 글. */
  const shown = (over: Parameters<typeof work>[0]) => {
    const data = work(over);
    const index = workIndex(data, false);
    const { tree } = mount({ data: index.data, index });
    return { line: textOf(byTag(listOf(tree), "button")[0]!), all: textOf(tree) };
  };
  const asking = (checking: boolean) => work().companies.map((company, at) => (at === 0 ? { ...company, checking } : company));

  it.each([
    ["판정 없음", { companies: asking(true) }],
    ["확인하는 중", { companies: asking(true), policies: [policy("p1")], cases: [workCase("c1", "p1", 1, "found", { fit: "reading" })] }],
  ])("%s: 「0건」도 「남은 일이 없습니다」도 아니다", (_, over) => {
    const { line, all } = shown(over);
    expect(line).toContain(CHECKING);
    expect(line).not.toContain("맞는 정책 0건");
    expect(line).not.toContain("남은 일이 없습니다");
    expect(all).not.toContain("아직 안내할 정책이 없어요");
  });

  it("판정이 끝났고 정말 없을 때만 「0건」이다", () => {
    const { line, all } = shown({ companies: asking(false) });
    expect(line).toContain("맞는 정책 0건");
    expect(line).toContain("남은 일이 없습니다");
    expect(all).toContain("아직 안내할 정책이 없어요");
    expect(all).not.toContain(CHECKING);
  });

  it.each([true, false])("맞는 정책이 있으면 그 수를 적는다(확인하는 중 %s)", (checking) => {
    const { line } = shown({ companies: asking(checking), policies: [policy("p1")], cases: [workCase("c1", "p1", 1, "found", { fit: "can-apply" })] });
    expect(line).toContain("맞는 정책 1건");
  });
});

describe("고객사 탭 — 오른쪽과 다른 할 일", () => {
  it("맞는 정책도 할 일도 없는 고객은 「아직 안내할 정책이 없어요」에서 정책 탭으로 간다", async () => {
    const go = vi.fn();
    const root = mount({ go });
    expect(textOf(root.tree)).toContain("아직 안내할 정책이 없어요");
    expect(byTag(root.tree, "Bench")).toHaveLength(0);
    await root.click(buttonsWith(root.tree, "정책 더 찾기")[0]);
    expect(go).toHaveBeenCalledWith({ tab: "policy", company: null, bucket: null, dutyId: null });
  });

  it("정책 건을 열어도 계약 · 청구는 할 일 판의 일로 따로 알리고, 그 정책의 단계로 미루지 않는다", () => {
    const data = work({
      policies: [policy("b1")],
      cases: [workCase("c1", "b1", 5, "applied")],
      duties: duties([duty("m1", { kind: "invoice", group: "money", bucketKey: "b1", policyTitle: "정책 b1" })]),
    });
    const root = mountTree(<CompanyTab view={viewOf({ data, state: state({ tab: "company", company: "c1", bucket: "b1" }), endpoints: { work: "/w", journey: "/j", duty: "/d" } })} />, { opaque: [WorkDrawer, CustomSelect] });
    expect(buttonsWith(root.tree, "미루기")).toHaveLength(0);
    expect(buttonsWith(root.tree, "막혔어요")).toHaveLength(0);
    expect(buttonsWith(root.tree, "이 일 하기")).toHaveLength(1);
  });

  it("「이 일 하기」는 7일 안의 일이면 「오늘 할 일」로 가고, 더 뒤의 일이면 여기서 서랍을 연다", async () => {
    const go = vi.fn();
    const data = work({
      policies: [policy("p1")],
      cases: [workCase("c1", "p1", 3, "guided")],
      duties: duties([duty("near", { dueOn: "2026-12-28" }), duty("far", { dueOn: "2027-01-20", kind: "next_contact" })]),
    });
    const root = mount({ data, go });
    expect(byTag(root.tree, "Bench")).toHaveLength(1);
    const under = mountTree(byTag(root.tree, "Bench")[0].props.under as ReactNode);
    const [near, far] = buttonsWith(under.tree, "이 일 하기");

    await root.click(near);
    expect(go).toHaveBeenCalledWith({ tab: "today", dutyId: "near", company: null, bucket: null, when: "soon" }, "push");
    expect(byTag(root.tree, "WorkDrawer")).toHaveLength(0);

    go.mockClear();
    await root.click(far);
    expect(go).not.toHaveBeenCalled();
    expect(byTag(root.tree, "WorkDrawer")).toHaveLength(1);
  });
});
