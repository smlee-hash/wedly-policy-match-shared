import { describe, expect, it, vi } from "vitest";
import { buildFundingMap } from "../build/funding-map-build";
import { normalizeBojo24Item } from "../collect/sources/bojo24";
import { classifyFundingGroup } from "../funding/funding-group";
import { toAnnouncementDetail, type AnnouncementDetailRow } from "../serve/announcement-detail";
import { loadOpenAnnouncements, resetOpenAnnouncementsCache } from "../serve/open-announcements";
import {
  DEBT_TRACK_CONCERN,
  DEBT_TRACK_INSOLVENT,
  NEW_START_FUND_BOJO24_SOURCE_ID,
  debtProgramOf,
  matchedExcludedIndustry,
} from "./debt-program";
import { reviewEligibility } from "./eligibility-review";
import { matchAnnouncement, parseBusinessProfile, readStoredStructure, type BusinessProfile } from "./match-engine";
import { usedProfileSummary } from "./profile-summary";
import { fitVerdictOf } from "./recommend-score";
import { withRegionConditions } from "./region-augment";
import { visibleConditionChecks } from "./visible-checks";
import { classifyWedlyCategory } from "./wedly-category";

/** 운영 DB 실제 cmt9u0ofo00mn9s29o4gpeynb 구조 그대로(2026-12-07 조회). */
const LIVE_NEW_START_FUND_ROW = {
  id: "cmt9u0ofo00mn9s29o4gpeynb",
  source: "bojo24",
  sourceId: NEW_START_FUND_BOJO24_SOURCE_ID,
  title: "소상공인·자영업자 새출발기금 채무조정 프로그램",
  agency: "한국자산관리공사",
  region: "",
  wedlyCategory: "기타",
  fundingGroup: "",
  applyStart: null as Date | null,
  applyEnd: null as Date | null,
  applyPeriodText: "2022.10.04~2026.12.31",
  url: "https://www.gov.kr/portal/rcvfvrSvc/dtlEx/B01000300013",
  dedupKey: "소상공인자영업자새출발기금채무조정프로그램|한국자산관리공사",
  structureStatus: "done",
  amountText: "",
  amountMaxWon: null as bigint | null,
  rateText: "",
  rateMin: null as number | null,
  firstSeenAt: new Date("2026-08-26T00:00:00Z"),
  ruleStructure: null,
  structure: {
    verified: true,
    aiSummary: {
      scale: "",
      target: "코로나 기간(2020.4월 ~ 2025.6월) 중 사업을 영위한(휴업 및 폐업 포함) 법인 소상공인과 자영업자",
      purpose: "소상공인·자영업자 채무조정 프로그램 '새출발기금'",
      scaleItems: [],
    },
    documents: [],
    conditions: [
      {
        op: "in",
        key: "companyScale",
        value: ["소상공인", "자영업자"],
        rawText:
          "새출발기금은 코로나 기간(2020.4월 ~ 2025.6월) 중 사업을 영위한(휴업 및 폐업 포함) 법인 소상공인과 자영업자가 보유한 협약 금융회사의 대출을 상환능력 회복 속도에 맞추어 조정",
        machineReadable: true,
      },
    ],
    humanCheck: [
      "새출발기금은 코로나 기간(2020.4월 ~ 2025.6월) 중 사업을 영위한(휴업 및 폐업 포함) 법인 소상공인과 자영업자가 보유한 협약 금융회사의 대출을 상환능력 회복 속도에 맞추어 조정",
    ],
    regionScope: "all",
    industryScope: "all",
    benefitSummary: "협약 금융회사 대출을 상환능력 회복 속도에 맞추어 조정",
    supportAmountText: "",
  },
};

const NOW = new Date("2026-12-07T02:00:00Z");

const BASE_ELIGIBLE_PROFILE: BusinessProfile = {
  companyName: "맛있는식당",
  bizno: "123-01-45678", // 개인사업자
  industry: "한식 일반 음식점업",
  region: "서울",
  foundedDate: "2022-03-15",
  companyScale: "소상공인",
  employeeCount: 3,
  lastYearRevenueKrw: 180_000_000,
  hasExistingLoan: true,
};

function evaluateNewStartFund(profile: BusinessProfile) {
  const { structure, match, shown } = visibleConditionChecks(
    LIVE_NEW_START_FUND_ROW.structure,
    LIVE_NEW_START_FUND_ROW,
    profile,
    NOW,
  );
  const review = reviewEligibility({
    kind: "announcement",
    group: "urgent",
    title: LIVE_NEW_START_FUND_ROW.title,
    source: LIVE_NEW_START_FUND_ROW.source,
    profile,
    now: NOW,
    checks: match.checks,
    humanCheckTexts: match.humanCheck,
    structure,
    ruleOnly: false,
    needsReview: false,
    amountText: "",
    placeOrgs: [LIVE_NEW_START_FUND_ROW.agency],
  });
  const recommendVerdict = fitVerdictOf(match.checks, {
    title: LIVE_NEW_START_FUND_ROW.title,
    profile,
    humanCheckTexts: match.humanCheck,
    ruleOnly: false,
    requireIndustryScope: true,
    industryScope: structure.industryScope,
    regionScope: structure.regionScope,
  });
  return { structure, match, shown, review, recommendVerdict };
}

describe("채무조정 신청 공고 식별 및 후속·연계 공고 제외(전수 점검)", () => {
  it("새출발기금과 특별채무조정 캠페인을 채무조정 신청 공고로 식별한다", () => {
    expect(debtProgramOf({ title: "소상공인·자영업자 새출발기금 채무조정 프로그램" })).toEqual({ kind: "new-start-fund" });
    expect(debtProgramOf({ source: "bojo24", sourceId: NEW_START_FUND_BOJO24_SOURCE_ID, title: "제목 변경" })).toEqual({
      kind: "new-start-fund",
    });
    expect(debtProgramOf({ title: "세종신용보증재단 2026년 하반기 특별채무조정캠페인 실시" })).toEqual({
      kind: "debt-restructuring",
    });
    expect(debtProgramOf({ title: "신용보증기금 특별 채무조정 캠페인 안내" })).toEqual({
      kind: "debt-restructuring",
    });
  });

  it.each([
    "[강원] 2026년 소상공인ㆍ자영업자 재기 지원사업 참여자 모집 공고(새출발기금 협업)",
    "2026년 희망리턴패키지 새출발기금 연계 재기 지원",
    "채무조정완료자 보증",
    "햇살론119",
    "2026년 새출발 재기지원 (휴·폐업 사업주형) 재기 지원(사업정리비 및 교육비) 모집 공고",
    "충청남도 금융복지 지원사업",
    "신용취약소상공인자금",
    "재도전 희망 특례보증 지원",
    "2026년 희망리턴패키지 원스톱폐업지원 소상공인 모집 공고",
    "소상공인 채무조정 컨설팅",
  ])("후속·연계·보증·재기 공고 「%s」는 채무조정 신청 규칙을 씌우지 않는다", (title) => {
    expect(debtProgramOf({ title })).toBeNull();
  });
});

describe("새출발기금 정상 동작 기준(NO.781 §5)", () => {
  it("1) 연체 90일 이상 · 2020.4~2025.6 영업 · 제외 업종 아님 → 「부실차주 · 원금 감면」으로 추천(fit)", () => {
    const p: BusinessProfile = {
      ...BASE_ELIGIBLE_PROFILE,
      loanDelinquentDays: 95,
      delinquentLenders: ["국민은행", "신한은행"],
    };
    const { match, review, recommendVerdict } = evaluateNewStartFund(p);
    expect(review.verdict).toBe("fit");
    expect(review.stepLabel).toBe(DEBT_TRACK_INSOLVENT);
    expect(recommendVerdict).toBe("fit");
    const debtCheck = match.checks.find((c) => c.condition.key === "debtDelinquency");
    expect(debtCheck?.verdict).toBe("pass");
    expect(debtCheck?.note).toContain(DEBT_TRACK_INSOLVENT);
    expect(debtCheck?.note).toContain("95일");
    expect(debtCheck?.note).toContain("국민은행·신한은행");
  });

  it("2) 연체 30일 시험 고객 → 「부실우려차주 · 금리 조정」으로 표시 및 추천(fit)", () => {
    const p: BusinessProfile = { ...BASE_ELIGIBLE_PROFILE, loanDelinquentDays: 30 };
    const { match, review, recommendVerdict } = evaluateNewStartFund(p);
    expect(review.verdict).toBe("fit");
    expect(review.stepLabel).toBe(DEBT_TRACK_CONCERN);
    expect(recommendVerdict).toBe("fit");
    const debtCheck = match.checks.find((c) => c.condition.key === "debtDelinquency");
    expect(debtCheck?.verdict).toBe("pass");
    expect(debtCheck?.note).toContain(DEBT_TRACK_CONCERN);
    expect(debtCheck?.note).toContain("30일");
  });

  it("폐업·6개월 이상 휴업 개인사업자 또는 세금 체납자도 「부실우려차주 · 금리 조정」", () => {
    const closedSole = evaluateNewStartFund({
      ...BASE_ELIGIBLE_PROFILE,
      closedOrLongSuspended: true,
      closedDate: "2024-05-01",
    });
    expect(closedSole.review.verdict).toBe("fit");
    expect(closedSole.review.stepLabel).toBe(DEBT_TRACK_CONCERN);

    const taxDelinq = evaluateNewStartFund({
      ...BASE_ELIGIBLE_PROFILE,
      loanDelinquentDays: 0,
      taxDelinquent: true,
    });
    expect(taxDelinq.review.verdict).toBe("fit");
    expect(taxDelinq.review.stepLabel).toBe(DEBT_TRACK_CONCERN);
  });

  it("3) 연체가 없다고 입력(0일)된 고객에게는 추천되지 않음(excluded)", () => {
    const p: BusinessProfile = { ...BASE_ELIGIBLE_PROFILE, loanDelinquentDays: 0 };
    const { review, recommendVerdict } = evaluateNewStartFund(p);
    expect(review.verdict).toBe("excluded");
    expect(review.excludeReason).toContain("연체 없음");
    expect(recommendVerdict).toBe("excluded");
  });

  it("4) 연체 정보가 없는 고객은 「확인 필요」(unverified) + 무엇을 확인해야 하는지 문장 표시", () => {
    const { match, review, recommendVerdict } = evaluateNewStartFund(BASE_ELIGIBLE_PROFILE);
    expect(review.verdict).toBe("unverified");
    expect(recommendVerdict).toBe("unverified");
    expect(review.toCheck.some((t) => t.includes("연체 일수") && t.includes("확인"))).toBe(true);
    const debtCheck = match.checks.find((c) => c.condition.key === "debtDelinquency");
    expect(debtCheck?.verdict).toBe("unknown");
    expect(debtCheck?.note).toContain("기업상태표");
  });

  it("5) 부동산 임대업·전문직·금융업·사행성 업종 고객에게는 추천되지 않음(excluded)", () => {
    const cases: Array<[string, string]> = [
      ["부동산 임대업", "부동산 임대업"],
      ["비주거용 건물 임대업", "부동산 임대업"],
      ["세무사 사무소", "법무·회계·세무 등 전문직"],
      ["금융 및 보험업", "금융업"],
      ["유흥 주점업", "사행성 업종"],
    ];
    for (const [bad, expectedLabel] of cases) {
      expect(matchedExcludedIndustry(bad), bad).toBe(expectedLabel);
      const { review, recommendVerdict } = evaluateNewStartFund({
        ...BASE_ELIGIBLE_PROFILE,
        industry: bad,
        loanDelinquentDays: 100,
      });
      expect(review.verdict, bad).toBe("excluded");
      expect(recommendVerdict, bad).toBe("excluded");
    }
    expect(matchedExcludedIndustry("기계 장비 임대업")).toBeNull();
    expect(matchedExcludedIndustry("한식 일반 음식점업")).toBeNull();
  });

  it("사업 영위 기간(2020.4~2025.6) 밖이거나 폐업 법인은 제외(excluded)", () => {
    const tooNew = evaluateNewStartFund({
      ...BASE_ELIGIBLE_PROFILE,
      foundedDate: "2025-07-01",
      loanDelinquentDays: 95,
    });
    expect(tooNew.review.verdict).toBe("excluded");

    const closedTooEarly = evaluateNewStartFund({
      ...BASE_ELIGIBLE_PROFILE,
      foundedDate: "2017-01-01",
      closedDate: "2020-03-31",
      closedOrLongSuspended: true,
      loanDelinquentDays: 95,
    });
    expect(closedTooEarly.review.verdict).toBe("excluded");

    const closedCorp = evaluateNewStartFund({
      ...BASE_ELIGIBLE_PROFILE,
      bizno: "123-81-45678", // 법인
      closedDate: "2024-06-01",
      closedOrLongSuspended: true,
      loanDelinquentDays: 95,
    });
    expect(closedCorp.review.verdict).toBe("excluded");
    expect(closedCorp.review.excludeReason).toContain("폐업 법인");
  });
});

describe("일반 채무조정 캠페인(세종신보)과 다른 공고 무영향", () => {
  it("세종신보 특별채무조정캠페인은 연체 없음 고객에게 제외되고 분류는 「채무조정」·갈래는 urgent 다", () => {
    const title = "세종신용보증재단 2026년 하반기 특별채무조정캠페인 실시";
    expect(classifyWedlyCategory(title, "")).toBe("채무조정");
    expect(classifyFundingGroup({ title, agency: "세종신용보증재단", wedlyCategory: "채무조정" })).toBe("urgent");
    const aug = withRegionConditions(
      readStoredStructure({ conditions: [], humanCheck: [], documents: [], benefitSummary: "", supportAmountText: "", aiSummary: { purpose: "", target: "", scale: "", scaleItems: [] }, verified: false }),
      { title, agency: "세종신용보증재단", region: "세종" },
    );
    const m0 = matchAnnouncement(aug, { ...BASE_ELIGIBLE_PROFILE, loanDelinquentDays: 0 }, NOW, { title });
    expect(m0.grade).toBe("impossible");
    const mUnknown = matchAnnouncement(aug, BASE_ELIGIBLE_PROFILE, NOW, { title });
    expect(mUnknown.checks.some((c) => c.condition.key === "debtDelinquency" && c.verdict === "unknown")).toBe(true);
  });

  it("일반 정책 공고(스마트공장·R&D 등)에는 채무조정 조건이 붙지 않는다", () => {
    const base = readStoredStructure({
      conditions: [{ key: "region", op: "in", value: ["서울"], rawText: "서울 소재", machineReadable: true }],
      humanCheck: [],
      documents: [],
      benefitSummary: "지원",
      supportAmountText: "최대 5천만원",
      aiSummary: { purpose: "", target: "", scale: "", scaleItems: [] },
      verified: true,
      industryScope: "all",
      regionScope: "restricted",
    });
    const aug = withRegionConditions(base, { title: "2026년 서울 중소기업 스마트공장 지원사업", agency: "서울시", region: "서울" });
    expect(aug.conditions).toHaveLength(1);
    expect(aug.conditions[0].key).toBe("region");
  });
});

describe("마감일(2026년 말)·분류·조회/지도 통합", () => {
  it("보조금24 새출발기금 수집 시 점 표기(2022.10.04~2026.12.31)와 빈 기한 모두 2026-12-31 마감으로 정규화되고 연장 시 갱신된다", () => {
    const fromDots = normalizeBojo24Item({
      서비스ID: NEW_START_FUND_BOJO24_SOURCE_ID,
      서비스명: "소상공인·자영업자 새출발기금 채무조정 프로그램",
      소관기관명: "한국자산관리공사",
      신청기한: "2022.10.04~2026.12.31",
      상세조회URL: "https://www.gov.kr/portal/rcvfvrSvc/dtlEx/B01000300013",
      지원대상: "소상공인",
    });
    expect(fromDots.applyEnd?.toISOString()).toBe("2026-12-31T14:59:59.000Z");
    expect(fromDots.applyStart?.toISOString()).toBe("2022-10-03T15:00:00.000Z");

    const fromBlank = normalizeBojo24Item({
      서비스ID: NEW_START_FUND_BOJO24_SOURCE_ID,
      서비스명: "소상공인·자영업자 새출발기금 채무조정 프로그램",
      소관기관명: "한국자산관리공사",
      신청기한: "",
      상세조회URL: "https://www.gov.kr/portal/rcvfvrSvc/dtlEx/B01000300013",
      지원대상: "소상공인",
    });
    expect(fromBlank.applyEnd?.toISOString()).toBe("2026-12-31T14:59:59.000Z");
    expect(fromBlank.applyPeriodText).toContain("2026.12.31");

    const extended = normalizeBojo24Item({
      서비스ID: NEW_START_FUND_BOJO24_SOURCE_ID,
      서비스명: "소상공인·자영업자 새출발기금 채무조정 프로그램",
      소관기관명: "한국자산관리공사",
      신청기한: "2022.10.04~2027.12.31",
      상세조회URL: "https://www.gov.kr/portal/rcvfvrSvc/dtlEx/B01000300013",
      지원대상: "소상공인",
    });
    expect(extended.applyEnd?.toISOString()).toBe("2027-12-31T14:59:59.000Z");
  });

  it("이미 DB 에 저장된 applyEnd=null·기타 새출발기금 행도 목록·상세·자금 지도에서 2026-12-31 마감·채무조정·부실차주로 뜬다", async () => {
    resetOpenAnnouncementsCache();
    const findAnnouncements = vi.fn().mockResolvedValue([LIVE_NEW_START_FUND_ROW]);
    const rows = await loadOpenAnnouncements({ findAnnouncements }, NOW);
    expect(rows[0].wedlyCategory).toBe("채무조정");
    expect(rows[0].fundingGroup).toBe("urgent");
    expect(rows[0].applyEnd?.toISOString()).toBe("2026-12-31T14:59:59.000Z");

    const detail = toAnnouncementDetail({
      ...LIVE_NEW_START_FUND_ROW,
      category: "생활안정",
      summary: "",
      targetText: "",
      status: "open",
      attachments: [],
      raw: {},
      structuredAt: NOW,
      structureVersion: 4,
    } as AnnouncementDetailRow);
    expect(detail.applyEnd).toBe("2026-12-31T14:59:59.000Z");

    const map = await buildFundingMap(
      { ...BASE_ELIGIBLE_PROFILE, loanDelinquentDays: 95 },
      NOW,
      {},
      { loadAnnouncements: async () => rows, loadProducts: async () => [] },
    );
    const urgent = map.groups.find((g) => g.group === "urgent");
    const nsf = urgent?.items.find((it) => it.refId === LIVE_NEW_START_FUND_ROW.id);
    expect(nsf?.fitVerdict).toBe("fit");
    expect(nsf?.stepLabel).toBe(DEBT_TRACK_INSOLVENT);
    expect(nsf?.deadline.kind).toBe("date");
    expect(nsf?.deadline.date).toBe("2026-12-31");
  });

  it("parseBusinessProfile 과 usedProfileSummary 가 연체 0일·금융사·폐업 정보를 보존·표시한다", () => {
    const parsed0 = parseBusinessProfile({
      loanDelinquentDays: 0,
      delinquentLenders: ["국민은행", "국민은행", "신한은행"],
      closedOrLongSuspended: false,
      closedDate: "2024-06-30",
    });
    expect(parsed0).toEqual({
      loanDelinquentDays: 0,
      delinquentLenders: ["국민은행", "신한은행"],
      closedOrLongSuspended: false,
      closedDate: "2024-06-30",
    });
    expect(usedProfileSummary(parsed0)).toEqual([
      "대출 연체 없음",
      "연체 금융사 국민은행·신한은행",
      "폐업·6개월 이상 휴업 아니오",
      "폐업일 2024-06-30",
    ]);
    expect(usedProfileSummary(parseBusinessProfile({ loanDelinquentDays: 95 }))).toEqual(["대출 연체 95일"]);
  });
});
