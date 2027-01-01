// 「컨설팅 진행 관리」 화면의 「주소 ↔ 화면 상태」 — 화면 부품과 따로 둬서 글자만으로 시험한다.
//   ?tab= &when= &company= &bucket= &filter=no-review &cases=open &kind= &day= &side=
// 고른 담당 이름과 찾는 말은 개인정보라 주소에 적지도 읽지도 않는다 — 주소는 방문 기록과 접속 기록에 남는다.
// 기본값은 주소에서 뺀다. 이 화면이 모르는 다른 값(앱이 붙인 것)은 그대로 둔다.
import { isValidDate } from "../../customer-outcome/judgment";
import type { KpiPeriod } from "../../serve/consulting-kpi/types";
import type { WorkSide } from "../../serve/policy-work/side";

export type WorkTab = "today" | "company" | "policy" | "calendar" | "rooms" | "owner";
export type DutyWhen = "late" | "today" | "soon" | "later";
export type CalendarKind = "deadline" | "call" | "due";
/** 정책 한 건을 볼 때의 다섯 칸 — 맞는 곳 · 안내함 · 신청하기로 함 · 신청함 · 결과 나옴. */
export type ReachKey = "all" | "told" | "yes" | "sent" | "result";
export type SignalLevel = "ok" | "check" | "risk";

export interface WorkState {
  tab: WorkTab;
  /** 고른 담당 이름. 빈 글자면 볼 수 있는 전부. */
  owner: string;
  q: string;
  /** 「오늘 할 일」에서 바로 보일 묶음. */
  when: DutyWhen | null;
  company: string | null;
  bucket: string | null;
  /** 「정책」 탭 거르기: 돌아보기가 비어 있는 끝난 건만. */
  noReview: boolean;
  /** 「사례 더 보기」로 들어온 길 — 그 정책의 노하우를 사례까지 펼친 채 연다. 새 탭에서도 열리게 주소에 적는다. */
  openCases: boolean;
  calendarKind: CalendarKind | null;
  /** 달력에서 고른 날(YYYY-MM-DD). */
  day: string | null;
  /** 고른 할 일 줄(`DutyLine.id`). 한 고객에 할 일이 여럿일 수 있어 고객 열쇠만으로는 못 고른다. 주소에는 적지 않는다. */
  dutyId: string | null;
  /** 아래는 주소에 적지 않는 거르기. 「정책」 탭 종류: 분야 이름이나 무상지원금의 지원 형태 값. */
  policyKind: string | null;
  reach: ReachKey;
  /** 「고객사」 탭: 신호 · 빠른 거르기 · 업무 유형 · 끝난 고객. */
  signal: SignalLevel | null;
  quick: string | null;
  workType: string | null;
  closed: boolean;
  /** 「성과」 탭 기간. */
  period: KpiPeriod;
  /** 컨설턴트 소속. 관리자가 아니면 늘 「전체」다. */
  side: WorkSide;
}

const OWN_KEYS = ["tab", "when", "company", "bucket", "filter", "cases", "kind", "day", "side"] as const;
/** 주소에 남기지 않는다. `duty` 는 다른 화면의 링크가 넘긴 할 일이라 들어올 때 한 번만 읽는다. */
const NEVER_KEYS = ["owner", "q", "duty"] as const;
const WHENS: readonly DutyWhen[] = ["late", "today", "soon", "later"];
const KINDS: readonly CalendarKind[] = ["deadline", "call", "due"];
const SIDES: readonly WorkSide[] = ["wedly", "external", "all"];

const oneOf = <T extends string>(list: readonly T[], value: string | null): T | null =>
  list.find((item) => item === value) ?? null;

/** 주소에 탭이 없을 때 보이는 탭. */
export const defaultWorkTab = (tabs: readonly WorkTab[]): WorkTab => (tabs.includes("today") ? "today" : tabs[0]!);

/** 주소에 소속이 없을 때 보이는 소속. `sides` 는 소속을 고를 수 있는 관리자인가. */
export const defaultWorkSide = (sides: boolean): WorkSide => (sides ? "wedly" : "all");

export function parseWorkSearch(
  search: URLSearchParams,
  opts: { tabs: readonly WorkTab[]; defaultTab: WorkTab; defaultSide: WorkSide },
): WorkState {
  const day = search.get("day");
  // 탭 없이 고객만 적힌 주소는 고객사 탭이던 시절의 링크다.
  const linked: WorkTab = search.get("company") && opts.tabs.includes("company") ? "company" : opts.defaultTab;
  return {
    tab: oneOf(opts.tabs, search.get("tab")) ?? linked,
    owner: "",
    q: "",
    when: oneOf(WHENS, search.get("when")),
    company: search.get("company") || null,
    bucket: search.get("bucket") || null,
    noReview: search.get("filter") === "no-review",
    openCases: search.get("cases") === "open",
    calendarKind: oneOf(KINDS, search.get("kind")),
    day: isValidDate(day) ? day : null,
    dutyId: search.get("duty") || null,
    policyKind: null,
    reach: "all",
    signal: null,
    quick: null,
    workType: null,
    closed: false,
    period: "30d",
    // 기본이 「전체」인 사람(소속을 고를 수 없음)은 주소로도 좁히지 못한다.
    side: opts.defaultSide === "all" ? "all" : (oneOf(SIDES, search.get("side")) ?? opts.defaultSide),
  };
}

/** 화면 상태를 주소의 검색 글자로. 결과는 `?` 로 시작하거나 빈 글자다. */
export function workSearch(state: WorkState, before: URLSearchParams, defaultTab: WorkTab, defaultSide: WorkSide): string {
  const search = new URLSearchParams(before);
  for (const key of [...OWN_KEYS, ...NEVER_KEYS]) search.delete(key);
  // 고객을 적으면서 탭을 빼면 다시 읽을 때 고객사 탭이 되고, 고객사 탭은 기본 탭이 바뀌어도 남아야 한다.
  const keepTab = state.tab !== defaultTab || state.tab === "company" || !!state.company;
  const own: Record<(typeof OWN_KEYS)[number], string | null> = {
    tab: keepTab ? state.tab : null,
    when: state.when,
    company: state.company,
    bucket: state.bucket,
    filter: state.noReview ? "no-review" : null,
    cases: state.openCases ? "open" : null,
    kind: state.calendarKind,
    day: state.day,
    side: state.side === defaultSide ? null : state.side,
  };
  for (const key of OWN_KEYS) {
    const value = own[key];
    if (value) search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
