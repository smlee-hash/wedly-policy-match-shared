import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ErpThreePaneScreen from "./ErpThreePaneScreen";
import { ErpPolicyDetailView, type ErpDetailData } from "./ErpPolicyDetailView";
import { ERP_POLICY_MATCH_ENDPOINTS } from "./endpoints";
import { companyValueLine, companyValueOf } from "./erp-company-value";
import { mergeConditionRows } from "./detail-structured";
import type { BusinessProfile } from "../../engine/match-engine";
import { MiniReact, findNode, flushMicrotasks, mockJsonResponse, textOf } from "./erp-test-harness";

vi.mock("@wedly/ui-shared/design/search-field", () => import("./search-field-test-double"));

const COMPANY: BusinessProfile = {
  companyName: "예시상사", bizno: "111-81-11111", industry: "금속 가공 제조업", region: "경기", businessAddress: "경기 화성시",
  foundedDate: "2021-03-02", lastYearRevenueKrw: 1_245_000_000, employeeCount: 12, companyScale: "소상공인", taxDelinquent: false,
  certTypes: ["벤처"], patentCount: 2, existingLoanBalanceManwon: 3000, creditScoreNice: 820, creditScoreKcb: 790,
};

const DETAIL: ErpDetailData = {
  id: "a1", source: "smes24", title: "운전자금 융자", agency: "예시진흥공단", category: "정책자금", region: "",
  summary: "", targetText: "", applyStart: null, applyEnd: null, applyPeriodText: "상시",
  url: "https://example.kr/a1", status: "open", attachments: [],
  structure: {
    conditions: [
      { key: "revenueMaxKrw", op: "lte", value: 2_000_000_000, rawText: "연매출 20억 이하", machineReadable: true },
      { key: "employeeMin", op: "gte", value: 20, rawText: "직원 20명 이상", machineReadable: true },
      { key: "noTaxDelinquency", op: "eq", value: true, rawText: "세금 체납이 없어야 함", machineReadable: true },
    ],
    humanCheck: [], documents: [], verified: true,
  },
  structureStatus: "done", structuredAt: "2026-12-28T00:00:00.000Z", applyMethod: "", contact: "", receiptSiteUrl: "",
};

function detailHtml(detail: Partial<ErpDetailData>, profile: BusinessProfile): string {
  return renderToStaticMarkup(
    <ErpPolicyDetailView
      detail={{ ...DETAIL, ...detail }} tab="판정" onTabChange={() => {}} profile={profile} fitVerdict="unverified"
      diagnoseItem={null} endpoints={ERP_POLICY_MATCH_ENDPOINTS} verdict={null} verdictBusy={false} verdictNote=""
      onRunVerdict={() => {}} btItems={null} btBusy={false} btNote="" onRunBreakthrough={() => {}}
      onRetryBreakthrough={() => {}} onAskInstructor={() => {}} onFillField={() => {}}
    />,
  ).replace(/<!-- -->/g, "");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("조건 대조 줄의 「이 업체: 값」(PM14)", () => {
  it("맞음·안 맞음 줄에는 업체 값이 나온다 — 값을 아는데 「모름」이라 하지 않는다", () => {
    const html = detailHtml({}, COMPANY);
    expect(html).toContain("이 업체: 12억 4,500만원");
    expect(html).toContain("이 업체: 12명 · 직원 20명 이상만");
    expect(html).toContain("이 업체: 체납 없음");
    expect(html).not.toContain("이 업체: 모름");
  });

  it("업체 값이 비어 있으면 「이 업체: 모름」만 적고 「미입력」을 겹쳐 적지 않는다", () => {
    const html = detailHtml({}, {});
    expect(html.split("이 업체: 모름<").length - 1).toBe(3);
    expect(html).not.toContain("미입력");
  });

  it("조건마다 견준 칸의 값을 고른다", () => {
    expect(companyValueOf(COMPANY, "region")).toBe("경기 화성시");
    expect(companyValueOf({ region: "경기", regionSigungu: "화성시" }, "region")).toBe("경기 화성시");
    expect(companyValueOf(COMPANY, "industry")).toBe("금속 가공 제조업");
    expect(companyValueOf(COMPANY, "excludedIndustry")).toBe("금속 가공 제조업");
    expect(companyValueOf(COMPANY, "businessAgeMaxYears")).toBe("2021-03-02 설립");
    expect(companyValueOf(COMPANY, "certRequired")).toBe("벤처");
    expect(companyValueOf(COMPANY, "patentRequired")).toBe("2건");
    expect(companyValueOf({ patentCount: 0 }, "patentRequired")).toBe("없음");
    expect(companyValueOf({ hasPatent: true }, "patentRequired")).toBe("있음");
    expect(companyValueOf(COMPANY, "creditScoreMin")).toBe("NICE 820점 · KCB 790점");
    expect(companyValueOf({ creditScore: 700 }, "creditScoreMin")).toBe("700점");
    expect(companyValueOf(COMPANY, "hasExistingLoan")).toBe("3,000만원");
    expect(companyValueOf({ existingLoanBalanceManwon: 0 }, "hasExistingLoan")).toBe("없음");
    expect(companyValueOf({ hasExistingLoan: true }, "hasExistingLoan")).toBe("있음");
    expect(companyValueOf(COMPANY, "isCorporation")).toBe("법인");
    expect(companyValueOf({ bizno: "111-22-11111" }, "isCorporation")).toBe("개인사업자");
    expect(companyValueOf({ orgTypes: ["사회적기업"] }, "targetOrg", { values: ["사회적기업"], verdict: "pass" })).toBe("사회적기업");
    expect(companyValueOf({ lastYearRevenueKrw: 0 }, "revenueMaxKrw")).toBe("0만원");
  });

  it("규모 칸이 비어도 직원 수·매출로 가렸으면 그 값을 근거로 보인다", () => {
    const small = { values: ["소상공인"], verdict: "pass" } as const;
    expect(companyValueOf({ employeeCount: 3, lastYearRevenueKrw: 300_000_000 }, "companyScale", small)).toBe("직원 3명 · 작년 매출 3억원");
    expect(companyValueOf({}, "companyScale", small)).toBeNull();
  });

  it("적어 둔 규모가 아니라 직원 수·매출로 갈렸으면 그 값을 보인다", () => {
    const p: BusinessProfile = { companyScale: "중소기업", employeeCount: 3, lastYearRevenueKrw: 300_000_000, industry: "도소매업" };
    expect(companyValueOf(p, "companyScale", { values: ["소상공인"], verdict: "pass" })).toBe("직원 3명 · 작년 매출 3억원 · 도소매업");
    // 적어 둔 규모가 대상 안이면 그 규모가 근거다.
    expect(companyValueOf(p, "companyScale", { values: ["중소기업"], verdict: "pass" })).toBe("중소기업");
    // 직원 수만으로 못 가렸으면 판정은 적어 둔 규모로 남는다.
    expect(companyValueOf({ companyScale: "중소기업", employeeCount: 3 }, "companyScale", { values: ["소상공인"], verdict: "fail" })).toBe("중소기업");
    const html = detailHtml({ structure: { ...DETAIL.structure!, conditions: [
      { key: "companyScale", op: "in", value: ["소상공인"], rawText: "소상공인", machineReadable: true },
    ] } }, p);
    expect(html).toContain("이 업체: 직원 3명 · 작년 매출 3억원 · 도소매업");
    expect(html).not.toContain("이 업체: 중소기업");
  });

  it("업종만 아는 업체의 규모 줄은 「모름」이다 — 업종 혼자서는 규모를 가르지 않는다", () => {
    const row = { label: "기업 규모", condition: "소상공인", key: "companyScale", values: ["소상공인"], verdict: "unknown", evidence: "기업 규모 미입력" } as const;
    expect(companyValueLine(row, { industry: "금속 가공 제조업" })).toBe("모름");
    expect(companyValueOf({ industry: "도소매업", orgTypes: ["여성기업"] }, "targetOrg", { values: ["소상공인"], verdict: "unknown" })).toBe("여성기업");
    expect(companyValueOf({ industry: "도소매업", employeeCount: 7 }, "companyScale", row)).toBe("직원 7명 · 도소매업");
    // 소공인은 직원 수와 업종만 본다 — 매출이 있어도 직원 수가 비면 업종만 남는다.
    expect(companyValueOf({ industry: "도소매업", lastYearRevenueKrw: 300_000_000 }, "companyScale", { ...row, values: ["소공인"] })).toBeNull();
  });

  it("기계 대조가 꺼진 규모 줄은 적어 둔 규모를 보인다 — 직원 수·매출은 판정이 보지 않았다", () => {
    const off = { values: ["소상공인"], verdict: "unknown", machineOff: true } as const;
    const numbers = { employeeCount: 3, lastYearRevenueKrw: 300_000_000 };
    expect(companyValueOf({ ...numbers, companyScale: "중소기업" }, "companyScale", off)).toBe("중소기업");
    expect(companyValueOf(numbers, "companyScale", off)).toBe("직원 3명 · 작년 매출 3억원");
  });

  it("규모 이름에 따라 판정이 본 칸만 보인다", () => {
    const p: BusinessProfile = { employeeCount: 3, lastYearRevenueKrw: 300_000_000, foundedDate: "2021-03-02", industry: "도소매업", bizno: "111-81-11111" };
    expect(companyValueOf(p, "companyScale", { values: ["중소기업"], verdict: "pass" })).toBe("작년 매출 3억원");
    expect(companyValueOf(p, "companyScale", { values: ["소공인"], verdict: "fail" })).toBe("직원 3명 · 도소매업");
    expect(companyValueOf(p, "companyScale", { values: ["중견기업", "창업기업"], verdict: "pass" }, new Date("2027-01-01T00:00:00Z"))).toBe("2021-03-02 설립");
    expect(companyValueOf(p, "companyScale", { values: ["여성기업"], verdict: "unknown" })).toBeNull();
  });

  it("대상 유형은 판정이 본 것만 보인다 — 기업 형태가 비면 규모로 대신하지 않는다", () => {
    const social = { label: "대상 유형", condition: "사회적기업 판로 지원사업", key: "targetOrg", values: ["사회적기업"], verdict: "unknown", evidence: "기업 형태 미입력 — 자격 확인 필요" } as const;
    expect(companyValueLine(social, { companyScale: "소상공인", employeeCount: 12, lastYearRevenueKrw: 1_245_000_000 })).toBe("모름 · 자격 확인 필요");
    const html = detailHtml({ title: "사회적기업 판로 지원사업" }, { ...COMPANY, orgTypes: undefined });
    expect(html).toContain("이 업체: 모름 · 자격 확인 필요");
    expect(html).not.toContain("이 업체: 소상공인");

    const women: BusinessProfile = { orgTypes: ["여성기업"], employeeCount: 3, lastYearRevenueKrw: 300_000_000, foundedDate: "2021-03-02" };
    expect(companyValueOf(women, "targetOrg", { values: ["소상공인"], verdict: "pass" })).toBe("직원 3명 · 작년 매출 3억원");
    expect(companyValueOf(women, "targetOrg", { values: ["예비창업자"], verdict: "fail" })).toBe("2021-03-02 설립");
    expect(companyValueOf(women, "targetOrg", { values: ["장애인기업"], verdict: "unknown" })).toBe("여성기업");
    expect(companyValueOf(women, "targetOrg", { values: ["기업"], verdict: "pass" })).toBe("업체면 모두 해당");
    expect(companyValueOf({ orgTypes: ["협동조합"], employeeCount: 3 }, "targetOrg", { values: ["사회적기업"], verdict: "fail" })).toBe("협동조합");
  });

  it("기계 대조가 꺼진 「예비창업자」 줄은 설립일로 갈렸으니 기업 형태가 있어도 설립일을 보인다", () => {
    const html = detailHtml({ title: "유치사업자 및 예비창업자 모집" }, { certTypes: ["사회적기업"], foundedDate: "2021-03-02" });
    expect(html).toContain("이 업체: 2021-03-02 설립 · 대상: 예비창업자");
    expect(html).not.toContain("이 업체: 사회적기업");
    // 규모·설립일로 볼 것이 없는 이름이면 기업 형태가 견줄 값이다.
    const off = { values: ["사회적기업"], machineOff: true } as const;
    expect(companyValueOf({ orgTypes: ["사회적기업"] }, "targetOrg", { ...off, verdict: "pass" })).toBe("사회적기업");
    expect(companyValueOf({ orgTypes: ["사회적기업"] }, "targetOrg", { ...off, verdict: "unknown" })).toBe("사회적기업");
  });

  it("매출을 만원으로 줄여 적으면 「약」을 붙인다 — 조건 경계에서 글과 판정이 어긋나 보이지 않게", () => {
    expect(companyValueOf({ lastYearRevenueKrw: 2_000_003_512 }, "revenueMaxKrw")).toBe("약 20억원");
    expect(companyValueOf({ lastYearRevenueKrw: 2_000_000_000 }, "revenueMaxKrw")).toBe("20억원");
  });

  it("까닭은 값 뒤에 잇고, 칸이 없는 조건은 판정 글을 그대로 쓴다", () => {
    const row = { label: "", condition: "조건", evidence: "" };
    expect(companyValueLine({ ...row, key: "region", verdict: "fail", evidence: "대상 지역: 부산" }, COMPANY)).toBe("경기 화성시 · 대상 지역: 부산");
    expect(companyValueLine({ ...row, key: "region", verdict: "unknown", evidence: "소재지 미입력" }, {})).toBe("모름");
    expect(companyValueLine({ ...row, key: "region", verdict: "unknown", evidence: "아직 정해지지 않은 조건" }, {})).toBe("모름 · 아직 정해지지 않은 조건");
    expect(companyValueLine({ ...row, key: "debtDelinquency", verdict: "fail", evidence: "대출 연체 없음" }, {})).toBe("대출 연체 없음");
    const overdue = "대출 연체 5일(10일 미만) — 폐업·6개월 이상 휴업·세금 체납 여부를 확인하세요";
    expect(companyValueLine({ ...row, key: "debtDelinquency", verdict: "unknown", evidence: overdue }, {})).toBe(overdue);
    const noDays = "대출 연체 일수 미입력 — 기업상태표에서 확인하세요";
    expect(companyValueLine({ ...row, key: "debtDelinquency", verdict: "unknown", evidence: noDays }, {})).toBe(noDays);
    expect(companyValueLine({ ...row, key: "guaranteeInUse", verdict: "unknown", evidence: "보증 재단 지역 확인" }, {})).toBe("보증 재단 지역 확인");
    expect(companyValueLine({ ...row, key: "industry", verdict: "unknown", evidence: "업종 미입력 — 제외 업종인지 확인하세요" }, {})).toBe("모름 · 제외 업종인지 확인하세요");
    expect(companyValueLine({ ...row, verdict: "unknown", evidence: "대표자 나이 모름" }, COMPANY)).toBe("대표자 나이 모름");
    expect(companyValueLine({ ...row, verdict: "unknown", evidence: "대표자 생년월일 미입력" }, {})).toBe("대표자 생년월일 미입력");
    expect(companyValueLine({ ...row, verdict: "pass" }, COMPANY)).toBe("모름");
  });

  it("합친 줄은 조건 열쇠를 들고 있고, AI 에서만 온 줄에는 없다", () => {
    const rows = mergeConditionRows(
      [{ condition: { key: "employeeMin", op: "gte", value: 5, rawText: "직원 5명 이상", machineReadable: true }, verdict: "pass", note: "" }],
      [{ condition: "만 39세 이하 대표자 우대", status: "확인필요", note: "대표자 나이 모름" }],
    );
    expect(rows.map((r) => r.key)).toEqual(["employeeMin", undefined]);
  });
});

describe("머리 줄의 마감(PM12)", () => {
  it("예산 소진형은 「늘 받음」이 아니라 「예산 소진 시까지」다", () => {
    const html = detailHtml({ applyPeriodText: "예산 소진시까지" }, COMPANY);
    expect(html).toContain("예산 소진 시까지");
    expect(html).not.toContain("늘 받음");
  });

  it("기간을 모르거나 이미 끝난 공고를 「늘 받음」이라 하지 않는다 — 목록 카드와 같은 말", () => {
    const blank = detailHtml({ applyPeriodText: "" }, COMPANY);
    expect(blank).toContain("기간 미기재");
    expect(blank).not.toContain("늘 받음");
    expect(blank).not.toContain("늘 접수");
    const closed = detailHtml({ applyPeriodText: "예산 소진시까지", status: "closed" }, COMPANY);
    expect(closed).toContain("마감됨");
    expect(closed).not.toContain("예산 소진 시까지");
    expect(detailHtml({ applyPeriodText: "세부사업별 상이" }, COMPANY)).toContain("세부사업별 상이");
  });

  it("마감이 없으면 「늘 받음」, 날짜가 있으면 「n월 n일(요일) 마감」이다", () => {
    expect(detailHtml({}, COMPANY)).toContain("늘 받음");
    expect(detailHtml({ applyEnd: "2027-02-01T14:59:59.000Z", applyPeriodText: "2027.01.02 ~ 2027.02.01" }, COMPANY)).toContain("2월 1일(월) 마감");
  });
});

describe("정책 목록을 못 불러왔을 때 오른쪽 칸(PM22)", () => {
  it("불러오는 중이라는 말을 남기지 않고 못 불러왔다고 적는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => mockJsonResponse({ success: false, error: { code: "FAILED", message: "정책 목록을 불러오지 못했습니다" } }, 500)));
    const app = new MiniReact();
    app.render(
      <ErpThreePaneScreen endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }} features={{ erpThreePane: true }} />,
    );
    await flushMicrotasks();
    app.rerender();
    const pane = findNode(app.tree, (n) => n.props["data-area"] === "erp-detail-pane");
    expect(textOf(pane!)).not.toContain("불러오는 중");
    expect(textOf(pane!)).toContain("정책 목록을 불러오지 못해 상세를 열 수 없습니다");
  });

  it("맞춰보기 요청만 먼저 실패하고 목록은 아직 받는 중이면 「불러오는 중」으로 둔다", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => String(url).includes(ERP_POLICY_MATCH_ENDPOINTS.fundingMap!)
      ? new Promise(() => {})
      : Promise.resolve(mockJsonResponse({ success: false, error: { code: "FAILED", message: "맞춰보기를 하지 못했습니다" } }, 500))));
    const app = new MiniReact();
    app.render(
      <ErpThreePaneScreen endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }} features={{ erpThreePane: true }} />,
    );
    await flushMicrotasks();
    app.rerender(); // 업체 정보를 읽은 뒤 목록을 부른다
    await flushMicrotasks();
    app.rerender();
    const pane = findNode(app.tree, (n) => n.props["data-area"] === "erp-detail-pane");
    expect(textOf(pane!)).toContain("정책 목록을 불러오는 중입니다");
    expect(textOf(pane!)).not.toContain("불러오지 못해");
  });
});
