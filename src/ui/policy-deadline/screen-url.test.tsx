// 정책별 고객사·연락 예정 화면 — 주소(?tab=…&view=…&bucket=…&scope=…) ↔ 화면 상태, 탭·보기·담당 단추, 앱이 넘기는 값의 전달.
// NO.1061 에서 요약 카드 두 장과 설명 한 줄이 없어졌다 — 수는 각 목록 카드 제목 옆과 분야 단추에 있다(보드 시험이 본다).
// 두 보드(AnnouncementBoard·ContactsBoard)는 안쪽을 풀지 않고(opaque) 화면이 넘긴 props 만 본다 — 보드 안쪽은 다른 시험이 맡는다.
import { Checkbox, Toast } from "@wedly/ui-shared/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CustomSelect from "../CustomSelect";
import AnnouncementBoard from "./AnnouncementBoard";
import ContactsBoard from "./ContactsBoard";
import { DeadlineToast } from "./DeadlineBits";
import PolicyCompaniesScreen, { type PolicyCompaniesScreenProps } from "./PolicyCompaniesScreen";
import TodayGuideBoard from "./TodayGuideBoard";
import { DEADLINE_ENDPOINTS, DEADLINE_GUIDE_ENDPOINT } from "./endpoints";
import { BOARD_COPY } from "./guide-copy";
import { DEFAULT_DAYS, DEFAULT_SCREEN_STATE, completeSummary, parseScreenSearch, screenSearch, type ScreenState } from "./screen-state";
import { buttonsWith, byTag, find, findAll, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "./test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./test-kit")).hooks,
}));

const OPAQUE: unknown[] = [Checkbox, Toast, CustomSelect, DeadlineToast, AnnouncementBoard, ContactsBoard];
const NOW = new Date("2026-11-14T03:00:00Z");
const summary = { within7Companies: 2, contacts: 4, buckets: { d7: 3, d14: 5, d30: 8, all: 9 }, contactKinds: { policyFund: 1, freeGrant: 2, other: 3 }, today: { contactNow: 1, checkFirst: 2, inProgress: 0 } };

const fetchMock = vi.fn();
let mounted: ReturnType<typeof mountTree> | null = null;
let browser: ReturnType<typeof stubBrowser>;

const root = (): HostNode => {
  if (!mounted) throw new Error("먼저 화면을 그려야 합니다.");
  return mounted.tree;
};
const urls = () => fetchMock.mock.calls.map(([input]) => String(input));
const summaryUrls = () => urls().filter((url) => url.includes("view=summary"));
const announcementBoard = () => find(root(), (n) => n.tag === "AnnouncementBoard");
const contactsBoard = () => find(root(), (n) => n.tag === "ContactsBoard");
const group = (label: string) => find(root(), (n) => n.props.role === "group" && n.props["aria-label"] === label);
const segButton = (label: string, text: string) => {
  const holder = group(label);
  return holder ? buttonsWith(holder, text)[0] : undefined;
};
const tabLabels = () => findAll(root(), (n) => n.props.role === "tab").map((n) => textOf(n).trim());
const tabButton = (text: string) => find(root(), (n) => n.props.role === "tab" && textOf(n).trim() === text);

async function draw(props: Partial<PolicyCompaniesScreenProps> = {}, search = "", hash = "") {
  mounted?.unmount();
  browser = stubBrowser(search, "/policy-companies", hash);
  mounted = mountTree(<PolicyCompaniesScreen endpoints={DEADLINE_ENDPOINTS} now={NOW} {...props} />, { opaque: OPAQUE });
  await mounted.settle();
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string) =>
    String(input).includes("view=summary") ? Promise.resolve(jsonResponse({ success: true, data: summary })) : new Promise<Response>(() => {}),
  );
  vi.stubGlobal("fetch", fetchMock);
  browser = stubBrowser();
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

describe("주소 읽기 parseScreenSearch", () => {
  it("빈 주소는 기본값 — 정책별 고객사 · 목록 · 내 담당", () => {
    expect(parseScreenSearch("", true)).toEqual(DEFAULT_SCREEN_STATE);
    expect(DEFAULT_SCREEN_STATE).toEqual({ tab: "companies", view: "list", bucket: "", scope: "mine" });
    expect(DEFAULT_DAYS).toBe(7);
  });

  it("탭·보기·담당을 읽는다", () => {
    expect(parseScreenSearch("?tab=contacts&view=calendar&scope=all", true)).toEqual({ tab: "contacts", view: "calendar", bucket: "", scope: "all" });
    expect(parseScreenSearch("?tab=companies&view=list&scope=mine", true)).toEqual(DEFAULT_SCREEN_STATE);
  });

  it("scope 는 scopeToggle 이 켜진 앱에서만 읽는다", () => {
    expect(parseScreenSearch("?scope=all", false).scope).toBe("mine");
    expect(parseScreenSearch("?scope=all", true).scope).toBe("all");
  });

  it("옛 주소 tab=deadline&bucket= 은 정책별 고객사의 그 공고(슬랙 「공고 보기」)", () => {
    expect(parseScreenSearch("?tab=deadline&bucket=B1", false)).toEqual({ tab: "companies", view: "list", bucket: "B1", scope: "mine" });
  });

  it("연락 예정 탭에서는 bucket 을 읽지 않고, 모르는 값은 기본값", () => {
    expect(parseScreenSearch("?tab=contacts&bucket=B1", false).bucket).toBe("");
    expect(parseScreenSearch("?tab=엉터리&view=엉터리&scope=엉터리", true)).toEqual(DEFAULT_SCREEN_STATE);
  });
});

describe("주소 만들기 screenSearch", () => {
  const state = (over: Partial<ScreenState>): ScreenState => ({ ...DEFAULT_SCREEN_STATE, ...over });

  it("기본값은 주소에서 뺀다", () => {
    expect(screenSearch(DEFAULT_SCREEN_STATE, true)).toBe("");
    expect(screenSearch(state({ view: "calendar" }), true)).toBe("");
  });

  it("연락 예정은 tab=contacts, 캘린더는 view=calendar(연락 예정 탭에서만)", () => {
    expect(screenSearch(state({ tab: "contacts" }), false)).toBe("?tab=contacts");
    expect(screenSearch(state({ tab: "contacts", view: "calendar" }), false)).toBe("?tab=contacts&view=calendar");
  });

  it("정책별 고객사의 bucket 은 그 탭에서만 쓰고, 연락 예정으로 가면 빠진다", () => {
    expect(screenSearch(state({ bucket: "B1" }), false)).toBe("?bucket=B1");
    expect(screenSearch(state({ tab: "contacts", bucket: "B1" }), false)).toBe("?tab=contacts");
  });

  it("scope=all 은 scopeToggle 이 켜졌을 때만 쓰고, 꺼진 앱의 scope 값은 건드리지 않는다", () => {
    expect(screenSearch(state({ scope: "all" }), true)).toBe("?scope=all");
    expect(screenSearch(state({ scope: "all" }), false)).toBe("");
    expect(screenSearch(state({ tab: "contacts" }), false, "?scope=all")).toBe("?scope=all&tab=contacts");
    expect(screenSearch(DEFAULT_SCREEN_STATE, true, "?scope=all")).toBe("");
  });

  it("앱이 붙인 다른 값(key 등)은 그대로 두고 이 화면 값만 바꾼다", () => {
    expect(screenSearch(state({ tab: "contacts", view: "calendar" }), true, "?key=abc&tab=contacts&view=list")).toBe("?key=abc&tab=contacts&view=calendar");
    expect(screenSearch(DEFAULT_SCREEN_STATE, true, "?key=abc&tab=contacts&bucket=B1")).toBe("?key=abc");
  });

  it("만든 주소를 다시 읽으면 같은 상태다", () => {
    const states: ScreenState[] = [
      DEFAULT_SCREEN_STATE,
      state({ tab: "contacts" }),
      state({ tab: "contacts", view: "calendar", scope: "all" }),
      state({ bucket: "B 1/가" }),
      state({ scope: "all" }),
    ];
    for (const original of states) expect(parseScreenSearch(screenSearch(original, true), true), JSON.stringify(original)).toEqual(original);
  });
});

describe("요약 응답", () => {
  it("요약 응답이 「오늘 연락 현황」 줄을 그릴 만큼 다 오지 않았으면 못 읽은 것으로 본다", () => {
    expect(completeSummary(summary)).toBe(summary);
    expect(completeSummary(null)).toBeNull();
    expect(completeSummary({ within7Companies: 1, contacts: 1 } as never)).toBeNull();
    expect(completeSummary({ ...summary, contactKinds: undefined } as never)).toBeNull();
    expect(completeSummary({ ...summary, today: undefined } as never)).toBeNull();
  });
});

describe("화면 구성", () => {
  it("본문 제목이 없다 — 탭 줄 다음에 탭 패널 하나(설명 줄·요약 카드 없음, 제목은 앱 위 띠가 그린다)", async () => {
    await draw();
    expect(byTag(root(), "h1")).toHaveLength(0);
    expect(textOf(root())).not.toContain("정책별 고객사·연락 예정");
    expect(byTag(root(), "p")).toHaveLength(0);
    expect(findAll(root(), (n) => typeof n.props["data-scorecard"] === "string")).toHaveLength(0);
    expect(tabLabels()).toEqual(["정책별 고객사", "고객사별 정책"]);
    const top = root().kids[0] as HostNode;
    expect(top.kids.map((kid) => (typeof kid === "string" ? kid : kid.tag))).toEqual(["div", "div"]);
  });

  it("처음에는 정책별 고객사 탭 — 탭에 선택 표시, 보드는 정책별 고객사 하나", async () => {
    await draw();
    expect(tabButton("정책별 고객사")?.props["aria-selected"]).toBe(true);
    expect(tabButton("고객사별 정책")?.props["aria-selected"]).toBe(false);
    expect(announcementBoard()?.tag).toBe("AnnouncementBoard");
    expect(contactsBoard()).toBeUndefined();
    expect(find(root(), (n) => n.props.role === "tabpanel")?.props["aria-labelledby"]).toBe("pdl-tab-companies");
  });

  it("「보기」는 「고객사별 정책」 탭에서만, 「담당」은 scopeToggle 일 때만 그린다", async () => {
    await draw();
    expect(group("보기")).toBeUndefined();
    expect(group("담당")).toBeUndefined();
    await draw({ scopeToggle: true }, "?tab=contacts");
    expect(buttonsWith(group("보기") ?? root(), "목록")).toHaveLength(1);
    expect(buttonsWith(group("보기") ?? root(), "캘린더")).toHaveLength(1);
    expect(group("담당")?.kids).toHaveLength(2);
    await draw({ scopeToggle: true });
    expect(group("보기")).toBeUndefined();
    expect(group("담당")?.props.role).toBe("group");
  });

  it("핸들러가 없는 단추는 그리지 않는다 — 업체 열기가 없으면 보드에 onDetail 을 넘기지 않는다", async () => {
    await draw();
    expect(announcementBoard()?.props.onDetail).toBeUndefined();
    await draw({}, "?tab=contacts");
    expect(contactsBoard()?.props.onDetail).toBeUndefined();
  });
});

describe("「고객사별 정책」의 오늘 연락 현황", () => {
  it("읽기 통로에 view=summary 로 한 번 읽어 보드의 today 로 넘긴다(scopeToggle 이 꺼지면 scope 를 싣지 않는다)", async () => {
    await draw({}, "?tab=contacts");
    expect(summaryUrls()).toEqual(["/api/policy-track/deadline?view=summary"]);
    expect(contactsBoard()?.props.today).toEqual(summary.today);
  });

  it("요약을 읽는 중이거나 읽기가 실패했거나 덜 왔으면 today 를 넘기지 않고 화면은 그대로다", async () => {
    for (const answer of [
      () => new Promise<Response>(() => {}),
      () => Promise.resolve(jsonResponse({ success: false, error: { message: "읽기 실패" } }, 500)),
      () => Promise.resolve(jsonResponse({ success: true, data: { within7Companies: 1, contacts: 1 } })),
    ]) {
      fetchMock.mockImplementation(answer);
      await draw({}, "?tab=contacts");
      expect(contactsBoard()?.tag).toBe("ContactsBoard");
      expect(contactsBoard()?.props.today).toBeUndefined();
    }
  });
});

describe("주소 읽기·맞추기 — 화면", () => {
  it("연락 예정·캘린더 주소로 열면 그 탭·그 보기로 연다", async () => {
    await draw({}, "?tab=contacts&view=calendar");
    expect(announcementBoard()).toBeUndefined();
    expect(contactsBoard()?.props.view).toBe("calendar");
    expect(segButton("보기", "캘린더")?.props["aria-pressed"]).toBe(true);
    expect(segButton("보기", "목록")?.props["aria-pressed"]).toBe(false);
  });

  it("옛 주소(tab=deadline&bucket=)로 열면 정책별 고객사에서 그 공고를 펼칠 값을 보드에 넘기고 마감은 「전체」", async () => {
    await draw({}, "?tab=deadline&bucket=B1");
    expect(announcementBoard()?.props.initialBucket).toBe("B1");
    expect(announcementBoard()?.props.days).toBe("all");
    expect(contactsBoard()).toBeUndefined();
  });

  it("기본 주소로 열면 주소를 건드리지 않는다", async () => {
    await draw();
    expect(browser.replaceState).not.toHaveBeenCalled();
    await draw({}, "?tab=contacts&view=calendar");
    expect(browser.replaceState).not.toHaveBeenCalled();
  });

  it("탭·보기를 바꾸면 replaceState 로 주소를 맞춘다(뒤로 가기 칸을 늘리지 않는다)", async () => {
    await draw();
    await mounted?.click(tabButton("고객사별 정책"));
    expect(browser.replaceState).toHaveBeenLastCalledWith(null, "", "/policy-companies?tab=contacts");
    await mounted?.click(segButton("보기", "캘린더"));
    expect(browser.replaceState).toHaveBeenLastCalledWith(null, "", "/policy-companies?tab=contacts&view=calendar");
    expect(contactsBoard()?.props.view).toBe("calendar");
    await mounted?.click(segButton("보기", "목록"));
    expect(browser.replaceState).toHaveBeenLastCalledWith(null, "", "/policy-companies?tab=contacts");
    await mounted?.click(tabButton("정책별 고객사"));
    expect(browser.replaceState).toHaveBeenLastCalledWith(null, "", "/policy-companies");
    expect(browser.location.search).toBe("");
  });

  it("보기는 연락 예정 탭을 떠났다 돌아와도 기억한다", async () => {
    await draw({}, "?tab=contacts&view=calendar");
    await mounted?.click(tabButton("정책별 고객사"));
    await mounted?.click(tabButton("고객사별 정책"));
    expect(contactsBoard()?.props.view).toBe("calendar");
    expect(browser.location.search).toBe("?tab=contacts&view=calendar");
  });

  it("앱이 붙인 다른 주소 값과 #조각은 그대로 둔다", async () => {
    await draw({}, "?key=abc", "#top");
    await mounted?.click(tabButton("고객사별 정책"));
    expect(browser.replaceState).toHaveBeenLastCalledWith(null, "", "/policy-companies?key=abc&tab=contacts#top");
  });

  it("scopeToggle 이 켜지면 「전체」가 scope=all 로 주소에 남고, 「내 담당」은 기본이라 주소에서 빠진다", async () => {
    await draw({ scopeToggle: true });
    await mounted?.click(segButton("담당", "전체"));
    expect(browser.replaceState).toHaveBeenLastCalledWith(null, "", "/policy-companies?scope=all");
    await mounted?.click(segButton("담당", "내 담당"));
    expect(browser.replaceState).toHaveBeenLastCalledWith(null, "", "/policy-companies");
  });

  it("scopeToggle 이 꺼진 앱은 주소의 scope 를 읽지도 쓰지도 않는다", async () => {
    await draw({}, "?scope=all");
    expect(announcementBoard()?.props.scope).toBeUndefined();
    await mounted?.click(tabButton("고객사별 정책"));
    expect(browser.location.search).toBe("?scope=all&tab=contacts");
    expect(contactsBoard()?.props.scope).toBeUndefined();
    expect(urls().filter((url) => url.includes("scope="))).toEqual([]);
  });
});

describe("담당 범위(scopeToggle)", () => {
  it("켜면 scope 를 요약 읽기와 두 보드에 넘기고, 처음은 내 담당", async () => {
    await draw({ scopeToggle: true });
    expect(summaryUrls()).toEqual(["/api/policy-track/deadline?view=summary&scope=mine"]);
    expect(announcementBoard()?.props.scope).toBe("mine");
    expect(announcementBoard()?.props.showConsultant).toBe(false);
    expect(segButton("담당", "내 담당")?.props["aria-pressed"]).toBe(true);
  });

  it("주소의 scope=all 로 열면 전체 — 담당 칸을 보인다", async () => {
    await draw({ scopeToggle: true }, "?scope=all");
    expect(summaryUrls()).toEqual(["/api/policy-track/deadline?view=summary&scope=all"]);
    expect(announcementBoard()?.props.scope).toBe("all");
    expect(announcementBoard()?.props.showConsultant).toBe(true);
  });

  it("「전체」를 누르면 요약을 다시 읽고 보드에 scope=all 을 넘기며 공고 열쇠는 비운다", async () => {
    await draw({ scopeToggle: true }, "?bucket=B1");
    expect(announcementBoard()?.props.initialBucket).toBe("B1");
    await mounted?.click(segButton("담당", "전체"));
    expect(summaryUrls()).toEqual(["/api/policy-track/deadline?view=summary&scope=mine", "/api/policy-track/deadline?view=summary&scope=all"]);
    expect(announcementBoard()?.props.scope).toBe("all");
    expect(announcementBoard()?.props.initialBucket).toBeUndefined();
    expect(announcementBoard()?.props.showConsultant).toBe(true);
  });

  it("scopeToggle 이 꺼져 있어도 seesAll 이면 담당 칸을 보인다(담당 단추는 없고 scope 는 안 싣는다)", async () => {
    await draw({ seesAll: true });
    expect(announcementBoard()?.props.showConsultant).toBe(true);
    expect(announcementBoard()?.props.scope).toBeUndefined();
    expect(group("담당")).toBeUndefined();
    await draw({}, "?tab=contacts");
    expect(contactsBoard()?.props.showConsultant).toBe(false);
  });
});

describe("앱이 넘기는 값의 전달", () => {
  it("endpoints·features·revision·now 를 보드에 그대로 넘긴다", async () => {
    const features = { saveSheet: vi.fn() };
    await draw({ features, revision: 3 });
    expect(announcementBoard()?.props.endpoints).toBe(DEADLINE_ENDPOINTS);
    expect(announcementBoard()?.props.features).toBe(features);
    expect(announcementBoard()?.props.revision).toBe(3);
    expect(announcementBoard()?.props.defaultDays).toBe(7);
    await draw({ revision: 2 }, "?tab=contacts");
    expect(contactsBoard()?.props.endpoints).toBe(DEADLINE_ENDPOINTS);
    expect(contactsBoard()?.props.revision).toBe(2);
    expect(contactsBoard()?.props.now).toBe(NOW);
  });

  it("업체 열기(onOpenCompany)를 보드의 onDetail 로 풀어 넘긴다 — 두 탭 모두", async () => {
    const onOpenCompany = vi.fn();
    await draw({ onOpenCompany });
    (announcementBoard()?.props.onDetail as (key: string, name: string) => void)("c1", "가나상사");
    await draw({ onOpenCompany }, "?tab=contacts");
    (contactsBoard()?.props.onDetail as (key: string, name: string) => void)("c2", "다라상사");
    expect(onOpenCompany.mock.calls).toEqual([[{ customerKey: "c1", companyName: "가나상사" }], [{ customerKey: "c2", companyName: "다라상사" }]]);
  });

  it("확인할 것의 업체 항목에서 열면 상세창에서 열 칸(field)까지 넘긴다 — 두 탭 모두(NO.789)", async () => {
    const onOpenCompany = vi.fn();
    await draw({ onOpenCompany }, "?tab=contacts");
    (contactsBoard()?.props.onDetail as (key: string, name: string, trackId?: string, field?: string) => void)("c2", "다라상사", undefined, "taxArrears");
    await draw({ onOpenCompany });
    (announcementBoard()?.props.onDetail as (key: string, name: string, trackId?: string, field?: string) => void)("c1", "가나상사", undefined, "industry");
    expect(onOpenCompany.mock.calls).toEqual([
      [{ customerKey: "c2", companyName: "다라상사", field: "taxArrears" }],
      [{ customerKey: "c1", companyName: "가나상사", field: "industry" }],
    ]);
    // toEqual 은 값이 undefined 인 키를 못 본다 — trackId 키를 만들지 않았는지 키 목록으로 본다.
    expect(onOpenCompany.mock.calls.map(([ref]) => Object.keys(ref as object))).toEqual([["customerKey", "companyName", "field"], ["customerKey", "companyName", "field"]]);
  });

  it("onViewProgress 만 있으면 그것을 쓰고, 둘 다 있으면 onOpenCompany 가 먼저다", async () => {
    const onViewProgress = vi.fn();
    const onOpenCompany = vi.fn();
    await draw({ onViewProgress });
    (announcementBoard()?.props.onDetail as (key: string, name: string) => void)("c1", "가나상사");
    expect(onViewProgress).toHaveBeenCalledWith({ customerKey: "c1", companyName: "가나상사" });
    await draw({ onViewProgress, onOpenCompany });
    (announcementBoard()?.props.onDetail as (key: string, name: string) => void)("c9", "마바상사");
    expect(onOpenCompany).toHaveBeenCalledWith({ customerKey: "c9", companyName: "마바상사" });
    expect(onViewProgress).toHaveBeenCalledTimes(1);
  });

  it("보드가 마감·종류·진행을 알리면 화면이 받는다 — 마감 바꾸면 공고 열쇠 비움, 진행하면 요약을 다시 읽음", async () => {
    await draw({ scopeToggle: true }, "?bucket=B1");
    await mounted?.act(() => (announcementBoard()?.props.onDaysChange as (days: number) => void)(30));
    expect(announcementBoard()?.props.days).toBe(30);
    expect(announcementBoard()?.props.initialBucket).toBeUndefined();
    expect(browser.location.search).toBe("");
    expect(summaryUrls()).toHaveLength(1);
    await mounted?.act(() => (announcementBoard()?.props.onProgressed as () => void)());
    expect(summaryUrls()).toHaveLength(2);
    await mounted?.click(tabButton("고객사별 정책"));
    await mounted?.act(() => (contactsBoard()?.props.onKindChange as (kind: string) => void)("무상지원금"));
    expect(contactsBoard()?.props.kind).toBe("무상지원금");
    await mounted?.act(() => (contactsBoard()?.props.onProgressed as () => void)());
    expect(summaryUrls()).toHaveLength(3);
  });
});

// ── 「오늘 연락할 고객사」 통로(guide)가 있는 앱(NO.1061) ─────────────────────

const GUIDE_ENDPOINTS = { ...DEADLINE_ENDPOINTS, guide: DEADLINE_GUIDE_ENDPOINT };
const drawGuide = (props: Partial<PolicyCompaniesScreenProps> = {}, search = "") => draw({ endpoints: GUIDE_ENDPOINTS, ...props }, search);
const guideBoard = () => find(root(), (n) => n.tag === "TodayGuideBoard");

describe("guide 앱의 주소 읽기·만들기", () => {
  const admin = { owners: true };
  const member = { owners: false };
  const today: ScreenState = { tab: "today", view: "list", bucket: "", scope: "mine", guideView: "today" };

  it("탭이 없거나 모르는 값이면 오늘 연락", () => {
    expect(parseScreenSearch("", true, admin)).toEqual(today);
    expect(parseScreenSearch("?tab=today", true, admin)).toEqual(today);
    expect(parseScreenSearch("?tab=엉터리&view=엉터리", true, admin)).toEqual(today);
  });

  it("옛 주소 bucket(탭 없음)·tab=deadline 은 정책별 고객사", () => {
    expect(parseScreenSearch("?bucket=B1", true, admin).tab).toBe("companies");
    expect(parseScreenSearch("?bucket=B1", true, admin).bucket).toBe("B1");
    expect(parseScreenSearch("?tab=deadline", true, admin).tab).toBe("companies");
    expect(parseScreenSearch("?tab=companies", true, admin).tab).toBe("companies");
    expect(parseScreenSearch("?tab=contacts&view=calendar", true, admin)).toMatchObject({ tab: "contacts", view: "calendar" });
  });

  it("view=round·owners 를 읽되, 담당자별을 볼 수 없으면 owners 는 오늘", () => {
    expect(parseScreenSearch("?view=round", false, member).guideView).toBe("round");
    expect(parseScreenSearch("?view=owners", true, admin).guideView).toBe("owners");
    expect(parseScreenSearch("?view=owners", false, member).guideView).toBe("today");
    expect(parseScreenSearch("?view=calendar", false, member)).toMatchObject({ tab: "today", guideView: "today" });
  });

  it("view=docs(서류 준비)는 누구나 읽고 쓴다", () => {
    expect(parseScreenSearch("?view=docs", false, member).guideView).toBe("docs");
    expect(parseScreenSearch("?view=docs&scope=all", true, admin)).toMatchObject({ tab: "today", guideView: "docs", scope: "all" });
    expect(screenSearch({ ...today, guideView: "docs" }, true, "", true)).toBe("?view=docs");
    expect(screenSearch({ ...today, tab: "companies", guideView: "docs" }, false, "?view=docs", true)).toBe("?tab=companies");
  });

  it("오늘 탭은 기본을 빼고 view=round·owners 만 쓰며, 정책별 고객사는 tab=companies 를 쓴다", () => {
    expect(screenSearch(today, true, "", true)).toBe("");
    expect(screenSearch({ ...today, guideView: "round" }, true, "", true)).toBe("?view=round");
    expect(screenSearch({ ...today, guideView: "owners", scope: "all" }, true, "", true)).toBe("?view=owners&scope=all");
    expect(screenSearch({ ...today, tab: "companies" }, true, "", true)).toBe("?tab=companies");
    expect(screenSearch({ ...today, tab: "companies", bucket: "B1", guideView: "round" }, false, "?key=a&view=round", true)).toBe("?key=a&tab=companies&bucket=B1");
    expect(screenSearch({ ...today, tab: "contacts", view: "calendar" }, false, "", true)).toBe("?tab=contacts&view=calendar");
  });
});

describe("guide 앱의 화면", () => {
  beforeEach(() => {
    OPAQUE.push(TodayGuideBoard);
  });
  afterEach(() => {
    OPAQUE.pop();
  });

  it("탭 셋, 처음은 「오늘 연락할 고객사」 — 요약을 부르지 않고 주소를 건드리지 않는다", async () => {
    await drawGuide();
    expect(tabLabels()).toEqual(["오늘 연락할 고객사", "정책별 고객사", "고객사별 정책"]);
    expect(tabButton("오늘 연락할 고객사")?.props["aria-selected"]).toBe(true);
    expect(guideBoard()?.props.view).toBe("today");
    expect(announcementBoard()).toBeUndefined();
    expect(summaryUrls()).toEqual([]);
    expect(browser.replaceState).not.toHaveBeenCalled();
    expect(find(root(), (n) => n.props.role === "tabpanel")?.props["aria-labelledby"]).toBe("pdl-tab-today");
  });

  it("guide 가 없는 앱은 탭 둘 그대로이고 view=round 도 읽지 않는다", async () => {
    await draw({}, "?view=round");
    expect(tabLabels()).toEqual(["정책별 고객사", "고객사별 정책"]);
    expect(guideBoard()).toBeUndefined();
    expect(announcementBoard()?.tag).toBe("AnnouncementBoard");
  });

  it("정책별 고객사를 누르면 tab=companies 를 쓰고 그때 요약을 읽는다", async () => {
    await drawGuide();
    await mounted?.click(tabButton("정책별 고객사"));
    expect(browser.location.search).toBe("?tab=companies");
    expect(summaryUrls()).toEqual(["/api/policy-track/deadline?view=summary"]);
    expect(guideBoard()).toBeUndefined();
    await mounted?.click(tabButton("오늘 연락할 고객사"));
    expect(browser.location.search).toBe("");
    expect(guideBoard()?.props.view).toBe("today");
  });

  it("옛 주소는 정책별 고객사에서 그 공고를 연다", async () => {
    await drawGuide({}, "?bucket=B1");
    expect(announcementBoard()?.props.initialBucket).toBe("B1");
    expect(guideBoard()).toBeUndefined();
    await drawGuide({}, "?tab=deadline&bucket=B1");
    expect(announcementBoard()?.props.initialBucket).toBe("B1");
  });

  it("보기를 바꾸면 view=round 를 쓰고 오늘은 지운다", async () => {
    await drawGuide();
    await mounted?.act(() => (guideBoard()?.props.onViewChange as (view: string) => void)("round"));
    expect(browser.location.search).toBe("?view=round");
    expect(guideBoard()?.props.view).toBe("round");
    await mounted?.act(() => (guideBoard()?.props.onViewChange as (view: string) => void)("today"));
    expect(browser.location.search).toBe("");
  });

  it("「담당자별」은 담당 단추가 있는 앱에만 있다 — 없는 앱은 모든 고객사를 보는 사람도 view=owners 주소가 오늘 보기", async () => {
    for (const props of [{}, { seesAll: true }]) {
      await drawGuide(props, "?view=owners");
      expect(guideBoard()?.props.view).toBe("today");
      expect(segButton("보기", "담당자별")).toBeUndefined();
      expect(guideBoard()?.props.scope).toBeUndefined();
    }
    await drawGuide({ scopeToggle: true }, "?view=owners");
    expect(guideBoard()?.props.view).toBe("owners");
    expect(segButton("보기", "담당자별")?.props["aria-pressed"]).toBe(true);
  });

  it("「담당」 단추는 오늘 탭에도 같은 자리에 있고, 「전체」를 고르면 보드에 넘긴다", async () => {
    await drawGuide({ scopeToggle: true });
    expect(guideBoard()?.props.scope).toBe("mine");
    await mounted?.click(segButton("담당", "전체"));
    expect(guideBoard()?.props.scope).toBe("all");
    expect(browser.location.search).toBe("?scope=all");
  });

  it("담당자 고르기 칸은 전체 범위의 여러 담당자일 때만 보이고, 고른 이름을 보드에 넘긴다", async () => {
    const picker = () => find(root(), (n) => n.props["aria-label"] === BOARD_COPY.ownerLabel);
    await drawGuide({ scopeToggle: true });
    await mounted?.act(() => (guideBoard()?.props.onOwners as (names: string[]) => void)(["김하나", "이하나"]));
    expect(picker()).toBeUndefined();
    await mounted?.click(segButton("담당", "전체"));
    expect(picker()?.props.value).toBe("");
    await mounted?.act(() => (picker()?.props.onChange as (name: string) => void)("이하나"));
    expect(guideBoard()?.props.owner).toBe("이하나");
    expect(browser.location.search).toBe("?scope=all");
    await mounted?.act(() => (guideBoard()?.props.onOwners as (names: string[]) => void)(["김하나"]));
    expect(picker()).toBeUndefined();
  });

  it("「담당자별」에서는 「담당」 단추와 담당자 고르기 칸을 숨긴다 — 표가 늘 모든 담당자를 보인다", async () => {
    await drawGuide({ scopeToggle: true });
    expect(segButton("담당", "내 담당")?.props["aria-pressed"]).toBe(true);
    await mounted?.click(segButton("보기", "담당자별"));
    expect(guideBoard()?.props.view).toBe("owners");
    expect(segButton("담당", "내 담당")).toBeUndefined();
    await mounted?.click(segButton("보기", BOARD_COPY.views.today));
    expect(segButton("담당", "내 담당")?.props["aria-pressed"]).toBe(true);
  });

  it("담당자별 「오늘 목록 보기」 — 전체 범위·오늘 보기로 열고 담당자 이름은 주소에 적지 않는다", async () => {
    await drawGuide({ scopeToggle: true }, "?view=owners");
    await mounted?.act(() => (guideBoard()?.props.onOpenOwner as (owner: string) => void)("김하나"));
    expect(guideBoard()?.props.view).toBe("today");
    expect(guideBoard()?.props.scope).toBe("all");
    expect(guideBoard()?.props.owner).toBe("김하나");
    expect(browser.location.search).toBe("?scope=all");
    expect(decodeURIComponent(browser.location.search)).not.toContain("김하나");
    await mounted?.click(segButton("담당", "내 담당"));
    expect(guideBoard()?.props.owner).toBe("");
  });

  it("업체 열기를 보드에 넘긴다", async () => {
    const onOpenCompany = vi.fn();
    await drawGuide({ onOpenCompany });
    (guideBoard()?.props.onDetail as (key: string, name: string) => void)("c1", "가나상사");
    expect(onOpenCompany).toHaveBeenCalledWith({ customerKey: "c1", companyName: "가나상사" });
  });
});
