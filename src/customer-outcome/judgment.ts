/**
 * NO.722 고객사 성과·성공보수·환불 판단 계산.
 *
 * DB·화면과 떨어진 순수 함수다. 대시보드·상세창·시험이 모두 이 계산 하나를 쓴다.
 * 판단 근거는 자금조달 계약서 서명본 제5조(1·2·3항)다. 판별 차이는 아래 EDITION_BUCKETS 가 담는다.
 */
import { REFUND_EXEMPT_LABEL, type RefundExempt } from "./types";

/** 종류는 상위 분류만 고른다. 비즈플러스카드 같은 개별 정책 이름은 정책명 칸에 적는다(대표님 11/12). */
export const OUTCOME_KINDS = [
  "fund",
  "grant",
  "guarantee",
  "cert",
  "procurement",
  "factoring",
  "investment",
  "other",
] as const;
export type OutcomeKind = (typeof OUTCOME_KINDS)[number];

export const OUTCOME_STAGES = ["applied", "selected", "guaranteed", "received", "failed"] as const;
export type OutcomeStage = (typeof OUTCOME_STAGES)[number];

export const CONTRACT_EDITIONS = ["v1", "v2", "v3", "v4", "unknown"] as const;
export type ContractEdition = (typeof CONTRACT_EDITIONS)[number];

export const FEE_BUCKETS = ["policy", "grant", "procurement", "factoring", "investment"] as const;
export type FeeBucket = (typeof FEE_BUCKETS)[number];

export const KIND_LABEL: Record<OutcomeKind, string> = {
  fund: "정책자금",
  grant: "무상지원금",
  guarantee: "보증",
  cert: "인증",
  procurement: "공공조달 낙찰",
  factoring: "매출채권 유동화",
  investment: "투자 유치",
  other: "기타",
};

export const STAGE_LABEL: Record<OutcomeStage, string> = {
  applied: "신청",
  selected: "선정·승인",
  guaranteed: "보증 완료",
  received: "수령 완료",
  failed: "안 됨",
};

export const EDITION_LABEL: Record<ContractEdition, string> = {
  v1: "판1(3/13~3/16)",
  v2: "판2(3/17~5/11)",
  v3: "판3(5/12~6/4)",
  v4: "판4(6/5~)",
  unknown: "모름",
};

/** 판1 서명 첫날. 이보다 앞선 계약(132곳)은 판을 모른다 — 추천 2: 「판단 보류(계약서 판 확인 필요)」. */
export const EDITION_KNOWN_FROM = "2026-03-13";

export const BUCKET_LABEL: Record<FeeBucket, string> = {
  policy: "정책자금·보증",
  grant: "무상지원금",
  procurement: "공공조달 낙찰",
  factoring: "매출채권 유동화",
  investment: "투자 유치",
};

/** 성과 종류 → 성공보수·환불 기준 묶음. 카드는 종류 「정책자금」이다. 인증·기타는 돈 성과가 아니다. */
export const KIND_BUCKET: Record<OutcomeKind, FeeBucket | null> = {
  fund: "policy",
  grant: "grant",
  guarantee: "policy",
  procurement: "procurement",
  factoring: "factoring",
  investment: "investment",
  cert: null,
  other: null,
};

/**
 * 돈이 나오지 않아 선정에서 끝나는 성과인가 — 받을 돈도 청구할 성공보수도 없다.
 * 인증은 늘 그렇고, 기타는 담당자가 금액에 0 을 적은 것만이다(비었으면 아직 모르는 것이다).
 */
export const endsAtSelection = (kind: string, amount: number | bigint | null): boolean =>
  kind === "cert" || (kind === "other" && amount !== null && Number(amount) === 0);

/** 계약서 판마다 제5조 2항 환불 기준 합계에 넣는 묶음. */
export const EDITION_BUCKETS: Record<Exclude<ContractEdition, "unknown">, readonly FeeBucket[]> = {
  v1: ["policy"],
  v2: ["policy", "grant"],
  v3: ["policy", "grant"],
  v4: ["policy", "grant", "procurement", "factoring", "investment"],
};

/** 「보증 완료」 단계가 있는 종류. */
export const GUARANTEE_STAGE_KINDS: readonly OutcomeKind[] = ["fund", "guarantee"];

/** 제5조 3항 고객 귀책 사유. 판1은 「마」가 없다. */
export const FAULT_REASONS = [
  { code: "ga", label: "가. 신용점수 하락 사유를 알리지 않음" },
  { code: "na", label: "나. 새 대출을 알리지 않음" },
  { code: "da", label: "다. 국세·지방세 체납을 알리지 않음" },
  { code: "ra", label: "라. 신청 제한 조건을 알리지 않음" },
  { code: "ma", label: "마. 동의 없이 다른 컨설팅사와 계약" },
  { code: "etc", label: "그 밖의 고객 귀책(서류를 내지 않음 등)" },
] as const;

export type FeeRateTable = Record<FeeBucket, number>;
export interface FeeRateDefaults {
  /** 이 날짜(포함)부터 서명한 계약은 late 요율을 쓴다. */
  lateFrom: string;
  early: FeeRateTable;
  late: FeeRateTable;
}

export const DEFAULT_FEE_RATES: FeeRateDefaults = {
  lateFrom: "2026-06-04",
  early: { policy: 3, grant: 3, procurement: 0, factoring: 0, investment: 0 },
  late: { policy: 3, grant: 30, procurement: 1, factoring: 0, investment: 0 },
};

export interface OutcomeLine {
  kind: OutcomeKind;
  stage: OutcomeStage;
  amount: number | null;
  appliedAt?: string | null;
  selectedAt?: string | null;
  guaranteedAt?: string | null;
  receivedAt?: string | null;
  failedAt?: string | null;
  needsReview: boolean;
  deletedAt?: string | Date | null;
  /** 고용지원금 정산정보처럼 확정 성공보수가 직접 입력된 줄 — 있으면 요율 계산 대신 이 금액을 쓴다. */
  fixedSuccessFee?: number | null;
  /** 고용지원금 정산정보에서 반영된 줄인지(표에서 「고용지원금」으로 구분 표기). */
  fromLaborSettlement?: boolean;
}

export interface CustomerTerms {
  contractDate: string | null;
  contractFee: number | null;
  edition: ContractEdition;
  signedAt: string | null;
  /** 고객별 합의 요율(퍼센트). 없는 묶음은 기본값. */
  feeRates: Partial<Record<FeeBucket, number>>;
  /** 기존 정산정보 차수의 성공보수_수수료율(모두 같을 때만). 합의 다음, 기본값 앞. */
  settlementRates?: Partial<Record<FeeBucket, number>>;
  faultChecked: boolean;
  faultReasons: string[];
  faultMemo: string;
  /** 환불 요청 기록에 결과(환불함·환불 안 함)가 남았는지. */
  refundSettled: boolean;
  /** 환불이 끝났다는 기록(NO.800). 있으면 다른 판단보다 먼저 「환불 완료」다. */
  refundDone?: RefundDone | null;
  /** 「환불 대상 아님」 확정(기업인증제도 계약·S-OJT·대표 확정). 하나라도 있으면 환불 완료 다음으로 먼저 「환불 대상 아님」이다. */
  refundExempt?: Array<Pick<RefundExempt, "code" | "date" | "memo" | "auto">>;
}

/**
 * 환불이 끝났다는 기록(NO.800) — 진행상태 환불·계약취하, 환불정보 차수의 환불일·환불금액,
 * 옆 창 환불 요청 결과 「환불함」 가운데 하나라도 있으면 환불 완료다. 「환불 안 함」은 넣지 않는다.
 */
export interface RefundDone {
  /** 환불정보 차수(환불일이나 환불금액이 있는 차수). */
  refunds: Array<{ refundedAt: string | null; amount: number | null }>;
  /** 차수 없이 진행상태(환불·계약취하)에만 적혀 있는지. */
  statusOnly: boolean;
  /** 옆 창 환불 요청 가운데 결과가 「환불함」인 것. */
  refundedRequests: Array<{ decidedAt: string | null }>;
}

export type JudgmentCode =
  | "edition-unknown"
  | "no-contract-date"
  | "no-contract-fee"
  | "not-refund"
  | "fault-hold"
  | "v1-hold"
  | "period-left"
  | "refund-due"
  | "refund-done";

export const JUDGMENT_LABEL: Record<JudgmentCode, string> = {
  "edition-unknown": "판단 보류(계약서 판 확인 필요)",
  "no-contract-date": "판단 보류",
  "no-contract-fee": "판단 보류",
  "not-refund": "환불 대상 아님",
  "fault-hold": "판단 보류(고객 귀책)",
  "v1-hold": "판단 보류",
  "period-left": "기간 남음",
  "refund-due": "환불 조건 충족",
  "refund-done": "환불 완료",
};

/** 화면 칩(흰 칩 + 색 점) 색 이름. 표·옆 창·판단 근거 칩이 모두 이 이름을 쓴다. */
export type ChipTone = "red" | "warn" | "gray" | "blue" | "purple";

export const JUDGMENT_TONE: Record<JudgmentCode, ChipTone> = {
  "refund-due": "red",
  "refund-done": "purple",
  "edition-unknown": "warn",
  "no-contract-date": "warn",
  "no-contract-fee": "warn",
  "fault-hold": "warn",
  "v1-hold": "warn",
  "period-left": "gray",
  "not-refund": "blue",
};

/** 판단 근거 칸의 짧은 칩 하나(NO.918). */
export interface JudgmentChip {
  label: string;
  tone: ChipTone;
}

/** 판단 근거 칩은 한 칸에 이만큼까지만 보인다(NO.918). */
export const MAX_JUDGMENT_CHIPS = 4;

export interface Judgment {
  code: JudgmentCode;
  label: string;
  /** 목록 정렬 순위. 작을수록 위. 0 충족 → 1 보류 → 2 30일 이내 → 3 기간 남음·처리 끝 → 4 아님 → 5 환불 완료 */
  rank: number;
  reason: string;
  /** 판단 근거 칸의 짧은 칩(NO.918) — 판단이 이미 구한 값으로만 만든다. 1~4개. */
  chips: JudgmentChip[];
  /** 세부 내용 칸·옆 창 판단 — 한 줄에 사실 하나(NO.918). */
  details: string[];
  yearEnd: string | null;
  daysLeft: number | null;
  /** 1년 안 수령 완료 합계(돈 성과 묶음 전체). */
  perfTotal: number;
  /** 그 가운데 고용지원금 정산정보에서 반영된 금액 합계. */
  laborPerfTotal: number;
  perfByBucket: Partial<Record<FeeBucket, number>>;
  perfByKind: Partial<Record<OutcomeKind, number>>;
  /** 판별 환불 기준 합계. */
  editionTotal: number;
  pendingAmount: number;
  pendingCount: number;
  successFee: number;
  reviewCount: number;
  reviewAmount: number;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDate(value: string | null | undefined): value is string {
  if (!value) return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function toUtc(value: string): number {
  const m = DATE_RE.exec(value);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** 계약 1년 끝(이 날부터 1년이 지난 것으로 본다). 2/29 계약은 다음 해 3/1. */
export function yearEnd(contractDate: string | null): string | null {
  if (!isValidDate(contractDate)) return null;
  const m = DATE_RE.exec(contractDate)!;
  return iso(Date.UTC(Number(m[1]) + 1, Number(m[2]) - 1, Number(m[3])));
}

function alive(line: OutcomeLine): boolean {
  return !line.deletedAt;
}

export function isPending(line: OutcomeLine): boolean {
  return alive(line) && !line.needsReview && (line.stage === "selected" || line.stage === "guaranteed");
}

/** 선정·보증 완료 뒤 30일 넘게 수령 완료로 안 바뀐 줄. */
export function isStuck(line: OutcomeLine, today: string): boolean {
  if (!isPending(line)) return false;
  // 인증은 돈이 없어도 「인증 받은 날」을 기다린다.
  if (line.kind !== "cert" && endsAtSelection(line.kind, line.amount)) return false;
  const since = line.stage === "guaranteed" ? line.guaranteedAt || line.selectedAt : line.selectedAt;
  return isValidDate(since) && daysBetween(since, today) > 30;
}

function isCountedReceived(line: OutcomeLine): boolean {
  return (
    alive(line) &&
    !line.needsReview &&
    line.stage === "received" &&
    isValidDate(line.receivedAt) &&
    typeof line.amount === "number" &&
    KIND_BUCKET[line.kind] !== null
  );
}

/** 기본 요율 표(early·late)를 고르는 날짜 — 서명일이 먼저, 없으면 계약일. rateFor 와 옆 창 글자가 같이 쓴다. */
export function rateTableBasis(terms: Pick<CustomerTerms, "signedAt" | "contractDate">): { date: string | null; from: "signed" | "contract" | null } {
  if (terms.signedAt) return { date: terms.signedAt, from: "signed" };
  if (terms.contractDate) return { date: terms.contractDate, from: "contract" };
  return { date: null, from: null };
}

export function rateFor(
  terms: Pick<CustomerTerms, "feeRates" | "settlementRates" | "signedAt" | "contractDate">,
  bucket: FeeBucket,
  defaults: FeeRateDefaults,
): number {
  const agreed = terms.feeRates?.[bucket];
  if (typeof agreed === "number" && Number.isFinite(agreed)) return agreed;
  const settled = terms.settlementRates?.[bucket];
  if (typeof settled === "number" && Number.isFinite(settled)) return settled;
  const basis = rateTableBasis(terms).date;
  const table = basis && basis >= defaults.lateFrom ? defaults.late : defaults.early;
  return table[bucket] ?? 0;
}

export function formatWon(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n === 0) return "0원";
  if (n % 10_000 !== 0) return `${n.toLocaleString("ko-KR")}원`;
  const eok = Math.floor(n / 100_000_000);
  const man = (n % 100_000_000) / 10_000;
  const eokPart = eok ? `${eok.toLocaleString("ko-KR")}억${man ? " " : ""}` : "";
  const manPart = man ? `${man.toLocaleString("ko-KR")}만` : "";
  return `${eokPart}${manPart}원`;
}

function hasRefundDone(done: RefundDone | null | undefined): done is RefundDone {
  return !!done && (done.statusOnly || done.refunds.length > 0 || done.refundedRequests.length > 0);
}

function refundDates(done: RefundDone): string[] {
  return [...new Set(done.refunds.map((r) => r.refundedAt).filter((d): d is string => !!d))].sort();
}

/** 환불일(없으면 「환불일 미입력」)·환불 금액 합계·어디에 적힌 환불인지 — 한 줄에 하나. */
function refundDoneParts(done: RefundDone): string[] {
  const dates = refundDates(done);
  const amount = done.refunds.reduce((s, r) => s + (r.amount != null && r.amount > 0 ? r.amount : 0), 0);
  const parts = [dates.length ? `환불일 ${dates.join(", ")}` : "환불일 미입력"];
  if (amount > 0) parts.push(`환불 금액 ${formatWon(amount)}`);
  if (done.statusOnly) parts.push("진행상태에 환불·계약취하가 적혀 있음");
  if (done.refundedRequests.length) {
    const decided = [...new Set(done.refundedRequests.map((r) => r.decidedAt).filter((d): d is string => !!d))].sort();
    parts.push(`환불 요청 결과 「환불함」${decided.length ? `(${decided.join(", ")} 처리)` : ""}`);
  }
  return parts;
}

/** 「환불 완료」 칩과 환불일 칩 — 칩이 4개를 넘으면 뒤 날짜는 「외 N건」으로 줄인다(세부 내용엔 모두 적힘). */
function refundDoneChips(done: RefundDone): JudgmentChip[] {
  const dates = refundDates(done);
  const room = MAX_JUDGMENT_CHIPS - 1;
  const shown = dates.length <= room ? dates : [...dates.slice(0, room - 1), `외 ${dates.length - (room - 1)}건`];
  return [{ label: JUDGMENT_LABEL["refund-done"], tone: JUDGMENT_TONE["refund-done"] }, ...shown.map((label) => ({ label, tone: "gray" as const }))];
}

/** 확정 사유 라벨 — 자동 확정 줄이면 바로 뒤에 「(자동)」을 붙인다(NO.838). */
function refundExemptLabel(x: NonNullable<CustomerTerms["refundExempt"]>[number]): string {
  return `${REFUND_EXEMPT_LABEL[x.code]}${x.auto ? "(자동)" : ""}`;
}

/** 판단 근거 칸 — 확정한 사유마다 라벨·날짜(있으면)·메모(40자까지). */
function refundExemptText(list: NonNullable<CustomerTerms["refundExempt"]>): string {
  const items = list.map((x) => {
    const memo = x.memo.trim();
    const shortMemo = memo.length > 40 ? `${memo.slice(0, 40)}…` : memo;
    return `${refundExemptLabel(x)}${x.date ? ` ${x.date}` : ""}${shortMemo ? `(${shortMemo})` : ""}`;
  });
  return `환불 대상 아님으로 확정 — ${items.join(" · ")}`;
}

/** 세부 내용 — 확정한 사유마다 한 줄, 메모는 자르지 않는다. */
function refundExemptLines(list: NonNullable<CustomerTerms["refundExempt"]>): string[] {
  return list.map((x) => {
    const memo = x.memo.trim();
    return `환불 대상 아님 확정 — ${refundExemptLabel(x)}${x.date ? ` ${x.date}` : ""}${memo ? `(${memo})` : ""}`;
  });
}

function faultLabels(terms: CustomerTerms): string[] {
  return terms.faultReasons.map((code) => FAULT_REASONS.find((r) => r.code === code)?.label ?? code);
}

function faultText(terms: CustomerTerms): string {
  const labels = faultLabels(terms);
  const memo = terms.faultMemo.trim();
  return `제5조 3항 — ${labels.join(", ") || "사유 미선택"}${memo ? ` · ${memo}` : ""}`;
}

/** 세부 내용 — 귀책 사유마다 한 줄, 메모 한 줄. */
function faultLines(terms: CustomerTerms): string[] {
  const labels = faultLabels(terms);
  const out = (labels.length ? labels : ["사유 미선택"]).map((label) => `고객 귀책(제5조 3항) — ${label}`);
  const memo = terms.faultMemo.trim();
  if (memo) out.push(`귀책 메모 — ${memo}`);
  return out;
}

function facts(...items: Array<string | null | false | undefined>): string[] {
  return items.filter((x): x is string => !!x);
}

export function judgeCustomer(
  terms: CustomerTerms,
  lines: OutcomeLine[],
  today: string,
  defaults: FeeRateDefaults = DEFAULT_FEE_RATES,
): Judgment {
  const end = yearEnd(terms.contractDate);
  const daysLeft = end ? daysBetween(today, end) : null;
  const live = lines.filter(alive);

  const counted = live.filter(
    (l) => isCountedReceived(l) && end !== null && l.receivedAt! >= terms.contractDate! && l.receivedAt! < end,
  );
  const perfByBucket: Partial<Record<FeeBucket, number>> = {};
  const perfByKind: Partial<Record<OutcomeKind, number>> = {};
  let perfTotal = 0;
  let laborPerfTotal = 0;
  let successFee = 0;
  for (const l of counted) {
    const bucket = KIND_BUCKET[l.kind]!;
    const amount = l.amount!;
    perfByBucket[bucket] = (perfByBucket[bucket] ?? 0) + amount;
    perfByKind[l.kind] = (perfByKind[l.kind] ?? 0) + amount;
    perfTotal += amount;
    if (l.fromLaborSettlement) laborPerfTotal += amount;
    const fixedFee = l.fixedSuccessFee;
    successFee +=
      typeof fixedFee === "number" && Number.isFinite(fixedFee) && fixedFee >= 0
        ? Math.round(fixedFee)
        : Math.round((amount * rateFor(terms, bucket, defaults)) / 100);
  }

  const pending = live.filter(isPending);
  const review = live.filter((l) => l.needsReview);
  const reviewAmount = review.reduce((s, l) => s + (l.amount ?? 0), 0);
  const reviewLine = review.length ? `확인 필요 ${review.length}건(${formatWon(reviewAmount)})은 확인 전이라 안 셈` : null;
  const reviewNote = reviewLine ? ` · ${reviewLine}` : "";
  // 세부 내용의 1년 끝 줄 — 남은 일수 칸과 같은 숫자(0 이하는 「N일 지남」).
  const yearLine = end ? `1년 끝 ${end} · ${daysLeft! > 0 ? `${daysLeft}일 남음` : `${Math.abs(daysLeft!)}일 지남`}` : null;

  const base = {
    yearEnd: end,
    daysLeft,
    perfTotal,
    laborPerfTotal,
    perfByBucket,
    perfByKind,
    editionTotal: 0,
    pendingAmount: pending.reduce((s, l) => s + (l.amount ?? 0), 0),
    pendingCount: pending.length,
    successFee,
    reviewCount: review.length,
    reviewAmount,
  };
  const result = (
    code: JudgmentCode,
    rank: number,
    reason: string,
    basis: { chips: JudgmentChip[]; details: string[] },
    editionTotal = 0,
  ): Judgment => ({
    ...base,
    editionTotal,
    code,
    label: JUDGMENT_LABEL[code],
    rank,
    reason,
    chips: basis.chips.slice(0, MAX_JUDGMENT_CHIPS),
    details: basis.details,
  });
  const chip = (label: string, tone: ChipTone): JudgmentChip => ({ label, tone });

  const fee = terms.contractFee ?? 0;
  const edition = terms.edition;
  const early = isValidDate(terms.contractDate) && terms.contractDate < EDITION_KNOWN_FROM;
  const editionUnknownText = early
    ? "3/13 이전 계약이라 서명본이 없어 제5조를 어느 판으로 볼지 모릅니다."
    : "서명본이 없어 계약서 제5조를 어느 판으로 볼지 모릅니다.";
  // 판단 보류 칩 — 판단을 막는 사실 가운데 해당하는 것을 모두, 아래 판단 갈래와 같은 순서(계약일 → 서명본 → 계약금 → 귀책)로
  // 적어 첫 칩이 늘 판단을 정한 원인이 되게 한다(NO.918). 계약일이 없으면 판은 계약일로 정해지므로 「서명본 없음」은 따로 붙이지 않는다.
  const holdBasis = () => {
    const chips: JudgmentChip[] = [];
    const details: string[] = [];
    if (!end) {
      chips.push(chip("계약일 없음", "warn"));
      details.push("계약일이 없습니다.");
    } else if (edition === "unknown") {
      chips.push(chip("서명본 없음", "warn"));
      details.push(editionUnknownText);
    }
    if (edition !== "v1" && !(fee > 0)) {
      chips.push(chip("계약금 없음", "warn"));
      details.push("계약금이 없습니다.");
    }
    if (terms.faultChecked) {
      chips.push(chip("고객 귀책", "warn"));
      details.push(...faultLines(terms));
    }
    return { chips, details };
  };

  // 판을 모르면 판별 합계도 0 이다.
  const knownEditionTotal = edition === "unknown" ? 0 : EDITION_BUCKETS[edition].reduce((s, b) => s + (perfByBucket[b] ?? 0), 0);
  // 성과금액 칸(전체)과 판단에 넣은 합계(판별)가 다르면 그 차이를 한 줄로 — 세부 내용 숫자가 성과금액 칸과 어긋나 보이지 않게.
  const scopeLine =
    edition !== "unknown" && perfTotal !== knownEditionTotal
      ? `성과금액 ${formatWon(perfTotal)} 가운데 판${edition.slice(1)} 환불 기준 밖 ${formatWon(perfTotal - knownEditionTotal)}은 판단에 넣지 않음`
      : null;
  const v1Line = `1년 안 정책자금·보증 수령 ${formatWon(knownEditionTotal)}`;
  // 환불 완료·대상 아님 확정은 비교로 정한 판단이 아니라 부등호 없이 사실만 적는다. 견줄 값이 없으면(계약일·판·계약금) 적지 않는다.
  const compareLine =
    !end || edition === "unknown"
      ? null
      : edition === "v1"
        ? v1Line
        : fee > 0
          ? `1년 안 성과 ${formatWon(knownEditionTotal)} / 계약금 ${formatWon(fee)}`
          : null;

  // 환불이 끝난 업체는 판·계약일·성과·기간과 상관없이 「환불 완료」로 맨 아래에 둔다(NO.800).
  if (hasRefundDone(terms.refundDone)) {
    const parts = refundDoneParts(terms.refundDone);
    return result(
      "refund-done",
      5,
      parts.join(" · "),
      { chips: refundDoneChips(terms.refundDone), details: facts(...parts, compareLine, scopeLine, yearLine, reviewLine) },
      knownEditionTotal,
    );
  }
  // 「환불 대상 아님」으로 확정한(사람 확정·기업인증 자동 확정) 업체는 판·계약일·성과·귀책보다 먼저 아님으로 둔다.
  if (terms.refundExempt?.length) {
    return result(
      "not-refund",
      4,
      refundExemptText(terms.refundExempt),
      {
        chips: [chip("대상 아님 확정", JUDGMENT_TONE["not-refund"])],
        details: facts(...refundExemptLines(terms.refundExempt), compareLine, scopeLine, yearLine, reviewLine),
      },
      knownEditionTotal,
    );
  }
  // 계약일이 비어 있으면 계약일로 판을 추정할 수도 없으므로 「계약일이 없습니다」를 먼저 알린다.
  if (!end) {
    const hold = holdBasis();
    return result("no-contract-date", 1, "계약일이 없습니다.", { chips: hold.chips, details: facts(...hold.details, reviewLine) });
  }
  if (edition === "unknown") {
    const hold = holdBasis();
    return result("edition-unknown", 1, editionUnknownText, { chips: hold.chips, details: facts(...hold.details, yearLine, reviewLine) });
  }

  const editionTotal = knownEditionTotal;
  // 금액 기준 판(2~4)은 계약금이 있어야 견줄 수 있다 — 0 ≥ 0 으로 「환불 대상 아님」이 나오지 않게.
  if (edition !== "v1" && !(fee > 0)) {
    const hold = holdBasis();
    return result("no-contract-fee", 1, "계약금이 없습니다.", { chips: hold.chips, details: facts(...hold.details, yearLine, reviewLine) }, editionTotal);
  }
  const achieved = edition === "v1" ? (perfByBucket.policy ?? 0) > 0 : editionTotal >= fee;

  if (achieved) {
    const why =
      edition === "v1"
        ? "정책자금 수령이 있습니다(판1 제5조 2항)."
        : `1년 안 성과 ${formatWon(editionTotal)} ≥ 계약금 ${formatWon(fee)}(제5조 2항).`;
    const basis =
      edition === "v1"
        ? { chips: [chip("정책자금 수령(판1)", JUDGMENT_TONE["not-refund"])], details: facts(why, v1Line, scopeLine, yearLine, reviewLine) }
        : {
            chips: [chip("성과 ≥ 계약금", JUDGMENT_TONE["not-refund"])],
            details: facts(`1년 안 성과 ${formatWon(editionTotal)} ≥ 계약금 ${formatWon(fee)}(제5조 2항)`, scopeLine, yearLine, reviewLine),
          };
    return result("not-refund", 4, why + reviewNote, basis, editionTotal);
  }
  // 판1 보류의 칩·이유 — 귀책이 먼저 판단을 정해도 함께 보인다.
  const v1Chip = chip("판1 직접 판단", JUDGMENT_TONE["v1-hold"]);
  const v1Why = "판1은 1년·금액 기준이 없어 정책자금 수령 여부를 직접 판단해야 합니다.";
  if (terms.faultChecked) {
    const hold = holdBasis();
    const isV1 = edition === "v1";
    const compare = isV1 ? v1Line : `1년 안 성과 ${formatWon(editionTotal)} < 계약금 ${formatWon(fee)}`;
    return result(
      "fault-hold",
      1,
      faultText(terms),
      {
        chips: isV1 ? [...hold.chips, v1Chip] : hold.chips,
        details: facts(...hold.details, isV1 ? v1Why : null, compare, scopeLine, yearLine, reviewLine),
      },
      editionTotal,
    );
  }
  if (edition === "v1") {
    return result(
      "v1-hold",
      1,
      v1Why,
      { chips: [v1Chip], details: facts(v1Why, v1Line, scopeLine, yearLine, reviewLine) },
      editionTotal,
    );
  }
  if (daysLeft! > 0) {
    const percent = Math.floor((editionTotal * 100) / fee);
    return result(
      "period-left",
      daysLeft! <= 30 ? 2 : 3,
      `1년 끝까지 ${daysLeft}일 · 지금 성과 ${formatWon(editionTotal)} / 계약금 ${formatWon(fee)}${reviewNote}`,
      {
        chips: [chip(`${daysLeft}일 남음`, daysLeft! <= 30 ? "warn" : JUDGMENT_TONE["period-left"]), chip(`성과 ${percent}% 달성`, "gray")],
        details: facts(`지금 성과 ${formatWon(editionTotal)} / 계약금 ${formatWon(fee)}`, scopeLine, yearLine, reviewLine),
      },
      editionTotal,
    );
  }
  return result(
    "refund-due",
    terms.refundSettled ? 3 : 0,
    `1년 동안 성과 ${formatWon(editionTotal)} < 계약금 ${formatWon(fee)}(제5조 2항)${reviewNote}`,
    {
      chips: [
        chip("성과 < 계약금", JUDGMENT_TONE["refund-due"]),
        chip("1년 지남", "gray"),
        chip("제5조 2항", "gray"),
        ...(review.length ? [chip(`확인 필요 ${review.length}건`, "warn")] : []),
      ],
      details: facts(`1년 동안 성과 ${formatWon(editionTotal)} < 계약금 ${formatWon(fee)}(제5조 2항)`, scopeLine, yearLine, reviewLine),
    },
    editionTotal,
  );
}

export interface OutcomeInputCheck {
  kind: OutcomeKind;
  stage: OutcomeStage;
  amount: number | null;
  receivedAt: string | null;
}

/** 저장 전 검사. 비어 있거나 틀린 칸 이름 목록을 돌려준다(빈 목록 = 통과). */
export function validateOutcomeInput(input: OutcomeInputCheck): Array<"stage" | "receivedAt" | "amount"> {
  const bad: Array<"stage" | "receivedAt" | "amount"> = [];
  if (input.stage === "guaranteed" && !GUARANTEE_STAGE_KINDS.includes(input.kind)) bad.push("stage");
  if (input.receivedAt != null && input.receivedAt !== "" && !isValidDate(input.receivedAt)) bad.push("receivedAt");
  else if (input.stage === "received" && !isValidDate(input.receivedAt)) bad.push("receivedAt");
  const amountOk = input.amount == null || (Number.isSafeInteger(input.amount) && input.amount >= 0);
  if (!amountOk) bad.push("amount");
  else if (input.stage === "received" && input.kind !== "cert" && !(typeof input.amount === "number" && input.amount > 0)) {
    bad.push("amount");
  }
  return bad;
}

export interface SummaryRow {
  line: OutcomeLine;
  owner: string;
  affiliation: string;
}

export interface SummaryFilter {
  from?: string;
  to?: string;
  owner?: string;
  affiliation?: string;
  kind?: OutcomeKind;
}

export interface OutcomeSummary {
  receivedCount: number;
  receivedAmount: number;
  byKind: Partial<Record<OutcomeKind, { count: number; amount: number }>>;
  pendingCount: number;
  pendingAmount: number;
  stuckCount: number;
  reviewCount: number;
}

export interface OutcomePicks<R extends SummaryRow> {
  received: R[];
  pending: R[];
  stuck: R[];
  reviewCount: number;
}

/**
 * 성과 모아 보기의 줄 고르기. 수령 완료는 수령일, 진행 중은 그 단계 날짜(보증 완료일·선정일)가 기간 안일 때만 센다.
 * 30일 넘게 멈춘 건은 기간과 상관없이 지금 멈춰 있는 줄을 모두 보여 준다.
 */
export function pickOutcomes<R extends SummaryRow>(rows: R[], filter: SummaryFilter, today: string): OutcomePicks<R> {
  const inRange = (d: string | null | undefined) =>
    isValidDate(d) && (!filter.from || d >= filter.from) && (!filter.to || d <= filter.to);
  const picks: OutcomePicks<R> = { received: [], pending: [], stuck: [], reviewCount: 0 };
  for (const r of rows) {
    const { line } = r;
    if (!alive(line)) continue;
    if (filter.owner && r.owner !== filter.owner) continue;
    if (filter.affiliation && r.affiliation !== filter.affiliation) continue;
    if (filter.kind && line.kind !== filter.kind) continue;
    if (line.needsReview) {
      picks.reviewCount += 1;
      continue;
    }
    if (line.stage === "received") {
      if (inRange(line.receivedAt)) picks.received.push(r);
    } else if (isPending(line)) {
      if (inRange(line.guaranteedAt || line.selectedAt)) picks.pending.push(r);
      if (isStuck(line, today)) picks.stuck.push(r);
    }
  }
  return picks;
}

/** 성과 모아 보기 숫자. 금액은 줄 금액 합계(인증은 금액 없음). */
export function summarizeOutcomes(rows: SummaryRow[], filter: SummaryFilter, today: string): OutcomeSummary {
  const picks = pickOutcomes(rows, filter, today);
  const byKind: OutcomeSummary["byKind"] = {};
  for (const { line } of picks.received) {
    const k = (byKind[line.kind] ??= { count: 0, amount: 0 });
    k.count += 1;
    k.amount += line.amount ?? 0;
  }
  const sum = (list: SummaryRow[]) => list.reduce((s, r) => s + (r.line.amount ?? 0), 0);
  return {
    receivedCount: picks.received.length,
    receivedAmount: sum(picks.received),
    byKind,
    pendingCount: picks.pending.length,
    pendingAmount: sum(picks.pending),
    stuckCount: picks.stuck.length,
    reviewCount: picks.reviewCount,
  };
}

export type LineStatus = "counted" | "fee-only" | "review" | "not-received" | "no-amount-kind" | "outside-edition" | "outside-year";

export const LINE_STATUS_LABEL: Record<LineStatus, string> = {
  counted: "셈",
  "fee-only": "성공보수만 · 환불 기준 밖",
  review: "확인 필요",
  "not-received": "진행 중·신청",
  "no-amount-kind": "금액 없는 종류",
  "outside-edition": "이 판 기준 밖",
  "outside-year": "1년 밖",
};

/** 옆 창 성과 내역의 「판단에」 칸 — 이 줄이 판단에 들어갔는지, 안 들어갔으면 왜인지. */
export function lineStatus(terms: CustomerTerms, line: OutcomeLine): LineStatus {
  const end = yearEnd(terms.contractDate);
  const bucket = KIND_BUCKET[line.kind];
  const buckets: readonly FeeBucket[] = terms.edition === "unknown" ? ["policy", "grant"] : EDITION_BUCKETS[terms.edition];
  const inYear = end !== null && isValidDate(line.receivedAt) && line.receivedAt >= terms.contractDate! && line.receivedAt < end;
  if (isCountedReceived(line) && inYear) return buckets.includes(bucket!) ? "counted" : "fee-only";
  if (line.needsReview) return "review";
  if (line.stage !== "received") return "not-received";
  if (!bucket) return "no-amount-kind";
  return buckets.includes(bucket) ? "outside-year" : "outside-edition";
}
