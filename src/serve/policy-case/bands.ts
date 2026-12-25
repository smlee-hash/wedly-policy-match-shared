/**
 * 조건 범주 여섯(정책별 노하우, NO.1092) — 「비슷한 조건」을 정할 때 쓰는 순수 규칙.
 *
 * 모르는 범주는 열쇠 자체를 넣지 않는다. 「모름」끼리는 같다고 세지 않기 때문이다.
 */
import { canonicalRegion, corporationOf, type BusinessProfile } from "../../engine/match-engine";
import { kstDateKey, kstParts } from "../policy-deadline/kst";
import type { CheckItem } from "../policy-deadline/tier";
import type { AgeGroup, BandKey, CaseBands, EmployeeGroup, FormGroup, IndustryGroup, RevenueGroup } from "./types";

export const INDUSTRY_GROUPS: readonly IndustryGroup[] = [
  "제조",
  "도소매",
  "음식·숙박",
  "건설",
  "정보통신",
  "전문·사업 서비스",
  "그 밖",
];
export const REVENUE_GROUPS: readonly RevenueGroup[] = ["5억 미만", "5~10억", "10~30억", "30~50억", "50~100억", "100억 이상"];
export const EMPLOYEE_GROUPS: readonly EmployeeGroup[] = ["없음", "1~4명", "5~9명", "10~49명", "50명 이상"];
export const AGE_GROUPS: readonly AgeGroup[] = ["1년 미만", "1~3년", "3~7년", "7년 이상"];
const FORM_GROUPS: readonly FormGroup[] = ["법인", "개인"];

/** 화면에 보이는 차례. 가림에서 범주를 빼는 차례와는 상관없다. */
export const BAND_KEYS: readonly BandKey[] = ["industry", "revenue", "employees", "region", "age", "form"];

export const BAND_LABEL: Record<BandKey, string> = {
  industry: "업종",
  revenue: "매출 구간",
  employees: "직원 구간",
  region: "지역",
  age: "업력",
  form: "사업자 꼴",
};

/* ───────── 업종 ───────── */

type IndustryWord = readonly [IndustryGroup, RegExp];

/** 무슨 일을 하는지 말하는 낱말. 품목 낱말보다 먼저 본다 — 「인테리어 소품 판매업」은 판매가 먼저다. */
const ACTIVITY_WORDS: readonly IndustryWord[] = [
  ["제조", /제조/],
  ["도소매", /도매|소매|전자\s*상거래|통신\s*판매|판매(?:업|점)/],
  // 「인공사료」처럼 낱말 속에 든 글자는 세지 않는다.
  ["건설", /공사(?=업|[^가-힣]|$)/],
  ["전문·사업 서비스", /컨설팅/],
];

/** 위 낱말이 하나도 없을 때 보는 품목 · 분야 낱말. */
const SUBJECT_WORDS: readonly IndustryWord[] = [
  [
    "정보통신",
    /소프트웨어|정보\s*통신|전기\s*통신|통신업|프로그래밍|프로그램\s*개발|시스템\s*(?:통합|구축)|데이터|자료\s*처리|호스팅|포털|플랫폼|홈페이지|웹\s*(?:개발|사이트)|앱\s*개발|[어애]플리케이션|게임|방송|영상|출판|인공\s*지능|\b(?:IT|SW|AI)\b/i,
  ],
  [
    "전문·사업 서비스",
    /(?:건축|토목|조경|실내|인테리어|건설)\s*(?:설계|디자인|감리|엔지니어링)|건축사|설계|감리|디자인|엔지니어링|연구\s*개발|광고|홍보|마케팅|회계|세무|법무|법률|특허|번역|통역|시장\s*조사|인력\s*(?:공급|파견)|경비\s*(?:업|및|서비스|용역)|청소|사업\s*지원|측량/,
  ],
  ["건설", /건설|건축|토목|인테리어|리모델링|시공|조경|철거|도배|실내\s*장식/],
  [
    "음식·숙박",
    /음식(?!물)|식당|한식|중식|일식|분식|치킨|피자|주점|카페|커피\s*전문|제과점|베이커리|급식|뷔페|숙박|호텔|모텔|펜션|게스트\s*하우스|민박|야영장|캠핑장/,
  ],
  ["도소매", /판매|유통|무역|편의점|백화점|슈퍼\s*마켓|상품\s*중개/],
  ["제조", /가공|인쇄|제작/],
];

/** 글에서 가장 앞에 나온 낱말의 묶음. 같은 자리면 더 긴 낱말이 이긴다(「건축 설계」가 「건축」보다 먼저). */
function firstGroupIn(text: string, words: readonly IndustryWord[]): IndustryGroup | undefined {
  let best: { group: IndustryGroup; index: number; length: number } | undefined;
  for (const [group, pattern] of words) {
    const found = pattern.exec(text);
    if (!found) continue;
    const { index } = found;
    const { length } = found[0];
    if (!best || index < best.index || (index === best.index && length > best.length)) best = { group, index, length };
  }
  return best?.group;
}

function industryGroupOf(industry: string | undefined): IndustryGroup | undefined {
  const text = (industry ?? "").trim();
  if (!text) return undefined;
  return firstGroupIn(text, ACTIVITY_WORDS) ?? firstGroupIn(text, SUBJECT_WORDS) ?? "그 밖";
}

/* ───────── 숫자 · 날짜 범주 ───────── */

function revenueGroupOf(won: number | undefined): RevenueGroup | undefined {
  if (won === undefined || !Number.isFinite(won) || won < 0) return undefined;
  if (won < 500_000_000) return "5억 미만";
  if (won < 1_000_000_000) return "5~10억";
  if (won < 3_000_000_000) return "10~30억";
  if (won < 5_000_000_000) return "30~50억";
  if (won < 10_000_000_000) return "50~100억";
  return "100억 이상";
}

function employeeGroupOf(count: number | undefined): EmployeeGroup | undefined {
  if (count === undefined || !Number.isInteger(count) || count < 0) return undefined;
  if (count === 0) return "없음";
  if (count < 5) return "1~4명";
  if (count < 10) return "5~9명";
  if (count < 50) return "10~49명";
  return "50명 이상";
}

/** "YYYY-MM-DD" → 그 날짜의 한국 0시. 꼴이 다르거나 없는 날짜(2월 30일)면 null. */
export function parseDateKey(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00+09:00`);
  if (Number.isNaN(date.getTime())) return null;
  // 없는 날짜는 다음 달로 넘어가므로 되돌려 적어 보고 다르면 버린다.
  return kstDateKey(date) === value ? date : null;
}

/** 한국 달력의 만 나이. 연 날이 기준 날보다 뒤면 모름. */
function ageGroupOf(foundedDate: string | undefined, at: Date): AgeGroup | undefined {
  const founded = parseDateKey(foundedDate);
  if (!founded || Number.isNaN(at.getTime())) return undefined;
  const from = kstParts(founded);
  const to = kstParts(at);
  const passed = to.m > from.m || (to.m === from.m && to.day >= from.day);
  const years = to.y - from.y - (passed ? 0 : 1);
  if (years < 0) return undefined;
  if (years < 1) return "1년 미만";
  if (years < 3) return "1~3년";
  if (years < 7) return "3~7년";
  return "7년 이상";
}

/** 회사 조건에서 범주 여섯을 뽑는다. `at` 은 업력을 재는 날(건이 끝난 날 또는 지금). */
export function bandsOf(profile: BusinessProfile | null, at: Date): CaseBands {
  if (!profile) return {};
  const bands: CaseBands = {};
  const industry = industryGroupOf(profile.industry);
  if (industry) bands.industry = industry;
  const revenue = revenueGroupOf(profile.lastYearRevenueKrw);
  if (revenue) bands.revenue = revenue;
  const employees = employeeGroupOf(profile.employeeCount);
  if (employees) bands.employees = employees;
  const region = canonicalRegion(profile.region);
  if (region) bands.region = region;
  const age = ageGroupOf(profile.foundedDate, at);
  if (age) bands.age = age;
  const corporation = corporationOf(profile);
  if (corporation !== null) bands.form = corporation ? "법인" : "개인";
  return bands;
}

/** 두 쪽 모두 값이 있고 같은 범주만, 표시 차례로. */
export function sameBands(a: CaseBands, b: CaseBands): BandKey[] {
  return BAND_KEYS.filter((key) => a[key] !== undefined && a[key] === b[key]);
}

/* ───────── 확인 항목 열쇠 ───────── */

/** 「같은 것이 걸렸던 사례」를 찾는 열쇠. 참고 줄은 열쇠가 없다. */
export function checkKeyOf(item: CheckItem): string | null {
  if (item.group === "ref") return null;
  if (item.field) return `field:${item.field}`;
  if (item.obstacle) return `obstacle:${item.what}`;
  return `check:${item.what}`;
}

/** 중복 없이 처음 나온 차례. */
export function checkKeysOf(items: readonly CheckItem[]): string[] {
  const keys = new Set<string>();
  for (const item of items) {
    const key = checkKeyOf(item);
    if (key !== null) keys.add(key);
  }
  return [...keys];
}

/* ───────── 저장된 Json 읽기 ───────── */

function oneOf<T extends string>(list: readonly T[], value: unknown): T | undefined {
  return list.find((item) => item === value);
}

/** 저장된 범주를 믿지 않고 읽는다 — 아는 열쇠 · 아는 값만. */
export function readBands(value: unknown): CaseBands {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const raw = new Map<string, unknown>(Object.entries(value));
  const bands: CaseBands = {};
  const industry = oneOf(INDUSTRY_GROUPS, raw.get("industry"));
  if (industry) bands.industry = industry;
  const revenue = oneOf(REVENUE_GROUPS, raw.get("revenue"));
  if (revenue) bands.revenue = revenue;
  const employees = oneOf(EMPLOYEE_GROUPS, raw.get("employees"));
  if (employees) bands.employees = employees;
  const region = raw.get("region");
  if (typeof region === "string" && canonicalRegion(region) === region) bands.region = region;
  const age = oneOf(AGE_GROUPS, raw.get("age"));
  if (age) bands.age = age;
  const form = oneOf(FORM_GROUPS, raw.get("form"));
  if (form) bands.form = form;
  return bands;
}

/** 저장된 글자 목록. 목록이 아니면 빈 목록이고, 글자가 아닌 칸은 버린다. */
export function readStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}
