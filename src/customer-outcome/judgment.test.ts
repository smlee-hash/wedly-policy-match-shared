import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEE_RATES,
  endsAtSelection,
  formatWon,
  isStuck,
  judgeCustomer,
  JUDGMENT_TONE,
  KIND_BUCKET,
  KIND_LABEL,
  lineStatus,
  OUTCOME_KINDS,
  OUTCOME_STAGES,
  pickOutcomes,
  rateFor,
  rateTableBasis,
  summarizeOutcomes,
  validateOutcomeInput,
  yearEnd,
  type CustomerTerms,
  type OutcomeLine,
} from "./judgment";

const TODAY = "2026-11-12";

function terms(over: Partial<CustomerTerms> = {}): CustomerTerms {
  return {
    contractDate: "2026-03-20",
    contractFee: 1_100_000,
    edition: "v2",
    signedAt: "2026-03-20",
    feeRates: {},
    faultChecked: false,
    faultReasons: [],
    faultMemo: "",
    refundSettled: false,
    ...over,
  };
}

function line(over: Partial<OutcomeLine> = {}): OutcomeLine {
  return {
    kind: "fund",
    stage: "received",
    amount: 50_000_000,
    receivedAt: "2026-06-10",
    needsReview: false,
    deletedAt: null,
    ...over,
  };
}

describe("성과로 세는 줄", () => {
  it("정책자금(비즈플러스카드) 「보증 완료」는 진행 중에만 잡히고 성과에는 안 잡힌다", () => {
    const j = judgeCustomer(
      terms({ edition: "v4", contractDate: "2026-06-20", signedAt: "2026-06-20" }),
      [line({ kind: "fund", stage: "guaranteed", amount: 30_000_000, receivedAt: null, guaranteedAt: "2026-09-25" })],
      TODAY,
    );
    expect(j.perfTotal).toBe(0);
    expect(j.pendingAmount).toBe(30_000_000);
    expect(j.pendingCount).toBe(1);
    expect(j.code).toBe("period-left");
  });

  it("선정·승인도 진행 중이고 신청은 진행 중 금액에 넣지 않는다", () => {
    const j = judgeCustomer(
      terms(),
      [
        line({ kind: "fund", stage: "selected", amount: 50_000_000, receivedAt: null, selectedAt: "2026-10-02" }),
        line({ kind: "fund", stage: "applied", amount: 100_000_000, receivedAt: null, appliedAt: "2026-10-15" }),
      ],
      TODAY,
    );
    expect(j.pendingAmount).toBe(50_000_000);
    expect(j.pendingCount).toBe(1);
  });

  it("「확인 필요」 줄과 지운 줄은 세지 않는다", () => {
    const j = judgeCustomer(
      terms(),
      [line({ needsReview: true, amount: 40_000_000 }), line({ deletedAt: "2026-11-01" })],
      TODAY,
    );
    expect(j.perfTotal).toBe(0);
    expect(j.reviewCount).toBe(1);
    expect(j.reviewAmount).toBe(40_000_000);
    expect(j.reason).toContain("확인 필요 1건");
  });

  it("계약일부터 1년 밖에 수령한 줄은 판단에 넣지 않는다", () => {
    const j = judgeCustomer(
      terms(),
      [line({ receivedAt: "2026-03-19" }), line({ receivedAt: "2027-03-20" })],
      TODAY,
    );
    expect(j.perfTotal).toBe(0);
  });

  it("인증·기타는 성과금액에 넣지 않는다", () => {
    const j = judgeCustomer(terms(), [line({ kind: "cert", amount: 0 }), line({ kind: "other", amount: 9_000_000 })], TODAY);
    expect(j.perfTotal).toBe(0);
  });

  it("카드는 발급 시점에 한도 전체를 센다", () => {
    const j = judgeCustomer(
      terms({ edition: "v4", contractDate: "2026-07-01", signedAt: "2026-07-01" }),
      [line({ kind: "fund", amount: 30_000_000, receivedAt: "2026-11-10" })],
      TODAY,
    );
    expect(j.perfByBucket.policy).toBe(30_000_000);
    expect(j.successFee).toBe(900_000);
  });
});

describe("선정에서 끝나는 성과", () => {
  it("인증은 금액과 상관없이 선정에서 끝난다", () => {
    expect([null, 0, 1_000_000].map((amount) => endsAtSelection("cert", amount))).toEqual([true, true, true]);
  });

  it("기타는 금액에 0 을 적은 것만 끝난다 — 비었으면 아직 모르는 것이다", () => {
    expect([0, BigInt(0), null, 1, BigInt(1)].map((amount) => endsAtSelection("other", amount))).toEqual([true, true, false, false, false]);
  });

  it("돈이 나오는 성과는 금액이 0 이어도 끝나지 않는다", () => {
    const paid = OUTCOME_KINDS.filter((kind) => kind !== "cert" && kind !== "other");
    expect(paid.filter((kind) => endsAtSelection(kind, 0))).toEqual([]);
  });
});

describe("성공보수", () => {
  it("계약금 110만·5,000만 수령이면 성과 5,000만, 성공보수 150만, 「환불 대상 아님」", () => {
    const j = judgeCustomer(terms(), [line()], TODAY);
    expect(j.perfTotal).toBe(50_000_000);
    expect(j.successFee).toBe(1_500_000);
    expect(j.code).toBe("not-refund");
    expect(j.label).toBe("환불 대상 아님");
  });

  it("고객별 합의 요율이 기본값보다 먼저고, 바꾸면 바로 다시 계산된다", () => {
    const lines = [line({ kind: "grant", amount: 20_000_000, receivedAt: "2026-08-01" })];
    expect(judgeCustomer(terms({ contractDate: "2026-04-10", signedAt: "2026-04-10" }), lines, TODAY).successFee).toBe(600_000);
    expect(
      judgeCustomer(terms({ contractDate: "2026-04-10", signedAt: "2026-04-10", feeRates: { grant: 30 } }), lines, TODAY).successFee,
    ).toBe(6_000_000);
  });

  it("6/4 이후 서명은 무상 30%, 그 전은 3%가 기본이다", () => {
    expect(rateFor(terms({ signedAt: "2026-06-04" }), "grant", DEFAULT_FEE_RATES)).toBe(30);
    expect(rateFor(terms({ signedAt: "2026-06-03" }), "grant", DEFAULT_FEE_RATES)).toBe(3);
    expect(rateFor(terms({ signedAt: null, contractDate: "2026-08-10" }), "grant", DEFAULT_FEE_RATES)).toBe(30);
    expect(rateFor(terms({ signedAt: "2026-06-20" }), "procurement", DEFAULT_FEE_RATES)).toBe(1);
  });

  it("기본 요율 표를 고른 날짜는 서명일이 먼저, 없으면 계약일이다 — 옆 창 「요율 표 기준」 글자와 같은 값", () => {
    expect(rateTableBasis(terms({ signedAt: "2026-06-10", contractDate: "2026-05-01" }))).toEqual({ date: "2026-06-10", from: "signed" });
    expect(rateTableBasis(terms({ signedAt: null, contractDate: "2026-05-01" }))).toEqual({ date: "2026-05-01", from: "contract" });
    expect(rateTableBasis(terms({ signedAt: null, contractDate: null }))).toEqual({ date: null, from: null });
    // 서명일이 6/4 뒤면 계약일이 그 전이어도 late 표(무상 30%)를 쓴다.
    expect(rateFor(terms({ signedAt: "2026-06-10", contractDate: "2026-05-01" }), "grant", DEFAULT_FEE_RATES)).toBe(30);
  });

  it("요율 0 합의도 기본값으로 바뀌지 않는다", () => {
    expect(rateFor(terms({ feeRates: { policy: 0 } }), "policy", DEFAULT_FEE_RATES)).toBe(0);
  });

  it("요율 순서는 고객별 합의 → 기존 정산정보 수수료율 → 판별 기본값이다", () => {
    const t = terms({ settlementRates: { policy: 5 } });
    expect(rateFor(t, "policy", DEFAULT_FEE_RATES)).toBe(5);
    expect(rateFor({ ...t, feeRates: { policy: 2 } }, "policy", DEFAULT_FEE_RATES)).toBe(2);
    expect(rateFor(t, "grant", DEFAULT_FEE_RATES)).toBe(3);
    expect(judgeCustomer(t, [line()], TODAY).successFee).toBe(2_500_000);
  });

  it("원 미만은 줄마다 반올림한다", () => {
    const j = judgeCustomer(terms(), [line({ amount: 12_345_678 })], TODAY);
    expect(j.successFee).toBe(370_370);
  });

  it("고용지원금 정산정보처럼 확정 성공보수가 입력된 줄은 요율 추정 대신 입력된 성공보수를 그대로 합산한다", () => {
    const j = judgeCustomer(
      terms({ contractDate: "2026-04-20", contractFee: 1_000_000, edition: "v2", signedAt: "2026-04-20" }),
      [
        line({
          kind: "grant",
          amount: 19_014_840,
          receivedAt: "2026-05-26",
          fixedSuccessFee: 4_753_710,
          fromLaborSettlement: true,
        }),
      ],
      TODAY,
    );
    expect(j.perfTotal).toBe(19_014_840);
    expect(j.laborPerfTotal).toBe(19_014_840);
    expect(j.successFee).toBe(4_753_710);
    expect(j.code).toBe("not-refund");
  });
});

describe("환불 판단", () => {
  it("1년이 지나고 수령이 없으면 「환불 조건 충족」", () => {
    const j = judgeCustomer(terms({ contractDate: "2025-11-05", signedAt: "2025-11-05" }), [], TODAY);
    expect(j.code).toBe("refund-due");
    expect(j.label).toBe("환불 조건 충족");
    expect(j.rank).toBe(0);
    expect(j.reason).toContain("제5조 2항");
  });

  it("1년 안이면 「기간 남음」과 남은 일수", () => {
    const j = judgeCustomer(terms({ contractDate: "2026-09-22", signedAt: null, edition: "v4" }), [], TODAY);
    expect(j.code).toBe("period-left");
    expect(j.daysLeft).toBe(314);
    expect(j.yearEnd).toBe("2027-09-22");
  });

  it("1년 끝까지 30일 이내면 앞쪽에 둔다", () => {
    const j = judgeCustomer(terms({ contractDate: "2025-12-10", signedAt: null }), [], TODAY);
    expect(j.daysLeft).toBe(28);
    expect(j.rank).toBe(2);
  });

  it("1년 끝 날이 되면 「환불 조건 충족」", () => {
    expect(judgeCustomer(terms({ contractDate: "2025-11-12" }), [], TODAY).code).toBe("refund-due");
  });

  it("귀책을 체크하면 「판단 보류(고객 귀책)」와 메모가 보인다", () => {
    const j = judgeCustomer(
      terms({ contractDate: "2025-11-05", faultChecked: true, faultReasons: ["na"], faultMemo: "7월 시중은행 대출을 알리지 않음" }),
      [],
      TODAY,
    );
    expect(j.code).toBe("fault-hold");
    expect(j.label).toBe("판단 보류(고객 귀책)");
    expect(j.reason).toContain("나.");
    expect(j.reason).toContain("7월 시중은행 대출을 알리지 않음");
  });

  it("달성했으면 귀책 체크보다 「환불 대상 아님」이 먼저다", () => {
    const j = judgeCustomer(terms({ faultChecked: true, faultReasons: ["ga"] }), [line()], TODAY);
    expect(j.code).toBe("not-refund");
  });

  it("판을 모르면 무엇보다 먼저 「판단 보류(계약서 판 확인 필요)」", () => {
    const j = judgeCustomer(terms({ edition: "unknown", contractDate: "2025-12-10" }), [line({ receivedAt: "2026-01-10" })], TODAY);
    expect(j.code).toBe("edition-unknown");
    expect(j.label).toBe("판단 보류(계약서 판 확인 필요)");
    expect(j.reason).toBe("3/13 이전 계약이라 서명본이 없어 제5조를 어느 판으로 볼지 모릅니다.");
  });

  it("3/13 이후 계약인데 판을 모르면(관리자가 「모름」을 고름) 3/13 이전이라고 쓰지 않는다", () => {
    const j = judgeCustomer(terms({ edition: "unknown", contractDate: "2026-07-01" }), [line()], TODAY);
    expect(j.code).toBe("edition-unknown");
    expect(j.reason).toBe("서명본이 없어 계약서 제5조를 어느 판으로 볼지 모릅니다.");
  });

  it("계약일이 없으면 판이 모름이어도 먼저 「계약일이 없습니다」로 판단 보류한다", () => {
    const j = judgeCustomer(terms({ contractDate: null }), [line()], TODAY);
    expect(j.code).toBe("no-contract-date");
    expect(j.yearEnd).toBeNull();
    const unknownNoDate = judgeCustomer(terms({ contractDate: null, edition: "unknown" }), [], TODAY);
    expect(unknownNoDate.code).toBe("no-contract-date");
    expect(unknownNoDate.reason).toBe("계약일이 없습니다.");
  });

  it("판2~4 에서 계약금이 비었거나 0원이면 「환불 대상 아님」이 아니라 판단 보류", () => {
    const blank = judgeCustomer(terms({ contractFee: null, contractDate: "2025-10-01" }), [], TODAY);
    expect(blank).toMatchObject({ code: "no-contract-fee", label: "판단 보류", reason: "계약금이 없습니다." });
    expect(judgeCustomer(terms({ contractFee: 0, edition: "v4" }), [], TODAY).code).toBe("no-contract-fee");
    // 판1 은 금액 기준이 없어 계약금이 비어도 그대로 판1 규칙을 따른다.
    expect(judgeCustomer(terms({ contractFee: null, edition: "v1" }), [line()], TODAY).code).toBe("not-refund");
  });

  it("판2는 정책자금+무상 합계가 계약금 이상이면 달성", () => {
    const j = judgeCustomer(
      terms(),
      [line({ amount: 600_000 }), line({ kind: "grant", amount: 500_000, receivedAt: "2026-05-01" })],
      TODAY,
    );
    expect(j.editionTotal).toBe(1_100_000);
    expect(j.code).toBe("not-refund");
  });

  it("판2는 공공조달 낙찰을 환불 기준 합계에 넣지 않고, 판4는 넣는다", () => {
    const proc = [line({ kind: "procurement", amount: 5_000_000, receivedAt: "2026-07-10" })];
    const v2 = judgeCustomer(terms({ contractDate: "2026-04-01" }), proc, TODAY);
    expect(v2.editionTotal).toBe(0);
    expect(v2.perfTotal).toBe(5_000_000);
    const v4 = judgeCustomer(terms({ edition: "v4", contractDate: "2026-07-01", signedAt: "2026-07-01" }), proc, TODAY);
    expect(v4.editionTotal).toBe(5_000_000);
    expect(v4.code).toBe("not-refund");
  });

  it("판1은 정책자금 수령이 하나라도 있으면 「환불 대상 아님」, 없으면 1년이 지나도 판단 보류", () => {
    const v1 = terms({ edition: "v1", contractDate: "2025-03-14", signedAt: "2025-03-14", contractFee: 3_300_000 });
    expect(judgeCustomer(v1, [line({ amount: 1_000_000, receivedAt: "2025-05-01" })], TODAY).code).toBe("not-refund");
    expect(judgeCustomer(v1, [line({ kind: "grant", amount: 9_000_000, receivedAt: "2025-05-01" })], TODAY).code).toBe("v1-hold");
  });

  it("환불이 끝난 업체는 1년 안·성과 0원이어도 「기간 남음」이 아니라 「환불 완료」로 맨 아래(NO.800)", () => {
    const refundDone = { refunds: [{ refundedAt: "2026-10-30", amount: 1_000_000 }], statusOnly: false, refundedRequests: [] };
    const j = judgeCustomer(terms({ contractDate: "2026-10-08", edition: "v4", signedAt: "2026-10-08", refundDone }), [], TODAY);
    expect(j.code).toBe("refund-done");
    expect(j.label).toBe("환불 완료");
    expect(j.reason).toBe("환불일 2026-10-30 · 환불 금액 100만원");
    // 목록 정렬은 「환불 대상 아님」(4)보다도 뒤.
    expect(j.rank).toBe(5);
  });

  it("「환불 완료」는 판 모름·계약일 없음·귀책·달성·1년 지남보다 먼저다", () => {
    const refundDone = { refunds: [], statusOnly: true, refundedRequests: [] };
    const cases: Array<Partial<CustomerTerms>> = [
      { edition: "unknown" },
      { contractDate: null },
      { faultChecked: true, faultReasons: ["da"] },
      { contractDate: "2025-11-05", refundSettled: true },
      { contractFee: null },
    ];
    for (const over of cases) expect(judgeCustomer(terms({ ...over, refundDone }), [], TODAY).code).toBe("refund-done");
    expect(judgeCustomer(terms({ refundDone }), [line()], TODAY).code).toBe("refund-done");
  });

  it("환불일이 비면 「환불일 미입력」 — 진행상태에만 적힌 업체·금액만 있는 차수", () => {
    const statusOnly = judgeCustomer(terms({ refundDone: { refunds: [], statusOnly: true, refundedRequests: [] } }), [], TODAY);
    expect(statusOnly.reason).toBe("환불일 미입력 · 진행상태에 환불·계약취하가 적혀 있음");
    const amountOnly = judgeCustomer(
      terms({ refundDone: { refunds: [{ refundedAt: null, amount: 1_800_000 }], statusOnly: false, refundedRequests: [] } }),
      [],
      TODAY,
    );
    expect(amountOnly.reason).toBe("환불일 미입력 · 환불 금액 180만원");
  });

  it("여러 차수면 환불일을 모두 적고 금액은 합친다", () => {
    const refunds = [
      { refundedAt: "2026-09-10", amount: 500_000 },
      { refundedAt: "2026-09-01", amount: 300_000 },
      { refundedAt: "2026-09-10", amount: null },
    ];
    const j = judgeCustomer(terms({ refundDone: { refunds, statusOnly: false, refundedRequests: [] } }), [], TODAY);
    expect(j.reason).toBe("환불일 2026-09-01, 2026-09-10 · 환불 금액 80만원");
  });

  it("옆 창 환불 요청 결과 「환불함」도 「환불 완료」 — 처리일을 함께 적는다", () => {
    const j = judgeCustomer(terms({ refundDone: { refunds: [], statusOnly: false, refundedRequests: [{ decidedAt: "2026-11-20" }] } }), [], TODAY);
    expect(j.code).toBe("refund-done");
    expect(j.reason).toBe("환불일 미입력 · 환불 요청 결과 「환불함」(2026-11-20 처리)");
  });

  it("환불 기록이 없으면(refundDone 없음·null) 판단은 전과 같다", () => {
    expect(judgeCustomer(terms(), [], TODAY).code).toBe("period-left");
    expect(judgeCustomer(terms({ refundDone: null }), [], TODAY).code).toBe("period-left");
  });

  it("환불 처리 결과가 남은 「환불 조건 충족」은 맨 앞에서 뺀다", () => {
    const j = judgeCustomer(terms({ contractDate: "2025-11-05", refundSettled: true }), [], TODAY);
    expect(j.code).toBe("refund-due");
    expect(j.rank).toBe(3);
  });
});

describe("수령 완료 저장 검사", () => {
  it("수령 완료는 날짜·금액이 없으면 저장되지 않는다", () => {
    expect(validateOutcomeInput({ kind: "fund", stage: "received", amount: null, receivedAt: null })).toEqual([
      "receivedAt",
      "amount",
    ]);
    expect(validateOutcomeInput({ kind: "fund", stage: "received", amount: 0, receivedAt: "2026-11-10" })).toEqual(["amount"]);
    expect(validateOutcomeInput({ kind: "fund", stage: "received", amount: 30_000_000, receivedAt: "2026-11-10" })).toEqual([]);
  });

  it("인증은 날짜만 있으면 된다", () => {
    expect(validateOutcomeInput({ kind: "cert", stage: "received", amount: null, receivedAt: "2026-06-01" })).toEqual([]);
    expect(validateOutcomeInput({ kind: "cert", stage: "received", amount: null, receivedAt: null })).toEqual(["receivedAt"]);
  });

  it("다른 단계는 날짜·금액이 비어도 된다", () => {
    expect(validateOutcomeInput({ kind: "fund", stage: "applied", amount: null, receivedAt: null })).toEqual([]);
  });

  it("보증 완료는 정책자금·보증에만 있다", () => {
    expect(validateOutcomeInput({ kind: "grant", stage: "guaranteed", amount: null, receivedAt: null })).toEqual(["stage"]);
    expect(validateOutcomeInput({ kind: "fund", stage: "guaranteed", amount: null, receivedAt: null })).toEqual([]);
    expect(validateOutcomeInput({ kind: "guarantee", stage: "guaranteed", amount: null, receivedAt: null })).toEqual([]);
  });

  it("종류는 상위 분류만 고른다 — 비즈플러스카드 같은 개별 정책은 정책명에 적는다(대표님 11/12)", () => {
    expect(OUTCOME_KINDS.map((k) => KIND_LABEL[k])).toEqual([
      "정책자금",
      "무상지원금",
      "보증",
      "인증",
      "공공조달 낙찰",
      "매출채권 유동화",
      "투자 유치",
      "기타",
    ]);
    expect(KIND_BUCKET.fund).toBe("policy");
  });

  it("금액은 0 이상 정수 원만 받는다", () => {
    expect(validateOutcomeInput({ kind: "fund", stage: "applied", amount: 1.5, receivedAt: null })).toEqual(["amount"]);
    expect(validateOutcomeInput({ kind: "fund", stage: "applied", amount: -1, receivedAt: null })).toEqual(["amount"]);
  });

  it("날짜는 실제 있는 YYYY-MM-DD 만 받는다", () => {
    expect(validateOutcomeInput({ kind: "fund", stage: "received", amount: 1, receivedAt: "2026-02-30" })).toEqual(["receivedAt"]);
  });
});

describe("1년 끝·멈춘 건", () => {
  it("1년 끝은 다음 해 같은 날, 2/29 는 3/1", () => {
    expect(yearEnd("2026-03-20")).toBe("2027-03-20");
    expect(yearEnd("2024-02-29")).toBe("2025-03-01");
    expect(yearEnd(null)).toBeNull();
  });

  it("선정·보증 완료 뒤 30일 넘게 수령 완료로 안 바뀌면 멈춘 건", () => {
    expect(isStuck(line({ kind: "fund", stage: "guaranteed", guaranteedAt: "2026-10-13", receivedAt: null }), TODAY)).toBe(false);
    expect(isStuck(line({ kind: "fund", stage: "guaranteed", guaranteedAt: "2026-10-12", receivedAt: null }), TODAY)).toBe(true);
    expect(isStuck(line({ kind: "fund", stage: "selected", selectedAt: "2026-10-02", receivedAt: null }), TODAY)).toBe(true);
    expect(isStuck(line({ stage: "received" }), TODAY)).toBe(false);
    // 돈이 나오지 않는 기타 지원은 선정에서 끝난다. 금액이 비었으면 아직 모르는 것이고, 인증은 「인증 받은 날」을 기다린다.
    const old = { stage: "selected", selectedAt: "2026-10-02", receivedAt: null } as const;
    expect(isStuck(line({ ...old, kind: "other", amount: 0 }), TODAY)).toBe(false);
    expect(isStuck(line({ ...old, kind: "other", amount: null }), TODAY)).toBe(true);
    expect(isStuck(line({ ...old, kind: "cert", amount: null }), TODAY)).toBe(true);
  });
});

describe("성과 모아 보기", () => {
  const rows = [
    { line: line({ amount: 50_000_000, receivedAt: "2026-06-10" }), owner: "담당자 1", affiliation: "위들리" },
    { line: line({ kind: "grant", amount: 20_000_000, receivedAt: "2026-10-20" }), owner: "담당자 5", affiliation: "일루아" },
    { line: line({ kind: "fund", stage: "selected", amount: 50_000_000, receivedAt: null, selectedAt: "2026-10-02" }), owner: "담당자 5", affiliation: "일루아" },
    { line: line({ needsReview: true, amount: 40_000_000, receivedAt: "2026-10-28" }), owner: "담당자 6", affiliation: "컨설턴트" },
  ];

  it("수령 완료 건수·금액을 종류별로 모으고 확인 필요는 빼고 따로 센다", () => {
    const s = summarizeOutcomes(rows, {}, TODAY);
    expect(s.receivedCount).toBe(2);
    expect(s.receivedAmount).toBe(70_000_000);
    expect(s.byKind.fund).toEqual({ count: 1, amount: 50_000_000 });
    expect(s.byKind.grant).toEqual({ count: 1, amount: 20_000_000 });
    expect(s.pendingCount).toBe(1);
    expect(s.pendingAmount).toBe(50_000_000);
    expect(s.stuckCount).toBe(1);
    expect(s.reviewCount).toBe(1);
  });

  it("담당·소속·기간으로 거른다", () => {
    expect(summarizeOutcomes(rows, { affiliation: "일루아" }, TODAY).receivedAmount).toBe(20_000_000);
    expect(summarizeOutcomes(rows, { owner: "담당자 1" }, TODAY).receivedAmount).toBe(50_000_000);
    expect(summarizeOutcomes(rows, { from: "2026-10-01", to: "2026-10-31" }, TODAY).receivedAmount).toBe(20_000_000);
    expect(summarizeOutcomes(rows, { kind: "fund" }, TODAY).receivedCount).toBe(1);
  });
});

describe("모아 보기 기간·멈춘 건", () => {
  const rows = [
    { line: line({ amount: 20_000_000, receivedAt: "2026-10-20", kind: "grant" }), owner: "담당자 5", affiliation: "일루아" },
    { line: line({ stage: "selected", amount: 50_000_000, receivedAt: null, selectedAt: "2026-10-02" }), owner: "담당자 5", affiliation: "일루아" },
    { line: line({ stage: "guaranteed", amount: 30_000_000, receivedAt: null, guaranteedAt: "2026-11-01" }), owner: "담당자 2", affiliation: "컨설턴트" },
    { line: line({ kind: "other", amount: 7_000_000, receivedAt: "2026-10-21" }), owner: "담당자 2", affiliation: "컨설턴트" },
  ];

  it("진행 중은 그 단계 날짜가 기간 안일 때만 세고, 30일 넘게 멈춘 건은 기간과 상관없이 센다", () => {
    const p = pickOutcomes(rows, { from: "2026-10-05", to: "2026-11-12" }, TODAY);
    expect(p.pending.map((r) => r.line.amount)).toEqual([30_000_000]);
    expect(p.stuck.map((r) => r.line.amount)).toEqual([50_000_000]);
    expect(p.received.map((r) => r.line.amount)).toEqual([20_000_000, 7_000_000]);
  });

  it("기타 종류 금액도 수령 완료 합계에 넣는다(성공보수·환불 판단에는 안 넣음)", () => {
    expect(summarizeOutcomes(rows, {}, TODAY).receivedAmount).toBe(27_000_000);
  });
});

describe("옆 창 성과 내역의 「판단에」 표시", () => {
  const t = terms({ edition: "v2", contractDate: "2026-03-20" });
  it("1년 안 수령 완료는 셈, 판 기준 밖 묶음은 성공보수만", () => {
    expect(lineStatus(t, line({ receivedAt: "2026-06-10" }))).toBe("counted");
    expect(lineStatus(t, line({ kind: "procurement", receivedAt: "2026-06-10" }))).toBe("fee-only");
  });
  it("확인 필요·진행 중·금액 없는 종류·1년 밖·판 기준 밖을 가른다", () => {
    expect(lineStatus(t, line({ needsReview: true }))).toBe("review");
    expect(lineStatus(t, line({ stage: "selected", receivedAt: null }))).toBe("not-received");
    expect(lineStatus(t, line({ kind: "cert", amount: null }))).toBe("no-amount-kind");
    expect(lineStatus(t, line({ receivedAt: "2027-04-01" }))).toBe("outside-year");
    expect(lineStatus(t, line({ kind: "investment", receivedAt: "2027-04-01" }))).toBe("outside-edition");
    // 판을 모르면 정책자금·무상지원금만 판 기준 안으로 본다.
    expect(lineStatus(terms({ edition: "unknown" }), line({ kind: "grant", receivedAt: "2027-04-01" }))).toBe("outside-year");
  });
});

describe("금액 표기", () => {
  it("만·억 단위로 쓴다", () => {
    expect(formatWon(1_500_000)).toBe("150만원");
    expect(formatWon(124_500_000)).toBe("1억 2,450만원");
    expect(formatWon(100_000_000)).toBe("1억원");
    expect(formatWon(370_370)).toBe("370,370원");
    expect(formatWon(0)).toBe("0원");
    expect(formatWon(null)).toBe("—");
  });
});

describe("환불 대상 아님 확정(refundExempt)", () => {
  const exempt = (code: "cert-contract" | "sojt" | "owner", date: string | null = null, memo = "") => ({ code, date, memo });

  it("(바) 기업인증제도 계약 확정이 있고 수령이 0이면 「환불 대상 아님」 — 사유에 라벨과 날짜를 적고 순위는 4다", () => {
    const j = judgeCustomer(terms({ refundExempt: [exempt("cert-contract", "2026-10-05")] }), [], TODAY);
    expect(j.code).toBe("not-refund");
    expect(j.label).toBe("환불 대상 아님");
    expect(j.rank).toBe(4);
    expect(j.reason).toContain("기업인증제도 계약");
    expect(j.reason).toContain("2026-10-05");
  });

  it("날짜를 모르면 라벨만 적는다", () => {
    const j = judgeCustomer(terms({ refundExempt: [exempt("sojt")] }), [], TODAY);
    expect(j.code).toBe("not-refund");
    expect(j.reason).toContain("S-OJT 지원금 수령");
    expect(j.reason).not.toContain("null");
  });

  it("확정이 여러 개면 사유를 모두 적는다", () => {
    const j = judgeCustomer(terms({ refundExempt: [exempt("cert-contract", "2026-10-05"), exempt("sojt", "2026-11-02")] }), [], TODAY);
    expect(j.reason).toContain("기업인증제도 계약 2026-10-05");
    expect(j.reason).toContain("S-OJT 지원금 수령 2026-11-02");
  });

  it("대표 확정은 메모를 사유에 함께 적는다", () => {
    const j = judgeCustomer(terms({ refundExempt: [exempt("owner", "2026-11-03", "전액 서비스로 대체하기로 합의")] }), [], TODAY);
    expect(j.reason).toContain("대표 확정 2026-11-03");
    expect(j.reason).toContain("전액 서비스로 대체하기로 합의");
  });

  it("자동 확정 줄은 판단 근거·세부 내용 모두 라벨 바로 뒤에 「(자동)」을 붙이고, 사람 확정 글은 그대로다(NO.838)", () => {
    const auto = { evidence: { source: "comment" as const, date: "2026-12-01", text: "벤처인증 계약 완료", author: "담당자 1" }, keys: [] };
    const j = judgeCustomer(terms({ refundExempt: [{ ...exempt("cert-contract", "2026-12-01"), auto }] }), [], TODAY);
    expect(j.code).toBe("not-refund");
    expect(j.reason).toBe("환불 대상 아님으로 확정 — 기업인증제도 계약(자동) 2026-12-01");
    expect(j.details[0]).toBe("환불 대상 아님 확정 — 기업인증제도 계약(자동) 2026-12-01");
    const manual = judgeCustomer(terms({ refundExempt: [exempt("cert-contract", "2026-12-01")] }), [], TODAY);
    expect(manual.reason).toBe("환불 대상 아님으로 확정 — 기업인증제도 계약 2026-12-01");
    expect(manual.details[0]).toBe("환불 대상 아님 확정 — 기업인증제도 계약 2026-12-01");
    // 자동 줄과 사람 줄이 갈라도 판단 숫자는 같다.
    expect({ ...j, reason: "", details: j.details.slice(1) }).toEqual({ ...manual, reason: "", details: manual.details.slice(1) });
  });

  it("(바) 환불함 기록이 함께 있으면 「환불 완료」가 이긴다", () => {
    const refundDone = { refunds: [], statusOnly: false, refundedRequests: [{ decidedAt: "2026-11-20" }] };
    const j = judgeCustomer(terms({ refundExempt: [exempt("cert-contract", "2026-10-05")], refundDone }), [], TODAY);
    expect(j.code).toBe("refund-done");
    expect(j.rank).toBe(5);
  });

  it("판 모름·계약일 없음·계약금 없음·귀책·1년 지남·판1보다도 먼저다", () => {
    const refundExempt = [exempt("cert-contract", "2026-10-05")];
    const cases: Array<Partial<CustomerTerms>> = [
      { edition: "unknown" },
      { contractDate: null },
      { contractFee: null },
      { faultChecked: true, faultReasons: ["da"] },
      { contractDate: "2025-11-05" },
      { edition: "v1" },
    ];
    for (const over of cases) expect(judgeCustomer(terms({ ...over, refundExempt }), [], TODAY).code).toBe("not-refund");
  });

  it("확정이 없으면(빈 목록·없음) 판단은 전과 같다", () => {
    expect(judgeCustomer(terms({ refundExempt: [] }), [], TODAY).code).toBe("period-left");
    expect(judgeCustomer(terms(), [], TODAY).code).toBe("period-left");
    expect(judgeCustomer(terms({ contractDate: "2025-11-05", refundExempt: [] }), [], TODAY).code).toBe("refund-due");
  });

  it("확정이 있어도 성과 숫자와 성공보수는 그대로 계산한다", () => {
    const j = judgeCustomer(terms({ edition: "v4", refundExempt: [exempt("cert-contract")] }), [line({ amount: 50_000_000, receivedAt: "2026-08-10" })], TODAY);
    expect(j.perfTotal).toBe(50_000_000);
    expect(j.successFee).toBe(1_500_000);
    expect(j.editionTotal).toBe(50_000_000);
  });
});

describe("판단 근거 칩·세부 내용(NO.918)", () => {
  const chipLabels = (t: Partial<CustomerTerms>, lines: OutcomeLine[] = []) => judgeCustomer(terms(t), lines, TODAY).chips.map((c) => c.label);

  describe("환불 조건 충족", () => {
    const due = { contractDate: "2025-10-01", signedAt: "2025-10-01", contractFee: 10_000_000 };

    it("「성과 < 계약금」「1년 지남」「제5조 2항」 칩과, 비교·1년 끝을 한 줄씩 적은 세부 내용", () => {
      const j = judgeCustomer(terms(due), [line({ amount: 2_000_000, receivedAt: "2026-03-01" })], TODAY);
      expect(j.code).toBe("refund-due");
      expect(j.chips).toEqual([
        { label: "성과 < 계약금", tone: "red" },
        { label: "1년 지남", tone: "gray" },
        { label: "제5조 2항", tone: "gray" },
      ]);
      expect(j.details).toEqual(["1년 동안 성과 200만원 < 계약금 1,000만원(제5조 2항)", "1년 끝 2026-10-01 · 42일 지남"]);
    });

    it("확인 필요 줄이 있으면 「확인 필요 N건」 칩과 건수·금액 줄을 더한다", () => {
      const j = judgeCustomer(
        terms(due),
        [line({ amount: 2_000_000, receivedAt: "2026-03-01" }), line({ kind: "grant", amount: 9_000_000, receivedAt: "2026-04-01", needsReview: true })],
        TODAY,
      );
      expect(j.chips.map((c) => c.label)).toEqual(["성과 < 계약금", "1년 지남", "제5조 2항", "확인 필요 1건"]);
      expect(j.chips[3].tone).toBe("warn");
      expect(j.details).toContain("확인 필요 1건(900만원)은 확인 전이라 안 셈");
    });

    it("1년 끝 날(0일)에도 「1년 지남」이고 세부 내용은 남은 일수 칸과 같은 「0일 지남」", () => {
      const j = judgeCustomer(terms({ contractDate: "2025-11-12" }), [], TODAY);
      expect(j.chips.map((c) => c.label)).toContain("1년 지남");
      expect(j.details).toContain("1년 끝 2026-11-12 · 0일 지남");
    });
  });

  describe("기간 남음", () => {
    it("「N일 남음」「성과 ○% 달성」 칩, 세부 내용은 지금 성과 / 계약금과 1년 끝", () => {
      const j = judgeCustomer(terms(), [line({ amount: 550_000, receivedAt: "2026-05-01" })], TODAY);
      expect(j.code).toBe("period-left");
      expect(j.chips).toEqual([
        { label: "128일 남음", tone: "gray" },
        { label: "성과 50% 달성", tone: "gray" },
      ]);
      expect(j.details).toEqual(["지금 성과 55만원 / 계약금 110만원", "1년 끝 2027-03-20 · 128일 남음"]);
    });

    it("30일 이내면 남은 일수 칩을 강조색으로 둔다", () => {
      const j = judgeCustomer(terms({ contractDate: "2025-12-10", signedAt: null }), [], TODAY);
      expect(j.chips[0]).toEqual({ label: "28일 남음", tone: "warn" });
    });

    it("달성 비율은 내림이라 계약금에 못 미치면 100%로 보이지 않는다", () => {
      const j = judgeCustomer(terms(), [line({ amount: 1_099_999, receivedAt: "2026-05-01" })], TODAY);
      expect(j.code).toBe("period-left");
      expect(j.chips[1].label).toBe("성과 99% 달성");
    });

    it("확인 필요는 칩 없이 세부 내용에 한 줄로 적는다", () => {
      const j = judgeCustomer(terms(), [line({ amount: 40_000_000, needsReview: true })], TODAY);
      expect(j.chips).toHaveLength(2);
      expect(j.details).toContain("확인 필요 1건(4,000만원)은 확인 전이라 안 셈");
    });
  });

  describe("환불 대상 아님", () => {
    it("판2~4 달성은 「성과 ≥ 계약금」", () => {
      const j = judgeCustomer(terms(), [line()], TODAY);
      expect(j.chips).toEqual([{ label: "성과 ≥ 계약금", tone: "blue" }]);
      expect(j.details).toEqual(["1년 안 성과 5,000만원 ≥ 계약금 110만원(제5조 2항)", "1년 끝 2027-03-20 · 128일 남음"]);
    });

    it("판1 달성은 「정책자금 수령(판1)」", () => {
      const j = judgeCustomer(terms({ edition: "v1", contractDate: "2026-03-14", signedAt: "2026-03-14" }), [line()], TODAY);
      expect(j.chips).toEqual([{ label: "정책자금 수령(판1)", tone: "blue" }]);
      expect(j.details[0]).toBe("정책자금 수령이 있습니다(판1 제5조 2항).");
      expect(j.details).toContain("1년 안 정책자금·보증 수령 5,000만원");
    });

    it("확정은 「대상 아님 확정」 — 세부 내용은 사유마다 한 줄, 메모는 자르지 않는다", () => {
      const memo = "고객사 사정으로 계약 범위를 바꿔 전액 서비스로 대체하기로 대표님과 직접 합의함(11/3 통화)";
      expect(memo.length).toBeGreaterThan(40);
      const j = judgeCustomer(
        terms({ refundExempt: [{ code: "cert-contract", date: "2026-10-05", memo: "" }, { code: "owner", date: "2026-11-03", memo }] }),
        [],
        TODAY,
      );
      expect(j.chips).toEqual([{ label: "대상 아님 확정", tone: "blue" }]);
      expect(j.details).toEqual([
        "환불 대상 아님 확정 — 기업인증제도 계약 2026-10-05",
        `환불 대상 아님 확정 — 대표 확정 2026-11-03(${memo})`,
        "1년 안 성과 0원 / 계약금 110만원",
        "1년 끝 2027-03-20 · 128일 남음",
      ]);
    });

    it("확정한 업체도 성과/계약금·기준 밖 성과·확인 필요를 빠짐없이 적는다", () => {
      const refundExempt = [{ code: "sojt" as const, date: null, memo: "" }];
      const lines = [line({ amount: 550_000 }), line({ kind: "procurement", amount: 5_000_000 }), line({ amount: 9_000_000, needsReview: true })];
      const tail = ["1년 끝 2027-03-20 · 128일 남음", "확인 필요 1건(900만원)은 확인 전이라 안 셈"];
      const j = judgeCustomer(terms({ refundExempt }), lines, TODAY);
      expect(j.details.slice(1)).toEqual([
        "1년 안 성과 55만원 / 계약금 110만원",
        "성과금액 555만원 가운데 판2 환불 기준 밖 500만원은 판단에 넣지 않음",
        ...tail,
      ]);
      // 견줄 수 없으면(판 모름·계약금 없음) 비교 줄을 지어내지 않는다.
      expect(judgeCustomer(terms({ refundExempt, edition: "unknown" }), lines, TODAY).details.slice(1)).toEqual(tail);
      expect(judgeCustomer(terms({ refundExempt, contractFee: null }), [lines[2]], TODAY).details.slice(1)).toEqual(tail);
    });
  });

  describe("판단 보류", () => {
    it("계약일이 없으면 「계약일 없음」", () => {
      const j = judgeCustomer(terms({ contractDate: null }), [], TODAY);
      expect(j.chips).toEqual([{ label: "계약일 없음", tone: "warn" }]);
      expect(j.details).toEqual(["계약일이 없습니다."]);
    });

    it("계약일이 없어도 확인 필요 건수·금액은 적는다", () => {
      const j = judgeCustomer(terms({ contractDate: null }), [line({ amount: 9_000_000, needsReview: true })], TODAY);
      expect(j.details).toEqual(["계약일이 없습니다.", "확인 필요 1건(900만원)은 확인 전이라 안 셈"]);
    });

    it("계약금이 없으면 「계약금 없음」", () => {
      const j = judgeCustomer(terms({ contractFee: null, contractDate: "2025-10-01" }), [], TODAY);
      expect(j.code).toBe("no-contract-fee");
      expect(j.chips).toEqual([{ label: "계약금 없음", tone: "warn" }]);
      expect(j.details).toEqual(["계약금이 없습니다.", "1년 끝 2026-10-01 · 42일 지남"]);
    });

    it("판을 모르면 「서명본 없음」", () => {
      const j = judgeCustomer(terms({ edition: "unknown", contractDate: "2025-12-10" }), [line({ receivedAt: "2026-01-10" })], TODAY);
      expect(j.chips).toEqual([{ label: "서명본 없음", tone: "warn" }]);
      expect(j.details).toEqual(["3/13 이전 계약이라 서명본이 없어 제5조를 어느 판으로 볼지 모릅니다.", "1년 끝 2026-12-10 · 28일 남음"]);
    });

    it("귀책이면 「고객 귀책」 — 사유(가~마·그 밖)와 메모를 한 줄씩 빠짐없이 적는다", () => {
      const j = judgeCustomer(
        terms({ contractDate: "2025-11-05", faultChecked: true, faultReasons: ["na", "etc"], faultMemo: "7월 시중은행 대출을 알리지 않음" }),
        [],
        TODAY,
      );
      expect(j.code).toBe("fault-hold");
      expect(j.chips).toEqual([{ label: "고객 귀책", tone: "warn" }]);
      expect(j.details).toEqual([
        "고객 귀책(제5조 3항) — 나. 새 대출을 알리지 않음",
        "고객 귀책(제5조 3항) — 그 밖의 고객 귀책(서류를 내지 않음 등)",
        "귀책 메모 — 7월 시중은행 대출을 알리지 않음",
        "1년 안 성과 0원 < 계약금 110만원",
        "1년 끝 2026-11-05 · 7일 지남",
      ]);
    });

    it("귀책 사유를 고르지 않았으면 「사유 미선택」으로 적는다", () => {
      const j = judgeCustomer(terms({ contractDate: "2025-11-05", faultChecked: true }), [], TODAY);
      expect(j.details[0]).toBe("고객 귀책(제5조 3항) — 사유 미선택");
    });

    it("판1 미달은 「판1 직접 판단」", () => {
      const v1 = terms({ edition: "v1", contractDate: "2025-03-14", signedAt: "2025-03-14", contractFee: 3_300_000 });
      const j = judgeCustomer(v1, [line({ kind: "grant", amount: 9_000_000, receivedAt: "2025-05-01" })], TODAY);
      expect(j.code).toBe("v1-hold");
      expect(j.chips).toEqual([{ label: "판1 직접 판단", tone: "warn" }]);
      expect(j.details).toEqual([
        "판1은 1년·금액 기준이 없어 정책자금 수령 여부를 직접 판단해야 합니다.",
        "1년 안 정책자금·보증 수령 0원",
        "성과금액 900만원 가운데 판1 환불 기준 밖 900만원은 판단에 넣지 않음",
        "1년 끝 2026-03-14 · 243일 지남",
      ]);
    });

    it("판1에 귀책이 있으면 「고객 귀책」 뒤에 「판1 직접 판단」과 그 이유도 보인다", () => {
      const v1 = terms({ edition: "v1", contractDate: "2025-03-14", signedAt: "2025-03-14", faultChecked: true, faultReasons: ["na"] });
      const j = judgeCustomer(v1, [], TODAY);
      expect(j.code).toBe("fault-hold");
      expect(j.chips).toEqual([
        { label: "고객 귀책", tone: "warn" },
        { label: "판1 직접 판단", tone: "warn" },
      ]);
      expect(j.details).toEqual([
        "고객 귀책(제5조 3항) — 나. 새 대출을 알리지 않음",
        "판1은 1년·금액 기준이 없어 정책자금 수령 여부를 직접 판단해야 합니다.",
        "1년 안 정책자금·보증 수령 0원",
        "1년 끝 2026-03-14 · 243일 지남",
      ]);
    });

    it("보류 사실이 여럿이면 판단 갈래 순서(계약일 → 서명본 → 계약금 → 귀책)로 모두 보이고 세부 내용도 같은 순서로 적는다", () => {
      const j = judgeCustomer(
        terms({ contractDate: "2025-12-10", contractFee: null, edition: "unknown", faultChecked: true, faultReasons: ["ga"], faultMemo: "" }),
        [],
        TODAY,
      );
      expect(j.code).toBe("edition-unknown");
      expect(j.chips.map((c) => c.label)).toEqual(["서명본 없음", "계약금 없음", "고객 귀책"]);
      expect(j.chips.every((c) => c.tone === "warn")).toBe(true);
      expect(j.details).toEqual([
        "3/13 이전 계약이라 서명본이 없어 제5조를 어느 판으로 볼지 모릅니다.",
        "계약금이 없습니다.",
        "고객 귀책(제5조 3항) — 가. 신용점수 하락 사유를 알리지 않음",
        "1년 끝 2026-12-10 · 28일 남음",
      ]);
    });

    it("계약일이 없으면 판은 계약일로 정해지므로 「서명본 없음」을 따로 붙이지 않는다", () => {
      const j = judgeCustomer(
        terms({ contractDate: null, contractFee: null, edition: "unknown", faultChecked: true, faultReasons: ["ga"], faultMemo: "" }),
        [],
        TODAY,
      );
      expect(j.code).toBe("no-contract-date");
      expect(j.chips.map((c) => c.label)).toEqual(["계약일 없음", "계약금 없음", "고객 귀책"]);
      expect(j.details).toEqual([
        "계약일이 없습니다.",
        "계약금이 없습니다.",
        "고객 귀책(제5조 3항) — 가. 신용점수 하락 사유를 알리지 않음",
      ]);
    });

    it("첫 칩은 늘 판단을 정한 보류 원인이다", () => {
      const cases: [Partial<CustomerTerms>, string, string][] = [
        [{ contractDate: null, contractFee: null, edition: "unknown", faultChecked: true }, "no-contract-date", "계약일 없음"],
        [{ contractDate: "2025-12-10", contractFee: null, edition: "unknown", faultChecked: true }, "edition-unknown", "서명본 없음"],
        [{ contractDate: "2025-10-01", contractFee: null, faultChecked: true }, "no-contract-fee", "계약금 없음"],
        [{ contractDate: "2025-11-05", faultChecked: true }, "fault-hold", "고객 귀책"],
      ];
      for (const [over, code, first] of cases) {
        const j = judgeCustomer(terms(over), [], TODAY);
        expect(j.code).toBe(code);
        expect(j.chips[0]?.label).toBe(first);
      }
    });

    it("판1은 계약금이 비어도 「계약금 없음」을 붙이지 않는다", () => {
      expect(chipLabels({ edition: "v1", contractDate: null, contractFee: null })).toEqual(["계약일 없음"]);
    });
  });

  describe("환불 완료", () => {
    it("「환불 완료」와 환불일 칩, 세부 내용은 환불일·환불 금액을 한 줄씩", () => {
      const refundDone = { refunds: [{ refundedAt: "2026-10-30", amount: 1_000_000 }], statusOnly: false, refundedRequests: [] };
      const j = judgeCustomer(terms({ refundDone }), [], TODAY);
      expect(j.chips).toEqual([
        { label: "환불 완료", tone: "purple" },
        { label: "2026-10-30", tone: "gray" },
      ]);
      expect(j.details).toEqual(["환불일 2026-10-30", "환불 금액 100만원", "1년 안 성과 0원 / 계약금 110만원", "1년 끝 2027-03-20 · 128일 남음"]);
    });

    it("환불이 끝났어도 판1은 정책자금 수령을, 확인 필요는 건수·금액을 적는다", () => {
      const refundDone = { refunds: [{ refundedAt: "2026-10-30", amount: null }], statusOnly: false, refundedRequests: [] };
      const j = judgeCustomer(
        terms({ refundDone, edition: "v1", contractDate: "2026-03-14", signedAt: "2026-03-14" }),
        [line(), line({ amount: 9_000_000, needsReview: true })],
        TODAY,
      );
      expect(j.details).toEqual([
        "환불일 2026-10-30",
        "1년 안 정책자금·보증 수령 5,000만원",
        "1년 끝 2027-03-14 · 122일 남음",
        "확인 필요 1건(900만원)은 확인 전이라 안 셈",
      ]);
    });

    it("환불일이 없으면 날짜 칩 없이 「환불 완료」 하나 — 진행상태·환불 요청 결과도 한 줄씩", () => {
      const j = judgeCustomer(
        terms({ contractDate: null, refundDone: { refunds: [], statusOnly: true, refundedRequests: [{ decidedAt: "2026-11-20" }] } }),
        [],
        TODAY,
      );
      expect(j.chips).toEqual([{ label: "환불 완료", tone: "purple" }]);
      expect(j.details).toEqual(["환불일 미입력", "진행상태에 환불·계약취하가 적혀 있음", "환불 요청 결과 「환불함」(2026-11-20 처리)"]);
    });

    it("환불일이 많아도 칩은 4개까지 — 넘치는 날짜는 「외 N건」으로 줄이고 세부 내용엔 모두 적는다", () => {
      const refunds = ["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01"].map((refundedAt) => ({ refundedAt, amount: 100_000 }));
      const j = judgeCustomer(terms({ refundDone: { refunds, statusOnly: false, refundedRequests: [] } }), [], TODAY);
      expect(j.chips.map((c) => c.label)).toEqual(["환불 완료", "2026-06-01", "2026-07-01", "외 2건"]);
      expect(j.details[0]).toBe("환불일 2026-06-01, 2026-07-01, 2026-08-01, 2026-09-01");
    });
  });

  it("판 기준 밖 성과가 있으면 성과금액 칸 숫자와 판단에 넣은 숫자를 함께 적는다", () => {
    const j = judgeCustomer(terms({ contractDate: "2026-04-01" }), [line({ kind: "procurement", amount: 5_000_000, receivedAt: "2026-07-10" })], TODAY);
    expect(j.code).toBe("period-left");
    expect(j.details).toContain("성과금액 500만원 가운데 판2 환불 기준 밖 500만원은 판단에 넣지 않음");
  });

  it("어느 판단이든 칩은 1~4개이고 첫 칩 색은 판단 색 규칙(JUDGMENT_TONE)을 따른다 — 30일 이내 기간 남음만 강조색", () => {
    const cases: Array<[Partial<CustomerTerms>, OutcomeLine[]]> = [
      [{ contractDate: "2025-10-01", contractFee: 10_000_000 }, [line({ amount: 2_000_000, receivedAt: "2026-03-01" }), line({ needsReview: true })]],
      [{}, []],
      [{}, [line()]],
      [{ refundExempt: [{ code: "sojt", date: null, memo: "" }] }, []],
      [{ contractDate: null, contractFee: null, edition: "unknown", faultChecked: true }, []],
      [{ contractFee: 0, edition: "v4" }, []],
      [{ contractDate: "2025-11-05", faultChecked: true }, []],
      [{ edition: "v1", contractDate: "2025-03-14" }, []],
      [{ refundDone: { refunds: [], statusOnly: true, refundedRequests: [] } }, []],
    ];
    for (const [over, lines] of cases) {
      const j = judgeCustomer(terms(over), lines, TODAY);
      expect(j.chips.length).toBeGreaterThanOrEqual(1);
      expect(j.chips.length).toBeLessThanOrEqual(4);
      expect(j.chips[0].tone).toBe(JUDGMENT_TONE[j.code]);
      expect(j.details.length).toBeGreaterThanOrEqual(1);
    }
  });
});

// NO.1092 성과 줄 쓰기를 한곳으로 모으기 전의 지금 값.
describe("성과 줄 단계 — 지금 값 붙잡기(NO.1092)", () => {
  const applied = () => line({ stage: "applied", receivedAt: null, appliedAt: "2026-10-01" });
  const failed = () => line({ stage: "failed", receivedAt: null, appliedAt: "2026-10-01", failedAt: "2026-11-05" });
  const nothing = {
    perfTotal: 0,
    laborPerfTotal: 0,
    perfByBucket: {},
    perfByKind: {},
    editionTotal: 0,
    pendingAmount: 0,
    pendingCount: 0,
    successFee: 0,
    reviewCount: 0,
    reviewAmount: 0,
  };

  it("신청 → 안 됨이어도 「기간 남음」 판단 결과가 글자까지 같다", () => {
    const expected = {
      ...nothing,
      yearEnd: "2027-03-20",
      daysLeft: 128,
      code: "period-left",
      label: "기간 남음",
      rank: 3,
      reason: "1년 끝까지 128일 · 지금 성과 0원 / 계약금 110만원",
      chips: [
        { label: "128일 남음", tone: "gray" },
        { label: "성과 0% 달성", tone: "gray" },
      ],
      details: ["지금 성과 0원 / 계약금 110만원", "1년 끝 2027-03-20 · 128일 남음"],
    };
    expect(judgeCustomer(terms(), [applied()], TODAY)).toStrictEqual(expected);
    expect(judgeCustomer(terms(), [failed()], TODAY)).toStrictEqual(expected);
  });

  it("신청 → 안 됨이어도 「환불 조건 충족」 판단 결과가 글자까지 같다", () => {
    const over = { contractDate: "2025-10-01", signedAt: "2025-10-01" };
    const expected = {
      ...nothing,
      yearEnd: "2026-10-01",
      daysLeft: -42,
      code: "refund-due",
      label: "환불 조건 충족",
      rank: 0,
      reason: "1년 동안 성과 0원 < 계약금 110만원(제5조 2항)",
      chips: [
        { label: "성과 < 계약금", tone: "red" },
        { label: "1년 지남", tone: "gray" },
        { label: "제5조 2항", tone: "gray" },
      ],
      details: ["1년 동안 성과 0원 < 계약금 110만원(제5조 2항)", "1년 끝 2026-10-01 · 42일 지남"],
    };
    expect(judgeCustomer(terms(over), [applied()], TODAY)).toStrictEqual(expected);
    expect(judgeCustomer(terms(over), [failed()], TODAY)).toStrictEqual(expected);
  });

  it("「선정」은 수령 날짜와 금액이 있어도 받은 돈으로 세지 않는다", () => {
    const selected = line({ stage: "selected", selectedAt: "2026-06-01" });
    const j = judgeCustomer(terms(), [selected], TODAY);
    expect(j.perfTotal).toBe(0);
    expect(j.successFee).toBe(0);
    expect(j.pendingAmount).toBe(50_000_000);
    expect(lineStatus(terms(), selected)).toBe("not-received");
  });

  // isCountedReceived 는 밖에 내놓지 않는 함수라, 수령 날짜·금액을 똑같이 채운 줄로 결과를 본다.
  const BY_STAGE = [
    { stage: "applied", perfTotal: 0, successFee: 0, pendingAmount: 0, status: "not-received" },
    { stage: "selected", perfTotal: 0, successFee: 0, pendingAmount: 50_000_000, status: "not-received" },
    { stage: "guaranteed", perfTotal: 0, successFee: 0, pendingAmount: 50_000_000, status: "not-received" },
    { stage: "received", perfTotal: 50_000_000, successFee: 1_500_000, pendingAmount: 0, status: "counted" },
    { stage: "failed", perfTotal: 0, successFee: 0, pendingAmount: 0, status: "not-received" },
  ] as const;

  it("단계는 다섯 개다", () => {
    expect([...OUTCOME_STAGES]).toStrictEqual(BY_STAGE.map((r) => r.stage));
  });

  it.each(BY_STAGE)("받은 돈으로 세는지 — 단계 $stage", ({ stage, perfTotal, successFee, pendingAmount, status }) => {
    const one = line({ stage });
    const j = judgeCustomer(terms(), [one], TODAY);
    expect(j.perfTotal).toBe(perfTotal);
    expect(j.successFee).toBe(successFee);
    expect(j.pendingAmount).toBe(pendingAmount);
    expect(lineStatus(terms(), one)).toBe(status);
  });
});
