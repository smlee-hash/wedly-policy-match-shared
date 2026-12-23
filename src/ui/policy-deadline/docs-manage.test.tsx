// 「서류 준비 관리」(NO.1061) — 표시 단추·서류 마감 줄·「서류 챙기기」 묶음·「서류 준비」 보기·저장 순서·다시 입력.
// 서버 흉내(fetch)는 표시를 저장하고 그 업체의 서류 상태를 돌려주는 작은 선반 하나다.
import { Checkbox, Toast } from "@wedly/ui-shared/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { DocsPace } from "../../serve/policy-deadline/docs-due";
import type { TrackedDoc } from "../../serve/policy-deadline/docs-status";
import type { GuideDocsInput, GuideDocsRow, GuideDocsView, GuidePolicyView, GuideTodayRow, GuideTodayView } from "../../serve/policy-deadline/guide-types";
import CustomSelect from "../CustomSelect";
import AnnouncementBoard from "./AnnouncementBoard";
import ContactsBoard from "./ContactsBoard";
import { DeadlineToast } from "./DeadlineBits";
import PolicyCompaniesScreen, { type PolicyCompaniesScreenProps } from "./PolicyCompaniesScreen";
import { DEADLINE_ENDPOINTS, DEADLINE_GUIDE_ENDPOINT } from "./endpoints";
import { buttonsWith, byTag, find, findAll, headsOf, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "./test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./test-kit")).hooks,
}));

const OPAQUE = [Checkbox, Toast, CustomSelect, DeadlineToast, AnnouncementBoard, ContactsBoard];
const ENDPOINTS = { ...DEADLINE_ENDPOINTS, guide: DEADLINE_GUIDE_ENDPOINT };
const TODAY = "2026-12-23";
const ROUND = { startedOn: "2026-12-10", endsOn: "2027-01-08", total: 79, done: 36, waiting: 37, empty: 1, late: 0, lateDays: 0 };
const SAVE_FAILED = "저장하지 못했습니다. 다시 눌러 주세요.";

// ── 서류 선반(서버 흉내) ─────────────────────────────────────────
const tracked = (docKey: string, label: string, over: Partial<TrackedDoc> = {}): TrackedDoc => ({
  docKey, label, state: "need", when: "", note: "", mark: null, counted: true, done: false, ...over,
});
const baseShelf = (): TrackedDoc[] => [
  tracked("reg", "사업자등록증", { state: "have", done: true, file: { name: "등록증.pdf", url: "/api/files/1" } }),
  tracked("tax", "국세 완납증명서"),
  tracked("fin", "재무제표", { state: "check", note: "발급일이 오래됐습니다" }),
  tracked("plan", "사업계획서", { state: "write" }),
  tracked("after", "선정 안내문", { state: "notice", counted: false }),
];

let shelf: Record<string, TrackedDoc[]>;
let dues: Record<string, string | null>;
const shelfKey = (customerKey: string, bucketKey: string) => `${customerKey}|${bucketKey}`;

function companyDocs(customerKey: string, bucketKey: string): BriefCompanyDocs {
  const items = shelf[shelfKey(customerKey, bucketKey)] ?? [];
  const counted = items.filter((item) => item.counted);
  const done = counted.filter((item) => item.done).length;
  const due = dues[shelfKey(customerKey, bucketKey)] ?? null;
  const left = counted.length - done;
  const pace: DocsPace = left === 0 ? "ready" : due === null ? "open" : due < TODAY ? "late" : "ok";
  return { customerKey, companyName: customerKey === "cA" ? "가나상사" : customerKey, files: "ok", unknownFiles: 0, items, ready: { due, pace, total: counted.length, done, left } };
}

/** 표시를 선반에 쓰고 저장 응답을 만든다. */
function writeMarks({ customerKey, bucketKey, docKeys, mark }: GuideDocsInput): Response {
  const key = shelfKey(customerKey, bucketKey);
  shelf[key] = shelf[key].map((item) => (docKeys.includes(item.docKey) ? { ...item, mark, done: item.state === "have" || mark === "ready" || mark === "skip" } : item));
  return jsonResponse({ success: true, data: { bucketKey, docs: companyDocs(customerKey, bucketKey) } });
}

// ── 오늘 목록·서류 준비 보기 ─────────────────────────────────────
const policy = (bucketKey: string, title: string, over: Partial<GuidePolicyView> = {}): GuidePolicyView => ({
  bucketKey, title, agency: "기관", category: "무상지원금", url: `https://example.test/${bucketKey}`, applyEnd: "2027-01-09", dDay: 17,
  amountText: "최대 1,000만 원", supportType: "cashFree", tier: "mid", state: "new", stage: null, decision: null, version: 0, docs: null, applying: false, ...over,
});
const row = (customerKey: string, companyName: string, over: Partial<GuideTodayRow> = {}): GuideTodayRow => ({
  customerKey, companyName, owner: "김하나", region: "서울", industry: "제조", phone: "01012345678", reason: "turn",
  state: { nextContact: null, lastContact: null, guidedOn: null, openSince: null, missed: 0 }, version: 0, handledToday: false,
  policies: [policy(`${customerKey}-p`, "판로 개척 지원")], ...over,
});
const docsRow = (): GuideTodayRow => {
  const ready = companyDocs("cA", "d1").ready;
  return row("cA", "가나상사", {
    reason: "docs",
    version: 2,
    handledToday: ready.left === 0,
    state: { nextContact: null, lastContact: "2026-12-18", guidedOn: "2026-12-18", openSince: null, missed: 0 },
    policies: [policy("d1", "시설 개선 지원", { state: "follow", decision: "go", version: 1, docs: ready, applying: true })],
  });
};
const promiseRow = () => row("cP", "약속상사", { reason: "promise" });
const urgentRow = () => row("cU", "급한산업", { reason: "urgent" });

let todayRows: () => GuideTodayRow[];
const todayView = (): GuideTodayView => ({ dateKey: TODAY, dayOff: false, ready: true, nextListOn: "2026-12-24", owners: ["김하나"], rows: todayRows(), round: ROUND });

const docsLine = (customerKey: string, companyName: string, bucketKey: string, applyEnd: string | null, pace: DocsPace): GuideDocsRow => {
  const docs = companyDocs(customerKey, bucketKey);
  return {
    customerKey, companyName, owner: "김하나", phone: null, bucketKey, title: `${companyName} 지원`, agency: "기관", category: "무상지원금",
    url: "", applyEnd, ready: { ...docs.ready, pace }, items: docs.items.filter((item) => item.counted && !item.done), files: "ok",
  };
};
let docsRows: () => GuideDocsRow[];
const docsView = (): GuideDocsView => ({ dateKey: TODAY, owners: ["김하나"], rows: docsRows() });
const fiveRows = (): GuideDocsRow[] => [
  docsLine("cL", "라떼상사", "l1", "2026-12-27", "late"),
  docsLine("cA", "가나상사", "d1", "2027-01-09", "soon"),
  docsLine("cO", "오름산업", "o1", "2027-01-22", "ok"),
  docsLine("cS", "상시물산", "s1", null, "open"),
  docsLine("cR", "하늘식품", "r1", "2027-01-27", "ready"),
];

const briefOf = (bucketKey: string, customerKey: string) => ({
  brief: {
    bucketKey, title: "시설 개선 지원", agency: "기관", category: "무상지원금", url: `https://example.test/${bucketKey}`,
    applyEnd: "2027-01-09", dDay: 17, applyPeriod: "", benefit: `${bucketKey} 지원 내용`, amount: "최대 1,000만 원", purpose: "", target: "제조업 사업자",
    scaleItems: [], conditions: [], humanCheck: [], applyMethod: "온라인 신청", contact: "", receiptUrl: "", attachments: [], docs: [],
    docsFrom: "announcement", supportType: "cashFree", docsDue: dues[shelfKey(customerKey, bucketKey)] ?? null, burden: "",
  },
  companies: [],
  company: companyDocs(customerKey, bucketKey),
});

const fetchMock = vi.fn();
let mounted: ReturnType<typeof mountTree> | null = null;
let browser: ReturnType<typeof stubBrowser>;
let docsSave: (body: GuideDocsInput) => Promise<Response>;
let readDocs: () => Promise<Response>;

beforeEach(() => {
  shelf = {
    "cA|d1": baseShelf(),
    "cL|l1": ["가", "나", "다", "라", "마"].map((name, i) => tracked(`l${i}`, `${name} 서류`)),
    "cO|o1": [tracked("o1", "가 서류"), tracked("o2", "나 서류", { mark: "ready", done: true })],
    "cS|s1": [tracked("s1", "가 서류")],
    "cR|r1": [tracked("r1", "가 서류", { mark: "ready", done: true })],
  };
  dues = { "cA|d1": "2026-12-31", "cL|l1": "2026-12-20", "cO|o1": "2027-01-15", "cS|s1": null, "cR|r1": "2027-01-20" };
  todayRows = () => [docsRow(), urgentRow(), promiseRow()];
  docsRows = fiveRows;
  docsSave = (body) => Promise.resolve(writeMarks(body));
  readDocs = () => Promise.resolve(jsonResponse({ success: true, data: docsView() }));
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as GuideDocsInput;
      if (Array.isArray(body.docKeys)) return docsSave(body);
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: { customerKey: body.customerKey, version: 9, progressFailed: [], state: { nextContact: "2026-12-28", lastContact: TODAY, guidedOn: TODAY, openSince: null, missed: 0 } },
        }),
      );
    }
    const view = url.searchParams.get("view");
    if (url.pathname === DEADLINE_GUIDE_ENDPOINT && view === "today") return Promise.resolve(jsonResponse({ success: true, data: todayView() }));
    if (url.pathname === DEADLINE_GUIDE_ENDPOINT && view === "docs") return readDocs();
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
const listRow = (name: string) => byTag(section("업체 목록")!, "button").find((b) => textOf(b).includes(name))!;
const group = (label: string) => find(root(), (n) => n.props.role === "group" && n.props["aria-label"] === label);
const markButton = (doc: string, text: string) => buttonsWith(group(`${doc} 준비 표시`)!, text)[0];
const mark = (doc: string, text: string) => mounted!.click(markButton(doc, text));
const pressed = (doc: string, text: string) => markButton(doc, text).props["aria-pressed"];
/** 통화 준비 화면에서 자료 한 줄의 오른쪽 딱지 글자. */
const docBadge = (doc: string) => textOf(byTag(byTag(panel()!, "li").find((li) => byTag(li, "b").some((b) => textOf(b) === doc))!, "span")[0]!);
const button = (text: string) => buttonsWith(root(), text)[0];
const policyCard = (title: string) => byTag(group("안내할 정책")!, "button").find((b) => textOf(b).includes(title))!;
const alerts = () => findAll(root(), (n) => n.props.role === "alert").map((n) => textOf(n));
const calls = (view: string) =>
  fetchMock.mock.calls.map(([input]) => new URL(String(input), "http://localhost")).filter((url) => url.searchParams.get("view") === view);
const posted = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST").map(([input, init]) => ({ url: String(input), body: JSON.parse(String((init as RequestInit).body)) as unknown }));
const press = (label: string, text: string) => mounted!.click(buttonsWith(group(label)!, text)[0]);
const docBody = (docKeys: string[], value: GuideDocsInput["mark"]) => ({ url: DEADLINE_GUIDE_ENDPOINT, body: { customerKey: "cA", bucketKey: "d1", docKeys, mark: value } });
function deferred() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => (resolve = done));
  return { promise, resolve };
}

describe("오늘 할 곳 — 서류 챙기기", () => {
  it("묶음 순서와 「서류 D-8」, 까닭 문장, 서류 마감 줄, 정책 카드의 남은 수", async () => {
    await draw();
    const list = textOf(section("업체 목록")!);
    expect(list.indexOf("다시 연락하기로 한 곳")).toBeLessThan(list.indexOf("서류 챙기기"));
    expect(list.indexOf("서류 챙기기")).toBeLessThan(list.indexOf("곧 마감되는 지원금"));
    await mounted!.click(listRow("가나상사"));
    expect(textOf(listRow("가나상사"))).toContain("서류 D-8");
    expect(textOf(listRow("가나상사"))).toContain("시설 개선 지원 · 서류 3건 남음");
    expect(textOf(panel()!)).toContain("신청하기로 한 정책입니다. 12월 31일까지 서류를 모두 받아야 합니다. 3건이 남았습니다.");
    expect(textOf(panel()!)).toContain("서류 준비 마감 12월 31일 (목) · 공고 마감 7일 전");
    expect(textOf(panel()!)).toContain("3건 남음");
    expect(textOf(panel()!)).toContain("자료 표시는 누르는 즉시 저장됩니다.");
    expect(textOf(policyCard("시설 개선 지원"))).toContain("서류 3건 남음");
  });

  it("서류 마감이 지났으면 지난 날수를 알린다", async () => {
    dues["cA|d1"] = "2026-12-20";
    await draw();
    await mounted!.click(listRow("가나상사"));
    expect(textOf(listRow("가나상사"))).toContain("서류 3일 지남");
    expect(textOf(panel()!)).toContain("서류 준비 마감이 12월 20일이었습니다. 3건이 아직 남았습니다. 공고 마감은 1월 9일입니다.");
    expect(textOf(panel()!)).toContain("3건 남음 · 기한 지남");
  });

  it("가진 자료·선정 뒤 안내에는 단추가 없고, 누르면 바로 저장해 수가 바뀌고 다시 누르면 되돌린다", async () => {
    await draw();
    await mounted!.click(listRow("가나상사"));
    expect(group("사업자등록증 준비 표시")).toBeUndefined();
    expect(group("선정 안내문 준비 표시")).toBeUndefined();
    expect(byTag(group("국세 완납증명서 준비 표시")!, "button").map((b) => textOf(b))).toEqual(["요청함", "준비됨", "해당 없음"]);

    await mark("국세 완납증명서", "준비됨");
    expect(posted()).toEqual([docBody(["tax"], "ready")]);
    expect(pressed("국세 완납증명서", "준비됨")).toBe(true);
    expect(textOf(listRow("가나상사"))).toContain("서류 2건 남음");
    expect(textOf(policyCard("시설 개선 지원"))).toContain("서류 2건 남음");
    expect(textOf(panel()!)).toContain("2건 남음");
    // 끝낸 자료는 「고객에게 받기」로 남지 않는다 — 줄 딱지는 표시를 따르고 머리 수에서도 빠진다.
    expect(docBadge("국세 완납증명서")).toBe("준비됨");
    expect(textOf(panel()!)).not.toContain("고객에게 받기");

    await mark("국세 완납증명서", "준비됨");
    expect(docBadge("국세 완납증명서")).toBe("고객에게 받기");
    expect(textOf(panel()!)).toContain("고객에게 받기 1");
    expect(posted()[1]).toEqual(docBody(["tax"], null));
    expect(pressed("국세 완납증명서", "준비됨")).toBe(false);
    expect(textOf(listRow("가나상사"))).toContain("서류 3건 남음");
  });

  it("저장에 실패하면 원래 표시로 되돌리고 그 자리에서 알린다", async () => {
    docsSave = () => Promise.reject(new TypeError("Failed to fetch"));
    await draw();
    await mounted!.click(listRow("가나상사"));
    await mark("국세 완납증명서", "해당 없음");
    expect(pressed("국세 완납증명서", "해당 없음")).toBe(false);
    expect(markButton("국세 완납증명서", "해당 없음").props.disabled).toBe(false);
    expect(alerts()).toContain(SAVE_FAILED);
    expect(textOf(root())).not.toContain("Failed to fetch");
    docsSave = (body) => Promise.resolve(writeMarks(body));
    await mark("국세 완납증명서", "해당 없음");
    expect(alerts()).not.toContain(SAVE_FAILED);
    expect(pressed("국세 완납증명서", "해당 없음")).toBe(true);
  });

  it("409 면 서류 목록을 다시 읽어 알린다", async () => {
    docsSave = () => {
      shelf["cA|d1"] = [...baseShelf(), tracked("new", "지방세 완납증명서")];
      return Promise.resolve(jsonResponse({ success: false, error: { code: "CONFLICT", message: "서류 목록이 바뀌었습니다. 다시 불러온 뒤 표시해 주세요." } }, 409));
    };
    await draw();
    await mounted!.click(listRow("가나상사"));
    const before = calls("brief").length;
    await mark("국세 완납증명서", "준비됨");
    expect(calls("brief").length).toBe(before + 1);
    expect(byTag(group("지방세 완납증명서 준비 표시")!, "button")).toHaveLength(3);
    expect(pressed("국세 완납증명서", "준비됨")).toBe(false);
    expect(alerts()).toContain("서류 목록이 바뀌어 새로 불러왔습니다. 확인한 뒤 다시 눌러 주세요.");
  });

  it("같은 정책의 저장은 차례로 보내고, 저장 중인 줄의 단추만 막는다", async () => {
    const first = deferred();
    const second = deferred();
    const waits = [first, second];
    const bodies: GuideDocsInput[] = [];
    docsSave = (body) => {
      bodies.push(body);
      return waits[bodies.length - 1].promise;
    };
    await draw();
    await mounted!.click(listRow("가나상사"));
    await mark("국세 완납증명서", "요청함");
    expect(markButton("국세 완납증명서", "준비됨").props.disabled).toBe(true);
    expect(markButton("재무제표", "준비됨").props.disabled).toBe(false);
    await mark("재무제표", "준비됨");
    expect(posted()).toHaveLength(1);
    expect(pressed("국세 완납증명서", "요청함")).toBe(true);
    expect(pressed("재무제표", "준비됨")).toBe(true);

    await mounted!.act(() => first.resolve(writeMarks(bodies[0])));
    expect(posted()).toHaveLength(2);
    // 첫 응답에는 두 번째 표시가 없지만 화면의 새 표시는 남는다.
    expect(pressed("재무제표", "준비됨")).toBe(true);
    await mounted!.act(() => second.resolve(writeMarks(bodies[1])));
    expect(pressed("국세 완납증명서", "요청함")).toBe(true);
    expect(pressed("재무제표", "준비됨")).toBe(true);
    expect(markButton("재무제표", "준비됨").props.disabled).toBe(false);
  });

  it("늦게 온 옛 읽기 응답이 저장한 표시를 덮지 않는다", async () => {
    const save = deferred();
    const read = deferred();
    let body: GuideDocsInput | null = null;
    docsSave = (input) => {
      body = input;
      return save.promise;
    };
    await draw();
    await mounted!.click(listRow("가나상사"));
    await mark("국세 완납증명서", "준비됨");
    const stale = jsonResponse({ success: true, data: docsView() });
    readDocs = () => read.promise;
    await press("오늘 안내 보기", "서류 준비");
    await mounted!.act(() => save.resolve(writeMarks(body!)));
    await mounted!.act(() => read.resolve(stale));
    const line = byTag(byTag(root(), "tbody")[0], "tr").find((tr) => textOf(tr).includes("가나상사"))!;
    expect(textOf(line)).toContain("2/4");
    expect(textOf(line)).not.toContain("국세 완납증명서");
  });

  it("「받을 자료 모두 요청함」은 표시 없는 받을 자료만 한 번에 보내고, 남은 것이 없으면 사라진다", async () => {
    await draw();
    await mounted!.click(listRow("가나상사"));
    await mounted!.click(button("받을 자료 모두 요청함"));
    expect(posted()).toEqual([docBody(["tax", "fin"], "asked")]);
    expect(pressed("국세 완납증명서", "요청함")).toBe(true);
    expect(pressed("재무제표", "요청함")).toBe(true);
    expect(pressed("사업계획서", "요청함")).toBe(false);
    expect(button("받을 자료 모두 요청함")).toBeUndefined();
  });

  it("복사 목록에서는 준비됨·해당 없음으로 끝난 자료를 뺀다", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await draw();
    await mounted!.click(listRow("가나상사"));
    await mark("국세 완납증명서", "준비됨");
    await mounted!.click(button("받을 자료 목록 복사"));
    const copied = String((writeText.mock.calls[0] as unknown[])[0]);
    expect(copied).toContain("재무제표");
    expect(copied).not.toContain("국세 완납증명서");
    expect(copied).not.toContain("사업자등록증");
  });

  it("서류를 다 모으면 오늘 목록을 새로 읽고, 보던 업체는 그대로 둔다", async () => {
    todayRows = () => [docsRow()];
    await draw();
    await mark("국세 완납증명서", "준비됨");
    await mark("재무제표", "해당 없음");
    expect(calls("today")).toHaveLength(1);
    await mark("사업계획서", "준비됨");
    expect(calls("today")).toHaveLength(2);
    expect(textOf(panel()!)).toContain("모두 준비됨");
    expect(textOf(panel()!)).toContain("오늘 챙길 서류가 모두 준비됐습니다");
    expect(textOf(listRow("가나상사"))).toContain("끝");
    expect(textOf(listRow("가나상사"))).toContain("서류 준비됨");
  });

  it("서류만 모아 끝난 곳도 통화 결과를 저장할 수 있다", async () => {
    todayRows = () => [docsRow()];
    await draw();
    await mark("국세 완납증명서", "준비됨");
    await mark("재무제표", "해당 없음");
    await mark("사업계획서", "준비됨");
    await mounted!.click(button("통화 결과 입력"));
    expect(textOf(panel()!)).toContain("통화 결과");
    expect(button("통화 결과 입력")).toBeUndefined();
    await press("시설 개선 지원 결과", "생각해 봄");
    await mounted!.click(button("저장하고 다음 업체로"));
    expect(posted().at(-1)!.body).toMatchObject({ customerKey: "cA", reached: true });
  });
});

describe("전화를 안 받은 곳 다시 입력", () => {
  const missed = () =>
    row("cM", "미정상사", { handledToday: true, version: 3, state: { nextContact: "2026-12-24", lastContact: TODAY, guidedOn: null, openSince: null, missed: 1 } });

  it("「다시 입력」을 누르면 통화 결과를 다시 저장할 수 있다", async () => {
    todayRows = () => [promiseRow(), missed()];
    await draw();
    await mounted!.click(listRow("미정상사"));
    await mounted!.click(button("다시 입력"));
    await press("판로 개척 지원 결과", "생각해 봄");
    await mounted!.click(button("저장하고 다음 업체로"));
    expect(posted()[0].body).toMatchObject({ customerKey: "cM", version: 3, reached: true });
    await mounted!.click(listRow("미정상사"));
    expect(button("다시 입력")).toBeUndefined();
  });

  it("모두 마친 화면에서도 안 받은 곳은 다시 열 수 있다", async () => {
    todayRows = () => [missed()];
    await draw();
    expect(textOf(root())).toContain("오늘 안내를 모두 마쳤습니다");
    expect(textOf(root())).toContain("전화를 받지 않아 다시 걸 곳");
    await mounted!.click(button("미정상사 다시 입력"));
    expect(textOf(panel()!)).toContain("통화 결과");
    expect(textOf(button("저장하고 다음 업체로"))).toBe("저장하고 다음 업체로");
  });
});

describe("「서류 준비」 보기", () => {
  const body = () => byTag(root(), "tbody")[0];
  const names = () => findAll(body(), (n) => n.tag === "button" && n.props["aria-expanded"] !== undefined).map((n) => textOf(n));
  const lineOf = (name: string) => byTag(body(), "tr").find((tr) => textOf(tr).includes(name))!;
  const filter = (text: string) => press("서류 상태로 거르기", text);
  const filterLabels = () => byTag(group("서류 상태로 거르기")!, "button").map((b) => textOf(b));

  it("보기 단추 순서와 주소 view=docs, 거르기 개수와 표", async () => {
    await draw({ scopeToggle: true });
    expect(byTag(group("오늘 안내 보기")!, "button").map((b) => textOf(b))).toEqual(["오늘 할 곳", "이번 바퀴 전체", "서류 준비", "담당자별 (관리자만)"]);
    await press("오늘 안내 보기", "서류 준비");
    expect(browser.location.search).toBe("?view=docs");
    expect(calls("docs")[0].searchParams.get("scope")).toBe("mine");
    expect(filterLabels()).toEqual(["전체 5", "기한 지남 1", "임박 1", "여유 2", "준비 끝 1"]);
    expect(headsOf(byTag(root(), "table")[0])).toEqual(["고객사", "정책", "공고 마감", "서류 마감", "준비", "남은 서류", "담당", "상태"]);
    expect(names()).toEqual(["라떼상사", "가나상사", "오름산업", "상시물산", "하늘식품"]);
    expect(textOf(lineOf("라떼상사"))).toContain("가 서류, 나 서류, 다 서류 외 2건");
    expect(textOf(lineOf("라떼상사"))).toContain("0/5");
    expect(textOf(lineOf("라떼상사"))).toContain("5건 남음 · 기한 지남");
    expect(textOf(lineOf("가나상사"))).toContain("1/4");
    expect(textOf(lineOf("상시물산"))).toContain("상시");
    expect(textOf(lineOf("하늘식품"))).toContain("모두 준비됨");

    await filter("여유 2");
    expect(names()).toEqual(["오름산업", "상시물산"]);
    await filter("준비 끝 1");
    expect(names()).toEqual(["하늘식품"]);
  });

  it("줄을 펼쳐 표시를 누르면 수와 상태가 바뀌고, 준비가 끝나도 거른 목록에서 갑자기 사라지지 않는다", async () => {
    await draw({}, "?view=docs");
    await filter("임박 1");
    const open = () => find(body(), (n) => n.tag === "button" && n.props["aria-expanded"] !== undefined && textOf(n) === "가나상사")!;
    expect(open().props["aria-expanded"]).toBe(false);
    await mounted!.click(open());
    expect(open().props["aria-expanded"]).toBe(true);
    await mark("국세 완납증명서", "준비됨");
    expect(posted()).toEqual([docBody(["tax"], "ready")]);
    expect(textOf(lineOf("가나상사"))).toContain("2/4");
    await mark("재무제표", "해당 없음");
    await mark("사업계획서", "준비됨");
    expect(textOf(lineOf("가나상사"))).toContain("4/4");
    expect(textOf(lineOf("가나상사"))).toContain("모두 준비됨");
    expect(filterLabels()).toEqual(["전체 5", "기한 지남 1", "임박 0", "여유 2", "준비 끝 2"]);
    expect(names()).toEqual(["가나상사"]);
    expect(pressed("국세 완납증명서", "준비됨")).toBe(true);
    await mark("국세 완납증명서", "준비됨");
    expect(textOf(lineOf("가나상사"))).toContain("3/4");
  });

  it("서류를 챙길 정책이 없으면 그렇게 말하고, 읽기에 실패하면 다시 읽는다", async () => {
    docsRows = () => [];
    await draw({}, "?view=docs");
    expect(textOf(root())).toContain("서류를 준비할 정책이 없습니다");
    expect(textOf(root())).toContain("고객이 신청하기로 하면 여기에 서류 준비 마감과 남은 자료가 나옵니다.");
    mounted!.unmount();
    readDocs = () => Promise.resolve(jsonResponse({ success: false, error: { code: "X", message: "서류 현황을 읽지 못했습니다." } }, 500));
    await draw({}, "?view=docs");
    expect(alerts().join(" ")).toContain("서류 현황을 읽지 못했습니다.");
    docsRows = fiveRows;
    readDocs = () => Promise.resolve(jsonResponse({ success: true, data: docsView() }));
    await mounted!.click(button("다시 읽기"));
    expect(names()).toHaveLength(5);
  });
});
