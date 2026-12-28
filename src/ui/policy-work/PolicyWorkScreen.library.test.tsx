// 「이 정책 자료 열기」의 화면 틀 몫 — 어느 앱에서 서랍이 열리고, 무엇을 읽고, 언제 닫히나.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PolicyLibraryView } from "../../serve/policy-library/read";
import CustomSelect from "../CustomSelect";
import { find, findAll, jsonResponse, mountTree, stubBrowser, type Root } from "../policy-deadline/test-kit";
import { GuideTab } from "./guide/GuideTab";
import { LibraryDrawer } from "./LibraryDrawer";
import { PolicyWorkScreen } from "./PolicyWorkScreen";
import type { PolicyWorkScreenProps, WorkView } from "./screen-types";
import { TodayScreen } from "./today/TodayScreen";
import { company, policy, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
  Toaster: () => null,
}));
vi.mock("@wedly/ui-shared/design/select", async () => (await import("./kit/design.stub")).select);

afterEach(() => vi.unstubAllGlobals());

const ENDPOINTS = { work: "/api/work", library: "/api/library" };
const LIBRARY: PolicyLibraryView = { title: "정책 b1", scope: "policy", domainName: "", total: 0, cards: [] };
let workAnswer: () => Response;
/** 화면이 창에 건 듣기(뒤로 가기). */
const onWindow = new Map<string, () => void>();

/** `real` 이면 서랍도 진짜로 그린다. */
async function mount(over: Partial<PolicyWorkScreenProps> = {}, real = false) {
  stubBrowser("", "/policy-work");
  onWindow.clear();
  Object.assign(window, { addEventListener: (type: string, handler: () => void) => onWindow.set(type, handler), removeEventListener: () => {} });
  workAnswer = () =>
    jsonResponse({
      success: true,
      data: work({ companies: [company("c1", "가나다식품", "김담당")], policies: [policy("b1"), policy("b2")], cases: [workCase("c1", "b1", 3, "guided")] }),
    });
  const fetcher = vi.fn(async (url: string) => (url.startsWith("/api/library") ? jsonResponse({ success: true, data: LIBRARY }) : workAnswer()));
  vi.stubGlobal("fetch", fetcher);
  const root = mountTree(
    <PolicyWorkScreen endpoints={ENDPOINTS} tabs={["today", "company", "policy", "calendar"]} viewer={{ name: "김담당", manager: false }} {...over} />,
    { opaque: [TodayScreen, GuideTab, CustomSelect, ...(real ? [] : [LibraryDrawer])] },
  );
  await root.settle();
  return { root, fetcher };
}
const viewOf = (root: Root) => find(root.tree, (node) => node.tag === "TodayScreen")!.props.view as WorkView;
const drawers = (root: Root) => findAll(root.tree, (node) => node.tag === "LibraryDrawer");

describe("정책 자료 서랍", () => {
  it("연 정책의 자료를 읽고, 다른 정책을 열면 그 정책의 새 서랍이 된다", async () => {
    const { root, fetcher } = await mount();
    expect(drawers(root)).toHaveLength(0);
    await root.act(() => viewOf(root).openPolicyDoc!("b1"));
    const signal = new AbortController().signal;
    await (drawers(root)[0]!.props.read as (signal: AbortSignal) => Promise<unknown>)(signal);
    expect(fetcher).toHaveBeenLastCalledWith("/api/library?bucket=b1", expect.objectContaining({ signal }));

    await root.act(() => viewOf(root).openPolicyDoc!("b2"));
    expect(drawers(root)).toHaveLength(1);
    await (drawers(root)[0]!.props.read as (signal: AbortSignal) => Promise<unknown>)(signal);
    expect(fetcher).toHaveBeenLastCalledWith("/api/library?bucket=b2", expect.objectContaining({ signal }));

    await root.act(() => (drawers(root)[0]!.props.onClose as () => void)());
    expect(drawers(root)).toHaveLength(0);
  });

  it("서랍이 열린 채 다른 정책을 열어도 앞 정책의 자료가 남지 않고 새로 읽는다", async () => {
    const { root, fetcher } = await mount({}, true);
    vi.stubGlobal("document", { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} });
    const asked = () => fetcher.mock.calls.map(([url]) => url).filter((url) => url.startsWith("/api/library"));
    await root.act(() => viewOf(root).openPolicyDoc!("b1"));
    await root.act(() => viewOf(root).openPolicyDoc!("b2"));
    await root.settle();
    expect(asked()).toEqual(["/api/library?bucket=b1", "/api/library?bucket=b2"]);
    expect(findAll(root.tree, (node) => node.props.role === "dialog")).toHaveLength(1);
    root.unmount();
  });

  it("자료 통로를 안 준 앱(ERP)은 서랍 대신 받은 자료 주소를 그대로 쓴다", async () => {
    const policyDocHref = (bucket: string) => `/docs?policy=${bucket}`;
    const { root } = await mount({ endpoints: { work: "/api/work" }, policyDocHref });
    expect([viewOf(root).openPolicyDoc, viewOf(root).policyDocHref]).toEqual([undefined, policyDocHref]);
    expect(drawers(root)).toHaveLength(0);
  });

  it("뒤로 가기나 화면 안 이동으로 보던 자리가 달라지면 서랍을 닫는다", async () => {
    const { root } = await mount();
    const open = async () => {
      await root.act(() => viewOf(root).openPolicyDoc!("b1"));
      expect(drawers(root)).toHaveLength(1);
    };
    await root.act(() => viewOf(root).go({ company: "c1", bucket: "b1" }));
    await open();
    window.location.search = "";
    await root.act(() => onWindow.get("popstate")!());
    expect(drawers(root)).toHaveLength(0);

    await open();
    await root.act(() => viewOf(root).go({ company: "c1" }));
    expect(drawers(root)).toHaveLength(0);

    await open();
    await root.act(() => viewOf(root).go({ tab: "policy" }));
    expect(drawers(root)).toHaveLength(0);
  });

  it.each([
    ["그 정책이", { companies: [company("c1", "가나다식품", "김담당")], policies: [policy("b2")], cases: [workCase("c1", "b2", 3, "guided")] }, 0],
    ["다른 정책만", { companies: [company("c1", "가나다식품", "김담당")], policies: [policy("b1")], cases: [workCase("c1", "b1", 3, "guided")] }, 1],
  ] as const)("다시 읽은 목록에서 %s 빠졌을 때의 서랍", async (_name, next, left) => {
    const { root } = await mount();
    await root.act(() => viewOf(root).openPolicyDoc!("b1"));
    workAnswer = () => jsonResponse({ success: true, data: work({ companies: [...next.companies], policies: [...next.policies], cases: [...next.cases] }) });
    await root.act(() => void viewOf(root).reload());
    await root.settle();
    expect(drawers(root)).toHaveLength(left);
  });

  it("보던 고객사가 담당에서 빠지면 정책이 다른 고객에게 남아 있어도 서랍을 닫는다", async () => {
    const { root } = await mount();
    await root.act(() => viewOf(root).go({ tab: "company", company: "c1", bucket: "b1" }));
    const tab = () => find(root.tree, (node) => node.tag === "GuideTab")!.props.view as WorkView;
    await root.act(() => tab().openPolicyDoc!("b1"));
    expect(drawers(root)).toHaveLength(1);
    workAnswer = () =>
      jsonResponse({ success: true, data: work({ companies: [company("c2", "라마바상사", "김담당")], policies: [policy("b1")], cases: [workCase("c2", "b1", 3, "guided")] }) });
    await root.act(() => void tab().reload());
    await root.settle();
    expect(find(root.tree, (node) => node.tag === "GuideTab")).toBeUndefined();
    expect(drawers(root)).toHaveLength(0);
  });

  it("보는 사이 권한이 없어지면 서랍도 닫는다", async () => {
    const { root } = await mount();
    await root.act(() => viewOf(root).openPolicyDoc!("b1"));
    workAnswer = () => jsonResponse({ success: false, error: { code: "FORBIDDEN", message: "볼 수 없습니다" } }, 403);
    await root.act(() => void viewOf(root).reload());
    await root.settle();
    expect(find(root.tree, (node) => node.tag === "TodayScreen")).toBeUndefined();
    expect(drawers(root)).toHaveLength(0);
  });
});
