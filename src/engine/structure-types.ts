import type { SupportType } from "./support-type";

// 공고 구조화 결과 — AI 산출물의 모양. 원문 병기·사람확인필요 보존이 1급 요구(설계서 §3).
export const CONDITION_KEYS = [
  "region",          // 소재지 (value: 시도명 배열, op in)
  "industry",        // 업종 (value: 업종 키워드 배열, op in — 텍스트 포함 대조)
  "targetSector",    // 제목이 「○○기업」으로 못 박은 대상 분야 (value: 가족 이름 배열, op in)
  "targetOrg",       // 제목이 못 박은 대상 유형·자격 (value: 유형 이름 배열, op in)
  "businessAgeMaxYears", "businessAgeMinYears",   // 업력 (설립일로 계산)
  "revenueMaxKrw", "revenueMinKrw",               // 작년 연매출
  "employeeMax", "employeeMin",                   // 상시 근로자 수
  "companyScale",    // 기업 규모 (중소기업|소상공인|중견|예비창업자 등, op in)
  "noTaxDelinquency",// 체납 없어야 함 (value true)
  "certRequired", "patentRequired",               // 인증·특허 보유 요구
  // ── 자금 조달 지도(2026-09-03) — 상시 상품(은행 사업자대출·서민금융·대환)의
  //    targetRules 가 낳는 키. 공고 구조화(AI)도 같은 키를 뽑을 수 있고, 판정은 같은 자리에서 한다.
  "creditScoreMin", "creditScoreMax",             // 개인 신용점수(NICE/KCB 300~1000) 하한·상한
  "hasExistingLoan",                              // 기존 대출 유무 (대환 상품은 true 를 요구)
  "isCorporation",                                // 법인 여부 (사업자번호 가운데 두 자리로 판정)
  "guaranteeInUse",                               // 기존 보증 이용(전환보증은 지역 신용보증재단 보증을 요구)
  // ── 채무조정·새출발기금(NO.781) — 규칙으로 보태는 조건 3종.
  "businessPeriodOverlap",                        // 사업 영위 기간 겹침([시작일, 종료일], 휴·폐업 포함, 폐업 법인 제외)
  "debtDelinquency",                              // 대출 연체·부실/부실우려차주 갈래 요건
  "excludedIndustry",                             // 제외 업종 미해당(부동산 임대·전문직·금융·사행성)
] as const;
export type ConditionKey = (typeof CONDITION_KEYS)[number];
export type ConditionOp = "in" | "lte" | "gte" | "eq";

/* ───────── 키별로 기대하는 비교 방식 ─────────
 * AI 가 key 는 맞게 뽑고 op 를 거꾸로 적으면(예: 「업력 3년 이하」에 gte)
 * 대조가 조용히 뒤집혀 **자격이 안 되는 회사에 「가능」이 나온다**(2026-08-22 리뷰 6번).
 * 그래서 키가 기대하는 op 와 다르면 기계대조를 끄고 사람 확인으로 넘긴다. */
export const EXPECTED_OP: Record<ConditionKey, ConditionOp> = {
  region: "in",
  industry: "in",
  targetSector: "in",
  targetOrg: "in",
  companyScale: "in",
  businessAgeMaxYears: "lte",
  businessAgeMinYears: "gte",
  revenueMaxKrw: "lte",
  revenueMinKrw: "gte",
  employeeMax: "lte",
  employeeMin: "gte",
  noTaxDelinquency: "eq",
  certRequired: "eq",
  patentRequired: "eq",
  creditScoreMin: "gte",
  creditScoreMax: "lte",
  hasExistingLoan: "eq",
  isCorporation: "eq",
  guaranteeInUse: "in",
  businessPeriodOverlap: "in",
  debtDelinquency: "in",
  excludedIndustry: "in",
};

/** 기대 op. 사전에 없는 키(other 등)는 기대치가 없다 → null. */
export function expectedOpOf(key: string): ConditionOp | null {
  return (EXPECTED_OP as Record<string, ConditionOp>)[key] ?? null;
}

/** 키가 기대하는 비교 방식과 맞는가. 사전 밖 키는 따지지 않는다(이미 기계대조 대상이 아니다). */
export function opFitsKey(key: string, op: string): boolean {
  const expected = expectedOpOf(key);
  return expected === null || expected === op;
}

/* ───────── 키별 화면 라벨 ─────────
 * 두 조건이 같은 원문(rawText)을 공유하는 공고가 있다 — 예를 들어 「업력 3년 이하 서울 소재」
 * 한 문장에서 region 과 businessAgeMaxYears 를 함께 뽑으면 원문이 같다.
 * 화면이 원문만 그리면 **똑같은 줄이 두 번 나와 무엇을 재는 줄인지 구분할 수 없다**
 * (2026-08-22 독립 재검사 1번). 그래서 체크리스트는 「라벨: 원문」으로 그린다. */
export const CONDITION_LABEL: Record<ConditionKey, string> = {
  region: "지역",
  industry: "업종",
  targetSector: "대상 분야",
  targetOrg: "대상 유형",
  businessAgeMaxYears: "업력 상한",
  businessAgeMinYears: "업력 하한",
  revenueMaxKrw: "연매출 상한",
  revenueMinKrw: "연매출 하한",
  employeeMax: "직원 수 상한",
  employeeMin: "직원 수 하한",
  companyScale: "기업 규모",
  noTaxDelinquency: "세금 체납",
  certRequired: "인증",
  patentRequired: "특허",
  creditScoreMin: "신용점수 하한",
  creditScoreMax: "신용점수 상한",
  hasExistingLoan: "기존 대출",
  isCorporation: "법인 여부",
  guaranteeInUse: "기존 보증",
  businessPeriodOverlap: "사업 영위 기간",
  debtDelinquency: "채무·연체 요건",
  excludedIndustry: "제외 업종",
};

/** 사전에 없는 키(other 등)에 붙일 라벨. */
export const OTHER_CONDITION_LABEL = "기타";

/** 조건 키 → 화면 라벨. 사전 밖 키는 「기타」. */
export function conditionLabelOf(key: string): string {
  return (CONDITION_LABEL as Record<string, string>)[key] ?? OTHER_CONDITION_LABEL;
}

export interface StructuredCondition {
  key: ConditionKey | "other";   // 사전에 없는 조건은 other + 기계불가
  op: ConditionOp;
  value: string[] | number | boolean;
  rawText: string;               // ★원문 문장 그대로 — 절대 비우지 않는다
  machineReadable: boolean;      // false 면 대조에서 「확인 필요」로만 쓰인다
  /**
   * 우리가 제목·출처 지역 칸에서 **보탠** 조건이면 "augmented". AI 가 원문에서 뽑은 조건엔 없다(AI 출력 형식은
   * 추가 칸을 막는다). 지역 제한 판단(regionScope)의 근거로는 AI 가 원문에서 뽑은 지역 조건만 친다(28차 리뷰).
   */
  origin?: "augmented";
}

export interface AnnouncementStructure {
  benefitSummary: string;                       // 혜택 한 줄
  supportAmountText: string;                    // 지원금액 원문 표현 ("" 허용)
  aiSummary: { purpose: string; target: string; scale: string; scaleItems: string[] };  // 3덩이 + 규모 세부(하위 호환: 없으면 빈 배열)
  conditions: StructuredCondition[];
  humanCheck: string[];                         // 기계로 못 바꾼 조건 원문 — 버리지 않는다
  documents: string[];
  verified: boolean;                            // 2차 검산 통과 여부
  /**
   * 공고가 특정 업종·분야만 대상으로 하는가 — AI 가 원문 전체를 읽고 답한다(2026-09-24 정확도 100% 지시).
   * all=업종 제한 없음, restricted=특정 업종·분야만, unknown=판단 못 함. 없으면(옛 정리분) 모름으로 본다.
   */
  industryScope?: IndustryScope;
  /**
   * 공고가 특정 지역만 대상으로 하는가 — AI 가 원문 전체를 읽고 답한다. all=전국(지역 제한 없음),
   * restricted=특정 지역만(또는 특정 지역 제외), unknown=판단 못 함. 사전에 없는 지역 표현(「수도권 외」·약칭)을
   * 글자 규칙으로 끝까지 못 읽어(27차 리뷰) AI 판단을 한 겹 더 요구한다. 없으면 모름.
   */
  regionScope?: IndustryScope;
  /**
   * 누가 신청하는 공고인가 — AI 가 원문 전체를 읽고 답한다(2026-11-23 NO.789 후속 「공고 조건을 전부 끝까지 확인하고 적용」).
   * company=사업자(기업·소상공인·개인사업자·예비창업자)가 신청할 수 있음, nonCompany=개인(구직자·근로자·주민·학생)·대학·
   * 연구기관·단체·지자체만 신청, unknown=판단 못 함. 없으면(옛 정리분) 모름으로 보고 빼지 않는다.
   */
  applicantScope?: ApplicantScope;
  /**
   * 무엇을 주는 글인가 — support=지원사업·자금·보증·교육 지원처럼 신청해 혜택을 받는 공고, event=행사·설명회·포상·
   * 모집 행사, notice=결과 발표·변경 안내·일정 알림처럼 신청할 것이 없는 안내, unknown=판단 못 함. 없으면 모름.
   */
  programType?: ProgramType;
  /**
   * 무엇으로 돕는가(NO.1061) — 자부담 없는 현금·자부담 있는 현금·현금 외·확인 필요. ERP 정리 단계가 원문과 맞춰 본 값만
   * 들어온다(`verifySupportType`). 없으면(옛 정리분) 「지원 방식 확인 필요」로 보여 준다.
   */
  supportType?: SupportType;
  /** 지원 형태를 고른 근거 원문 문구. */
  supportEvidence?: string;
}

export type IndustryScope = "all" | "restricted" | "unknown";
export type ApplicantScope = "company" | "nonCompany" | "unknown";
export type ProgramType = "support" | "event" | "notice" | "unknown";
export const APPLICANT_SCOPES: readonly ApplicantScope[] = ["company", "nonCompany", "unknown"];
export const PROGRAM_TYPES: readonly ProgramType[] = ["support", "event", "notice", "unknown"];

/** ERP 정리 단계가 못 읽은 첨부마다 사람 확인에 남기는 줄의 머리(「첨부 원문 확인 필요: 공고문.hwp」 — 상세 표도 같은 머리로 가린다). */
export const ATTACHMENT_UNREAD_PREFIX = "첨부 원문 확인 필요";
/**
 * ERP 정리 단계가 「AI 가 어디까지 읽었나」를 적는 사람 확인 줄의 머리 — 공고 조건이 아니라 읽기 상태다.
 * 판정(eligibility-review)은 이 줄을 조건 문장으로 보지 않는다(「조건 확인: 공고가 길어 …」로 떠 같은 공고의 다른 수집본까지
 * 내렸다 — 2026-11-23 NO.789 후속). 뜻은 사람 확인 공고 판정이 대신 남긴다(첨부 → 「첨부 파일 조건 확인」,
 * 끊김·조건 없음 → 「자격 조건 원문 확인」). ERP `structurize.ts`·`attachment-read.ts` 의 안내 문장이 이 머리로 시작해야 한다
 * (ERP 시험이 대조한다).
 */
export const AI_READ_STATE_NOTE_PREFIXES: readonly string[] = [
  ATTACHMENT_UNREAD_PREFIX,
  "첨부를 다 읽지 못함",
  "자격조건을 본문에서 못 찾음",
  "공고가 길어 AI 가 끝까지 읽지 못했습니다",
];

export type ConditionVerdict = "pass" | "fail" | "unknown";
export interface ConditionCheck {
  condition: StructuredCondition;
  verdict: ConditionVerdict;
  note: string;
  /** 목록에서 지우지는 않지만 「맞음」은 줄 수 없는 조건.
   *  fail 과 달리 excluded 가 아니라 unverified 로만 내린다. */
  blocksFit?: true;
}
export type MatchGrade = "possible" | "uncertain" | "impossible";

/** 규칙으로 뽑은 조건임을 화면·보고에서 알아볼 수 있게 원문 앞에 붙인다. */
export const RULE_SOURCE_PREFIX = "[자동 인식]";

/**
 * 대조 결과 묶음 → 등급.
 * fail 1개라도 있으면 불가, 모르는 조건(unknown)이 있으면 애매, 기계 조건이 전부 통과면 가능.
 *
 * ★사람이 직접 볼 조건(humanCheck)은 **등급을 내리지 않는다**(2026-08-22 독립 화면 검사 1번).
 *  실공고는 거의 전부 우대사항 같은 서술 조건을 한 줄은 갖고 있어, 그걸로 강등하면
 *  「받을 수 있음」이 영원히 0 이 된다. 감추는 게 아니라 개수를 「직접 확인 조건 N건」 칩으로
 *  카드·상세에 그대로 싣는다.
 *
 * ★단 **기계 조건이 하나도 없으면 애매**다 — 통과를 말할 근거 자체가 없다.
 *  (구조화가 깨져 조건을 하나도 못 읽은 공고가 「받을 수 있음」으로 둔갑하던 자리다.
 *   저장 단계의 needs_review 표시와 별개로 여기서도 막는다.)
 */
export function gradeOf(checks: ConditionCheck[]): MatchGrade {
  if (checks.some((c) => c.verdict === "fail")) return "impossible";
  if (checks.length === 0) return "uncertain";
  return checks.every((c) => c.verdict === "pass") ? "possible" : "uncertain";
}
