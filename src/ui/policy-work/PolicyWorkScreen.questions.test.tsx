// 「강사 질문함」의 화면 틀 몫 — 머리 단추의 숫자, 읽기 실패 · 권한 없음, 「건 열기」가 여는 자리.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PolicyAt } from "../../serve/policy-duty/today-types";
import type { WaitingQuestions, WorkData } from "../../serve/policy-work/types";
import CustomSelect from "../CustomSelect";
import { buttonsWith, find, jsonResponse, mountTree, stubBrowser, textOf, type HostNode, type Root } from "../policy-deadline/test-kit";
import { GuideTab } from "./guide/GuideTab";
import { PolicyWorkScreen } from "./PolicyWorkScreen";
import { QuestionDrawer } from "./QuestionDrawer";
import type { PolicyWorkScreenProps, WorkView } from "./screen-types";
import { TodayScreen } from "./today/TodayScreen";
import { company, duties, policy, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
  Toaster: () => null,
}));
vi.mock("@wedly/ui-shared/design/select", async () => (await import("./kit/design.stub")).select);
vi.mock("@wedly/ui-shared/design/progress", async () => (await import("./kit/design.stub")).progress);
vi.mock("@wedly/ui-shared/design/search-field", () => ({
  SearchField: ({ value, onChange, "aria-label": label }: { value?: string; onChange?: (v: string) => void; "aria-label"?: string }) => (
    <input aria-label={label} value={value ?? ""} onChange={(e) => onChange?.(e.target.value)} />
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pushState = vi.fn();
const replaceState = vi.fn();

function browser(search = "") {
  stubBrowser(search, "/policy-work");
  pushState.mockClear();
  Object.assign(window, { addEventListener: () => {}, removeEventListener: () => {} });
  Object.assign(window.history, { pushState, replaceState });
}

const data = () =>
  work({
    companies: [company("c1", "가나다식품", "김담당", { aliases: ["old-1"] }), company("c2", "라마바테크", "이담당")],
    policies: [policy("b1")],
    cases: [workCase("c1", "b1", 3, "guided")],
  });

const questions = (count: number): WaitingQuestions => ({
  today: "2026-12-24",
  rows: Array.from({ length: count }, (_, i) => ({
    id: `q${i}`,
    customerKey: "c1",
    companyName: "가나다식품",
    bucketKey: "b1",
    policyTitle: "정책 b1",
    text: `질문 ${i}`,
    tried: "",
    askedAt: "2026-12-24T01:00:00.000Z",
  })),
});

type Answer = () => Response | Promise<Response>;
const ok = (body: WorkData | WaitingQuestions): Response => jsonResponse({ success: true, data: body });
const refused = (status: number, message = "안 됩니다"): Response => jsonResponse({ success: false, error: { code: "X", message } }, status);

/** 주소마다 답을 따로 준다. `asked()` 는 질문함을 부른 주소들이다. */
function stubFetch(answers: { work?: Answer; questions?: Answer } = {}) {
  const fetchMock = vi.fn(async (url: string) =>
    url.startsWith("/api/questions") ? (answers.questions ?? (() => ok(questions(2))))() : (answers.work ?? (() => ok(data())))(),
  );
  vi.stubGlobal("fetch", fetchMock);
  return Object.assign(fetchMock, { asked: () => fetchMock.mock.calls.map(([url]) => url).filter((url) => url.startsWith("/api/questions")) });
}

const ENDPOINTS = { work: "/api/work", questions: "/api/questions" };
const screen = (over: Partial<PolicyWorkScreenProps> = {}) => (
  <PolicyWorkScreen endpoints={ENDPOINTS} tabs={["today", "company", "policy", "calendar"]} viewer={{ name: "김담당", manager: false }} {...over} />
);

async function mount(over: Partial<PolicyWorkScreenProps> = {}) {
  const root = mountTree(screen(over), { opaque: [TodayScreen, GuideTab, CustomSelect, QuestionDrawer] });
  await root.settle();
  return root;
}

const button = (root: Root): HostNode | undefined => buttonsWith(root.tree, /강사 질문함/)[0];
const label = (root: Root) => button(root) && textOf(button(root)!).trim();
const drawer = (root: Root) =>
  find(root.tree, (node) => node.tag === "QuestionDrawer")?.props as Parameters<typeof QuestionDrawer>[0] | undefined;
const viewIn = (root: Root, tag: string) => find(root.tree, (node) => node.tag === tag)?.props.view as WorkView | undefined;

/** 단추를 눌러 서랍을 열고, 줄 하나의 「건 열기」를 부른다. */
async function openFromDrawer(root: Root, customerKey: string, bucketKey: string | null) {
  await root.click(button(root));
  await root.act(() => drawer(root)!.onOpen({ ...questions(1).rows[0]!, customerKey, bucketKey }));
}

describe("화면 틀 — 강사 질문함 단추", () => {
  it("주소가 있으면 내 담당으로 읽어 단추에 건수를 적는다", async () => {
    browser();
    const fetchMock = stubFetch();
    const root = await mount();

    expect(fetchMock.asked()).toEqual(["/api/questions?scope=mine"]);
    expect(label(root)).toBe("강사 질문함 2");
    expect(drawer(root)).toBeUndefined();
    await root.click(button(root));
    expect(drawer(root)).toMatchObject({ list: questions(2), problem: null });
    await root.act(() => drawer(root)!.onClose());
    expect(drawer(root)).toBeUndefined();
  });

  it("관리자는 전체를 읽는다", async () => {
    browser();
    const fetchMock = stubFetch();
    await mount({ viewer: { name: "김담당", manager: true } });

    expect(fetchMock.asked()).toEqual(["/api/questions?scope=all"]);
  });

  it("0건이면 0 을 적는다", async () => {
    browser();
    stubFetch({ questions: () => ok(questions(0)) });

    expect(label(await mount())).toBe("강사 질문함 0");
  });

  it("읽지 못하면 단추는 두고 숫자를 적지 않는다", async () => {
    browser();
    stubFetch({ questions: () => refused(500, "강사 질문함을 읽지 못했습니다.") });
    const root = await mount();

    expect(label(root)).toBe("강사 질문함");
    await root.click(button(root));
    expect(drawer(root)).toMatchObject({ list: null, problem: "강사 질문함을 읽지 못했습니다." });
  });

  it.each([401, 403])("질문함 읽기만 %i 이어도 단추가 없다", async (status) => {
    browser();
    stubFetch({ questions: () => refused(status) });
    const root = await mount();

    expect(button(root)).toBeUndefined();
    expect(viewIn(root, "TodayScreen")!.state.tab).toBe("today");
  });

  it("화면 권한이 없으면 읽지도 않고 단추도 없다", async () => {
    browser();
    const fetchMock = stubFetch({ work: () => refused(403) });
    const root = await mount();

    expect(fetchMock.asked()).toEqual([]);
    expect(button(root)).toBeUndefined();
  });

  it("늦게 온 앞 답은 버리고 나중에 물은 답을 보인다", async () => {
    browser();
    const waiting: ((response: Response) => void)[] = [];
    stubFetch({ questions: () => new Promise<Response>((resolve) => waiting.push(resolve)) });
    const root = await mount();
    await root.act(() => void viewIn(root, "TodayScreen")!.reload());
    expect(waiting).toHaveLength(2);

    await root.act(() => waiting[1]!(ok(questions(1))));
    await root.settle();
    await root.act(() => waiting[0]!(ok(questions(5))));
    await root.settle();

    expect(label(root)).toBe("강사 질문함 1");
  });

  it("주소가 없으면 부르지 않고 단추도 없다", async () => {
    browser();
    const fetchMock = stubFetch();
    const root = await mount({ endpoints: { work: "/api/work" } });

    expect(fetchMock.asked()).toEqual([]);
    expect(button(root)).toBeUndefined();
  });

  it("저장 뒤와 앱이 다시 읽으라고 할 때 건수를 다시 읽는다", async () => {
    browser();
    let count = 3;
    const fetchMock = stubFetch({ questions: () => ok(questions(count--)) });
    const root = await mount();
    expect(label(root)).toBe("강사 질문함 3");

    await root.act(() => void viewIn(root, "TodayScreen")!.reload());
    expect(label(root)).toBe("강사 질문함 2");

    root.update(screen({ revision: 1 }));
    await root.settle();
    expect(label(root)).toBe("강사 질문함 1");
    expect(fetchMock.asked()).toHaveLength(3);
  });

  it("다시 읽기에 실패하면 받은 목록은 두고 숫자를 지우며 알린다. 「다시 불러오기」로 되살린다", async () => {
    browser();
    let answer: Answer = () => ok(questions(2));
    stubFetch({ questions: () => answer() });
    const root = await mount();

    answer = () => refused(500, "강사 질문함을 읽지 못했습니다.");
    await root.act(() => void viewIn(root, "TodayScreen")!.reload());
    expect(label(root)).toBe("강사 질문함");
    await root.click(button(root));
    expect(drawer(root)).toMatchObject({ list: questions(2), problem: "강사 질문함을 읽지 못했습니다." });

    answer = () => ok(questions(1));
    await root.act(() => drawer(root)!.reload());
    expect(drawer(root)).toMatchObject({ list: questions(1), problem: null });
    expect(label(root)).toBe("강사 질문함 1");
  });
});

describe("화면 틀 — 건 열기", () => {
  const filters = { owner: "이담당", q: "찾는 말", signal: "risk", quick: "x", workType: "y", closed: true, policyKind: "z", reach: "sent", dutyId: "d1" } as const;

  it("고객사 탭에서 그 건을 열고 걸어 둔 조건을 모두 푼다", async () => {
    browser("?tab=today&when=late&filter=no-review&cases=open&kind=due&day=2026-12-20");
    stubFetch();
    const root = await mount();
    await root.act(() => viewIn(root, "TodayScreen")!.go(filters));

    await openFromDrawer(root, "old-1", "b1");

    expect(drawer(root)).toBeUndefined();
    expect(viewIn(root, "GuideTab")!.state).toEqual({
      tab: "company",
      company: "c1",
      bucket: "b1",
      owner: "",
      q: "",
      when: null,
      noReview: false,
      openCases: false,
      calendarKind: null,
      day: null,
      dutyId: null,
      policyKind: null,
      reach: "all",
      signal: null,
      quick: null,
      workType: null,
      closed: false,
      period: "30d",
      side: "all",
    });
    expect(pushState.mock.calls.map((call) => call[2])).toEqual(["/policy-work?tab=company&company=c1&bucket=b1"]);
  });

  it("끝난 고객은 「끝난 고객」 쪽을 켜서 연다", async () => {
    browser();
    stubFetch();
    const signals = {
      byCustomer: { c1: { level: "ok" as const, reason: "", quick: [], workTypes: [], done: true, complaint: null } },
      quicks: [],
      workTypes: [],
    };
    const root = await mount({ signals });

    await openFromDrawer(root, "c1", null);

    expect(viewIn(root, "GuideTab")!.state).toMatchObject({ company: "c1", bucket: null, closed: true });
  });

  it("캘린더 탭에 실제 GuideTab 이 열려 있을 때도 「건 열기」를 누르면 해당 고객과 정책 길잡이가 열린다", async () => {
    browser("?tab=calendar&kind=due&day=2026-12-20");
    const step: PolicyAt = {
      customerKey: "c1",
      bucketKey: "b1",
      name: "정책 b1",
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
      attempt: 1,
      step: "lacks",
      ended: null,
      notFit: null,
      conds: 2,
      papers: 1,
      allRead: true,
      dutyId: null,
      prep: null,
    };
    const withStep = () =>
      work({
        companies: [company("c1", "가나다식품", "김담당", { aliases: ["old-1"] }), company("c2", "라마바테크", "이담당")],
        policies: [policy("b1")],
        cases: [workCase("c1", "b1", 3, "guided")],
        duties: duties([], { steps: [step] }),
      });
    stubFetch({ work: () => ok(withStep()) });
    const root = mountTree(screen(), { opaque: [TodayScreen, CustomSelect, QuestionDrawer] });
    await root.settle();
    expect(textOf(root.tree)).toContain("2026년 12월");

    await openFromDrawer(root, "old-1", "b1");
    await root.settle();

    expect(pushState.mock.calls.map((call) => call[2])).toEqual(["/policy-work?tab=company&company=c1&bucket=b1"]);
    expect(textOf(root.tree)).toContain("가나다식품");
    expect(textOf(root.tree)).toContain("돌아가기");
  });

  it("캘린더 주소에 남의 고객사가 남아 달력이 없을 때는 고객사 탭에서 연다", async () => {
    browser("?tab=calendar&company=c9");
    stubFetch();
    const root = await mount();
    expect(viewIn(root, "GuideTab")).toBeUndefined();

    await openFromDrawer(root, "c1", "b1");

    expect(viewIn(root, "GuideTab")).toMatchObject({ state: { tab: "company", company: "c1", bucket: "b1" }, picked: null });
  });

  it("받은 자료에 없는 고객사는 이미 있는 「권한 없음」 카드로 보인다", async () => {
    browser("?tab=calendar");
    stubFetch();
    const root = await mount();

    await openFromDrawer(root, "c9", "b1");

    expect(textOf(root.tree)).toContain("담당하는 고객사만 볼 수 있습니다.");
  });

  it("앱이 서랍까지 그리면 주소를 부르지 않고 앱의 서랍을 연다", async () => {
    browser();
    const fetchMock = stubFetch();
    const open = vi.fn();
    const root = await mount({ questions: { count: 3, open } });

    expect(fetchMock.asked()).toEqual([]);
    expect(label(root)).toBe("강사 질문함 3");
    await root.click(button(root));
    expect(open).toHaveBeenCalledTimes(1);
    expect(drawer(root)).toBeUndefined();
  });

  it("앱이 꽂은 답변 칸을 서랍에 넘긴다", async () => {
    browser();
    stubFetch();
    const questionAnswer = () => null;
    const root = await mount({ questionAnswer });

    await root.click(button(root));

    expect(drawer(root)!.answer).toBe(questionAnswer);
  });
});
