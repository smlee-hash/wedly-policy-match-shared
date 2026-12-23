"use client";

// 「연락 예정 업체」 탭 — 마감이 다가오는 맞음·확인 필요 공고가 있는 업체를 맞을 확률 순(높음 → 보통 → 낮음)으로 보인다.
// 단계 단추는 화면 안에서만 거르고(다시 읽지 않는다), 순서(맞을 확률 순·마감 순)는 서버가 정해서 바꾸면 다시 읽는다.
// AI 가 공고 자격 조건을 확정하지 못한 「원문 확인 필요」 업체는 목록 끝 접힌 묶음에 둔다. 접은 줄은 고객사 하나와 맞을 확률이 가장 높은 정책 하나만 보인다 — 근거·다음 할 일은 펼친 표에 있다.
// 화면은 카드 한 장이다(BoardCard) — 자주 쓰는 거르기만 늘 보이고 나머지는 「필터 더 보기」에 접는다.
// 목록과 캘린더 두 가지 보기(`view`)가 같은 거르기·같은 자료를 쓴다. 줄(칩)을 열면 그 업체의 공고를 읽고,
// 「업무 현황에 추가」하면 그 공고가 빠진다(「진행 중 포함」이면 「업무 현황에 있음」으로 남는다).
// 「해당 없음」으로 사유를 남기면 그 공고가 해당 없음 묶음으로 내려가고, 되돌리면 제자리로 돌아온다.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Checkbox } from "@wedly/ui-shared/ui";
import { isUnjudgedJudgement, type CheckField, type DeadlineTier } from "../../serve/policy-deadline/tier";
import type {
  CompanyAnnouncementRow,
  ContactCompanyRow,
  ContactsView,
  DaysFilter,
  DismissReason,
  ScopeFilter,
  SortOrder,
  SummaryView,
} from "../../serve/policy-deadline/types";
import { BoardCard, LIST_HEAD } from "./BoardCard";
import { buttonClass, sectionCardClass } from "./classes";
import { CompanyBrief } from "./BriefPanels";
import ContactsCalendar from "./ContactsCalendar";
import { fetchCompanyAnnouncements, fetchContacts, postDismiss, postProgress } from "./deadline-api";
import { TOUCH, DDayBadge, DeadlineToast, KindChip, Seg, SupportBadge, noticeMs, type DeadlineNotice } from "./DeadlineBits";
import { CompanyAnnouncementsPanel, type CompanyState } from "./DeadlineTables";
import { FoldGroup, SortSeg, TierBadge, TierFilter, TodayLine } from "./TierBits";
import { COMMON_COPY, LISTCARD_COPY } from "./guide-copy";
import { dDayInk } from "./guide-view";
import type { DeadlineEndpoints } from "./endpoints";
import {
  FREE_GRANT,
  OTHER_KINDS,
  POLICY_FUND,
  contactPartsBySupport,
  contactRowsFor,
  dDayLabel,
  progressToastText,
  rebuildContactRow,
  visibleLinesOf,
  type ContactListRow,
} from "./deadline-view";
import {
  DEFAULT_TIERS,
  TIER_ORDER,
  amountLabel,
  hiddenHint,
  markProgressed,
  partitionContactRows,
  sortAnnouncementLines,
  unstructuredTitle,
} from "./tier-view";

const DAY_OPTIONS: { value: DaysFilter; label: string }[] = [
  { value: 7, label: "7일" },
  { value: 14, label: "14일" },
  { value: 30, label: "30일" },
];
const KIND_OPTIONS = [
  { value: "", label: "전체" },
  { value: POLICY_FUND, label: POLICY_FUND },
  { value: FREE_GRANT, label: FREE_GRANT },
  { value: OTHER_KINDS, label: "그 밖" },
];

// 넓은 화면 업체 줄 격자 — 고객사 · 맞을 확률이 가장 높은 정책 · 마감 · 맞을 확률 · 다른 정책 · 펼침. 머리 띠가 같은 문자열을 쓴다.
const ROW_GRID_MD = "md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_84px_92px_128px_20px]";

/** 연락 예정 업체의 보기 — 목록 · 캘린더. */
export type ContactsBoardView = "list" | "calendar";

export interface ContactsBoardProps {
  /** 읽을 담당 범위(내 담당·전체). 없으면 서버(앱의 scopeOf)가 정한 범위로 읽는다 — 요청에 싣지도 않는다. */
  scope?: ScopeFilter;
  /** 값이 바뀌면 목록과 펼친 업체의 공고를 처음부터 다시 읽는다(업체 상세창에서 저장한 뒤). */
  revision?: number;
  /** 있으면 바깥이 종류 거르기를 쥔다(위쪽 카드와 함께 도는 화면). 빈 글자 = 전체. 없으면 자체 상태로 돈다. */
  kind?: string;
  /** kind 를 쥔 쪽이 받는다 — 종류 단추가 눌릴 때 부른다. */
  onKindChange?: (kind: string) => void;
  /**
   * 그 업체 상세를 연다 — 「업체 상세 열기」·확인할 것의 업체 항목·「업무 현황 보기」가 부른다. 없으면 이 단추들은 그리지 않는다.
   * 알림 「업무 현황 보기」에서는 방금 만든 업무 번호(`trackId`)도, 확인할 것의 업체 항목 이름에서는 채울 칸(`field`)도 넘긴다.
   */
  onDetail?: (customerKey: string, companyName: string, trackId?: string, field?: CheckField) => void;
  onProgressed?: () => void;
  /** 오늘 연락 현황(요약) — 「필터 더 보기」 안에 한 줄로 보인다. */
  today?: SummaryView["today"];
  /** 부를 주소 — 모듈 상수 하나로 넘긴다. */
  endpoints: DeadlineEndpoints;
  /** 보기 — 목록(기본)·캘린더. 거르기 줄과 읽은 자료는 두 보기가 같다(순서 단추만 목록에서만). */
  view?: ContactsBoardView;
  /** 업체 줄에 「담당」을 보인다. 기본 true — 자기 담당만 보는 화면은 끈다(어차피 전부 자기 업체라서). */
  showConsultant?: boolean;
  /** 캘린더의 「오늘」 — 시험에서 날짜를 고정할 때만 넘긴다. */
  now?: Date;
  /**
   * 펼친 공고 표(목록·캘린더 「고른 업체」)에 「업무 현황에 추가」·「해당 없음」 단추를 그린다. 기본 true — 업무 현황(정책 진행)을 만들 권한이
   * 없는 사람에게는 앱이 끈다(눌러도 권한 오류만 난다). 이미 넣은 공고의 「업무 현황에 있음」·남긴 「해당 없음」 기록은 꺼도 그대로 보인다.
   */
  canProgress?: boolean;
}

/**
 * 보이는 목록이 어느 거르기의 답인지 — 거르기를 바꾼 첫 화면부터 「불러오는 중」이다.
 * 효과 안에서 켜면 그 갱신이 다음 일감으로 밀려, 그 사이 옛 목록이 다 불러온 것처럼(aria-busy=false) 보인다.
 * 순서(sort)도 열쇠에 든다 — 순서를 바꾸면 목록과 펼친 업체를 다시 읽는다. 맞을 확률 단계 거르기는 화면 안에서만 거르므로 열쇠에 넣지 않는다.
 */
export function contactsListKey(
  scope: ScopeFilter | undefined,
  days: DaysFilter,
  includeUnstructured: boolean,
  includeProgress: boolean,
  revision: number,
  sort: SortOrder = "tier",
): string {
  return `${scope ?? "-"}|${days}|${includeUnstructured}|${includeProgress}|${revision}|${sort}`;
}

/**
 * 연락 예정 업체 목록 — 줄마다 고객사와 맞을 확률이 가장 높은 정책 하나를 보이고, 펼치면 그 업체의 공고 표.
 * 「원문 확인 필요」 업체는 끝 접힌 묶음(본 목록이 비면 처음부터 펼침). 카드 껍데기는 BoardCard 가 맡고, 상태는 갖지 않는다.
 */
export function ContactsList({
  main,
  unstructured,
  open,
  tiers,
  includeProgress,
  showConsultant,
  onToggle,
  renderCompany,
}: {
  main: readonly ContactListRow[];
  unstructured: readonly ContactListRow[];
  open: ReadonlySet<string>;
  /** 고른 단계 — 「외 N건」이 펼치면 보이는 수와 같게 센다. */
  tiers: readonly DeadlineTier[];
  includeProgress: boolean;
  showConsultant: boolean;
  onToggle: (customerKey: string) => void;
  /** 펼친 업체의 안쪽(공고 표) — 캘린더 「고른 업체」와 같은 것을 넘긴다. */
  renderCompany: (row: ContactCompanyRow) => ReactNode;
}) {
  const line = ({ row, kinds, best }: ContactListRow) => {
    const isOpen = open.has(row.customerKey);
    const amount = amountLabel(best.amountMaxWon);
    const { count, nearestDDay } = visibleLinesOf(kinds, tiers);
    const others = count - 1;
    return (
      <div key={row.customerKey} className="border-b border-wedly-bd last:border-b-0">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => onToggle(row.customerKey)}
          className={`grid w-full grid-cols-[auto_auto_minmax(0,1fr)_20px] items-center gap-x-4 gap-y-2 break-keep px-4 py-3 text-left transition-colors duration-200 hover:bg-wedly-bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent ${isOpen ? "bg-wedly-bg-page" : "bg-white"} ${ROW_GRID_MD}`}
        >
          <span className="col-span-3 min-w-0 md:col-span-1">
            <span className="block text-wedly-section font-semibold text-wedly-navy">{row.companyName}</span>
            {showConsultant && (
              <span className="mt-0.5 block text-wedly-hint text-wedly-t2">
                담당 {row.consultant || <span className="text-wedly-red-ink">없음</span>}
              </span>
            )}
          </span>
          <span className="col-span-4 min-w-0 md:col-span-1">
            <span className="block text-wedly-sub font-medium text-wedly-t1">{best.title || COMMON_COPY.untitled}</span>
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              {best.supportType ? <SupportBadge type={best.supportType} /> : <KindChip category={best.category} />}
              {amount && <span className="text-wedly-sub text-wedly-t2">{amount}</span>}
            </span>
          </span>
          <span className="flex items-center"><DDayBadge dDay={best.dDay} /></span>
          <span className="flex items-center"><TierBadge tier={best.tier} unstructured={best.unstructured} /></span>
          <span className="min-w-0 text-wedly-sub tabular-nums text-wedly-t2">
            {others > 0 && <span className="block">외 {others}건</span>}
            {others > 0 && nearestDDay !== null && best.dDay !== null && nearestDDay < best.dDay && (
              <span className={`block text-wedly-hint tabular-nums ${nearestDDay <= 7 ? `font-semibold ${dDayInk(nearestDDay)}` : ""}`}>가장 이른 마감 {dDayLabel(nearestDDay)}</span>
            )}
            {includeProgress && row.progressCount > 0 && <span className="block font-semibold text-wedly-green-ink">진행 중 {row.progressCount}</span>}
          </span>
          <ChevronDown
            size={18}
            aria-hidden
            className={`col-start-4 row-start-1 text-wedly-t2 transition-transform duration-150 ease-out motion-reduce:transition-none md:col-start-auto md:row-start-auto ${isOpen ? "rotate-180" : ""}`}
          />
        </button>
        {isOpen && (
          <div className="bg-wedly-bg-page px-3 pb-4 pt-1 md:px-4">
            <div className={sectionCardClass("none", "min-w-0 p-4")}>{renderCompany(row)}</div>
          </div>
        )}
      </div>
    );
  };
  return (
    <>
      {main.length > 0 && (
        <div aria-hidden className={`hidden gap-x-4 md:grid ${LIST_HEAD} ${ROW_GRID_MD}`}>
          <span>고객사</span>
          <span>맞을 확률이 가장 높은 정책</span>
          <span>마감</span>
          <span>맞을 확률</span>
          <span>다른 정책</span>
          <span />
        </div>
      )}
      {main.map(line)}
      {unstructured.length > 0 && (
        <FoldGroup key="unstructured" title={unstructuredTitle(unstructured.length, "고객사")} defaultOpen={main.length === 0}>
          {unstructured.map(line)}
        </FoldGroup>
      )}
    </>
  );
}

export default function ContactsBoard({
  scope,
  revision = 0,
  kind: controlledKind,
  onKindChange,
  onDetail,
  onProgressed,
  endpoints,
  view = "list",
  showConsultant = true,
  today,
  now,
  canProgress = true,
}: ContactsBoardProps) {
  const [days, setDays] = useState<DaysFilter>(14);
  const [ownKind, setOwnKind] = useState("");
  const kind = controlledKind ?? ownKind;
  const setKind = (next: string) => {
    if (controlledKind === undefined) setOwnKind(next);
    onKindChange?.(next);
  };
  // 기본은 서버 CONTACTS_INCLUDE_UNSTRUCTURED_DEFAULT(false)와 같다 — 위쪽 카드 숫자(요약)가 같은 기준으로 센다.
  const [includeUnstructured, setIncludeUnstructured] = useState(false);
  const [includeProgress, setIncludeProgress] = useState(false);
  const [sort, setSort] = useState<SortOrder>("tier");
  // 맞을 확률 단계 거르기 — 화면 안에서만 거른다(목록 열쇠에 넣지 않고 다시 읽지 않는다). 처음은 높음·보통.
  const [tiers, setTiers] = useState<DeadlineTier[]>(() => [...DEFAULT_TIERS]);
  const [data, setData] = useState<ContactsView | null>(null);
  const [error, setError] = useState("");
  const listKey = contactsListKey(scope, days, includeUnstructured, includeProgress, revision, sort);
  const [settledKey, setSettledKey] = useState("");
  const loading = settledKey !== listKey;
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  // 캘린더에서 고른 업체 — 목록의 펼친 줄과 같은 읽기 상태(companies)를 쓴다.
  const [pick, setPick] = useState<string | null>(null);
  const [companies, setCompanies] = useState<Record<string, CompanyState>>({});
  const [busyKey, setBusyKey] = useState("");
  const [notice, setNotice] = useState<DeadlineNotice | null>(null);
  const loaded = useRef<Record<string, CompanyState>>({});
  loaded.current = companies;
  const generation = useRef(0);
  // 주소 객체가 그리는 자리에서 새로 만들어져도 다시 읽지 않도록 읽기 주소 글자만 효과 값으로 쓴다.
  const readUrl = endpoints.read;

  // 거르기가 바뀌면 펼친 업체의 공고도 같은 거르기로 다시 읽는다 — 앞 거르기로 늦게 온 답은 버린다.
  useEffect(() => {
    generation.current += 1;
    setCompanies({});
    const controller = new AbortController();
    fetchContacts(endpoints, { scope, days, includeUnstructured, includeProgress, sort }, controller.signal)
      .then((next) => {
        setData(next);
        setError("");
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(e instanceof Error ? e.message : "연락할 고객사를 불러오지 못했습니다.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setSettledKey(listKey);
      });
    return () => controller.abort();
  }, [scope, days, includeUnstructured, includeProgress, revision, sort, listKey, readUrl]);

  // 종류로 거르면 그 종류 안 가장 좋은 공고로 줄을 다시 세운다 — 순서는 서버가 정한 sort 를 따른다.
  const contactRows = data ? contactRowsFor(data.companies, kind, sort) : [];
  const parts = partitionContactRows(contactRows, tiers);
  const { hidden, counts } = parts;
  // 나눈 뒤에 화면에 보일 대표만 지원 형태로 바꾼다(NO.1061) — 나누기와 단추 숫자는 그대로다.
  const { main, unstructured } = contactPartsBySupport(parts, tiers, kind, sort);
  const hiddenText = hiddenHint(hidden, "고객사", tiers);
  // 「해당 없음」은 업무 현황을 만들 수 있는 사람에게, 통로 주소가 있을 때만 — 없으면 단추는 그리지도 부르지도 않는다.
  const canDismiss = canProgress && !!endpoints.dismiss;

  const loadCompany = useCallback(
    (customerKey: string) => {
      const asked = generation.current;
      setCompanies((current) => ({ ...current, [customerKey]: { status: "loading" } }));
      fetchCompanyAnnouncements(endpoints, { customerKey, days, includeUnstructured, includeProgress, sort })
        .then((next) => {
          if (asked === generation.current) {
            setCompanies((current) => ({ ...current, [customerKey]: { status: "ok", rows: next.announcements, dismissed: next.dismissed } }));
          }
        })
        .catch((e: unknown) => {
          const message = e instanceof Error ? e.message : "정책을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";
          if (asked === generation.current) setCompanies((current) => ({ ...current, [customerKey]: { status: "error", message } }));
        });
    },
    [days, includeUnstructured, includeProgress, sort, readUrl],
  );

  // 보이는 업체(목록은 펼친 줄·캘린더는 고른 칩)의 공고 중 아직 안 읽은 것을 읽는다.
  const wanted = view === "calendar" ? (pick ? [pick] : []) : [...open];
  useEffect(() => {
    for (const key of wanted) if (!loaded.current[key]) loadCompany(key);
  }, [wanted.join("\n"), companies, loadCompany]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), noticeMs(notice));
    return () => window.clearTimeout(timer);
  }, [notice]);

  const toggle = (customerKey: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(customerKey)) next.delete(customerKey);
      else next.add(customerKey);
      return next;
    });

  // 한 업체의 공고가 바뀐 뒤 — 읽어 둔 공고(rows·dismissed)를 갈아 끼우고, 업체 줄을 남은 공고로 다시 센다(없으면 그 업체가 목록에서 빠진다).
  const applyLines = (company: ContactCompanyRow, rows: CompanyAnnouncementRow[], dismissed: CompanyAnnouncementRow[]) => {
    setCompanies((current) => ({ ...current, [company.customerKey]: { status: "ok", rows, dismissed } }));
    const rebuilt = rebuildContactRow(company, rows);
    setData((current) =>
      current
        ? {
            companies: rebuilt
              ? current.companies.map((c) => (c.customerKey === company.customerKey ? rebuilt : c))
              : current.companies.filter((c) => c.customerKey !== company.customerKey),
          }
        : current,
    );
  };

  const progress = async (company: ContactCompanyRow, announcement: CompanyAnnouncementRow) => {
    const key = `${company.customerKey}|${announcement.bucketKey}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const result = await postProgress(endpoints, company.customerKey, announcement.bucketKey);
      const state = loaded.current[company.customerKey];
      if (state?.status === "ok") {
        const done = { trackId: result.trackId, ...result.progress };
        const next = includeProgress
          ? state.rows.map((r) => (r.bucketKey === announcement.bucketKey ? markProgressed(r, done) : r))
          : state.rows.filter((r) => r.bucketKey !== announcement.bucketKey);
        applyLines(company, next, state.dismissed);
      }
      setNotice({ tone: "success", text: progressToastText(result), customerKey: company.customerKey, companyName: company.companyName, trackId: result.trackId });
      onProgressed?.();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "업무 현황에 넣지 못했습니다." });
    } finally {
      setBusyKey("");
    }
  };

  // 「해당 없음」 남기기·되돌리기(reason 이 null) — 남기면 그 공고를 해당 없음 묶음(마감 순)으로, 되돌리면 지금 순서의 제자리로 옮긴다.
  // 되돌린 줄이 지금 거르기(진행 중·원문 확인이 필요한 정책 포함)에 맞지 않으면 표에 다시 넣지 않는다 — 서버 keepsContactLine 과 같게
  // (판단 전 = 확인할 것이 모두 뭉뚱그린 문구인 줄. 다른 확인이 섞인 조건 정리 전 줄은 늘 남는다).
  const dismiss = async (company: ContactCompanyRow, announcement: CompanyAnnouncementRow, reason: DismissReason | null) => {
    const key = `${company.customerKey}|${announcement.bucketKey}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const result = await postDismiss(endpoints, company.customerKey, announcement.bucketKey, reason);
      const state = loaded.current[company.customerKey];
      if (state?.status === "ok") {
        const moved = { ...announcement, dismissed: result.dismissed };
        const without = (lines: CompanyAnnouncementRow[]) => lines.filter((r) => r.bucketKey !== announcement.bucketKey);
        if (reason) applyLines(company, without(state.rows), sortAnnouncementLines([...without(state.dismissed), moved], "deadline"));
        else {
          const keeps = (includeProgress || moved.progress === null) && (includeUnstructured || !isUnjudgedJudgement(moved));
          applyLines(company, keeps ? sortAnnouncementLines([...without(state.rows), moved], sort) : without(state.rows), without(state.dismissed));
        }
      }
      setNotice({
        tone: "success",
        text: reason ? `${company.companyName} · 「${reason}」 — 해당 없음으로 옮겼습니다` : `${company.companyName} · 해당 없음을 되돌렸습니다`,
      });
      // 오늘 연락할 곳 수가 바뀐다 — 위 카드를 다시 읽게 한다.
      onProgressed?.();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "해당 없음으로 남기지 못했습니다." });
    } finally {
      setBusyKey("");
    }
  };

  // 펼친 업체의 안쪽 — 목록의 펼친 줄과 캘린더의 「고른 업체」가 같다. 업체 상세 열기는 상호 단추는 칸 없이, 확인할 것의 업체 항목은 그 칸과 함께 연다.
  const companyPanel = (company: ContactCompanyRow) => (
    <CompanyAnnouncementsPanel
      key={company.customerKey} // 캘린더는 한 자리에서 업체만 바뀐다 — 앞 업체의 펼침이 남지 않게 한다.
      state={companies[company.customerKey]}
      kind={kind}
      sort={sort}
      customerKey={company.customerKey}
      name={company.companyName}
      phone={company.phone}
      busyKey={busyKey}
      tiers={tiers}
      canProgress={canProgress}
      onProgress={(a) => void progress(company, a)}
      onField={onDetail ? (field) => onDetail(company.customerKey, company.companyName, undefined, field) : undefined}
      onOpenCompany={onDetail ? () => onDetail(company.customerKey, company.companyName) : undefined}
      onDismiss={canDismiss ? (a, reason) => void dismiss(company, a, reason) : undefined}
      onRetry={() => loadCompany(company.customerKey)}
      renderBrief={(a) => <CompanyBrief endpoints={endpoints} bucketKey={a.bucketKey} customerKey={company.customerKey} revision={revision} withCard canProgress={canProgress} />}
    />
  );

  // 분야 단추의 숫자 — 그 분야를 골랐을 때 나올 업체 수(지금 거르기 그대로).
  const kindCount = (value: string) => {
    if (!data) return undefined;
    return value === kind ? main.length : partitionContactRows(contactRowsFor(data.companies, value, sort), tiers).main.length;
  };
  const tiersChanged = tiers.length !== DEFAULT_TIERS.length || DEFAULT_TIERS.some((tier) => !tiers.includes(tier));
  const changed = [sort !== "tier" && view === "list", includeUnstructured, includeProgress, tiersChanged].filter(Boolean).length;

  return (
    <>
      <BoardCard
        title={LISTCARD_COPY.contacts.title}
        count={data ? `${main.length.toLocaleString("ko-KR")}곳` : undefined}
        lead={LISTCARD_COPY.contacts.lead}
        busy={loading}
        changed={changed}
        filters={
          <>
            <Seg label="마감" value={days} onChange={setDays} options={DAY_OPTIONS} />
            <Seg label="분야" value={kind} onChange={setKind} options={KIND_OPTIONS.map((option) => ({ ...option, count: kindCount(option.value) }))} />
          </>
        }
        more={
          <>
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <span className="text-wedly-hint text-wedly-muted">맞을 확률</span>
              <TierFilter value={tiers} counts={counts} unit="곳" onChange={setTiers} />
            </span>
            {/* 캘린더는 업체가 날짜에 놓이니 순서가 없다. */}
            {view === "list" && <SortSeg value={sort} onChange={setSort} />}
            <Checkbox label="원문 확인이 필요한 정책 포함" checked={includeUnstructured} onChange={(e) => setIncludeUnstructured(e.target.checked)} />
            <Checkbox label="진행 중 포함" checked={includeProgress} onChange={(e) => setIncludeProgress(e.target.checked)} />
            {today && (
              <div className="basis-full">
                <TodayLine today={today} />
              </div>
            )}
          </>
        }
      >
        {error && (
          <p role="alert" className="border-b border-wedly-bd-red bg-wedly-bg-red px-4 py-3 text-wedly-sub text-wedly-red-ink">{error}</p>
        )}
        {loading && !data ? (
          <p className="px-4 py-8 text-center text-wedly-sub text-wedly-t2" role="status">연락할 고객사를 불러오고 있습니다.</p>
        ) : data && !main.length && !unstructured.length ? (
          <div className="px-4 py-8 text-center">
            <p className="text-wedly-section font-semibold text-wedly-navy">연락할 고객사가 없습니다</p>
            <p className="mt-1 text-wedly-sub text-wedly-t2">
              {hidden > 0
                ? hiddenText
                : includeUnstructured
                  ? "마감 기간을 넓히거나 분야를 바꿔 보세요."
                  : "마감 기간을 넓히거나 「필터 더 보기」에서 「원문 확인이 필요한 정책 포함」을 켜 보세요."}
            </p>
            {hidden > 0 && (
              <p className="mt-3">
                <button type="button" onClick={() => setTiers([...TIER_ORDER])} className={buttonClass("secondary", "xs", TOUCH)}>
                  모두 보기
                </button>
              </p>
            )}
          </div>
        ) : data && view === "calendar" ? (
          <div className="p-4">
            <ContactsCalendar
              rows={[...main, ...unstructured]}
              tiers={tiers}
              showConsultant={showConsultant}
              selectedKey={pick}
              onSelect={setPick}
              now={now}
              renderCompany={companyPanel}
            />
          </div>
        ) : data ? (
          <>
            <ContactsList
              main={main}
              unstructured={unstructured}
              open={open}
              tiers={tiers}
              includeProgress={includeProgress}
              showConsultant={showConsultant}
              onToggle={toggle}
              renderCompany={companyPanel}
            />
            {hiddenText && (
              <p className="flex flex-wrap items-center gap-2 border-t border-wedly-bd px-4 py-3 text-wedly-hint text-wedly-t2">
                {hiddenText}
                <button type="button" onClick={() => setTiers([...TIER_ORDER])} className={buttonClass("secondary", "xs", TOUCH)}>
                  모두 보기
                </button>
              </p>
            )}
          </>
        ) : null}
      </BoardCard>
      <DeadlineToast
        notice={notice}
        onOpen={
          onDetail
            ? (customerKey, companyName, trackId) => {
                setNotice(null);
                onDetail(customerKey, companyName, trackId);
              }
            : undefined
        }
      />
    </>
  );
}
