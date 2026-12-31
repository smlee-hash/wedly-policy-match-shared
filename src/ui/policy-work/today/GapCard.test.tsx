import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { buttonsWith, find, findAll, mountTree, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { CompanyTab } from "../CompanyTab";
import CustomSelect from "../../CustomSelect";
import { Bench } from "../Bench";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, state, work } from "../work.fixture";
import { workIndex } from "../work-rows";
import type { WorkSignals } from "../work-signals";
import { GapCard } from "./GapCard";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
// 서랍 안의 목록을 그대로 펼쳐 본다.
vi.mock("../../SidePanel", () => ({ SidePanel: ({ children }: { children: ReactNode }) => children }));

const owner = duty("assign", { kind: "owner", customerKey: "c2", companyName: "라마바테크", ownerName: null, ownerRole: "admin" });
const data = work({ duties: duties([owner], { noOwner: ["c2"], notJudged: ["c1"] }) });
const SIGNALS: WorkSignals = { byCustomer: {}, quicks: [], workTypes: [] };
const manager = { name: "김담당", manager: true };

const gapOf = (tree: HostNode) => find(tree, (node) => node.props["aria-label"] === "놓친 것 확인");
const companyTab = (over: Partial<WorkView>) =>
  mountTree(<CompanyTab view={viewOf({ data, viewer: manager, signals: SIGNALS, state: state({ tab: "company" }), ...over })} />, {
    opaque: [Bench, CustomSelect],
  });

describe("놓친 것 확인", () => {
  it("담당을 「전체」로 보는 관리자의 고객사 탭에만 있다", () => {
    expect(gapOf(companyTab({}).tree)?.tag).toBe("section");
    expect(gapOf(companyTab({ signals: null }).tree)?.tag).toBe("section");
    expect(gapOf(companyTab({ viewer: { name: "김담당", manager: false } }).tree)).toBeUndefined();
    expect(gapOf(companyTab({ state: state({ tab: "company", owner: "김담당" }) }).tree)).toBeUndefined();
    expect(gapOf(companyTab({ signals: undefined }).tree)).toBeUndefined();
    expect(gapOf(companyTab({ signals: { ...SIGNALS, quickOnly: true } }).tree)).toBeUndefined();
  });

  it("담당 없는 고객마다 「담당 정하기」가 있고, 누르면 그 고객의 담당 정하기 줄을 넘긴다", async () => {
    const onAssign = vi.fn();
    const root = mountTree(<GapCard view={viewOf({ data, viewer: manager })} onAssign={onAssign} />);
    await root.click(buttonsWith(root.tree, "담당 없는 고객1곳")[0]);
    expect(textOf(root.tree)).toContain("맡은 사람이 없으면 아무도 연락하지 않습니다. 해피콜을 마친 고객은 오늘 안에 정합니다.");
    const assign = find(root.tree, (node) => node.props["aria-label"] === "라마바테크 담당 정하기");
    await root.click(assign);
    expect(onAssign).toHaveBeenCalledWith(owner);
  });

  it("해피콜을 안 한 고객은 「담당 정하기」 대신 해피콜을 적는 고객사 정보를 연다", async () => {
    const onAssign = vi.fn();
    const openCompany = vi.fn();
    const waiting = { ...owner, facts: { happycall: "not_yet" } };
    const root = mountTree(<GapCard view={viewOf({ data: work({ duties: duties([waiting], { noOwner: ["c2"] }) }), viewer: manager, openCompany })} onAssign={onAssign} />);
    await root.click(buttonsWith(root.tree, "담당 없는 고객1곳")[0]);
    expect(textOf(root.tree)).toContain("해피콜을 먼저 합니다");
    expect(buttonsWith(root.tree, "담당 정하기")).toEqual([]);
    await root.click(find(root.tree, (node) => node.props["aria-label"] === "라마바테크 고객사 정보"));
    expect(openCompany.mock.calls.map(([company]) => company.customerKey)).toEqual(["c2"]);
    expect(onAssign).not.toHaveBeenCalled();
  });

  it("칸은 셋이고, 「AI가 다시 읽는 정책」은 정책만 보인다", async () => {
    const root = mountTree(<GapCard view={viewOf({ data, viewer: manager })} onAssign={() => {}} />);
    const names = findAll(gapOf(root.tree)!, (node) => node.tag === "button").map((button) => textOf(button));
    expect(names).toEqual(["할 일이 없는 고객0곳", "담당 없는 고객1곳", "AI가 다시 읽는 정책0건"]);
    await root.click(buttonsWith(root.tree, "AI가 다시 읽는 정책0건")[0]);
    expect(textOf(root.tree)).toContain("지금 AI가 다시 읽는 정책이 없습니다.");
    expect(textOf(root.tree)).not.toContain("AI 판정 전 고객");
    expect(textOf(root.tree)).not.toContain("가나다식품");
  });

  it("할 일이 없는 고객을 누르면 거르기를 풀고 그 고객을 연다", async () => {
    const go = vi.fn();
    const missing = work({ duties: duties([owner], { noDuty: ["c1"] }) });
    const root = mountTree(<GapCard view={viewOf({ data: missing, viewer: manager, go })} onAssign={() => {}} />);
    await root.click(buttonsWith(root.tree, "할 일이 없는 고객1곳")[0]);
    // 거른 목록에 없는 고객은 고객사 탭이 첫 줄을 연다.
    await root.click(buttonsWith(root.tree, "가나다식품")[0]);
    expect(go).toHaveBeenCalledWith(expect.objectContaining({ tab: "company", company: "c1", owner: "", q: "", signal: null, quick: null, workType: null, closed: false }));
  });

  it("할 일을 못 읽었으면 빠진 고객이 없는 것처럼 두지 않고, 다시 불러오게 한다", async () => {
    const reload = vi.fn(async () => {});
    const root = mountTree(<GapCard view={viewOf({ data: work({ duties: null }), viewer: manager, reload })} onAssign={() => {}} />);
    await root.click(buttonsWith(root.tree, /^할 일이 없는 고객/)[0]);
    expect(textOf(root.tree)).toContain("할 일을 읽지 못했습니다");
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("진행 중인 고객 수", () => {
  it("끝난 고객과 아직 맡기 전인 고객은 세지 않는다", async () => {
    const place = (customerKey: string) => ({ customerKey, companyName: customerKey, ownerName: null, place: "today" as const, why: null, since: null, days: null, nextOn: null, dutyId: null, next: null });
    const counted = work({
      companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "이담당"), company("c3", "하하물산", "")],
      duties: duties([], { finished: ["c2"], places: [place("c1"), place("c2")] }),
    });
    const root = mountTree(<GapCard view={viewOf({ data: counted, viewer: manager })} onAssign={() => {}} />);
    await root.click(buttonsWith(root.tree, /할 일이 없는 고객/)[0]);
    expect(textOf(root.tree)).toContain("진행 중인 고객 1곳이");
  });
});

describe("담당을 정하지 않는 앱", () => {
  const index = workIndex(data, true, false);

  it("담당 정하기 줄이 어느 목록에도 없고, 못 하는 일을 하라고 하지 않는다", async () => {
    expect(index.data.duties?.duties).toEqual([]);
    const root = mountTree(<GapCard view={viewOf({ index, data: index.data, viewer: manager, noAssign: true })} onAssign={() => {}} />);
    await root.click(buttonsWith(root.tree, "담당 없는 고객1곳")[0]);
    expect(textOf(root.tree)).toContain("라마바테크");
    expect(textOf(root.tree)).not.toContain("오늘 안에 정합니다");
    expect(buttonsWith(root.tree, /담당 정하기/)).toEqual([]);
  });

  it("관리자에게도 다른 할 일은 그대로 남는다", () => {
    const rest = work({ duties: duties([owner, duty("d1")]) });
    expect(workIndex(rest, true, false).data.duties?.duties.map(({ id }) => id)).toEqual(["d1"]);
    expect(workIndex(rest, true).data.duties?.duties.map(({ id }) => id)).toEqual(["assign", "d1"]);
    expect(workIndex(work({ duties: null }), true, false).data.duties).toBeNull();
  });
});
