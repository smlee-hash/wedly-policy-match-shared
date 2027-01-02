// PM14 「조건 대조」 한 줄의 글. 조건 글만으로 무엇에 대한 조건인지 알 수 있으면 칸 이름을 붙이지 않는다.
// 「7년 이하」「5인 이상」처럼 글만으로 모르는 줄은 「업력 상한: 7년 이하」처럼 이름을 남긴다. 애매하면 남기는 쪽이다.
import { REGION_ALIASES } from "../../engine/match-engine";
import { OTHER_CONDITION_LABEL, type ConditionKey } from "../../engine/structure-types";
import type { ConditionRow } from "./detail-structured";

const REGION_NAMES = Object.values(REGION_ALIASES).flat().join("|");
// 「운영자금」「상시 접수」처럼 다른 뜻으로 쓰인 낱말은 치지 않는다.
const BUSINESS_AGE = /업력|창업|설립|개업|영업|사업\s*(을\s*)?(영위|경력|개시|자\s*등록)|운영(?!\s*자금)/;
const REVENUE = /매출/;
const EMPLOYEE = /직원|근로자|종업원|임직원|인원|고용|상시(?!\s*(접수|모집|신청))|종사자/;
const CREDIT = /신용|NICE|KCB|CB\s*\d|평점|NCB/i;

/** 조건 종류마다 「이 낱말이 글에 있으면 무엇에 대한 조건인지 글이 스스로 말한다」. */
const SELF_EXPLAINS: Record<ConditionKey, RegExp> = {
  region: new RegExp(`소재|지역|본사|사업장|주소|거주|관내|도내|시내|전국|수도권|${REGION_NAMES}`),
  industry: /업종|산업|제조|건설|도소매|도매|소매|음식점|숙박|운수|물류|정보통신|소프트웨어|콘텐츠|관광|농업|임업|어업|축산|광업|서비스업/,
  targetSector: /분야|산업|업종/,
  targetOrg: /기업|업체|법인|사업자|소상공인|조합|단체|상인|자영업|농가|창업자|스타트업/,
  businessAgeMaxYears: BUSINESS_AGE,
  businessAgeMinYears: BUSINESS_AGE,
  revenueMaxKrw: REVENUE,
  revenueMinKrw: REVENUE,
  employeeMax: EMPLOYEE,
  employeeMin: EMPLOYEE,
  companyScale: /기업|소상공인|중소|중견|창업|자영업|소공인/,
  noTaxDelinquency: /체납|세금|국세|지방세|납세|4대\s*보험|보험료/,
  certRequired: /인증|벤처|이노비즈|메인비즈|ISO|여성기업|사회적\s*기업|확인서/i,
  patentRequired: /특허|지식재산|지재권|실용신안|디자인권|상표|산업재산권/,
  creditScoreMin: CREDIT,
  creditScoreMax: CREDIT,
  hasExistingLoan: /대출|융자|대환|차입|채무/,
  isCorporation: /법인|개인\s*사업/,
  guaranteeInUse: /보증/,
  businessPeriodOverlap: /영위|사업\s*기간/,
  debtDelinquency: /채무|연체|부실|체납|신용회복/,
  // 「부동산 임대업」만 적으면 되는 업종처럼 읽힌다 — 빼는 말이 있을 때만 이름을 뗀다.
  excludedIndustry: /제외|미해당|불가|아닌|아니한|않/,
};

export function conditionLineOf(row: ConditionRow, rows: readonly ConditionRow[]): string {
  // AI 판정에서만 온 줄에는 이름표가 없다.
  if (!row.label || !row.key) return row.condition;
  // 「기타」는 무엇에 대한 조건인지 알려 주지 않는다.
  if (row.label === OTHER_CONDITION_LABEL) return row.condition;
  // 같은 원문 한 줄을 두 조건이 함께 쓰면 이름이 있어야 두 줄이 갈린다.
  const shared = rows.filter((r) => r.condition === row.condition).length > 1;
  if (!shared && SELF_EXPLAINS[row.key as ConditionKey]?.test(row.condition)) return row.condition;
  return `${row.label}: ${row.condition}`;
}
