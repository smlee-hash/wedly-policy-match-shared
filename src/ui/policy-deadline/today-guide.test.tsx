// 「오늘 연락할 고객사」 화면(NO.1061) — 목록 → 상세 → 통화 결과 저장, 저장 충돌·업무 현황 실패·두 번 누름·쉬는 날·담당자별.
// 화면(PolicyCompaniesScreen)째 그려 서버 흉내(fetch)만 두고, 보내는 몸과 화면에 남는 글자를 본다.
import { Checkbox, Toast } from "@wedly/ui-shared/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuidePolicyView, GuideRoundListView, GuideTodayRow, GuideTodayView } from "../../serve/policy-deadline/guide-types";
import CustomSelect from "../CustomSelect";
import AnnouncementBoard from "./AnnouncementBoard";
import ContactsBoard from "./ContactsBoard";
import { DeadlineToast } from "./DeadlineBits";
import { GuideDone } from "./GuideResultForm";
import PolicyCompaniesScreen, { type PolicyCompaniesScreenProps } from "./PolicyCompaniesScreen";
import { DEADLINE_ENDPOINTS, DEADLINE_GUIDE_ENDPOINT } from "./endpoints";
import {
  ACTION_COPY, BOARD_COPY, CARDS_COPY, COMMON_COPY, DATE_COPY, DOCS_COPY, LIST_COPY, OWNERS_COPY, PANEL_COPY, PROGRESS_COPY, RESULT_COPY, ROUND_COPY, STEP_COPY, TASK_COPY, WE_APPLIED_HINT, WHY_COPY,
} from "./guide-copy";
import { deadlineText } from "./guide-view";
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
  amountText: "최대 1,000만 원", supportType: "cashFree", tier: "mid", state: "new", stage: null, decision: null, version: 0, docs: null, applying: false, retry: null, ...over,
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
const second = () => row("cB", "다라산업", { reason: "turn", policies: [policy("b3", "판로 개척 지원", { applyEnd: "2026-12-29", dDay: 6 })] });
const third = () => row("cC", "마바테크", { phone: null, version: 4, policies: [policy("b4", "운전 자금", { category: "정책자금", supportType: null })] });

const todayView = (over: Partial<GuideTodayView> = {}): GuideTodayView => ({
  dateKey: "2026-12-23", dayOff: false, ready: true, nextListOn: "2026-12-24", owners: ["김하나"], offDays: [],
  rows: [first(), second(), third()], round: ROUND, ...over,
});

let roundList: GuideRoundListView;
const ROUND_LIST: GuideRoundListView = {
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
  roundList = ROUND_LIST;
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
const panel = () => find(root(), (n) => n.tag === "section" && String(n.props["aria-label"]).endsWith(" 연락"));
const panelName = () => String(panel()?.props["aria-label"]).replace(/ 연락$/, "");
const listRow = (name: string) => byTag(section(LIST_COPY.label)!, "button").find((b) => textOf(b).includes(name))!;
/** 오늘 진행 수는 목록 머리에 있다. */
const progress = () => textOf(section(LIST_COPY.label)!);
/** 작업판의 단계 막대 — 1 통화로 알려 주기 · 2 고객에게 받기 · 3 직접 준비하기 · 4 고객 답 남기기. */
const steps = () => byTag(find(root(), (n) => n.tag === "ol" && n.props["aria-label"] === STEP_COPY.label)!, "button");
const goStep = (step: 1 | 2 | 3 | 4) => mounted!.click(steps()[step - 1]);
const column = (label: string) => find(panel()!, (n) => n.tag === "section" && n.props["aria-label"] === label);
const opened = () => findAll(root(), (n) => n.props["data-guide-open"] !== undefined);
const group = (label: string) => find(root(), (n) => n.props.role === "group" && n.props["aria-label"] === label)!;
const press = (label: string, text: string) => mounted!.click(buttonsWith(group(label), text)[0]);
const answer = (title: string, text: string) => press(RESULT_COPY.answerLabel(title), text);
const policyCard = (title: string) => byTag(group("알려 줄 정책"), "button").find((b) => textOf(b).includes(title))!;
const button = (text: string) => buttonsWith(root(), text)[0];
const saveButton = () => button(RESULT_COPY.save);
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
  it("내일 신청이 끝나는 고객사가 맨 위에 열리고, 목록 줄에 적힌 정책이 그대로 먼저 열린다", async () => {
    const closing = row("cU", "차카정밀", {
      policies: [policy("u1", "인력 채용 지원"), policy("u2", "시설 개선 지원", { applyEnd: "2026-12-24", dDay: 1 })],
    });
    today = () => jsonResponse({ success: true, data: todayView({ rows: [first(), second(), closing] }) });
    await draw();
    const list = textOf(section(LIST_COPY.label)!);
    expect(list.indexOf(LIST_COPY.groups.urgent)).toBeLessThan(list.indexOf(LIST_COPY.groups.promise));
    expect(panelName()).toBe("차카정밀");
    expect(textOf(panel()!)).toContain(TASK_COPY.closing(false));
    expect(textOf(listRow("차카정밀"))).toContain("시설 개선 지원");
    expect(byTag(group("알려 줄 정책"), "button").map((b) => [textOf(b).includes("시설 개선 지원"), b.props["aria-pressed"]])).toEqual([[true, true], [false, false]]);
    expect(textOf(panel()!)).toContain(CARDS_COPY.chooseSoon);
    expect(calls("brief").map((u) => u.searchParams.get("bucket"))).toEqual(["u2"]);

    // 휴대폰에서는 목록만 보일 때 어느 줄도 고른 것처럼 칠하지 않는다.
    expect(String(listRow("차카정밀").props.className)).toContain("min-[861px]:bg-wedly-bg-page");
    expect(String(listRow("차카정밀").props.className).split(" ")).not.toContain("bg-wedly-bg-page");
  });

  it("까닭별 묶음과 목록 머리의 진행 수를 보이고 첫 고객사를 연다. 고객사를 누르면 상세가 바뀐다", async () => {
    await draw();
    const list = textOf(section(LIST_COPY.label)!);
    expect(list).toContain(LIST_COPY.groups.promise);
    expect(list.indexOf(LIST_COPY.groups.promise)).toBeLessThan(list.indexOf(LIST_COPY.groups.turn));
    expect(progress()).toContain(LIST_COPY.head);
    expect(progress()).toContain(PROGRESS_COPY.count(3, 0));
    expect(progress()).toContain(LIST_COPY.guide("12월 23일 (수)"));
    expect(panelName()).toBe("가나상사");
    expect(textOf(panel()!)).toContain(TASK_COPY.promise);
    expect(textOf(panel()!)).toContain(WHY_COPY.hold("12월 4일"));
    expect(listRow("가나상사").props["aria-current"]).toBe("true");
    expect(steps().map((n) => n.props["aria-current"])).toEqual(["step", undefined, undefined, undefined]);
    expect(calls("today")).toHaveLength(1);
    expect(calls("today")[0].searchParams.has("scope")).toBe(false);
    expect(calls("brief").map((u) => [u.searchParams.get("customerKey"), u.searchParams.get("bucket")])).toEqual([["cA", "b1"]]);
    const origin = find(panel()!, (n) => n.tag === "a" && textOf(n).includes("공고 원문 열기"))!;
    expect(origin.props).toMatchObject({ href: "https://example.test/b1", target: "_blank", rel: "noopener noreferrer" });
    expect(find(panel()!, (n) => n.tag === "a" && n.props.href === "tel:01012345678")?.tag).toBe("a");

    await mounted!.click(listRow("마바테크"));
    expect(panelName()).toBe("마바테크");
    expect(textOf(panel()!)).toContain(PANEL_COPY.noPhone);
    expect(find(panel()!, (n) => n.tag === "a" && String(n.props.href).startsWith("tel:"))).toBeUndefined();
    expect(listRow("마바테크").props["aria-current"]).toBe("true");
    expect(button(PANEL_COPY.back)?.tag).toBe("button");
  });

  it("긴 목록의 아래쪽 고객사를 누르면 작업판의 회사 이름 줄을 보인다 — 이미 보이면 움직이지 않게 nearest 로", async () => {
    await draw();
    const scrollIntoView = vi.fn();
    const querySelector = vi.fn((selector: string) => (selector === "[data-guide-head]" ? { scrollIntoView } : null));
    // 시험 환경에는 DOM 이 없어 작업판을 직접 넣는다.
    (panel()!.props.ref as { current: unknown }).current = { querySelector };
    await mounted!.click(listRow("마바테크"));
    expect(panelName()).toBe("마바테크");
    expect(scrollIntoView.mock.calls).toEqual([[{ block: "nearest" }]]);
    expect(textOf(find(panel()!, (n) => n.props["data-guide-head"] !== undefined)!)).toContain("마바테크");
  });

  it("휴대폰용 표시 — 고객사를 누르면 data-guide-open 이 붙고 「오늘 목록으로」를 누르면 없어진다", async () => {
    await draw();
    expect(opened()).toHaveLength(0);
    await mounted!.click(listRow("마바테크"));
    expect(opened()).toHaveLength(1);
    await mounted!.click(button(PANEL_COPY.back));
    expect(opened()).toHaveLength(0);
  });

  it("정책을 바꾸면 그 정책의 공고 내용과 서류를 읽고, 받을 서류를 복사한다. 고객사 열기를 넘긴다", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const onOpenCompany = vi.fn();
    await draw({ onOpenCompany });
    expect(policyCard("시설 개선 지원").props["aria-pressed"]).toBe(true);
    await mounted!.click(policyCard("인력 채용 지원"));
    expect(policyCard("인력 채용 지원").props["aria-pressed"]).toBe(true);
    expect(textOf(panel()!)).toContain("b2 지원 내용");
    expect(textOf(panel()!)).not.toContain("b1 지원 내용");
    // 통화에서 물을 말은 통화 단계에 한 번만 나온다.
    expect(textOf(panel()!).split("최근 매출이 줄었는지")).toHaveLength(2);
    // 자료 상태마다 제 단계에 온다 — 받을 것은 고객 쪽, 확인·작성은 내 쪽, 가진 것은 접힌 한 줄. 남은 수는 단계 막대에 있다.
    expect(textOf(steps()[1])).toContain(STEP_COPY.left[2](1));
    expect(textOf(steps()[2])).toContain(STEP_COPY.left[3](2));
    await goStep(2);
    const client = textOf(column(ACTION_COPY.clientColumn)!);
    expect(client).toContain("국세 완납증명서");
    expect(client).not.toContain("재무제표");
    expect(column(ACTION_COPY.consultantColumn)).toBeUndefined();
    expect(button(ACTION_COPY.have(1))?.props["aria-expanded"]).toBe(false);
    await mounted!.click(button(DOCS_COPY.copy));
    const copied = String((writeText.mock.calls[0] as unknown[])[0]);
    expect(copied).toContain("국세 완납증명서");
    expect(copied).toContain("재무제표");
    expect(copied).not.toContain("사업자등록증");
    await goStep(3);
    const consultant = textOf(column(ACTION_COPY.consultantColumn)!);
    for (const line of ["재무제표", "사업계획서"]) expect(consultant).toContain(line);
    expect(consultant).not.toContain("국세 완납증명서");
    expect(column(ACTION_COPY.clientColumn)).toBeUndefined();
    await mounted!.click(button(PANEL_COPY.detail));
    expect(onOpenCompany).toHaveBeenCalledWith({ customerKey: "cA", companyName: "가나상사" });
  });
});

describe("단계 막대", () => {
  it("남은 것이 없는 단계는 「모두 준비됨」을 보이고, 「다음」 단추는 다음 단계를 연다", async () => {
    const base = briefOf("b1", "cA");
    const done = {
      ...base,
      company: { ...base.company, items: base.company.items.map((item) => (item.state === "need" ? { ...item, mark: "ready" as const, done: true } : item)) },
    };
    const basic = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input: string, init?: RequestInit) =>
      String(input).includes("view=brief") ? Promise.resolve(jsonResponse({ success: true, data: done })) : basic(input, init),
    );
    await draw();
    expect(textOf(steps()[1])).toContain(STEP_COPY.done);
    expect(textOf(steps()[2])).toContain(STEP_COPY.left[3](2));
    await mounted!.click(button(STEP_COPY.next(STEP_COPY.names[2])));
    expect(steps()[1].props["aria-current"]).toBe("step");
    expect(textOf(column(ACTION_COPY.clientColumn)!)).toContain("국세 완납증명서");
  });

  it("맞춤 할 일을 만드는 동안에는 남은 서류가 없어도 「모두 준비됨」이라 하지 않는다", async () => {
    const base = briefOf("b1", "cA");
    const items = base.company.items.map((item) => ({ ...item, mark: "ready" as const, done: true }));
    let state = "making";
    const basic = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input: string, init?: RequestInit) =>
      String(input).includes("view=brief")
        ? Promise.resolve(jsonResponse({ success: true, data: { ...base, company: { ...base.company, items }, plan: { state, client: [], consultant: [], writtenAt: null } } }))
        : basic(input, init),
    );
    await draw();
    expect(steps().slice(1, 3).map((n) => textOf(n).includes(STEP_COPY.done))).toEqual([false, false]);
    mounted!.unmount();
    state = "none";
    await draw();
    expect(steps().slice(1, 3).map((n) => textOf(n).includes(STEP_COPY.done))).toEqual([true, true]);
  });

  it("②③ 단계에서는 고른 정책 한 줄만 보이고, 「다른 정책 N건」을 펴서 고르면 접히며 초점이 그 단추로 돌아온다", async () => {
    await draw();
    const picker = () => find(root(), (n) => n.props.role === "group" && n.props["aria-label"] === CARDS_COPY.label);
    const toggle = () => button(CARDS_COPY.others(1));
    const headLine = () => textOf(find(root(), (n) => n.tag === "div" && (n.kids as unknown[]).includes(toggle()))!);
    // ① 통화 단계에서는 목록이 펴져 있고 펴는 단추가 없다.
    expect(picker()?.tag).toBe("div");
    expect(toggle()).toBeUndefined();
    await goStep(2);
    expect(picker()).toBeUndefined();
    expect(toggle().props["aria-expanded"]).toBe(false);
    expect(headLine()).toContain("시설 개선 지원");
    const focus = vi.fn();
    (toggle().props.ref as { current: unknown }).current = { focus };
    // 펴고 그냥 접으면 초점을 옮기지 않는다.
    await mounted!.click(toggle());
    expect(toggle().props["aria-expanded"]).toBe(true);
    await mounted!.click(toggle());
    expect(focus).not.toHaveBeenCalled();
    await mounted!.click(toggle());
    await mounted!.click(policyCard("인력 채용 지원"));
    expect(toggle().props["aria-expanded"]).toBe(false);
    expect(picker()).toBeUndefined();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(headLine()).toContain("인력 채용 지원");
    expect(headLine()).not.toContain("시설 개선 지원");
  });
});

describe("통화 결과 저장", () => {
  it("고른 답을 판 번호와 함께 보내고, 진행 수·목록을 바로 바꾸고 다음 고객사를 연다", async () => {
    await draw();
    await goStep(4);
    expect(saveButton().props.disabled).toBe(true);
    expect(textOf(panel()!)).toContain(RESULT_COPY.datePending);
    await answer("시설 개선 지원", "신청하기로 함");
    expect(textOf(panel()!)).toContain(`${RESULT_COPY.willAdd}${RESULT_COPY.askCount(2)}`);
    expect(textOf(panel()!)).not.toContain(WE_APPLIED_HINT);
    await answer("인력 채용 지원", "신청 안 함");
    expect(textOf(panel()!)).toContain(WE_APPLIED_HINT);
    expect(saveButton().props.disabled).toBe(true);
    await press(RESULT_COPY.reasonLabel("인력 채용 지원"), "자격이 안 됨");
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
    expect(toast()).toBe(BOARD_COPY.saved("가나상사", "12월 29일 (화)"));
    expect(progress()).toContain(PROGRESS_COPY.count(3, 1));
    expect(textOf(listRow("가나상사"))).toContain(LIST_COPY.done);
    expect(textOf(listRow("가나상사"))).toContain("12월 29일 (화)에 다시 연락");
    expect(panelName()).toBe("다라산업");
    expect(calls("today")).toHaveLength(1);
    await mounted!.click(listRow("가나상사"));
    expect(textOf(panel()!)).toContain(RESULT_COPY.doneTitle);
    expect(saveButton()).toBeUndefined();
  });

  it("정책마다 신청 마감을 적고, 다음 연락일이 마감에 닿으면 그 정책에 오늘 할 일을 알린다", async () => {
    await draw();
    await goStep(4);
    const count = (text: string) => textOf(panel()!).split(text).length - 1;
    // 지난번에 답을 미룬 정책에는 그 상태를 적어, 무엇을 다시 물어야 하는지 바로 보인다.
    expect(count(CARDS_COPY.waiting)).toBe(1);
    expect(count(RESULT_COPY.closeOn(deadlineText("2027-01-09", 17)))).toBe(2);
    // 답을 고르면 날짜 칸이 규칙대로 다시 잡혀, 날짜는 답을 고른 뒤에 바꾼다.
    const toDeadline = () => mounted!.act(() => (dateInput().props.onChange as (e: unknown) => void)({ target: { value: "2027-01-09" } }));
    const warned = () => [count(RESULT_COPY.close.ask), count(RESULT_COPY.close.go)];
    await answer("시설 개선 지원", "생각해 봄");
    expect(warned()).toEqual([0, 0]);
    await toDeadline();
    expect(warned()).toEqual([2, 0]);
    await answer("인력 채용 지원", "신청하기로 함");
    await toDeadline();
    expect(warned()).toEqual([1, 1]);
    await answer("시설 개선 지원", "신청 안 함");
    await toDeadline();
    expect(warned()).toEqual([0, 1]);
  });

  it("다시 도전한 정책은 정책 고르기와 「결과 남기기」에서 「신청하기로 함」이 아니라 「다시 도전하기로 함」으로 적는다", async () => {
    const retried = policy("b1", "시설 개선 지원", { state: "follow", decision: "go", applying: true, retry: { reason: "서류 보완", by: "김하나" } });
    today = () => jsonResponse({ success: true, data: todayView({ rows: [row("cA", "가나상사", { reason: "promise", policies: [retried, policy("b2", "인력 채용 지원")] })] }) });
    await draw();
    // 답 고르기 단추의 「신청하기로 함」은 단추라 세지 않는다 — 정책 이름 옆 표시만 본다.
    const marks = () => [CARDS_COPY.retry, CARDS_COPY.applying].map((text) => findAll(panel()!, (n) => n.tag === "span" && textOf(n) === text).length);
    expect(marks()).toEqual([1, 0]);
    await goStep(4);
    expect(marks()).toEqual([1, 0]);
  });

  it("오늘 끝낸 고객사의 「다음 고객사」 단추는 끝낸 곳을 건너뛰고 아직 안 끝난 곳을 연다", async () => {
    today = () => jsonResponse({ success: true, data: todayView({ rows: [{ ...first(), handledToday: true }, { ...second(), handledToday: true }, third()] }) });
    await draw();
    await mounted!.click(listRow("가나상사"));
    expect(textOf(panel()!)).toContain(RESULT_COPY.doneTitle);
    await mounted!.click(button(RESULT_COPY.nextCompany));
    expect(panelName()).toBe("마바테크");
  });

  it("갈 곳이 없으면 「다음 고객사」 단추를 그리지 않는다", async () => {
    mounted = mountTree(<GuideDone row={{ ...first(), handledToday: true }} dateKey="2026-12-23" onReopen={() => {}} />);
    await mounted.settle();
    expect(textOf(root())).toContain(RESULT_COPY.doneTitle);
    expect(buttonsWith(root(), RESULT_COPY.nextCompany)).toHaveLength(0);
  });

  it("날짜를 직접 바꾸면 그 날짜를 보낸다", async () => {
    await draw();
    await goStep(4);
    await answer("시설 개선 지원", "생각해 봄");
    await mounted!.act(() => (dateInput().props.onChange as (e: unknown) => void)({ target: { value: "2026-12-30" } }));
    await mounted!.click(saveButton());
    expect(posted()[0].body).toMatchObject({ nextContact: "2026-12-30", answers: [{ bucketKey: "b1", answer: "hold", reason: null, version: 1 }] });
  });

  it("전화를 안 받으면 고른 답을 지우고 답 없이 보낸다", async () => {
    await draw();
    await mounted!.click(listRow("다라산업"));
    await goStep(4);
    await answer("판로 개척 지원", "생각해 봄");
    await mounted!.click(button(RESULT_COPY.missed));
    expect(button(RESULT_COPY.missed).props["aria-pressed"]).toBe(true);
    expect(buttonsWith(group(RESULT_COPY.answerLabel("판로 개척 지원")), "생각해 봄")[0].props["aria-pressed"]).toBe(false);
    expect(dateInput().props.value).toBe("2026-12-24");
    save = () => jsonResponse({ success: true, data: { customerKey: "cB", version: 1, progressFailed: [], state: { nextContact: "2026-12-24", lastContact: "2026-12-23", guidedOn: null, openSince: null, missed: 1 } } });
    await mounted!.click(saveButton());
    expect(posted()[0].body).toEqual({ customerKey: "cB", version: 0, reached: false, answers: [], nextContact: null });
    expect(progress()).toContain(PROGRESS_COPY.count(3, 1));
  });

  it("서버가 알려 준 평일 공휴일은 다음 연락일 계산과 날짜 칸의 첫 날에서 건너뛴다", async () => {
    today = () => jsonResponse({ success: true, data: todayView({ offDays: ["2026-12-24", "2026-12-25"] }) });
    await draw();
    await mounted!.click(listRow("다라산업"));
    await goStep(4);
    await mounted!.click(button(RESULT_COPY.missed));
    expect(dateInput().props.value).toBe("2026-12-28");
    expect(dateInput().props.min).toBe("2026-12-28");
  });

  it("안내할 정책이 없는 고객사는 단계 없이 바로 답 없이 저장할 수 있다", async () => {
    today = () => jsonResponse({ success: true, data: todayView({ rows: [row("cN", "파하", { reason: "promise", policies: [] })] }) });
    await draw();
    expect(textOf(panel()!)).toContain(PANEL_COPY.noPolicy);
    expect(find(root(), (n) => n.tag === "ol" && n.props["aria-label"] === STEP_COPY.label)).toBeUndefined();
    expect(saveButton().props.disabled).toBe(false);
    save = okSave("cN", null);
    await mounted!.click(saveButton());
    expect(posted()[0].body).toEqual({ customerKey: "cN", version: 0, reached: true, answers: [], nextContact: null });
    expect(toast()).toBe(BOARD_COPY.saved("파하", DATE_COPY.nextRound));
  });

  it("다른 사람이 먼저 저장했으면 알리고 고른 값은 두고 그 고객사만 새로 읽는다", async () => {
    await draw();
    await goStep(4);
    await answer("시설 개선 지원", "생각해 봄");
    save = () => jsonResponse({ success: false, error: { code: "CONFLICT", message: "다른 사람이 먼저 저장했습니다. 새로고침한 뒤 다시 확인해 주세요." } }, 409);
    today = () => jsonResponse({ success: true, data: todayView({ rows: [{ ...first(), version: 5 }, second(), third()] }) });
    await mounted!.click(saveButton());
    expect(textOf(find(panel()!, (n) => n.props.role === "alert")!)).toContain("다른 사람이 먼저 저장했습니다.");
    expect(buttonsWith(group(RESULT_COPY.answerLabel("시설 개선 지원")), "생각해 봄")[0].props["aria-pressed"]).toBe(true);
    expect(calls("today")).toHaveLength(2);
    save = okSave("cA", "2026-12-28");
    await mounted!.click(saveButton());
    expect(posted()[1].body).toMatchObject({ version: 5 });
  });

  it("업무 현황에 넣지 못한 정책은 저장 뒤에도 계속 알린다", async () => {
    await draw();
    await goStep(4);
    await answer("시설 개선 지원", "신청하기로 함");
    save = okSave("cA", "2026-12-28", ["b1"]);
    await mounted!.click(saveButton());
    const notice = BOARD_COPY.progressFailed("시설 개선 지원");
    expect(textOf(root())).toContain(notice);
    expect(textOf(root())).toContain("「업무 현황에 추가」");
    await mounted!.click(listRow("마바테크"));
    expect(textOf(root())).toContain(notice);
  });

  it("두 번 눌러도 한 번만 보내고, 저장 중에 고객사를 바꿔도 결과는 원래 고객사에 붙는다", async () => {
    await draw();
    await goStep(4);
    const wait = deferred();
    save = () => wait.promise;
    await answer("시설 개선 지원", "생각해 봄");
    const pressed = saveButton();
    await mounted!.click(pressed);
    await mounted!.click(pressed);
    expect(posted()).toHaveLength(1);
    expect(saveButton().props.disabled).toBe(true);
    await mounted!.click(listRow("마바테크"));
    await goStep(4);
    expect(saveButton().props.disabled).toBe(true);
    await answer("운전 자금", "생각해 봄");
    expect(saveButton().props.disabled).toBe(false);
    await mounted!.act(() => wait.resolve(okSave("cA", "2026-12-28")()));
    expect(panelName()).toBe("마바테크");
    expect(buttonsWith(group(RESULT_COPY.answerLabel("운전 자금")), "생각해 봄")[0].props["aria-pressed"]).toBe(true);
    expect(textOf(listRow("가나상사"))).toContain("12월 28일 (월)에 다시 연락");
    expect(textOf(listRow("마바테크"))).not.toContain("다시 연락");
  });
});

describe("거절된 저장", () => {
  const REFUSED = "다른 사람이 먼저 저장했습니다.";
  const refuse = () =>
    jsonResponse({ success: false, error: { code: "CONFLICT", message: `${REFUSED} 바뀐 내용을 확인한 뒤 다시 저장해 주세요.` } }, 409);
  /** 그 사이 다른 사람이 오늘 안내를 저장한 가나상사. */
  const handledFirst = () => ({
    ...first(), version: 5, handledToday: true,
    state: { ...first().state, nextContact: "2026-12-30", lastContact: "2026-12-23", guidedOn: "2026-12-23" },
  });
  const listOf = (rows: GuideTodayRow[]) => () => jsonResponse({ success: true, data: todayView({ rows }) });
  const alerts = (node: HostNode) => findAll(node, (n) => n.props.role === "alert").map((n) => textOf(n));
  /** 가나상사에 답을 고르고 저장한다 — 서버는 거절하고, 다시 읽으면 `rows` 가 나온다. */
  const refused = async (rows: GuideTodayRow[]) => {
    await goStep(4);
    await answer("시설 개선 지원", "생각해 봄");
    save = refuse;
    today = listOf(rows);
    await mounted!.click(saveButton());
  };
  /** 저장이 끝나기 전에 다른 고객사로 옮긴 뒤 거절된다. */
  const refusedAway = async (rows: GuideTodayRow[]) => {
    await draw();
    await goStep(4);
    await answer("시설 개선 지원", "생각해 봄");
    const wait = deferred();
    save = () => wait.promise;
    await mounted!.click(saveButton());
    await mounted!.click(listRow("마바테크"));
    today = listOf(rows);
    await mounted!.act(() => wait.resolve(refuse()));
    expect(panelName()).toBe("마바테크");
  };

  it("그 고객사를 다른 사람이 이미 마쳤으면 마쳤다는 글만 두지 않고 거절됐다고 알리며, 고른 답으로 다시 저장할 수 있다", async () => {
    await draw();
    await refused([handledFirst(), second(), third()]);
    expect(panelName()).toBe("가나상사");
    expect(textOf(panel()!)).toContain(RESULT_COPY.doneTitle);
    expect(alerts(panel()!)).toHaveLength(1);
    expect(alerts(panel()!)[0]).toContain(REFUSED);
    // 다른 단계로 가도 남는다.
    await goStep(1);
    expect(alerts(panel()!)[0]).toContain(REFUSED);
    await goStep(4);
    await mounted!.click(button(RESULT_COPY.again));
    expect(alerts(panel()!)).toHaveLength(1);
    expect(buttonsWith(group(RESULT_COPY.answerLabel("시설 개선 지원")), "생각해 봄")[0].props["aria-pressed"]).toBe(true);
    save = okSave("cA", "2026-12-28");
    await mounted!.click(saveButton());
    expect(posted()[1].body).toMatchObject({ customerKey: "cA", version: 5, answers: [{ bucketKey: "b1", answer: "hold" }] });
    expect(textOf(root())).not.toContain(REFUSED);
  });

  it("마지막 한 곳이 거절되면 알림을 닫기 전에는 「모두 마쳤다」로 넘어가지 않는다", async () => {
    today = listOf([first()]);
    await draw();
    await refused([handledFirst()]);
    expect(textOf(root())).not.toContain(BOARD_COPY.allDone);
    expect(alerts(panel()!)[0]).toContain(REFUSED);
    // 다른 사람이 저장한 결과를 그대로 두려면 알림을 닫는다.
    await mounted!.click(button(COMMON_COPY.close));
    expect(textOf(root())).toContain(BOARD_COPY.allDone);
  });

  it("다른 고객사로 옮긴 뒤 거절되면 어느 고객사인지 위에 알리고, 단추로 그 고객사를 연다", async () => {
    await refusedAway([{ ...first(), version: 5 }, second(), third()]);
    expect(alerts(panel()!)).toEqual([]);
    expect(alerts(root())).toHaveLength(1);
    expect(alerts(root())[0]).toContain("가나상사");
    expect(alerts(root())[0]).toContain(REFUSED);
    await mounted!.click(button(BOARD_COPY.openFailed));
    expect(panelName()).toBe("가나상사");
    expect(button(BOARD_COPY.openFailed)).toBeUndefined();
    expect(alerts(panel()!)[0]).toContain(REFUSED);
    // 보고 나서 다른 고객사를 열면 치운다.
    await mounted!.click(listRow("마바테크"));
    expect(alerts(root())).toEqual([]);
  });

  const tabs = () => findAll(root(), (n) => n.props.role === "tab");
  /** 다른 탭에 갔다가 돌아온다. */
  const awayAndBack = async () => {
    const home = tabs().findIndex((n) => n.props["aria-selected"] === true);
    await mounted!.click(tabs()[home === 0 ? 1 : 0]);
    expect(panel()).toBeUndefined();
    expect(alerts(root())).toEqual([]);
    await mounted!.click(tabs()[home]);
  };
  const held = () => buttonsWith(group(RESULT_COPY.answerLabel("시설 개선 지원")), "생각해 봄")[0].props["aria-pressed"];

  it("다른 보기와 다른 탭에 다녀와도 알림과 고른 답이 남는다", async () => {
    await refusedAway([handledFirst(), second(), third()]);
    await press(BOARD_COPY.viewsLabel, BOARD_COPY.views.round);
    expect(alerts(root())[0]).toContain(REFUSED);
    await awayAndBack();
    expect(alerts(root())[0]).toContain("가나상사");
    await mounted!.click(button(BOARD_COPY.openFailed));
    expect(browser.location.search).toBe("");
    expect(panelName()).toBe("가나상사");
    expect(alerts(panel()!)[0]).toContain(REFUSED);
    await mounted!.click(button(RESULT_COPY.again));
    expect(held()).toBe(true);
  });

  it("저장하지 않은 답을 둔 채 다른 탭에 다녀와도 그 답이 남는다", async () => {
    await draw();
    await goStep(4);
    await answer("시설 개선 지원", "생각해 봄");
    await awayAndBack();
    await goStep(4);
    expect(held()).toBe(true);
  });

  it("저장하는 사이 다른 탭에 다녀와도 두 번 보내지 않고, 저장이 끝나면 목록을 다시 읽는다", async () => {
    await draw();
    await goStep(4);
    await answer("시설 개선 지원", "생각해 봄");
    const wait = deferred();
    save = () => wait.promise;
    await mounted!.click(saveButton());
    await awayAndBack();
    await goStep(4);
    expect(saveButton().props.disabled).toBe(true);
    await mounted!.click(saveButton());
    expect(posted()).toHaveLength(1);
    const reads = calls("today").length;
    today = listOf([handledFirst(), second(), third()]);
    await mounted!.act(() => wait.resolve(okSave("cA", "2026-12-30")()));
    expect(calls("today")).toHaveLength(reads + 1);
    expect(textOf(listRow("가나상사"))).toContain(LIST_COPY.nextContact("12월 30일 (수)"));
  });

  it("저장하는 사이에는 답을 고칠 수 없고, 거절되면 다시 고칠 수 있다", async () => {
    await draw();
    await goStep(4);
    await answer("시설 개선 지원", "생각해 봄");
    const form = () => find(panel()!, (n) => n.tag === "fieldset")!;
    expect(form().props.disabled).toBe(false);
    const wait = deferred();
    save = () => wait.promise;
    await mounted!.click(saveButton());
    expect(form().props.disabled).toBe(true);
    await mounted!.click(button(RESULT_COPY.missed));
    expect(held()).toBe(true);
    today = listOf([{ ...first(), version: 5 }, second(), third()]);
    await mounted!.act(() => wait.resolve(refuse()));
    expect(form().props.disabled).toBe(false);
    await mounted!.click(button(RESULT_COPY.missed));
    expect(held()).toBe(false);
  });

  it("휴대폰에서 연 고객사가 목록에서 빠지고 남은 곳이 없으면 탭 줄을 다시 보인다", async () => {
    today = listOf([first()]);
    await draw();
    await mounted!.click(listRow("가나상사"));
    expect(opened()).toHaveLength(1);
    await refused([]);
    expect(textOf(root())).toContain(BOARD_COPY.nothing);
    expect(opened()).toHaveLength(0);
  });

  it("새 목록에서 빠진 고객사면 열 수 없으므로 닫기만 준다", async () => {
    await refusedAway([second(), third()]);
    expect(alerts(root())[0]).toContain("가나상사");
    expect(button(BOARD_COPY.openFailed)).toBeUndefined();
    await mounted!.click(button(COMMON_COPY.close));
    expect(alerts(root())).toEqual([]);
  });
});

describe("저장할 권한이 없는 사람", () => {
  const missed = () => row("cM", "미정상사", { handledToday: true, version: 3, state: { nextContact: "2026-12-24", lastContact: "2026-12-23", guidedOn: null, openSince: null, missed: 1 } });

  it("통화 결과·서류 표시를 누르는 단추가 없고 까닭을 말한다. 내용은 그대로 보인다", async () => {
    await draw({ canProgress: false });
    await goStep(2);
    expect(textOf(panel()!)).toContain("국세 완납증명서");
    expect(findAll(panel()!, (n) => n.props.role === "group" && String(n.props["aria-label"]).endsWith("준비 표시"))).toHaveLength(0);
    await goStep(4);
    expect(textOf(panel()!)).toContain(RESULT_COPY.locked);
    expect(saveButton()).toBeUndefined();
    expect(button(RESULT_COPY.missed)).toBeUndefined();
    expect(group(RESULT_COPY.answerLabel("시설 개선 지원"))).toBeUndefined();
  });

  it("안 받은 곳을 다시 여는 단추도 없다", async () => {
    today = () => jsonResponse({ success: true, data: todayView({ rows: [missed(), second()] }) });
    await draw({ canProgress: false });
    await mounted!.click(listRow("미정상사"));
    expect(textOf(panel()!)).toContain(RESULT_COPY.doneTitle);
    expect(button(RESULT_COPY.again)).toBeUndefined();
    mounted!.unmount();
    today = () => jsonResponse({ success: true, data: todayView({ rows: [missed()] }) });
    await draw({ canProgress: false });
    expect(textOf(root())).toContain(BOARD_COPY.allDone);
    expect(textOf(root())).not.toContain(BOARD_COPY.missedTitle);
  });
});

describe("목록이 없는 날과 실패", () => {
  it("다른 범위를 읽다 실패한 뒤 읽어 둔 범위로 돌아오면 그 실패를 남기지 않는다", async () => {
    await draw({ scopeToggle: true });
    today = () => jsonResponse({ success: false, error: { code: "X", message: "목록을 읽지 못했습니다." } }, 500);
    await press("담당", "전체");
    expect(textOf(root())).toContain("목록을 읽지 못했습니다.");
    await press("담당", "내 담당");
    expect(panelName()).toBe("가나상사");
    expect(textOf(root())).not.toContain("목록을 읽지 못했습니다.");
  });

  const only = async (over: Partial<GuideTodayView>) => {
    today = () => jsonResponse({ success: true, data: todayView({ rows: [], round: null, ...over }) });
    await draw();
    return textOf(root());
  };

  it("쉬는 날·아침 전·맡은 고객사 없음·오늘 차례 없음", async () => {
    expect(await only({ dayOff: true, ready: false, nextListOn: "2026-12-28" })).toContain(BOARD_COPY.dayOff("12월 28일 (월)"));
    mounted!.unmount();
    expect(await only({ ready: false })).toContain(BOARD_COPY.notYet);
    mounted!.unmount();
    expect(await only({ ready: false, owners: [] })).toContain(BOARD_COPY.noCompanies);
    mounted!.unmount();
    expect(await only({ round: ROUND })).toContain(BOARD_COPY.nothing);
    expect(button(BOARD_COPY.toRound)?.tag).toBe("button");
    expect(section(LIST_COPY.label)).toBeUndefined();
  });

  it("「전체 연락 현황」도 맡은 고객사가 없으면 쉬는 날 안내 대신 그 사실을 알린다", async () => {
    roundList = { ...ROUND_LIST, round: null, rows: [] };
    await draw({}, "?view=round");
    expect(textOf(root())).toContain(ROUND_COPY.empty);
    mounted!.unmount();
    roundList = { ...roundList, owners: [] };
    await draw({}, "?view=round");
    expect(textOf(root())).toContain(BOARD_COPY.noCompanies);
    expect(textOf(root())).not.toContain(ROUND_COPY.empty);
  });

  it("읽지 못하면 알리고 「다시 읽기」로 다시 부른다", async () => {
    today = () => jsonResponse({ success: false, error: { code: "X", message: "목록을 읽지 못했습니다." } }, 500);
    await draw();
    expect(textOf(find(root(), (n) => n.props.role === "alert")!)).toContain("목록을 읽지 못했습니다.");
    today = () => jsonResponse({ success: true, data: todayView() });
    await mounted!.click(button("다시 읽기"));
    expect(panelName()).toBe("가나상사");
  });

  it("모두 마치면 다음 목록 날을 알리고 「전체 연락 현황 보기」로 진행 한 줄(남은 곳 = 전체 − 끝)과 전체 표를 연다", async () => {
    today = () => jsonResponse({ success: true, data: todayView({ rows: [{ ...first(), handledToday: true }] }) });
    await draw();
    expect(textOf(root())).toContain(BOARD_COPY.allDone);
    expect(textOf(root())).toContain(BOARD_COPY.allDoneNote("12월 24일 (목)"));
    await mounted!.click(button(BOARD_COPY.toRound));
    expect(browser.location.search).toBe("?view=round");
    expect(textOf(root())).toContain(PROGRESS_COPY.roundTitle);
    expect(textOf(root())).toContain(PROGRESS_COPY.range("12월 10일", "1월 8일"));
    expect(textOf(root())).toContain(PROGRESS_COPY.roundCount(79, 36));
    expect(textOf(root())).toContain(PROGRESS_COPY.waiting(43, "1월 8일"));
    const table = byTag(root(), "table")[0];
    expect(byTag(table, "th").map((n) => textOf(n))).toEqual([...ROUND_COPY.heads]);
    expect(byTag(table, "tr")).toHaveLength(4);
    await press(ROUND_COPY.filterLabel, ROUND_COPY.filterCount(ROUND_COPY.status.done, 1));
    const cells = byTag(byTag(root(), "tbody")[0], "tr").map((tr) => byTag(tr, "td").map((n) => textOf(n)));
    // 좁은 화면에서만 보이는 칸 이름이 값 앞에 함께 있다.
    expect(cells).toEqual([["사아물산", "끝", "마지막 연락12월 15일", "알려 준 정책-", "다음 연락일다음 연락 주기(약 4주 뒤)"]]);
  });
});

describe("담당자별", () => {
  it("관리자만 단추가 있고, 「오늘 목록 보기」는 전체 범위·그 담당으로 오늘 목록을 읽는다", async () => {
    await draw();
    expect(buttonsWith(group(BOARD_COPY.viewsLabel), BOARD_COPY.views.owners)).toHaveLength(0);
    mounted!.unmount();
    fetchMock.mockClear();
    await draw({ scopeToggle: true });
    await press(BOARD_COPY.viewsLabel, BOARD_COPY.views.owners);
    expect(calls("owners")[0].searchParams.get("scope")).toBe("all");
    expect(textOf(root())).toContain(OWNERS_COPY.unassigned(1));
    const cells = findAll(byTag(root(), "tbody")[0], (n) => n.tag === "td").map((n) => textOf(n));
    const { heads } = OWNERS_COPY;
    expect(cells.slice(0, 5)).toEqual(["김하나", `${heads.companies}80`, `${heads.today}5`, `${heads.handled}2`, `${heads.late}4`]);
    await mounted!.click(button(OWNERS_COPY.open));
    const last = calls("today").at(-1)!;
    expect(last.searchParams.get("scope")).toBe("all");
    expect(last.searchParams.get("owner")).toBe("김하나");
    expect(browser.location.search).toBe("?scope=all");
    expect(panelName()).toBe("가나상사");
  });
});
