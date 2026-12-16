// 시험 전용 자료 — 앱 코드는 가져가지 않는다. 감춰야 하는 값은 「비밀-」로 시작하는 글로 심어 둔다.
import { DEFAULT_FEE_RATES } from "../../customer-outcome/judgment";
import type { DashboardCustomer, DashboardData, OutcomeDto, TermsDto } from "../../customer-outcome/types";

export const TODAY = "2026-11-12";

export const outcome = (over: Partial<OutcomeDto> = {}): OutcomeDto => ({
  id: "o1",
  customerKey: "b:1",
  companyName: "업체 01",
  kind: "fund",
  policyName: "",
  stage: "received",
  appliedAt: null,
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: "2026-08-01",
  failedAt: null,
  amount: 2_000_000,
  files: [],
  memo: "비밀-성과메모",
  needsReview: false,
  source: "manual",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  createdByName: "담당자 1",
  createdApp: "erp",
  updatedByName: "담당자 1",
  updatedApp: "erp",
  version: 1,
  ...over,
});

export const terms = (key: string, over: Partial<TermsDto> = {}): TermsDto => ({
  customerKey: key,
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

export const customer = (key: string, over: Partial<DashboardCustomer> = {}): DashboardCustomer => ({
  customerKey: key,
  aliases: [],
  companyName: key,
  dbSource: "위들리",
  salesOwner: "하이브",
  consultant: "담당자 1",
  consultTeam: "위들리",
  contractDate: "2026-07-10",
  contractFee: 5_000_000,
  extraContract: false,
  refundRecorded: false,
  editionGuess: "v4",
  terms: terms(key),
  settlementRates: {},
  legacySettlements: [],
  laborSettlements: [],
  legacyRefunds: [],
  feeInvoices: [],
  certEvidence: [],
  outcomes: [],
  ...over,
});

/** 감출 칸 네 가지가 모두 찬 고객 — 서버가 비우지 못한 경우에도 파트너 화면에는 자리가 없어야 한다. */
export const fullCustomer = customer("b:1", {
  companyName: "업체 01",
  contractDate: "2026-06-10",
  legacySettlements: [{ entryId: "e1", tierId: "t1", label: "1차", amount: 1_000_000, receivedAt: "2026-08-01", rate: 5, note: "비밀-정산메모" }],
  outcomes: [outcome({ source: "settlement-import", policyName: "비즈플러스카드" })],
  certEvidence: [{ source: "comment", date: "2026-06-01", text: "비밀-근거글", author: "비밀-글쓴이" }],
  terms: terms("b:1", {
    version: 3,
    edition: "v4",
    editionSource: "manual",
    feeRates: { policy: 4 },
    faultChecked: true,
    faultReasons: ["na"],
    faultMemo: "비밀-귀책메모",
    feeClaims: [{ id: "c1", claimedAt: "2026-09-01", amount: 100_000, paidAt: null, paidAmount: null, memo: "비밀-청구메모" }],
    refundRequests: [{ id: "r1", requestedAt: "2026-10-01", channel: "전화", memo: "비밀-환불내용", result: "not-refunded", decidedAt: "2026-10-02" }],
    refundExempt: [
      { id: "x1", code: "owner", date: "2026-10-05", memo: "비밀-확정메모", createdAt: "2026-10-05T03:00:00.000Z", createdByName: "비밀-확정자" },
    ],
    updatedByName: "비밀-고친사람",
  }),
});

/** 기업인증 계약 후보(확정 전) 고객 — 1년이 지났고 성과가 없어 확인이 필요하다. */
export const certCustomer = customer("b:2", {
  companyName: "업체 02",
  contractDate: "2025-08-01",
  consultant: "담당자 2",
  editionGuess: "unknown",
  terms: terms("b:2"),
  certEvidence: [{ source: "cert-tab", date: "2025-08-01", text: "비밀-인증근거", author: "비밀-인증글쓴이" }],
});

export function dashboard(customers: DashboardCustomer[] = [fullCustomer, certCustomer]): DashboardData {
  return {
    today: TODAY,
    defaults: DEFAULT_FEE_RATES,
    defaultsMeta: { saved: false, broken: false, updatedAt: null, updatedByName: "" },
    feeInvoicesSyncedAt: null,
    customers,
    outcomeRows: customers.flatMap((c) =>
      c.outcomes.map((o) => ({ outcome: o, companyName: c.companyName, owner: c.consultant, affiliation: c.consultTeam })),
    ),
  };
}
