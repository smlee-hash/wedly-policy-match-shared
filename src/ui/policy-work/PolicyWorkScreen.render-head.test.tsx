// 「컨설팅 진행 관리」 선택 prop `renderHead` 와 머리 조립 도우미(`WORK_TAB_META` · `ownerOptions` · `downloadWorkSheet` · `workSheet`) 검증.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeadlineSheet } from "../policy-deadline/endpoints";
import type { WaitingQuestions, WorkData } from "../../serve/policy-work/types";
import { buttonsWith, find, findAll, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "../policy-deadline/test-kit";
import { GuideTab } from "./guide/GuideTab";
import type { SaveList } from "./guide/Split";
import {
  downloadWorkSheet,
  ownerOptions,
  PolicyWorkScreen,
  WORK_TAB_META,
  workSheet,
  type WorkHeadProps,
} from "./PolicyWorkScreen";
import { QuestionDrawer } from "./QuestionDrawer";
import type { PolicyWorkScreenProps, WorkView } from "./screen-types";
import { TodayScreen } from "./today/TodayScreen";
import { viewOf } from "./view.fixture";
import { company, duties, duty, policy, work, workCase } from "./work.fixture";
import { KEPT_ANSWER_HEADER } from "./work-api";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: toastMock, Toaster: () => null }));
vi.mock("@wedly/ui-shared/design/select", async () => (await import("./kit/design.stub")).select);

afterEach(() => {
  vi.unstubAllGlobals();
  toastMock.mockClear();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  toastMock.info.mockClear();
});

const ok = (data: WorkData | WaitingQuestions, headers?: Record<string, string>) =>
  new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { "content-type": "application/json", ...headers },
  });

function browser(search = "", wide = true) {
  stubBrowser(search, "/policy-work");
  Object.assign(window, {
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: wide, addEventListener: () => {}, removeEventListener: () => {} }),
  });
  Object.assign(window.history, { pushState: vi.fn() });
}

const sampleData = () =>
  work({
    companies: [
      company("c1", "가나다식품", "박담당"),
      company("c2", "라마바테크", "강담당"),
      company("c3", "사아자물산", "이대표"),
    ],
    policies: [policy("p1")],
    cases: [workCase("c1", "p1", 2, "found")],
    duties: duties([duty("d1", { ownerName: "최담당" })]),
  });

const sampleQuestions = (): WaitingQuestions => ({
  today: "2026-12-24",
  rows: [
    {
      id: "q1",
      customerKey: "c1",
      companyName: "가나다식품",
      bucketKey: "p1",
      policyTitle: "정책 p1",
      text: "질문 1",
      tried: "",
      askedAt: "2026-12-24T01:00:00.000Z",
    },
  ],
});

function RoomsStub({ view }: { view: WorkView }) {
  return <div data-testid="rooms-panel">팀채팅방:{view.state.owner || "전체"}</div>;
}

const ALL_TABS = ["today", "company", "policy", "calendar", "rooms", "owner"] as const;

function CustomHead({ head }: { head: WorkHeadProps }) {
  const owners = head.ownerOptions ?? ownerOptions(head.view, head.viewer, head.state.owner);
  return (
    <div data-testid="custom-head" data-denied={String(head.denied)}>
      <nav aria-label="앱 머리 탭">
        {head.tabs.map((tab) => {
          const meta = WORK_TAB_META[tab];
          const Icon = meta.icon;
          const active = !head.denied && head.state.tab === tab;
          return (
            <button
              key={tab}
              type="button"
              data-tab={tab}
              aria-pressed={active}
              disabled={head.denied}
              onClick={() => head.onPickTab(tab)}
            >
              <Icon aria-hidden />
              <span>{meta.name}</span>
            </button>
          );
        })}
      </nav>
      {!head.denied && head.viewer.manager && (
        <div data-testid="owner-controls">
          {owners.map((opt) => (
            <button
              key={opt.value || "__all__"}
              type="button"
              data-owner={opt.value}
              onClick={() => head.go({ owner: opt.value, dutyId: null, when: null })}
            >
              담당:{opt.label}
            </button>
          ))}
        </div>
      )}
      {!head.denied && head.questions && (
        <button type="button" onClick={head.questions.open}>
          강사 질문함{head.questions.count !== null ? ` ${head.questions.count}` : ""}
        </button>
      )}
      {!head.denied && head.onOpenSettings && head.viewer.manager && head.wide && (
        <button type="button" onClick={head.onOpenSettings}>
          설정
        </button>
      )}
    </div>
  );
}

/** 목록 머리의 「엑셀 내려받기」가 받은 일. 목록이 없는 탭에는 없다. */
const saveListIn = (tree: HostNode) => find(tree, (node) => node.tag === "GuideTab")?.props.saveList as SaveList | undefined;

const viewIn = (tree: HostNode, tag: string): WorkView | undefined => find(tree, (node) => node.tag === tag)?.props.view as WorkView | undefined;

async function mountScreen(over: Partial<PolicyWorkScreenProps> = {}) {
  const root = mountTree(
    <PolicyWorkScreen
      endpoints={{
        work: "/api/work",
        questions: "/api/questions",
        guide: { score: "/api/score" },
      }}
      tabs={ALL_TABS}
      viewer={{ name: "이대표", manager: true }}
      rooms={{ waiting: [], Panel: RoomsStub }}
      {...over}
    />,
    { opaque: [TodayScreen, GuideTab, QuestionDrawer] },
  );
  await root.settle();
  return root;
}

describe("PolicyWorkScreen renderHead 확장", () => {
  it("renderHead 를 넘기지 않으면 기존 <header id='head'> WorkHead 가 그대로 렌더된다", async () => {
    browser("?tab=today");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.startsWith("/api/questions") ? ok(sampleQuestions()) : ok(sampleData()))),
    );
    const root = await mountScreen();
    const header = find(root.tree, (node) => node.tag === "header" && node.props.id === "head");
    expect(header?.props.id).toBe("head");
    expect(textOf(find(header!, (node) => node.tag === "h1")!)).toBe("컨설팅 진행 관리");
    const nav = find(header!, (node) => node.tag === "nav" && node.props["aria-label"] === "화면")!;
    expect(findAll(nav, (node) => node.tag === "button").map((btn) => textOf(btn))).toEqual([
      "오늘 할 일",
      "고객사",
      "정책",
      "캘린더",
      "팀채팅방",
      "성과",
    ]);
  });

  it("renderHead 를 넘기면 자체 #head 없이 커스텀 머리가 모든 탭을 전환하고 본문 폭을 유지한다", async () => {
    browser("?tab=today");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.startsWith("/api/questions") ? ok(sampleQuestions()) : ok(sampleData()))),
    );
    const root = await mountScreen({ renderHead: (head) => <CustomHead head={head} /> });

    expect(find(root.tree, (node) => node.tag === "header" && node.props.id === "head")).toBeUndefined();
    const customHead = find(root.tree, (node) => node.props["data-testid"] === "custom-head");
    expect(customHead?.props["data-denied"]).toBe("false");

    const main = () => find(root.tree, (node) => node.tag === "main")!;
    expect(String(main().props.className)).toContain("max-w-[1288px]");
    expect(viewIn(root.tree, "TodayScreen")?.state.tab).toBe("today");

    const tabButtons = () => findAll(find(root.tree, (node) => node.props["aria-label"] === "앱 머리 탭")!, (node) => node.tag === "button");
    expect(tabButtons().map((btn) => textOf(btn))).toEqual(["오늘 할 일", "고객사", "정책", "캘린더", "팀채팅방", "성과"]);

    await root.click(tabButtons()[1]);
    expect(viewIn(root.tree, "GuideTab")?.state.tab).toBe("company");

    await root.click(tabButtons()[2]);
    expect(viewIn(root.tree, "GuideTab")?.state.tab).toBe("policy");

    await root.click(tabButtons()[3]);
    expect(viewIn(root.tree, "GuideTab")?.state.tab).toBe("calendar");

    await root.click(tabButtons()[4]);
    expect(String(main().props.className)).toContain("max-w-[1680px]");
    expect(textOf(find(root.tree, (node) => node.props["data-testid"] === "rooms-panel")!)).toContain("팀채팅방:전체");

    await root.click(tabButtons()[5]);
    expect(viewIn(root.tree, "GuideTab")?.state.tab).toBe("owner");
    expect(String(main().props.className)).toContain("max-w-[1288px]");
  });

  it("커스텀 머리에서 담당자 변경 · 강사 질문함 열기 · 설정 열기가 정상 동작한다", async () => {
    browser("?tab=company");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.startsWith("/api/questions") ? ok(sampleQuestions()) : ok(sampleData()))),
    );
    const onOpenSettings = vi.fn();
    const root = await mountScreen({
      onOpenSettings,
      renderHead: (head) => <CustomHead head={head} />,
    });

    // 담당자 목록: 전체 · 내 담당 · 가나다순(강담당, 박담당, 최담당) — 본인(이대표)은 중복되지 않는다.
    const ownerButtons = findAll(find(root.tree, (node) => node.props["data-testid"] === "owner-controls")!, (node) => node.tag === "button");
    expect(ownerButtons.map((btn) => textOf(btn))).toEqual(["담당:전체", "담당:내 담당", "담당:강담당", "담당:박담당", "담당:최담당"]);

    await root.click(ownerButtons[3]);
    expect(viewIn(root.tree, "GuideTab")?.state.owner).toBe("박담당");

    // 강사 질문함: 건수 표시 + 클릭 시 QuestionDrawer 열림
    const questionBtn = buttonsWith(root.tree, /강사 질문함 1/)[0];
    expect(textOf(questionBtn!)).toBe("강사 질문함 1");
    expect(find(root.tree, (node) => node.tag === "QuestionDrawer")).toBeUndefined();
    await root.click(questionBtn);
    expect(find(root.tree, (node) => node.tag === "QuestionDrawer")?.props.list).toEqual(sampleQuestions());

    // 설정 단추 호출
    await root.click(buttonsWith(root.tree, "설정")[0]);
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("탭을 바꿔도 머리가 받는 도구는 그대로다 — 탭 줄이 밀리지 않는다", async () => {
    browser("?tab=today");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.startsWith("/api/questions") ? ok(sampleQuestions()) : ok(sampleData()))),
    );
    for (const renderHead of [undefined, (head: WorkHeadProps) => <CustomHead head={head} />]) {
      const root = await mountScreen({ sides: true, features: { saveSheet: vi.fn() }, onOpenSettings: vi.fn(), renderHead });
      const head = () => find(root.tree, (node) => node.props.id === "head" || node.props["data-testid"] === "custom-head")!;
      const seen: string[] = [];
      for (const { name } of ALL_TABS.map((tab) => WORK_TAB_META[tab])) {
        await root.click(findAll(head(), (node) => node.tag === "button").find((btn) => textOf(btn) === name));
        seen.push(textOf(head()));
      }
      expect(seen[0]).toContain("설정");
      expect(new Set(seen).size).toBe(1);
    }
  });

  it("엑셀 내려받기는 넓은 화면의 고객사 · 정책 목록에만 주어지고 중복 실행 · 오류를 처리한다", async () => {
    browser("?tab=today", true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.startsWith("/api/questions") ? ok(sampleQuestions()) : ok(sampleData()))),
    );
    let release!: () => void;
    const sheets: DeadlineSheet[] = [];
    const saveSheet = vi.fn((sheet: DeadlineSheet) => {
      sheets.push(sheet);
      if (sheets.length === 1) return new Promise<void>((resolve) => (release = resolve));
      return Promise.reject(new Error("실패"));
    });

    const root = await mountScreen({
      features: { saveSheet },
      renderHead: (head) => <CustomHead head={head} />,
    });

    // 고객사 탭 → 그 목록에 주어지고, 화면이 바뀌기 전에 두 번 눌러도 한 번만 받는다
    const tabBtn = (tab: string) => find(root.tree, (node) => node.tag === "button" && node.props["data-tab"] === tab)!;
    await root.click(tabBtn("company"));
    expect(saveListIn(root.tree)!.busy).toBe(false);
    await root.act(() => {
      const { run } = saveListIn(root.tree)!;
      void run();
      void run();
    });
    expect(saveSheet).toHaveBeenCalledTimes(1);
    expect(sheets[0]!.sheetName).toBe("고객사");
    expect(sheets[0]!.fileName).toMatch(/^고객사_\d{4}-\d{2}-\d{2}\.xlsx$/);

    // 겹쳐 누른 것이 「받는 중」을 먼저 풀지 않고, 다른 목록으로 옮겨도 끝날 때까지 받는 중이다
    expect(saveListIn(root.tree)!.busy).toBe(true);
    await root.click(tabBtn("policy"));
    expect(saveListIn(root.tree)!.busy).toBe(true);
    await root.act(() => release());
    expect(saveListIn(root.tree)!.busy).toBe(false);

    // 정책 탭에서 실패 → 오류 토스트를 띄우고 다시 누를 수 있다
    await root.act(() => saveListIn(root.tree)!.run());
    expect(saveListIn(root.tree)!.busy).toBe(false);
    expect(saveSheet).toHaveBeenCalledTimes(2);
    expect(sheets[1]!.sheetName).toBe("정책");
    expect(toastMock.error).toHaveBeenCalledWith("엑셀 파일을 만들지 못했습니다.", expect.any(Object));

    // 목록이 없는 탭과 좁은 화면(wide: false)에는 주어지지 않는다
    await root.click(tabBtn("calendar"));
    expect(viewIn(root.tree, "GuideTab")?.state.tab).toBe("calendar");
    expect(saveListIn(root.tree)).toBeUndefined();
    browser("?tab=company", false);
    const narrowRoot = await mountScreen({
      features: { saveSheet },
      renderHead: (head) => <CustomHead head={head} />,
    });
    expect(viewIn(narrowRoot.tree, "GuideTab")?.state.tab).toBe("company");
    expect(saveListIn(narrowRoot.tree)).toBeUndefined();
  });

  it("권한 없음(403)과 보기 전용(viewOnly) 동안 커스텀 머리에 잠금 상태가 그대로 전달된다", async () => {
    browser("?tab=company");
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, error: { message: "권한 없음" } }, 403)));
    const deniedRoot = await mountScreen({
      features: { saveSheet: vi.fn() },
      onOpenSettings: vi.fn(),
      renderHead: (head) => <CustomHead head={head} />,
    });

    const headNode = find(deniedRoot.tree, (node) => node.props["data-testid"] === "custom-head")!;
    expect(headNode.props["data-denied"]).toBe("true");
    const navButtons = findAll(find(headNode, (node) => node.tag === "nav")!, (node) => node.tag === "button");
    expect(navButtons.every((btn) => btn.props.disabled === true)).toBe(true);
    expect(buttonsWith(deniedRoot.tree, /강사 질문함|엑셀 내려받기|설정/)).toEqual([]);
    expect(textOf(deniedRoot.tree)).toContain("이 화면을 볼 권한이 없습니다");

    // kept + behind 로 viewOnly 가 켜진 동안 질문함과 엑셀 내려받기가 모두 차단된다.
    browser("?tab=company");
    const seenHeads: WorkHeadProps[] = [];
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.startsWith("/api/questions")) return Promise.resolve(ok(sampleQuestions()));
        calls += 1;
        if (calls === 1) return Promise.resolve(ok(sampleData(), { [KEPT_ANSWER_HEADER]: "1", "x-wedly-kept-behind": "many" }));
        return new Promise<Response>(() => {});
      }),
    );
    const kept = await mountScreen({
      features: { saveSheet: vi.fn() },
      renderHead: (head) => {
        seenHeads.push(head);
        return <CustomHead head={head} />;
      },
    });
    const lastHead = seenHeads.at(-1)!;
    expect(lastHead.questions).toBeUndefined();
    expect(viewIn(kept.tree, "GuideTab")?.state.tab).toBe("company");
    expect(saveListIn(kept.tree)).toBeUndefined();
  });
});

describe("머리 조립 순수 도우미", () => {
  it("WORK_TAB_META 는 여섯 탭의 이름과 아이콘을 모두 제공한다", () => {
    expect(ALL_TABS.map((tab) => WORK_TAB_META[tab].name)).toEqual(["오늘 할 일", "고객사", "정책", "캘린더", "팀채팅방", "성과"]);
    expect(ALL_TABS.every((tab) => typeof WORK_TAB_META[tab].icon === "function")).toBe(true);
  });

  it("ownerOptions 는 고른 담당자가 목록에 없어도 유지하고, 본인 이름은 내 담당 한 줄로만 보인다", () => {
    const view = viewOf({ data: sampleData(), viewer: { name: "이대표", manager: true } });
    expect(ownerOptions(view, { name: "이대표", manager: true }, "홍길동")).toEqual([
      { value: "", label: "전체" },
      { value: "이대표", label: "내 담당" },
      { value: "강담당", label: "강담당" },
      { value: "박담당", label: "박담당" },
      { value: "최담당", label: "최담당" },
      { value: "홍길동", label: "홍길동" },
    ]);
  });

  it("downloadWorkSheet 는 workSheet 결과로 saveSheet 를 호출하고 실패 시 오류 알림을 띄운다", async () => {
    const view = viewOf({ data: sampleData() });
    const notify = vi.fn();
    const saveOk = vi.fn(async () => {});
    await downloadWorkSheet(view, saveOk, notify);
    expect(saveOk).toHaveBeenCalledWith(workSheet(view));
    expect(notify).not.toHaveBeenCalled();

    const saveFail = vi.fn(async () => {
      throw new Error("boom");
    });
    await downloadWorkSheet(view, saveFail, notify);
    expect(notify).toHaveBeenCalledWith({ text: "엑셀 파일을 만들지 못했습니다.", tone: "error" });
  });
});
