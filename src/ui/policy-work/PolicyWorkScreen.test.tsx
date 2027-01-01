import { afterEach, describe, expect, it, vi } from "vitest";
import type { DutyBrief, PolicyBrief } from "../../serve/policy-duty/today-types";
import type { WorkData } from "../../serve/policy-work/types";
import { buttonsWith, find, findAll, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "../policy-deadline/test-kit";
import { Bench } from "./Bench";
import { GuidePane, GuideTab } from "./guide/GuideTab";
import { PolicyWorkScreen } from "./PolicyWorkScreen";
import { QuestionDrawer } from "./QuestionDrawer";
import type { PolicyWorkScreenProps, WorkView } from "./screen-types";
import { TodayScreen } from "./today/TodayScreen";
import { company, duties, duty, policy, TODAY, work, workCase } from "./work.fixture";
import { KEPT_ANSWER_HEADER } from "./work-api";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: toastMock, Toaster: () => null }));
vi.mock("@wedly/ui-shared/design/select", async () => (await import("./kit/design.stub")).select);
vi.mock("@wedly/ui-shared/design/progress", async () => (await import("./kit/design.stub")).progress);
vi.mock("@wedly/ui-shared/design/radio", async () => (await import("./kit/design.stub")).radio);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("./kit/design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("./kit/design.stub")).checkboxCard);
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("./kit/design.stub")).segmented);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  toastMock.mockClear();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  toastMock.info.mockClear();
});

const ok = (data: WorkData) => jsonResponse({ success: true, data });

function browser(search = "") {
  stubBrowser(search, "/policy-work");
  Object.assign(window, { addEventListener: () => {}, removeEventListener: () => {} });
  Object.assign(window.history, { pushState: vi.fn() });
}

function stubFetch(answer: () => Promise<Response> = async () => ok(work())) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => answer());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const ENDPOINTS = { work: "/api/work" };
const screen = (over: Partial<PolicyWorkScreenProps> = {}) => (
  <PolicyWorkScreen
    endpoints={ENDPOINTS}
    tabs={["today", "company", "policy", "calendar", "rooms", "owner"]}
    viewer={{ name: "김담당", manager: false }}
    {...over}
  />
);

async function mount(over: Partial<PolicyWorkScreenProps> = {}) {
  const root = mountTree(screen(over), { opaque: [TodayScreen, GuideTab] });
  await root.settle();
  return root;
}

const viewIn = (tree: HostNode, tag: string): WorkView | undefined => find(tree, (node) => node.tag === tag)?.props.view as WorkView | undefined;
const tabsIn = (tree: HostNode): HostNode[] => {
  const nav = find(tree, (node) => node.tag === "nav" && node.props["aria-label"] === "화면");
  return nav ? findAll(nav, (node) => node.tag === "button") : [];
};

describe("화면 틀 — 읽기", () => {
  it("없는 탭은 그리지 않고, 주소가 그 탭을 가리켜도 기본 탭을 열며 없는 주소를 부르지 않는다", async () => {
    browser("?tab=rooms");
    const fetchMock = stubFetch();
    const root = await mount();
    const names = tabsIn(root.tree).map((tab) => textOf(tab));
    expect(names.join()).not.toContain("팀채팅방");
    expect(names.join()).not.toContain("성과");
    expect(viewIn(root.tree, "TodayScreen")?.endpoints).toEqual(ENDPOINTS);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(["/api/work?scope=mine&last=1"]);
  });

  it("새 성과 주소(guide.score)만 있어도 「성과」 탭을 연다", async () => {
    browser();
    stubFetch();
    const root = await mount({ endpoints: { work: "/api/work", guide: { score: "/api/score" } } });
    expect(tabsIn(root.tree).map((tab) => textOf(tab))).toContain("성과");
  });

  it("앱이 따로 읽은 것은 앱이 다시 읽고, 그 길을 넘기지 않은 앱은 이 묶음을 다시 읽는다", async () => {
    browser();
    const fetchMock = stubFetch();
    const onRetry = vi.fn();
    const given = await mount({ onRetry });
    await given.act(() => void viewIn(given.tree, "TodayScreen")!.retry());
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const plain = await mount();
    await plain.act(() => void viewIn(plain.tree, "TodayScreen")!.retry());
    await plain.settle();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("관리자는 전체를 읽고 「오늘 할 일」에서 시작한다", async () => {
    browser();
    const fetchMock = stubFetch();
    const root = await mount({ viewer: { name: "김담당", manager: true } });
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/work?scope=all&last=1");
    expect(viewIn(root.tree, "TodayScreen")?.state.tab).toBe("today");
  });

  it("탭을 오가도 고객사 · 정책에서 고른 대상이 유지된다", async () => {
    browser("?tab=company&company=c1");
    stubFetch(async () => ok(work({ policies: [policy("p1")] })));
    const root = await mount();
    expect(viewIn(root.tree, "GuideTab")?.state).toMatchObject({ tab: "company", company: "c1" });
    await root.click(tabsIn(root.tree)[2]);
    await root.act(() => viewIn(root.tree, "GuideTab")!.go({ bucket: "p1" }));
    expect(viewIn(root.tree, "GuideTab")?.state).toMatchObject({ tab: "policy", bucket: "p1" });
    await root.click(tabsIn(root.tree)[0]);
    expect(viewIn(root.tree, "TodayScreen")?.state.tab).toBe("today");
    await root.click(tabsIn(root.tree)[1]);
    expect(viewIn(root.tree, "GuideTab")?.state).toMatchObject({ tab: "company", company: "c1", bucket: null });
    await root.click(tabsIn(root.tree)[2]);
    expect(viewIn(root.tree, "GuideTab")?.state).toMatchObject({ tab: "policy", bucket: "p1", company: null });
  });

  it("다른 담당의 고객을 주소로 열면 권한 없음이고, 그 탭을 그리지 않는다", async () => {
    browser("?tab=company&company=c9");
    stubFetch();
    const root = await mount();
    expect(textOf(root.tree)).toContain("이 화면을 볼 권한이 없습니다");
    expect(textOf(root.tree)).toContain("담당하는 고객사만 볼 수 있습니다.");
    expect(viewIn(root.tree, "GuideTab")).toBeUndefined();
  });

  it("메뉴가 닫힌 사람에게는 지금의 고객사 목록을 여는 단추를, 앱이 열 곳을 준 때만 보인다", async () => {
    const denied = async () => jsonResponse({ success: false, error: { message: "권한 없음" } }, 403);
    const onOpenList = vi.fn();
    browser();
    stubFetch(denied);
    const root = await mount({ onOpenList });
    await root.click(buttonsWith(root.tree, "내 고객사 목록 보기")[0]);
    expect(onOpenList).toHaveBeenCalledOnce();

    expect(buttonsWith((await mount()).tree, "내 고객사 목록 보기")).toEqual([]);
  });

  it("옛 링크의 다른 열쇠로 열어도 그 고객을 열고, 고객사 상세에는 맞는 정책 수를 함께 넘긴다", async () => {
    browser("?tab=company&company=p:01011112222");
    const data = work({
      companies: [company("b:1", "가나다식품", "김담당", { aliases: ["p:01011112222"] })],
      policies: [policy("p1"), policy("p2")],
      cases: [workCase("b:1", "p1", 2, "found"), workCase("b:1", "p2", 2, "found", { fit: "reading" })],
    });
    stubFetch(async () => ok(data));
    const onOpenCompany = vi.fn();
    const view = viewIn((await mount({ onOpenCompany })).tree, "GuideTab")!;
    expect(view.state.company).toBe("b:1");
    view.openCompany!(data.companies[0]!, "files");
    expect(onOpenCompany).toHaveBeenCalledWith(data.companies[0], "files", { fits: 1 });
  });

  it("통화까지 모두 보이는 기록은 그 기록을 열 수 있다고 한 앱에서만 연다", async () => {
    const data = work({ companies: [company("c1", "가나다식품", "김담당")] });
    stubFetch(async () => ok(data));
    browser("?tab=company");
    const onOpenCompany = vi.fn();
    expect(viewIn((await mount({ onOpenCompany })).tree, "GuideTab")!.openLog).toBeUndefined();
    viewIn((await mount({ onOpenCompany, fullLog: true })).tree, "GuideTab")!.openLog!(data.companies[0]!);
    expect(onOpenCompany).toHaveBeenCalledWith(data.companies[0], "log", { fits: 0 });
  });

  it("다시 읽기는 새 자료가 온 뒤에, 끊기면 뒤이은 읽기와 함께, 실패해도 풀린다", async () => {
    browser();
    const answers: ((response: Response) => void)[] = [];
    stubFetch(() => new Promise<Response>((resolve) => answers.push(resolve)));
    const root = await mount();
    await root.act(() => answers[0]!(ok(work())));
    const done: string[] = [];
    const again = (name: string) => root.act(() => void viewIn(root.tree, "TodayScreen")!.reload().then(() => done.push(name)));

    await again("첫 번째");
    await again("두 번째");
    await root.act(() => answers[1]!(ok(work())));
    expect(done).toEqual([]);
    await root.act(() => answers[2]!(ok(work())));
    expect(done).toEqual(["첫 번째", "두 번째"]);

    await again("실패");
    await root.act(() => answers[3]!(jsonResponse({ success: false, error: { message: "오류" } }, 500)));
    expect(done).toEqual(["첫 번째", "두 번째", "실패"]);
    expect(viewIn(root.tree, "TodayScreen")!.stale).toBe(true);
  });

  it("권한이 없다는 답을 받으면 탭을 누를 수 없다", async () => {
    browser();
    stubFetch(async () => jsonResponse({ success: false, error: { message: "권한 없음" } }, 403));
    const root = await mount();
    expect(textOf(root.tree)).toContain("이 화면을 볼 권한이 없습니다");
    expect(tabsIn(root.tree).every((tab) => tab.props.disabled === true)).toBe(true);
  });

  it("앞 요청의 늦은 답은 버린다", async () => {
    browser();
    let late!: (response: Response) => void;
    const answers = [new Promise<Response>((resolve) => (late = resolve)), Promise.resolve(ok(work()))];
    const fetchMock = stubFetch(() => answers.shift()!);
    const root = await mount();
    root.update(screen({ revision: 1 }));
    await root.settle();
    await root.act(() => late(ok(work({ companies: [company("a", "옛날상사", "김담당")] }))));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![1]?.signal?.aborted).toBe(true);
    expect(viewIn(root.tree, "TodayScreen")!.data.companies.map((row) => row.companyName)).toEqual(["가나다식품", "라마바테크"]);
  });

  it("처음 읽기가 실패하면 빈 화면 대신 알리고, 다시 불러올 수 있다", async () => {
    browser();
    const answers = [Promise.reject(new Error("끊김")), Promise.resolve(ok(work()))];
    answers[0]!.catch(() => {});
    stubFetch(() => answers.shift()!);
    const root = await mount();
    expect(textOf(root.tree)).toContain("불러오지 못했습니다");
    expect(viewIn(root.tree, "TodayScreen")).toBeUndefined();
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(viewIn(root.tree, "TodayScreen")?.endpoints).toEqual(ENDPOINTS);
    expect(toastMock.success).toHaveBeenCalledWith("다시 불러왔습니다.", expect.any(Object));
  });

  it("다시 읽기가 실패하면 앞 자료를 두고 오류 알림을 띄운다", async () => {
    browser();
    const answers = [async () => ok(work()), async () => jsonResponse({ success: false, error: { message: "서버가 바쁩니다" } }, 500)];
    stubFetch(() => answers.shift()!());
    const root = await mount();
    await root.act(() => void viewIn(root.tree, "TodayScreen")!.reload());
    expect(viewIn(root.tree, "TodayScreen")?.endpoints).toEqual(ENDPOINTS);
    expect(toastMock.error).toHaveBeenCalledWith("서버가 바쁩니다", expect.any(Object));
  });

  it("다시 읽지 못한 동안만 자료가 옛것이라고 알린다", async () => {
    browser();
    const answers = [async () => ok(work()), async () => jsonResponse({ success: false, error: { message: "서버가 바쁩니다" } }, 500), async () => ok(work())];
    stubFetch(() => answers.shift()!());
    const root = await mount();
    const stale = () => viewIn(root.tree, "TodayScreen")!.stale;
    expect(stale()).toBe(false);
    await root.act(() => void viewIn(root.tree, "TodayScreen")!.reload());
    expect(stale()).toBe(true);
    await root.act(() => void viewIn(root.tree, "TodayScreen")!.reload());
    expect(stale()).toBe(false);
  });

  describe("처음 열 때 — 서버가 쥐고 있는 마지막 답부터", () => {
    /** `behind` 는 그 답보다 나중에 바뀐 고객 — 있으면 합치기 전까지 보기만 한다. */
    const kept = (data: WorkData, behind?: string) =>
      new Response(JSON.stringify({ success: true, data }), {
        headers: { [KEPT_ANSWER_HEADER]: "1", ...(behind === undefined ? {} : { "x-wedly-kept-behind": behind }) },
      });
    const names =(root: { tree: HostNode }) => viewIn(root.tree, "TodayScreen")?.data.companies.map((row) => row.companyName);
    const urls = (fetchMock: ReturnType<typeof stubFetch>) => fetchMock.mock.calls.map((call) => call[0]);
    const older = work({ readAt: "2026-12-24T09:50:00.000Z", companies: [company("a", "옛날상사", "김담당")] });
    const NOTE = "오후 6시 50분에 읽은 내용입니다. 새 내용을 읽고 있습니다.";
    const note = (root: { tree: HostNode }) => textOf(find(root.tree, (node) => node.tag === "p" && node.props.role === "status")!);
    /** 본문을 누르거나 적을 수 없게 잠갔는지. */
    const locked = (root: { tree: HostNode }) => find(root.tree, (node) => node.tag === "main")!.props.inert === true;

    it("쥐고 있던 답은 바로 누를 수 있게 그리고, 곧바로 새로 읽어 바꾼다", async () => {
      browser();
      let fresh!: (response: Response) => void;
      const answers = [Promise.resolve(kept(older)), new Promise<Response>((resolve) => (fresh = resolve))];
      const fetchMock = stubFetch(() => answers.shift()!);
      const root = await mount();
      expect(names(root)).toEqual(["옛날상사"]);
      expect(note(root)).toBe(NOTE);
      expect(locked(root)).toBe(false);
      expect(urls(fetchMock)).toEqual(["/api/work?scope=mine&last=1", "/api/work?scope=mine"]);
      await root.act(() => fresh(ok(work())));
      await root.settle();
      expect(names(root)).toEqual(["가나다식품", "라마바테크"]);
      expect(note(root)).toBe("");
      expect(locked(root)).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("쥐고 있던 답이 없어 방금 읽어 준 답이면 다시 읽지 않는다", async () => {
      browser();
      const fetchMock = stubFetch();
      const root = await mount();
      expect(urls(fetchMock)).toEqual(["/api/work?scope=mine&last=1"]);
      expect(note(root)).toBe("");
      expect(locked(root)).toBe(false);
    });

    it("새 답을 본 뒤에는 쥐고 있던 답으로 돌아가지 않는다 — 저장한 뒤에는 늘 새로 읽는다", async () => {
      browser();
      const answers = [kept(older), ok(work()), ok(work())];
      const fetchMock = stubFetch(async () => answers.shift()!);
      const root = await mount();
      await root.settle();
      await root.act(() => void viewIn(root.tree, "TodayScreen")!.reload());
      await root.settle();
      expect(urls(fetchMock)).toEqual(["/api/work?scope=mine&last=1", "/api/work?scope=mine", "/api/work?scope=mine"]);
      expect(locked(root)).toBe(false);
    });

    it("쥐고 있던 답이 떠 있는 동안 다시 읽으면, 기다림은 새로 읽은 답이 온 뒤에 푼다", async () => {
      browser();
      let fresh!: (response: Response) => void;
      const answers = [Promise.resolve(kept(older)), new Promise<Response>(() => {}), new Promise<Response>((resolve) => (fresh = resolve))];
      const fetchMock = stubFetch(() => answers.shift()!);
      const root = await mount();
      const done = vi.fn();
      await root.act(() => void viewIn(root.tree, "TodayScreen")!.reload().then(done));
      await root.settle();
      expect(urls(fetchMock).at(-1)).toBe("/api/work?scope=mine");
      expect(done).not.toHaveBeenCalled();
      await root.act(() => fresh(ok(work())));
      await root.settle();
      expect(done).toHaveBeenCalledOnce();
      expect(names(root)).toEqual(["가나다식품", "라마바테크"]);
    });

    it("첫 답을 기다리는 동안 누른 다시 읽기는 쥐고 있던 답으로 풀지 않는다", async () => {
      browser();
      let fresh!: (response: Response) => void;
      const answers = [new Promise<Response>(() => {}), Promise.resolve(kept(older)), new Promise<Response>((resolve) => (fresh = resolve))];
      stubFetch(() => answers.shift()!);
      const root = await mount();
      await root.click(buttonsWith(root.tree, "다시 읽기")[0]);
      await root.settle();
      expect(names(root)).toEqual(["옛날상사"]);
      await root.act(() => fresh(ok(work())));
      await root.settle();
      expect(names(root)).toEqual(["가나다식품", "라마바테크"]);
    });

    it.each([
      ["담당자의 「오늘 할 일」", false],
      ["관리자의 「고객사」", true],
    ])("보기만 하던 중에 새로 읽지 못하면 쥐고 있던 답을 지우고, 다시 불러오게 한다 — %s", async (_name, manager) => {
      // 관리자는 고객사 탭의 주소로 열어 그 탭도 같은지 본다. 시험 고객은 외부 담당이라 전체로 연다.
      browser(manager ? "?tab=company&side=all" : "");
      const answers = [kept(older, "many"), jsonResponse({ success: false, error: { message: "서버가 바쁩니다" } }, 500), ok(work())];
      stubFetch(async () => answers.shift()!);
      const root = await mount({ viewer: { name: "김담당", manager } });
      await root.settle();
      const shown = () => viewIn(root.tree, manager ? "GuideTab" : "TodayScreen");
      expect(shown()).toBeUndefined();
      expect(textOf(root.tree)).toContain("불러오지 못했습니다");
      expect(note(root)).toBe("");
      expect(locked(root)).toBe(false);
      await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
      await root.settle();
      expect(shown()?.data.companies.map((row) => row.companyName)).toEqual(["가나다식품", "라마바테크"]);
    });

    it("그사이 볼 권한이 없어졌으면 쥐고 있던 답도 지운다", async () => {
      browser();
      const answers = [kept(older), jsonResponse({ success: false, error: { message: "권한 없음" } }, 403)];
      stubFetch(async () => answers.shift()!);
      const root = await mount();
      await root.settle();
      expect(viewIn(root.tree, "TodayScreen")).toBeUndefined();
      expect(textOf(root.tree)).toContain("이 화면을 볼 권한이 없습니다");
    });

    it("보기만 하는 동안에는 강사 질문함을 읽지도 열지도 않고, 새로 읽은 뒤에 연다", async () => {
      browser();
      let fresh!: (response: Response) => void;
      const answers = [Promise.resolve(kept(older, "many")), new Promise<Response>((resolve) => (fresh = resolve))];
      const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>((url) =>(url.startsWith("/api/questions") ? Promise.resolve(jsonResponse({ success: true, data: { rows: [] } })) : answers.shift()!));
      vi.stubGlobal("fetch", fetchMock);
      const root = await mount({ endpoints: { ...ENDPOINTS, questions: "/api/questions" } });
      const asked = () => urls(fetchMock).filter((url) => String(url).startsWith("/api/questions"));
      expect(locked(root)).toBe(true);
      expect(buttonsWith(root.tree, /강사 질문함/)).toEqual([]);
      expect(asked()).toEqual([]);
      await root.act(() => fresh(ok(work())));
      await root.settle();
      expect(asked()).toEqual(["/api/questions?scope=mine"]);
      expect(buttonsWith(root.tree, /강사 질문함/)).toHaveLength(1);
    });

    const drawer = (root: { tree: HostNode }) => find(root.tree, (node) => node.tag === "QuestionDrawer") !== undefined;

    it("열어 둔 강사 질문함도 보기만 하는 동안에는 보이지 않는다", async () => {
      browser();
      const answers = [jsonResponse({ success: false, error: { message: "못 읽었어요." } }, 500), kept(older, "many")];
      const waits = new Promise<Response>(() => {});
      vi.stubGlobal("fetch", vi.fn((url: string) => (url.startsWith("/api/questions") ? Promise.resolve(jsonResponse({ success: true, data: { rows: [] } })) : Promise.resolve(answers.shift() ?? waits))));
      const root = mountTree(screen({ endpoints: { ...ENDPOINTS, questions: "/api/questions" } }), { opaque: [TodayScreen, GuideTab, QuestionDrawer] });
      await root.settle();
      const [open] = buttonsWith(root.tree, /강사 질문함/);
      await root.click(open);
      await root.settle();
      expect(drawer(root)).toBe(true);
      await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
      await root.settle();
      expect(locked(root)).toBe(true);
      expect(drawer(root)).toBe(false);
    });

    it("쥐고 있던 답에 없는 고객이면 새로 읽을 때까지 권한이 없다고 하지 않는다", async () => {
      browser("?tab=company&company=c2");
      let fresh!: (response: Response) => void;
      const answers = [Promise.resolve(kept(older)), new Promise<Response>((resolve) => (fresh = resolve))];
      stubFetch(() => answers.shift()!);
      const root = await mount();
      expect(viewIn(root.tree, "GuideTab")).toBeUndefined();
      expect(textOf(root.tree)).toContain("불러오는 중입니다.");
      expect(buttonsWith(root.tree, "다시 읽기")).toHaveLength(1);
      expect(textOf(root.tree)).not.toContain("권한");
      await root.act(() => fresh(ok(work())));
      await root.settle();
      expect(viewIn(root.tree, "GuideTab")?.state.company).toBe("c2");
    });

    it("쥐고 있던 답에 없는 고객인데 새로 읽지 못했으면 기다리게 두지 않고 다시 불러오게 한다", async () => {
      browser("?tab=company&company=c2");
      const answers = [kept(older), jsonResponse({ success: false, error: { message: "못 읽었어요." } }, 500)];
      stubFetch(() => Promise.resolve(answers.shift()!));
      const root = await mount();
      await root.settle();
      expect(textOf(root.tree)).toContain("불러오지 못했습니다");
      expect(textOf(root.tree)).not.toContain("불러오는 중입니다.");
      expect(buttonsWith(root.tree, "다시 불러오기")).toHaveLength(1);
    });
  });

  it.each([
    ["rooms", "max-w-[1680px]"],
    ["calendar", "max-w-[1288px]"],
  ])("팀채팅방만 본문을 넓게 쓴다 — %s", async (tab, width) => {
    browser(`?tab=${tab}`);
    stubFetch();
    const root = await mount({ rooms: { waiting: [], Panel: () => null } });
    expect(String(find(root.tree, (node) => node.tag === "main")!.props.className).split(" ")).toContain(width);
  });

  it("켜 둔 채 날이 바뀌면 한 번만 다시 읽는다", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"], now: new Date("2026-12-24T14:58:30Z") });
    browser();
    const answers = [work(), work({ today: "2026-12-25" })];
    const fetchMock = stubFetch(async () => ok(answers.shift() ?? work({ today: "2026-12-25" })));
    const root = await mount();
    await root.act(() => vi.advanceTimersByTime(60_000));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await root.act(() => vi.advanceTimersByTime(60_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await root.act(() => vi.advanceTimersByTime(600_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("PC 시계가 서버보다 빨라 날짜가 계속 다르면 5분에 한 번만 다시 읽고, 서버 날짜가 따라오면 그친다", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"], now: new Date("2026-12-24T15:00:10Z") });
    browser();
    let serverToday = "2026-12-24";
    const fetchMock = stubFetch(async () => ok(work({ today: serverToday })));
    const root = await mount();
    const minutes = async (count: number) => {
      for (let passed = 0; passed < count; passed += 1) await root.act(() => vi.advanceTimersByTime(60_000));
    };
    await minutes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await minutes(4);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    serverToday = "2026-12-25";
    await minutes(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await minutes(10);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("관리자 몫의 할 일은 일반 담당자의 탭에 넘기지 않는다", async () => {
    const data = work({ duties: duties([duty("mine"), duty("admin", { ownerRole: "admin", ownerName: null })]) });
    const seen = async (manager: boolean) => {
      browser("?tab=today&side=all");
      stubFetch(async () => ok(data));
      const root = await mount({ viewer: { name: "김담당", manager } });
      return viewIn(root.tree, "TodayScreen")!.data.duties!.duties.map((line) => line.id);
    };
    expect(await seen(false)).toEqual(["mine"]);
    expect(await seen(true)).toEqual(["mine", "admin"]);
  });

  it("관리자 몫의 밀린 일은 일반 담당자의 「팔로업 지연」에 세지 않는다", async () => {
    const data = work({ companies: [company("a", "가온테크", "김담당")], duties: duties([duty("admin", { customerKey: "a", ownerRole: "admin", ownerName: null, dueOn: "2026-12-21" })]) });
    const late = async (manager: boolean) => {
      browser("?tab=company");
      stubFetch(async () => ok(data));
      const root = await mount({ viewer: { name: "김담당", manager }, signals: { byCustomer: {}, quicks: [], workTypes: [], quickOnly: true } });
      return viewIn(root.tree, "GuideTab")!.signals!.byCustomer.a.quick;
    };
    expect(await late(true)).toEqual(["late"]);
    expect(await late(false)).toEqual([]);
  });

  it("숨은 글(sr-only)의 자리 기준이 되어, 본문만 스크롤하는 앱에서 문서 아래에 빈 공간을 만들지 않는다", async () => {
    browser();
    stubFetch();
    const root = await mount();
    const outer = find(root.tree, (node) => typeof node.props.className === "string")!;
    expect(textOf(outer)).toBe(textOf(root.tree));
    expect(String(outer.props.className).split(" ")).toContain("relative");
  });

  it("일부 고객을 못 읽었으면 이름을 알리고 다시 불러오기를 둔다", async () => {
    browser();
    stubFetch(async () => ok(work({ failed: [{ customerKey: "c2", companyName: "라마바테크", part: "case" }] })));
    const root = await mount();
    expect(textOf(root.tree)).toContain("라마바테크의 자료를 일부 읽지 못했습니다");
    expect(buttonsWith(root.tree, "다시 불러오기")).toHaveLength(1);
  });

  it("권한 없는 고객이나 reload 로 사라진 고객은 기억하지 않아, 탭을 오가도 고객사 탭이 잠기지 않는다", async () => {
    browser("?tab=company&company=c9");
    stubFetch();
    const root = await mount();
    expect(textOf(root.tree)).toContain("담당하는 고객사만 볼 수 있습니다.");
    await root.click(tabsIn(root.tree)[0]);
    expect(viewIn(root.tree, "TodayScreen")?.state.tab).toBe("today");
    await root.click(tabsIn(root.tree)[1]);
    expect(viewIn(root.tree, "GuideTab")?.state).toMatchObject({ tab: "company", company: null });
    expect(textOf(root.tree)).not.toContain("담당하는 고객사만 볼 수 있습니다.");

    // 보던 고객(c1)이 reload 후 담당에서 빠지면 기억을 비워 다시 돌아올 때 정상 열린다.
    browser("?tab=company&company=c1");
    let currentData = work({ companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "김담당")] });
    stubFetch(async () => ok(currentData));
    const root2 = await mount();
    expect(viewIn(root2.tree, "GuideTab")?.state.company).toBe("c1");
    currentData = work({ companies: [company("c2", "라마바테크", "김담당")] });
    await root2.act(() => void viewIn(root2.tree, "GuideTab")!.reload());
    expect(textOf(root2.tree)).toContain("담당하는 고객사만 볼 수 있습니다.");
    await root2.click(tabsIn(root2.tree)[0]);
    await root2.click(tabsIn(root2.tree)[1]);
    expect(viewIn(root2.tree, "GuideTab")?.state).toMatchObject({ tab: "company", company: null });

    // 좁은 화면에서 고객 목록으로 돌아와 company=null 이 되면 기억도 비운다.
    browser("?tab=company&company=c1");
    stubFetch();
    const root3 = await mount();
    expect(viewIn(root3.tree, "GuideTab")?.state.company).toBe("c1");
    await root3.act(() => viewIn(root3.tree, "GuideTab")!.go({ company: null }));
    await root3.click(tabsIn(root3.tree)[0]);
    await root3.click(tabsIn(root3.tree)[1]);
    expect(viewIn(root3.tree, "GuideTab")?.state).toMatchObject({ tab: "company", company: null });
  });

  it("실제 TodayScreen 저장 후 reload 가 follows 이어진 일을 돌려주면 다른 고객으로 안 넘어가고 이어진 일이 열린다", async () => {
    browser("?tab=today");
    const BRIEF_POLICY: PolicyBrief = {
      bucketKey: "p1",
      name: "정책 p1",
      pays: "grant",
      amount: "최대 2,000만 원",
      closeOn: "2026-12-30",
      closeNote: null,
      answers: [],
      docs: [],
      owedOn: null,
      resultOn: null,
      reviewText: null,
      payText: null,
      promiseText: null,
      fee: null,
    };
    const BRIEF: DutyBrief = {
      today: TODAY,
      askBy: "2026-12-28",
      tomorrow: "2026-12-25",
      againOn: "2026-12-29",
      careOn: "2027-01-23",
      policy: BRIEF_POLICY,
      others: [],
      interview: null,
      feedback: {
        ai: { state: "ready", readyOn: TODAY },
        coach: { state: "none", askedOn: null, answeredOn: null, coachName: null, question: null },
        points: [{ id: "pt1", from: "ai", title: "서류 준비", why: "", todo: "서류 준비", bucketKey: null }],
      },
      promise: null,
    };
    const aiLine = duty("d-ai", { kind: "ai_feedback", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF });
    const otherLine = duty("d-other", { kind: "check_in", card: "talk", section: "today", customerKey: "c2", companyName: "라마바테크", brief: BRIEF });
    const coachLine = duty("d-coach", {
      kind: "coach_feedback",
      card: "meet",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      follows: "d-ai",
      brief: BRIEF,
    });
    const baseCompanies = [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "김담당")];
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/duty") return jsonResponse({ success: true, data: {} });
        reads += 1;
        return ok(work({ companies: baseCompanies, policies: [policy("p1")], duties: duties(reads === 1 ? [aiLine, otherLine] : [coachLine, otherLine]) }));
      }),
    );
    const root = mountTree(screen({ endpoints: { work: "/api/work", duty: "/api/duty" } }), { opaque: [GuideTab, Bench, GuidePane] });
    await root.settle();

    expect(textOf(find(root.tree, (node) => node.props["aria-label"] === "지금 할 일")!)).toContain("가나다식품");
    await root.click(buttonsWith(root.tree, "확인했어요")[0]);
    await root.settle();

    const activeCard = textOf(find(root.tree, (node) => node.props["aria-label"] === "지금 할 일")!);
    expect(activeCard).toContain("가나다식품");
    expect(activeCard).toContain("강사에게 물어볼 것");
    expect(activeCard).not.toContain("라마바테크");
    expect(toastMock.success).toHaveBeenCalledWith(
      "가나다식품: AI 피드백 확인",
      expect.objectContaining({ description: expect.stringContaining("이어서 할 일:") }),
    );
  });

  it("P1-2: apply(card: docs) 모두 받음 저장 후 docs ID 로 이어진 신청 카드가 자동 열리고 토스트 되돌리기도 docs ID 를 보낸다", async () => {
    browser("?tab=today");
    const policyDocs: PolicyBrief = {
      bucketKey: "p1",
      name: "정책 p1",
      pays: "grant",
      amount: "최대 2,000만 원",
      closeOn: "2026-12-30",
      closeNote: null,
      answers: [],
      docs: [{ key: "d1", name: "사업자등록증", got: true, source: "홈택스", how: [], look: [], tell: null, why: null, workdays: null }],
      owedOn: null,
      resultOn: null,
      reviewText: null,
      payText: null,
      promiseText: null,
      fee: null,
    };
    const brief: DutyBrief = {
      today: TODAY,
      askBy: "2026-12-28",
      tomorrow: "2026-12-25",
      againOn: "2026-12-29",
      careOn: "2027-01-23",
      policy: policyDocs,
      others: [],
      interview: null,
      feedback: null,
      promise: null,
    };
    const docsCard = duty("c1|apply|p1|1", {
      kind: "apply",
      card: "docs",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      bucketKey: "p1",
      attempt: 1,
      brief,
    });
    const applyCard = duty("c1|apply|p1|1", {
      kind: "apply",
      card: "apply",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      bucketKey: "p1",
      attempt: 1,
      follows: "c1|docs|p1|1",
      brief,
    });
    const otherLine = duty("c2|check_in||1", { kind: "check_in", card: "talk", section: "today", customerKey: "c2", companyName: "라마바테크", brief });
    const baseCompanies = [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "김담당")];
    const dutyBodies: Array<Record<string, unknown>> = [];
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/duty") {
          dutyBodies.push(JSON.parse(String(init?.body ?? "{}")));
          return jsonResponse({ success: true, data: {} });
        }
        reads += 1;
        return ok(work({ companies: baseCompanies, policies: [policy("p1")], duties: duties(reads === 1 ? [docsCard, otherLine] : [applyCard, otherLine]) }));
      }),
    );
    const root = mountTree(screen({ endpoints: { work: "/api/work", duty: "/api/duty", guide: { mark: "/api/guide-mark" } } }), {
      opaque: [GuideTab, Bench, GuidePane],
    });
    await root.settle();

    await root.click(buttonsWith(root.tree, "모두 받았어요")[0]);
    await root.settle();

    // 이어진 신청 카드가 자동으로 열리고 라마바테크로 넘어가지 않는다.
    const activeCard = textOf(find(root.tree, (node) => node.props["aria-label"] === "지금 할 일")!);
    expect(activeCard).toContain("가나다식품");
    expect(activeCard).not.toContain("라마바테크");
    expect(toastMock.success).toHaveBeenCalledWith(
      "가나다식품: 모두 받음",
      expect.objectContaining({ description: expect.stringContaining("이어서 할 일:") }),
    );
    // 토스트 되돌리기를 누르면 서버 receivedOf 와 같은 c1|docs|p1|1 로 undo 요청을 보낸다.
    const toastOpts = toastMock.success.mock.calls.at(-1)![1] as { actions?: Array<{ onClick: () => void }> };
    toastOpts.actions![0]!.onClick();
    await root.settle();
    expect(dutyBodies.map((body) => [body.action, body.id])).toEqual([
      ["save", "c1|apply|p1|1"],
      ["undo", "c1|docs|p1|1"],
    ]);
  });

  it("P1-7: endpoints.kpi 와 ownerBoard 만 넘기는 기존 앱은 성과 탭에서 OwnerTab 을 그린다", async () => {
    browser("?tab=owner");
    vi.stubGlobal("fetch", vi.fn(async () => ok(work({ companies: [company("c1", "가나다식품", "김담당")] }))));
    const root = mountTree(
      screen({
        endpoints: { work: "/api/work", kpi: { read: "/api/kpi", settings: "/api/kpi-settings", todo: "/api/kpi-todo" } },
        ownerBoard: <div>기존 관리자 성과 보드</div>,
      }),
      { opaque: [GuideTab, Bench, GuidePane] },
    );
    await root.settle();
    expect(textOf(root.tree)).toContain("기존 관리자 성과 보드");
  });
});
