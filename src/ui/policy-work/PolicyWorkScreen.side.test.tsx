import { afterEach, describe, expect, it, vi } from "vitest";
import type { PolicyAt } from "../../serve/policy-duty/today-types";
import type { WorkData } from "../../serve/policy-work/types";
import { buttonsWith, find, findAll, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "../policy-deadline/test-kit";
import { GuideTab } from "./guide/GuideTab";
import { OwnerTab } from "./OwnerTab";
import { PolicyWorkScreen } from "./PolicyWorkScreen";
import { QuestionDrawer } from "./QuestionDrawer";
import type { PolicyWorkScreenProps, WorkView } from "./screen-types";
import { TodayScreen } from "./today/TodayScreen";
import { company, duties, duty, policy, work } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }), Toaster: () => null }));
vi.mock("@wedly/ui-shared/design/select", async () => (await import("./kit/design.stub")).select);
vi.mock("@wedly/ui-shared/design/progress", async () => (await import("./kit/design.stub")).progress);
vi.mock("@wedly/ui-shared/design/radio", async () => (await import("./kit/design.stub")).radio);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("./kit/design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("./kit/design.stub")).checkboxCard);
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("./kit/design.stub")).segmented);

afterEach(() => vi.unstubAllGlobals());

/** w1 은 위들리(손문기), e1 은 외부(김외부) 고객이다. */
const data = (): WorkData =>
  work({
    companies: [company("w1", "위상사", "손문기"), company("e1", "외상사", "김외부")],
    policies: [policy("p1")],
    duties: duties([
      duty("dw", { customerKey: "w1", companyName: "위상사", ownerName: "손문기" }),
      duty("de", { customerKey: "e1", companyName: "외상사", ownerName: "김외부" }),
    ]),
  });

const Panel = () => null;
const manager = { name: "이상민", manager: true };

function browser(search = "") {
  const stubbed = stubBrowser(search, "/policy-work");
  const heard: Record<string, () => void> = {};
  Object.assign(window, { addEventListener: (type: string, run: () => void) => (heard[type] = run), removeEventListener: () => {} });
  Object.assign(window.history, {
    pushState: vi.fn((_state: unknown, _title: string, url: string) => void (stubbed.location.search = new URL(url, "http://localhost").search)),
  });
  return { ...stubbed, heard };
}

const screen = (over: Partial<PolicyWorkScreenProps> = {}) => (
  <PolicyWorkScreen
    endpoints={{ work: "/api/work", questions: "/api/questions" }}
    tabs={["today", "company", "policy", "calendar", "rooms"]}
    viewer={manager}
    sides
    rooms={{ waiting: [], Panel }}
    {...over}
  />
);

async function mount(over: Partial<PolicyWorkScreenProps> = {}, answer: () => WorkData = data) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => jsonResponse({ success: true, data: url.startsWith("/api/questions") ? { rows: [] } : answer() })),
  );
  const root = mountTree(screen(over), { opaque: [TodayScreen, GuideTab, OwnerTab, QuestionDrawer, Panel] });
  await root.settle();
  return root;
}

type Mounted = Awaited<ReturnType<typeof mount>>;
const viewOf = (root: Mounted): WorkView =>
  find(root.tree, (node) => ["TodayScreen", "GuideTab", "OwnerTab", "Panel"].includes(node.tag as string))!.props.view as WorkView;
const seen = (root: Mounted) => ({
  side: viewOf(root).state.side,
  companies: viewOf(root).data.companies.map((row) => row.customerKey),
  duties: viewOf(root).data.duties!.duties.map((row) => row.id),
});
const pills = (root: Mounted): HostNode[] => {
  const group = find(root.tree, (node) => node.props.role === "group" && node.props["aria-label"] === "컨설턴트 소속");
  return group ? findAll(group, (node) => node.tag === "button") : [];
};
const pressed = (root: Mounted) => pills(root).filter((button) => button.props["aria-pressed"] === true).map((button) => textOf(button));
const pick = (root: Mounted, name: string) => root.click(pills(root).find((button) => textOf(button) === name));
const tab = (root: Mounted, name: string) => {
  const nav = find(root.tree, (node) => node.tag === "nav" && node.props["aria-label"] === "화면")!;
  return root.click(findAll(nav, (node) => node.tag === "button").find((button) => textOf(button).startsWith(name)));
};

const WEDLY = { side: "wedly", companies: ["w1"], duties: ["dw"] };
const EXTERNAL = { side: "external", companies: ["e1"], duties: ["de"] };
const ALL = { side: "all", companies: ["w1", "e1"], duties: ["dw", "de"] };

describe("컨설턴트 소속 — 관리자", () => {
  it("처음 열면 「오늘 할 일」이고 위들리만 보인다", async () => {
    const { location } = browser();
    const root = await mount();
    expect(viewOf(root).state.tab).toBe("today");
    expect(find(root.tree, (node) => node.tag === "TodayScreen")?.tag).toBe("TodayScreen");
    expect(seen(root)).toEqual(WEDLY);
    expect(pills(root).map((button) => textOf(button))).toEqual(["위들리 컨설턴트", "외부 컨설턴트", "전체"]);
    expect(pressed(root)).toEqual(["위들리 컨설턴트"]);
    expect(location.search).toBe("");
  });

  it("외부 · 전체를 누르면 목록이 바뀌고, 탭을 오가도 남는다", async () => {
    const { location } = browser();
    const root = await mount();
    await pick(root, "외부 컨설턴트");
    expect(seen(root)).toEqual(EXTERNAL);
    expect(pressed(root)).toEqual(["외부 컨설턴트"]);
    expect(location.search).toBe("?side=external");
    for (const name of ["정책", "고객사", "오늘 할 일"]) {
      await tab(root, name);
      expect(seen(root)).toEqual(EXTERNAL);
    }
    await pick(root, "전체");
    expect(seen(root)).toEqual(ALL);
    expect(location.search).toBe("?side=all");
  });

  it("담당을 고르면 전체 자료를 주고 어느 단추도 눌리지 않으며, 소속을 누르면 담당이 풀린다", async () => {
    browser();
    const root = await mount();
    await root.act(() => viewOf(root).go({ owner: "김외부" }));
    expect(seen(root)).toEqual({ ...ALL, side: "wedly" });
    expect(pressed(root)).toEqual([]);
    await pick(root, "위들리 컨설턴트");
    expect(viewOf(root).state.owner).toBe("");
    expect(seen(root)).toEqual(WEDLY);
  });

  it.each([
    ["?tab=company&company=e1", "company"],
    ["?tab=company&company=e1&side=wedly", "company"],
    ["?company=e1", "company"],
    ["?duty=de", "today"],
    ["?tab=today&company=e1", "today"],
  ])("다른 소속의 고객 · 할 일로 가는 주소(%s)는 그 소속으로 옮겨 연다", async (search, opened) => {
    const { location, replaceState } = browser(search);
    const root = await mount();
    expect(viewOf(root).state.tab).toBe(opened);
    expect(seen(root)).toEqual(EXTERNAL);
    expect(textOf(root.tree)).not.toContain("권한");
    expect(new URLSearchParams(location.search).get("side")).toBe("external");
    expect(replaceState).toHaveBeenCalledTimes(1);
  });

  describe("정책으로 가는 주소", () => {
    /** 정책 px 는 외부 고객에게만, pw 는 위들리 고객에게만, pb 는 둘 다에게 맞는다. */
    const at = (customerKey: string, bucketKey: string): PolicyAt => ({
      customerKey, bucketKey, name: `정책 ${bucketKey}`, pays: "grant", amount: null, closeOn: null, answers: [], docs: [], owedOn: null,
      resultOn: null, reviewText: null, payText: null, fee: null, attempt: 1, step: "rules", ended: null, conds: 1, papers: 1, dutyId: null, prep: null,
      notFit: null, allRead: true, closeNote: null, promiseText: null,
    });
    const fitted = (): WorkData => ({
      ...data(),
      policies: [policy("pw"), policy("px"), policy("pb")],
      duties: { ...data().duties!, steps: [at("w1", "pw"), at("e1", "px"), at("w1", "pb"), at("e1", "pb")] },
    });

    it.each([
      ["px", "external"],
      ["pw", "wedly"],
      ["pb", "wedly"],
      ["gone", "wedly"],
    ])("%s 는 그 정책에 맞는 고객이 있는 소속(%s)으로 연다", async (bucket, side) => {
      browser(`?tab=policy&bucket=${bucket}`);
      const root = await mount({}, fitted);
      expect(viewOf(root).state).toMatchObject({ tab: "policy", bucket, side });
    });

    it("보던 중에 소속을 손으로 바꾸면 고른 대로 둔다", async () => {
      browser("?tab=policy&bucket=px");
      const root = await mount({}, fitted);
      await pick(root, "위들리 컨설턴트");
      expect(viewOf(root).state.side).toBe("wedly");
      await root.act(() => void viewOf(root).reload());
      await root.settle();
      expect(viewOf(root).state.side).toBe("wedly");
    });

    it("정책 건을 아직 못 읽은 답에서는 정하지 않고, 읽은 뒤에 정한다", async () => {
      browser("?tab=policy&bucket=px");
      let ready = false;
      const root = await mount({}, () => (ready ? fitted() : { ...fitted(), duties: null }));
      expect(viewOf(root).state.side).toBe("wedly");
      ready = true;
      await root.act(() => void viewOf(root).reload());
      await root.settle();
      expect(viewOf(root).state.side).toBe("external");
    });
  });

  it("강사 질문함에서 다른 소속 고객을 열면 그 소속으로 옮기고, 「전체」를 보던 중이면 그대로 둔다", async () => {
    browser();
    const root = await mount();
    const open = async (customerKey: string) => {
      await root.click(buttonsWith(root.tree, /강사 질문함/)[0]);
      const drawer = find(root.tree, (node) => node.tag === "QuestionDrawer")!;
      await root.act(() => (drawer.props.onOpen as (question: unknown) => void)({ customerKey, bucketKey: "p1" }));
    };
    await open("e1");
    expect(viewOf(root).state).toMatchObject({ tab: "company", company: "e1", side: "external" });
    await pick(root, "전체");
    await open("w1");
    expect(viewOf(root).state).toMatchObject({ tab: "company", company: "w1", side: "all" });
  });

  it("기억한 고객은 지금 소속에 있을 때만 되살린다", async () => {
    browser("?tab=company&company=w1");
    const root = await mount();
    await tab(root, "오늘 할 일");
    await tab(root, "고객사");
    expect(viewOf(root).state.company).toBe("w1");
    await tab(root, "오늘 할 일");
    await pick(root, "외부 컨설턴트");
    await tab(root, "고객사");
    expect(viewOf(root).state.company).toBeNull();
    expect(viewOf(root).state.side).toBe("external");
  });

  it("뒤로 가기도 주소의 소속을 따른다", async () => {
    const { location, heard } = browser();
    const root = await mount();
    await pick(root, "외부 컨설턴트");
    location.search = "";
    await root.act(() => heard.popstate!());
    expect(seen(root)).toEqual(WEDLY);
    location.search = "?side=all";
    await root.act(() => heard.popstate!());
    expect(seen(root)).toEqual(ALL);
  });
});

describe("컨설턴트 소속 — 켜지 않은 앱과 옛 성과 표", () => {
  it("`sides` 를 켜지 않은 앱은 관리자에게도 단추 없이 전체를 보인다", async () => {
    browser("?side=external");
    const root = await mount({ sides: undefined });
    expect(pills(root)).toEqual([]);
    expect(seen(root)).toEqual(ALL);
  });

  it("모든 담당을 세우는 옛 성과 표에는 소속으로 거르지 않은 자료를 준다", async () => {
    browser("?tab=owner");
    const root = await mount({ tabs: ["today", "owner"], endpoints: { work: "/api/work", kpi: { read: "/api/kpi", todo: "/api/kpi/todo" } } });
    expect(seen(root)).toEqual({ ...ALL, side: "wedly" });
    expect(viewOf(root).index.data.duties!.duties).toHaveLength(2);
  });
});

describe("컨설턴트 소속 — 관리자가 아닌 사람", () => {
  it.each(["", "?side=external", "?side=wedly"])("주소(%s)가 어떻든 소속 단추가 없고 늘 전체다", async (search) => {
    const { heard, location } = browser(search);
    const root = await mount({ viewer: { name: "김외부", manager: false } });
    expect(pills(root)).toEqual([]);
    expect(seen(root)).toEqual(ALL);
    await root.act(() => viewOf(root).go({ side: "external" }));
    expect(seen(root)).toEqual(ALL);
    location.search = "?side=external";
    await root.act(() => heard.popstate!());
    expect(seen(root)).toEqual(ALL);
    await tab(root, "팀채팅방");
    expect(viewOf(root).state.side).toBe("all");
  });

  it("보던 중에 관리자가 아니게 돼도 남은 소속으로 좁히지 않는다", async () => {
    browser();
    const root = await mount();
    await pick(root, "외부 컨설턴트");
    root.update(screen({ viewer: { name: "김외부", manager: false } }));
    await root.settle();
    expect(seen(root)).toEqual(ALL);
  });
});
