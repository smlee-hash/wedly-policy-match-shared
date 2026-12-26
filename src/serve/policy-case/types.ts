/**
 * 정책별 노하우(NO.1092) — 끝난 건을 사례로 모으고, 다른 담당자에게 가려서 보여 주는 데 쓰는 모양.
 *
 * 규칙은 순수 함수로만 둔다. DB 는 앱이 읽어 아래 모양으로 넘긴다.
 * 밖으로 나가는 모양(…View)에는 고객 열쇠 · 상호 · 대표자 · 연락처 · 담당자 이름 · 금액 · 끝난 날짜 · 인용문 · 원문 칸을 두지 않는다.
 * 막는 곳은 이 모양이다. 화면에서 숨기는 것으로 대신하지 않는다.
 */
import type { BusinessProfile } from "../../engine/match-engine";
import type { CheckItem, DeadlineTier, DismissReason } from "../policy-deadline/types";

/* ───────── 읽는 원본 ───────── */

/** 뼈대 표(ConsultingPolicyJourneyEvent) 한 줄 가운데 사례가 읽는 칸. `memo` · `before` 는 읽지 않는다. */
export interface CaseEvent {
  id: string;
  attempt: number;
  at: Date;
  /** 한 번 저장에서 줄이 둘 생겼을 때의 차례. */
  seq: number;
  action: string;
  fromStage: string | null;
  toStage: string | null;
  decision: string | null;
  result: string | null;
  refKind: string | null;
  refId: string | null;
  note: string;
}

/** 단계 줄(ConsultingPolicyJourney). 지금 도전의 단계 · 결과는 이 줄이 정본이다. */
export interface CaseJourney {
  id: string;
  customerKey: string;
  /** 전화번호 열쇠(p:)를 함께 쓰는 업체를 가르는 상호. 담당자가 아니다. */
  ownerName: string;
  bucketKey: string;
  attempt: number;
  stage: string;
  decision: string | null;
  decisionReason: string;
  guidedAt: Date | null;
  decidedAt: Date | null;
  appliedAt: Date | null;
  result: string | null;
  closedAt: Date | null;
}

/** 이 정책에 이어진 성과 줄(CustomerOutcome)과 그 탈락 사유 분류. 지운 줄은 넘기지 않는다. */
export interface CaseOutcome {
  id: string;
  attempt: number;
  stage: string;
  /** 성과 줄의 날짜는 "YYYY-MM-DD" 글자다. */
  appliedAt: string | null;
  selectedAt: string | null;
  failedAt: string | null;
  /** CustomerOutcomeFailure.category. 사유 줄이 없으면 null. */
  failureCategory: string | null;
}

/** 돌아보기(ConsultingPolicyReview) 가운데 사례 줄이 읽는 칸. 글 원문은 글 일감만 읽는다. */
export interface CaseReview {
  attempt: number;
  blockerKinds: string[];
  updatedAt: Date;
}

export interface CaseBucket {
  title: string;
  category: string;
  agency: string;
}

/** 판정 줄(PolicyDeadlineMatch). 공고가 닫히면 줄이 사라질 수 있어 null 을 받는다. */
export interface CaseMatch {
  tier: DeadlineTier | null;
  checkItems: CheckItem[];
}

/** 이미 저장된 사례 줄 가운데 다시 계산할 때 보는 칸. */
export interface StoredCase {
  id: string;
  attempt: number;
  result: CaseResult | null;
  closedAt: Date | null;
  policyTitle: string;
  category: string;
  agency: string;
  bands: CaseBands;
  tier: string;
  checkKeys: string[];
  stampedAt: Date | null;
  blockerKinds: string[];
  reviewedAt: Date | null;
  rejectKind: string;
  dismissReason: string;
  stageDays: StageDays;
  outcomeId: string | null;
  shareStatus: ShareStatus;
  confirmedAt: Date | null;
  editedAt: Date | null;
  hiddenAt: Date | null;
  sourceChangedAt: Date | null;
}

/** 고객사 하나 × 정책 하나의 원본 한 벌. */
export interface CaseSource {
  journey: CaseJourney;
  events: CaseEvent[];
  outcomes: CaseOutcome[];
  reviews: CaseReview[];
  bucket: CaseBucket | null;
  match: CaseMatch | null;
  profile: BusinessProfile | null;
  stored: StoredCase[];
}

/* ───────── 사례 줄 ───────── */

/** 선정 · 탈락 · 포기(신청한 뒤 그만둠) · 신청 안 함. */
export type CaseResult = "approved" | "rejected" | "dropped" | "excluded";
export type ShareStatus = "none" | "draft" | "shared" | "dropped";

export type IndustryGroup = "제조" | "도소매" | "음식·숙박" | "건설" | "정보통신" | "전문·사업 서비스" | "그 밖";
export type RevenueGroup = "5억 미만" | "5~10억" | "10~30억" | "30~50억" | "50~100억" | "100억 이상";
export type EmployeeGroup = "없음" | "1~4명" | "5~9명" | "10~49명" | "50명 이상";
export type AgeGroup = "1년 미만" | "1~3년" | "3~7년" | "7년 이상";
export type FormGroup = "법인" | "개인";

/** 조건 범주 여섯. 모르는 범주는 열쇠 자체를 넣지 않는다(「모름」은 일치로 세지 않는다). */
export interface CaseBands {
  industry?: IndustryGroup;
  revenue?: RevenueGroup;
  employees?: EmployeeGroup;
  region?: string;
  age?: AgeGroup;
  form?: FormGroup;
}
export type BandKey = keyof CaseBands;

/** 단계마다 걸린 날 수(한국 날짜 기준). 앞뒤 날짜를 모두 알 때만 있고, 모르면 null 이다. 0 으로 메우지 않는다. */
export interface StageDays {
  /** 안내 → 고객 답 */
  toDecide: number | null;
  /** 고객 답 → 신청 */
  toApply: number | null;
  /** 신청 → 결과 */
  toResult: number | null;
}

/** 다시 만들 수 있는 칸만. 글 · 확인한 사람 · 판 번호는 담지 않는다. */
export interface CaseFacts {
  attempt: number;
  policyTitle: string;
  category: string;
  agency: string;
  result: CaseResult | null;
  closedAt: Date | null;
  bands: CaseBands;
  tier: string;
  checkKeys: string[];
  stampedAt: Date | null;
  blockerKinds: string[];
  reviewedAt: Date | null;
  rejectKind: string;
  dismissReason: string;
  stageDays: StageDays;
  outcomeId: string | null;
  hiddenAt: Date | null;
  sourceChangedAt: Date | null;
}

export type CaseWrite =
  | { kind: "create"; facts: CaseFacts }
  /** `changed` 는 저장된 줄과 다른 칸만 담는다. 비면 이 줄을 내지 않는다. */
  | { kind: "update"; id: string; changed: Partial<Omit<CaseFacts, "attempt">> }
  | { kind: "delete"; id: string };

/* ───────── 막힌 점 분류(통합 B 의 돌아보기와 같은 값) ───────── */

export type BlockerKind = "eligibility" | "finance" | "docs" | "customer" | "agency" | "deadline" | "budget" | "other";
/** 작업판이 말하는 「지금 단계」. */
export type WorkStage = "found" | "guided" | "decided" | "applied" | "closed";

/* ───────── 밖으로 나가는 모양 ───────── */

/** 확인된 글 세 칸(ConsultingPolicyCase.shared). 인용과 출처는 저장만 하고 밖으로 내보내지 않는다. */
export interface CaseText {
  blocker: string;
  solution: string;
}

/** 읽기 규칙이 받는 사례 한 줄. `customerKey` · `ownerName` 은 3곳 셈에만 쓰고 답에 싣지 않는다. */
export interface CaseRow {
  id: string;
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  attempt: number;
  policyTitle: string;
  category: string;
  agency: string;
  result: CaseResult | null;
  closedAt: Date | null;
  bands: CaseBands;
  tier: string;
  checkKeys: string[];
  blockerKinds: string[];
  reviewedAt: Date | null;
  rejectKind: string;
  /** 사람이 확인한 글. shareStatus 가 shared 가 아니면 null 로 넘긴다. */
  shared: CaseText | null;
  confirmedByName: string;
  confirmedAt: Date | null;
  hiddenAt: Date | null;
}

export interface CaseView {
  id: string;
  /** 다른 정책의 사례일 때만. */
  policyTitle?: string;
  result: CaseResult;
  /** "2026년 4분기" — 날짜는 싣지 않는다. */
  period: string;
  /** 지금 건과 같은 범주의 이름. 가림 기준을 지난 범주 안에서만. 정책 화면의 다른 정책 사례는 「분야」와 「기관」이다. */
  same: string[];
  bands: CaseBands;
  blockerKinds: BlockerKind[];
  blocker: string;
  solution: string;
  confirmedAt: string;
}

/** 정책의 숫자. 끝난 건이 3건 미만이면 null 로 답한다. */
export interface CaseCounts {
  /** 끝난 건(신청한 뒤 결과가 난 것). 「신청 안 함」은 따로 센다. */
  closed: number;
  approved: number;
  rejected: number;
  dropped: number;
  excluded: number;
  /** 돌아보기를 남긴 끝난 건. 막힌 점 비율은 이 수로만 나눈다. */
  reviewed: number;
}

export interface WarningView {
  kind: BlockerKind;
  label: string;
  /** 그 분류를 고른 돌아보기 수 · 돌아보기 전체 수. */
  count: number;
  of: number;
  /** 확인된 사례의 「푼 방법」 하나. 없으면 빈 글. */
  solution: string;
  caseId: string | null;
}

export interface BlockerView {
  kind: BlockerKind;
  label: string;
  count: number;
  stages: WorkStage[];
  solutions: { caseId: string; text: string }[];
}

export interface RejectView {
  label: string;
  count: number;
}

export type CaseLevel = "same" | "near" | "seed" | "empty";

/** 건 기준 답 — 작업판의 「비슷한 사례」. */
export interface CaseForWork {
  level: CaseLevel;
  counts: CaseCounts | null;
  /** 저장된 지금 단계의 막히는 곳. 단계를 고르지 않는 화면(할 일 카드)이 쓴다. */
  warnings: WarningView[];
  /** 단계마다의 막히는 곳. 작업판은 사람이 보고 있는 단계의 것을 고른다. */
  warningsByStage: Record<WorkStage, WarningView[]>;
  /** 「비슷한 사례」 — 같은 정책이고 기준을 넘은 것. */
  cases: CaseView[];
  /** 「이 정책의 다른 사례」 또는 「다른 정책 사례」. level 이 same 이면 앞의 것, near 면 뒤의 것. */
  others: CaseView[];
  more: number;
  updatedAt: string | null;
}

/** 정책 기준 답 — 「정책」 탭의 노하우. 요령과 제안은 앱이 붙인다. */
export interface CaseForPolicy {
  counts: CaseCounts | null;
  blockers: BlockerView[] | null;
  rejectKinds: RejectView[];
  /** 이유를 적지 않은 탈락. 「기타」에 넣지 않는다. */
  rejectUnknown: number;
  /** 탈락한 뒤 다시 도전해 선정된 수. */
  retryWins: number;
  cases: CaseView[];
  total: number;
  /** 같은 분야·기관의 다른 정책 사례. 이 정책의 글 사례가 하나도 없을 때만 채운다. */
  others: CaseView[];
  /** 보이지 않고 남은 다른 정책 사례 수. */
  othersMore: number;
  /** 마지막으로 글을 확인한 관리자나 강사와 날짜. */
  confirmed: { name: string; at: string } | null;
  updatedAt: string | null;
}

/** 지금 작업 중인 건. 비슷함을 정하는 데만 쓰고 답에 싣지 않는다. */
export interface WorkContext {
  /** 이 고객의 줄인가. 바뀌기 전 열쇠로 남은 줄도 이 고객의 것이다. */
  isOwn: (row: { customerKey: string; ownerName: string }) => boolean;
  bucketKey: string;
  category: string;
  agency: string;
  stage: WorkStage;
  bands: CaseBands;
  checkKeys: string[];
}

export type { DismissReason };

/** 탈락 이유 다섯 묶음의 이름. 묶는 함수(failureGroupOf)는 성과 규칙 쪽 것을 받아 쓴다. 이유가 아닌 값(포기)은 null. */
export type FailureGroupOf = (category: string) => string | null;
