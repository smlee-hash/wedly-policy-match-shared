import { afterEach, describe, expect, it, vi } from "vitest";
import ErpThreePaneScreen from "./ErpThreePaneScreen";
import ErpPolicyDetail from "./ErpPolicyDetail";
import ErpVerdictFeedbackBox from "./ErpVerdictFeedbackBox";
import { ERP_POLICY_MATCH_ENDPOINTS, type PolicyMatchToast } from "./endpoints";
import type { FundingItem } from "../../funding/funding-map";
import type { FundingMapPayload } from "../FundingMap";
import type { BusinessProfile } from "../../engine/match-engine";
import { MiniReact, findNode, flushMicrotasks, makeDiagnosis, mockJsonResponse as jsonRes, textOf } from "./erp-test-harness";

vi.mock("@wedly/ui-shared/design/search-field", () => import("./search-field-test-double"));

function makeFundingItem(refId: string, fitPass = 1): FundingItem {
  return {
    id: `a:${refId}`,
    refId,
    kind: "announcement",
    group: "policy",
    title: `공고 ${refId}`,
    agency: "예시기관",
    url: "https://example.kr/n",
    applyUrl: "https://example.kr/a",
    targetText: "",
    amountText: "최대 1억 원",
    amountMaxWon: 100_000_000,
    rateText: "",
    rateMin: null,
    deadline: { kind: "date", date: "2027-02-01", text: "2027.02.01", dDay: 10 },
    where: "",
    fit: Array.from({ length: fitPass }, (_, i) => ({ label: `조건${i + 1}`, verdict: "pass" as const, note: "충족" })),
    fitVerdict: "fit",
    humanCheck: 0,
    score: 90,
    why: "조건 충족",
    source: "smes24",
    isNew: false,
  };
}

function makeFundingPayload(items: FundingItem[]): FundingMapPayload {
  return {
    generatedAt: "2026-12-31T00:00:00.000Z",
    glance: { open: items.length, soon: 0, grantFit: 0, grantMaxWon: null, minRate: null },
    profileGaps: [],
    unclassified: 0,
    groups: [
      {
        group: "policy", total: items.length, fit: items.filter((i) => i.fitVerdict === "fit").length,
        unverified: items.filter((i) => i.fitVerdict === "unverified").length, excluded: 0, soon: 0,
        truncated: false, unclassifiedCounts: { fit: 0, unverified: 0, excluded: 0 }, items,
      },
    ],
  };
}

async function searchCustomer(app: MiniReact, query: string) {
  const input = findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "기존 고객 검색 (사업자번호 또는 상호)");
  (input!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: query } });
  app.rerender();
  await (findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("찾기"))!.props.onClick as () => Promise<void>)();
  await flushMicrotasks();
  app.rerender();
  await flushMicrotasks();
  app.rerender();
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("P1-1: 업체 전환·사업자번호/상호 수정 시 customerUploadKey·숨은 필드·draftsRef 교차 오염 차단", () => {
  it("고객 A 불러오기 → bizno 변경 후 서류 업로드 customerKey 비움 + 숨은 필드 제거 + 고객 B DB 오염 차단", async () => {
    const customerA: BusinessProfile = {
      companyName: "가나다식품",
      bizno: "111-81-11111",
      industry: "식품제조업",
      employeeCount: 12,
      loanUses: [{ agency: "신용보증기금", name: "신용보증기금", status: "in-use", source: "기업상태표" }],
      loanUsesComplete: true,
      loanDelinquentDays: 45,
      delinquentLenders: ["예시은행"],
      closedOrLongSuspended: true,
      closedDate: "2025-01-01",
    };
    const customerB: BusinessProfile = {
      companyName: "나다라테크",
      bizno: "222-81-22222",
      industry: "소프트웨어개발",
      employeeCount: 30,
    };
    const diagnoseBodies: BusinessProfile[] = [];
    const uploadedKeys: Array<FormDataEntryValue | null> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/prefill?query=")) {
          const q = decodeURIComponent(url.split("query=")[1] ?? "");
          return jsonRes({ success: true, data: q.includes("222") || q.includes("나다라") ? customerB : customerA });
        }
        if (url.includes("/document-prefill")) {
          uploadedKeys.push((init?.body as FormData).get("customerKey"));
          return jsonRes({ success: true, data: { fields: {}, sources: {}, conflicts: [], files: [{ name: "b.pdf", status: "read", docType: "bizreg", fields: [] }] } });
        }
        if (url.includes("/diagnose")) {
          diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile);
          return jsonRes({ success: true, data: makeDiagnosis() });
        }
        if (url.includes("/funding-map")) return jsonRes({ success: true, data: makeFundingPayload([makeFundingItem("a1")]) });
        return jsonRes({ success: false, error: { message: "not found" } }, 404);
      }),
    );

    const app = new MiniReact();
    app.render(<ErpThreePaneScreen endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }} features={{ erpThreePane: true }} />);
    await flushMicrotasks();
    app.rerender();

    await searchCustomer(app, "가나다식품");

    const bizInput = findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "사업자번호");
    (bizInput!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: "2228122222" } });
    app.rerender();
    (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "사업자번호")!.props.onBlur as () => void)();
    await flushMicrotasks();
    app.rerender();

    const afterBiz = diagnoseBodies[diagnoseBodies.length - 1];
    expect(afterBiz.loanUses).toBeUndefined();
    expect(afterBiz.loanDelinquentDays).toBeUndefined();
    expect(afterBiz.closedOrLongSuspended).toBeUndefined();
    expect(afterBiz.closedDate).toBeUndefined();

    (findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("서류로 채우기"))!.props.onClick as () => void)();
    app.rerender();
    const fileInput = findNode(app.tree, (n) => n.type === "input" && n.props.type === "file");
    await (fileInput!.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
      target: { files: [new File(["dummy"], "b.pdf", { type: "application/pdf" })], value: "b.pdf" },
    });
    await flushMicrotasks();
    expect(uploadedKeys[0]).toBeNull();

    await searchCustomer(app, "222-81-22222");
    const afterB = diagnoseBodies[diagnoseBodies.length - 1];
    expect(afterB.companyName).toBe("나다라테크");
    expect(afterB.industry).toBe("소프트웨어개발");
    expect(afterB.employeeCount).toBe(30);
    app.unmount();
  });

  it("고객 A 불러오기 → 상호만 변경하면 이전 bizno·customerUploadKey·숨은 필드가 모두 비워진다", async () => {
    const customerA: BusinessProfile = { companyName: "가나다식품", bizno: "111-81-11111", loanDelinquentDays: 10, closedOrLongSuspended: true };
    const diagnoseBodies: BusinessProfile[] = [];
    const uploadedKeys: Array<FormDataEntryValue | null> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/prefill?query=")) return jsonRes({ success: true, data: customerA });
        if (url.includes("/document-prefill")) {
          uploadedKeys.push((init?.body as FormData).get("customerKey"));
          return jsonRes({ success: true, data: { fields: {}, sources: {}, conflicts: [], files: [] } });
        }
        if (url.includes("/diagnose")) {
          diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile);
          return jsonRes({ success: true, data: makeDiagnosis() });
        }
        return jsonRes({ success: true, data: makeFundingPayload([]) });
      }),
    );

    const app = new MiniReact();
    app.render(<ErpThreePaneScreen endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }} features={{ erpThreePane: true }} />);
    await flushMicrotasks();
    app.rerender();

    await searchCustomer(app, "가나다식품");
    const nameInput = findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "상호");
    (nameInput!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: "신규회사B" } });
    app.rerender();
    (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "상호")!.props.onBlur as () => void)();
    await flushMicrotasks();
    app.rerender();

    const last = diagnoseBodies[diagnoseBodies.length - 1];
    expect(last.companyName).toBe("신규회사B");
    expect(last.bizno).toBeUndefined();
    expect(last.loanDelinquentDays).toBeUndefined();
    expect(last.closedOrLongSuspended).toBeUndefined();

    (findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("서류로 채우기"))!.props.onClick as () => void)();
    app.rerender();
    const fileInput = findNode(app.tree, (n) => n.type === "input" && n.props.type === "file");
    await (fileInput!.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
      target: { files: [new File(["x"], "x.pdf", { type: "application/pdf" })], value: "x.pdf" },
    });
    await flushMicrotasks();
    expect(uploadedKeys[0]).toBeNull();
    app.unmount();
  });
});

describe("P1-2: 업체 전환 시 이전 diagnosis 초기화 및 /diagnose 실패 노출", () => {
  it("고객 A 진단 성공 후 고객 B 전환(/funding-map 200, /diagnose 500) 시 고객 A checks가 섞이지 않고 오류가 표시된다", async () => {
    const customerA: BusinessProfile = { companyName: "업체A", bizno: "111-81-11111" };
    const customerB: BusinessProfile = { companyName: "업체B", bizno: "222-81-22222" };
    const itemA1 = makeFundingItem("a1", 1);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/prefill?query=")) {
          const q = decodeURIComponent(url.split("query=")[1] ?? "");
          return jsonRes({ success: true, data: q.includes("업체B") ? customerB : customerA });
        }
        if (url.includes("/diagnose")) {
          const p = (JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile;
          if (p.companyName === "업체B") return jsonRes({ success: false, error: { message: "진단 서버 일시 오류" } }, 500);
          return jsonRes({
            success: true,
            data: makeDiagnosis([
              {
                announcementId: "a1",
                title: "공고 a1",
                agency: "예시기관",
                category: "정책자금",
                applyEnd: null,
                applyPeriodText: "",
                grade: "possible",
                needsReview: false,
                failSummary: "",
                checks: { total: 4, pass: 4, fail: 0, unknown: 0, humanCheck: 0 },
              },
            ]),
          });
        }
        if (url.includes("/funding-map")) return jsonRes({ success: true, data: makeFundingPayload([itemA1]) });
        return jsonRes({ success: true, data: {} });
      }),
    );

    const app = new MiniReact();
    app.render(<ErpThreePaneScreen endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }} features={{ erpThreePane: true }} />);
    await flushMicrotasks();
    app.rerender();

    await searchCustomer(app, "업체A");
    expect(textOf(app.tree)).toContain("4개 중 4개 맞음");

    await searchCustomer(app, "업체B");
    const screenText = textOf(app.tree);
    expect(screenText).not.toContain("4개 중 4개 맞음");
    expect(screenText).toContain("진단 서버 일시 오류");
    app.unmount();
  });
});

describe("P1-3: 언마운트된 ErpPolicyDetail 미취소 폴링 차단 및 리렌더 재호출 차단", () => {
  it("pending 응답 전 공고 a2로 전환되면 a1 추가 fetch 0회, 부모 parseError 새 참조 리렌더 시 a2 재호출 0회", async () => {
    vi.useFakeTimers();
    let resolveA1!: (r: Response) => void;
    const calledUrls: string[] = [];
    const makeDetail = (id: string, structureStatus: string) => ({
      id, source: "smes24", title: `공고 ${id}`, agency: "기관", category: "정책자금", region: "경기",
      summary: "", targetText: "", applyStart: null, applyEnd: null, applyPeriodText: "상시",
      url: `https://example.kr/${id}`, status: "open", attachments: [], structure: {},
      structureStatus, structuredAt: null, applyMethod: "", contact: "", receiptSiteUrl: "",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes("/announcements/a1")) return new Promise<Response>((r) => { resolveA1 = r; });
        return Promise.resolve(jsonRes({ success: true, data: makeDetail("a2", "done") }));
      }),
    );

    const app = new MiniReact();
    const item1 = makeFundingItem("a1");
    const item2 = makeFundingItem("a2");
    app.render(
      <ErpPolicyDetail
        key="manual:a:a1"
        item={item1}
        endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, verdictFeedback: undefined }}
        features={{ parseError: () => "오류1" }}
        profile={{}}
        profileNonce={1}
        diagnoseItem={null}
        onFillField={() => {}}
      />,
    );
    expect(calledUrls.filter((u) => u.includes("/announcements/a1"))).toHaveLength(1);

    app.render(
      <ErpPolicyDetail
        key="manual:a:a2"
        item={item2}
        endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, verdictFeedback: undefined }}
        features={{ parseError: () => "오류2" }}
        profile={{}}
        profileNonce={1}
        diagnoseItem={null}
        onFillField={() => {}}
      />,
    );
    await flushMicrotasks();

    resolveA1(jsonRes({ success: true, data: makeDetail("a1", "pending") }));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(35_000);
    expect(calledUrls.filter((u) => u.includes("/announcements/a1"))).toHaveLength(1);

    const a2Before = calledUrls.filter((u) => u.includes("/announcements/a2")).length;
    app.render(
      <ErpPolicyDetail
        key="manual:a:a2"
        item={item2}
        endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, verdictFeedback: undefined }}
        features={{ parseError: () => "새 참조 오류" }}
        profile={{}}
        profileNonce={1}
        diagnoseItem={null}
        onFillField={() => {}}
      />,
    );
    await flushMicrotasks();
    expect(calledUrls.filter((u) => u.includes("/announcements/a2")).length).toBe(a2Before);
    app.unmount();
  });
});

describe("P1-4: ErpVerdictFeedbackBox useEffect 재실행 시 busy 영구 잠금 차단", () => {
  it("POST 미완료 중 verdictKind rule→ai 변경 후 앞 POST가 끝나도 단추가 풀리고 새 제출이 성공한다", async () => {
    let resolveFirstPost!: (r: Response) => void;
    let postCount = 0;
    const toasts: PolicyMatchToast[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (method === "GET") return Promise.resolve(jsonRes({ success: true, data: { items: [] } }));
        if (method === "POST") {
          postCount += 1;
          if (postCount === 1) return new Promise<Response>((r) => { resolveFirstPost = r; });
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return Promise.resolve(jsonRes({ success: true, data: { ...body, updatedAt: "2026-12-31T02:00:00.000Z" } }));
        }
        return Promise.resolve(jsonRes({ success: true, data: { removed: true } }));
      }),
    );

    const app = new MiniReact();
    const base = {
      endpoint: "/api/policy-match/verdict-feedback",
      customerKey: "b:1118111111",
      announcementId: "a1",
      verdict: "possible" as const,
      notify: (t: PolicyMatchToast) => toasts.push(t),
    };
    app.render(<ErpVerdictFeedbackBox {...base} verdictKind="rule" />);
    await flushMicrotasks();
    app.rerender();

    void (findNode(app.tree, (n) => n.type === "button" && textOf(n) === "맞음")!.props.onClick as () => void)();
    app.rerender();

    app.render(<ErpVerdictFeedbackBox {...base} verdictKind="ai" />);
    await flushMicrotasks();
    app.rerender();

    resolveFirstPost(
      jsonRes({
        success: true,
        data: { customerKey: "b:1118111111", announcementId: "a1", verdictKind: "rule", verdict: "possible", mark: "right", reason: "", updatedAt: "2026-12-31T01:00:00.000Z" },
      }),
    );
    await flushMicrotasks();
    app.rerender();

    const aiRightBtn = findNode(app.tree, (n) => n.type === "button" && textOf(n) === "맞음");
    expect(aiRightBtn?.props.disabled).toBe(false);
    await (aiRightBtn!.props.onClick as () => void)();
    await flushMicrotasks();
    app.rerender();

    expect(postCount).toBe(2);
    expect(textOf(app.tree)).toContain("알려 주셔서 고맙습니다");
    expect(toasts.some((t) => t.tone === "success")).toBe(true);
    app.unmount();
  });
});
