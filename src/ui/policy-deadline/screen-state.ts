// 정책별 고객사·연락 예정 화면의 「주소 ↔ 화면 상태」 — 화면 컴포넌트와 따로 둬서 글자만으로 시험한다.
//   ?tab=companies|contacts  &view=list|calendar  &bucket=<공고 열쇠>  &scope=mine|all
// 기본값(tab=companies · view=list · scope=mine)은 주소에서 뺀다. scope 는 `scopeToggle` 이 켜졌을 때만 읽고 쓴다.
// 「오늘 안내」 통로(guide)가 있는 앱은 탭이 없으면 오늘 안내다 — `tab=companies` 를 적고, 오늘 탭의 보기는 `view=round|docs|owners` 로 적는다.
// 담당자 이름은 주소에 적지 않는다.
import type { DaysFilter, ScopeFilter, SummaryView } from "../../serve/policy-deadline/types";
import type { ContactsBoardView } from "./ContactsBoard";
import type { SummaryTab } from "./SummaryCards";

export type ScreenTab = SummaryTab | "today";
/** 오늘 안내 탭의 보기 — 오늘 할 곳 · 이번 바퀴 전체 · 담당자별. */
export type GuideView = "today" | "round" | "docs" | "owners";

export interface ScreenState {
  tab: ScreenTab;
  /** 연락 예정 탭의 보기. 정책별 고객사 탭에서는 쓰지 않는다. */
  view: ContactsBoardView;
  /** 정책별 고객사 탭에서 바로 펼칠 공고 열쇠(슬랙 「공고 보기」). 없으면 빈 글자. */
  bucket: string;
  scope: ScopeFilter;
  /** 오늘 안내 탭의 보기. 통로(guide)가 없는 앱은 두지 않는다. */
  guideView?: GuideView;
}

export const DEFAULT_SCREEN_STATE: ScreenState = { tab: "companies", view: "list", bucket: "", scope: "mine" };

/** 주소를 읽기 전의 첫 상태 — 통로가 있으면 오늘 안내. */
export const initialScreenState = (guide: boolean): ScreenState =>
  guide ? { ...DEFAULT_SCREEN_STATE, tab: "today", guideView: "today" } : DEFAULT_SCREEN_STATE;

/**
 * 「정책별 고객사」 탭 첫 화면의 마감 거르기 — 7일(컨설턴트 기본 보기, NO.789). 카드 줄을 누르면 그 카드 기준 마감으로 연다.
 * 「연락 예정 업체」 탭은 이 값을 쓰지 않는다 — 위 카드와 숫자가 맞게 14일(보드 기본값)로 연다.
 */
export const DEFAULT_DAYS: DaysFilter = 7;

const OWN_KEYS = ["tab", "view", "bucket", "scope"] as const;

/**
 * 주소의 검색 글자(`?tab=…`)에서 화면 상태를 읽는다. 모르는 값은 기본값으로 둔다.
 * `tab=deadline` 은 옛 주소(슬랙 「공고 보기」) — 정책별 고객사로 읽는다. `guide` 는 통로가 있는 앱만 넘긴다(`owners` = 담당자별을 볼 수 있는지).
 */
export function parseScreenSearch(search: string, scopeToggle: boolean, guide?: { owners: boolean }): ScreenState {
  const q = new URLSearchParams(search);
  const tabValue = q.get("tab");
  const oldLink = tabValue === "deadline" || (tabValue === null && q.has("bucket"));
  const tab: ScreenTab = tabValue === "contacts" ? "contacts" : !guide || tabValue === "companies" || oldLink ? "companies" : "today";
  const viewValue = q.get("view");
  const view: ContactsBoardView = viewValue === "calendar" ? "calendar" : "list";
  const bucket = tab === "companies" ? q.get("bucket") ?? "" : "";
  const scope: ScopeFilter = scopeToggle && q.get("scope") === "all" ? "all" : "mine";
  if (!guide) return { tab, view, bucket, scope };
  const guideView: GuideView =
    tab !== "today" ? "today" : viewValue === "round" || viewValue === "docs" ? viewValue : viewValue === "owners" && guide.owners ? "owners" : "today";
  return { tab, view, bucket, scope, guideView };
}

/**
 * 화면 상태를 주소의 검색 글자로 만든다. 이 화면이 모르는 다른 값(앱이 붙인 `key` 등)은 그대로 두고,
 * 기본값은 뺀다. 결과는 `?` 로 시작하거나(값이 있을 때) 빈 글자다.
 */
export function screenSearch(state: ScreenState, scopeToggle: boolean, currentSearch = "", guide = false): string {
  const q = new URLSearchParams(currentSearch);
  for (const key of OWN_KEYS) if (key !== "scope" || scopeToggle) q.delete(key);
  if (state.tab === "contacts") {
    q.set("tab", "contacts");
    if (state.view === "calendar") q.set("view", "calendar");
  } else if (state.tab === "today") {
    if (state.guideView && state.guideView !== "today") q.set("view", state.guideView);
  } else {
    if (guide) q.set("tab", "companies");
    if (state.bucket) q.set("bucket", state.bucket);
  }
  if (scopeToggle && state.scope === "all") q.set("scope", "all");
  const text = q.toString();
  return text ? `?${text}` : "";
}

/** 요약 응답이 두 카드와 「오늘 할 일」 줄을 그릴 만큼 다 왔는지 — 덜 온 응답은 못 읽은 것으로 본다. */
export function completeSummary(view: SummaryView | null | undefined): SummaryView | null {
  return view?.buckets && view.contactKinds && view.today ? view : null;
}

/** 설명 한 줄 — 모든 고객사가 보이는지(앱이 정한 범위)에 따라 한 줄이 다르다. 제목은 앱 위 띠가 그린다. */
export function descriptionLine(showConsultant: boolean): string {
  return showConsultant
    ? "정책마다 맞는 고객사를 묶어 보고, 연락할 업체를 맞을 확률 순서로 봅니다. 모든 고객사가 보입니다."
    : "정책마다 맞는 내 담당 고객사를 묶어 보고, 연락할 업체를 맞을 확률 순서로 봅니다.";
}
