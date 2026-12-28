// ② 매칭 결과 「목록 하나」의 규칙 — 합치기·판정 탭·칩·찾기·정렬·쪽 넘김·줄 글자·상태 바뀜을 그리지 않는 순수 함수로 뗀다.
// 목록 자료는 fundingMap 응답 하나다(공고+상품+상시). 이 파일은 그 응답을 다시 부르지 않고, 받은 배열만 거른다.
// 브라우저 흉내(jsdom)가 없어도 시험으로 재려고, 상태 바뀜(`oneListReducer`)과 화면 모델(`oneListViewOf`)도 여기 둔다.
import { FUNDING_GROUP_META, FUNDING_GROUPS, type FundingGroup, type FundingGroupTone } from "../../funding/funding-group";
import { matchesFundingQuery, sortItems, type FundingItem } from "../../funding/funding-map";
import { ANNOUNCEMENT_SOURCE_LABELS } from "../../funding/source-labels";
import type { FitVerdict } from "../../engine/recommend-score";
import { plainCheckText } from "../../engine/plain-check";
import type { FundingMapPayload } from "../FundingMap";
import { normalizeQuery } from "./result-conditions";

/** 한 쪽에 보이는 건수. */
export const RESULT_PAGE_SIZE = 10;

/**
 * 갈래 한 칸에 처음 받아 올 건수 — 정책매칭 화면(`PolicyMatchScreen` 이 같은 이름으로 다시 내보낸다)과
 * 통합 상세창 「추천 정책」(`FundingRecommendPanel`)이 같은 값을 쓴다. 통로가 1~80 으로 죈다(`funding-map` GROUP_TOP_N).
 */
export const FUNDING_TOP_N = 80;

/** 마감이 이 날수 안이면 D-day 를 빨간 글자로 보인다. */
const HOT_DAYS = 7;

/**
 * 지도 응답 → 평평한 배열. 갈래마다 정상 항목(items)만 모으고 같은 id 는 처음 나온 한 줄만 둔다. 자료가 없으면 빈 배열.
 * ★안 맞음(`excludedItems`)은 붙이지 않는다 — 조건이 확실히 안 맞는 공고는 화면에 아예 안 보인다(2026-10-07 사장님 결정).
 *  서버가 실수로 `items` 에 안 맞음 줄을 실어도 버린다(이중 안전 — `oneListViewOf` 도 한 번 더 거른다).
 */
export function flattenFundingItems(data: FundingMapPayload | null): FundingItem[] {
  if (!data) return [];
  const seen = new Set<string>();
  const out: FundingItem[] = [];
  for (const block of data.groups) {
    for (const it of block.items) {
      if (it.fitVerdict === "excluded" || seen.has(it.id)) continue;
      seen.add(it.id);
      out.push(it);
    }
  }
  return out;
}

// ── 판정 탭 ─────────────────────────────────────────────────────────────
/**
 * 판정 이름 셋. `DetailPanel` 이 머리 판정 이름표 표에 쓰는 타입이라 `excluded` 를 남긴다 —
 * **목록의 탭은 `ListTab`(두 개)** 이고 안 맞음은 어느 탭도 아니다.
 */
export type VerdictTab = "fit" | "unverified" | "excluded";

/** 목록에 보이는 판정 탭 — 지원 가능·확인 필요 둘뿐이다. */
export type ListTab = Exclude<VerdictTab, "excluded">;

/** 두 탭 — 항목의 fitVerdict 를 그대로 따른다(fit→지원 가능 · unverified→확인 필요). 안 맞음은 탭이 없다. */
export const VERDICT_TABS: ReadonlyArray<{ key: ListTab; label: string }> = [
  { key: "fit", label: "지원 가능" },
  { key: "unverified", label: "확인 필요" },
];

const TAB_LABEL: Record<ListTab, string> = { fit: "지원 가능", unverified: "확인 필요" };

/** 항목이 앉는 탭. 안 맞음(excluded)은 어느 탭에도 안 앉는다(null). */
export function verdictTabOf(it: { fitVerdict: FitVerdict }): ListTab | null {
  return it.fitVerdict === "excluded" ? null : it.fitVerdict;
}

export function verdictCountsOf(items: readonly FundingItem[]): Record<ListTab, number> {
  const counts: Record<ListTab, number> = { fit: 0, unverified: 0 };
  for (const it of items) {
    const tab = verdictTabOf(it);
    if (tab) counts[tab] += 1;
  }
  return counts;
}

/**
 * 서버가 자르기 **전에** 센 판정별 개수 — 갈래 칸의 fit·unverified(찾기어를 건 요청이면 건 뒤 수).
 * 받은 줄은 갈래마다 앞쪽 N건뿐이라 화면이 받은 줄로 세면 「확인 필요 480」처럼 실제보다 적게 보인다.
 * 「종류 미확인」 줄은 서버 셈에 없으므로 화면은 받은 줄 수와 이 값 중 큰 쪽을 쓴다(`oneListViewOf`).
 * 안 맞음(excluded) 수는 쓰지 않는다 — 탭도 칩 숫자도 아니다.
 */
export interface ServerVerdictCounts {
  tab: Record<ListTab, number>;
  byGroup: Record<FundingGroup, Record<ListTab, number>>;
}

export function serverVerdictCountsOf(data: FundingMapPayload | null): ServerVerdictCounts | null {
  if (!data) return null;
  // 미확인 집계 칸이 없는 옛 서버 답(배포 중 열려 있던 탭)은 서버 셈을 쓰지 않는다. 새 서버는 모든 갈래에
  // 이 칸을 싣는다(`groupBlocks`). 실린 줄로 보충하면 미확인 줄이 상한 밖으로 잘렸을 때 틀린다(재리뷰 10/7 세 번).
  // 받은 줄로만 세면 탭·칩·목록이 서로 맞는다.
  if (data.groups.some((b) => !b.unclassifiedCounts)) return null;
  const zero = (): Record<ListTab, number> => ({ fit: 0, unverified: 0 });
  const tab = zero();
  const byGroup = Object.fromEntries(FUNDING_GROUPS.map((g) => [g, zero()])) as Record<FundingGroup, Record<ListTab, number>>;
  for (const b of data.groups) {
    const g = byGroup[b.group];
    if (!g) continue;
    // 「종류 미확인」 줄: 서버의 fit/unverified 에는 없다. 탭은 미확인까지 더하고,
    // 갈래 칩은 미확인을 빼고 센다(칩 거르기 `filterByChip` 이 미확인을 빼므로) — 독립 리뷰 10/7.
    const parked = b.unclassifiedCounts ?? { fit: 0, unverified: 0, excluded: 0 };
    g.fit += b.fit;
    g.unverified += b.unverified;
    tab.fit += b.fit + parked.fit;
    tab.unverified += b.unverified + parked.unverified;
  }
  return { tab, byGroup };
}

/**
 * 지금 찾기어로 받은 답일 때만 서버 셈을 쓴다 — 찾기 요청이 실패하면 로더가 이전 답을 그대로 두는데,
 * 그 셈을 새 찾기어 목록에 붙이면 「줄 0건 · 탭 100건」이 된다(독립 리뷰 10/7).
 */
export function serverCountsForQuery(data: FundingMapPayload | null, askedQuery: string): ServerVerdictCounts | null {
  if (!data) return null;
  if (normalizeQuery(data.search?.query ?? "") !== normalizeQuery(askedQuery)) return null;
  return serverVerdictCountsOf(data);
}

/** 처음 보이는 탭 — 지원 가능, 그게 0건이면 확인 필요. */
export function defaultVerdictTab(counts: Record<ListTab, number>): ListTab {
  return counts.fit > 0 ? "fit" : "unverified";
}

// ── 찾기 ────────────────────────────────────────────────────────────────
/** 두 탭 전체를 뒤진다 — 낱말 규칙은 서버·예전 화면과 한 벌(`matchesFundingQuery`). 비어 있으면 그대로 돌려준다. */
export function searchItems(items: FundingItem[], query: string): FundingItem[] {
  const q = normalizeQuery(query);
  if (!q) return items;
  return items.filter((it) => matchesFundingQuery(it, q));
}

// ── 돈의 성격 칩 ────────────────────────────────────────────────────────
export type ChipKey = "all" | FundingGroup;

export interface ChipInfo {
  key: ChipKey;
  label: string;
  count: number;
  /** 점 색 — 「전체」는 없다. */
  tone?: FundingGroupTone;
}

/** 갈래를 못 붙인 줄(`unclassified`)은 임시로 grant 에 앉아 있다 — 갈래 칩에는 세지 않고 「전체」에서만 보인다. */
const inGroup = (it: FundingItem, g: FundingGroup) => it.group === g && !it.unclassified;

/** 「전체 N」 + 6갈래(이름은 `FUNDING_GROUP_META` 그대로). 숫자는 넘겨 받은 배열(= 지금 탭 안) 기준이다. */
export function chipsOf(tabItems: readonly FundingItem[]): ChipInfo[] {
  return [
    { key: "all", label: "전체", count: tabItems.length },
    ...FUNDING_GROUPS.map((g) => ({
      key: g as ChipKey,
      label: FUNDING_GROUP_META[g].name,
      count: tabItems.filter((it) => inGroup(it, g)).length,
      tone: FUNDING_GROUP_META[g].tone,
    })),
  ];
}

export function filterByChip(items: FundingItem[], chip: ChipKey): FundingItem[] {
  return chip === "all" ? items : items.filter((it) => inGroup(it, chip));
}

// ── 정렬 ────────────────────────────────────────────────────────────────
export type OneListSort = "rec" | "deadline";

/** 추천 순이 기본이다 — 상세창(한 열)과 정책매칭(두 칸)이 이 표 하나를 같이 쓴다(NO.585 6절 g). */
export const ONE_LIST_SORTS: ReadonlyArray<{ value: OneListSort; label: string }> = [
  { value: "rec", label: "추천 순" },
  { value: "deadline", label: "마감 임박 순" },
];

/**
 * 추천 순 = 서버 「추천순」과 같은 규칙(`sortItems` "rec") — 판정 → 오늘 마감은 맨 아래 → 단계(무상 → 자부담 → 융자 →
 *  걸림돌 → 확인 필요) → 확인할 것이 적은 순 → 마감 가까운 순(상시 뒤) → 점수(NO.585 4·5절).
 * 마감 임박 순 = 남은 날(dDay)이 적은 것부터, 상시·모름·마감됨은 뒤(서버 「마감 빠른 순」과 같은 규칙).
 * 원래 배열은 건드리지 않고, 같은 값은 받은 차례를 지킨다.
 */
export function sortOneList(items: readonly FundingItem[], sort: OneListSort): FundingItem[] {
  return sortItems([...items], sort === "deadline" ? "dead" : "rec");
}

// ── 쪽 넘김 ─────────────────────────────────────────────────────────────
/** 전체 쪽 수 — 0건이어도 1쪽이다. */
export function pageCountOf(total: number, size: number = RESULT_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

/** 1부터 세는 쪽의 줄들. 쪽 번호가 범위를 넘으면 가까운 쪽으로 맞춘다. */
export function pageSlice<T>(items: readonly T[], page: number, size: number = RESULT_PAGE_SIZE): T[] {
  const p = Math.min(Math.max(1, page), pageCountOf(items.length, size));
  return items.slice((p - 1) * size, p * size);
}

// ── 줄 글자 ─────────────────────────────────────────────────────────────
export type KindTag = "공고" | "상시" | "은행 상품";

/** 종류 이름표 — 은행 갈래의 상품은 「은행 상품」, 상시 접수(상품 포함)는 「상시」, 나머지는 「공고」. */
export function kindTagOf(it: FundingItem): KindTag {
  if (it.kind === "product" && it.group === "bank") return "은행 상품";
  if (it.deadline.kind === "always" || it.kind === "product") return "상시";
  return "공고";
}

/** 출처 이름표 — 명부에 없는 값은 그대로 보인다(지어내지 않는다). */
export function sourceNameOf(it: FundingItem): string {
  return ANNOUNCEMENT_SOURCE_LABELS[it.source] ?? it.source;
}

/** 갈래 이름표 — 종류를 못 가른 줄은 갈래 이름을 쓰지 않는다(서랍과 같은 규칙). */
export function groupTagOf(it: FundingItem): { label: string; tone?: FundingGroupTone } {
  if (it.unclassified) return { label: "종류 미확인" };
  const meta = FUNDING_GROUP_META[it.group];
  return { label: meta.name, tone: meta.tone };
}

/** 날짜 마감의 D-day 글자. 날짜 마감이 아니거나 이미 지났으면 null. 7일 안(오늘 포함)이면 빨강. 오늘이면 「오늘 마감」(NO.585 2절). */
export function ddayBadgeOf(it: FundingItem): { text: string; hot: boolean } | null {
  const d = it.deadline;
  if (d.kind !== "date" || d.dDay === null || d.dDay < 0) return null;
  return { text: d.dDay === 0 ? "오늘 마감" : `D-${d.dDay}`, hot: d.dDay <= HOT_DAYS };
}

/**
 * 단계 이름표(NO.585 4절 「줄마다 단계 라벨」) — 1~4단계만. 5단계(확인 필요)는 판정 알약과 같은 말이라 따로 달지 않고,
 * 단계가 없는 옛 응답에도 달지 않는다.
 */
export function stepTagOf(it: FundingItem): string | null {
  if (it.step == null || it.step === 5) return null;
  return it.stepLabel?.trim() || null;
}

export interface ReviewNote {
  kind: "copay" | "obstacle" | "check";
  text: string;
}

/** 확인할 것을 줄에 몇 개까지 보이나 — 나머지는 「외 N개」, 전부는 펼친 상세에서 본다. */
const TO_CHECK_SHOWN = 3;

/**
 * 줄 아래 짧은 판정 메모 — 자부담(무상 지원금) · 걸림돌 · 확인할 것(NO.585 4·5절). 서버가 실어 준 칸만 쓰고 지어내지 않는다.
 * 확인할 것은 확인 필요 줄에만 단다(맞음은 남은 확인이 없다).
 */
export function reviewNotesOf(it: FundingItem): ReviewNote[] {
  const notes: ReviewNote[] = [];
  const copay = it.copayText?.trim();
  if (copay) notes.push({ kind: "copay", text: copay });
  const obstacles = (it.obstacles ?? []).filter((o) => o.trim());
  if (obstacles.length > 0) notes.push({ kind: "obstacle", text: `걸림돌: ${obstacles.join(" · ")}` });
  // 저장된 뭉뚱그린 글 둘은 같은 말로 바뀌므로 바꾼 뒤에 겹친 것을 뺀다.
  const checks = it.fitVerdict === "unverified" ? [...new Set((it.toCheck ?? []).filter((c) => c.trim()).map(plainCheckText))] : [];
  if (checks.length > 0) {
    const rest = checks.length - TO_CHECK_SHOWN;
    notes.push({
      kind: "check",
      text: `확인할 것: ${checks.slice(0, TO_CHECK_SHOWN).join(" · ")}${rest > 0 ? ` 외 ${rest}개` : ""}`,
    });
  }
  return notes;
}

/** 기간 글자 — 상시는 「상시」, 그 밖에는 공고 원문 기간. 원문이 없으면 종류에 맞는 말. */
export function periodTextOf(it: FundingItem): string {
  const d = it.deadline;
  if (d.kind === "always") return "상시";
  const text = d.text?.trim();
  if (text) return text;
  if (d.kind === "date" && d.date) return `${d.date} 마감`;
  if (d.kind === "closed") return "마감됨";
  if (d.kind === "budget") return "예산 소진 시 마감";
  if (d.kind === "upcoming") return "접수 예정";
  return "기간 미기재";
}

const MONEY_MAX_CHARS = 24;

/** 금액(없으면 이자) 글자의 앞부분 — 줄이 길어지지 않게 자른다. 둘 다 없으면 빈 글자. */
export function moneyHintOf(it: FundingItem): string {
  const text = it.amountText?.trim() || it.rateText?.trim() || "";
  const chars = Array.from(text);
  return chars.length > MONEY_MAX_CHARS ? `${chars.slice(0, MONEY_MAX_CHARS).join("")}…` : text;
}

/** 아랫줄 「기관 · 기간 또는 상시 · 금액/이자 앞부분」 — 빈 칸은 건너뛴다. */
export function lineTextOf(it: FundingItem): string {
  return [it.agency?.trim(), periodTextOf(it), moneyHintOf(it)].filter(Boolean).join(" · ");
}

// ── 모름 칸 안내 ────────────────────────────────────────────────────────
/**
 * 목록 위 한 줄 — 확인 필요가 1건 이상이고 프로필에 비어 있는 칸이 있을 때만.
 * 숫자는 지금 자료로 셀 수 있는 것(확인 필요 건수·모름 칸 수)만 쓴다 — 「채우면 N건이 판정돼요」 같은 숫자는 셀 근거가 없어 쓰지 않는다.
 */
export function unknownNoticeOf(opts: { unverifiedCount: number; unknownFieldCount: number | null }): string | null {
  const { unverifiedCount, unknownFieldCount } = opts;
  if (unverifiedCount < 1 || unknownFieldCount === null || unknownFieldCount < 1) return null;
  return `모르는 ${unknownFieldCount}칸 때문에 ${unverifiedCount.toLocaleString("ko-KR")}건이 「확인 필요」입니다.`;
}

/** 모르는 칸을 못 정한 까닭 — 서버(ERP)가 판정 풀이에서 옮겨 준다. */
export type UnknownFieldReason = "empty" | "unreadable" | "conflict";

/**
 * 모르는 칸 하나 (NO.627) — 이름은 지도 응답 `profileGaps` 글자 그대로, 까닭·칸은 앱이 아는 만큼만.
 * `fieldKey` 는 이름을 누르면 옮겨 갈 기업상태표 칸 — 없으면 이름을 누를 수 없다.
 */
export interface UnknownField {
  label: string;
  reason?: UnknownFieldReason;
  fieldKey?: string;
}

const UNKNOWN_REASON_TEXT: Record<UnknownFieldReason, string> = {
  empty: "비어 있음",
  unreadable: "적힌 글을 못 읽음",
  conflict: "적힌 값이 서로 다름",
};

/** 까닭의 사람 말 — 모르는 까닭이면 undefined(괄호를 안 붙인다). */
export function unknownReasonTextOf(reason: unknown): string | undefined {
  return typeof reason === "string" && Object.prototype.hasOwnProperty.call(UNKNOWN_REASON_TEXT, reason)
    ? UNKNOWN_REASON_TEXT[reason as UnknownFieldReason]
    : undefined;
}

/**
 * 목록 위 「모르는 칸: 이름(까닭) · … — 채우면 맞춰 볼 수 있는 공고가 늘어납니다」에 그릴 칸들 — 확인 필요가 1건 이상이고
 * 모르는 칸이 있을 때만. 칸 목록이 없으면(옛 통로·다른 화면) null 이고, 그때는 수만 세는 `unknownNoticeOf` 를 쓴다.
 */
export function unknownNoticeFieldsOf(opts: {
  unverifiedCount: number;
  unknownFields: readonly UnknownField[] | null | undefined;
}): readonly UnknownField[] | null {
  const { unverifiedCount, unknownFields } = opts;
  if (unverifiedCount < 1 || !unknownFields || unknownFields.length < 1) return null;
  return unknownFields;
}

// ── 상태 바뀜 ───────────────────────────────────────────────────────────
export interface OneListState {
  /** 아직 안 골랐으면 null — 그때는 기본 탭(`defaultVerdictTab`)을 쓴다. */
  tab: ListTab | null;
  chip: ChipKey;
  sort: OneListSort;
  /** 1부터 센다. */
  page: number;
  /**
   * 고른(펼친) 줄의 id. 두 칸 모양(split)은 비었거나 지금 목록에 없으면 목록 첫 항목을 고른 것으로 본다.
   * 한 열 모양(inline)은 그렇게 보지 않는다 — 비었으면 아무 줄도 안 펼친 것이다(`oneListViewOf` 의 `autoSelect`).
   */
  selectedId: string;
}

export type OneListAction =
  /** 탭을 옮긴다 — 칩은 「전체」로, 쪽은 1쪽으로. */
  | { type: "tab"; tab: ListTab }
  /** 처음 받은 자료로 기본 탭을 못 박는다 — 이후 찾기로 숫자가 바뀌어도 탭이 저절로 움직이지 않게. */
  | { type: "pinTab"; tab: ListTab }
  | { type: "chip"; chip: ChipKey }
  | { type: "sort"; sort: OneListSort }
  /** 찾기어가 바뀌었다 — 1쪽으로. */
  | { type: "query" }
  | { type: "page"; page: number }
  | { type: "select"; id: string };

export const INITIAL_ONE_LIST_STATE: OneListState = { tab: null, chip: "all", sort: "rec", page: 1, selectedId: "" };

export function oneListReducer(state: OneListState, action: OneListAction): OneListState {
  switch (action.type) {
    case "tab":
      return { ...state, tab: action.tab, chip: "all", page: 1, selectedId: "" };
    case "pinTab":
      return state.tab === null ? { ...state, tab: action.tab } : state;
    case "chip":
      return { ...state, chip: action.chip, page: 1, selectedId: "" };
    case "sort":
      return { ...state, sort: action.sort, page: 1, selectedId: "" };
    case "query":
      return { ...state, page: 1, selectedId: "" };
    case "page":
      return { ...state, page: Math.max(1, action.page), selectedId: "" };
    case "select":
      return { ...state, selectedId: action.id };
    default:
      return state;
  }
}

/**
 * 한 열 모양(inline)의 줄 누름 — 이미 펼친 줄을 다시 누르면 접는다(고른 줄이 없는 상태 = 빈 id).
 * 두 칸 모양은 이 규칙을 안 쓴다(고른 줄을 다시 눌러도 그대로 고른 채다).
 */
export function toggleSelectedId(selectedId: string, clickedId: string): string {
  return selectedId === clickedId ? "" : clickedId;
}

// ── 화면 모델 ───────────────────────────────────────────────────────────
export interface OneListView {
  /** 지금 보이는 탭(안 골랐으면 기본 탭). */
  tab: ListTab;
  /** 찾기 결과 기준 탭별 건수. */
  counts: Record<ListTab, number>;
  chips: ChipInfo[];
  /** 지금 칩(0건 칩이 골라져 있으면 「전체」로 본다). */
  chip: ChipKey;
  /** 탭·칩·정렬을 거친 전체(쪽 자르기 전). */
  list: FundingItem[];
  /** 맞춘 쪽 번호(1부터)와 전체 쪽 수. */
  page: number;
  pageCount: number;
  pageItems: FundingItem[];
  /** 고른 줄 — 두 칸 모양은 없으면 쪽의 첫 항목(목록이 비면 null), 한 열 모양은 안 골랐으면 null. */
  selected: FundingItem | null;
  /** 지금 탭이 0건일 때 다른 탭에 찾은 건수(0건 탭은 뺀다). */
  otherTabs: Array<{ tab: ListTab; label: string; count: number }>;
  /** 지금 탭·칩의 실제 개수보다 받은 줄이 적으면 { 받은 수, 실제 수 } — 「앞쪽 N건만 불러왔어요」 안내. */
  cut: { loaded: number; total: number } | null;
}

/**
 * 받은 배열 + 상태 + 서버에 물은 찾기어 → 그릴 모양. 순수 함수.
 * `server` 가 있으면 탭·칩 숫자는 받은 줄 수와 서버가 자르기 전에 센 수 중 큰 쪽이다(`serverVerdictCountsOf`).
 * 안 맞음(excluded) 줄은 받은 배열에 섞여 있어도 먼저 버린다 — 어느 탭·숫자·칩에도 들어가지 않는다.
 * `opts.autoSelect` 가 false 면(한 열 모양) 고른 줄이 없을 때 첫 줄을 대신 고르지 않는다 — 아무 줄도 안 펼친 상태.
 */
export function oneListViewOf(
  items: FundingItem[],
  state: OneListState,
  askedQuery = "",
  server: ServerVerdictCounts | null = null,
  opts: { autoSelect?: boolean } = {},
): OneListView {
  const searched = searchItems(
    items.filter((it) => it.fitVerdict !== "excluded"),
    askedQuery,
  );
  const loadedCounts = verdictCountsOf(searched);
  const counts: Record<ListTab, number> = server
    ? {
        fit: Math.max(loadedCounts.fit, server.tab.fit),
        unverified: Math.max(loadedCounts.unverified, server.tab.unverified),
      }
    : loadedCounts;
  const tab = state.tab ?? defaultVerdictTab(counts);
  const tabItems = searched.filter((it) => verdictTabOf(it) === tab);
  const chips = chipsOf(tabItems).map((c) => {
    if (!server) return c;
    const real = c.key === "all" ? counts[tab] : server.byGroup[c.key][tab];
    return { ...c, count: Math.max(c.count, real) };
  });
  const chip: ChipKey = chips.some((c) => c.key === state.chip && (c.key === "all" || c.count > 0)) ? state.chip : "all";
  const list = sortOneList(filterByChip(tabItems, chip), state.sort);
  const pageCount = pageCountOf(list.length);
  const page = Math.min(Math.max(1, state.page), pageCount);
  const pageItems = pageSlice(list, page);
  const picked = list.find((it) => it.id === state.selectedId) ?? null;
  const selected = picked ?? (opts.autoSelect === false ? null : pageItems[0] ?? null);
  const otherTabs =
    tabItems.length === 0
      ? VERDICT_TABS.filter((t) => t.key !== tab && counts[t.key] > 0).map((t) => ({
          tab: t.key, label: TAB_LABEL[t.key], count: counts[t.key],
        }))
      : [];
  const chipTotal = chips.find((c) => c.key === chip)?.count ?? list.length;
  const cut = list.length < chipTotal ? { loaded: list.length, total: chipTotal } : null;
  return { tab, counts, chips, chip, list, page, pageCount, pageItems, selected, otherTabs, cut };
}

/**
 * 찾기가 받아 둔 줄만 거르는 자리(`searchReachesAll=false`)에서 찾는 중일 때, 찾은 범위 — { 받은 수, 서버 전체 수 }.
 * 찾기 중엔 서버 셈이 없어(`serverCountsForQuery` → null) `cut` 안내가 사라지므로, 「받은 줄 안에서만 찾았다」를
 * 따로 알린다(재리뷰 10/8 P2). `server` 는 찾기어 없이 받은 답의 셈(`serverVerdictCountsOf`)이다.
 * 찾기어가 없거나, 서버 셈이 없거나, 다 받았으면 null. 안 맞음 줄은 어느 쪽 수에도 넣지 않는다.
 */
export function localSearchScopeOf(
  items: FundingItem[],
  server: ServerVerdictCounts | null,
  askedQuery: string,
): { loaded: number; total: number } | null {
  if (!server || !normalizeQuery(askedQuery)) return null;
  const loaded = items.filter((it) => it.fitVerdict !== "excluded").length;
  const total = server.tab.fit + server.tab.unverified;
  return loaded < total ? { loaded, total } : null;
}

/** `localSearchScopeOf` 의 안내 한 줄. */
export function localSearchNoticeOf(scope: { loaded: number; total: number }): string {
  return `전체 ${scope.total.toLocaleString("ko-KR")}건 중 추천 순 앞쪽 ${scope.loaded.toLocaleString("ko-KR")}건 안에서만 찾았어요`;
}

/**
 * 받은 줄이 실제보다 적을 때의 안내 한 줄.
 * `searchReachesAll` 이 false 면(찾기가 서버에 다시 묻지 않고 받아 둔 줄만 거르는 자리) 「나머지도 찾아져요」를 말하지 않는다.
 */
export function cutNoticeOf(cut: { loaded: number; total: number }, searchReachesAll = true): string {
  const head = `${cut.total.toLocaleString("ko-KR")}건 중 추천 순 앞쪽 ${cut.loaded.toLocaleString("ko-KR")}건만 불러왔어요`;
  return searchReachesAll ? `${head} · 공고 이름으로 찾으면 나머지도 찾아져요` : head;
}
