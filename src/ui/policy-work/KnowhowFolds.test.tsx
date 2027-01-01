import { afterEach, describe, expect, it, vi } from "vitest";
import type { KnowhowForPolicy } from "../../serve/policy-case/answer";
import { caseView, plainPolicyData } from "../policy-case/test-data";
import { find, findAll, type HostNode, jsonResponse, mountTree, stubBrowser, textOf } from "../policy-deadline/test-kit";
import { Bench } from "./Bench";
import { knowhowNav } from "./KnowhowFolds";
import { PolicyTab } from "./PolicyTab";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { company, policy, state, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

const data = work({ policies: [policy("p1")], companies: [company("c1", "가나다식품", "김담당")], cases: [workCase("c1", "p1", 3, "guided")] });
const CASES = [caseView("가"), caseView("나"), caseView("다")];
const viewer = (manager: boolean) => ({ name: "김담당", manager });

function stubKnowhow(answer: KnowhowForPolicy = plainPolicyData({ cases: CASES, total: 3 }), status = 200) {
  stubBrowser("?tab=policy&bucket=p1", "/policy-track");
  const fetch = vi.fn(async () => jsonResponse({ success: status === 200, data: answer }, status));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const screen = (openCases: boolean, over: Partial<WorkView> = {}) => (
  <PolicyTab view={viewOf({ data, endpoints: { work: "/api/work", knowhow: "/api/knowhow" }, state: state({ tab: "policy", bucket: "p1", openCases }), ...over })} />
);

async function mount(openCases = false, over: Partial<WorkView> = {}) {
  const root = mountTree(screen(openCases, over), { opaque: [Bench] });
  await root.settle();
  return root;
}

const row = (tree: HostNode) => find(tree, (n) => n.tag === "button" && textOf(n).startsWith("이 정책 노하우"));
const casesButton = (tree: HostNode) => find(tree, (n) => n.tag === "button" && String(n.props["aria-controls"] ?? "").endsWith("-cases"));
const tags = (tree: HostNode) => findAll(tree, (n) => n.props["data-tag"] !== undefined).map((n) => [n.props["data-tag"], textOf(n)]);
const folded = (tree: HostNode) => find(tree, (n) => n.props.hidden === true && !!find(n, (kid) => String(kid.props["aria-controls"] ?? "").endsWith("-cases")));

describe("「이 정책 노하우」 접는 줄", () => {
  it("처음에는 접힌 한 줄이고, 조각은 붙은 채 가려 둔다", async () => {
    stubKnowhow();
    const root = await mount();

    expect(textOf(row(root.tree)!)).toBe("이 정책 노하우비슷한 사례 3건펼치기");
    expect(tags(row(root.tree)!)).toEqual([["gray", "비슷한 사례 3건"]]);
    expect(folded(root.tree)?.props.hidden).toBe(true);

    await root.click(row(root.tree));
    expect(folded(root.tree)).toBeUndefined();
    expect(casesButton(root.tree)?.props["aria-expanded"]).toBe(false);
  });

  it("「사례 더 보기」로 들어오면 줄과 사례를 펼친 채로 연다", async () => {
    stubKnowhow();
    const root = await mount(true);

    expect(row(root.tree)?.props["aria-expanded"]).toBe(true);
    expect(casesButton(root.tree)?.props["aria-expanded"]).toBe(true);
  });

  it("이미 이 정책을 보고 있을 때 눌러도 펼친다", async () => {
    stubKnowhow();
    const root = await mount();

    root.update(screen(true));
    await root.settle();

    expect(row(root.tree)?.props["aria-expanded"]).toBe(true);
    expect(casesButton(root.tree)?.props["aria-expanded"]).toBe(true);
  });

  it("노하우 주소가 없으면 줄도 없고 부르지도 않는다", async () => {
    const fetch = stubKnowhow();
    const root = await mount(true, { endpoints: { work: "/api/work" } });

    expect(row(root.tree)).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("읽지 못하면 사례 없음이 아니라 읽지 못했다고 한다", async () => {
    stubKnowhow(plainPolicyData(), 500);
    const root = await mount();

    expect(tags(row(root.tree)!)).toEqual([["gray", "불러오지 못함"]]);
    expect(textOf(root.tree)).toContain("사례를 불러오지 못했습니다");
    expect(textOf(root.tree)).not.toContain("사례 아직 없음");
  });
});

describe("조각 속 길 — 이 화면의 주소로", () => {
  const at = (manager: boolean, go = vi.fn()) => {
    stubBrowser("?work=1", "/policy-track");
    return knowhowNav(viewOf({ viewer: viewer(manager), sides: manager, go, wide: false, state: state({ side: manager ? "wedly" : "all" }) }), "p1");
  };

  it("숨은 칸을 지키고 그 정책 · 고객사 탭 · 「돌아보기 없음」을 가리킨다", () => {
    expect(at(true).links).toEqual({
      cases: "/policy-track?work=1&tab=policy&bucket=p1&cases=open",
      doc: null,
      docHere: false,
      // 고객사 탭은 늘 탭 칸을 적는다. 기본 소속(위들리)은 적지 않는다.
      companies: "/policy-track?work=1&tab=company",
      noReview: "/policy-track?work=1&tab=policy&bucket=p1&filter=no-review",
    });
    expect(at(false).links).toMatchObject({ companies: "/policy-track?work=1&tab=company", noReview: null });
  });

  it("누르면 화면 안에서 옮기고, 자료 화면만 주소로 간다", () => {
    const go = vi.fn();
    const nav = at(true, go);
    const assign = vi.fn();
    Object.assign(window.location, { assign });

    nav.onGo({ slot: "C3", tab: "company", bucket: "p1", href: "" });
    expect(go).toHaveBeenLastCalledWith(expect.objectContaining({ tab: "company", bucket: null }), "push");
    nav.onGo({ slot: "C3", tab: "policy", bucket: "p1", filter: "no-review", href: "" });
    expect(go).toHaveBeenLastCalledWith(expect.objectContaining({ tab: "policy", bucket: "p1", noReview: true, openCases: false }), "push");

    nav.onGo({ slot: "C3", tab: "doc", bucket: "p1", href: "/docs?policy=p1" });
    expect(assign).toHaveBeenCalledWith("/docs?policy=p1");
    expect(go).toHaveBeenCalledTimes(2);
  });

  it("자료를 이 화면 안에서 여는 앱에서는 관리자에게도 돌아보기 길이 없다", () => {
    stubBrowser("?work=1", "/policy-track");
    expect(knowhowNav(viewOf({ viewer: viewer(true), openPolicyDoc: vi.fn() }), "p1").links).toMatchObject({ docHere: true, noReview: null });
  });

  it("사례가 없을 때 그 앱의 관리자에게는 「이 정책 자료 열기」 하나만 나온다", async () => {
    stubKnowhow(plainPolicyData({ cases: [], total: 0 }));
    const root = await mount(true, { viewer: viewer(true), openPolicyDoc: vi.fn() });
    expect(textOf(root.tree)).toContain("이 정책 자료 열기");
    expect(textOf(root.tree)).not.toContain("옛 건에 돌아보기 남기기");
  });

  it("자료를 이 화면 안에서 열 수 있으면 화면을 떠나지 않고 그 정책의 서랍을 연다", () => {
    stubBrowser("?work=1", "/policy-track");
    const [go, openPolicyDoc, assign] = [vi.fn(), vi.fn(), vi.fn()];
    Object.assign(window.location, { assign });
    const nav = knowhowNav(viewOf({ go, openPolicyDoc }), "p1");
    expect(nav.links).toMatchObject({ doc: null, docHere: true });
    nav.onGo({ slot: "C2", tab: "doc", bucket: "p1", href: null });
    expect(openPolicyDoc.mock.calls).toEqual([["p1"]]);
    expect([go.mock.calls.length, assign.mock.calls.length]).toEqual([0, 0]);
  });
});
