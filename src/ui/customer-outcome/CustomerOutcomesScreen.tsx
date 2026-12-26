"use client";

/**
 * 고객사 성과·환불 판단(NO.722). 판단은 화면에서 계산한다(같은 함수가 시험으로 묶여 있다) — 서버가 계산해 실어 보냈으면 그 값을 쓴다.
 * 고객사별 판단 · 성과 모아 보기 · 요율 설정 세 갈래와 고객 옆 창.
 * 통로 주소와 보기 범위는 앱이 넘긴다(NO.919 — ERP·하이브가 같은 화면을 쓴다).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import {
  IoAlertCircle,
  IoCalendar,
  IoCheckmarkCircle,
  IoCloseCircle,
  IoPauseCircle,
  IoReceipt,
  IoRefresh,
  IoSearch,
  IoTime,
} from "react-icons/io5";
import { Card } from "./Card";
import CustomSelect from "../CustomSelect";
import { keepNumbers } from "../keep-numbers";
import { EmptyState } from "@wedly/ui-shared/ui";
import { SegmentedControl } from "@wedly/ui-shared/ui";
import { Skeleton } from "@wedly/ui-shared/ui";
import { StatusBox } from "@wedly/ui-shared/ui";
import { Toast, type ToastTone } from "@wedly/ui-shared/ui";
import { formatWon, judgeCustomer, type Judgment } from "../../customer-outcome/judgment";
import {
  certReviewNeeded,
  customerTermsOf,
  effectiveOutcomesOf,
  feePaidDatesOf,
  paidFeeSummaryOf,
  perfBreakdownOf,
  receivedDatesOf,
} from "../../customer-outcome/dashboard-view";
import { effectiveFeeClaimsOf, missingOutcomeInvoices } from "../../customer-outcome/fee-invoices";
import { isStaleWrite, type DashboardCustomer, type DashboardData } from "../../customer-outcome/types";
import CustomerOutcomeDrawer, { type TermsPatch } from "./CustomerOutcomeDrawer";
import SummaryView, { type SummaryFilters } from "./SummaryView";
import RatesView from "./RatesView";
import type { CustomerOutcomeEndpoints } from "./endpoints";
import {
  Chip,
  JUDGMENT_TONE,
  JudgmentChips,
  JudgmentDetails,
  blueThClass,
  bodyTdClass,
  buttonClass,
  feeState,
  inputClass,
  invoiceSummaryText,
  primaryButtonClass,
  partnerSelectControlClass,
  selectControlClass,
} from "./parts";

type View = "judge" | "sum" | "rate";
const VIEW_OPTIONS: Array<{ value: View; label: string }> = [
  { value: "judge", label: "고객사별 판단" },
  { value: "sum", label: "성과 모아 보기" },
  { value: "rate", label: "요율 설정" },
];
/** 파트너 화면은 요율을 고칠 수 없어 「요율 설정」 갈래가 없다. */
const PARTNER_VIEW_OPTIONS = VIEW_OPTIONS.filter((o) => o.value !== "rate");

/** 숫자 카드 순서(왼쪽부터 — NO.761, 환불 완료는 NO.800). 아래 목록 정렬은 judgeCustomer 의 rank 가 따로 정한다. */
const STAT_GROUPS = ["기간 남음", "환불 대상 아님", "환불 조건 충족", "판단 보류", "환불 완료"] as const;
type StatGroup = (typeof STAT_GROUPS)[number];

interface StatMeta {
  icon: ComponentType<{ className?: string }>;
  tileIdle: string;
  tileActive: string;
  valueClass: string;
}

const STAT_META: Record<StatGroup, StatMeta> = {
  "기간 남음": {
    icon: IoTime,
    tileIdle: "bg-wedly-bg-gray text-wedly-t2",
    tileActive: "bg-wedly-navy text-white",
    valueClass: "text-wedly-t1",
  },
  "환불 대상 아님": {
    icon: IoCheckmarkCircle,
    tileIdle: "bg-wedly-bg-blue text-wedly-accent-ink",
    tileActive: "bg-wedly-accent text-white",
    valueClass: "text-wedly-accent-ink",
  },
  "환불 조건 충족": {
    icon: IoAlertCircle,
    tileIdle: "bg-wedly-bg-red text-wedly-red-ink",
    tileActive: "bg-wedly-red text-white",
    valueClass: "text-wedly-red-ink",
  },
  "판단 보류": {
    icon: IoPauseCircle,
    tileIdle: "bg-wedly-gold text-wedly-navy",
    tileActive: "bg-wedly-gold text-wedly-navy",
    valueClass: "text-wedly-gold-ink",
  },
  "환불 완료": {
    icon: IoReceipt,
    tileIdle: "bg-wedly-bg-purple text-wedly-purple-ink",
    tileActive: "bg-wedly-purple text-white",
    valueClass: "text-wedly-purple-ink",
  },
};

/** 「판단 보류(…)」는 모두 판단 보류로 센다. */
function statGroupOf(label: string): StatGroup | null {
  if (label.startsWith("판단 보류")) return "판단 보류";
  return (STAT_GROUPS as readonly string[]).includes(label) ? (label as StatGroup) : null;
}

interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

const DB_SOURCE_ORDER = ["위들리", "하이브", "기존고객", "고용이음"];
const SALES_OWNER_ORDER = ["위들리", "하이브"];

function orderedOptions(values: string[], preferred: readonly string[]): string[] {
  const found = new Set(values.filter(Boolean));
  const head = preferred.filter((v) => found.has(v));
  const rest = [...found].filter((v) => !preferred.includes(v)).sort((a, b) => a.localeCompare(b, "ko"));
  return [...head, ...rest];
}

function DateStack({ dates }: { dates: string[] }) {
  if (dates.length === 0) return <span className="text-wedly-t2">—</span>;
  return (
    <div className="flex flex-col gap-0.5 whitespace-nowrap tabular-nums text-wedly-t1">
      {dates.map((d) => (
        <span key={d}>{d}</span>
      ))}
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-4" aria-label="고객사 성과 화면을 불러오는 중">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-9 w-72 rounded-full" />
        <Skeleton className="h-7 w-48 rounded-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {STAT_GROUPS.map((g) => (
          <div key={g} className="rounded-wedly-card border border-wedly-bd bg-white p-3.5 shadow-wedly-resting">
            <div className="flex items-center gap-3">
              <Skeleton variant="circle" className="h-9 w-9 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-5 w-14" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <Card padding="none">
        <div className="flex flex-wrap gap-2 border-b border-wedly-bd bg-wedly-bg-page/60 px-4 py-3">
          <Skeleton className="h-9 w-52 rounded-wedly-input" />
          <Skeleton className="h-9 w-32 rounded-wedly-input" />
          <Skeleton className="h-9 w-32 rounded-wedly-input" />
          <Skeleton className="h-9 w-32 rounded-wedly-input" />
        </div>
        <div className="space-y-3 p-4">
          <Skeleton className="h-8 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      </Card>
    </div>
  );
}

/** 자료를 주는 서버가 판정까지 계산해 실어 보낼 수 있다(파트너 앱 — 꾸러미 판이 달라도 판정이 같게). */
type ScreenCustomer = DashboardCustomer & { judgment?: Judgment };
type ScreenData = Omit<DashboardData, "customers"> & { customers: ScreenCustomer[] };

interface StaffScreenProps {
  partnerView?: false;
  endpoints: CustomerOutcomeEndpoints;
  /**
   * 서버 page.tsx 가 정한다(NO.764). "admin"(기본)은 지금까지처럼 저장까지,
   * "view"는 메뉴 권한 「보기」만 받은 직원 — 자료는 읽되 저장 단추·입력은 막고 저장 요청도 보내지 않는다.
   */
  access?: "view" | "admin";
}

interface PartnerScreenProps {
  /** 파트너 앱 화면 — 보기만 되고, 저장 단추·입력과 내부 메모 칸을 아예 그리지 않는다. */
  partnerView: true;
  endpoints: Pick<CustomerOutcomeEndpoints, "read">;
  /** 오른쪽 위 딱지 글 — 무엇만 보이는지(예: 「○○ 영업 고객사만 · 보기 전용」). */
  scopeLabel: string;
}

export type CustomerOutcomesScreenProps = StaffScreenProps | PartnerScreenProps;

export default function CustomerOutcomesScreen(props: CustomerOutcomesScreenProps) {
  const partnerView = props.partnerView === true;
  const readOnly = props.partnerView === true || props.access === "view";
  const readUrl = props.endpoints.read;
  const [data, setData] = useState<ScreenData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState<View>("judge");
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("");
  const [dbFilter, setDbFilter] = useState("");
  const [salesFilter, setSalesFilter] = useState("");
  const [statFilter, setStatFilter] = useState<StatGroup | "">("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [summaryFilters, setSummaryFilters] = useState<SummaryFilters | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((message: string, tone: ToastTone = "success") => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(readUrl, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error?.message ?? "자료를 불러오지 못했습니다.");
      setData(json.data as ScreenData);
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "자료를 불러오지 못했습니다.");
    }
  }, [readUrl]);
  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    return data.customers.map((c) => {
      const terms = customerTermsOf(c);
      const effectiveOutcomes = effectiveOutcomesOf(c);
      // 자료를 주는 서버가 옛 판이면 판단에 칩·세부 줄이 없다 — 같은 자료로 여기서 다시 계산한다(NO.918).
      const j = c.judgment?.chips ? c.judgment : judgeCustomer(terms, effectiveOutcomes, data.today, data.defaults);
      return {
        c,
        terms,
        j,
        receivedDates: receivedDatesOf(c),
        feePaidDates: feePaidDatesOf(c),
        // 받음·청구함 판정은 손 입력 + 클로브 계산서를 합친 청구로 한다.
        fee: feeState(j.successFee, effectiveFeeClaimsOf(c), paidFeeSummaryOf(c, data.defaults).settlementPaid, j.code === "refund-done"),
        missingInvoices: missingOutcomeInvoices(c),
        // 파트너에는 이 표시가 없고, 근거(certEvidence)도 비워 보낸다.
        certReview: !partnerView && certReviewNeeded(c, j),
      };
    });
  }, [data, partnerView]);

  const owners = useMemo(
    () => [...new Set(rows.map((r) => r.c.consultant).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko")),
    [rows],
  );

  const dbSources = useMemo(
    () => orderedOptions(rows.map((r) => r.c.dbSource), DB_SOURCE_ORDER),
    [rows],
  );

  const salesOwners = useMemo(
    () => orderedOptions(rows.map((r) => r.c.salesOwner), SALES_OWNER_ORDER),
    [rows],
  );

  const counts = useMemo(() => {
    const out: Record<StatGroup, number> = { "환불 조건 충족": 0, "판단 보류": 0, "기간 남음": 0, "환불 대상 아님": 0, "환불 완료": 0 };
    for (const r of rows) {
      const g = statGroupOf(r.j.label);
      if (g) out[g] += 1;
    }
    return out;
  }, [rows]);

  const visible = useMemo(() => {
    const q = query.trim();
    return rows
      .filter(
        (r) =>
          (!q || r.c.companyName.includes(q)) &&
          (!owner || r.c.consultant === owner) &&
          (!dbFilter || r.c.dbSource === dbFilter) &&
          (!salesFilter || r.c.salesOwner === salesFilter) &&
          (!statFilter || statGroupOf(r.j.label) === statFilter),
      )
      .sort((a, b) => a.j.rank - b.j.rank || (a.j.daysLeft ?? Number.MAX_SAFE_INTEGER) - (b.j.daysLeft ?? Number.MAX_SAFE_INTEGER));
  }, [rows, query, owner, dbFilter, salesFilter, statFilter]);

  /** 환불 대상 아님 보기에서는 1년 끝·남은 일수·계약금·진행 중 4개 열을 빼 성과·수금 열이 한눈에 들어오게 한다. */
  const compactNotRefund = statFilter === "환불 대상 아님";
  const colCount = compactNotRefund ? 12 : 16;
  const hasFilters = Boolean(query.trim() || owner || dbFilter || salesFilter || statFilter);

  function resetFilters() {
    setQuery("");
    setOwner("");
    setDbFilter("");
    setSalesFilter("");
    setStatFilter("");
  }

  async function saveTerms(customerKey: string, patch: TermsPatch, done: string): Promise<boolean> {
    // 보기 권한만 있으면 요청을 보내지 않는다(서버도 관리자 문에서 403).
    if (props.partnerView === true || readOnly) return false;
    const customer = data?.customers.find((c) => c.customerKey === customerKey);
    if (!customer) return false;
    try {
      const res = await fetch(props.endpoints.terms, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerKey, version: customer.terms.version, ...patch }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast(json?.error?.message ?? "저장하지 못했습니다. 잠시 뒤 다시 해 주세요.", "error");
        if (isStaleWrite(res.status)) await load();
        return false;
      }
      setData((d) =>
        d ? { ...d, customers: d.customers.map((c) => (c.customerKey === customerKey ? { ...c, terms: json.data } : c)) } : d,
      );
      showToast(done);
      return true;
    } catch {
      showToast("저장하지 못했습니다. 인터넷 연결을 확인해 주세요.", "error");
      return false;
    }
  }

  const opened = openKey ? rows.find((r) => r.c.customerKey === openKey) : undefined;

  if (!data) {
    if (!loadError) return <LoadingSkeleton />;
    return (
      <StatusBox tone="error" title="고객사 성과 자료를 불러오지 못했습니다">
        <span className="block break-keep">{loadError}</span>
        <button type="button" className={`${primaryButtonClass} mt-3`} onClick={() => void load()}>
          <IoRefresh className="h-4 w-4" aria-hidden="true" />
          다시 불러오기
        </button>
      </StatusBox>
    );
  }

  return (
    <div className="space-y-4">
      {readOnly && !partnerView && (
        <StatusBox tone="info" title="보기 권한만 있습니다">
          계약 조건·성공보수 요율 저장은 관리자만 할 수 있습니다.
        </StatusBox>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {partnerView ? (
          <div role="group" aria-label="보기 고르기" className="flex">
            <SegmentedControl options={PARTNER_VIEW_OPTIONS} value={view} onChange={(v) => setView(v as View)} />
          </div>
        ) : (
          <SegmentedControl options={VIEW_OPTIONS} value={view} onChange={(v) => setView(v as View)} />
        )}
        {view === "judge" && (
          <div className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-wedly-bd bg-white px-3 py-1 text-wedly-hint text-wedly-t2 shadow-sm">
            <IoCalendar className="h-3.5 w-3.5 text-wedly-accent" aria-hidden="true" />
            <span>
              {props.partnerView === true ? props.scopeLabel : readOnly ? "보기 전용" : "대표·관리자 전용"} · 오늘 {data.today} 기준
            </span>
          </div>
        )}
      </div>

      {view === "judge" && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {STAT_GROUPS.map((g) => {
              const on = statFilter === g;
              const meta = STAT_META[g];
              const Icon = meta.icon;
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setStatFilter(on ? "" : g)}
                  className={`group flex items-center gap-3 rounded-wedly-card border px-3.5 py-3 text-left shadow-wedly-resting transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2 ${
                    on
                      ? "border-wedly-accent bg-wedly-bg-blue/30 ring-2 ring-wedly-accent/25"
                      : "border-wedly-bd bg-white hover:border-wedly-bd-blue hover:bg-wedly-bg-page/60"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-sm transition-colors duration-150 ${
                      on ? meta.tileActive : meta.tileIdle
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-wedly-label font-medium text-wedly-t2">{g}</span>
                    <span className={`mt-0.5 block text-wedly-value font-bold tracking-tight tabular-nums ${meta.valueClass}`}>
                      {counts[g]}곳
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <Card padding="none">
            <div className="space-y-2.5 border-b border-wedly-bd bg-wedly-bg-page/60 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56 max-w-full">
                  <IoSearch
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-wedly-muted"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchRef}
                    aria-label="업체명 찾기"
                    placeholder="업체명 찾기"
                    autoComplete={partnerView ? "off" : undefined}
                    className={`${inputClass} w-full pl-9 pr-8`}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label="업체명 지우기"
                      onClick={() => {
                        setQuery("");
                        if (partnerView) searchRef.current?.focus();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-wedly-muted transition-colors duration-150 hover:text-wedly-t1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent"
                    >
                      <IoCloseCircle className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <CustomSelect
                  aria-label="담당"
                  openAtSelected={partnerView}
                  listFitsContent={partnerView}
                  className="w-36"
                  controlClassName={partnerView ? partnerSelectControlClass : selectControlClass}
                  value={owner}
                  onChange={setOwner}
                  options={[{ value: "", label: "담당 전체" }, ...owners.map((o) => ({ value: o, label: o }))]}
                />
                <CustomSelect
                  aria-label="DB 구분"
                  openAtSelected={partnerView}
                  listFitsContent={partnerView}
                  className="w-32"
                  controlClassName={partnerView ? partnerSelectControlClass : selectControlClass}
                  value={dbFilter}
                  onChange={setDbFilter}
                  options={[{ value: "", label: "DB 전체" }, ...dbSources.map((s) => ({ value: s, label: s }))]}
                />
                {!partnerView && (
                  <CustomSelect
                    aria-label="영업담당"
                    className="w-36"
                    controlClassName={selectControlClass}
                    value={salesFilter}
                    onChange={setSalesFilter}
                    options={[{ value: "", label: "영업담당 전체" }, ...salesOwners.map((s) => ({ value: s, label: s }))]}
                  />
                )}
                {/* 파트너 화면은 승인 시안대로 단추를 늘 두고 거른 것이 없으면 못 누르게 한다. */}
                {(hasFilters || partnerView) && (
                  <button type="button" className={buttonClass} disabled={!hasFilters} onClick={resetFilters}>
                    <IoRefresh className="h-3.5 w-3.5" aria-hidden="true" />
                    필터 초기화
                  </button>
                )}
                <span className="ml-auto inline-flex items-center rounded-full border border-wedly-bd bg-white px-2.5 py-1 text-wedly-hint font-medium tabular-nums text-wedly-t2">
                  {hasFilters ? `${visible.length} / ${rows.length}곳` : `전체 ${rows.length}곳`}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-wedly-hint text-wedly-t2">
                {compactNotRefund ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-wedly-accent-ink break-keep">
                    <IoCheckmarkCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    환불 대상 아님 보기 — 1년 끝·남은 일수·계약금·진행 중 열을 숨겨 성과·수금 내역에 집중합니다
                  </span>
                ) : (
                  <span className="break-keep">
                    정렬: 환불 조건 충족(미처리) → 판단 보류 → 1년 끝 30일 이내 → 남은 일수 적은 순 · 환불 완료 맨 아래
                  </span>
                )}
                <span className="text-wedly-t2 break-keep">
                  {partnerView
                    ? "행을 누르면 오른쪽 옆 창에서 판단 근거·계약·성과·청구 기록을 볼 수 있습니다(보기 전용)"
                    : readOnly
                      ? "행을 누르면 오른쪽 상세창에서 계약·정산·청구 기록을 볼 수 있습니다"
                      : "행을 누르면 오른쪽 상세창에서 계약·정산·청구 기록을 관리할 수 있습니다"}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className={`w-full border-collapse ${compactNotRefund ? "min-w-[1260px]" : "min-w-[1640px]"}`}>
                <thead className="bg-wedly-accent text-wedly-tablehead text-white">
                  <tr>
                    <th className={blueThClass}>업체명</th>
                    <th className={blueThClass}>DB 구분</th>
                    <th className={blueThClass}>영업담당</th>
                    <th className={blueThClass}>담당</th>
                    <th className={blueThClass}>계약일</th>
                    <th className={blueThClass}>환불 판단</th>
                    <th className={blueThClass}>판단 근거</th>
                    <th className={blueThClass}>세부 내용</th>
                    {!compactNotRefund && (
                      <>
                        <th className={blueThClass}>1년 끝</th>
                        <th className={`${blueThClass} text-right`}>남은 일수</th>
                        <th className={`${blueThClass} text-right`}>계약금</th>
                      </>
                    )}
                    <th className={`${blueThClass} text-right`}>성과금액</th>
                    <th className={blueThClass}>수령일</th>
                    {!compactNotRefund && <th className={`${blueThClass} text-right`}>진행 중</th>}
                    <th className={`${blueThClass} text-right`}>성공보수</th>
                    <th className={blueThClass}>성공보수 수금일</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={colCount} className="p-6">
                        <EmptyState
                          className={partnerView ? "[&>p+p]:text-wedly-t2" : undefined}
                          title="맞는 고객사가 없습니다."
                          description={hasFilters ? "적용한 검색어나 필터를 풀면 전체 고객사 목록을 볼 수 있습니다." : "표시할 계약 고객사가 아직 없습니다."}
                          action={
                            hasFilters ? (
                              <button type="button" className={buttonClass} onClick={resetFilters}>
                                <IoRefresh className="h-3.5 w-3.5" aria-hidden="true" />
                                필터 초기화
                              </button>
                            ) : undefined
                          }
                        />
                      </td>
                    </tr>
                  )}
                  {visible.map(({ c, j, receivedDates, feePaidDates, fee, missingInvoices, certReview }) => {
                    const byBucket = perfBreakdownOf(j);
                    const hasPerf = j.perfTotal > 0;
                    return (
                      <tr
                        key={c.customerKey}
                        tabIndex={0}
                        className="cursor-pointer bg-white transition-colors duration-150 even:bg-wedly-bg-page/45 hover:bg-wedly-bg-blue/35 focus-visible:bg-wedly-bg-blue/35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-wedly-accent"
                        onClick={() => setOpenKey(c.customerKey)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setOpenKey(c.customerKey);
                          }
                        }}
                      >
                        <td className={`${bodyTdClass} min-w-[140px] max-w-[210px] break-keep`}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <b className="font-semibold text-wedly-t1">{c.companyName}</b>
                            {c.extraContract && <Chip tone="gray">추가 계약 있음</Chip>}
                            {certReview && <Chip tone="warn">기업인증 계약 확인 필요</Chip>}
                          </div>
                        </td>
                        <td className={`${bodyTdClass} whitespace-nowrap`}>
                          {c.dbSource ? <Chip tone="gray">{c.dbSource}</Chip> : <span className="text-wedly-t2">—</span>}
                        </td>
                        <td className={`${bodyTdClass} whitespace-nowrap font-medium`}>
                          {c.salesOwner || <span className="font-normal text-wedly-t2">—</span>}
                        </td>
                        <td className={`${bodyTdClass} whitespace-nowrap`}>
                          {c.consultant ? (
                            <div className="flex flex-col">
                              <span className="font-medium text-wedly-t1">{c.consultant}</span>
                              {c.consultTeam && <span className="text-wedly-hint text-wedly-t2">{c.consultTeam}</span>}
                            </div>
                          ) : (
                            <span className="text-wedly-t2">{c.consultTeam || "—"}</span>
                          )}
                        </td>
                        <td className={`${bodyTdClass} whitespace-nowrap tabular-nums text-wedly-t2`}>
                          {c.contractDate ?? <span className="text-wedly-t2">—</span>}
                        </td>
                        <td className={`${bodyTdClass} whitespace-nowrap`}>
                          <Chip tone={JUDGMENT_TONE[j.code]}>{j.label}</Chip>
                        </td>
                        <td className={`${bodyTdClass} min-w-[150px] max-w-[220px]`}>
                          <JudgmentChips judgment={j} />
                        </td>
                        <td className={`${bodyTdClass} min-w-[260px] max-w-[360px] ${partnerView ? "leading-[18px]" : "leading-snug"} text-wedly-t2`}>
                          <JudgmentDetails judgment={j} clamp />
                        </td>
                        {!compactNotRefund && (
                          <>
                            <td className={`${bodyTdClass} whitespace-nowrap tabular-nums text-wedly-t2`}>
                              {j.yearEnd ?? <span className="text-wedly-t2">—</span>}
                            </td>
                            <td className={`${bodyTdClass} whitespace-nowrap text-right tabular-nums`}>
                              {j.daysLeft == null ? (
                                <span className="text-wedly-t2">—</span>
                              ) : j.daysLeft > 0 ? (
                                <span className={j.daysLeft <= 30 ? "font-semibold text-wedly-gold-ink" : "text-wedly-t2"}>
                                  {j.daysLeft}일
                                </span>
                              ) : (
                                <span className="font-semibold text-wedly-red-ink">{Math.abs(j.daysLeft)}일 지남</span>
                              )}
                            </td>
                            <td className={`${bodyTdClass} whitespace-nowrap text-right tabular-nums text-wedly-t2`}>
                              {c.contractFee != null ? formatWon(c.contractFee) : <span className="text-wedly-t2">—</span>}
                            </td>
                          </>
                        )}
                        <td className={`${bodyTdClass} text-right tabular-nums${partnerView ? " min-w-[168px]" : ""}`}>
                          <b className={`whitespace-nowrap ${hasPerf ? "font-semibold text-wedly-t1" : "font-normal text-wedly-t2"}`}>
                            {formatWon(j.perfTotal)}
                          </b>
                          {byBucket && <div className="mt-0.5 text-wedly-hint text-wedly-t2 break-keep">{keepNumbers(byBucket)}</div>}
                        </td>
                        <td className={bodyTdClass}>
                          <DateStack dates={receivedDates} />
                        </td>
                        {!compactNotRefund && (
                          <td className={`${bodyTdClass} whitespace-nowrap text-right tabular-nums`}>
                            {j.pendingAmount ? (
                              <span className="font-medium text-wedly-t1">{formatWon(j.pendingAmount)}</span>
                            ) : (
                              <span className="text-wedly-t2">—</span>
                            )}
                          </td>
                        )}
                        <td className={`${bodyTdClass} whitespace-nowrap text-right tabular-nums`}>
                          {j.successFee ? (
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <span className="font-semibold text-wedly-t1">{formatWon(j.successFee)}</span>{" "}
                              {fee && <Chip tone={fee.tone}>{fee.label}</Chip>}
                            </span>
                          ) : (
                            <span className="text-wedly-t2">—</span>
                          )}
                          {missingInvoices.length > 0 && (
                            <div className="mt-1 flex flex-col items-end gap-0.5">
                              <Chip tone="warn">성과 기록 없음</Chip>
                              <span className="text-wedly-hint text-wedly-t2">{invoiceSummaryText(missingInvoices)}</span>
                            </div>
                          )}
                        </td>
                        <td className={bodyTdClass}>
                          <DateStack dates={feePaidDates} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {view === "sum" && (
        <SummaryView
          data={data}
          onOpen={(key) => setOpenKey(key)}
          partnerView={partnerView}
          // 파트너만 갈래를 오가도 고른 값을 이어 쓴다. 직원 화면은 예전처럼 열 때마다 처음 값이다.
          initialFilters={partnerView ? summaryFilters : null}
          onFiltersChange={partnerView ? setSummaryFilters : undefined}
        />
      )}

      {view === "rate" && props.partnerView !== true && (
        <RatesView
          endpoint={props.endpoints.feeRates}
          data={data}
          onSaved={(rates) => {
            // 바로 새 요율로 계산하고, 마지막 저장 시각·저장한 사람은 다시 불러와 맞춘다.
            setData((d) => (d ? { ...d, defaults: rates } : d));
            void load();
            showToast("저장했습니다 — 고객사별 성공보수를 다시 계산했습니다");
          }}
          onToast={showToast}
          readOnly={readOnly}
        />
      )}

      {opened && (
        <CustomerOutcomeDrawer
          customer={opened.c}
          terms={opened.terms}
          judgment={opened.j}
          today={data.today}
          defaults={data.defaults}
          feeInvoicesSyncedAt={data.feeInvoicesSyncedAt}
          onClose={() => setOpenKey(null)}
          onSave={(patch, done) => saveTerms(opened.c.customerKey, patch, done)}
          onToast={showToast}
          readOnly={readOnly}
          partnerView={partnerView}
        />
      )}

      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[60] flex justify-center px-4">
          <Toast key={toast.id} tone={toast.tone}>
            {toast.message}
          </Toast>
        </div>
      )}
    </div>
  );
}
