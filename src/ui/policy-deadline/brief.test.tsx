// NO.1061 정책별 고객사 — 공고 요약 카드 · 업체 자료 상태 · 원문 열기. 요약은 따로 읽어, 늦거나 실패해도 업체 표는 그대로다.
import { Checkbox, Toast } from "@wedly/ui-shared/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CustomSelect from "../CustomSelect";
import type { TrackedDoc } from "../../serve/policy-deadline/docs-status";
import type { BriefCompanyDocs, BriefDocsFrom, PolicyBrief, PolicyBriefView } from "../../serve/policy-deadline/brief-types";
import type { AnnouncementListRow, BucketCompaniesView, CompanyAnnouncementRow, CompanyMatchRow, ContactCompanyRow } from "../../serve/policy-deadline/types";
import AnnouncementBoard from "./AnnouncementBoard";
import { CompanyDocsList } from "./CompanyDocsList";
import ContactsBoard from "./ContactsBoard";
import { DeadlineToast } from "./DeadlineBits";
import { PolicyBriefCard } from "./PolicyBriefCard";
import { DOCS_FROM_NOTE, FILES_NOTE, fileHref, requestText, webHref } from "./brief-view";
import { rebuildContactRow } from "./deadline-view";
import { DEADLINE_ENDPOINTS, DEADLINE_GUIDE_ENDPOINT, type DeadlineEndpoints } from "./endpoints";
import { CARD_COPY, DOCS_COPY, FACT_COPY, LISTCARD_COPY, SAY_COPY } from "./guide-copy";
import { buttonsWith, byTag, find, findAll, headsOf, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "./test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./test-kit")).hooks,
}));

const OPAQUE = [Checkbox, Toast, CustomSelect, DeadlineToast];
const fetchMock = vi.fn();
let mounted: ReturnType<typeof mountTree> | null = null;

const root = (): HostNode => {
  if (!mounted) throw new Error("먼저 화면을 그려야 합니다.");
  return mounted.tree;
};
const flat = (node: HostNode | string | ReadonlyArray<HostNode | string>) => textOf(node).replace(/\s+/g, " ").trim();
const links = () => byTag(root(), "a");
const labelled = (tag: string, label: string) => find(root(), (n) => n.tag === tag && n.props["aria-label"] === label);
const briefUrls = () => fetchMock.mock.calls.map(([input]) => new URL(String(input), "http://localhost").searchParams).filter((p) => p.get("view") === "brief");

const brief = (over: Partial<PolicyBrief> = {}): PolicyBrief => ({
  bucketKey: "b1", title: "공고 하나", agency: "기관", category: "정책자금", url: "https://example.invalid/a1", applyEnd: "2026-11-20", dDay: 6,
  applyPeriod: "", benefit: "", amount: "", purpose: "", target: "", scaleItems: [], conditions: [], humanCheck: [], applyMethod: "", contact: "",
  receiptUrl: "", attachments: [], docs: [], docsFrom: "announcement", supportType: "", docsDue: "2026-11-13", burden: "", ...over,
});

const item = (docKey: string, over: Partial<TrackedDoc> & Pick<TrackedDoc, "label" | "state">): TrackedDoc => ({
  docKey, when: "", note: "", mark: null, counted: true, done: over.state === "have", ...over,
});
const ITEMS: TrackedDoc[] = [
  item("reg", { label: "사업자등록증", state: "have", file: { name: "사업자.pdf", url: "https://example.invalid/f/1" } }),
  item("tax", { label: "국세 납세증명서", state: "need" }),
  item("quote", { label: "설치 견적서", state: "need", when: "태양광" }),
  item("fin", { label: "재무제표", state: "check", note: "발급일을 확인해 주세요" }),
  item("apply", { label: "사업 신청서", state: "write" }),
];
const companyDocs = (over: Partial<BriefCompanyDocs> = {}): BriefCompanyDocs => ({
  customerKey: "cA", companyName: "가나상사", files: "ok", items: ITEMS, unknownFiles: 0,
  ready: { due: "2026-11-13", pace: "soon", total: 5, done: 1, left: 4 }, ...over,
});

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  stubBrowser();
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

describe("공고 요약 카드", () => {
  it("빈 묶음은 그리지 않는다 — 값이 있는 글만, http(s) 주소만 링크. 숫자 셋 자리는 늘 있고 값이 없으면 확인하라고 적는다", async () => {
    mounted = mountTree(<PolicyBriefCard brief={brief({ agency: "", url: "", receiptUrl: "javascript:alert(1)" })} />);
    expect(byTag(root(), "dt").map(flat)).toEqual([FACT_COPY.amount, FACT_COPY.burden, FACT_COPY.end]);
    expect(byTag(root(), "dd").map(flat)[0]).toBe(FACT_COPY.amountCheck);
    expect(links()).toHaveLength(0);
    expect(buttonsWith(root(), SAY_COPY.moreInfo)).toHaveLength(0);
    for (const head of [SAY_COPY.benefit, SAY_COPY.ask, SAY_COPY.who, SAY_COPY.how, SAY_COPY.contact, "첨부"]) expect(flat(root())).not.toContain(head);

    mounted.unmount();
    mounted = mountTree(
      <PolicyBriefCard brief={brief({ benefit: "설비 비용 지원", amount: "최대 1억원", conditions: [{ label: "업력", text: "7년 이내" }], receiptUrl: "https://example.invalid/apply" })} />,
    );
    expect(byTag(root(), "dd").map(flat)[0]).toBe("최대 1억원");
    expect(flat(root())).toContain(SAY_COPY.benefit);
    expect(flat(root())).toContain("설비 비용 지원");
    expect(links().map((a) => [a.props["aria-label"], a.props.target, a.props.rel])).toEqual([
      ["공고 하나 공고 원문 열기", "_blank", "noopener noreferrer"],
      ["공고 하나 접수 사이트 열기", "_blank", "noopener noreferrer"],
    ]);
    const more = buttonsWith(root(), SAY_COPY.moreInfo)[0];
    if (more) await mounted.click(more);
    expect(flat(root())).toContain("7년 이내");
  });

  it("서류를 어디서 읽었는지 다섯 가지 안내", () => {
    const froms: BriefDocsFrom[] = ["announcement", "gov24", "sibling", "none-needed", "basic"];
    for (const from of froms) {
      mounted?.unmount();
      mounted = mountTree(<PolicyBriefCard brief={brief({ docsFrom: from })} />);
      const notes = froms.map((f) => DOCS_FROM_NOTE[f]).filter((note) => note && flat(root()).includes(note));
      expect(notes).toEqual(DOCS_FROM_NOTE[from] ? [DOCS_FROM_NOTE[from]] : []);
    }
  });

  it("주소 — 앱 안의 길은 첨부에서만 열고, 남의 집으로 가는 「//」 주소는 뺀다", () => {
    expect([webHref("/api/a"), fileHref("/api/a"), fileHref("//example.invalid/a"), fileHref("javascript:alert(1)")]).toEqual(["", "/api/a", "", ""]);
  });
});

describe("업체 자료 상태", () => {
  it("받을 것 · 해당하면 받기 · 다시 확인 · 가진 것 · 우리가 작성 순 — 가진 것은 새 창", () => {
    mounted = mountTree(<CompanyDocsList docs={companyDocs({ unknownFiles: 2 })} policyTitle="공고 하나" />);
    const text = flat(root());
    const { need, maybe, check, have, write } = DOCS_COPY.groups;
    const heads = [need, maybe, check, have, write].map((head) => DOCS_COPY.groupLeft(head, 1));
    const at = heads.map((head) => text.indexOf(head));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThanOrEqual(0);
    expect(text).toContain("발급일을 확인해 주세요");
    expect(text).toContain(DOCS_COPY.unknownFiles(2));
    expect(links().map((a) => [a.props.href, a.props.target])).toEqual([["https://example.invalid/f/1", "_blank"]]);
  });

  it("가진 자료를 볼 수 없으면(사업자번호 없음·이 화면에서 못 봄) 까닭을 적고 가졌다·없다를 가르지 않는다", () => {
    for (const files of ["no-bizno", "off"] as const) {
      mounted?.unmount();
      mounted = mountTree(<CompanyDocsList docs={companyDocs({ files })} policyTitle="공고 하나" />);
      const text = flat(root());
      expect(text).toContain(FILES_NOTE[files]);
      expect(text).toContain(DOCS_COPY.groupLeft(DOCS_COPY.groups.needUnknown, 4));
      expect(text).not.toContain(DOCS_COPY.groups.have);
      expect(text).not.toContain(DOCS_COPY.groups.need);
      expect(links()).toHaveLength(0);
    }
  });

  it("받을 서류 목록 복사 — 첫 줄은 업체·공고 이름, 조건 붙은 서류는 뒤에. 실패하면 알린다", async () => {
    const expected = "가나상사 · 공고 하나\n- 국세 납세증명서\n- 설치 견적서 (태양광)";
    expect(requestText("가나상사", "공고 하나", ITEMS)).toBe(expected);
    expect(requestText("가나상사", "공고 하나", [ITEMS[0]])).toBe("");

    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mounted = mountTree(<CompanyDocsList docs={companyDocs()} policyTitle="공고 하나" />);
    await mounted.click(labelled("button", DOCS_COPY.copyLabel("가나상사")));
    expect(writeText).toHaveBeenCalledWith(expected);
    expect(flat(root())).toContain(DOCS_COPY.copied);

    writeText.mockImplementation(() => Promise.reject(new Error("denied")));
    await mounted.click(labelled("button", DOCS_COPY.copyLabel("가나상사")));
    expect(flat(root())).toContain(DOCS_COPY.copyFailed);
  });
});

const META = {
  bucketKey: "b1", repAnnouncementId: "a1", title: "공고 하나", agency: "기관", category: "정책자금",
  url: "https://example.invalid/a1", applyEnd: "2026-11-20", dDay: 6, supportType: null,
};
const LIST_ROW: AnnouncementListRow = { ...META, fit: 1, unverified: 0, tiers: { high: 1, mid: 0, low: 0 }, unstructured: 0, bestTier: "high", summary: "" };
const MATCH: CompanyMatchRow = {
  customerKey: "cA", companyName: "가나상사", consultant: "김컨설", consultantNames: ["김컨설"], statusText: "계약", verdict: "fit",
  fitLabels: [], toCheck: [], gaps: [], progress: null, amountMaxWon: null, dismissed: null,
  tier: "high", tierScore: 100, tierReason: "조건 6개 모두 맞음", checkItems: [], checkCount: 0, nextAction: "고객에게 연락해 신청 안내", unstructured: false,
};
const BUCKET: BucketCompaniesView = {
  bucket: META, fit: [MATCH], unverified: [], rows: [MATCH], tierCounts: { high: 1, mid: 0, low: 0, unstructured: 0, dismissed: 0 },
};
const BRIEF_VIEW: PolicyBriefView = {
  brief: brief({ docs: [{ label: "사업자등록증", by: "customer", when: "" }] }),
  companies: [{ customerKey: "cA", files: "ok", counts: { have: 1, check: 0, need: 2, needIf: 0, write: 0 }, need: ["국세 납세증명서", "재무제표"], ready: { due: "2026-11-13", pace: "soon", total: 5, done: 1, left: 4 } }],
  company: null,
  plan: null,
};
const ok = (data: unknown) => Promise.resolve(jsonResponse({ success: true, data }));

describe("정책별 고객사 — 펼친 공고", () => {
  async function draw(failures = 0, endpoints: DeadlineEndpoints = DEADLINE_ENDPOINTS) {
    let left = failures;
    fetchMock.mockImplementation((input: string) => {
      const params = new URL(String(input), "http://localhost").searchParams;
      if (params.get("view") === "list") return ok({ lastRun: null, companyCount: 1, bucketCount: 1, categories: ["정책자금"], dated: [LIST_ROW], always: [] });
      if (params.get("view") === "bucket") return ok(BUCKET);
      if (left-- > 0) return Promise.resolve(jsonResponse({ success: false, error: { code: "INTERNAL", message: "요약을 만들지 못했습니다." } }, 500));
      return ok(params.get("customerKey") ? { ...BRIEF_VIEW, company: companyDocs() } : BRIEF_VIEW);
    });
    mounted = mountTree(<AnnouncementBoard scope="all" defaultDays={14} endpoints={endpoints} />, { opaque: OPAQUE });
    await mounted.settle();
  }
  const openRow = async () => mounted?.click(buttonsWith(root(), /공고 하나/)[0]);
  const table = () => byTag(root(), "table")[0];
  /** 펼친 자리의 셋 가운데 하나(연락할 고객사 · 정책 내용 · 신청에 필요한 서류). */
  const tab = (name: string) => byTag(root(), "button").find((b) => "aria-pressed" in b.props && flat(b).startsWith(name));
  const DOCS_BUTTON = "가나상사 받을 서류 2개, 가진 서류 1개";

  it("원문 링크는 줄 단추 밖에 있어 눌러도 펼쳐지지 않는다", async () => {
    await draw();
    const link = labelled("a", "공고 하나 공고 원문 열기");
    expect(link?.props).toMatchObject({ href: META.url, target: "_blank", rel: "noopener noreferrer" });
    expect(link?.props.onClick).toBeUndefined();
    expect(byTag(root(), "button").flatMap((b) => byTag(b, "a"))).toHaveLength(0);
    expect(buttonsWith(root(), /공고 하나/)[0].props["aria-expanded"]).toBe(false);
  });

  it("요약이 실패해도 업체 표는 그대로 — 다시 읽으면 「받을 서류」 칸과 서류 수가 붙는다", async () => {
    await draw(1);
    await openRow();
    expect(flat(table())).toContain("가나상사");
    expect(headsOf(table())).not.toContain("받을 서류");
    // 처음 열리는 「연락할 고객사」에서도 실패를 알리고 다시 읽을 수 있다.
    expect(flat(root())).toContain("요약을 만들지 못했습니다.");
    expect(buttonsWith(root(), "다시 읽기")).toHaveLength(1);

    await mounted?.click(tab(LISTCARD_COPY.tabs.what));
    expect(flat(root())).toContain("요약을 만들지 못했습니다.");

    await mounted?.click(buttonsWith(root(), "다시 읽기")[0]);
    expect(flat(tab(LISTCARD_COPY.tabs.docs) ?? [])).toBe(`${LISTCARD_COPY.tabs.docs} 1개`);
    await mounted?.click(tab(LISTCARD_COPY.tabs.who));
    expect(headsOf(table())).toContain("받을 서류");
    expect(flat(labelled("button", DOCS_BUTTON) ?? [])).toBe("받을 서류 2개");
  });

  it("「받을 서류」 단추를 누르면 그 업체로 읽어 줄 아래에 편다 — 서류 이름은 펼친 줄에서 본다", async () => {
    await draw();
    await openRow();
    expect(flat(table())).not.toContain("국세 납세증명서");
    await mounted?.click(labelled("button", DOCS_BUTTON));
    const asked = briefUrls().at(-1);
    expect([asked?.get("bucket"), asked?.get("customerKey"), asked?.get("scope")]).toEqual(["b1", "cA", null]);
    for (const line of [DOCS_COPY.groupLeft(DOCS_COPY.groups.have, 1), "국세 납세증명서", "재무제표"]) expect(flat(table())).toContain(line);
  });

  const markGroups = () => findAll(root(), (n) => n.props.role === "group" && String(n.props["aria-label"]).endsWith(" 준비 표시"));
  const openDocs = async () => {
    await openRow();
    await mounted?.click(labelled("button", DOCS_BUTTON));
  };

  it("저장 통로(guide)가 없는 앱은 표시 단추·서류 마감 줄 없이 지금 그대로", async () => {
    await draw();
    await openDocs();
    expect(markGroups()).toEqual([]);
    expect(flat(root())).not.toContain(DOCS_COPY.dueHead);
    expect(flat(root())).not.toContain(DOCS_COPY.askAll);
  });

  it("저장 통로가 있으면 서류 마감 줄과 표시 단추가 나오고, 누르면 그 업체·공고로 저장한다", async () => {
    await draw(0, { ...DEADLINE_ENDPOINTS, guide: DEADLINE_GUIDE_ENDPOINT });
    await openDocs();
    const dueLine = () => flat(find(root(), (n) => n.tag === "p" && flat(n).startsWith(DOCS_COPY.dueHead)) ?? []);
    expect(dueLine()).toContain("11월 13일 (금)");
    expect(dueLine()).toContain(DOCS_COPY.paces.soon);
    expect(markGroups().map((g) => g.props["aria-label"])).toEqual(["국세 납세증명서 준비 표시", "설치 견적서 준비 표시", "재무제표 준비 표시", "사업 신청서 준비 표시"]);

    fetchMock.mockImplementation(() =>
      ok({ bucketKey: "b1", docs: companyDocs({ items: ITEMS.map((i) => (i.docKey === "tax" ? { ...i, mark: "ready", done: true } : i)), ready: { due: "2026-11-13", pace: "ok", total: 5, done: 2, left: 3 } }) }),
    );
    await mounted?.click(buttonsWith(markGroups()[0], "준비됨")[0]);
    const [input, init] = fetchMock.mock.calls.at(-1) ?? [];
    expect(String(input)).toBe(DEADLINE_GUIDE_ENDPOINT);
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ customerKey: "cA", bucketKey: "b1", docKeys: ["tax"], mark: "ready" });
    // 저장 응답의 새 요약이 마감 줄에 얹힌다.
    expect(dueLine()).toContain("11월 13일 (금)");
    expect(dueLine()).toContain(DOCS_COPY.paces.ok);
    expect(buttonsWith(markGroups()[0], "준비됨")[0].props["aria-pressed"]).toBe(true);
  });
});

describe("연락 예정 — 펼친 업체의 공고 줄", () => {
  const LINE: CompanyAnnouncementRow = {
    ...META, verdict: "fit", fitLabels: [], toCheck: [], gaps: [], progress: null, amountMaxWon: null, dismissed: null,
    tier: "high", tierScore: 100, tierReason: "조건 6개 모두 맞음", checkItems: [], checkCount: 0, nextAction: "고객에게 연락해 신청 안내", unstructured: false,
  };
  const BASE: ContactCompanyRow = {
    customerKey: "cA", companyName: "가나상사", consultant: "김컨설", consultantNames: ["김컨설"], statusText: "",
    nearestApplyEnd: "", nearestDDay: 0, kinds: [], announcementCount: 0, progressCount: 0,
    bestTier: "low", tiers: { high: 0, mid: 0, low: 0, unstructured: 0 },
    best: {
      bucketKey: "", title: "", category: "", url: "", applyEnd: "", dDay: 0, amountMaxWon: null,
      tier: "low", tierScore: 0, tierReason: "", checkItems: [], checkCount: 0, nextAction: "", unstructured: false, supportType: null,
    },
  };

  it("「정책 내용·받을 서류 보기」를 누르면 그 업체(customerKey)로 읽어 카드와 서류를 편다 — 서류 목록은 한 번만", async () => {
    fetchMock.mockImplementation((input: string) => {
      const view = new URL(String(input), "http://localhost").searchParams.get("view");
      if (view === "contacts") return ok({ companies: [rebuildContactRow(BASE, [LINE])] });
      if (view === "company") return ok({ company: { customerKey: "cA", companyName: "가나상사" }, announcements: [LINE], dismissed: [] });
      return ok({ ...BRIEF_VIEW, companies: [], company: companyDocs() });
    });
    mounted = mountTree(<ContactsBoard scope="all" endpoints={DEADLINE_ENDPOINTS} />, { opaque: OPAQUE });
    await mounted.settle();
    await mounted.click(byTag(root(), "button").find((b) => "aria-expanded" in b.props && flat(b).includes("가나상사")));
    expect(briefUrls()).toHaveLength(0);

    await mounted.click(labelled("button", "공고 하나 정책 내용·받을 서류 보기"));
    const asked = briefUrls().at(-1);
    expect([asked?.get("bucket"), asked?.get("customerKey")]).toEqual(["b1", "cA"]);
    expect(flat(root())).toContain(CARD_COPY.core);
    expect(flat(root())).toContain(DOCS_COPY.groupLeft(DOCS_COPY.groups.need, 1));
    expect(flat(root())).not.toContain(CARD_COPY.docs);
    expect(labelled("button", "공고 하나 정책 내용·받을 서류 접기")?.props["aria-expanded"]).toBe(true);
  });
});
