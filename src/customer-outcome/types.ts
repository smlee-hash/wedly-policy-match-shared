/**
 * NO.722 성과 줄·계약 조건·대시보드 응답 모양. 서버(서비스·API)와 화면(ERP·일루아)이 같이 쓴다 — DB 의존 없음.
 */
import type { ContractEdition, FeeBucket, FeeRateDefaults, OutcomeKind, OutcomeStage } from "./judgment";

export type OutcomeApp = "erp" | "illua";

export interface OutcomeFile {
  id: string;
  name: string;
}

export interface OutcomeFields {
  kind: OutcomeKind;
  policyName: string;
  stage: OutcomeStage;
  appliedAt: string | null;
  selectedAt: string | null;
  guaranteedAt: string | null;
  receivedAt: string | null;
  failedAt: string | null;
  amount: number | null;
  files: OutcomeFile[];
  memo: string;
}

export interface OutcomeDto extends OutcomeFields {
  id: string;
  customerKey: string;
  companyName: string;
  needsReview: boolean;
  source: string;
  createdAt: string;
  updatedAt: string;
  createdByName: string;
  createdApp: string;
  updatedByName: string;
  updatedApp: string;
  version: number;
}

export interface FeeClaim {
  id: string;
  claimedAt: string | null;
  amount: number | null;
  paidAt: string | null;
  paidAmount: number | null;
  memo: string;
  /** 이 청구를 만든 클로브 계산서. 있으면 금액 · 날짜로 짝을 찾지 않는다. */
  invoiceId?: string;
  /** 이 청구가 가리키는 성과. 있으면 날짜로 짝을 찾지 않는다. */
  outcomeId?: string;
  /** 이 줄을 저장한 시각(ISO). 뒤에 들어온 계산서를 이 청구의 것으로 볼 때 쓴다. */
  savedAt?: string;
}

export const REFUND_RESULTS = ["", "refunded", "not-refunded"] as const;
export type RefundResult = (typeof REFUND_RESULTS)[number];
export const REFUND_RESULT_LABEL: Record<RefundResult, string> = {
  "": "검토 중",
  refunded: "환불함",
  "not-refunded": "환불 안 함",
};

export interface RefundRequest {
  id: string;
  requestedAt: string | null;
  channel: string;
  memo: string;
  result: RefundResult;
  decidedAt: string | null;
}

/**
 * 「환불 대상 아님」 확정 사유. 1년 안 수령 금액으로는 판단할 수 없는 계약·지원금(기업인증제도·S-OJT)과 대표 확정을 담는다.
 * 기업인증 근거(CertEvidence)가 있으면 서버가 목록을 열 때 자동 확정 줄을 남긴다. 사람이 풀면 그 근거로는 다시 켜지 않는다.
 */
export const REFUND_EXEMPT_CODES = ["cert-contract", "sojt", "owner"] as const;
export type RefundExemptCode = (typeof REFUND_EXEMPT_CODES)[number];
export const REFUND_EXEMPT_LABEL: Record<RefundExemptCode, string> = {
  "cert-contract": "기업인증제도 계약",
  sojt: "S-OJT 지원금 수령",
  owner: "대표 확정",
};

/** 자동 확정의 근거. */
export interface CertAutoBasis {
  /** 자동 확정의 대표 근거. */
  evidence: CertEvidence;
  /** 자동 확정 때 쓴 근거 키 전부. */
  keys: string[];
}

export interface RefundExempt {
  id: string;
  code: RefundExemptCode;
  /** 계약일·수령일. 모르면 null. */
  date: string | null;
  memo: string;
  /** 서버가 찍는다(화면이 보낸 값은 쓰지 않는다). */
  createdAt: string;
  createdByName: string;
  /** 자동 확정 줄에만 있다. 서버가 찍는다. */
  auto?: CertAutoBasis;
}

/** 클로브 매출 세금계산서 가운데 성공보수 품목. 취소·정정 계산서는 금액이 음수다. 금액은 원 단위. */
export interface FeeInvoice {
  id: string;
  /** 작성일자. */
  reportingDate: string;
  issueDate: string | null;
  item: string;
  supplyValue: number;
  /** 부가세 포함 합계. */
  totalAmount: number;
  status: string;
  /** 짝지어진 입금 합계(없으면 0). */
  paidAmount: number;
  paidAt: string | null;
  /** 이 계산서가 우리 쪽에 처음 들어온 시각(ISO). */
  firstSeenAt?: string;
}

/** 기업인증제도 계약으로 보이는 흔적(확정 아님). */
export interface CertEvidence {
  /** cert-tab = 통합 DB 기업인증 탭 계약 차수, comment = 고객 카드 히스토리 글. */
  source: "cert-tab" | "comment";
  date: string | null;
  text: string;
  author: string;
  /** true = 사람 확인 칩·후보 상자에만 보이고 자동 확정 근거로는 쓰지 않는 글(좁은 식에 맞지 않음). */
  chipOnly?: boolean;
}

export type EditionSource = "signed-pdf" | "contract-date" | "manual";

export interface TermsDto {
  customerKey: string;
  edition: ContractEdition;
  editionSource: EditionSource | "";
  signedAt: string | null;
  feeRates: Partial<Record<FeeBucket, number>>;
  faultChecked: boolean;
  faultReasons: string[];
  faultMemo: string;
  feeClaims: FeeClaim[];
  refundRequests: RefundRequest[];
  refundExempt: RefundExempt[];
  /** 사람이 기업인증제도 계약 확정을 풀 때 있던 근거 키. 이 근거로는 다시 자동 확정하지 않는다. 서버만 쓴다. */
  certAutoSkip?: string[];
  /** 0 = 아직 조건 줄이 없음. */
  version: number;
  updatedAt: string | null;
  updatedByName: string;
}

/** 기존 정산정보 차수(읽기 전용으로 보여 주고, 「확인 필요」 후보로 옮긴다). */
export interface LegacySettlement {
  entryId: string;
  tierId: string;
  label: string;
  amount: number | null;
  receivedAt: string | null;
  rate: number | null;
  /** 정책자금 정산정보 「정산일」(= 성공보수 수금일). */
  feePaidAt?: string | null;
  /** 정책자금 정산정보 「매출」/「성공보수총액」(= 입력된 성공보수). */
  feeAmount?: number | null;
  /** 이 차수와 이어진 성과의 요율 묶음(인증·기타는 null). 이어진 성과가 없으면 비워 둔다 — 정책자금 정산으로 본다. */
  bucket?: FeeBucket | null;
  /** 이 차수와 이어진 성과 번호. 이어진 성과가 없으면 비워 둔다. */
  outcomeId?: string;
  note: string;
}

/** DB 상세창 고용지원금 정산정보 차수(보관함 값 우선, 없으면 노무지원금 행 값). */
export interface LaborSettlement {
  tierId: string;
  label: string;
  amount: number | null;
  receivedAt: string | null;
  successFee: number | null;
  feePaidAt: string | null;
  note: string;
}

/** 기존 환불정보 차수(읽기 전용). */
export interface LegacyRefund {
  entryId: string;
  refundedAt: string | null;
  amount: number | null;
}

export interface DashboardCustomer {
  customerKey: string;
  aliases: string[];
  companyName: string;
  /** DB 구분(위들리·하이브·기존고객·고용이음 등 — 공용 보관함 우선, 없으면 업무표). */
  dbSource: string;
  /** 영업담당 소속(하이브·위들리 등 — 공용 보관함 우선, 없으면 업무표). */
  salesOwner: string;
  consultant: string;
  /** 위들리·컨설턴트·일루아 같은 소속(컨설팅담당 칸). */
  consultTeam: string;
  contractDate: string | null;
  contractFee: number | null;
  /** 계약일이 다른 계약이 더 있다(판단은 첫 계약 기준). */
  extraContract: boolean;
  /** 진행상태 환불·계약취하 또는 환불정보가 있다. */
  refundRecorded: boolean;
  /** 계약일로 짐작한 판(서명본·관리자가 고른 판이 없을 때 쓴다). */
  editionGuess: ContractEdition;
  terms: TermsDto;
  /** 기존 정산정보 수수료율(차수 요율이 모두 같을 때만). */
  settlementRates: Partial<Record<FeeBucket, number>>;
  legacySettlements: LegacySettlement[];
  /** DB 상세창 고용지원금 정산정보 차수 — 성과금액·성공보수·수령일·수금일에 반영한다. */
  laborSettlements: LaborSettlement[];
  legacyRefunds: LegacyRefund[];
  /** 클로브 성공보수 계산서(취소 포함 원본 — 화면·계산은 fee-invoices.ts 로 정리해 쓴다). */
  feeInvoices: FeeInvoice[];
  /** 기업인증제도 계약 후보 근거. */
  certEvidence: CertEvidence[];
  outcomes: OutcomeDto[];
}

export interface OutcomeRow {
  outcome: OutcomeDto;
  companyName: string;
  owner: string;
  affiliation: string;
}

export interface DashboardData {
  today: string;
  defaults: FeeRateDefaults;
  defaultsMeta: { saved: boolean; broken: boolean; updatedAt: string | null; updatedByName: string };
  /** 클로브 성공보수 계산서를 마지막으로 가져온 시각(한 번도 없으면 null). */
  feeInvoicesSyncedAt: string | null;
  customers: DashboardCustomer[];
  /** 성과 모아 보기 — 계약 고객이 아닌 업체의 줄도 담는다. */
  outcomeRows: OutcomeRow[];
}

// 성과 줄·계약 조건 저장이 「다른 사람이 먼저 고침(409)」이나 「이미 지워짐(404)」으로 막혔는지 본다(NO.722 개선).
// 이때는 알림만 띄우면 화면이 옛 값·옛 version 을 쥔 채 남아 다시 눌러도 또 막힌다 — 부르는 쪽이 목록을 다시 불러야 한다.
// version 을 실어 보내는 성과 화면은 모두 이 함수로 판정한다(stale-write.test.ts 가 화면 코드를 훑어 확인한다).
export function isStaleWrite(status: number): boolean {
  return status === 409 || status === 404;
}
