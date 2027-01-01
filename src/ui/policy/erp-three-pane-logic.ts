// ERP 한 화면 3칸 지원정책 매칭의 순수 규칙 — 15칸 프로필 계산·목록 거르기/정렬·카드 문구·접수 일정.
import { corporationOf, type BusinessProfile } from "../../engine/match-engine";
import { plainCheckText } from "../../engine/plain-check";
import type { ConditionKey } from "../../engine/structure-types";
import { dDayOf, deadlineOfAnnouncement, formatWon, hasBudgetCondition, isOpen, matchesFundingQuery, sortItems, type FundingItem } from "../../funding/funding-map";
import type { DiagnoseItem } from "./PolicyMatchScreen";
import { formatCount, manwonToKorean, maskBizno } from "./profile-field-format";
import { flattenFundingItems, type ServerVerdictCounts } from "./result-one-list";
import {
  forceClearField,
  validateAndSetProfileField,
  type ErpProfileFieldKey,
} from "./erp-company-draft";

export * from "./erp-verdict-feedback-api";
export * from "./erp-company-draft";

export interface ErpProfileFieldMeta {
  key: ErpProfileFieldKey;
  label: string;
  kind: "text" | "bizno" | "date" | "number" | "segmented" | "certs";
  unit?: string;
  placeholder?: string;
  options?: ReadonlyArray<readonly [string, string]>;
}

export const CORP_CHOICES = [["", "모름"], ["yes", "법인"], ["no", "개인"]] as const;
export const SCALE_CHOICES = [
  ["", "모름"], ["소상공인", "소상공인"], ["중소기업", "중소기업"], ["중견기업", "중견기업"], ["예비창업자", "예비창업자"],
] as const;
export const TAX_CHOICES = [["", "모름"], ["no", "없음"], ["yes", "있음"]] as const;

/** PM04 정본 15칸 순서. */
export const ERP_PROFILE_FIELDS: readonly ErpProfileFieldMeta[] = [
  { key: "name", label: "상호", kind: "text", placeholder: "모름" },
  { key: "bizno", label: "사업자번호", kind: "bizno", placeholder: "000-00-00000" },
  { key: "corp", label: "법인·개인", kind: "segmented", options: CORP_CHOICES },
  { key: "industry", label: "주업종", kind: "text", placeholder: "예: 제조업" },
  { key: "address", label: "사업장 주소", kind: "text", placeholder: "예: 경기 화성시" },
  { key: "founded", label: "설립일", kind: "date" },
  { key: "revenue", label: "작년 연매출", kind: "number", unit: "만원", placeholder: "모름" },
  { key: "employees", label: "직원 수", kind: "number", unit: "명", placeholder: "모름" },
  { key: "scale", label: "기업 규모", kind: "segmented", options: SCALE_CHOICES },
  { key: "tax", label: "세금·4대보험 체납", kind: "segmented", options: TAX_CHOICES },
  { key: "cert", label: "보유 인증", kind: "certs" },
  { key: "patent", label: "특허·지재권", kind: "number", unit: "건", placeholder: "모름" },
  { key: "loan", label: "기존 대출 잔액", kind: "number", unit: "만원", placeholder: "모름" },
  { key: "nice", label: "신용점수 NICE", kind: "number", unit: "점", placeholder: "300~1000" },
  { key: "kcb", label: "신용점수 KCB", kind: "number", unit: "점", placeholder: "300~1000" },
];

export const FIELD_LABEL_BY_KEY: Record<ErpProfileFieldKey, string> = Object.fromEntries(
  ERP_PROFILE_FIELDS.map((f) => [f.key, f.label]),
) as Record<ErpProfileFieldKey, string>;

export const FIELD_META_BY_KEY: Record<ErpProfileFieldKey, ErpProfileFieldMeta> = Object.fromEntries(
  ERP_PROFILE_FIELDS.map((f) => [f.key, f]),
) as Record<ErpProfileFieldKey, ErpProfileFieldMeta>;

const validCredit = (n: number | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 300 && n <= 1000;

/** 10자리 사업자번호가 있으면 `b:1234567890` 열쇠를 돌려준다(판정 피드백 서버 통로 스펙). */
export function customerKeyOf(p: BusinessProfile): string | null {
  const digits = (p.bizno ?? "").replace(/\D/g, "");
  return digits.length === 10 ? `b:${digits}` : null;
}

/** 업체별 임시 입력 보관용 열쇠(PM23). */
export function companyDraftKeyOf(p: BusinessProfile, fallbackKey?: string): string {
  return customerKeyOf(p) ?? (fallbackKey?.trim() || "manual");
}

/** 15칸 각 칸이 채워졌는지 여부(구형 creditScore·hasCert·hasPatent·hasExistingLoan 포함). */
export function filledProfileMap(p: BusinessProfile): Record<ErpProfileFieldKey, boolean> {
  const digits = (p.bizno ?? "").replace(/\D/g, "");
  const addr = p.businessAddress?.trim() || [p.region, p.regionSigungu].filter(Boolean).join(" ");
  const hasNewCredit = validCredit(p.creditScoreNice) || validCredit(p.creditScoreKcb);
  return {
    name: Boolean(p.companyName?.trim()),
    bizno: digits.length === 10,
    corp: corporationOf(p) !== null,
    industry: Boolean(p.industry?.trim()),
    address: Boolean(addr),
    founded: Boolean(p.foundedDate?.trim()),
    revenue: typeof p.lastYearRevenueKrw === "number" && Number.isFinite(p.lastYearRevenueKrw),
    employees: typeof p.employeeCount === "number" && Number.isFinite(p.employeeCount),
    scale: Boolean(p.companyScale?.trim()),
    tax: typeof p.taxDelinquent === "boolean",
    cert: (Array.isArray(p.certTypes) && p.certTypes.length > 0) || typeof p.hasCert === "boolean",
    patent: typeof p.patentCount === "number" || typeof p.hasPatent === "boolean",
    loan: typeof p.existingLoanBalanceManwon === "number" || typeof p.hasExistingLoan === "boolean",
    nice: validCredit(p.creditScoreNice) || (!hasNewCredit && validCredit(p.creditScore)),
    kcb: validCredit(p.creditScoreKcb),
  };
}

export function countUnknownProfileFields(p: BusinessProfile): number {
  const m = filledProfileMap(p);
  return ERP_PROFILE_FIELDS.filter((f) => !m[f.key]).length;
}

/** 한 칸의 화면 표시용 글자값(구형 플래그 표시 포함). */
export function fieldDisplayValue(p: BusinessProfile, key: ErpProfileFieldKey): string {
  switch (key) {
    case "name": return p.companyName ?? "";
    case "bizno": return p.bizno ? maskBizno(p.bizno) : "";
    case "corp": { const c = corporationOf(p); return c === null ? "" : c ? "yes" : "no"; }
    case "industry": return p.industry ?? "";
    case "address": return p.businessAddress ?? [p.region, p.regionSigungu].filter(Boolean).join(" ");
    case "founded": return p.foundedDate ?? "";
    case "revenue": return typeof p.lastYearRevenueKrw === "number" ? formatCount(String(Math.round(p.lastYearRevenueKrw / 10_000))) : "";
    case "employees": return typeof p.employeeCount === "number" ? formatCount(String(p.employeeCount)) : "";
    case "scale": return p.companyScale ?? "";
    case "tax": return typeof p.taxDelinquent === "boolean" ? (p.taxDelinquent ? "yes" : "no") : "";
    case "cert": return Array.isArray(p.certTypes) && p.certTypes.length > 0 ? p.certTypes.join(", ") : p.hasCert === true ? "있음(종류 모름)" : p.hasCert === false ? "없음" : "";
    case "patent": return typeof p.patentCount === "number" ? formatCount(String(p.patentCount)) : p.hasPatent === false ? "0" : "";
    case "loan": return typeof p.existingLoanBalanceManwon === "number" ? formatCount(String(p.existingLoanBalanceManwon)) : p.hasExistingLoan === false ? "0" : "";
    case "nice":
      if (validCredit(p.creditScoreNice)) return String(p.creditScoreNice);
      if (!validCredit(p.creditScoreKcb) && validCredit(p.creditScore)) return String(p.creditScore);
      return "";
    case "kcb": return validCredit(p.creditScoreKcb) ? String(p.creditScoreKcb) : "";
  }
}

/** 15칸 중 한 칸을 새 값으로 채운 프로필을 돌려준다(범위 밖 입력이면 기존 값 보존). */
export function setProfileFieldValue(prev: BusinessProfile, key: ErpProfileFieldKey, raw: string | string[]): BusinessProfile {
  const res = validateAndSetProfileField(prev, key, raw);
  return res.ok ? res.next : prev;
}

/** 한 칸을 다시 「모름」으로 비운다(PM06). */
export function clearProfileFieldValue(prev: BusinessProfile, key: ErpProfileFieldKey): BusinessProfile {
  return forceClearField(prev, key);
}

/** 조건 키 → 업체 조건 15칸 중 대응 칸(PM13 「부족한 조건」). */
export function conditionToProfileField(key: ConditionKey | "other"): ErpProfileFieldKey | null {
  switch (key) {
    case "region": return "address";
    case "industry": case "targetSector": case "excludedIndustry": return "industry";
    case "businessAgeMaxYears": case "businessAgeMinYears": case "businessPeriodOverlap": return "founded";
    case "revenueMaxKrw": case "revenueMinKrw": return "revenue";
    case "employeeMax": case "employeeMin": return "employees";
    case "companyScale": return "scale";
    case "noTaxDelinquency": return "tax";
    case "certRequired": return "cert";
    case "patentRequired": return "patent";
    case "creditScoreMin": case "creditScoreMax": return "nice";
    case "hasExistingLoan": return "loan";
    case "isCorporation": return "corp";
    default: return null;
  }
}

export type ErpVerdictFilter = "all" | "fit" | "unverified";
export type ErpKindFilter = "all" | "policy" | "grant" | "guarantee";
export type ErpSortKey = "dead" | "amt" | "pass";

export interface ErpListState {
  verdict: ErpVerdictFilter;
  kind: ErpKindFilter;
  sort: ErpSortKey;
  openOnly: boolean;
  selectedId: string | null | undefined;
}

export const INITIAL_ERP_LIST_STATE: ErpListState = {
  verdict: "all",
  kind: "all",
  sort: "dead",
  openOnly: false,
  selectedId: undefined,
};

export const ERP_KIND_OPTIONS: ReadonlyArray<{ value: ErpKindFilter; label: string }> = [
  { value: "all", label: "모든 성격" },
  { value: "policy", label: "정책자금" },
  { value: "grant", label: "무상지원금" },
  { value: "guarantee", label: "보증" },
];

export const ERP_SORT_OPTIONS: ReadonlyArray<{ value: ErpSortKey; label: string }> = [
  { value: "dead", label: "마감 빠른 순" },
  { value: "amt", label: "금액 큰 순" },
  { value: "pass", label: "맞는 조건 많은 순" },
];

export interface CheckCountSummary { total: number; pass: number; unknown: number; text: string; }

export function cardCheckCountOf(item: FundingItem, diag?: DiagnoseItem | null): CheckCountSummary {
  if (diag && diag.checks.total > 0) {
    const { total, pass, unknown } = diag.checks;
    return { total, pass, unknown, text: `${total}개 중 ${pass}개 맞음${unknown > 0 ? ` · ${unknown}개 확인 필요` : ""}` };
  }
  const total = item.fit.length;
  const pass = item.fit.filter((f) => f.verdict === "pass").length;
  const unknown = item.fit.filter((f) => f.verdict === "unknown").length;
  if (total === 0) return { total: 0, pass: 0, unknown: 0, text: "" };
  return { total, pass, unknown, text: `${total}개 중 ${pass}개 맞음${unknown > 0 ? ` · ${unknown}개 확인 필요` : ""}` };
}

export function cardMoneyAndDeadlineOf(item: FundingItem): string {
  const money = item.amountText?.trim() || (item.amountMaxWon ? formatWon(item.amountMaxWon) : "") || item.rateText?.trim() || "";
  const d = item.deadline;
  let dead = "";
  if (d.kind === "always") dead = "상시 모집";
  else if (d.kind === "date" && d.dDay !== null && d.dDay >= 0) dead = d.dDay === 0 ? "오늘 마감" : `${d.dDay}일 남음`;
  else if (d.kind === "upcoming") dead = d.dDay !== null && d.dDay > 0 ? `${d.dDay}일 뒤 접수` : "접수 예정";
  else if (d.kind === "budget") dead = "예산 소진 시";
  else if (d.kind === "closed") dead = "마감됨";
  else dead = d.text?.trim() || "기간 미기재";
  return [money, dead].filter(Boolean).join(" · ");
}

export function cardReasonLineOf(item: FundingItem): string {
  if (item.fitVerdict === "unverified") {
    const checks = [...new Set((item.toCheck ?? []).filter((c) => c.trim()).map(plainCheckText))];
    if (checks.length > 0) return `확인할 것: ${checks.slice(0, 3).join(", ")}`;
    const unk = item.fit.filter((f) => f.verdict === "unknown").map((f) => f.label);
    if (unk.length > 0) return `확인할 것: ${unk.slice(0, 3).join(", ")}`;
    return item.why || "확인할 조건이 있습니다";
  }
  const passed = item.fit.filter((f) => f.verdict === "pass").map((f) => f.label);
  if (passed.length > 0) return `맞는 까닭: ${passed.slice(0, 2).join(", ")}`;
  return item.why || "자격 조건을 충족합니다";
}

export interface ErpListView {
  list: FundingItem[];
  fitCount: number;
  unverifiedCount: number;
  totalCount: number;
  cut: { loaded: number; total: number } | null;
  selected: FundingItem | null;
}

export function erpListViewOf(
  rawItems: readonly FundingItem[],
  state: ErpListState,
  query: string,
  diagnoseById: ReadonlyMap<string, DiagnoseItem>,
  opts: { wide?: boolean; server?: ServerVerdictCounts | null } = {},
): ErpListView {
  const normal = rawItems.filter((it) => it.fitVerdict !== "excluded");
  const q = query.trim();
  const pool = normal.filter((it) => {
    if (state.kind !== "all" && (it.unclassified || it.group !== state.kind)) return false;
    if (state.openOnly && !isOpen(it)) return false;
    if (q && !matchesFundingQuery(it, q)) return false;
    return true;
  });
  const loadedFit = pool.filter((it) => it.fitVerdict === "fit").length;
  const loadedUnv = pool.filter((it) => it.fitVerdict === "unverified").length;
  const server = !state.openOnly ? (opts.server ?? null) : null;
  const serverFit = server ? (state.kind === "all" ? server.tab.fit : server.byGroup[state.kind].fit) : 0;
  const serverUnv = server ? (state.kind === "all" ? server.tab.unverified : server.byGroup[state.kind].unverified) : 0;
  const fitCount = server ? Math.max(loadedFit, serverFit) : loadedFit;
  const unverifiedCount = server ? Math.max(loadedUnv, serverUnv) : loadedUnv;

  const verdictFiltered = state.verdict === "all" ? pool : pool.filter((it) => it.fitVerdict === state.verdict);
  let list: FundingItem[];
  if (state.sort === "dead") list = sortItems(verdictFiltered, "dead");
  else if (state.sort === "amt") list = sortItems(verdictFiltered, "amt");
  else {
    const recRank = new Map(sortItems(verdictFiltered, "rec").map((it, idx) => [it.id, idx]));
    list = [...verdictFiltered].sort((a, b) => {
      const diff = cardCheckCountOf(b, diagnoseById.get(b.refId)).pass - cardCheckCountOf(a, diagnoseById.get(a.refId)).pass;
      return diff !== 0 ? diff : (recRank.get(a.id) ?? 0) - (recRank.get(b.id) ?? 0);
    });
  }
  const totalCount =
    state.verdict === "fit" ? fitCount : state.verdict === "unverified" ? unverifiedCount : fitCount + unverifiedCount;
  const cut = list.length < totalCount ? { loaded: list.length, total: totalCount } : null;

  const wide = opts.wide !== false;
  const selected =
    state.selectedId === null
      ? (wide ? list[0] ?? null : null)
      : state.selectedId
        ? (list.find((it) => it.id === state.selectedId) ?? (wide ? list[0] ?? null : null))
        : (list[0] ?? null);
  return { list, fitCount, unverifiedCount, totalCount, cut, selected };
}

export { flattenFundingItems, manwonToKorean };

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function formatKoreanMonthDay(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일(${WEEKDAYS[kst.getUTCDay()]})`;
}

/** 상세 머리 줄의 마감 — 기간을 모르거나 이미 끝난 공고를 「늘 받음」이라 하지 않는다(목록 카드와 같은 갈래). */
export function deadlineLabelOf(d: { applyEnd: string | null; applyPeriodText: string; status: string }, now: Date): string {
  if (d.applyEnd) return `${formatKoreanMonthDay(d.applyEnd)} 마감`;
  if (d.status === "closed") return "마감됨";
  const deadline = deadlineOfAnnouncement(null, d.applyPeriodText, now);
  if (deadline.kind === "budget") return "예산 소진 시까지";
  return deadline.kind === "always" ? "늘 받음" : deadline.text;
}

export function scheduleSentenceOf(input: {
  applyStart: string | null;
  applyEnd: string | null;
  applyPeriodText: string;
  status: string;
  now: Date;
}): string {
  const start = input.applyStart ? new Date(input.applyStart) : null;
  const end = input.applyEnd ? new Date(input.applyEnd) : null;
  const startOk = start && !Number.isNaN(start.getTime()) ? start : null;
  const endOk = end && !Number.isNaN(end.getTime()) ? end : null;
  if (startOk && dDayOf(startOk, input.now) > 0) return `${formatKoreanMonthDay(input.applyStart)}부터 접수를 시작합니다.`;
  if (endOk) {
    const left = dDayOf(endOk, input.now);
    if (left < 0 || input.status === "closed") return "접수가 마감되었습니다.";
    if (left === 0) return "오늘이 접수 마감일입니다.";
    return `지금 접수 중입니다. 마감까지 ${left}일 남았습니다.`;
  }
  if (input.status === "closed") return "접수가 마감되었습니다.";
  if (hasBudgetCondition(input.applyPeriodText)) return "예산 소진 시 마감됩니다.";
  const period = deadlineOfAnnouncement(null, input.applyPeriodText, input.now);
  if (period.kind === "always") return "마감일 없이 늘 접수합니다.";
  return period.kind === "text" ? `접수 기간: ${period.text}` : "공고에 접수 기간이 적혀 있지 않습니다.";
}
