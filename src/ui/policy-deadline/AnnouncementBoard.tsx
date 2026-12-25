"use client";

// 정책별 고객사 공고 목록 — 지원정책 매칭 「정책별 업체」 탭과 컨설팅 업무 현황 「정책별 고객사」 탭이 같은 부품을 쓴다.
// 목록은 공고별 업체 수만 받고, 줄을 펼칠 때 그 공고의 업체 표를 읽는다. 부를 주소는 `endpoints` 로 받는다.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { Checkbox } from "@wedly/ui-shared/ui";
import CustomSelect from "../CustomSelect";
import { keepNumbers } from "../keep-numbers";
import type { SupportType } from "../../engine/support-type";
import type { CheckField, DeadlineTier } from "../../serve/policy-deadline/tier";
import type {
  AnnouncementListRow,
  AnnouncementListView,
  BucketCompaniesView,
  CompanyMatchRow,
  DaysFilter,
  DismissReason,
  ScopeFilter,
  SortOrder,
} from "../../serve/policy-deadline/types";
import { BucketBrief, CompanyBrief } from "./BriefPanels";
import { webHref } from "./brief-view";
import { fetchAnnouncementList, fetchBucketCompanies, fetchExport, postDismiss, postProgress } from "./deadline-api";
import { BoardCard, LIST_HEAD } from "./BoardCard";
import { PROGRESS_HINT, TOUCH, DDayBadge, DeadlineToast, KindChip, Seg, SupportBadge, SupportFilter, noticeMs, type DeadlineNotice } from "./DeadlineBits";
import { CompanyTable, type TableDocs } from "./DeadlineTables";
import { FoldGroup, SortSeg, TierFilter } from "./TierBits";
import { buttonClass } from "./classes";
import type { DeadlineEndpoints, DeadlineFeatures } from "./endpoints";
import {
  EXPORT_HEADERS,
  FREE_GRANT,
  POLICY_FUND,
  announcementsBySupport,
  dateLabel,
  exportBody,
  filterAnnouncements,
  lastRunLabel,
  progressToastText,
  visibleCount,
} from "./deadline-view";
import {
  DEFAULT_TIERS,
  TIER_ORDER,
  dismissedTitle,
  hiddenHint,
  markProgressed,
  partitionAnnouncements,
  partitionLines,
  sortCompanyLines,
  tierCountLine,
  unstructuredTitle,
  type TierChipCounts,
} from "./tier-view";
import { COMMON_COPY, LISTCARD_COPY } from "./guide-copy";

const DAY_OPTIONS: { value: DaysFilter; label: string }[] = [
  { value: 7, label: "7일" },
  { value: 14, label: "14일" },
  { value: 30, label: "30일" },
  { value: "all", label: "전체" },
];
const FIELD = "h-8 rounded-lg border border-wedly-bd bg-white py-0 pl-2 pr-8 text-wedly-sub text-wedly-navy";
const FLASH_MS = 1600;
// 넓은 화면 정책 줄 격자 — 마감 · 정책 · 종류 · 연락할 고객사 · 펼침. 머리 띠가 같은 문자열을 쓴다.
const ROW_GRID_MD = "md:grid-cols-[92px_minmax(0,1fr)_176px_124px_20px]";
/** 첫 줄에 늘 보이는 분야 — 나머지 분야는 「필터 더 보기」의 「다른 분야」에서 고른다. */
const MAIN_KINDS = ["", POLICY_FUND, FREE_GRANT];

export type BucketState = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; view: BucketCompaniesView };

export interface AnnouncementBoardProps {
  /** 읽을 담당 범위(내 담당·전체). 없으면 서버(앱의 scopeOf)가 정한 범위로 읽는다 — 요청에 싣지도 않는다. */
  scope?: ScopeFilter;
  /** 있으면 거르기 줄에 「담당」 구간 단추를 그린다(지원정책 매칭). 없으면 화면 위 범위 단추를 따른다. */
  onScopeChange?: (scope: ScopeFilter) => void;
  canSeeAll?: boolean;
  defaultDays: DaysFilter;
  /** 있으면 바깥이 마감 거르기를 쥔다(위쪽 카드와 함께 도는 화면). 없으면 자체 상태로 돈다(지원정책 매칭). */
  days?: DaysFilter;
  /** days 를 쥔 쪽이 받는다 — 「마감」 구간 단추가 눌릴 때 부른다. */
  onDaysChange?: (days: DaysFilter) => void;
  /** 슬랙 「공고 보기」로 들어온 공고 — 마감 「전체」로 그 공고를 펼치고 그 줄로 옮겨 잠깐 강조한다. */
  initialBucket?: string;
  /** 값이 바뀌면 목록과 펼친 업체 표를 처음부터 다시 읽는다(업체 상세창에서 저장한 뒤). */
  revision?: number;
  /**
   * 그 업체 상세를 연다 — 상호명·확인할 것의 업체 항목·「업무 현황 보기」가 부른다. 없으면 상호명은 글자이고 「업무 현황 보기」도 그리지 않는다.
   * 알림 「업무 현황 보기」에서는 방금 만든 업무 번호(`trackId`)도, 확인할 것의 업체 항목 이름에서는 채울 칸(`field`)도 넘긴다.
   */
  onDetail?: (customerKey: string, companyName: string, trackId?: string, field?: CheckField) => void;
  onProgressed?: () => void;
  /** 부를 주소 — 모듈 상수 하나로 넘긴다(DEADLINE_ENDPOINTS 를 그대로 또는 `export` 를 더해). */
  endpoints: DeadlineEndpoints;
  /** 앱이 가진 기능 — `saveSheet` 가 없으면 「엑셀 내려받기」를 그리지 않는다. */
  features?: DeadlineFeatures;
  /** 업체 표에 「담당」 칸을 그린다. 기본 true — 자기 담당만 보는 화면은 끈다(어차피 전부 자기 업체라서). */
  showConsultant?: boolean;
  /**
   * 펼친 업체 표에 「업무 현황에 추가」 단추를 그린다. 기본 true — 업무 현황(정책 진행)을 만들 권한이 없는 사람에게는 앱이 끈다
   * (눌러도 권한 오류만 난다). 이미 넣은 업체의 「업무 현황에 있음」은 꺼도 그대로 보인다.
   */
  canProgress?: boolean;
}

function todayKst(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

/**
 * 보이는 목록이 어느 거르기의 답인지 — 거르기를 바꾼 첫 화면부터 「불러오는 중」이다(ContactsBoard 와 같은 까닭).
 * 효과 안에서 「불러오는 중」을 켜면 그 갱신이 다음 일감으로 밀려, 그 사이 옛 목록이 다 불러온 것처럼(aria-busy=false) 보인다.
 * 그래서 화면을 그릴 때 `settledKey !== announcementListKey(...)` 로 바로 셈한다.
 * 순서(sort)도 열쇠에 든다 — 순서를 바꾸면 목록을 다시 읽는다. 맞을 확률 단계 거르기는 화면 안에서만 거르므로 열쇠에 넣지 않는다.
 */
export function announcementListKey(
  scope: ScopeFilter | undefined,
  days: DaysFilter,
  hideEmpty: boolean,
  revision: number,
  sort: SortOrder = "tier",
): string {
  return `${scope ?? "-"}|${days}|${hideEmpty}|${revision}|${sort}`;
}

const sumCounts = (a: TierChipCounts, b: TierChipCounts): TierChipCounts => ({
  high: a.high + b.high,
  mid: a.mid + b.mid,
  low: a.low + b.low,
  unstructured: a.unstructured + b.unstructured,
});

/**
 * 공고 하나를 펼친 안쪽 — 읽는 중 · 오류(다시 불러오기) · 맞을 확률 순 업체 표 · 「원문 확인 필요」·「해당 없음」 접힌 묶음 · 안내 줄.
 * 지원 금액은 공고 줄(분야 딱지 옆)에 이미 있어 안쪽에 다시 그리지 않는다(2026-11-23).
 * 고른 단계(tiers)에 없는 업체는 숨기고 몇 곳인지만 알린다. 상태는 갖지 않는다.
 */
export function BucketPanel({
  state,
  fitOnly,
  tiers,
  bucketKey,
  busyKey,
  showConsultant = true,
  canProgress = true,
  onDetail,
  onProgress,
  onDismiss,
  onRetry,
  docs,
}: {
  state: BucketState | undefined;
  fitOnly: boolean;
  /** 고른 맞을 확률 단계 — 이 밖의 단계 업체는 표에서 숨긴다. */
  tiers: readonly DeadlineTier[];
  /** 업체 표의 「자료」 칸 — 공고 요약을 읽기 전에는 없다. */
  docs?: TableDocs;
  bucketKey: string;
  busyKey: string;
  showConsultant?: boolean;
  canProgress?: boolean;
  onDetail?: (row: CompanyMatchRow, field?: CheckField) => void;
  onProgress: (row: CompanyMatchRow) => void;
  /** 없으면 「해당 없음」 단추를 그리지 않는다(남긴 기록은 그대로 보인다). */
  onDismiss?: (row: CompanyMatchRow, reason: DismissReason | null) => void;
  onRetry: () => void;
}) {
  const view = state?.status === "ok" ? state.view : null;
  // 서버가 맞을 확률 순으로 준 줄을 그대로 쓴다 — 「맞음만」이면 맞음 줄만.
  const rows = view ? (fitOnly ? view.rows.filter((r) => r.verdict === "fit") : view.rows) : [];
  const parts = partitionLines(rows, tiers);
  const hint = [hiddenHint(parts.hidden, "고객사", tiers), "안 맞는 고객사는 보이지 않습니다"].filter(Boolean).join(". ");
  const table = (list: CompanyMatchRow[]) => (
    <div className="mt-2.5">
      <CompanyTable
        rows={list}
        busyKey={busyKey}
        bucketKey={bucketKey}
        showConsultant={showConsultant}
        canProgress={canProgress}
        onDetail={onDetail}
        onProgress={onProgress}
        onDismiss={onDismiss}
        docs={docs}
      />
    </div>
  );
  return (
    <>
      {(!state || state.status === "loading") && <p className="py-3 text-wedly-sub text-wedly-muted" role="status">고객사를 불러오고 있습니다.</p>}
      {state?.status === "error" && (
        <p className="flex flex-wrap items-center gap-2 py-3 text-wedly-sub text-wedly-red-ink" role="alert">
          {state.message}
          <button type="button" className={buttonClass("secondary", "xs")} onClick={onRetry}>다시 불러오기</button>
        </p>
      )}
      {view && (
        <>
          {parts.main.length > 0 && table(parts.main)}
          {parts.unstructured.length > 0 && (
            <div className="mt-2.5">
              <FoldGroup key="unstructured" title={unstructuredTitle(parts.unstructured.length, "고객사")} defaultOpen={parts.main.length === 0}>
                {table(parts.unstructured)}
              </FoldGroup>
            </div>
          )}
          {parts.dismissed.length > 0 && (
            <div className="mt-2.5">
              <FoldGroup key="dismissed" title={dismissedTitle(parts.dismissed.length, "고객사")}>
                {table(parts.dismissed)}
              </FoldGroup>
            </div>
          )}
          {rows.length === 0 && <p className="py-3 text-wedly-sub text-wedly-t2">지금 거르기 조건에서 맞는 고객사가 없습니다.</p>}
        </>
      )}
      {canProgress && rows.length > 0 && <p className="mt-2 text-wedly-hint text-wedly-t2">{PROGRESS_HINT}.</p>}
      <p className="mt-1 text-wedly-hint text-wedly-t2">{hint}.</p>
    </>
  );
}

export default function AnnouncementBoard({
  scope,
  onScopeChange,
  canSeeAll = false,
  defaultDays,
  days: controlledDays,
  onDaysChange,
  initialBucket,
  revision = 0,
  onDetail,
  onProgressed,
  endpoints,
  features,
  showConsultant = true,
  canProgress = true,
}: AnnouncementBoardProps) {
  const [ownDays, setOwnDays] = useState<DaysFilter>(initialBucket ? "all" : defaultDays);
  const days = controlledDays ?? ownDays;
  const setDays = (next: DaysFilter) => {
    if (controlledDays === undefined) setOwnDays(next);
    onDaysChange?.(next);
  };
  const [category, setCategory] = useState("");
  // 무상지원금 지원 형태 — 화면 안에서만 거른다(목록 열쇠에 넣지 않는다). 분야를 바꾸면 「전체」로 돌린다.
  const [support, setSupport] = useState<SupportType | "">("");
  const changeCategory = (next: string) => {
    setCategory(next);
    setSupport("");
  };
  const [fitOnly, setFitOnly] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(true);
  const [sort, setSort] = useState<SortOrder>("tier");
  // 맞을 확률 단계 거르기 — 화면 안에서만 거른다(목록·묶음을 다시 읽지 않고 엑셀에도 싣지 않는다). 슬랙으로 들어오면 그 공고가 보이게 모두 켠다.
  const [tiers, setTiers] = useState<DeadlineTier[]>(() => (initialBucket ? [...TIER_ORDER] : [...DEFAULT_TIERS]));
  const [list, setList] = useState<AnnouncementListView | null>(null);
  const [error, setError] = useState("");
  const listKey = announcementListKey(scope, days, hideEmpty, revision, sort);
  const [settledKey, setSettledKey] = useState("");
  const loading = settledKey !== listKey;
  const [open, setOpen] = useState<Set<string>>(() => new Set(initialBucket ? [initialBucket] : []));
  const [alwaysOpen, setAlwaysOpen] = useState(false);
  const [buckets, setBuckets] = useState<Record<string, BucketState>>({});
  const [busyKey, setBusyKey] = useState("");
  const [notice, setNotice] = useState<DeadlineNotice | null>(null);
  const [flash, setFlash] = useState("");
  const [exporting, setExporting] = useState(false);
  const pendingFlash = useRef(initialBucket ?? "");
  const loadedBuckets = useRef<Record<string, BucketState>>({});
  loadedBuckets.current = buckets;
  const generation = useRef(0);
  // 주소 객체가 그리는 자리에서 새로 만들어져도 다시 읽지 않도록 읽기 주소 글자만 효과 값으로 쓴다.
  const readUrl = endpoints.read;
  const saveSheet = endpoints.export ? features?.saveSheet : undefined;

  // 범위·새로고침이 바뀌면 펼친 업체 표를 처음부터 다시 읽는다 — 앞 범위로 늦게 온 답은 버린다.
  useEffect(() => {
    generation.current += 1;
    setBuckets({});
  }, [scope, revision, readUrl]);

  useEffect(() => {
    const controller = new AbortController();
    fetchAnnouncementList(endpoints, { scope, days, hideEmpty, sort }, controller.signal)
      .then((data) => {
        setList(data);
        setError("");
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e.message : "정책을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setSettledKey(listKey);
      });
    return () => controller.abort();
  }, [scope, days, hideEmpty, sort, revision, listKey, readUrl]);

  const loadBucket = useCallback(
    (bucketKey: string) => {
      const asked = generation.current;
      setBuckets((current) => ({ ...current, [bucketKey]: { status: "loading" } }));
      fetchBucketCompanies(endpoints, { scope, bucketKey })
        .then((view) => {
          if (asked === generation.current) setBuckets((current) => ({ ...current, [bucketKey]: { status: "ok", view } }));
        })
        .catch((e: unknown) => {
          const message = e instanceof Error ? e.message : "고객사를 불러오지 못했습니다.";
          if (asked === generation.current) setBuckets((current) => ({ ...current, [bucketKey]: { status: "error", message } }));
        });
    },
    [scope, readUrl],
  );

  // 펼친 줄 중 아직 안 읽은 공고를 읽는다(처음 펼칠 때·범위가 바뀐 뒤).
  useEffect(() => {
    for (const key of open) if (!loadedBuckets.current[key]) loadBucket(key);
  }, [open, buckets, loadBucket]);

  // 슬랙에서 들어온 공고 — 목록이 그려진 뒤 그 줄로 옮기고 잠깐 강조한다.
  useEffect(() => {
    const key = pendingFlash.current;
    if (!key || !list) return;
    pendingFlash.current = "";
    if (list.always.some((row) => row.bucketKey === key)) setAlwaysOpen(true);
    setFlash(key);
  }, [list]);

  useEffect(() => {
    if (!flash) return;
    // 상시 묶음을 여는 것과 같은 그리기 뒤에 돈다 — 그 줄이 이미 화면에 있다.
    document.getElementById(`pdl-${flash}`)?.scrollIntoView({ block: "center" });
    const timer = window.setTimeout(() => setFlash(""), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), noticeMs(notice));
    return () => window.clearTimeout(timer);
  }, [notice]);

  const toggle = (bucketKey: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(bucketKey)) next.delete(bucketKey);
      else next.add(bucketKey);
      return next;
    });

  const progress = async (row: CompanyMatchRow, bucketKey: string) => {
    const key = `${row.customerKey}|${bucketKey}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const result = await postProgress(endpoints, row.customerKey, bucketKey);
      const done = { trackId: result.trackId, ...result.progress };
      setBuckets((current) => {
        const state = current[bucketKey];
        if (state?.status !== "ok") return current;
        const mark = (rows: CompanyMatchRow[]) => rows.map((r) => (r.customerKey === row.customerKey ? markProgressed(r, done) : r));
        return {
          ...current,
          [bucketKey]: { status: "ok", view: { ...state.view, fit: mark(state.view.fit), unverified: mark(state.view.unverified), rows: mark(state.view.rows) } },
        };
      });
      setNotice({ tone: "success", text: progressToastText(result), customerKey: row.customerKey, companyName: row.companyName, trackId: result.trackId });
      onProgressed?.();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "업무 현황에 넣지 못했습니다." });
    } finally {
      setBusyKey("");
    }
  };

  // 「해당 없음」 남기기·되돌리기(reason 이 null) — 줄은 그 자리에서 기록만 바꾸고, 맞을 확률 순으로 다시 세워 해당 없음 묶음으로 옮긴다.
  const dismiss = async (row: CompanyMatchRow, bucketKey: string, reason: DismissReason | null) => {
    const key = `${row.customerKey}|${bucketKey}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const result = await postDismiss(endpoints, row.customerKey, bucketKey, reason);
      setBuckets((current) => {
        const state = current[bucketKey];
        if (state?.status !== "ok") return current;
        const mark = (rows: CompanyMatchRow[]) => rows.map((r) => (r.customerKey === row.customerKey ? { ...r, dismissed: result.dismissed } : r));
        return {
          ...current,
          [bucketKey]: {
            status: "ok",
            view: { ...state.view, fit: mark(state.view.fit), unverified: mark(state.view.unverified), rows: sortCompanyLines(mark(state.view.rows)) },
          },
        };
      });
      setNotice({
        tone: "success",
        text: reason ? `${row.companyName} · 「${reason}」 — 해당 없음으로 옮겼습니다` : `${row.companyName} · 해당 없음을 되돌렸습니다`,
      });
      // 오늘 연락할 곳 수가 바뀐다 — 위 카드를 다시 읽게 한다.
      onProgressed?.();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "해당 없음으로 남기지 못했습니다." });
    } finally {
      setBusyKey("");
    }
  };

  const exportRows = async () => {
    if (!saveSheet) return;
    setExporting(true);
    try {
      const data = await fetchExport(endpoints, { scope, days, fitOnly, category, sort, support });
      await saveSheet({ fileName: `정책별고객사_${todayKst()}.xlsx`, sheetName: "정책별 고객사", headers: EXPORT_HEADERS, body: exportBody(data.rows) });
      if (data.truncated) setNotice({ tone: "success", text: `줄이 많아 앞 ${data.rows.length.toLocaleString("ko-KR")}줄만 담았습니다` });
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "엑셀 파일을 만들지 못했습니다." });
    } finally {
      setExporting(false);
    }
  };

  const filter = { category, fitOnly, hideEmpty, support };
  const datedParts = partitionAnnouncements(list ? filterAnnouncements(list.dated, filter) : [], tiers);
  const alwaysParts = partitionAnnouncements(list ? filterAnnouncements(list.always, filter) : [], tiers);
  /** 자부담 없는 현금 지원이 먼저 놓이는 때 — 서버와 announcementsBySupport 의 조건과 같다. */
  const cashFirst = (sort === "tier" && category !== "정책자금") || category === "무상지원금";
  const datedMain = announcementsBySupport(datedParts.main, category, sort);
  const alwaysMain = announcementsBySupport(alwaysParts.main, category, sort);
  // 원문 확인 필요 공고는 마감 있는 줄 먼저, 상시 줄 뒤로 한 묶음에 모은다. 숨긴 수·단추 숫자는 둘을 더한다.
  const unstructuredRows = [datedParts, alwaysParts].flatMap((p) => announcementsBySupport(p.unstructured, category, sort));
  const hidden = datedParts.hidden + alwaysParts.hidden;
  const counts = sumCounts(datedParts.counts, alwaysParts.counts);
  const hiddenText = hiddenHint(hidden, "정책", tiers);
  // 업체 상세 열기 — 상호명은 칸 없이, 확인할 것의 업체 항목은 그 칸과 함께 연다.
  const openCompany = onDetail
    ? (r: CompanyMatchRow, field?: CheckField) => {
        if (field) onDetail(r.customerKey, r.companyName, undefined, field);
        else onDetail(r.customerKey, r.companyName);
      }
    : undefined;

  // 분야 단추의 숫자 — 그 분야를 골랐을 때 나올 줄 수(지금 거르기 그대로, 지원 형태만 전체).
  const kindCount = (value: string) => {
    if (!list) return undefined;
    if (value === category) return datedMain.length + alwaysMain.length;
    const of = (rows: AnnouncementListRow[]) => partitionAnnouncements(filterAnnouncements(rows, { ...filter, category: value, support: "" }), tiers).main.length;
    return of(list.dated) + of(list.always);
  };
  const otherKind = MAIN_KINDS.includes(category) ? "" : category;
  const tiersChanged = tiers.length !== DEFAULT_TIERS.length || DEFAULT_TIERS.some((tier) => !tiers.includes(tier));
  const changed = [fitOnly, !hideEmpty, sort !== "tier", tiersChanged, otherKind !== ""].filter(Boolean).length;

  const announcement = (row: AnnouncementListRow) => {
    const isOpen = open.has(row.bucketKey);
    // 줄에 적는 수는 펼쳤을 때 보이는 수다 — 고르지 않은 단계는 뺀다(뺀 수는 펼친 표 아래에 적힌다). 단계를 모르면 전체 수를 쓴다.
    const known = row.tiers.high + row.tiers.mid + row.tiers.low;
    const shown = fitOnly || known === 0 ? visibleCount(row, fitOnly) : tiers.reduce((sum, tier) => sum + row.tiers[tier], 0);
    const tierLine = tierCountLine(row.tiers, tiers);
    const state = buckets[row.bucketKey];
    const source = webHref(row.url);
    const title = row.title || COMMON_COPY.untitled;
    return (
      <div key={row.bucketKey} id={`pdl-${row.bucketKey}`} className="border-b border-wedly-bd last:border-b-0">
        {/* 원문 링크는 줄 단추의 형제 — 눌러도 줄이 펼쳐지지 않는다. */}
        <div className={`relative flex items-center transition-colors duration-200 hover:bg-wedly-bg-page ${flash === row.bucketKey ? "bg-wedly-bg-yellow" : isOpen ? "bg-wedly-bg-page" : "bg-white"}`}>
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => toggle(row.bucketKey)}
            className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_20px] items-center gap-x-4 gap-y-2 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent ${ROW_GRID_MD}`}
          >
            <span className="flex items-center gap-2 md:flex-col md:items-start md:gap-1">
              <DDayBadge dDay={row.dDay} />
              {row.applyEnd && <span className="whitespace-nowrap text-wedly-hint tabular-nums text-wedly-t2">{dateLabel(row.applyEnd)}</span>}
            </span>
            <span className="col-span-2 min-w-0 md:col-span-1">
              <span className="block text-wedly-section font-semibold text-wedly-navy">{title}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-wedly-sub text-wedly-t2">
                {/* 지원 금액 — 묶음 저장 때 지은 글(자금 지도 「얼마」 칸과 같은 규칙). 모르면 그리지 않는다. */}
                {row.amountText && <span className="font-medium text-wedly-t1">{row.amountText}</span>}
                {row.agency && <span>{row.agency}</span>}
              </span>
            </span>
            {/* 무상지원금은 지원 형태가 종류를 대신한다 — 같은 줄에 딱지를 둘 두지 않는다. */}
            <span className="col-span-2 flex min-w-0 items-center md:col-span-1">
              {row.supportType ? (
                <>
                  <span className="sr-only">{row.category} </span>
                  <SupportBadge type={row.supportType} />
                </>
              ) : (
                <KindChip category={row.category} />
              )}
            </span>
            <span className="col-span-2 min-w-0 pr-16 md:col-span-1 md:pr-0">
              <span className={`block text-wedly-sub tabular-nums ${shown === 0 ? "text-wedly-t2" : "font-semibold text-wedly-accent-ink"}`}>
                <span className="md:sr-only">{LISTCARD_COPY.tabs.who} </span>
                {shown === 0 ? "없음" : `${shown}곳`}
              </span>
              {!fitOnly && tierLine && <span className="block text-wedly-hint text-wedly-t2">{tierLine}</span>}
            </span>
            <ChevronDown
              size={18}
              aria-hidden
              className={`col-start-2 row-start-1 text-wedly-t2 transition-transform duration-150 ease-out motion-reduce:transition-none md:col-start-auto md:row-start-auto ${isOpen ? "rotate-180" : ""}`}
            />
          </button>
          <span className="absolute bottom-3 right-4 md:static md:flex md:w-16 md:shrink-0 md:justify-center">
            {source && (
              <a href={source} target="_blank" rel="noopener noreferrer" aria-label={`${title} 공고 원문 열기`} className={buttonClass("secondary", "xs", TOUCH)}>
                원문
              </a>
            )}
          </span>
        </div>
        {isOpen && (
          <div className="bg-wedly-bg-page px-3 pb-4 pt-1 md:px-4">
            <BucketBrief endpoints={endpoints} bucketKey={row.bucketKey} scope={scope} revision={revision} title={title} summary={row.summary} companyCount={shown}>
              {(companies) => (
                <BucketPanel
                  state={state}
                  fitOnly={fitOnly}
                  tiers={tiers}
                  bucketKey={row.bucketKey}
                  busyKey={busyKey}
                  showConsultant={showConsultant}
                  canProgress={canProgress}
                  onDetail={openCompany}
                  onProgress={(r) => void progress(r, row.bucketKey)}
                  onDismiss={canProgress && endpoints.dismiss ? (r, reason) => void dismiss(r, row.bucketKey, reason) : undefined}
                  onRetry={() => loadBucket(row.bucketKey)}
                  docs={companies ? { rows: companies, render: (customerKey) => <CompanyBrief endpoints={endpoints} bucketKey={row.bucketKey} customerKey={customerKey} revision={revision} canProgress={canProgress} /> } : undefined}
                />
              )}
            </BucketBrief>
          </div>
        )}
      </div>
    );
  };

  const total = datedMain.length + alwaysMain.length;
  return (
    <>
      <BoardCard
        title={LISTCARD_COPY.companies.title}
        count={list ? `${total.toLocaleString("ko-KR")}건` : undefined}
        lead={cashFirst ? `${LISTCARD_COPY.companies.lead} ${LISTCARD_COPY.companies.cashFirst}` : LISTCARD_COPY.companies.lead}
        busy={loading}
        changed={changed}
        tools={
          saveSheet && (
            <button type="button" className={buttonClass("secondary", "sm", TOUCH)} onClick={() => void exportRows()} disabled={exporting || !list}>
              <Download size={14} aria-hidden />엑셀 내려받기
            </button>
          )
        }
        filters={
          <>
            <Seg label="마감" value={days} onChange={setDays} options={DAY_OPTIONS} />
            <Seg label="분야" value={category} onChange={changeCategory} options={MAIN_KINDS.map((value) => ({ value, label: value || "전체", count: kindCount(value) }))} />
            {category === FREE_GRANT && (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className="text-wedly-hint text-wedly-muted">지원 형태</span>
                <SupportFilter value={support} onChange={setSupport} />
              </span>
            )}
            {onScopeChange && scope !== undefined && (
              <Seg
                label="담당"
                value={scope}
                onChange={onScopeChange}
                options={[
                  { value: "mine", label: "내 담당" },
                  { value: "all", label: "전체", disabledReason: canSeeAll ? undefined : "관리자만 전체를 봅니다" },
                ]}
              />
            )}
          </>
        }
        more={
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-wedly-hint text-wedly-muted">다른 분야</span>
              <CustomSelect
                aria-label="다른 분야"
                className="w-36"
                controlClassName={FIELD}
                value={otherKind}
                onChange={changeCategory}
                options={[{ value: "", label: "고르지 않음" }, ...(list?.categories ?? []).filter((c) => !MAIN_KINDS.includes(c)).map((c) => ({ value: c, label: c }))]}
              />
            </span>
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <span className="text-wedly-hint text-wedly-muted">맞을 확률</span>
              <TierFilter value={tiers} counts={counts} unit="건" onChange={setTiers} />
            </span>
            <SortSeg value={sort} onChange={setSort} />
            <Checkbox label="맞음만" checked={fitOnly} onChange={(e) => setFitOnly(e.target.checked)} />
            <Checkbox label="0곳 숨기기" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
            {list && (
              <p className="basis-full text-wedly-hint text-wedly-t2">
                마지막 대조 <b className="font-semibold text-wedly-navy">{keepNumbers(lastRunLabel(list.lastRun))}</b>
                {keepNumbers(` · 계약 고객사 ${list.companyCount.toLocaleString("ko-KR")}곳 × 모집 중 정책 ${list.bucketCount.toLocaleString("ko-KR")}건`)} · 평일 아침마다 다시 대조합니다
              </p>
            )}
          </>
        }
      >
        {error && (
          <p role="alert" className="border-b border-wedly-bd-red bg-wedly-bg-red px-4 py-3 text-wedly-sub text-wedly-red-ink">{error}</p>
        )}
        {loading && !list ? (
          <p className="px-4 py-8 text-center text-wedly-sub text-wedly-t2" role="status">정책을 불러오고 있습니다.</p>
        ) : list && !total && !unstructuredRows.length ? (
          <div className="px-4 py-8 text-center">
            <p className="text-wedly-section font-semibold text-wedly-navy">조건에 맞는 정책이 없습니다</p>
            <p className="mt-1 text-wedly-sub text-wedly-t2">
              {hidden > 0 ? hiddenText : "마감 기간을 넓히거나 「필터 더 보기」에서 「0곳 숨기기」를 꺼 보세요."}
            </p>
            {hidden > 0 && (
              <p className="mt-3">
                <button type="button" onClick={() => setTiers([...TIER_ORDER])} className={buttonClass("secondary", "xs", TOUCH)}>
                  모두 보기
                </button>
              </p>
            )}
          </div>
        ) : list ? (
          <>
            {(datedMain.length > 0 || (alwaysOpen && alwaysMain.length > 0)) && (
              <div aria-hidden className={`hidden gap-x-4 md:grid md:pr-20 ${LIST_HEAD} ${ROW_GRID_MD}`}>
                <span>마감</span>
                <span>정책</span>
                <span>종류</span>
                <span>{LISTCARD_COPY.tabs.who}</span>
                <span />
              </div>
            )}
            {datedMain.map(announcement)}
            {alwaysMain.length > 0 && (
              <>
                <button
                  type="button"
                  aria-expanded={alwaysOpen}
                  onClick={() => setAlwaysOpen((v) => !v)}
                  className="flex min-h-11 w-full items-center gap-2 border-b border-wedly-bd bg-wedly-bg-gray px-4 py-2 text-left text-wedly-sub font-semibold text-wedly-navy last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent"
                >
                  <DDayBadge dDay={null} />
                  마감일이 없는 상시 모집 {alwaysMain.length}건
                  <span className="ml-auto font-normal text-wedly-t2">{alwaysOpen ? "접기" : "펼치기"}</span>
                </button>
                {alwaysOpen && alwaysMain.map(announcement)}
              </>
            )}
            {unstructuredRows.length > 0 && (
              <FoldGroup
                key="unstructured"
                title={unstructuredTitle(unstructuredRows.length, "정책")}
                defaultOpen={initialBucket !== undefined && unstructuredRows.some((r) => r.bucketKey === initialBucket)}
              >
                {unstructuredRows.map(announcement)}
              </FoldGroup>
            )}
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
