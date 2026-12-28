"use client";

// 「컨설팅 진행 관리」의 머리(범위 · 강사 질문함 · 탭)와 도구 줄, 걸린 거르기 알약. 모든 탭이 같은 틀을 쓴다.
// 화면 이름은 두 앱의 위 띠가 적는다.
import { useMemo, useRef, useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { SUPPORT_TYPE_CATEGORY, SUPPORT_TYPE_LABEL, type SupportType } from "../../engine/support-type";
import type { KpiPeriod } from "../../serve/consulting-kpi/types";
import CustomSelect from "../CustomSelect";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass } from "../policy-deadline/classes";
import type { DeadlineFeatures } from "../policy-deadline/endpoints";
import { CompanyFilters } from "./CompanyTab";
import { workSheet } from "./head/sheet";
import { CALENDAR_KINDS } from "./MonthGrid";
import { policyKinds } from "./policy-kinds";
import type { WorkView, WorkViewer } from "./screen-types";
import { Tag } from "./WorkBits";
import { calendarRows, kindCounts } from "./work-calendar";
import { longDay } from "./work-format";
import { companyRows, policyRows, tabCounts, todayGroups, waitingRooms } from "./work-rows";
import { SIGNAL_LEVELS, type WorkSignals } from "./work-signals";
import type { WorkState, WorkTab } from "./work-state";

const TAB_LABEL: Record<WorkTab, string> = {
  today: "오늘 할 일",
  company: "고객사",
  policy: "정책",
  calendar: "캘린더",
  rooms: "팀채팅방",
  owner: "성과",
};
const PERIODS: { value: KpiPeriod; label: string }[] = [
  { value: "30d", label: "최근 30일" },
  { value: "90d", label: "최근 90일" },
  { value: "quarter", label: "이번 분기" },
  { value: "all", label: "누적" },
];
const INPUT = cn(
  "min-w-0 rounded-wedly-input border border-wedly-bd bg-white px-3 py-1.5 text-wedly-sub text-wedly-t1",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent max-[861px]:min-h-10 max-[861px]:text-base",
);
const SELECT = "rounded-[var(--radius-wedly-input)] py-1 text-wedly-sub max-[861px]:min-h-10 max-[861px]:text-base";

interface Pill {
  name: string;
  value: string;
  clear: Partial<WorkState>;
}

function appliedPills(state: WorkState, viewer: WorkViewer, signals: WorkSignals | null | undefined): Pill[] {
  if (state.tab === "owner") return [];
  const pills: Pill[] = [];
  const add = (name: string, value: string, clear: Partial<WorkState>) => pills.push({ name, value, clear });
  const q = state.q.trim();
  if (q) add("찾는 말", q, { q: "" });
  if (viewer.manager && state.owner) add("담당자", state.owner === viewer.name ? "나" : state.owner, { owner: "" });
  if (state.tab === "company" && signals) {
    const { quick, signal, workType } = state;
    if (quick) add("빠른 거르기", signals.quicks.find((item) => item.value === quick)?.label ?? quick, { quick: null });
    if (signal) add("신호", SIGNAL_LEVELS.find((item) => item.value === signal)!.label, { signal: null });
    if (workType) add("업무 유형", signals.workTypes.find((item) => item.value === workType)?.label ?? workType, { workType: null });
    if (state.closed) add("진행 상태", "완료", { closed: false });
  }
  const kind = state.policyKind;
  if (state.tab === "policy" && kind) {
    add("종류", Object.hasOwn(SUPPORT_TYPE_LABEL, kind) ? SUPPORT_TYPE_LABEL[kind as SupportType] : kind, { policyKind: null });
  }
  if (state.tab === "policy" && state.noReview) add("돌아보기", "아직 안 남긴 건", { noReview: false });
  return pills;
}

/** 「N / M곳」. 셀 수 없는 탭과 할 일을 못 읽었을 때는 null. */
function countText({ index, data, state, signals, today, rooms }: WorkView): string | null {
  if (state.tab === "rooms") {
    // 「답해야 할 팀채팅방」과 같은 곳을 센다.
    const waiting = rooms?.waiting;
    return waiting ? `${waitingRooms(waiting, state).length} / ${waitingRooms(waiting, { owner: "", q: "" }).length}곳` : null;
  }
  if (state.tab === "company") return `${companyRows(index, state, signals).length} / ${data.companies.length}곳`;
  if (state.tab === "policy") {
    const count = (by: WorkState) => policyRows(index, by, today).reduce((sum, group) => sum + group.rows.length, 0);
    return `${count(state)} / ${count({ ...state, q: "", owner: "", policyKind: null, noReview: false })}건`;
  }
  if (state.tab !== "today") return null;
  const count = (by: WorkState) => {
    const groups = todayGroups(index, by, today);
    return groups && groups.late.length + groups.soon.length + groups.today.reduce((sum, group) => sum + group.lines.length, 0);
  };
  const left = count(state);
  return left === null ? null : `${left} / ${count({ ...state, q: "", owner: "" })}건`;
}

function ownerOptions(view: WorkView | null, viewer: WorkViewer, picked: string) {
  const names = new Set<string>(picked ? [picked] : []);
  for (const company of view?.data.companies ?? []) if (company.owner) names.add(company.owner);
  for (const duty of view?.data.duties?.duties ?? []) if (duty.ownerName) names.add(duty.ownerName);
  names.delete(viewer.name);
  return [
    { value: "", label: "전체" },
    { value: viewer.name, label: "내 담당" },
    ...[...names].sort((a, b) => a.localeCompare(b, "ko")).map((name) => ({ value: name, label: name })),
  ];
}

function kindOptions(view: WorkView) {
  const options = policyKinds(view.index, view.state).map((kind) => ({
    value: kind.value,
    label: `${kind.label} ${kind.count}`,
    group: kind.indent || kind.value === SUPPORT_TYPE_CATEGORY ? SUPPORT_TYPE_CATEGORY : undefined,
  }));
  // 선택칸은 묶음이 끝나는 자리를 그리지 못해, 무상지원금 묶음을 맨 뒤에 둔다.
  return [...options.filter((option) => !option.group), ...options.filter((option) => option.group)];
}

function Select({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; group?: string }[];
  onChange: (value: string) => void;
  className: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-wedly-hint text-wedly-t2">{label}</span>
      <CustomSelect aria-label={label} value={value} onChange={onChange} options={options} className={className} controlClassName={SELECT} listFitsContent />
    </div>
  );
}

export interface WorkHeadProps {
  tabs: readonly WorkTab[];
  state: WorkState;
  viewer: WorkViewer;
  today: string;
  wide: boolean;
  go: WorkView["go"];
  notify: WorkView["notify"];
  /** 자료가 오기 전이면 null — 머리 · 탭 · 찾기는 그대로 쓴다. */
  view: WorkView | null;
  /** 볼 권한이 없으면 범위 글 · 질문함 · 도구 줄을 두지 않고 탭도 눌리지 않는다. */
  denied: boolean;
  /** 휴대폰에서 한 건을 연 동안은 도구 줄과 알약을 숨긴다. */
  compact: boolean;
  questions?: { count: number | null; open: () => void };
  onOpenSettings?: () => void;
  saveSheet?: DeadlineFeatures["saveSheet"];
}

export function WorkHead({ tabs, state, viewer, today, wide, go, notify, view, denied, compact, questions, onOpenSettings, saveSheet }: WorkHeadProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const exporting = useRef(false);
  const left = useMemo(() => (view ? tabCounts(view.index, view.state, view.today, view.signals).today : null), [view]);

  const scope = !viewer.manager || state.owner === viewer.name ? "내 담당" : state.owner ? `${state.owner} 담당` : "전체";
  const who = [viewer.name, viewer.manager && "대표·팀장"].filter(Boolean).join(" · ");
  const signals = view?.signals;
  const pills = appliedPills(state, viewer, signals);
  const count = view && pills.length > 0 ? countText(view) : null;
  const folded = signals ? [state.quick, state.workType, state.closed].filter(Boolean).length : 0;
  const listTab = state.tab === "company" || state.tab === "policy";
  // 할 일을 못 읽으면 건수를 셀 수 없으므로 종류 알약을 두지 않는다.
  const calendar = view && state.tab === "calendar" ? calendarRows(view.index, { ...view.state, calendarKind: null }, view.today) : null;
  const calendarCounts = calendar && kindCounts(calendar);

  // 탭을 옮기면 담당 · 찾는 말은 그대로 두고 고른 줄만 푼다.
  const pickTab = (tab: WorkTab) => {
    setFiltersOpen(false);
    go({ tab, dutyId: null, company: null, bucket: null, day: null, when: null, noReview: false });
  };
  const download = async () => {
    if (!view || !saveSheet || exporting.current) return;
    exporting.current = true;
    try {
      await saveSheet(workSheet(view));
    } catch {
      notify({ text: "엑셀 파일을 만들지 못했습니다.", tone: "error" });
    } finally {
      exporting.current = false;
    }
  };

  return (
    <header className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-wedly-bd bg-white px-5 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-[861px]:flex-1">
          {!denied && <p className="break-keep text-wedly-hint text-wedly-t2">{`${scope} · ${longDay(today)} 기준`}</p>}
          {questions && !denied && (
            <button type="button" onClick={questions.open} className={buttonClass("secondary", "sm", cn(TOUCH, "gap-1.5"))}>
              강사 질문함 {questions.count !== null && <Tag tone="blue">{questions.count}</Tag>}
            </button>
          )}
        </div>
        {/* 휴대폰에서는 이름이 윗줄 오른쪽에, 탭이 그 아래 한 줄에 온다. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-[861px]:contents">
          <div role="tablist" aria-label="컨설팅 진행 관리" className="flex flex-wrap gap-1.5 max-[861px]:order-2 max-[861px]:grid max-[861px]:w-full max-[861px]:grid-cols-3">
            {tabs.map((tab) => {
              const selected = !denied && tab === state.tab;
              const badge = !denied && tab === "today" && left ? left : null;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-current={selected ? "page" : undefined}
                  aria-label={badge ? `${TAB_LABEL[tab]} ${badge}건` : undefined}
                  disabled={denied}
                  onClick={() => pickTab(tab)}
                  className={cn(
                    "whitespace-nowrap rounded-wedly-btn border px-4 py-1.5 text-center text-wedly-sub font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent disabled:opacity-50 max-[861px]:px-1",
                    selected ? "border-wedly-navy bg-wedly-navy text-white" : "border-wedly-bd bg-white text-wedly-navy",
                    TOUCH,
                  )}
                >
                  {TAB_LABEL[tab]}
                  {badge && <span aria-hidden="true" className="ml-1.5 text-wedly-tablehead font-medium tabular-nums">{badge}</span>}
                </button>
              );
            })}
          </div>
          {!denied && who && <p className="whitespace-nowrap text-wedly-sub text-wedly-t2 max-[861px]:order-1 max-[861px]:text-wedly-tablehead">{who}</p>}
        </div>
      </div>

      {/* 「오늘 할 일」은 차례대로 하는 화면이라 찾기 · 거르기 줄을 두지 않는다. */}
      {!denied && !compact && state.tab !== "today" && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 max-[861px]:w-full">
            {state.tab === "owner" ? (
              <Select label="기간" value={state.period} options={PERIODS} onChange={(value) => go({ period: value as KpiPeriod })} className="w-32" />
            ) : (
              <>
                <input
                  type="text"
                  aria-label="찾기"
                  placeholder="고객사나 정책 이름으로 찾기"
                  value={state.q}
                  onChange={(event) => go({ q: event.target.value, dutyId: null })}
                  className={cn(INPUT, "w-64 max-[861px]:w-full")}
                />
                {viewer.manager && (
                  <Select
                    label="담당자"
                    value={state.owner}
                    options={ownerOptions(view, viewer, state.owner)}
                    onChange={(value) => go({ owner: value, dutyId: null })}
                    className="w-36"
                  />
                )}
              </>
            )}
            {calendarCounts && (
              <div role="group" aria-label="종류" className="flex flex-wrap gap-1.5">
                {(["all", "deadline", "call", "due"] as const).map((value) => {
                  const on = (state.calendarKind ?? "all") === value;
                  const kind = value === "all" ? null : CALENDAR_KINDS[value];
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => go({ calendarKind: value === "all" ? null : value })}
                      className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-full border bg-white px-3 py-1.5 text-wedly-sub focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH} ${
                        on ? "border-wedly-accent font-semibold text-wedly-accent-ink ring-1 ring-wedly-accent" : "border-wedly-bd text-wedly-t2"
                      }`}
                    >
                      {kind && <kind.Icon aria-hidden className="size-3" />}
                      {kind ? kind.name : "전체"} <span className="tabular-nums">{calendarCounts[value].toLocaleString("ko-KR")}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {state.tab === "policy" && view && (
              <Select
                label="종류"
                value={state.policyKind ?? ""}
                options={kindOptions(view)}
                onChange={(value) => go({ policyKind: value || null })}
                className="w-48"
              />
            )}
            {state.tab === "company" && signals && !signals.quickOnly && (
              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls="filters"
                onClick={() => setFiltersOpen(!filtersOpen)}
                className={buttonClass("secondary", "sm", TOUCH)}
              >
                {folded ? `거르기 ${folded}` : "거르기"}
              </button>
            )}
            {count && <span className="text-wedly-sub tabular-nums text-wedly-t2">{count}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {saveSheet && wide && view && listTab && (
              <button type="button" onClick={download} className={buttonClass("secondary", "sm", TOUCH)}>
                엑셀 내려받기
              </button>
            )}
            {onOpenSettings && viewer.manager && wide && (
              <button type="button" onClick={onOpenSettings} className={buttonClass("secondary", "sm", TOUCH)}>
                설정
              </button>
            )}
          </div>
        </div>
      )}

      {!denied && !compact && filtersOpen && state.tab === "company" && view && signals && !signals.quickOnly && (
        <div id="filters" className="rounded-wedly-card border border-wedly-bd bg-white p-4">
          <CompanyFilters view={view} />
        </div>
      )}

      {!denied && !compact && state.tab !== "today" && pills.length > 0 && (
        <div role="group" aria-label="걸린 거르기" className="flex flex-wrap items-center gap-2">
          {pills.map((pill) => (
            <button
              key={pill.name}
              type="button"
              aria-label={`${pill.name}: ${pill.value} 지우기`}
              onClick={() => go(pill.clear)}
              className={buttonClass("secondary", "sm", cn(TOUCH, "gap-1 rounded-full"))}
            >
              {`${pill.name}: ${pill.value}`}
              <span aria-hidden="true">×</span>
            </button>
          ))}
          {pills.length > 1 && (
            <button
              type="button"
              onClick={() => go(pills.reduce<Partial<WorkState>>((all, pill) => ({ ...all, ...pill.clear }), { noReview: false }))}
              className={cn("px-1 text-wedly-sub text-wedly-accent-ink underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent", TOUCH)}
            >
              조건 지우기
            </button>
          )}
        </div>
      )}
    </header>
  );
}
