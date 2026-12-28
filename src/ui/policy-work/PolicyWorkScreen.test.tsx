import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkData } from "../../serve/policy-work/types";
import CustomSelect from "../CustomSelect";
import { buttonsWith, find, findAll, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "../policy-deadline/test-kit";
import { CalendarTab } from "./CalendarTab";
import { CompanyTab } from "./CompanyTab";
import { OwnerTab } from "./OwnerTab";
import { PolicyTab } from "./PolicyTab";
import { PolicyWorkScreen } from "./PolicyWorkScreen";
import type { PolicyWorkScreenProps, WorkView } from "./screen-types";
import { TodayScreen } from "./today/TodayScreen";
import { company, duties, duty, policy, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

const screen = (over: Partial<PolicyWorkScreenProps> = {}) => (
  <PolicyWorkScreen
    endpoints={ENDPOINTS}
    tabs={["today", "company", "policy", "calendar", "rooms", "owner"]}
    viewer={{ name: "김담당", manager: false }}
    {...over}
  />
);
const ENDPOINTS = { work: "/api/work" };

async function mount(over: Partial<PolicyWorkScreenProps> = {}) {
  const root = mountTree(screen(over), { opaque: [TodayScreen, CompanyTab, PolicyTab, CalendarTab, OwnerTab, CustomSelect] });
  await root.settle();
  return root;
}

const viewIn = (tree: HostNode, tag: string): WorkView | undefined => find(tree, (node) => node.tag === tag)?.props.view as WorkView | undefined;
const tabsIn = (tree: HostNode): HostNode[] => findAll(tree, (node) => node.props.role === "tab");

describe("화면 틀 — 읽기", () => {
  it("없는 탭은 그리지 않고, 주소가 그 탭을 가리켜도 기본 탭을 열며 없는 주소를 부르지 않는다", async () => {
    browser("?tab=rooms");
    const fetchMock = stubFetch();
    const root = await mount();
    const names = tabsIn(root.tree).map((tab) => textOf(tab));
    expect(names.join()).not.toContain("팀채팅방");
    expect(names.join()).not.toContain("성과");
    expect(viewIn(root.tree, "TodayScreen")?.endpoints).toEqual(ENDPOINTS);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(["/api/work?scope=mine"]);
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

  it("관리자는 전체를 읽고 고객사 탭에서 시작한다", async () => {
    browser();
    const fetchMock = stubFetch();
    const root = await mount({ viewer: { name: "김담당", manager: true } });
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/work?scope=all");
    expect(viewIn(root.tree, "CompanyTab")?.endpoints).toEqual(ENDPOINTS);
  });

  it("다른 담당의 고객을 주소로 열면 권한 없음이고, 그 탭을 그리지 않는다", async () => {
    browser("?tab=company&company=c9");
    stubFetch();
    const root = await mount();
    expect(textOf(root.tree)).toContain("이 화면을 볼 권한이 없습니다");
    expect(textOf(root.tree)).toContain("담당하는 고객사만 볼 수 있습니다.");
    expect(viewIn(root.tree, "CompanyTab")).toBeUndefined();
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
    const view = viewIn((await mount({ onOpenCompany })).tree, "CompanyTab")!;
    expect(view.state.company).toBe("b:1");
    view.openCompany!(data.companies[0]!, "files");
    expect(onOpenCompany).toHaveBeenCalledWith(data.companies[0], "files", { fits: 1 });
  });

  it("통화까지 모두 보이는 기록은 그 기록을 열 수 있다고 한 앱에서만 연다", async () => {
    const data = work({ companies: [company("c1", "가나다식품", "김담당")] });
    stubFetch(async () => ok(data));
    browser("?tab=company");
    const onOpenCompany = vi.fn();
    expect(viewIn((await mount({ onOpenCompany })).tree, "CompanyTab")!.openLog).toBeUndefined();
    viewIn((await mount({ onOpenCompany, fullLog: true })).tree, "CompanyTab")!.openLog!(data.companies[0]!);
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
    expect(textOf(root.tree)).toContain("오늘 할 일을 불러오지 못했어요");
    expect(viewIn(root.tree, "TodayScreen")).toBeUndefined();
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(viewIn(root.tree, "TodayScreen")?.endpoints).toEqual(ENDPOINTS);
    expect(textOf(root.tree)).toContain("다시 불러왔습니다.");
  });

  it("「오늘 할 일」을 읽는 동안에는 올 자리만 보이고, 10초가 지나도 안 오면 다시 불러오는 단추를 준다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    browser();
    const answers = [new Promise<Response>(() => {}), Promise.resolve(ok(work()))];
    const fetchMock = stubFetch(() => answers.shift()!);
    const root = mountTree(screen(), { opaque: [TodayScreen, CompanyTab, PolicyTab, CalendarTab, OwnerTab, CustomSelect] });
    expect(textOf(root.tree)).toContain("오늘 할 일을 불러오고 있어요");
    // act 는 멈춰 둔 시계를 기다리므로, 시계를 돌린 뒤 한 판만 그린다.
    await root.actFirstFrame(() => void vi.advanceTimersByTime(9_000));
    expect(buttonsWith(root.tree, "다시 불러오기")).toHaveLength(0);
    await root.actFirstFrame(() => void vi.advanceTimersByTime(1_000));
    expect(buttonsWith(root.tree, "다시 불러오기")).toHaveLength(1);
    vi.useRealTimers();
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    await root.settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(viewIn(root.tree, "TodayScreen")?.endpoints).toEqual(ENDPOINTS);
  });

  it("다시 읽기가 실패하면 앞 자료를 두고 알림만 띄운다", async () => {
    browser();
    const answers = [async () => ok(work()), async () => jsonResponse({ success: false, error: { message: "서버가 바쁩니다" } }, 500)];
    stubFetch(() => answers.shift()!());
    const root = await mount();
    await root.act(() => void viewIn(root.tree, "TodayScreen")!.reload());
    expect(viewIn(root.tree, "TodayScreen")?.endpoints).toEqual(ENDPOINTS);
    expect(textOf(find(root.tree, (node) => node.props.role === "alert")!)).toContain("서버가 바쁩니다");
  });

  it("다시 읽지 못한 동안만 자료가 옛것이라고 작업판에 알린다", async () => {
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
      browser("?tab=today");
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
      return viewIn(root.tree, "CompanyTab")!.signals!.byCustomer.a.quick;
    };
    expect(await late(true)).toEqual(["late"]);
    expect(await late(false)).toEqual([]);
  });

  it("숨은 글(sr-only)의 자리 기준이 되어, 본문만 스크롤하는 앱에서 문서 아래에 빈 공간을 만들지 않는다", async () => {
    browser();
    stubFetch();
    const root = await mount();
    // 이 화면의 첫 요소가 나머지를 모두 담는다.
    const outer = find(root.tree, (node) => typeof node.props.className === "string")!;
    expect(textOf(outer)).toBe(textOf(root.tree));
    expect(String(outer.props.className).split(" ")).toContain("relative");
  });

  it("휴대폰 폭에서는 본문을 14px/20px 로, 입력칸은 확대되지 않게 16px 로 키운다", async () => {
    browser();
    stubFetch(async () => ok(work()));
    const root = await mount();
    const phone = (rule: string) =>
      findAll(root.tree, (node) => typeof node.props.className === "string" && node.props.className.includes(rule)).length;
    for (const rule of [
      "max-[861px]:[&_.text-wedly-sub:not(h3):not(h4)]:text-[14px]",
      "max-[861px]:[&_.text-wedly-sub:not(h3):not(h4)]:leading-[20px]",
      "max-[861px]:[&_:is(input,select,textarea,button[aria-haspopup=listbox]).text-wedly-sub:not(h3):not(h4)]:text-[16px]",
    ]) expect(phone(rule), rule).toBe(1);
  });

  it("일부 고객을 못 읽었으면 이름을 알리고 다시 불러오기를 둔다", async () => {
    browser();
    stubFetch(async () => ok(work({ failed: [{ customerKey: "c2", companyName: "라마바테크", part: "case" }] })));
    const root = await mount();
    expect(textOf(root.tree)).toContain("라마바테크의 자료를 일부 읽지 못했습니다");
    expect(buttonsWith(root.tree, "다시 불러오기")).toHaveLength(1);
  });
});
