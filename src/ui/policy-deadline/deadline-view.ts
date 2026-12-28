// 정책별 고객사 화면의 순수 계산 — 「정책별 업체」·「정책별 고객사」·「연락 예정 업체」 탭이 함께 쓴다.
// 서버 읽기 함수는 마감·범위만 거르고, 분야·종류·「맞음만」·「0곳 숨기기」는 받은 목록을 여기서 거른다.
import { SUPPORT_TYPE_LABEL, SUPPORT_TYPE_RANK, supportFirst, type SupportType } from "../../engine/support-type";
import { plainCheckText } from "../../engine/plain-check";
import { GENERIC_TO_CHECK } from "../../funding/funding-map";
import { byTierOf, compareByTier, supportPicksOf, type TierOrderKey } from "../../serve/policy-deadline/order";
import { TIER_LABEL, firstCheckOf } from "../../serve/policy-deadline/tier";
import type {
  AnnouncementListRow,
  CompanyAnnouncementRow,
  ContactBest,
  ContactCompanyRow,
  ContactKind,
  DeadlineTier,
  ExportRow,
  RunSummary,
  SortOrder,
  TierView,
} from "../../serve/policy-deadline/types";

export const POLICY_FUND = "정책자금";
export const FREE_GRANT = "무상지원금";
/** 「연락 예정 업체」 종류 거르기의 「그 밖의 분야」. 분류 이름과 겹치지 않는 값이다. */
export const OTHER_KINDS = "__other";
/** 조건을 아직 정리하지 않은 공고의 단계 글자 — 화면과 엑셀이 같이 쓴다. */
export const UNSTRUCTURED_LABEL = "AI가 다시 읽는 중";

export type DDayTone = "today" | "soon" | "later" | "always";
export type KindTone = "fund" | "grant" | "other";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 마감 딱지 글자 — 상시 · 오늘 마감 · D-n. */
export function dDayLabel(dDay: number | null): string {
  if (dDay === null) return "상시";
  return dDay === 0 ? "오늘 마감" : `D-${dDay}`;
}

/** 마감 딱지 색 — 3일 안(빨강) · 7일 안(노랑) · 그 뒤(회색) · 상시(보라). 세 탭과 캘린더가 같은 기준을 쓴다. */
export function dDayTone(dDay: number | null): DDayTone {
  if (dDay === null) return "always";
  if (dDay <= 3) return "today";
  return dDay <= 7 ? "soon" : "later";
}

/** YYYY-MM-DD → 「MM/DD(요일)」. 형식이 다르면 받은 글자 그대로. */
export function dateLabel(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const weekday = WEEKDAYS[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()];
  return `${m[2]}/${m[3]}(${weekday})`;
}

/** 마지막 대조 시각 — 「11/11(수) 오전 9:20」(서울 시각). 기록이 없으면 「아직 대조 전」. */
export function lastRunLabel(run: Pick<RunSummary, "finishedAt"> | null): string {
  const ms = run ? Date.parse(run.finishedAt) : Number.NaN;
  if (!Number.isFinite(ms)) return "아직 대조 전";
  const kst = new Date(ms + 9 * 3_600_000);
  const day = `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
  const hour = kst.getUTCHours();
  const minute = String(kst.getUTCMinutes()).padStart(2, "0");
  return `${dateLabel(day)} ${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}:${minute}`;
}

/** 종류 색 — 정책자금 · 무상지원금 · 그 밖. 세 탭과 종류 단추가 같은 색을 쓴다. */
export function kindTone(category: string): KindTone {
  if (category === POLICY_FUND) return "fund";
  return category === FREE_GRANT ? "grant" : "other";
}

/** 종류 이름 — 분류가 빈 공고는 「분류 없음」. */
export function kindLabel(category: string): string {
  return category || "분류 없음";
}

/** 공고 줄에 보이는 업체 수 — 「맞음만」이면 확인 필요를 세지 않는다. */
export function visibleCount(row: Pick<AnnouncementListRow, "fit" | "unverified">, fitOnly: boolean): number {
  return row.fit + (fitOnly ? 0 : row.unverified);
}

/**
 * 분야(빈 글자 = 전체)·지원 형태·「맞음만」·「0곳 숨기기」로 공고 줄을 거른다. 순서는 받은 그대로다.
 */
export function filterAnnouncements(
  rows: readonly AnnouncementListRow[],
  f: { category: string; fitOnly: boolean; hideEmpty: boolean; support?: SupportType | "" },
): AnnouncementListRow[] {
  return rows.filter((row) => {
    if (f.category !== "" && row.category !== f.category) return false;
    if (f.support && row.supportType !== f.support) return false;
    return !(f.hideEmpty && visibleCount(row, f.fitOnly) === 0);
  });
}

/**
 * 맞을 확률 순이거나 무상지원금만 볼 때 무상지원금 자리끼리 지원 형태 순으로 앉힌다(엑셀은 서버가 같은 규칙으로).
 * **숨길 줄을 다 뺀 뒤**(filterAnnouncements → partitionAnnouncements 다음)에 부른다 — 숨는 줄이 앞자리를 차지하면 보이는 줄이 뒤로 밀린다.
 */
export function announcementsBySupport(rows: readonly AnnouncementListRow[], category: string, sort: SortOrder): AnnouncementListRow[] {
  if (sort !== "tier" && category !== FREE_GRANT) return [...rows];
  return supportFirst(rows, (row) => ({ support: row.supportType, tail: sort === "tier" && row.bestTier === null ? 1 : 0 }));
}

/** 종류 거르기에 맞는가 — 빈 글자 = 전체, OTHER_KINDS = 정책자금·무상지원금이 아닌 분야(분류 없음 포함). */
export function matchesKind(category: string, kind: string): boolean {
  if (kind === "") return true;
  if (kind === OTHER_KINDS) return category !== POLICY_FUND && category !== FREE_GRANT;
  return category === kind;
}

export interface ContactListRow {
  row: ContactCompanyRow;
  /** 종류 거르기 안 분야만 — 서버가 준 순서 그대로. */
  kinds: ContactKind[];
  /** 그 분야들 중 가장 가까운 D-n. */
  nearestDDay: number;
  /** 종류 거르기 안 가장 좋은 공고 — 종류를 안 골랐으면 업체 줄의 best, 골랐으면 그 분야들의 best 중 맞을 확률 순 첫 줄. */
  best: ContactBest;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * 고객사 줄에서 펼치면 보이는 정책 수와 그중 가장 이른 마감 — 고른 단계와 「원문 확인 필요」만 센다.
 * 단계별 수를 싣지 않은 응답이면 받은 수를 그대로 쓴다.
 */
export function visibleLinesOf(kinds: readonly ContactKind[], tiers: readonly DeadlineTier[]): { count: number; nearestDDay: number | null } {
  let count = 0;
  let nearest = Infinity;
  for (const kind of kinds) {
    const groups = kind.byTier ? [...tiers, "unstructured" as const].map((t) => kind.byTier?.[t]) : [kind];
    for (const g of groups) {
      if (!g) continue;
      count += g.count;
      nearest = Math.min(nearest, g.nearestDDay);
    }
  }
  return { count, nearestDDay: nearest === Infinity ? null : nearest };
}

/** 한 업체 안 공고 줄끼리 가르는 칸 — 이름·열쇠 자리는 공고 열쇠다(서버의 업체 안 best 와 같은 셈). */
function lineOrderKey(line: TierView & { bucketKey: string; applyEnd: string | null }): TierOrderKey {
  return {
    dismissed: false,
    unstructured: line.unstructured,
    tier: line.tier,
    checkCount: line.checkCount,
    applyEnd: line.applyEnd,
    tierScore: line.tierScore,
    name: line.bucketKey,
    key: line.bucketKey,
  };
}

/** 업체 줄끼리 가르는 칸 — 그 줄의 best 칸에 업체명·업체 열쇠를 붙인다. */
function rowOrderKey({ row, best }: ContactListRow): TierOrderKey {
  return {
    dismissed: false,
    unstructured: best.unstructured,
    tier: best.tier,
    checkCount: best.checkCount,
    applyEnd: best.applyEnd,
    tierScore: best.tierScore,
    name: row.companyName,
    key: row.customerKey,
  };
}

/** 가장 좋은 줄 = compareByTier 첫 줄. lines 는 비어 있지 않다. */
function firstByTier<T extends TierView & { bucketKey: string; applyEnd: string | null }>(lines: readonly T[]): T {
  return lines.reduce((first, line) => (compareByTier(lineOrderKey(line), lineOrderKey(first)) < 0 ? line : first));
}

/**
 * 「연락 예정 업체」 줄을 종류로 거른다 — 그 종류 공고가 없는 업체는 빼고,
 * 가장 가까운 마감을 그 종류 공고로 다시 잡는다. sort 가 "deadline" 이면 가까운 순(같으면 업체명, 그다음 열쇠 순),
 * "tier" 면 줄마다 best 기준 맞을 확률 순(같으면 업체명, 그다음 열쇠 순)으로 놓는다.
 */
export function contactRowsFor(companies: readonly ContactCompanyRow[], kind: string, sort: SortOrder = "deadline"): ContactListRow[] {
  const out: ContactListRow[] = [];
  for (const row of companies) {
    const kinds = row.kinds.filter((k) => matchesKind(k.category, kind));
    if (kinds.length === 0) continue;
    const best = kind === "" ? row.best : firstByTier(kinds.map((k) => k.best));
    out.push({ row, kinds, nearestDDay: Math.min(...kinds.map((k) => k.nearestDDay)), best });
  }
  if (sort === "tier") return out.sort((a, b) => compareByTier(rowOrderKey(a), rowOrderKey(b)));
  return out.sort(
    (a, b) =>
      a.nearestDDay - b.nearestDDay ||
      compareText(a.row.companyName, b.row.companyName) ||
      compareText(a.row.customerKey, b.row.customerKey),
  );
}

function kindRank(category: string): number {
  if (category === POLICY_FUND) return 0;
  if (category === FREE_GRANT) return 1;
  return category === "" ? 3 : 2;
}

type DatedLine = CompanyAnnouncementRow & { dDay: number; applyEnd: string };

/** 공고 줄 → 업체 줄의 가장 좋은 공고(best) — 공고 칸과 맞을 확률 칸만, 확인 항목은 서버 응답처럼 가장 중요한 하나만 싣는다. */
function contactBestOf(a: DatedLine): ContactBest {
  const first = firstCheckOf(a.checkItems);
  return {
    bucketKey: a.bucketKey,
    title: a.title,
    category: a.category,
    url: a.url,
    applyEnd: a.applyEnd,
    dDay: a.dDay,
    amountMaxWon: a.amountMaxWon,
    supportType: a.supportType,
    tier: a.tier,
    tierScore: a.tierScore,
    tierReason: a.tierReason,
    checkItems: first ? [first] : [],
    checkCount: a.checkCount,
    nextAction: a.nextAction,
    unstructured: a.unstructured,
  };
}

/**
 * 「진행」·「해당 없음」으로 공고가 빠진 뒤 업체 줄을 남은 공고로 다시 센다 — 남은 공고가 없으면 null(업체가 목록에서 빠진다).
 * 해당 없음 줄은 센 적이 없는 것으로 본다. 분야 순서는 서버와 같다: 정책자금, 무상지원금, 그 밖은 분류 이름 글자 순, 빈 분류는 맨 끝.
 * 분야마다·업체 전체의 가장 좋은 줄(best)은 맞을 확률 순(compareByTier) 첫 줄이다.
 */
export function rebuildContactRow(row: ContactCompanyRow, announcements: readonly CompanyAnnouncementRow[]): ContactCompanyRow | null {
  const dated = announcements.filter((a): a is DatedLine => a.dismissed === null && a.dDay !== null && a.applyEnd !== null);
  if (dated.length === 0) return null;
  const byKind = new Map<string, DatedLine[]>();
  const tiers = { high: 0, mid: 0, low: 0, unstructured: 0 };
  let nearest = dated[0];
  for (const a of dated) {
    if (a.dDay < nearest.dDay) nearest = a;
    const group = byKind.get(a.category);
    if (group) group.push(a);
    else byKind.set(a.category, [a]);
    if (a.unstructured) tiers.unstructured += 1;
    else tiers[a.tier] += 1;
  }
  const kinds = [...byKind.values()].map((group): ContactKind => {
    const first = firstByTier(group);
    const picks =
      group[0].category === FREE_GRANT ? supportPicksOf(group, (a) => ({ ...lineOrderKey(a), support: a.supportType }), first) : undefined;
    return {
      category: group[0].category,
      count: group.length,
      nearestDDay: Math.min(...group.map((a) => a.dDay)),
      best: contactBestOf(first),
      byTier: byTierOf(group),
      ...(picks ? { supportPicks: picks.map(contactBestOf) } : {}),
    };
  });
  const best = firstByTier(dated);
  return {
    ...row,
    nearestApplyEnd: nearest.applyEnd,
    nearestDDay: nearest.dDay,
    kinds: kinds.sort((a, b) => kindRank(a.category) - kindRank(b.category) || compareText(a.category, b.category)),
    announcementCount: dated.length,
    progressCount: dated.filter((a) => a.progress !== null).length,
    bestTier: best.tier,
    tiers,
    best: contactBestOf(best),
  };
}

/** 무상지원금 대표만 지원 형태가 더 좋은 줄(supportPicks 중 고른 단계에 드는 줄, 형태가 같으면 높은 단계)로 바꾼다. */
function withSupportBest(line: ContactListRow, tiers: readonly DeadlineTier[]): ContactListRow {
  const { best } = line;
  if (best.category !== FREE_GRANT) return line;
  const picks = line.kinds.find((k) => k.category === FREE_GRANT)?.supportPicks ?? [];
  // 고른 단계 밖에서 온 줄(원문 확인 묶음)은 지금 대표의 단계만 고른 것으로 본다.
  const chosen = tiers.includes(best.tier) ? tiers : [best.tier];
  const rankOf = (p: ContactBest) => SUPPORT_TYPE_RANK[p.supportType ?? "unknown"];
  const pick = picks.filter((p) => chosen.includes(p.tier)).sort((a, b) => rankOf(a) - rankOf(b))[0];
  return pick ? { ...line, best: pick } : line;
}

/** 대표의 지원 형태 — 무상지원금이 아니면 null(자리 그대로). */
const supportOf = ({ best }: ContactListRow) => (best.category === FREE_GRANT ? best.supportType : null);

/** 무상지원금 대표끼리 지금 보이는 대표의 맞을 확률 순으로 다시 줄 세우고 지원 형태로 앉힌다 — 다른 분야 줄은 자리 그대로다. */
function seatBySupport(lines: readonly ContactListRow[]): ContactListRow[] {
  const grants = lines.filter(supportOf).sort((a, b) => compareByTier(rowOrderKey(a), rowOrderKey(b)));
  let next = 0;
  const seated = lines.map((line) => (supportOf(line) ? grants[next++] : line));
  return supportFirst(seated, (line) => ({ support: supportOf(line) }));
}

/**
 * 연락 예정 업체 줄에 보일 대표 공고(NO.1061) — 본 목록·원문 확인 나누기와 단추 숫자는 바꾸기 전 대표로 이미 정한 뒤에 부른다.
 * 맞을 확률 순이면 본 목록 줄도 대표의 지원 형태로 앉힌다(대표가 무상지원금이 아니면 자리 그대로).
 * 마감 순은 무상지원금만 볼 때(kind)만 앉히고, 같은 지원 형태 안에서는 마감 순을 지킨다.
 */
export function contactPartsBySupport(
  parts: { main: readonly ContactListRow[]; unstructured: readonly ContactListRow[] },
  tiers: readonly DeadlineTier[],
  kind: string,
  sort: SortOrder,
): { main: ContactListRow[]; unstructured: ContactListRow[] } {
  const main = parts.main.map((line) => withSupportBest(line, tiers));
  const seated = () => (kind === FREE_GRANT ? supportFirst(main, (line) => ({ support: supportOf(line) })) : main);
  return {
    main: sort === "tier" ? seatBySupport(main) : seated(),
    unstructured: parts.unstructured.map((line) => withSupportBest(line, tiers)),
  };
}

/** 업체를 펼친 공고 표의 순서 — 공고 목록(announcementsBySupport)과 같은 규칙이고, 같은 까닭으로 숨길 줄을 뺀 뒤에 부른다. */
export function companyLinesBySupport(rows: readonly CompanyAnnouncementRow[], kind: string, sort: SortOrder): CompanyAnnouncementRow[] {
  if (sort !== "tier" && kind !== FREE_GRANT) return [...rows];
  return supportFirst(rows, (row) => ({ support: row.supportType, tail: sort === "tier" && row.unstructured ? 1 : 0 }));
}

/** 업체 하나를 펼친 공고 목록을 종류로 거른다. */
export function announcementsFor(rows: readonly CompanyAnnouncementRow[], kind: string): CompanyAnnouncementRow[] {
  return rows.filter((row) => matchesKind(row.category, kind));
}

export const EXPORT_HEADERS = [
  "마감일",
  "남은 날",
  "공고명",
  "기관",
  "분야",
  "지원 형태",
  "업체명",
  "담당",
  "진행상태",
  "맞을 확률",
  "근거",
  "다음 할 일",
  "판정",
  "맞은 조건",
  "확인할 조건",
  "채울 칸",
  "정책 진행",
  "해당 없음 사유",
  "공고 원문",
];

/** 엑셀 줄 — EXPORT_HEADERS 순서. */
export function exportBody(rows: readonly ExportRow[]): (string | number)[][] {
  return rows.map((r) => [
    r.applyEnd ?? "상시",
    dDayLabel(r.dDay),
    r.title,
    r.agency,
    kindLabel(r.category),
    r.supportType ? SUPPORT_TYPE_LABEL[r.supportType] : "",
    r.companyName,
    r.consultant || "담당 없음",
    r.statusText,
    r.unstructured ? UNSTRUCTURED_LABEL : TIER_LABEL[r.tier],
    r.tierReason,
    r.nextAction,
    r.verdict === "fit" ? "맞음" : "확인 필요",
    r.fitLabels.join(" · "),
    [...new Set(r.toCheck.map(plainCheckText))].join(" · "),
    r.gaps.join(" · "),
    r.inProgress ? "진행 중" : "",
    r.dismissedReason,
    r.url,
  ]);
}

/**
 * 「업무 현황에 추가」 뒤 알림 글 — 기한은 마감일(MM/DD(요일)), 상시면 「기한 없음」.
 * 이미 누가 넣은 공고면 넣은 사람을 알린다.
 */
export function progressToastText(r: {
  created: boolean;
  companyName: string;
  policyName: string;
  todo: string;
  due: string;
  progress: { byName: string };
}): string {
  if (!r.created) return `${r.companyName} · 「${r.policyName}」 · 이미 ${r.progress.byName} 님이 업무 현황에 추가했습니다`;
  return `${r.companyName} · 컨설팅 업무 현황에 「${r.policyName}」 추가 · 할 일 「${r.todo}」 · ${r.due ? `기한 ${dateLabel(r.due)}` : "기한 없음"}`;
}

/** 확인할 조건 중 업체마다 다른 것만 — 「공고 원문 확인(조건 정리 전)」처럼 공고 전체에 붙는 문구는 뺀다. */
export function specificToCheck(toCheck: readonly string[]): string[] {
  return toCheck.filter((label) => !GENERIC_TO_CHECK.has(label));
}

/** 조건을 아직 정리하지 않은 공고의 줄인가 — 공고 전체 문구가 하나라도 붙어 있다. */
export function needsSourceCheck(toCheck: readonly string[]): boolean {
  return toCheck.some((label) => GENERIC_TO_CHECK.has(label));
}

/**
 * 펼친 표에 그릴 조건 칸 — 줄 전부가 비는 칸은 머리부터 뺀다. 「맞은 조건」 칸은 두지 않는다(2026-11-16 사장님).
 * unstructuredInCell: 줄마다 「조건 정리 전」 표시를 확인할 조건 칸에 넣는가(연락 예정 업체 — 줄마다 공고가 다르다).
 */
export function conditionColumns(
  rows: readonly { toCheck: readonly string[]; gaps: readonly string[] }[],
  unstructuredInCell: boolean,
): { check: boolean } {
  return {
    check: rows.some((r) => specificToCheck(r.toCheck).length > 0 || r.gaps.length > 0 || (unstructuredInCell && needsSourceCheck(r.toCheck))),
  };
}

/** 업체 상세창(CompanyCard)에 넘길 신원 — 열쇠 b: 는 사업자번호, p: 는 연락처 숫자다. */
export function companyCardRowOf(customerKey: string, companyName: string): { companyName: string; bizno: string; phone: string } {
  return {
    companyName,
    bizno: customerKey.startsWith("b:") ? customerKey.slice(2) : "",
    phone: customerKey.startsWith("p:") ? customerKey.slice(2) : "",
  };
}
