// 「오늘 안내할 고객사」 화면(NO.1061) — 목록 → 상세 → 통화 결과 저장, 저장 충돌·업무 현황 실패·두 번 누름·쉬는 날·담당자별.
// 화면(PolicyCompaniesScreen)째 그려 서버 흉내(fetch)만 두고, 보내는 몸과 화면에 남는 글자를 본다.
import { Checkbox, Toast } from "@wedly/ui-shared/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuidePolicyView, GuideRoundListView, GuideTodayRow, GuideTodayView } from "../../serve/policy-deadline/guide-types";
import CustomSelect from "../CustomSelect";
import AnnouncementBoard from "./AnnouncementBoard";
import ContactsBoard from "./ContactsBoard";
import { DeadlineToast } from "./DeadlineBits";
import PolicyCompaniesScreen, { type PolicyCompaniesScreenProps } from "./PolicyCompaniesScreen";
import { DEADLINE_ENDPOINTS, DEADLINE_GUIDE_ENDPOINT } from "./endpoints";
import { buttonsWith, byTag, find, findAll, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "./test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./test-kit")).hooks,
}));

const OPAQUE = [Checkbox, Toast, CustomSelect, DeadlineToast, AnnouncementBoard, ContactsBoard];
const ENDPOINTS = { ...DEADLINE_ENDPOINTS, guide: DEADLINE_GUIDE_ENDPOINT };
const ROUND = { startedOn: "2026-12-10", endsOn: "2027-01-08", total: 79, done: 36, waiting: 37, empty: 1, late: 0, lateDays: 0 };

const policy = (bucketKey: string, title: string, over: Partial<GuidePolicyView> = {}): GuidePolicyView => ({
  bucketKey, title, agency: "기관", category: "무상지원금", url: `https://example.test/${bucketKey}`, applyEnd: "2027-01-09", dDay: 17,
  amountText: "최대 1,000만 원", supportType: "cashFree", tier: "mid", state: "new", stage: null, decision: null, version: 0, docs: null, applying: false, ...over,
});
const row = (customerKey: string, companyName: string, over: Partial<GuideTodayRow> = {}): GuideTodayRow => ({
  customerKey, companyName, owner: "김하나", region: "서울", industry: "제조", phone: "01012345678", reason: "turn",
  state: { nextContact: null, lastContact: null, guidedOn: null, openSince: null, missed: 0 }, version: 0, handledToday: false,
  policies: [policy(`${customerKey}-p`, "판로 개척 지원")], ...over,
});
const first = () =>
  row("cA", "가나상사", {
    reason: "promise",
    version: 2,
    state: { nextContact: "2026-12-23", lastContact: "2026-12-04", guidedOn: "2026-12-04", openSince: null, missed: 0 },
    policies: [policy("b1", "시설 개선 지원", { state: "follow", decision: "hold", version: 1 }), policy("b2", "인력 채용 지원")],
  });
const second = () => row("cB", "다라산업", { reason: "urgent", policies: [policy("b3", "판로 개척 지원", { applyEnd: "2026-12-29", dDay: 6 })] });
const third = () => row("cC", "마바테크", { phone: null, version: 4, policies: [policy("b4", "운전 자금", { category: "정책자금", supportType: null })] });

const todayView = (over: Partial<GuideTodayView> = {}): GuideTodayView => ({
  dateKey: "2026-12-23", dayOff: false, ready: true, nextListOn: "2026-12-24", owners: ["김하나"],
  rows: [first(), second(), third()], round: ROUND, ...over,
});

const roundList: GuideRoundListView = {
  dateKey: "2026-12-23", owners: ["김하나"], round: ROUND,
  rows: [
    { customerKey: "cA", companyName: "가나상사", owner: "김하나", status: "today", nextOn: "2026-12-23", guidedOn: "2026-12-04", guided: ["시설 개선 지원"] },
    { customerKey: "cD", companyName: "사아물산", owner: "김하나", status: "done", nextOn: null, guidedOn: "2026-12-15", guided: [] },
    { customerKey: "cE", companyName: "자차식품", owner: "김하나", status: "empty", nextOn: null, guidedOn: null, guided: [] },
  ],
};
const owners = {
  dateKey: "2026-12-23",
  rows: [{ owner: "김하나", companies: 80, today: 5, handledToday: 2, round: { ...ROUND, late: 4 } }],
  unassigned: [{ customerKey: "cZ", companyName: "카타" }],
};

const briefOf = (bucketKey: string, customerKey: string) => ({
  brief: {
    bucketKey, title: bucketKey === "b2" ? "인력 채용 지원" : "시설 개선 지원", agency: "기관", category: "무상지원금", url: `https://example.test/${bucketKey}`,
    applyEnd: "2027-01-09", dDay: 17, applyPeriod: "", benefit: `${bucketKey} 지원 내용`, amount: "최대 1,000만 원", purpose: "", target: "제조업 사업자",
    scaleItems: [], conditions: [{ label: "업력", text: "1년 이상" }], humanCheck: ["최근 매출이 줄었는지"], applyMethod: "온라인 신청", contact: "국번 없이 1357",
    receiptUrl: "", attachments: [{ name: "공고문.pdf", url: "https://example.test/file.pdf" }], docs: [], docsFrom: "announcement", supportType: "cashFree",
    docsDue: "2026-12-31", burden: "",
  },
  companies: [],
  company: {
    customerKey, companyName: "업체", files: "ok", unknownFiles: 0,
    items: [
      { docKey: "reg", label: "사업자등록증", state: "have", when: "", note: "", file: { name: "등록증.pdf", url: "/api/files/1" }, mark: null, counted: true, done: true },
      { docKey: "tax", label: "국세 완납증명서", state: "need", when: "", note: "", mark: null, counted: true, done: false },
      { docKey: "fin", label: "재무제표", state: "check", when: "", note: "발급일이 오래됐습니다", mark: null, counted: true, done: false },
      { docKey: "plan", label: "사업계획서", state: "write", when: "", note: "", mark: null, counted: true, done: false },
    ],
    ready: { due: "2026-12-31", pace: "ok", total: 4, done: 1, left: 3 },
  },
});

const fetchMock = vi.fn();
let mounted: ReturnType<typeof mountTree> | null = null;
let browser: ReturnType<typeof stubBrowser>;
let today: () => Response | Promise<Response>;
let save: () => Response | Promise<Response>;

const okSave = (customerKey: string, nextContact: string | null, progressFailed: string[] = []) => () =>
  jsonResponse({
    success: true,
    data: { customerKey, version: 3, progressFailed, state: { nextContact, lastContact: "2026-12-23", guidedOn: "2026-12-23", openSince: null, missed: 0 } },
  });

beforeEach(() => {
  today = () => jsonResponse({ success: true, data: todayView() });
  save = okSave("cA", "2026-12-29");
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    if (init?.method === "POST") return Promise.resolve(save());
    const view = url.searchParams.get("view");
    if (url.pathname === DEADLINE_GUIDE_ENDPOINT && view === "today") return Promise.resolve(today());
    if (url.pathname === DEADLINE_GUIDE_ENDPOINT && view === "round") return Promise.resolve(jsonResponse({ success: true, data: roundList }));
    if (url.pathname === DEADLINE_GUIDE_ENDPOINT && view === "owners") return Promise.resolve(jsonResponse({ success: true, data: owners }));
    if (view === "brief") {
      const data = briefOf(url.searchParams.get("bucket") ?? "", url.searchParams.get("customerKey") ?? "");
      return Promise.resolve(jsonResponse({ success: true, data }));
    }
    return new Promise<Response>(() => {});
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

async function draw(props: Partial<PolicyCompaniesScreenProps> = {}, search = "") {
  browser = stubBrowser(search);
  mounted = mountTree(<PolicyCompaniesScreen endpoints={ENDPOINTS} {...props} />, { opaque: OPAQUE });
  await mounted.settle();
}

const root = (): HostNode => mounted!.tree;
const section = (label: string) => find(root(), (n) => n.tag === "section" && n.props["aria-label"] === label);
const panel = () => find(root(), (n) => n.tag === "section" && String(n.props["aria-label"]).endsWith(" 안내"));
const panelName = () => String(panel()?.props["aria-label"]).replace(/ 안내$/, "");
const listRow = (name: string) => byTag(section("업체 목록")!, "button").find((b) => textOf(b).includes(name))!;
const progress = () => textOf(section("오늘 진행")!);
const group = (label: string) => find(root(), (n) => n.props.role === "group" && n.props["aria-label"] === label)!;
const press = (label: string, text: string) => mounted!.click(buttonsWith(group(label), text)[0]);
const answer = (title: string, text: string) => press(`${title} 결과`, text);
const policyCard = (title: string) => byTag(group("안내할 정책"), "button").find((b) => textOf(b).includes(title))!;
const button = (text: string) => buttonsWith(root(), text)[0];
const saveButton = () => button("저장하고 다음 업체로");
const dateInput = () => find(root(), (n) => n.tag === "input" && n.props["aria-label"] === "다음 연락일")!;
const toast = () => (find(root(), (n) => n.tag === "DeadlineToast")?.props.notice as { text: string } | undefined)?.text;
const calls = (view: string) =>
  fetchMock.mock.calls.map(([input]) => new URL(String(input), "http://localhost")).filter((url) => url.searchParams.get("view") === view);
const posted = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST").map(([input, init]) => ({ url: String(input), body: JSON.parse(String((init as RequestInit).body)) as unknown }));
function deferred() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => (resolve = done));
  return { promise, resolve };
}

describe("목록과 상세", () => {
  it("까닭별 묶음·진행 카드를 보이고 첫 업체를 연다. 업체를 누르면 상세가 바뀐다", async () => {
    await draw();
    const list = textOf(section("업체 목록")!);
    expect(list.indexOf("다시 연락하기로 한 곳")).toBeLessThan(list.indexOf("곧 마감되는 지원금"));
    expect(list.indexOf("곧 마감되는 지원금")).toBeLessThan(list.indexOf("이번 바퀴 순서"));
    expect(progress()).toContain("김하나 담당 · 12월 23일 (수)");
    expect(progress()).toContain("3곳 중 0곳 끝");
    expect(progress()).toContain("3곳 남았습니다.");
    expect(progress()).toContain("12월 10일 ~ 1월 8일");
    expect(progress()).toContain("79곳 중 36곳 끝");
    expect(progress()).toContain("순서를 기다리는 곳 37곳. 하루 4곳이면 1월 8일에 모두 끝납니다.");
    expect(panelName()).toBe("가나상사");
    expect(textOf(panel()!)).toContain("12월 4일에 「생각해 보겠다」고 하셔서 오늘 다시 연락하기로 했습니다.");
    expect(listRow("가나상사").props["aria-current"]).toBe("true");
    expect(calls("today")).toHaveLength(1);
    expect(calls("today")[0].searchParams.has("scope")).toBe(false);
    expect(calls("brief").map((u) => [u.searchParams.get("customerKey"), u.searchParams.get("bucket")])).toEqual([["cA", "b1"]]);
    const origin = find(panel()!, (n) => n.tag === "a" && textOf(n).includes("공고 원문 열기"))!;
    expect(origin.props).toMatchObject({ href: "https://example.test/b1", target: "_blank", rel: "noopener noreferrer" });
    expect(find(panel()!, (n) => n.tag === "a" && n.props.href === "tel:01012345678")?.tag).toBe("a");

    await mounted!.click(listRow("마바테크"));
    expect(panelName()).toBe("마바테크");
    expect(textOf(panel()!)).toContain("전화번호가 없습니다.");
    expect(listRow("마바테크").props["aria-current"]).toBe("true");
    expect(button("오늘 목록으로")?.tag).toBe("button");
  });

  it("정책을 바꾸면 그 정책의 공고 내용과 자료를 읽고, 받을 자료를 복사한다. 업체 열기를 넘긴다", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const onOpenCompany = vi.fn();
    await draw({ onOpenCompany });
    expect(policyCard("시설 개선 지원").props["aria-pressed"]).toBe(true);
    await mounted!.click(policyCard("인력 채용 지원"));
    expect(policyCard("인력 채용 지원").props["aria-pressed"]).toBe(true);
    expect(textOf(panel()!)).toContain("b2 지원 내용");
    expect(textOf(panel()!)).not.toContain("b1 지원 내용");
    for (const chip of ["가지고 있음 1", "고객에게 받기 1", "다시 받아야 함 1", "우리가 작성 1"]) expect(textOf(panel()!)).toContain(chip);
    await mounted!.click(button("받을 자료 목록 복사"));
    const copied = String((writeText.mock.calls[0] as unknown[])[0]);
    expect(copied).toContain("국세 완납증명서");
    expect(copied).toContain("재무제표");
    expect(copied).not.toContain("사업자등록증");
    await mounted!.click(button("고객사 상세"));
    expect(onOpenCompany).toHaveBeenCalledWith({ customerKey: "cA", companyName: "가나상사" });
  });
});

describe("통화 결과 저장", () => {
  it("고른 답을 판 번호와 함께 보내고, 진행 수·목록을 바로 바꾸고 다음 업체를 연다", async () => {
    await draw();
    expect(saveButton().props.disabled).toBe(true);
    expect(textOf(panel()!)).toContain("결과를 고르면 나옵니다");
    await answer("시설 개선 지원", "신청하기로 함");
    expect(textOf(panel()!)).toContain("저장하면 이 정책이 업무 현황에 추가됩니다. 받을 자료는 2개입니다.");
    await answer("인력 채용 지원", "신청 안 함");
    expect(saveButton().props.disabled).toBe(true);
    await press("인력 채용 지원 까닭", "자격이 안 됨");
    expect(saveButton().props.disabled).toBe(false);
    expect(dateInput().props.value).toBe("2026-12-28");
    await mounted!.click(saveButton());
    expect(posted()).toEqual([
      {
        url: DEADLINE_GUIDE_ENDPOINT,
        body: {
          customerKey: "cA", version: 2, reached: true, nextContact: null,
          answers: [{ bucketKey: "b1", answer: "go", reason: null, version: 1 }, { bucketKey: "b2", answer: "no", reason: "자격이 안 됨", version: 0 }],
        },
      },
    ]);
    expect(toast()).toBe("가나상사 결과를 저장했습니다. 다음 연락은 12월 29일 (화)입니다.");
    expect(progress()).toContain("3곳 중 1곳 끝");
    expect(progress()).toContain("79곳 중 37곳 끝");
    expect(textOf(listRow("가나상사"))).toContain("끝");
    expect(textOf(listRow("가나상사"))).toContain("다음 연락 12월 29일 (화)");
    expect(panelName()).toBe("다라산업");
    expect(calls("today")).toHaveLength(1);
    await mounted!.click(listRow("가나상사"));
    expect(textOf(panel()!)).toContain("오늘 안내를 마쳤습니다");
    expect(saveButton()).toBeUndefined();
  });

  it("날짜를 직접 바꾸면 그 날짜를 보낸다", async () => {
    await draw();
    await answer("시설 개선 지원", "생각해 봄");
    await mounted!.act(() => (dateInput().props.onChange as (e: unknown) => void)({ target: { value: "2026-12-30" } }));
    await mounted!.click(saveButton());
    expect(posted()[0].body).toMatchObject({ nextContact: "2026-12-30", answers: [{ bucketKey: "b1", answer: "hold", reason: null, version: 1 }] });
  });

  it("전화를 안 받으면 고른 답을 지우고 답 없이 보낸다", async () => {
    await draw();
    await mounted!.click(listRow("다라산업"));
    await answer("판로 개척 지원", "생각해 봄");
    await mounted!.click(button("전화를 안 받음"));
    expect(button("전화를 안 받음").props["aria-pressed"]).toBe(true);
    expect(buttonsWith(group("판로 개척 지원 결과"), "생각해 봄")[0].props["aria-pressed"]).toBe(false);
    expect(dateInput().props.value).toBe("2026-12-24");
    save = () => jsonResponse({ success: true, data: { customerKey: "cB", version: 1, progressFailed: [], state: { nextContact: "2026-12-24", lastContact: "2026-12-23", guidedOn: null, openSince: null, missed: 1 } } });
    await mounted!.click(saveButton());
    expect(posted()[0].body).toEqual({ customerKey: "cB", version: 0, reached: false, answers: [], nextContact: null });
    expect(progress()).toContain("3곳 중 1곳 끝");
    expect(progress()).toContain("79곳 중 36곳 끝");
  });

  it("안내할 정책이 없는 업체는 답 없이 저장할 수 있다", async () => {
    today = () => jsonResponse({ success: true, data: todayView({ rows: [row("cN", "파하", { reason: "promise", policies: [] })] }) });
    await draw();
    expect(textOf(panel()!)).toContain("오늘 안내할 정책이 없습니다. 고객에게 상황을 알려 주세요.");
    expect(saveButton().props.disabled).toBe(false);
    save = okSave("cN", null);
    await mounted!.click(saveButton());
    expect(posted()[0].body).toEqual({ customerKey: "cN", version: 0, reached: true, answers: [], nextContact: null });
    expect(toast()).toBe("파하 결과를 저장했습니다. 다음 연락은 다음 바퀴 첫날부터입니다.");
  });

  it("다른 사람이 먼저 저장했으면 알리고 고른 값은 두고 그 업체만 새로 읽는다", async () => {
    await draw();
    await answer("시설 개선 지원", "생각해 봄");
    save = () => jsonResponse({ success: false, error: { code: "CONFLICT", message: "다른 사람이 먼저 저장했습니다. 새로고침한 뒤 다시 확인해 주세요." } }, 409);
    today = () => jsonResponse({ success: true, data: todayView({ rows: [{ ...first(), version: 5 }, second(), third()] }) });
    await mounted!.click(saveButton());
    expect(textOf(find(panel()!, (n) => n.props.role === "alert")!)).toContain("다른 사람이 먼저 저장했습니다.");
    expect(buttonsWith(group("시설 개선 지원 결과"), "생각해 봄")[0].props["aria-pressed"]).toBe(true);
    expect(calls("today")).toHaveLength(2);
    save = okSave("cA", "2026-12-28");
    await mounted!.click(saveButton());
    expect(posted()[1].body).toMatchObject({ version: 5 });
  });

  it("업무 현황에 넣지 못한 정책은 저장 뒤에도 계속 알린다", async () => {
    await draw();
    await answer("시설 개선 지원", "신청하기로 함");
    save = okSave("cA", "2026-12-28", ["b1"]);
    await mounted!.click(saveButton());
    const notice = "통화 결과는 저장했습니다. 업무 현황에는 추가하지 못했습니다: 시설 개선 지원";
    expect(textOf(root())).toContain(notice);
    expect(textOf(root())).toContain("「업무 현황에 추가」");
    await mounted!.click(listRow("마바테크"));
    expect(textOf(root())).toContain(notice);
  });

  it("두 번 눌러도 한 번만 보내고, 저장 중에 업체를 바꿔도 결과는 원래 업체에 붙는다", async () => {
    await draw();
    const wait = deferred();
    save = () => wait.promise;
    await answer("시설 개선 지원", "생각해 봄");
    const pressed = saveButton();
    await mounted!.click(pressed);
    await mounted!.click(pressed);
    expect(posted()).toHaveLength(1);
    expect(saveButton().props.disabled).toBe(true);
    await mounted!.click(listRow("마바테크"));
    expect(saveButton().props.disabled).toBe(true);
    await answer("운전 자금", "생각해 봄");
    expect(saveButton().props.disabled).toBe(false);
    await mounted!.act(() => wait.resolve(okSave("cA", "2026-12-28")()));
    expect(panelName()).toBe("마바테크");
    expect(buttonsWith(group("운전 자금 결과"), "생각해 봄")[0].props["aria-pressed"]).toBe(true);
    expect(textOf(listRow("가나상사"))).toContain("다음 연락 12월 28일 (월)");
    expect(textOf(listRow("마바테크"))).not.toContain("다음 연락");
  });
});

describe("목록이 없는 날과 실패", () => {
  const only = async (over: Partial<GuideTodayView>) => {
    today = () => jsonResponse({ success: true, data: todayView({ rows: [], round: null, ...over }) });
    await draw();
    return textOf(root());
  };

  it("쉬는 날·아침 전·맡은 업체 없음·오늘 몫 없음", async () => {
    expect(await only({ dayOff: true, ready: false, nextListOn: "2026-12-28" })).toContain("오늘은 쉬는 날입니다. 다음 목록은 12월 28일 (월)에 나옵니다.");
    mounted!.unmount();
    expect(await only({ ready: false })).toContain("오늘 목록은 아침 8시에 나옵니다");
    mounted!.unmount();
    expect(await only({ ready: false, owners: [] })).toContain("맡은 업체가 없습니다");
    mounted!.unmount();
    expect(await only({ round: ROUND })).toContain("오늘 안내할 고객사가 없습니다");
    expect(button("이번 바퀴 전체 보기")?.tag).toBe("button");
    expect(section("업체 목록")).toBeUndefined();
  });

  it("읽지 못하면 알리고 「다시 읽기」로 다시 부른다", async () => {
    today = () => jsonResponse({ success: false, error: { code: "X", message: "목록을 읽지 못했습니다." } }, 500);
    await draw();
    expect(textOf(find(root(), (n) => n.props.role === "alert")!)).toContain("목록을 읽지 못했습니다.");
    today = () => jsonResponse({ success: true, data: todayView() });
    await mounted!.click(button("다시 읽기"));
    expect(panelName()).toBe("가나상사");
  });

  it("모두 마치면 다음 목록 날을 알리고 「이번 바퀴 전체 보기」로 바퀴 표를 연다", async () => {
    today = () => jsonResponse({ success: true, data: todayView({ rows: [{ ...first(), handledToday: true }] }) });
    await draw();
    expect(textOf(root())).toContain("오늘 안내를 모두 마쳤습니다");
    expect(textOf(root())).toContain("다음 목록은 12월 24일 (목) 아침에 나옵니다.");
    await mounted!.click(button("이번 바퀴 전체 보기"));
    expect(browser.location.search).toBe("?view=round");
    const table = byTag(root(), "table")[0];
    expect(byTag(table, "th").map((n) => textOf(n))).toEqual(["업체", "상태", "마지막 안내", "안내한 정책", "다음 연락일"]);
    expect(byTag(table, "tr")).toHaveLength(4);
    await press("상태로 거르기", "끝 1");
    expect(byTag(byTag(root(), "tbody")[0], "tr").map((n) => textOf(n))).toEqual(["사아물산끝12월 15일-다음 바퀴"]);
  });
});

describe("담당자별", () => {
  it("관리자만 단추가 있고, 「오늘 목록 보기」는 전체 범위·그 담당으로 오늘 목록을 읽는다", async () => {
    await draw();
    expect(buttonsWith(group("오늘 안내 보기"), "담당자별 (관리자만)")).toHaveLength(0);
    mounted!.unmount();
    fetchMock.mockClear();
    await draw({ scopeToggle: true });
    await press("오늘 안내 보기", "담당자별 (관리자만)");
    expect(calls("owners")[0].searchParams.get("scope")).toBe("all");
    expect(textOf(root())).toContain("담당자가 없는 업체가 1곳 있습니다");
    const cells = findAll(byTag(root(), "tbody")[0], (n) => n.tag === "td").map((n) => textOf(n));
    expect(cells.slice(0, 5)).toEqual(["김하나", "80", "5", "2", "4"]);
    await mounted!.click(button("오늘 목록 보기"));
    const last = calls("today").at(-1)!;
    expect(last.searchParams.get("scope")).toBe("all");
    expect(last.searchParams.get("owner")).toBe("김하나");
    expect(browser.location.search).toBe("?scope=all");
    expect(panelName()).toBe("가나상사");
  });
});
