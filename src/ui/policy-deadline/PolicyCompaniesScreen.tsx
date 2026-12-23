"use client";

// 정책별 고객사·연락 예정 화면 — ERP 와 컨설턴트 앱이 같은 화면을 쓴다.
// 위에서 아래로: 탭 줄(+ 오른쪽 「보기」「담당」) · 카드 한 장(제목·거르기·목록). 화면 이름(제목)은 앱 위 띠가 그린다.
// 통로에 `guide` 가 있으면 맨 앞에 「오늘 안내할 고객사」 탭(기본)이 생긴다.
// 앱이 넘기는 것: 통로 주소(`endpoints`) · 담당 범위 단추(`scopeToggle`) · 업체 열기(`onOpenCompany`) · 엑셀 저장(`features`).
import { useEffect, useState } from "react";
import type { CheckField } from "../../serve/policy-deadline/tier";
import type { DaysFilter, ScopeFilter, SummaryView } from "../../serve/policy-deadline/types";
import CustomSelect from "../CustomSelect";
import AnnouncementBoard from "./AnnouncementBoard";
import ContactsBoard, { type ContactsBoardView } from "./ContactsBoard";
import { Seg } from "./DeadlineBits";
import TodayGuideBoard from "./TodayGuideBoard";
import { fetchSummary } from "./deadline-api";
import type { DeadlineEndpoints, DeadlineFeatures } from "./endpoints";
import { BOARD_COPY } from "./guide-copy";
import {
  DEFAULT_DAYS,
  completeSummary,
  initialScreenState,
  parseScreenSearch,
  screenSearch,
  type GuideView,
  type ScreenState,
  type ScreenTab,
} from "./screen-state";
import { without, type GuideProgressFail, type GuideSaveFail } from "./useGuideToday";

/** 업체 하나를 가리키는 값 — 업체 열기·업무 현황 보기 연결이 받는다. */
export interface DeadlineCompanyRef {
  customerKey: string;
  companyName: string;
  /** 알림 「업무 현황 보기」에서만 — 방금 만들거나 이은 업무 번호. 앱이 상세를 그 업무 탭으로 열 때 쓴다. */
  trackId?: string;
  /** 「확인할 것」의 업체 항목 이름을 눌렀을 때만 — 상세창에서 열 칸. 앱이 그 칸이 보이게 상세를 연다. */
  field?: CheckField;
}

export interface PolicyCompaniesScreenProps {
  /** 부를 통로 주소 — 모듈 상수 하나로 넘긴다(`DEADLINE_ENDPOINTS` 를 그대로 또는 `export` 를 더해). */
  endpoints: DeadlineEndpoints;
  /** 켜면 「담당: 내 담당·전체」를 그리고 `scope` 를 보낸다(ERP). 꺼진 앱은 서버가 정한 범위로 읽는다. */
  scopeToggle?: boolean;
  /** `scopeToggle` 이 꺼진 앱에서 「담당」 칸·「모든 고객사」 설명을 보일지(컨설턴트 앱 최고 관리자). */
  seesAll?: boolean;
  /** 앱이 가진 기능 — `saveSheet`(엑셀 저장)가 없으면 「엑셀 내려받기」를 그리지 않는다. */
  features?: DeadlineFeatures;
  /** 업체명을 누르면 그 업체를 연다. 없으면 업체명은 글자다. */
  onOpenCompany?: (row: DeadlineCompanyRef) => void;
  /** 알림 「업무 현황 보기」를 누르면 부른다. 보통 `onOpenCompany` 와 같은 함수 — 둘 중 먼저 있는 쪽을 쓴다. */
  onViewProgress?: (row: DeadlineCompanyRef) => void;
  /** 캘린더의 「오늘」 — 시험에서 날짜를 고정할 때만. */
  now?: Date;
  /** 값이 바뀌면 지금 탭과 요약 카드를 다시 읽는다(업체 상세창에서 저장한 뒤 앱이 올린다). */
  revision?: number;
  /**
   * 두 탭의 펼친 표에 「업무 현황에 추가」 단추를 그린다. 기본 true — 업무 현황(정책 진행)을 만들 권한이 없는 사람에게는 앱이 끈다
   * (눌러도 권한 오류만 난다). 이미 넣은 공고의 「업무 현황에 있음」은 꺼도 그대로 보인다.
   * 끄면 오늘 안내의 통화 결과 저장·서류 표시·맞춤 할 일 만들기도 막는다(같은 권한이라 서버가 거절한다).
   */
  canProgress?: boolean;
}

const TABS: { value: ScreenTab; label: string }[] = [
  { value: "companies", label: "정책별 고객사" },
  { value: "contacts", label: "고객사별 정책" },
];
const GUIDE_TABS: typeof TABS = [{ value: "today", label: "오늘 안내할 고객사" }, ...TABS];

const guideViews = (canOwners: boolean): { value: GuideView; label: string }[] => [
  { value: "today", label: BOARD_COPY.views.today },
  { value: "round", label: BOARD_COPY.views.round },
  { value: "docs", label: BOARD_COPY.views.docs },
  ...(canOwners ? [{ value: "owners" as const, label: BOARD_COPY.views.owners }] : []),
];

const VIEW_OPTIONS: { value: ContactsBoardView; label: string }[] = [
  { value: "list", label: "목록" },
  { value: "calendar", label: "캘린더" },
];

const SCOPE_OPTIONS: { value: ScopeFilter; label: string }[] = [
  { value: "mine", label: "내 담당" },
  { value: "all", label: "전체" },
];

const TAB_ID = (value: ScreenTab) => `pdl-tab-${value}`;
const PANEL_ID = "pdl-panel";

export default function PolicyCompaniesScreen({
  endpoints,
  scopeToggle = false,
  seesAll = false,
  features,
  onOpenCompany,
  onViewProgress,
  now,
  revision = 0,
  canProgress = true,
}: PolicyCompaniesScreenProps) {
  const guide = Boolean(endpoints.guide);
  const canOwners = scopeToggle || seesAll;
  const [state, setState] = useState<ScreenState>(() => initialScreenState(guide));
  // 고른 담당자 — 개인정보라 주소에 적지 않고 화면에만 둔다.
  const [owner, setOwner] = useState("");
  const [owners, setOwners] = useState<string[]>([]);
  // 통화 결과는 저장됐는데 업무 현황에 못 넣은 업체 — 탭을 옮겨도 남게 여기 둔다.
  const [progressFails, setProgressFails] = useState<GuideProgressFail[]>([]);
  // 저장하지 못한 통화 결과 — 저장하는 사이 탭을 옮겨도 알림이 남게 여기 둔다.
  const [saveFails, setSaveFails] = useState<Record<string, GuideSaveFail>>({});
  // 주소를 읽어 상태에 옮긴 뒤에 요약과 두 목록을 부른다 — 기본 값으로 먼저 불렀다 끊으면 서버가 그 요약을 끝까지 센다.
  const [urlApplied, setUrlApplied] = useState(false);
  const [days, setDays] = useState<DaysFilter>(DEFAULT_DAYS);
  const [kind, setKind] = useState("");
  const [summary, setSummary] = useState<SummaryView | null>(null);
  const [summaryTick, setSummaryTick] = useState(0);
  // 주소 객체가 그리는 자리에서 새로 만들어져도 다시 읽지 않도록 읽기 주소 글자만 효과 값으로 쓴다.
  const readUrl = endpoints.read;
  const scope: ScopeFilter | undefined = scopeToggle ? state.scope : undefined;
  const showConsultant = scopeToggle ? state.scope === "all" : seesAll;
  const onDetail = onOpenCompany ?? onViewProgress;
  const todayTab = state.tab === "today";
  const guideView = state.guideView === "owners" && !canOwners ? "today" : (state.guideView ?? "today");
  const showAll = scopeToggle ? state.scope === "all" : seesAll;
  // 두 보드가 같은 모양으로 부른다 — 값이 없는 칸(업무 번호·칸)은 키를 만들지 않는다.
  const openCompany = onDetail
    ? (customerKey: string, companyName: string, trackId?: string, field?: CheckField) =>
        onDetail({ customerKey, companyName, ...(trackId ? { trackId } : {}), ...(field ? { field } : {}) })
    : undefined;

  // 처음 한 번 — 주소(?tab=…&view=…&bucket=…&scope=…)를 화면 상태로 옮긴다.
  useEffect(() => {
    const parsed = parseScreenSearch(window.location.search, scopeToggle, guide ? { owners: canOwners } : undefined);
    setState(parsed);
    if (parsed.bucket) setDays("all");
    setUrlApplied(true);
  }, []);

  // 상태가 바뀌면 주소에 맞춘다 — Next 라우터에 묶이지 않게 replaceState 로(뒤로 가기 칸을 늘리지 않는다).
  useEffect(() => {
    if (!urlApplied) return;
    const next = screenSearch(state, scopeToggle, window.location.search, guide);
    if (next !== window.location.search) {
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${next}${window.location.hash}`);
    }
  }, [urlApplied, state, scopeToggle]);

  // 연락 예정 탭의 오늘 연락 현황 — 범위·새로고침(revision)·「업무 현황에 추가」 뒤에 다시 읽는다. 앞 범위로 늦게 온 답은 버린다.
  useEffect(() => {
    if (!urlApplied || todayTab) return;
    const controller = new AbortController();
    fetchSummary(endpoints, scope, controller.signal)
      .then((view) => setSummary(completeSummary(view)))
      .catch(() => {
        if (!controller.signal.aborted) setSummary(null);
      });
    return () => controller.abort();
  }, [urlApplied, todayTab, scope, revision, summaryTick, readUrl]);

  const selectTab = (tab: ScreenTab) => setState((current) => ({ ...current, tab, bucket: "" }));
  const openOwner = (name: string) => {
    if (scopeToggle) setSummary(null);
    setState((current) => ({ ...current, tab: "today", guideView: "today", ...(scopeToggle ? { scope: "all" as const } : {}) }));
    setOwner(name);
  };
  const afterProgress = () => setSummaryTick((value) => value + 1);

  const scopeSeg = scopeToggle && (
    <Seg
      label="담당"
      value={state.scope}
      onChange={(next) => {
        setSummary(null);
        setOwner("");
        setState((current) => ({ ...current, scope: next, bucket: "" }));
      }}
      options={SCOPE_OPTIONS}
    />
  );

  return (
    <div className="group/screen min-w-0">
      {/* 휴대폰에서 고객사 한 곳을 열면 그 고객사만 남긴다 — 돌아가는 단추가 작업판 맨 위에 있다. */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 max-[861px]:group-has-[[data-guide-open]]/screen:hidden">
        <div role="tablist" aria-label="보는 화면" className={`flex gap-2 ${guide ? "flex-wrap max-[861px]:-m-1 max-[861px]:max-w-full max-[861px]:flex-nowrap max-[861px]:overflow-x-auto max-[861px]:p-1" : "flex-wrap"}`}>
          {(guide ? GUIDE_TABS : TABS).map(({ value, label }) => {
            const on = state.tab === value;
            return (
              <button
                key={value}
                id={TAB_ID(value)}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={PANEL_ID}
                onClick={() => selectTab(value)}
                className={`${guide ? "max-[861px]:min-h-10 max-[861px]:px-3 " : ""}whitespace-nowrap rounded-[10px] border px-4 py-1.5 text-wedly-sub font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2 ${on ? "border-wedly-navy bg-wedly-navy text-white" : "border-wedly-bd bg-white text-wedly-navy hover:bg-wedly-bg-gray"}`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2">
          {state.tab === "today" && (
            <Seg
              label={BOARD_COPY.viewsLabel}
              value={guideView}
              onChange={(next) => setState((current) => ({ ...current, guideView: next }))}
              options={guideViews(canOwners)}
            />
          )}
          {state.tab === "contacts" && (
            <Seg label="보기" value={state.view} onChange={(view) => setState((current) => ({ ...current, view }))} options={VIEW_OPTIONS} />
          )}
          {/* 「담당자별」은 늘 모든 담당자를 보이므로 담당을 고르는 단추를 두지 않는다. */}
          {!(state.tab === "today" && guideView === "owners") && scopeSeg}
          {state.tab === "today" && showAll && guideView !== "owners" && owners.length > 1 && (
            <CustomSelect
              aria-label={BOARD_COPY.ownerLabel}
              value={owner}
              onChange={setOwner}
              options={[{ value: "", label: BOARD_COPY.allOwners }, ...owners.map((name) => ({ value: name, label: name }))]}
              className="w-36"
              controlClassName="rounded-lg py-1 text-wedly-sub max-[861px]:min-h-10"
            />
          )}
        </div>
      </div>
      <div id={PANEL_ID} role="tabpanel" aria-labelledby={TAB_ID(state.tab)}>
        {urlApplied && state.tab === "today" && (
          <TodayGuideBoard
            endpoints={endpoints}
            scope={scope}
            view={guideView}
            onViewChange={(next) => setState((current) => ({ ...current, guideView: next }))}
            owner={showAll ? owner : ""}
            onOwners={setOwners}
            onOpenOwner={openOwner}
            onDetail={openCompany}
            revision={revision}
            progressFails={progressFails}
            onProgressFail={(fail) => setProgressFails((list) => [...list.filter((item) => item.customerKey !== fail.customerKey), fail])}
            saveFails={saveFails}
            onSaveFail={(key, fail) => setSaveFails((current) => (fail ? { ...current, [key]: fail } : without(current, key)))}
            canProgress={canProgress}
          />
        )}
        {urlApplied && state.tab === "companies" && (
          <AnnouncementBoard
            scope={scope}
            defaultDays={DEFAULT_DAYS}
            days={days}
            onDaysChange={(next) => {
              setDays(next);
              setState((current) => (current.bucket ? { ...current, bucket: "" } : current));
            }}
            initialBucket={state.bucket || undefined}
            revision={revision}
            onDetail={openCompany}
            onProgressed={afterProgress}
            endpoints={endpoints}
            features={features}
            showConsultant={showConsultant}
            canProgress={canProgress}
          />
        )}
        {urlApplied && state.tab === "contacts" && (
          <ContactsBoard
            scope={scope}
            kind={kind}
            onKindChange={setKind}
            today={summary?.today}
            revision={revision}
            onDetail={openCompany}
            onProgressed={afterProgress}
            endpoints={endpoints}
            view={state.view}
            showConsultant={showConsultant}
            now={now}
            canProgress={canProgress}
          />
        )}
      </div>
    </div>
  );
}
