import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ErpThreePaneScreen from "./ErpThreePaneScreen";
import ErpPolicyDetail from "./ErpPolicyDetail";
import { ErpPolicyDetailView, type ErpDetailData } from "./ErpPolicyDetailView";
import ErpPolicyListPane from "./ErpPolicyListPane";
import ErpVerdictFeedbackBox from "./ErpVerdictFeedbackBox";
import { ERP_POLICY_MATCH_ENDPOINTS, type PolicyMatchToast } from "./endpoints";
import {
  clearProfileFieldValue,
  erpListViewOf,
  fieldDisplayValue,
  filledProfileMap,
  INITIAL_ERP_LIST_STATE,
  setProfileFieldValue,
  validateAndSetProfileField,
} from "./erp-three-pane-logic";
import { serverCountsForQuery } from "./result-one-list";
import type { FundingItem } from "../../funding/funding-map";
import type { FundingMapPayload } from "../FundingMap";
import type { BusinessProfile } from "../../engine/match-engine";
import { MiniReact, findNode, flushMicrotasks, makeDiagnosis, mockJsonResponse as jsonRes, textOf } from "./erp-test-harness";

vi.mock("@wedly/ui-shared/design/search-field", () => import("./search-field-test-double"));

const htmlText = (s: string) => s.replace(/<!-- -->/g, "");

function makeItem(refId: string, group: FundingItem["group"] = "policy", verdict: FundingItem["fitVerdict"] = "fit"): FundingItem {
  return {
    id: `a:${refId}`, refId, kind: "announcement", group, title: `정책 ${refId}`, agency: "예시기관",
    url: "https://example.kr/n", applyUrl: "https://example.kr/a", targetText: "",
    amountText: "최대 1억 원", amountMaxWon: 100_000_000, rateText: "", rateMin: null,
    deadline: { kind: "date", date: "2027-02-01", text: "2027.02.01", dDay: 10 }, where: "",
    fit: [{ label: "조건", verdict: "pass", note: "충족" }], fitVerdict: verdict,
    humanCheck: 0, score: 90, why: "조건 충족", source: "smes24", isNew: false,
  };
}

const SAMPLE_DETAIL: ErpDetailData = {
  id: "a1", source: "smes24", title: "운전자금 융자", agency: "예시진흥공단", category: "정책자금", region: "경기",
  summary: "", targetText: "", applyStart: null, applyEnd: null, applyPeriodText: "상시",
  url: "https://example.kr/a1", status: "open", attachments: [],
  structure: {
    conditions: [
      { key: "revenueMaxKrw", op: "lte", value: 1_000_000_000, rawText: "연매출 10억 이하", machineReadable: true },
      { key: "employeeMin", op: "gte", value: 5, rawText: "직원 5명 이상", machineReadable: true },
      { key: "patentRequired", op: "eq", value: true, rawText: "특허 보유", machineReadable: true },
      { key: "creditScoreMin", op: "gte", value: 700, rawText: "신용점수 700점 이상", machineReadable: true },
    ],
    humanCheck: [], documents: [], verified: true,
  },
  structureStatus: "done", structuredAt: "2026-12-28T00:00:00.000Z", applyMethod: "", contact: "", receiptSiteUrl: "",
};

async function searchCustomer(app: MiniReact, query: string) {
  (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "기존 고객 검색 (사업자번호 또는 상호)")!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: query } });
  app.rerender();
  await (findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("찾기"))!.props.onClick as () => Promise<void>)();
  await flushMicrotasks();
  app.rerender();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("P2-5: 보유 인증(여성기업·사회적기업) 해제·지우기 시 orgTypes 잔류 제거", () => {
  it("해제·없음·지우기 후 orgTypes에서 여성기업·사회적기업이 제거되고 다른 orgTypes는 유지된다", () => {
    const p1 = setProfileFieldValue({ orgTypes: ["착한가격업소"] }, "cert", ["여성기업", "사회적기업"]);
    expect(p1.orgTypes).toEqual(expect.arrayContaining(["착한가격업소", "여성기업", "사회적기업"]));
    expect(setProfileFieldValue(p1, "cert", ["벤처"]).orgTypes).toEqual(["착한가격업소"]);
    expect(setProfileFieldValue(p1, "cert", ["없음"]).orgTypes).toEqual(["착한가격업소"]);
    expect(clearProfileFieldValue(p1, "cert").orgTypes).toEqual(["착한가격업소"]);
    expect(clearProfileFieldValue(setProfileFieldValue({}, "cert", ["여성기업"]), "cert").orgTypes).toBeUndefined();
  });
});

describe("P2-6: 부족한 조건 단위·범위 밖 입력 보존+오류(성공 토스트 금지)·creditScore·corp·address 경계", () => {
  it("부족한 조건 인라인 입력에 만원·명·건·점 단위를 표시한다", () => {
    const html = htmlText(
      renderToStaticMarkup(
        <ErpPolicyDetailView
          detail={SAMPLE_DETAIL} tab="판정" onTabChange={() => {}} profile={{}} fitVerdict="unverified"
          diagnoseItem={null} endpoints={ERP_POLICY_MATCH_ENDPOINTS} verdict={null} verdictBusy={false} verdictNote=""
          onRunVerdict={() => {}} btItems={null} btBusy={false} btNote="" onRunBreakthrough={() => {}}
          onRetryBreakthrough={() => {}} onAskInstructor={() => {}} onFillField={() => {}}
        />,
      ),
    );
    expect(html).toContain(">만원<");
    expect(html).toContain(">명<");
    expect(html).toContain(">건<");
    expect(html).toContain(">점<");
  });

  it("범위 밖 입력 시 기존 값을 보존하고 오류 안내를 띄우며 성공 토스트 금지 + nice/kcb 시 구 creditScore 정리", async () => {
    const toasts: PolicyMatchToast[] = [];
    const diagnoseBodies: BusinessProfile[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/prefill")) {
          return jsonRes({
            success: true,
            data: { companyName: "테스트법인", bizno: "111-81-11111", lastYearRevenueKrw: 500_000_000, businessAddress: "경기 성남시", region: "경기", creditScore: 800 },
          });
        }
        if (url.includes("/diagnose")) {
          diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile);
          return jsonRes({ success: true, data: makeDiagnosis() });
        }
        return jsonRes({ success: true, data: { generatedAt: "", totalScanned: 0, totalProducts: 0, groups: [] } });
      }),
    );

    const app = new MiniReact();
    app.render(
      <ErpThreePaneScreen
        endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }}
        features={{ erpThreePane: true, onToast: (t) => toasts.push(t) }}
      />,
    );
    await flushMicrotasks();
    app.rerender();
    await searchCustomer(app, "테스트법인");
    toasts.length = 0;

    // 1) NICE 범위 밖 200 입력
    (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "신용점수 NICE")!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: "200" } });
    app.rerender();
    (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "신용점수 NICE")!.props.onBlur as () => void)();
    await flushMicrotasks();
    expect(toasts.some((t) => t.tone === "success")).toBe(false);
    expect(toasts.some((t) => t.tone === "error")).toBe(true);

    // 2) address에 시도 없는 "판교역로 166" 입력
    toasts.length = 0;
    (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "사업장 주소")!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: "판교역로 166" } });
    app.rerender();
    (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "사업장 주소")!.props.onBlur as () => void)();
    await flushMicrotasks();
    expect(toasts.some((t) => t.tone === "success")).toBe(false);
    expect(toasts.some((t) => t.tone === "error")).toBe(true);
    expect(diagnoseBodies[diagnoseBodies.length - 1].businessAddress).toBe("경기 성남시");

    // 3) nice/kcb 수정 시 구 creditScore 정리 + revenue/bizno/corp 경계 검증
    expect(setProfileFieldValue({ creditScore: 800 }, "nice", "750").creditScore).toBe(750);
    expect(setProfileFieldValue({ creditScore: 800 }, "kcb", "720").creditScore).toBe(720);
    expect(clearProfileFieldValue({ creditScore: 800, creditScoreNice: 750 }, "nice").creditScore).toBeUndefined();
    expect(validateAndSetProfileField({ lastYearRevenueKrw: 500_000_000 }, "revenue", "5억").ok).toBe(false);
    expect(validateAndSetProfileField({ bizno: "111-81-11111" }, "bizno", "12345").ok).toBe(false);
    expect(validateAndSetProfileField({ bizno: "111-81-11111" }, "corp", "no").ok).toBe(false);
    expect(validateAndSetProfileField({ bizno: "111-81-11111" }, "corp", "").ok).toBe(false);
    app.unmount();
  });
});

describe("P2-7: 업체 왕복 시 지운 칸 유지·서류 수동 수정 보존+충돌 선택지·구형 플래그 표시 일치", () => {
  it("구형 플래그만 있는 프로필도 표시값과 채움 여부가 일치한다", () => {
    const legacy: BusinessProfile = { hasCert: false, hasPatent: false, hasExistingLoan: false, creditScore: 780 };
    expect(filledProfileMap(legacy).nice).toBe(true);
    expect(fieldDisplayValue(legacy, "nice")).toBe("780");
    expect(fieldDisplayValue(legacy, "patent")).toBe("0");
    expect(fieldDisplayValue(legacy, "loan")).toBe("0");
    expect(fieldDisplayValue(legacy, "cert")).toBe("없음");
  });

  it("지운 칸은 업체 왕복 뒤에도 유지되고, 손수정한 칸은 서류 채우기 시 보존되며 충돌 선택지가 노출된다", async () => {
    const customerA: BusinessProfile = { companyName: "업체A", bizno: "111-81-11111", taxDelinquent: false, employeeCount: 10 };
    const customerB: BusinessProfile = { companyName: "업체B", bizno: "222-81-22222", taxDelinquent: true, employeeCount: 5 };
    const diagnoseBodies: BusinessProfile[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/prefill?query=")) {
          const q = decodeURIComponent(url.split("query=")[1] ?? "");
          return jsonRes({ success: true, data: q.includes("업체B") ? customerB : customerA });
        }
        if (url.includes("/document-prefill")) {
          return jsonRes({
            success: true,
            data: {
              fields: { employeeCount: 99, industry: "제조업" },
              sources: {
                employeeCount: { files: ["4대보험.pdf"], docTypes: ["insurance"] },
                industry: { files: ["사업자등록증.pdf"], docTypes: ["bizreg"] },
              },
              conflicts: [],
              files: [{ name: "4대보험.pdf", status: "read", docType: "insurance", fields: ["employeeCount", "industry"] }],
            },
          });
        }
        if (url.includes("/diagnose")) {
          diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile);
          return jsonRes({ success: true, data: makeDiagnosis() });
        }
        return jsonRes({ success: true, data: { generatedAt: "", totalScanned: 0, totalProducts: 0, groups: [] } });
      }),
    );

    const app = new MiniReact();
    app.render(<ErpThreePaneScreen endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }} features={{ erpThreePane: true }} />);
    await flushMicrotasks();
    app.rerender();
    await searchCustomer(app, "업체A");

    const taxRow = findNode(app.tree, (n) => n.props["data-field"] === "tax");
    (findNode(taxRow!, (n) => n.type === "button" && textOf(n) === "지우기")!.props.onClick as () => void)();
    await flushMicrotasks();
    app.rerender();

    (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "직원 수")!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: "25" } });
    app.rerender();
    (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "직원 수")!.props.onBlur as () => void)();
    await flushMicrotasks();
    app.rerender();

    await searchCustomer(app, "업체B");
    await searchCustomer(app, "업체A");
    const backA = diagnoseBodies[diagnoseBodies.length - 1];
    expect(backA.taxDelinquent).toBeUndefined();
    expect(backA.employeeCount).toBe(25);

    (findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("서류로 채우기"))!.props.onClick as () => void)();
    app.rerender();
    const fileInput = findNode(app.tree, (n) => n.type === "input" && n.props.type === "file");
    await (fileInput!.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
      target: { files: [new File(["x"], "4대보험.pdf", { type: "application/pdf" })], value: "4대보험.pdf" },
    });
    await flushMicrotasks();
    app.rerender();

    const afterDoc = diagnoseBodies[diagnoseBodies.length - 1];
    expect(afterDoc.employeeCount).toBe(25);
    expect(afterDoc.industry).toBe("제조업");
    expect(textOf(app.tree)).toContain("서류와 직접 넣은 값이 달라요");
    app.unmount();
  });
});

describe("P2-8: 피드백 중복 클릭 잠금·loadError 제거·다른 verdictKind 토스트 undo 보호 + 돌파구 경합 차단", () => {
  it("중복 클릭 차단·loadError 제거·rule 토스트 undo가 ai 화면 saved를 덮지 않는다", async () => {
    let postCalls = 0;
    let resolvePost!: (r: Response) => void;
    const toasts: PolicyMatchToast[] = [];
    let getCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (method === "GET") {
          getCount += 1;
          if (getCount === 1) return Promise.resolve(jsonRes({ success: false, error: { message: "초기 조회 실패" } }, 500));
          return Promise.resolve(
            jsonRes({
              success: true,
              data: {
                items: [{ customerKey: "b:1118111111", announcementId: "a1", verdictKind: "ai", verdict: "possible", mark: "right", reason: "", updatedAt: "2026-12-31T03:00:00.000Z" }],
              },
            }),
          );
        }
        if (method === "POST") {
          postCalls += 1;
          return new Promise<Response>((r) => { resolvePost = r; });
        }
        return Promise.resolve(jsonRes({ success: true, data: { removed: true } }));
      }),
    );

    const app = new MiniReact();
    const base = { endpoint: "/api/policy-match/verdict-feedback", customerKey: "b:1118111111", announcementId: "a1", verdict: "possible" as const, notify: (t: PolicyMatchToast) => toasts.push(t) };
    app.render(<ErpVerdictFeedbackBox {...base} verdictKind="rule" />);
    await flushMicrotasks();
    app.rerender();
    expect(textOf(app.tree)).toContain("초기 조회 실패");

    const rightBtn = findNode(app.tree, (n) => n.type === "button" && textOf(n) === "맞음");
    void (rightBtn!.props.onClick as () => void)();
    void (rightBtn!.props.onClick as () => void)();
    expect(postCalls).toBe(1);

    resolvePost(jsonRes({ success: true, data: { customerKey: "b:1118111111", announcementId: "a1", verdictKind: "rule", verdict: "possible", mark: "right", reason: "", updatedAt: "2026-12-31T01:00:00.000Z" } }));
    await flushMicrotasks();
    app.rerender();
    expect(textOf(app.tree)).not.toContain("초기 조회 실패");

    const ruleUndo = toasts[toasts.length - 1]?.undo?.onClick;
    app.render(<ErpVerdictFeedbackBox {...base} verdictKind="ai" />);
    await flushMicrotasks();
    app.rerender();
    expect(textOf(app.tree)).toContain("알려 주셔서 고맙습니다");

    await ruleUndo!();
    await flushMicrotasks();
    app.rerender();
    expect(textOf(app.tree)).toContain("알려 주셔서 고맙습니다");
    app.unmount();
  });

  it("ErpPolicyDetail 돌파구 진행 중 AI 재판정 시 이전 돌파구 응답이 새 판정을 덮지 않는다", async () => {
    let resolveBt!: (r: Response) => void;
    let verdictCall = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/announcements/")) return Promise.resolve(jsonRes({ success: true, data: SAMPLE_DETAIL }));
        if (url.includes("/verdict")) {
          verdictCall += 1;
          return Promise.resolve(
            jsonRes({ success: true, data: { grade: "uncertain", explanation: `판정 ${verdictCall}`, checklist: [{ condition: "세금 체납 없음", status: "확인필요", note: "미확인" }] } }),
          );
        }
        if (url.includes("/breakthrough")) return new Promise<Response>((r) => { resolveBt = r; });
        return Promise.resolve(jsonRes({ success: true, data: {} }));
      }),
    );

    const app = new MiniReact();
    app.render(
      <ErpPolicyDetail
        item={makeItem("a1")}
        endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, verdictFeedback: undefined }}
        profile={{}}
        profileNonce={1}
        diagnoseItem={{
          announcementId: "a1", title: "운전자금", agency: "기관", category: "정책자금", applyEnd: null,
          applyPeriodText: "", grade: "uncertain", needsReview: false, failSummary: "",
          checks: { total: 1, pass: 0, fail: 0, unknown: 1, humanCheck: 0 },
        }}
        onFillField={() => {}}
      />,
    );
    await flushMicrotasks();
    app.rerender();

    await (findNode(app.tree, (n) => n.type === "button" && textOf(n) === "AI 정밀 판정")!.props.onClick as () => void)();
    await flushMicrotasks();
    app.rerender();
    void (findNode(app.tree, (n) => n.type === "button" && textOf(n) === "돌파구 찾기")!.props.onClick as () => void)();
    app.rerender();

    await (findNode(app.tree, (n) => n.type === "button" && textOf(n) === "AI 정밀 판정")!.props.onClick as () => void)();
    await flushMicrotasks();
    app.rerender();

    resolveBt(jsonRes({ success: true, data: { items: [{ condition: "세금 체납 없음", breakthrough: "이전 판정 돌파구", sources: [] }] } }));
    await flushMicrotasks();
    app.rerender();
    expect(textOf(app.tree)).not.toContain("이전 판정 돌파구");
    app.unmount();
  });
});

describe("P2-9: ErpPolicyListPane 서버 전체 건수(serverCountsForQuery) 및 topN=80 잘림 안내(cutNoticeOf)", () => {
  it("서버 집계 건수가 수신 배열 길이보다 크면 상단 건수에 서버 전체 건수와 잘림 안내를 표시한다", () => {
    const items = [makeItem("p1", "policy", "fit"), makeItem("p2", "policy", "unverified")];
    const payload: FundingMapPayload = {
      generatedAt: "2026-12-31T00:00:00.000Z",
      glance: { open: 150, soon: 0, grantFit: 0, grantMaxWon: null, minRate: null },
      profileGaps: [],
      unclassified: 0,
      groups: [{ group: "policy", total: 150, fit: 90, unverified: 60, excluded: 0, soon: 0, truncated: true, unclassifiedCounts: { fit: 0, unverified: 0, excluded: 0 }, items }],
    };
    const server = serverCountsForQuery(payload, "");
    const view = erpListViewOf(items, INITIAL_ERP_LIST_STATE, "", new Map(), { wide: true, server });
    expect(view.fitCount).toBe(90);
    expect(view.unverifiedCount).toBe(60);

    const html = htmlText(
      renderToStaticMarkup(
        <ErpPolicyListPane
          hasData busy={false} listError="" updatedText="" searchCut={null} query="" onQueryChange={() => {}}
          listState={INITIAL_ERP_LIST_STATE} onListStateChange={() => {}} view={view} diagnoseById={new Map()}
          showSources={false} isWide onRetry={() => {}} renderInlineDetail={() => null}
        />,
      ),
    );
    expect(html).toContain("맞는 정책 150개");
    expect(html).toContain("지원 가능 90개 · 확인 필요 60개");
    expect(html).toContain("150건 중 추천 순 앞쪽 2건만 불러왔어요");
  });
});
