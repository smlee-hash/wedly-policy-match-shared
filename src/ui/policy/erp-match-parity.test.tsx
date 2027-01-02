// ERP 세 칸 「지원정책 매칭」을 승인된 시안 모양에 맞춘 것(PM02·03·04·07·08·09·10·11·14)의 회귀 시험.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import CustomSelect from "../CustomSelect";
import ErpConditionSidebar, { type ErpConditionSidebarProps } from "./ErpConditionSidebar";
import ErpPolicyListPane, { type ErpPolicyListPaneProps } from "./ErpPolicyListPane";
import { ErpPolicyDetailView, type ErpDetailData } from "./ErpPolicyDetailView";
import ErpThreePaneScreen from "./ErpThreePaneScreen";
import { ERP_POLICY_MATCH_ENDPOINTS } from "./endpoints";
import { ERP_PROFILE_FIELDS, INITIAL_ERP_LIST_STATE, type ErpListState } from "./erp-three-pane-logic";
import type { BusinessProfile } from "../../engine/match-engine";
import type { FundingItem } from "../../funding/funding-map";
import {
  MiniReact,
  findAllNodes,
  findNode,
  flushMicrotasks,
  makeDiagnosis,
  mockJsonResponse,
  textOf,
  type VNode,
  type VTree,
} from "./erp-test-harness";

vi.mock("@wedly/ui-shared/design/search-field", () => import("./search-field-test-double"));

const clean = (html: string) => html.replace(/<!-- -->/g, "");

function makeItem(over: Partial<FundingItem> & { refId: string }): FundingItem {
  return {
    id: `a:${over.refId}`, kind: "announcement", group: "grant", title: `지원 공고 ${over.refId}`, agency: "예시진흥원",
    url: "https://example.kr/notice", applyUrl: "https://example.kr/apply", targetText: "", amountText: "최대 5,000만 원",
    amountMaxWon: 50_000_000, rateText: "", rateMin: null,
    deadline: { kind: "date", date: "2027-01-10", text: "2027.01.10", dDay: 10 }, where: "",
    fit: [{ label: "지역 경기", verdict: "pass", note: "경기" }], fitVerdict: "fit", humanCheck: 0, score: 100,
    why: "입력한 조건이 맞음", source: "smes24", isNew: false,
    ...over,
  };
}

function paneProps(over: Partial<ErpPolicyListPaneProps> = {}): ErpPolicyListPaneProps {
  return {
    hasData: true, busy: false, listError: "", searchCut: null, query: "", onQueryChange: () => {},
    listState: INITIAL_ERP_LIST_STATE, onListStateChange: () => {},
    view: { list: [], fitCount: 0, unverifiedCount: 0, totalCount: 0, cut: null, selected: null },
    diagnoseById: new Map(), showSources: false, isWide: true, onRetry: () => {}, renderInlineDetail: () => null,
    ...over,
  };
}

const paneHtml = (over: Partial<ErpPolicyListPaneProps> = {}) =>
  clean(renderToStaticMarkup(<ErpPolicyListPane {...paneProps(over)} />));

/** 그리기 전의 React 요소에서 조건에 맞는 첫 요소를 찾는다(목록 칸은 훅을 쓰지 않아 바로 부를 수 있다). */
function findElement(node: ReactNode, pred: (el: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    if (pred(child)) return child;
    const found = findElement(child.props.children as ReactNode, pred);
    if (found) return found;
  }
  return undefined;
}

/** 목록 응답을 받은 뒤의 화면 전체. */
async function loadedScreen(): Promise<MiniReact> {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).includes(ERP_POLICY_MATCH_ENDPOINTS.fundingMap!)
    ? mockJsonResponse({ success: true, data: { generatedAt: "2026-12-28T00:00:00.000Z", totalScanned: 0, totalProducts: 0, groups: [] } })
    : mockJsonResponse({ success: true, data: makeDiagnosis() })));
  const app = new MiniReact();
  app.render(
    <ErpThreePaneScreen endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }} features={{ erpThreePane: true }} />,
  );
  for (let i = 0; i < 3; i += 1) {
    await flushMicrotasks();
    app.rerender();
  }
  return app;
}

const areaOf = (tree: VTree, area: string) => findNode(tree, (n) => n.props["data-area"] === area);
const buttonWith = (tree: VTree, label: string) =>
  findAllNodes(tree, (n) => n.type === "button" && textOf(n).includes(label));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PM02·PM07 — 「맞는 정책」 머리에 기준 시각을 적지 않는다", () => {
  it("목록을 받은 뒤에도 「n월 n일(요일) HH:mm 기준」이 없다", async () => {
    const app = await loadedScreen();
    const pane = areaOf(app.tree, "erp-list-pane")!;
    expect(textOf(pane)).toContain("맞는 정책 0개");
    expect(textOf(app.tree)).not.toMatch(/\d{2}:\d{2} 기준/);
  });
});

describe("PM03 — 「서류로 채우기」는 업체 찾기 줄의 단추 옆에 있다", () => {
  const sidebar = (over: Partial<ErpConditionSidebarProps>) => {
    const app = new MiniReact();
    app.render(
      <ErpConditionSidebar
        profile={{}} companyScopeKey="manual" customerUploadKey="" manualFields={new Set()}
        prefillEndpoint="/api/prefill" documentPrefillEndpoint="/api/documents"
        onLoadCustomer={() => {}} onFillField={() => {}} onClearField={() => {}} onApplyDocuments={() => {}} onApplyDocChoice={() => {}}
        {...over}
      />,
    );
    return app;
  };

  it("찾기 단추와 같은 줄에 있고, 좁으면 꺾인다", () => {
    const app = sidebar({});
    const row = areaOf(app.tree, "erp-company-find")!;
    expect(buttonWith(row, "찾기")).toHaveLength(1);
    expect(buttonWith(row, "서류로 채우기")).toHaveLength(1);
    expect(buttonWith(app.tree, "서류로 채우기")).toHaveLength(1);
    expect(String(row.props.className)).toContain("flex-wrap");
    (buttonWith(row, "서류로 채우기")[0].props.onClick as () => void)();
    app.rerender();
    expect(buttonWith(app.tree, "서류로 채우기")[0].props["aria-expanded"]).toBe(true);
  });

  it("찾기 통로가 없는 앱에서는 그 자리에 혼자 보인다", () => {
    const app = sidebar({ prefillEndpoint: undefined });
    const row = areaOf(app.tree, "erp-company-find")!;
    expect(buttonWith(row, "서류로 채우기")).toHaveLength(1);
    expect(findNode(row, (n) => n.type === "input")).toBeUndefined();
    expect(buttonWith(row, "찾기")).toHaveLength(0);
  });

  it("서류 통로가 없으면 단추가 없고, 통로가 둘 다 없으면 빈 줄도 없다", () => {
    expect(buttonWith(sidebar({ documentPrefillEndpoint: undefined }).tree, "서류로 채우기")).toHaveLength(0);
    expect(areaOf(sidebar({ prefillEndpoint: undefined, documentPrefillEndpoint: undefined }).tree, "erp-company-find")).toBeUndefined();
  });
});

describe("PM04 — 조건 칸은 이름 왼쪽·값 오른쪽 한 줄이다", () => {
  /** 글이 길거나(상호·주소) 누르는 칸이 여럿(인증)이라 두 줄로 남기는 칸. */
  const TWO_LINE = new Set(["name", "address", "cert"]);
  const PROFILE: BusinessProfile = {
    companyName: "예시상사", bizno: "111-81-11111", industry: "제조업", businessAddress: "경기 화성시",
    lastYearRevenueKrw: 1_200_000_000, certTypes: ["벤처"],
  };

  const mount = (onClearField: (key: string) => void = () => {}) => {
    const app = new MiniReact();
    app.render(
      <ErpConditionSidebar
        profile={PROFILE} companyScopeKey="manual" customerUploadKey="" manualFields={new Set()}
        onLoadCustomer={() => {}} onFillField={() => {}} onClearField={onClearField} onApplyDocuments={() => {}} onApplyDocChoice={() => {}}
      />,
    );
    return app;
  };
  const rowOf = (tree: VTree, key: string) => findNode(tree, (n) => n.props["data-field"] === key)!;
  const childrenOf = (row: VNode) => (row.props.children as VTree[]).filter((c): c is VNode => c !== null && typeof c === "object" && !Array.isArray(c));

  it("이름 칸 너비를 맞춘 두 칸 줄이고, 긴 칸 셋만 두 줄이다", () => {
    const app = mount();
    for (const field of ERP_PROFILE_FIELDS) {
      const row = rowOf(app.tree, field.key);
      const grid = String(row.props.className).includes("grid-cols-[6rem_minmax(0,1fr)]");
      expect(grid, field.label).toBe(!TWO_LINE.has(field.key));
      if (!grid) continue;
      const [name, value] = childrenOf(row);
      expect(name.type, field.label).toBe("dt");
      // 값이 있는 칸은 이름 아래에 「지우기」가 붙는다.
      expect(textOf(name).replace(/지우기$/, "")).toBe(field.label);
      expect(value.type, field.label).toBe("dd");
    }
  });

  it("「지우기」·도움말을 잃지 않는다", () => {
    const cleared: string[] = [];
    const app = mount((key) => cleared.push(key));
    const valueOf = (key: string) => findNode(rowOf(app.tree, key), (n) => n.type === "dd")!;
    for (const key of ["bizno", "industry", "revenue", "name", "address", "cert"]) {
      const clears = buttonWith(rowOf(app.tree, key), "지우기");
      expect(clears, key).toHaveLength(1);
      (clears[0].props.onClick as () => void)();
    }
    expect(cleared).toEqual(["bizno", "industry", "revenue", "name", "address", "cert"]);
    expect(textOf(valueOf("corp"))).toContain("사업자번호에 따라 자동 판정됩니다");
    expect(buttonWith(rowOf(app.tree, "corp"), "지우기")).toHaveLength(0);
    expect(textOf(valueOf("revenue"))).toContain("= 12억원");
  });

  it("「지우기」는 값 칸이 아니라 이름 쪽에 있어 날짜·금액 칸을 좁히지 않는다", () => {
    const app = mount();
    for (const key of ["bizno", "industry", "revenue"]) {
      const row = rowOf(app.tree, key);
      expect(buttonWith(findNode(row, (n) => n.type === "dt")!, "지우기"), key).toHaveLength(1);
      expect(buttonWith(findNode(row, (n) => n.type === "dd")!, "지우기"), key).toHaveLength(0);
    }
  });
});

describe("PM08 — 「돈의 성격」은 고르기 전에 이름을 보인다", () => {
  const shown = (listState: ErpListState) =>
    paneHtml({ listState }).match(/<button[^>]*aria-label="돈의 성격"[^>]*><span[^>]*>([^<]*)<\/span>/)?.[1];

  it("처음에는 「돈의 성격」, 고르면 고른 이름, 「모든 성격」을 고르면 다시 「돈의 성격」", () => {
    let state: ErpListState = INITIAL_ERP_LIST_STATE;
    const select = () => findElement(
      ErpPolicyListPane(paneProps({ listState: state, onListStateChange: (next) => { state = next(state); } })),
      (el) => el.type === CustomSelect && el.props["aria-label"] === "돈의 성격",
    )!;
    const pick = (value: string) => (select().props.onChange as (v: string) => void)(value);

    expect(shown(state)).toBe("돈의 성격");
    // 펼치면 지금 상태인 「모든 성격」이 골라져 있다.
    expect(select().props.value).toBe("all");
    expect((select().props.options as { value: string; label: string }[])[0]).toEqual({ value: "all", label: "모든 성격" });
    pick("grant");
    expect(state.kind).toBe("grant");
    expect(shown(state)).toBe("무상지원금");
    expect(select().props.value).toBe("grant");
    pick("all");
    expect(state.kind).toBe("all");
    expect(shown(state)).toBe("돈의 성격");
  });

  it("고르기 전 글도 흐린 색이 아니다", () => {
    const button = paneHtml().match(/<button[^>]*aria-label="돈의 성격"[^>]*>/)![0];
    expect(button).toContain("text-wedly-t1");
    expect(button).toContain("text-wedly-sub");
    expect(button).not.toContain("text-wedly-muted");
  });
});

describe("PM09 — 옅은 딱지와 회색 칸", () => {
  const list = [makeItem({ refId: "a" }), makeItem({ refId: "b", fitVerdict: "unverified" })];
  const view = { list, fitCount: 1, unverifiedCount: 1, totalCount: 2, cut: null, selected: list[0] };

  it("카드 딱지는 흰 바탕·테두리·진한 글자에 색 점 하나다(어두운 화면에서도 읽힌다)", () => {
    const html = paneHtml({ view });
    for (const [label, dot] of [["지원 가능", "bg-wedly-green-ink"], ["확인 필요", "bg-wedly-orange"]] as const) {
      const [, pill = "", mark = ""] = html.match(new RegExp(`<span class="([^"]*)"><span aria-hidden="true" class="([^"]*)"></span>${label}</span>`)) ?? [];
      for (const cls of ["rounded-full", "border", "border-wedly-bd", "bg-white", "text-wedly-t1"]) expect(pill.split(" "), label).toContain(cls);
      for (const cls of ["size-1.5", "rounded-full", dot]) expect(mark.split(" "), label).toContain(cls);
    }
  });

  it("제목·거르기는 그림자 없는 회색 칸에, 목록은 그 안의 흰 판에 놓인다", () => {
    const html = paneHtml({ view });
    const frame = html.match(/^<section data-area="erp-list-pane"[^>]* class="([^"]*)"/)?.[1] ?? "";
    const sheet = html.match(/<div data-area="erp-list-box" class="([^"]*)"/)?.[1] ?? "";
    expect(frame.split(" ")).toContain("bg-wedly-bg-gray");
    expect(sheet.split(" ")).toContain("bg-white");
    expect(`${frame} ${sheet}`).not.toContain("shadow");
    const before = html.slice(0, html.indexOf('data-area="erp-list-box"'));
    for (const text of ["맞는 정책 2개", "지원 가능 1개", "지금 신청할 수 있는 것만"]) expect(before).toContain(text);
  });

  it("업체 조건도 같은 회색 칸 안의 흰 판이다", () => {
    const html = clean(renderToStaticMarkup(
      <ErpConditionSidebar
        profile={{}} companyScopeKey="manual" customerUploadKey="" manualFields={new Set()}
        onLoadCustomer={() => {}} onFillField={() => {}} onClearField={() => {}} onApplyDocuments={() => {}} onApplyDocChoice={() => {}}
      />,
    ));
    const [, frame = "", sheet = ""] =
      html.match(/^<section data-area="erp-company-pane"[^>]* class="([^"]*)"><h2[^>]*>업체 조건<\/h2><div class="([^"]*)">/) ?? [];
    expect(frame.split(" ")).toContain("bg-wedly-bg-gray");
    expect(sheet.split(" ")).toContain("bg-white");
    expect(`${frame} ${sheet}`).not.toContain("shadow");
  });
});

describe("PM10 — 맞는 정책이 없으면 돋보기 그림을 함께 보인다", () => {
  it("그림이 글 위에 있고 읽어 주지 않는다", () => {
    const html = paneHtml();
    const empty = html.slice(html.indexOf('data-area="erp-list-empty"'));
    const icon = empty.search(/<svg[^>]*lucide-search/);
    expect(icon).toBeGreaterThan(-1);
    expect(icon).toBeLessThan(empty.indexOf("맞는 정책이 없습니다"));
    expect(empty.slice(0, icon + 400)).toContain('aria-hidden="true"');
  });
});

describe("PM11 — 맞는 공고가 0개면 상세 칸의 안내 카드를 그리지 않는다", () => {
  it("「목록에서 공고를 고르면…」 카드가 없다", async () => {
    const app = await loadedScreen();
    expect(textOf(areaOf(app.tree, "erp-list-pane")!)).toContain("맞는 정책이 없습니다");
    expect(textOf(app.tree)).not.toContain("목록에서 공고를 고르면");
    expect(areaOf(app.tree, "erp-detail-pane")).toBeUndefined();
  });
});

describe("PM14 — 조건 글만으로 알 수 있으면 칸 이름을 붙이지 않는다", () => {
  type Row = [key: string, rawText: string];
  const linesOf = (rows: Row[]) => {
    const detail: ErpDetailData = {
      id: "a1", source: "smes24", title: "운전자금 융자", agency: "예시진흥공단", category: "정책자금", region: "",
      summary: "", targetText: "", applyStart: null, applyEnd: null, applyPeriodText: "상시",
      url: "https://example.kr/a1", status: "open", attachments: [],
      structure: {
        conditions: rows.map(([key, rawText]) => ({ key, op: "eq", value: true, rawText, machineReadable: false })),
        humanCheck: [], documents: [], verified: true,
      },
      structureStatus: "done", structuredAt: "2026-12-28T00:00:00.000Z", applyMethod: "", contact: "", receiptSiteUrl: "",
    };
    const html = clean(renderToStaticMarkup(
      <ErpPolicyDetailView
        detail={detail} tab="판정" onTabChange={() => {}} profile={{}} fitVerdict="unverified"
        diagnoseItem={null} endpoints={ERP_POLICY_MATCH_ENDPOINTS} verdict={null} verdictBusy={false} verdictNote=""
        onRunVerdict={() => {}} btItems={null} btBusy={false} btNote="" onRunBreakthrough={() => {}}
        onRetryBreakthrough={() => {}} onAskInstructor={() => {}} onFillField={() => {}}
      />,
    ));
    const table = html.slice(html.indexOf('<section aria-label="조건 대조"'));
    return [...table.matchAll(/<p class="break-keep text-wedly-sub font-medium text-wedly-t1">([^<]*)<\/p>/g)].map((m) => m[1]);
  };

  it("글이 스스로 무엇인지 말하면 글만, 아니면 이름을 남긴다", () => {
    expect(linesOf([
      ["revenueMaxKrw", "연매출 20억 이하"],
      ["businessAgeMaxYears", "7년 이하"],
      ["businessAgeMinYears", "창업 1년 이상"],
      ["employeeMin", "5인 이상"],
      ["employeeMax", "상시 근로자 50명 미만"],
      ["region", "경기도 안에 있는 곳"],
      ["industry", "주력 분야가 정해진 곳"],
      ["noTaxDelinquency", "국세를 내지 않은 곳은 제외"],
      ["excludedIndustry", "부동산 임대업"],
    ])).toEqual([
      "연매출 20억 이하",
      "업력 상한: 7년 이하",
      "창업 1년 이상",
      "직원 수 하한: 5인 이상",
      "상시 근로자 50명 미만",
      "경기도 안에 있는 곳",
      "업종: 주력 분야가 정해진 곳",
      "국세를 내지 않은 곳은 제외",
      "제외 업종: 부동산 임대업",
    ]);
  });

  it("두 줄의 조건 글이 같으면 이름을 남겨 가른다", () => {
    expect(linesOf([
      ["region", "업력 3년 이하 서울 소재"],
      ["businessAgeMaxYears", "업력 3년 이하 서울 소재"],
    ])).toEqual(["지역: 업력 3년 이하 서울 소재", "업력 상한: 업력 3년 이하 서울 소재"]);
  });

  it("다른 뜻의 낱말(운영자금·상시 접수)은 조건 종류를 말한 것으로 치지 않는다", () => {
    expect(linesOf([
      ["businessAgeMaxYears", "7년 이하 운영자금"],
      ["employeeMin", "5인 이상, 상시 접수"],
    ])).toEqual(["업력 상한: 7년 이하 운영자금", "직원 수 하한: 5인 이상, 상시 접수"]);
  });

  it("「기타」는 무엇인지 알려 주지 않으므로 붙이지 않는다", () => {
    expect(linesOf([["other", "대표자 만 39세 이하"]])).toEqual(["대표자 만 39세 이하"]);
  });
});
