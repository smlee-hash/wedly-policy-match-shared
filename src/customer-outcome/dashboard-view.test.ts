import { describe, expect, it } from "vitest";
import { certEvidenceKey } from "./cert-evidence-key";
import { DEFAULT_FEE_RATES, judgeCustomer, rateFor, type OutcomeLine } from "./judgment";
import {
  certReviewNeeded,
  customerTermsOf,
  editionFromContractDate,
  effectiveEdition,
  effectiveOutcomesOf,
  eligibleCertEvidence,
  feePaidDatesOf,
  firstContract,
  judgeDashboardCustomer,
  paidFeeInMonth,
  paidFeeSummaryOf,
  parseLaborSettlements,
  parseLegacyRefunds,
  parseLegacySettlements,
  perfBreakdownOf,
  receivedDatesOf,
  settlementRatesOf,
  wonOf,
  wonOrZeroOf,
} from "./dashboard-view";
import type { DashboardCustomer, FeeInvoice, LegacySettlement, OutcomeDto, TermsDto } from "./types";

const emptyTerms = (over: Partial<TermsDto> = {}): TermsDto => ({
  customerKey: "b:1",
  edition: "unknown",
  editionSource: "",
  signedAt: null,
  feeRates: {},
  faultChecked: false,
  faultReasons: [],
  faultMemo: "",
  feeClaims: [],
  refundRequests: [],
  refundExempt: [],
  version: 0,
  updatedAt: null,
  updatedByName: "",
  ...over,
});

const customer = (over: Partial<DashboardCustomer> = {}): DashboardCustomer => ({
  customerKey: "b:1",
  aliases: [],
  companyName: "업체 01",
  dbSource: "",
  salesOwner: "",
  consultant: "담당자 1",
  consultTeam: "위들리",
  contractDate: "2026-07-01",
  contractFee: 1_100_000,
  extraContract: false,
  refundRecorded: false,
  editionGuess: "v4",
  terms: emptyTerms(),
  settlementRates: {},
  legacySettlements: [],
  laborSettlements: [],
  legacyRefunds: [],
  feeInvoices: [],
  certEvidence: [],
  outcomes: [],
  ...over,
});

const line = (over: Partial<OutcomeLine>): OutcomeLine => ({ kind: "fund", stage: "received", amount: null, needsReview: false, ...over });

describe("계약일로 판 짐작", () => {
  it.each([
    [null, "unknown"],
    ["2026-03-12", "unknown"],
    ["2026-03-13", "v1"],
    ["2026-03-16", "v1"],
    ["2026-03-17", "v2"],
    ["2026-05-11", "v2"],
    ["2026-05-12", "v3"],
    ["2026-06-04", "v3"],
    ["2026-06-05", "v4"],
  ] as const)("%s → %s", (date, edition) => {
    expect(editionFromContractDate(date)).toBe(edition);
  });

  it("서명본·관리자가 고른 판이 짐작보다 먼저다", () => {
    expect(effectiveEdition(customer({ editionGuess: "v4" }))).toEqual({ edition: "v4", guessed: true });
    expect(effectiveEdition(customer({ terms: emptyTerms({ edition: "v2", editionSource: "manual", version: 1 }) }))).toEqual({ edition: "v2", guessed: false });
    // 조건 줄은 있지만 판을 고른 적 없으면 짐작을 쓴다.
    expect(effectiveEdition(customer({ terms: emptyTerms({ edition: "unknown", editionSource: "contract-date", version: 2 }) })).edition).toBe("v4");
  });
});

describe("업무표 칸 읽기", () => {
  it("금액 칸의 쉼표·원·₩ 를 지운다", () => {
    expect(wonOf("1,100,000원")).toBe(1_100_000);
    expect(wonOf("₩ 500,000")).toBe(500_000);
    expect(wonOf(0)).toBeNull();
    expect(wonOf("모름")).toBeNull();
    expect(wonOf("-3")).toBeNull();
  });

  it("첫 계약일과 그 계약금, 날짜 다른 계약이 더 있는지", () => {
    const got = firstContract([
      { id: "r1", contractDate: "2026-08-01", contractAmount: "2,200,000", tiers: null },
      { id: "r2", contractDate: null, contractAmount: null, tiers: [{ 계약일: "2026-07-01", 계약금: "1,100,000" }] },
    ]);
    expect(got).toEqual({ contractDate: "2026-07-01", contractFee: 1_100_000, extraContract: true });
  });

  it("같은 날 차수는 한 계약으로 본다", () => {
    const got = firstContract([{ id: "r1", contractDate: "2026-07-01", contractAmount: "1,100,000", tiers: [{ 계약서작성일: "2026-07-01" }] }]);
    expect(got).toEqual({ contractDate: "2026-07-01", contractFee: 1_100_000, extraContract: false });
  });

  it("정산정보 차수는 금액·수령일이 있는 것만, 요율은 모두 같을 때만 쓴다", () => {
    const raw = JSON.stringify([
      { id: "t1", label: "1차", 총액: "50,000,000", 수령일: "2026-08-10", 성공보수_수수료율: 3, 내역: "카드" },
      { id: "t2", label: "2차", 총액: "", 수령일: "" },
      { label: "3차", 정책자금총액: "10,000,000", 수령일: "2026-09-01", 성공보수_수수료율: "3%" },
    ]);
    const list = parseLegacySettlements("e1", raw);
    expect(list.map((s) => [s.tierId, s.amount, s.receivedAt, s.rate])).toEqual([
      ["t1", 50_000_000, "2026-08-10", 3],
      ["i2", 10_000_000, "2026-09-01", 3],
    ]);
    expect(settlementRatesOf(list)).toEqual({ policy: 3 });
    expect(settlementRatesOf([...list, { ...list[0], tierId: "x", rate: 5 }])).toEqual({});
    expect(settlementRatesOf([...list, { ...list[0], tierId: "y", rate: null }])).toEqual({});
    expect(parseLegacySettlements("e1", "깨진 글")).toEqual([]);
  });

  it("성과와 이어진 차수(NO.985)는 정책자금 차수에서 사람이 넣은 요율만 정책 요율로 읽는다", () => {
    const grant = { ...parseLegacySettlements("e1", [{ id: "g", 총액: 20_000_000, 수령일: "2026-11-10", 성공보수_수수료율: 30 }])[0] };
    const policyAuto = { ...grant, tierId: "p", rate: 3 };
    const linked = { ...grant, tierId: "l", rate: 3 };
    // 지원금 성과로 생긴 30% 차수만 있으면 정책 요율로 읽지 않는다
    expect(settlementRatesOf([grant], [{ entryId: "e1", tierId: "g", bucket: "grant", autoRate: 30 }])).toEqual({});
    // 지원금 30% 차수와 사람이 넣은 3% 차수가 섞여도 3%만 본다
    expect(settlementRatesOf([grant, linked], [{ entryId: "e1", tierId: "g", bucket: "grant", autoRate: 30 }])).toEqual({ policy: 3 });
    // 정책자금 성과로 자동 반영한 요율은 이 계산이 낸 값이라 다시 읽지 않는다
    expect(settlementRatesOf([policyAuto], [{ entryId: "e1", tierId: "p", bucket: "policy", autoRate: 3 }])).toEqual({});
    // 자동 반영한 정책 차수의 요율을 사람이 5%로 고쳤으면 5%를 쓴다
    expect(settlementRatesOf([{ ...policyAuto, rate: 5 }], [{ entryId: "e1", tierId: "p", bucket: "policy", autoRate: 3 }])).toEqual({ policy: 5 });
    // 잇기만 한 정책 차수(자동 요율 없음)는 사람이 넣은 요율 그대로
    expect(settlementRatesOf([linked], [{ entryId: "e1", tierId: "l", bucket: "policy", autoRate: undefined }])).toEqual({ policy: 3 });
    // 다른 업체 줄의 같은 차수 번호는 섞지 않는다
    expect(settlementRatesOf([{ ...grant, entryId: "e2" }], [{ entryId: "e1", tierId: "g", bucket: "grant", autoRate: 30 }])).toEqual({ policy: 30 });
  });

  it("환불정보 차수", () => {
    expect(parseLegacyRefunds("e1", [{ 환불일: "2026-09-01", 환불금액: "550,000" }, { 메모: "빈 줄" }])).toEqual([
      { entryId: "e1", refundedAt: "2026-09-01", amount: 550_000 },
    ]);
  });

  it("고용지원금 정산정보(보관함·옛 키) 파싱과 중복 방지·수령일·수금일·성과 세부 표기", () => {
    const parsed = parseLaborSettlements([
      {
        id: "t1",
        label: "1차 정산",
        지원금_수령일: "2026-10-22",
        확정_노무지원금: 9_162_000,
        확정_수수료: 2_748_600,
        수수료_수금일: "2026-10-25",
      },
      { id: "t2", label: "2차 정산", 지원금_수령일: "", 확정_노무지원금: null, 확정_수수료: null, 수수료_수금일: "" },
      { id: "t3", label: "옛 차수", 수령일: "2026-09-01", 총액: "3,000,000", 매출: "900,000", 정산일: "2026-09-05" },
    ]);
    expect(parsed).toEqual([
      {
        tierId: "t1",
        label: "1차 정산",
        amount: 9_162_000,
        receivedAt: "2026-10-22",
        successFee: 2_748_600,
        feePaidAt: "2026-10-25",
        note: "",
      },
      {
        tierId: "t3",
        label: "옛 차수",
        amount: 3_000_000,
        receivedAt: "2026-09-01",
        successFee: 900_000,
        feePaidAt: "2026-09-05",
        note: "",
      },
    ]);

    const c = customer({
      contractDate: "2026-07-01",
      laborSettlements: [parsed[0]],
      legacySettlements: parseLegacySettlements("e1", [
        { id: "p1", label: "1차", 총액: 50_000_000, 수령일: "2026-08-10", 성공보수_수수료율: 3, 정산일: "2026-08-12" },
      ]),
      outcomes: [
        {
          id: "o1",
          customerKey: "b:1",
          companyName: "업체 01",
          kind: "fund",
          policyName: "",
          stage: "received",
          appliedAt: null,
          selectedAt: null,
          guaranteedAt: null,
          receivedAt: "2026-08-10",
          failedAt: null,
          amount: 50_000_000,
          files: [],
          memo: "",
          needsReview: false,
          source: "manual",
          createdAt: "",
          updatedAt: "",
          createdByName: "",
          createdApp: "erp",
          updatedByName: "",
          updatedApp: "erp",
          version: 1,
        },
      ],
    });
    const j = judgeCustomer(customerTermsOf(c), effectiveOutcomesOf(c), "2026-11-12", DEFAULT_FEE_RATES);
    expect(j.perfTotal).toBe(59_162_000);
    expect(j.laborPerfTotal).toBe(9_162_000);
    expect(j.successFee).toBe(1_500_000 + 2_748_600);
    expect(perfBreakdownOf(j)).toBe("정책자금·보증 5,000만원 · 고용지원금 9,162,000원");
    expect(receivedDatesOf(c)).toEqual(["2026-08-10", "2026-10-22"]);
    expect(feePaidDatesOf(c)).toEqual(["2026-08-12", "2026-10-25"]);
    expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES).totalPaid).toBe(2_748_600 + 1_500_000);

    // 같은 날·같은 금액의 확정 무상지원금이 이미 성과 탭에 있어도 1:1 매칭으로 확정 수수료·수금을 유지한다.
    const dup = customer({
      contractDate: "2026-07-01",
      laborSettlements: [parsed[0]],
      outcomes: [{ ...c.outcomes[0], kind: "grant", receivedAt: "2026-10-22", amount: 9_162_000 }],
    });
    expect(effectiveOutcomesOf(dup)).toHaveLength(1);
    expect(judgeCustomer(customerTermsOf(dup), effectiveOutcomesOf(dup), "2026-11-12", DEFAULT_FEE_RATES).successFee).toBe(2_748_600);
    expect(paidFeeSummaryOf(dup, DEFAULT_FEE_RATES).totalPaid).toBe(2_748_600);

    // 같은 날·같은 금액 2차수 중 1건만 성과 탭에 있으면 나머지 1차수는 소실되지 않는다.
    const dupTwo = customer({
      contractDate: "2026-07-01",
      laborSettlements: [parsed[0], { ...parsed[0], tierId: "t1-b" }],
      outcomes: [{ ...c.outcomes[0], kind: "grant", receivedAt: "2026-10-22", amount: 9_162_000 }],
    });
    expect(effectiveOutcomesOf(dupTwo)).toHaveLength(2);
    expect(judgeCustomer(customerTermsOf(dupTwo), effectiveOutcomesOf(dupTwo), "2026-11-12", DEFAULT_FEE_RATES).perfTotal).toBe(18_324_000);
  });

  it("리뷰 치명 회귀 — 0원 수수료 면제·수령일 없는 수금 차수·이중 합산 차단·미확정 정책자금 오염 차단·기존 요율 보존", () => {
    // 1) 확정_수수료 0원 면제는 기본 요율(30%)로 부풀리지 않는다.
    expect(wonOrZeroOf(0)).toBe(0);
    const freeLabor = parseLaborSettlements([
      { id: "z1", label: "1차", 지원금_수령일: "2026-10-01", 확정_노무지원금: 10_000_000, 확정_수수료: 0, 수수료_수금일: "" },
    ]);
    expect(freeLabor[0].successFee).toBe(0);
    const cZero = customer({ contractDate: "2026-07-01", laborSettlements: freeLabor });
    expect(judgeCustomer(customerTermsOf(cZero), effectiveOutcomesOf(cZero), "2026-11-12", DEFAULT_FEE_RATES).successFee).toBe(0);

    // 2) 수령일 없이 수금일만 있는 고용지원금 차수는 진행 중(selected)이나 30일 멈춤 건으로 잡히지 않는다.
    const noRecvLabor = parseLaborSettlements([
      { id: "nr1", label: "1차", 지원금_수령일: "", 확정_노무지원금: 10_000_000, 확정_수수료: 2_500_000, 수수료_수금일: "2026-09-01" },
    ]);
    const cNoRecv = customer({ contractDate: "2026-07-01", laborSettlements: noRecvLabor });
    const jNoRecv = judgeCustomer(customerTermsOf(cNoRecv), effectiveOutcomesOf(cNoRecv), "2026-11-12", DEFAULT_FEE_RATES);
    expect(jNoRecv.pendingAmount).toBe(0);
    expect(jNoRecv.pendingCount).toBe(0);

    // 3) 미확정(needsReview) 정책자금 정산정보 수금이 미수금 고용지원금을 「받음」으로 덮지 않는다.
    const unconfirmedPolicy = customer({
      contractDate: "2026-07-01",
      legacySettlements: parseLegacySettlements("e1", [
        { id: "p1", label: "1차", 총액: 50_000_000, 수령일: "2026-08-10", 매출: 1_500_000, 정산일: "2026-08-12" },
      ]),
      laborSettlements: [
        { tierId: "l1", label: "1차", amount: 5_000_000, receivedAt: "2026-09-01", successFee: 1_500_000, feePaidAt: null, note: "" },
      ],
      outcomes: [],
    });
    expect(paidFeeSummaryOf(unconfirmedPolicy, DEFAULT_FEE_RATES).totalPaid).toBe(0);

    // 4) 고용지원금 정산 수금(250만)과 같은 건이 feeClaims 에도 있으면 이중 합산하지 않는다.
    const bothPaid = customer({
      contractDate: "2026-07-01",
      terms: emptyTerms({
        version: 1,
        feeClaims: [{ id: "fc1", claimedAt: "2026-10-20", amount: 2_500_000, paidAt: "2026-10-22", paidAmount: 2_500_000, memo: "" }],
      }),
      laborSettlements: [
        { tierId: "l1", label: "1차", amount: 10_000_000, receivedAt: "2026-10-20", successFee: 2_500_000, feePaidAt: "2026-10-22", note: "" },
      ],
    });
    expect(paidFeeSummaryOf(bothPaid, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 2_500_000, settlementPaid: 0, totalPaid: 2_500_000 });

    // 5) 정책자금 정산 수금(150만) + 고용지원금 feeClaims 받음(90만)은 서로 다른 건이라 합쳐 240만 완납으로 센다.
    const splitPaid = customer({
      contractDate: "2026-07-01",
      terms: emptyTerms({
        version: 1,
        feeClaims: [{ id: "fc1", claimedAt: "2026-10-20", amount: 900_000, paidAt: "2026-10-25", paidAmount: 900_000, memo: "" }],
      }),
      legacySettlements: parseLegacySettlements("e1", [
        { id: "p1", label: "1차", 총액: 50_000_000, 수령일: "2026-08-10", 성공보수_수수료율: 3, 정산일: "2026-08-12" },
      ]),
      laborSettlements: [
        { tierId: "l1", label: "1차", amount: 3_000_000, receivedAt: "2026-10-20", successFee: 900_000, feePaidAt: null, note: "" },
      ],
      outcomes: [
        {
          id: "o1", customerKey: "b:1", companyName: "업체 01", kind: "fund", policyName: "", stage: "received",
          appliedAt: null, selectedAt: null, guaranteedAt: null, receivedAt: "2026-08-10", failedAt: null,
          amount: 50_000_000, files: [], memo: "", needsReview: false, source: "manual",
          createdAt: "", updatedAt: "", createdByName: "", createdApp: "erp", updatedByName: "", updatedApp: "erp", version: 1,
        },
      ],
    });
    expect(paidFeeSummaryOf(splitPaid, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 900_000, settlementPaid: 1_500_000, totalPaid: 2_400_000 });

    // 6) 정책자금 정산정보에서 금액·수령일 없이 정산일·매출만 있는 차수는 기존 수수료율(settlementRatesOf)을 깨지 않는다.
    const legacy = parseLegacySettlements("e1", [
      { id: "t1", label: "1차", 총액: 50_000_000, 수령일: "2026-08-10", 성공보수_수수료율: 5 },
      { id: "t2", label: "2차", 총액: null, 수령일: "", 정산일: "2026-09-01", 매출: 500_000 },
    ]);
    expect(legacy).toHaveLength(1);
    expect(settlementRatesOf(legacy)).toEqual({ policy: 5 });

    // 7) 같은 금액·다른 날짜(별개 2건)와 같은 날짜·다른 금액(별개 2건)은 중복 소진하지 않는다.
    const sameAmtDiffDate = customer({
      contractDate: "2026-07-01",
      terms: emptyTerms({
        version: 1,
        feeClaims: [{ id: "fc1", claimedAt: "2026-10-15", amount: 1_500_000, paidAt: "2026-10-15", paidAmount: 1_500_000, memo: "" }],
      }),
      legacySettlements: parseLegacySettlements("e1", [
        { id: "p1", label: "1차", 총액: 50_000_000, 수령일: "2026-08-10", 성공보수_수수료율: 3, 정산일: "2026-08-12" },
      ]),
      outcomes: [
        {
          id: "o1", customerKey: "b:1", companyName: "업체 01", kind: "fund", policyName: "", stage: "received",
          appliedAt: null, selectedAt: null, guaranteedAt: null, receivedAt: "2026-08-10", failedAt: null,
          amount: 50_000_000, files: [], memo: "", needsReview: false, source: "manual",
          createdAt: "", updatedAt: "", createdByName: "", createdApp: "erp", updatedByName: "", updatedApp: "erp", version: 1,
        },
      ],
    });
    expect(paidFeeSummaryOf(sameAmtDiffDate, DEFAULT_FEE_RATES).totalPaid).toBe(3_000_000);

    const sameDateDiffAmt = customer({
      ...sameAmtDiffDate,
      terms: emptyTerms({
        version: 1,
        feeClaims: [{ id: "fc1", claimedAt: "2026-08-12", amount: 900_000, paidAt: "2026-08-12", paidAmount: 900_000, memo: "" }],
      }),
    });
    expect(paidFeeSummaryOf(sameDateDiffAmt, DEFAULT_FEE_RATES).totalPaid).toBe(2_400_000);

    // 8) 수령일이 빈 정책자금 정산정보는 수금일(feePaidAt)이 계약일 이전이면 현재 계약 미수금을 덮지 않는다.
    const oldFeeDate = customer({
      contractDate: "2026-07-01",
      legacySettlements: parseLegacySettlements("e1", [
        { id: "p-old", label: "옛차수", 총액: 50_000_000, 수령일: "", 성공보수_수수료율: 3, 정산일: "2025-05-01" },
      ]),
      outcomes: sameAmtDiffDate.outcomes,
    });
    expect(paidFeeSummaryOf(oldFeeDate, DEFAULT_FEE_RATES).totalPaid).toBe(0);
  });
});

describe("6절 정상 동작 기준 — 대시보드 한 줄 판단", () => {
  const today = "2026-11-12";

  it("계약금 110만에 5,000만 수령 → 성과 5,000만·성공보수 150만·「환불 대상 아님」", () => {
    const c = customer({ outcomes: [] });
    const j = judgeCustomer(customerTermsOf(c), [line({ amount: 50_000_000, receivedAt: "2026-08-10" })], today, DEFAULT_FEE_RATES);
    expect(j.perfTotal).toBe(50_000_000);
    expect(j.successFee).toBe(1_500_000);
    expect(j.label).toBe("환불 대상 아님");
  });

  it("정책자금(비즈플러스카드) 「보증 완료」는 진행 중에만 잡히고 판단에 안 쓴다", () => {
    const j = judgeCustomer(customerTermsOf(customer()), [line({ stage: "guaranteed", amount: 30_000_000, guaranteedAt: "2026-10-01" })], today);
    expect(j.pendingAmount).toBe(30_000_000);
    expect(j.perfTotal).toBe(0);
    expect(j.label).toBe("기간 남음");
  });

  it("1년이 지나고 수령이 없으면 「환불 조건 충족」", () => {
    const j = judgeCustomer(customerTermsOf(customer({ contractDate: "2025-10-01", editionGuess: "v4" })), [], today);
    expect(j.label).toBe("환불 조건 충족");
  });

  it("귀책 체크면 보류와 메모가 보인다", () => {
    const terms = emptyTerms({ version: 1, faultChecked: true, faultReasons: ["da"], faultMemo: "체납 숨김" });
    const j = judgeCustomer(customerTermsOf(customer({ contractDate: "2025-10-01", terms })), [], today);
    expect(j.label).toBe("판단 보류(고객 귀책)");
    expect(j.reason).toContain("체납 숨김");
  });

  it("요율을 바꾸면 바로 다시 계산된다(기본값 → 정산정보 요율 → 고객 합의 순)", () => {
    const lines = [line({ amount: 50_000_000, receivedAt: "2026-08-10" })];
    const raised = { ...DEFAULT_FEE_RATES, late: { ...DEFAULT_FEE_RATES.late, policy: 4 } };
    expect(judgeCustomer(customerTermsOf(customer()), lines, today, raised).successFee).toBe(2_000_000);
    const settled = customer({ settlementRates: { policy: 5 } });
    expect(judgeCustomer(customerTermsOf(settled), lines, today, raised).successFee).toBe(2_500_000);
    const agreed = customer({ settlementRates: { policy: 5 }, terms: emptyTerms({ version: 1, feeRates: { policy: 2 } }) });
    expect(judgeCustomer(customerTermsOf(agreed), lines, today, raised).successFee).toBe(1_000_000);
  });

  // 요율 표는 서명 시점으로 고른다(NO.722 계획). 서명본에서 읽은 서명일은 관리자가 계약서 판을 직접 골라도(manual) 그대로 쓴다.
  it("관리자가 계약서 판을 직접 골라도 서명본에서 읽은 서명일로 요율 표를 고른다", () => {
    const terms = emptyTerms({ version: 1, editionSource: "manual", edition: "v4", signedAt: "2026-05-01" });
    expect(customerTermsOf(customer({ terms })).signedAt).toBe("2026-05-01");
    expect(customerTermsOf(customer({ terms: { ...terms, editionSource: "signed-pdf" } })).signedAt).toBe("2026-05-01");
    // 계약일은 6/4 전이어도 6/4 뒤에 서명했으면 판을 직접 골랐어도 새 요율 표(late)를 쓴다.
    const lateSigned = customer({ contractDate: "2026-05-01", terms: emptyTerms({ version: 1, editionSource: "manual", edition: "v4", signedAt: "2026-06-10" }) });
    expect(rateFor(customerTermsOf(lateSigned), "grant", DEFAULT_FEE_RATES)).toBe(DEFAULT_FEE_RATES.late.grant);
    // 서명일을 못 읽은 고객만 계약일로 고른다.
    const unsigned = customer({ contractDate: "2026-05-01", terms: emptyTerms({ version: 1, editionSource: "manual", edition: "v4" }) });
    expect(rateFor(customerTermsOf(unsigned), "grant", DEFAULT_FEE_RATES)).toBe(DEFAULT_FEE_RATES.early.grant);
  });

  it("3/13 이전 계약은 「판단 보류(계약서 판 확인 필요)」", () => {
    const c = customer({ contractDate: "2026-02-01", editionGuess: editionFromContractDate("2026-02-01") });
    expect(judgeCustomer(customerTermsOf(c), [], today).label).toBe("판단 보류(계약서 판 확인 필요)");
  });

  const request = (result: "" | "refunded" | "not-refunded", decidedAt: string | null = null) => ({
    id: `r-${result}`,
    requestedAt: "2026-10-01",
    channel: "전화",
    memo: "",
    result,
    decidedAt,
  });

  it("진행상태 환불·계약취하·환불정보 차수·환불 요청 「환불함」 가운데 하나면 「환불 완료」(NO.800)", () => {
    // 1년 안·성과 0원 — 전에는 「기간 남음」으로 끝났다.
    const byStatus = customer({ refundRecorded: true });
    expect(customerTermsOf(byStatus).refundDone).toEqual({ refunds: [], statusOnly: true, refundedRequests: [] });
    expect(judgeCustomer(customerTermsOf(byStatus), [], today).label).toBe("환불 완료");

    const byTier = customer({ refundRecorded: true, legacyRefunds: [{ entryId: "e1", refundedAt: "2026-10-30", amount: 1_000_000 }] });
    const j = judgeCustomer(customerTermsOf(byTier), [], today);
    expect(j.label).toBe("환불 완료");
    expect(j.reason).toBe("환불일 2026-10-30 · 환불 금액 100만원");

    const byRequest = customer({ terms: emptyTerms({ version: 1, refundRequests: [request("refunded", "2026-11-20")] }) });
    expect(customerTermsOf(byRequest).refundDone).toEqual({ refunds: [], statusOnly: false, refundedRequests: [{ decidedAt: "2026-11-20" }] });
    expect(judgeCustomer(customerTermsOf(byRequest), [], today).label).toBe("환불 완료");
  });

  it("환불 요청 결과 「환불 안 함」·「검토 중」은 환불 완료가 아니라 지금 판단 그대로다", () => {
    const notRefunded = customer({ terms: emptyTerms({ version: 1, refundRequests: [request("not-refunded", "2026-11-20"), request("")] }) });
    expect(customerTermsOf(notRefunded).refundDone).toBeNull();
    expect(judgeCustomer(customerTermsOf(notRefunded), [], today).label).toBe("기간 남음");
    expect(customerTermsOf(customer()).refundDone).toBeNull();
  });

  it("환불 기록이나 환불 요청 결과가 있으면 처리 끝으로 친다", () => {
    expect(customerTermsOf(customer({ refundRecorded: true })).refundSettled).toBe(true);
    const terms = emptyTerms({ version: 1, refundRequests: [{ id: "r", requestedAt: "2026-10-01", channel: "전화", memo: "", result: "not-refunded", decidedAt: null }] });
    expect(customerTermsOf(customer({ terms })).refundSettled).toBe(true);
    expect(customerTermsOf(customer()).refundSettled).toBe(false);
  });
});

const fundOutcome = (over: Partial<OutcomeDto> = {}): OutcomeDto => ({
  id: "o1", customerKey: "b:1", companyName: "업체 01", kind: "fund", policyName: "", stage: "received",
  appliedAt: null, selectedAt: null, guaranteedAt: null, receivedAt: "2026-11-09", failedAt: null,
  amount: 50_000_000, files: [], memo: "", needsReview: false, source: "manual",
  createdAt: "", updatedAt: "", createdByName: "", createdApp: "erp", updatedByName: "", updatedApp: "erp", version: 1,
  ...over,
});
/** (가) 계약 2026-08-06·계약금 100만·정책자금 5,000만 수령 2026-11-09 — 성공보수 3% = 150만. */
const fundCustomer = (over: Partial<DashboardCustomer> = {}) =>
  customer({ contractDate: "2026-08-06", contractFee: 1_000_000, editionGuess: "v4", outcomes: [fundOutcome()], ...over });

describe("클로브 계산서 반영(성공보수 받음)·환불 대상 아님 확정·기업인증 계약 확인", () => {
  const today = "2026-12-03";
  const invoice = (over: Partial<FeeInvoice> & Pick<FeeInvoice, "id">): FeeInvoice => ({
    reportingDate: "2026-11-16",
    issueDate: null,
    item: "컨설팅 수수료",
    supplyValue: 1_500_000,
    totalAmount: 1_650_000,
    status: "ISSUED",
    paidAmount: 0,
    paidAt: null,
    ...over,
  });
  const base = fundCustomer;
  const paidInvoice = invoice({ id: "i1", paidAmount: 1_650_000, paidAt: "2026-11-20" });

  it("(가) 손 입력 없이 계산서만 있어도 성공보수를 받은 것으로 세고 수금일은 입금일이다", () => {
    const c = base({ feeInvoices: [paidInvoice] });
    const j = judgeCustomer(customerTermsOf(c), effectiveOutcomesOf(c), today, DEFAULT_FEE_RATES);
    expect(j.successFee).toBe(1_500_000);
    expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 1_650_000, settlementPaid: 0, totalPaid: 1_650_000 });
    expect(feePaidDatesOf(c)).toEqual(["2026-11-20"]);
  });

  it("(나) 손 입력 1,650,000 청구·입금과 같은 계산서는 이중으로 더하지 않는다", () => {
    const c = base({
      feeInvoices: [paidInvoice],
      terms: emptyTerms({
        version: 1,
        feeClaims: [{ id: "fc1", claimedAt: "2026-11-16", amount: 1_650_000, paidAt: "2026-11-20", paidAmount: 1_650_000, memo: "" }],
      }),
    });
    expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 1_650_000, settlementPaid: 0, totalPaid: 1_650_000 });
    expect(feePaidDatesOf(c)).toEqual(["2026-11-20"]);
  });

  it("(다) 계산서가 없는 손 입력 청구 660,000·입금 600,000 은 그대로", () => {
    const c = base({
      terms: emptyTerms({
        version: 1,
        feeClaims: [{ id: "fc1", claimedAt: "2026-11-16", amount: 660_000, paidAt: "2026-11-18", paidAmount: 600_000, memo: "" }],
      }),
    });
    expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 600_000, settlementPaid: 0, totalPaid: 600_000 });
    expect(feePaidDatesOf(c)).toEqual(["2026-11-18"]);
  });

  it("손 입력 입금이 비어 있으면 계산서 입금으로 채워 받음·수금일에 반영한다", () => {
    const c = base({
      feeInvoices: [paidInvoice],
      terms: emptyTerms({ version: 1, feeClaims: [{ id: "fc1", claimedAt: "2026-11-16", amount: 1_650_000, paidAt: null, paidAmount: null, memo: "" }] }),
    });
    expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES).totalPaid).toBe(1_650_000);
    expect(feePaidDatesOf(c)).toEqual(["2026-11-20"]);
  });

  it("(라) 취소로 지워진 계산서와 (마) 계약일 앞선 계산서는 받음에 넣지 않는다", () => {
    const cancelled = base({
      feeInvoices: [
        invoice({ id: "a", reportingDate: "2026-11-10", supplyValue: 3_000_000, totalAmount: 3_300_000, paidAmount: 3_300_000, paidAt: "2026-11-12" }),
        invoice({ id: "b", reportingDate: "2026-11-12", supplyValue: -3_000_000, totalAmount: -3_300_000 }),
      ],
    });
    // 입금된 원본은 입금이 없는 같은 금액이 없어 그대로 남는다 — 취소는 미입금 건부터 짝짓지만 여기선 하나뿐이라 지워진다.
    expect(paidFeeSummaryOf(cancelled, DEFAULT_FEE_RATES).totalPaid).toBe(0);
    const early = base({ feeInvoices: [invoice({ id: "e", reportingDate: "2026-08-05", paidAmount: 1_650_000, paidAt: "2026-08-10" })] });
    expect(paidFeeSummaryOf(early, DEFAULT_FEE_RATES).totalPaid).toBe(0);
    expect(feePaidDatesOf(early)).toEqual([]);
  });

  it("(마) 부분 입금은 입금한 만큼만 받음에 센다", () => {
    const c = base({ feeInvoices: [invoice({ id: "p", totalAmount: 165_000, supplyValue: 150_000, paidAmount: 15_000, paidAt: "2026-11-20" })] });
    expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES).totalPaid).toBe(15_000);
  });

  describe("정산정보 수금과의 중복 소진", () => {
    const settled = (feePaidAt: string) =>
      parseLegacySettlements("e1", [{ id: "p1", label: "1차", 총액: 50_000_000, 수령일: "2026-11-09", 매출: 1_500_000, 정산일: feePaidAt }]);

    it("클로브 건은 공급가(또는 총액)가 같고 입금일이 정산 수금일과 7일 안이면 같은 수금으로 보고 한 번만 센다", () => {
      const c = base({ feeInvoices: [paidInvoice], legacySettlements: settled("2026-11-19") });
      expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 1_650_000, settlementPaid: 0, totalPaid: 1_650_000 });
      // 정확히 7일 차이도 같은 수금이다.
      expect(paidFeeSummaryOf(base({ feeInvoices: [paidInvoice], legacySettlements: settled("2026-11-27") }), DEFAULT_FEE_RATES).totalPaid).toBe(1_650_000);
    });

    it("7일을 넘으면 따로 받은 돈으로 센다", () => {
      const c = base({ feeInvoices: [paidInvoice], legacySettlements: settled("2026-11-28") });
      expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 1_650_000, settlementPaid: 1_500_000, totalPaid: 3_150_000 });
    });

    it("손 입력 건은 지금 규칙 그대로 — 금액과 날짜가 모두 같을 때만 같은 수금이다", () => {
      const manual = (paidAt: string, paidAmount: number) =>
        emptyTerms({ version: 1, feeClaims: [{ id: "fc1", claimedAt: "2026-11-16", amount: paidAmount, paidAt, paidAmount, memo: "" }] });
      const same = base({ legacySettlements: settled("2026-11-19"), terms: manual("2026-11-19", 1_500_000) });
      expect(paidFeeSummaryOf(same, DEFAULT_FEE_RATES).totalPaid).toBe(1_500_000);
      const nearDate = base({ legacySettlements: settled("2026-11-19"), terms: manual("2026-11-20", 1_500_000) });
      expect(paidFeeSummaryOf(nearDate, DEFAULT_FEE_RATES).totalPaid).toBe(3_000_000);
    });

    it("계산서 입금으로 채운 손 입력 건은 클로브 건처럼 7일 안 중복을 허용한다", () => {
      const c = base({
        feeInvoices: [paidInvoice],
        legacySettlements: settled("2026-11-19"),
        terms: emptyTerms({ version: 1, feeClaims: [{ id: "fc1", claimedAt: "2026-11-16", amount: 1_650_000, paidAt: null, paidAmount: null, memo: "" }] }),
      });
      expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 1_650_000, settlementPaid: 0, totalPaid: 1_650_000 });
    });

    it("부분 입금된 클로브 계산서가 정산정보 전액 수금과 겹쳐도 차액이 증발하지 않는다", () => {
      const partialInvoice = { ...paidInvoice, paidAmount: 150_000, paidAt: "2026-11-20" };
      const c = base({ feeInvoices: [partialInvoice], legacySettlements: settled("2026-11-19") });
      expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 150_000, settlementPaid: 1_350_000, totalPaid: 1_500_000 });
      // 손 입력 부분 입금(paidAt 비어 계산서 입금일이 채워진 경우)도 같은 원칙으로 차액을 지킨다.
      const withManual = base({
        feeInvoices: [partialInvoice],
        legacySettlements: settled("2026-11-19"),
        terms: emptyTerms({ version: 1, feeClaims: [{ id: "fc1", claimedAt: "2026-11-16", amount: 1_650_000, paidAt: null, paidAmount: 150_000, memo: "" }] }),
      });
      expect(paidFeeSummaryOf(withManual, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 150_000, settlementPaid: 1_350_000, totalPaid: 1_500_000 });
    });

    it("복수 정산정보 수금이 역순으로 들어와도 클로브 입금 2건과 최적으로 1:1 소진한다", () => {
      const twoOutcomes = [fundOutcome({ id: "o1" }), fundOutcome({ id: "o2", receivedAt: "2026-11-12" })];
      const reverseSettlements = parseLegacySettlements("e1", [
        { id: "p2", label: "2차", 총액: 50_000_000, 수령일: "2026-11-12", 매출: 1_500_000, 정산일: "2026-11-18" },
        { id: "p1", label: "1차", 총액: 50_000_000, 수령일: "2026-11-09", 매출: 1_500_000, 정산일: "2026-11-10" },
      ]);
      const inv1 = invoice({ id: "i1", reportingDate: "2026-11-10", paidAmount: 1_650_000, paidAt: "2026-11-11" });
      const inv2 = invoice({ id: "i2", reportingDate: "2026-11-18", paidAmount: 1_650_000, paidAt: "2026-11-18" });
      const c = base({ outcomes: twoOutcomes, feeInvoices: [inv1, inv2], legacySettlements: reverseSettlements });
      expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 3_300_000, settlementPaid: 0, totalPaid: 3_300_000 });
    });

    it("부분 입금 뒤 같은 정산 수금의 잔액을 수기 입력해도 차액을 이중 합산하지 않는다", () => {
      const partialInvoice = { ...paidInvoice, paidAmount: 150_000, paidAt: "2026-11-20" };
      const c = base({
        feeInvoices: [partialInvoice],
        legacySettlements: settled("2026-11-19"),
        terms: emptyTerms({
          version: 1,
          feeClaims: [{ id: "fc-bal", claimedAt: "2026-11-19", amount: 1_350_000, paidAt: "2026-11-19", paidAmount: 1_350_000, memo: "" }],
        }),
      });
      expect(paidFeeSummaryOf(c, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 1_500_000, settlementPaid: 0, totalPaid: 1_500_000 });
    });

    it("클로브 계산서와 1:1 짝지워진 수기 완납 청구(또는 부분 입금 후 받음 표시)도 정산정보 수금과 중복 소진한다", () => {
      // 1) 정산정보(공급가 150만, 11/19) + 클로브 완납(165만, 11/20) + 수기 완납(165만, 11/20) → 165만 1건만 센다.
      const manualFull = base({
        feeInvoices: [paidInvoice],
        legacySettlements: settled("2026-11-19"),
        terms: emptyTerms({
          version: 1,
          feeClaims: [{ id: "fc-full", claimedAt: "2026-11-16", amount: 1_650_000, paidAt: "2026-11-20", paidAmount: 1_650_000, memo: "" }],
        }),
      });
      expect(paidFeeSummaryOf(manualFull, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 1_650_000, settlementPaid: 0, totalPaid: 1_650_000 });

      // 2) 부분 입금 계산서(15만) + 수기 청구(165만)에 받음 표시로 완납 저장한 직후에도 정산정보 150만과 중복 소진한다.
      const partialThenMarked = base({
        feeInvoices: [{ ...paidInvoice, paidAmount: 150_000, paidAt: "2026-11-20" }],
        legacySettlements: settled("2026-11-19"),
        terms: emptyTerms({
          version: 1,
          feeClaims: [{ id: "fc-mark", claimedAt: "2026-11-16", amount: 1_650_000, paidAt: "2026-11-20", paidAmount: 1_650_000, memo: "" }],
        }),
      });
      expect(paidFeeSummaryOf(partialThenMarked, DEFAULT_FEE_RATES)).toEqual({ claimsPaid: 1_650_000, settlementPaid: 0, totalPaid: 1_650_000 });
    });
  });

  describe("성과와 이어진 정산정보 차수는 그 성과 종류의 성공보수 안에서만 센다(NO.985)", () => {
    const tier = (id: string, over: Partial<LegacySettlement> = {}): LegacySettlement => ({
      entryId: "e1", tierId: id, label: "", amount: 10_000_000, receivedAt: "2026-11-09", rate: null, feePaidAt: "2026-11-19", feeAmount: null, note: "", ...over,
    });
    const grant = fundOutcome({ id: "o2", kind: "grant", amount: 10_000_000 });
    const paidOf = (over: Partial<DashboardCustomer>) => paidFeeSummaryOf(base(over), DEFAULT_FEE_RATES).totalPaid;

    it("지원금 차수의 30% 수금은 지원금 성공보수로 세고 정책자금 몫을 깎지 않는다", () => {
      const outcomes = [fundOutcome(), grant];
      const fundTier = tier("p1", { amount: 50_000_000, rate: 3, bucket: "policy" });
      const grantTier = tier("g1", { rate: 30, bucket: "grant" });
      expect(paidOf({ outcomes, legacySettlements: [grantTier] })).toBe(3_000_000);
      expect(paidOf({ outcomes, legacySettlements: [grantTier, fundTier] })).toBe(4_500_000);
      // 정책자금 성과가 없어도 지원금 수금은 센다.
      expect(paidOf({ outcomes: [grant], legacySettlements: [grantTier] })).toBe(3_000_000);
    });

    it("차수에 요율·성공보수가 비었으면 그 종류의 요율로 계산한다", () => {
      const procurement = fundOutcome({ id: "o3", kind: "procurement", amount: 200_000_000 });
      const c = { contractDate: "2026-08-06", outcomes: [procurement] };
      expect(paidOf({ ...c, legacySettlements: [tier("c1", { amount: 200_000_000, bucket: "procurement" })] })).toBe(2_000_000);
    });

    it("인증·기타 차수와 확정 성과가 없는 종류의 차수는 세지 않는다", () => {
      expect(paidOf({ legacySettlements: [tier("x1", { feeAmount: 900_000, bucket: null })] })).toBe(0);
      expect(paidOf({ legacySettlements: [tier("x2", { rate: 30, bucket: "grant" })] })).toBe(0);
      expect(paidOf({ outcomes: [fundOutcome(), { ...grant, needsReview: true }], legacySettlements: [tier("x3", { rate: 30, bucket: "grant" })] })).toBe(0);
    });

    it("이어지지 않은 차수는 지금처럼 정책자금 몫으로 센다", () => {
      expect(paidOf({ legacySettlements: [tier("p1", { amount: 50_000_000, rate: 3 })] })).toBe(1_500_000);
      expect(paidOf({ outcomes: [grant], legacySettlements: [tier("p1", { rate: 30 })] })).toBe(0);
    });

    it("고용지원금 정산정보와 겹친 지원금 성과는 고용지원금 수금으로 한 번만 센다", () => {
      const labor = [{ tierId: "l1", label: "", amount: 10_000_000, receivedAt: "2026-11-09", successFee: 2_000_000, feePaidAt: "2026-11-19", note: "" }];
      expect(paidOf({ outcomes: [grant], laborSettlements: labor, legacySettlements: [tier("g1", { rate: 30, bucket: "grant" })] })).toBe(2_000_000);
    });

    it("고용지원금으로 이미 센 성과의 차수는 아직 못 받은 다른 지원금 성과를 「받음」으로 덮지 않는다", () => {
      const labor = [{ tierId: "l1", label: "", amount: 10_000_000, receivedAt: "2026-11-09", successFee: 2_000_000, feePaidAt: "2026-11-19", note: "" }];
      const unpaid = fundOutcome({ id: "o4", kind: "grant", amount: 20_000_000, receivedAt: "2026-11-12" });
      const c = { contractDate: "2026-08-06", outcomes: [grant, unpaid], laborSettlements: labor };
      const paidTier = tier("g1", { rate: 30, bucket: "grant", outcomeId: "o2" });
      expect(paidOf({ ...c, legacySettlements: [paidTier] })).toBe(2_000_000);
      // 다른 성과에 이어진 차수가 수금되면 그 성과의 몫은 센다.
      const other = tier("g2", { amount: 20_000_000, receivedAt: "2026-11-12", rate: 30, bucket: "grant", outcomeId: "o4" });
      expect(paidOf({ ...c, legacySettlements: [paidTier, other] })).toBe(8_000_000);
    });
  });

  it("(바) 환불 대상 아님 확정이 판단 계산 입력으로 넘어가 「환불 대상 아님」이 된다", () => {
    const refundExempt = [{ id: "x1", code: "cert-contract" as const, date: "2026-10-05", memo: "", createdAt: "", createdByName: "" }];
    const c = customer({ contractDate: "2026-10-01", terms: emptyTerms({ version: 1, refundExempt }) });
    expect(customerTermsOf(c).refundExempt).toEqual(refundExempt);
    const j = judgeCustomer(customerTermsOf(c), effectiveOutcomesOf(c), today, DEFAULT_FEE_RATES);
    expect(j.label).toBe("환불 대상 아님");
    expect(j.reason).toContain("기업인증제도 계약");
    expect(j.reason).toContain("2026-10-05");
    // 환불함 기록이 함께 있으면 환불 완료가 이긴다.
    const refunded = { ...c, refundRecorded: true };
    expect(judgeCustomer(customerTermsOf(refunded), [], today, DEFAULT_FEE_RATES).label).toBe("환불 완료");
  });

  describe("certReviewNeeded — 기업인증 계약 확인 필요 표시", () => {
    const evidence = [{ source: "cert-tab" as const, date: "2026-10-05", text: "19계약서작성일", author: "" }];
    const confirmed = [{ id: "x1", code: "cert-contract" as const, date: null, memo: "", createdAt: "", createdByName: "" }];
    const wait = { code: "period-left" } as const;

    it("후보 근거가 있고 확정이 없고 판단이 환불 대상 아님·환불 완료가 아니면 표시한다", () => {
      expect(certReviewNeeded(customer({ certEvidence: evidence }), wait)).toBe(true);
      expect(certReviewNeeded(customer({ certEvidence: evidence }), { code: "refund-due" })).toBe(true);
    });

    it("근거가 없으면 표시하지 않는다", () => {
      expect(certReviewNeeded(customer(), wait)).toBe(false);
    });

    it("기업인증제도 계약으로 이미 확정했으면 표시하지 않는다", () => {
      const c = customer({ certEvidence: evidence, terms: emptyTerms({ version: 1, refundExempt: confirmed }) });
      expect(certReviewNeeded(c, wait)).toBe(false);
    });

    it("다른 사유(S-OJT)만 확정한 경우엔 계약 확인 표시가 남는다", () => {
      const sojt = [{ ...confirmed[0], code: "sojt" as const }];
      expect(certReviewNeeded(customer({ certEvidence: evidence, terms: emptyTerms({ version: 1, refundExempt: sojt }) }), wait)).toBe(true);
    });

    it("이미 환불 대상 아님이거나 환불 완료면 표시하지 않는다", () => {
      expect(certReviewNeeded(customer({ certEvidence: evidence }), { code: "not-refund" })).toBe(false);
      expect(certReviewNeeded(customer({ certEvidence: evidence }), { code: "refund-done" })).toBe(false);
    });

    it("사람이 푼 근거(certAutoSkip)만 남았으면 표시하지 않고, 새 근거가 하나라도 있으면 표시한다(NO.838)", () => {
      const fresh = { source: "comment" as const, date: "2026-11-02", text: "벤처인증 계약 완료", author: "담당자 1" };
      const terms = emptyTerms({ version: 1, certAutoSkip: evidence.map(certEvidenceKey) });
      expect(certReviewNeeded(customer({ certEvidence: evidence, terms }), wait)).toBe(false);
      expect(certReviewNeeded(customer({ certEvidence: [fresh, ...evidence], terms }), wait)).toBe(true);
      expect(eligibleCertEvidence(customer({ certEvidence: [fresh, ...evidence], terms }))).toEqual([fresh]);
    });

    it("judgeDashboardCustomer 는 판단 계산 입력으로 바로 계산한 것과 같고, 자동 줄은 「(자동)」으로 적는다(NO.838)", () => {
      const plain = customer({ certEvidence: evidence });
      expect(judgeDashboardCustomer(plain, today, DEFAULT_FEE_RATES)).toEqual(
        judgeCustomer(customerTermsOf(plain), effectiveOutcomesOf(plain), today, DEFAULT_FEE_RATES),
      );
      const auto = [{ ...confirmed[0], date: "2026-10-05", auto: { evidence: evidence[0], keys: evidence.map(certEvidenceKey) } }];
      const c = customer({ certEvidence: evidence, terms: emptyTerms({ version: 1, refundExempt: auto }) });
      const j = judgeDashboardCustomer(c, today, DEFAULT_FEE_RATES);
      expect(j.code).toBe("not-refund");
      expect(j.reason).toContain("기업인증제도 계약(자동)");
    });
  });
});

describe("한 달 동안 받은 성공보수", () => {
  const claim = (paidAt: string | null) =>
    emptyTerms({
      version: 1,
      feeClaims: [{ id: "fc1", claimedAt: "2026-11-16", amount: 1_650_000, paidAt, paidAmount: 1_650_000, memo: "" }],
    });
  const settled = (feePaidAt: string) =>
    parseLegacySettlements("e1", [
      { id: "p1", label: "1차", 총액: 50_000_000, 수령일: "2026-11-09", 매출: 1_500_000, 정산일: feePaidAt },
    ]);

  it("입금일이 든 달에만 세고 다른 달에는 세지 않는다", () => {
    const target = fundCustomer({ terms: claim("2026-11-20") });
    expect(paidFeeInMonth(target, "2026-11")).toEqual({ amount: 1_650_000, undated: 0 });
    expect(paidFeeInMonth(target, "2026-12")).toEqual({ amount: 0, undated: 0 });
  });

  it("청구 기록과 정산정보 수금이 다른 달이면 각자 제 달에 센다", () => {
    const target = fundCustomer({ terms: claim("2026-11-20"), legacySettlements: settled("2026-12-03") });
    expect(paidFeeInMonth(target, "2026-11").amount).toBe(1_650_000);
    expect(paidFeeInMonth(target, "2026-12").amount).toBe(1_500_000);
  });

  it("입금일을 안 적은 돈은 이번 달로 세지 않고 따로 알린다", () => {
    expect(paidFeeInMonth(fundCustomer({ terms: claim(null) }), "2026-12")).toEqual({ amount: 0, undated: 1_650_000 });
  });

  it("입금일이 빈 청구가 수금일이 있는 정산과 같은 수금으로 짝지어지면 정산 수금일을 물려받는다", () => {
    const sameClaim = emptyTerms({
      version: 1,
      feeClaims: [{ id: "fc1", claimedAt: "2026-11-25", amount: 1_500_000, paidAt: null, paidAmount: 1_500_000, memo: "" }],
    });
    const full = fundCustomer({ terms: sameClaim, legacySettlements: settled("2026-12-03") });
    expect(paidFeeInMonth(full, "2026-12")).toEqual({ amount: 1_500_000, undated: 0 });
    expect(paidFeeSummaryOf(full).totalPaid).toBe(1_500_000);

    const partialInvoice: FeeInvoice = {
      id: "i-part",
      reportingDate: "2026-11-25",
      issueDate: null,
      item: "컨설팅 수수료",
      supplyValue: 1_500_000,
      totalAmount: 1_650_000,
      status: "ISSUED",
      paidAmount: 500_000,
      paidAt: null,
    };
    const partial = fundCustomer({ feeInvoices: [partialInvoice], legacySettlements: settled("2026-12-03") });
    expect(paidFeeInMonth(partial, "2026-12")).toEqual({ amount: 1_500_000, undated: 0 });
    expect(paidFeeSummaryOf(partial).totalPaid).toBe(1_500_000);
  });

  it("날짜 형식이 어긋난 입금일은 어느 달에도 빠뜨리지 않고 날짜 모르는 돈으로 센다", () => {
    const malformed = fundCustomer({ terms: claim("2026.12.03") });
    expect(paidFeeInMonth(malformed, "2026-12")).toEqual({ amount: 0, undated: 1_650_000 });
    expect(paidFeeInMonth(malformed, "2026-12").undated).toBe(paidFeeSummaryOf(malformed).totalPaid);
  });

  it("수금일이 빈 정산 줄은 받은 돈으로 세지 않는다", () => {
    expect(paidFeeInMonth(fundCustomer({ legacySettlements: settled("") }), "2026-12")).toEqual({ amount: 0, undated: 0 });
  });

  it("달마다 센 값과 날짜 모르는 돈을 더하면 받은 총액과 같다", () => {
    for (const target of [
      fundCustomer({ terms: claim("2026-11-20"), legacySettlements: settled("2026-12-03") }),
      fundCustomer({ terms: claim("2026-11-20"), legacySettlements: settled("2026-11-20") }),
      fundCustomer({ terms: claim(null), legacySettlements: settled("2026-12-03") }),
    ]) {
      const months = ["2026-11", "2026-12"].map((month) => paidFeeInMonth(target, month));
      const total = months[0].amount + months[1].amount + months[0].undated;
      expect(total).toBeGreaterThan(0);
      expect(total).toBe(paidFeeSummaryOf(target).totalPaid);
    }
  });
});
