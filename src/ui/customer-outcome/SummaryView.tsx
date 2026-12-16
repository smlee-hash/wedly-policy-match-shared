"use client";

/**
 * 성과 모아 보기(NO.722) — 기간(수령일·단계 날짜)·담당·소속·종류로 거른 수령 완료·진행 중·30일 넘게 멈춘 건.
 * 「확인 필요」 줄은 확인 전이라 세지 않는다. 멈춘 건은 기간과 상관없이 지금 멈춘 줄을 모두 보여 준다.
 */
import { useMemo, useState } from "react";
import { IoCheckmarkCircle, IoHourglass, IoLayers, IoPeople, IoWarning } from "react-icons/io5";
import { Card } from "./Card";
import CustomSelect from "../CustomSelect";
import { EmptyState } from "@wedly/ui-shared/ui";
import {
  KIND_LABEL,
  OUTCOME_KINDS,
  STAGE_LABEL,
  daysBetween,
  formatWon,
  pickOutcomes,
  type OutcomeKind,
} from "../../customer-outcome/judgment";
import type { DashboardData, OutcomeDto, OutcomeRow } from "../../customer-outcome/types";
import { blueThClass, bodyTdClass, inputClass, partnerSelectControlClass, selectControlClass } from "./parts";

/** 「성과 모아 보기」에서 고른 거르기 값. */
export interface SummaryFilters {
  from: string;
  to: string;
  owner: string;
  affiliation: string;
  kind: OutcomeKind | "";
}

interface Props {
  data: DashboardData;
  onOpen: (customerKey: string) => void;
  /** 파트너 화면 — 담당자별 성과 비교(「담당별」 표)는 그리지 않는다. */
  partnerView?: boolean;
  /** 처음 보일 거르기 값. 없으면 올해 1월 1일부터 오늘까지·전체. */
  initialFilters?: SummaryFilters | null;
  /** 거르기를 바꿀 때마다 부른다 — 갈래를 떠났다 돌아와도 값을 이어 쓰려는 쪽이 기억한다. */
  onFiltersChange?: (filters: SummaryFilters) => void;
}

const AFFILIATION_ORDER = ["위들리", "컨설턴트", "일루아"];

type Row = OutcomeRow & { line: OutcomeDto };

const num = "text-right tabular-nums whitespace-nowrap";
const labelClass = "flex flex-col gap-1 text-wedly-label font-semibold text-wedly-t2";
const ALL_OPTION = { value: "", label: "전체" };

function sum(list: Row[]): number {
  return list.reduce((s, r) => s + (r.line.amount ?? 0), 0);
}

export default function SummaryView({ data, onOpen, partnerView = false, initialFilters, onFiltersChange }: Props) {
  const filterControlClass = partnerView ? `${partnerSelectControlClass} font-semibold` : `${selectControlClass} font-normal`;
  const headIcon = partnerView ? "h-3.5 w-3.5" : "h-4 w-4";
  /** 강조색 칸. 한 칸에 글자색이 둘이면 검정이 이기므로 파트너 칸은 색을 바꿔 끼운다. */
  const toneTd = (tone: string, weight = "") =>
    (partnerView ? [bodyTdClass.replace("text-wedly-t1", tone), num, weight] : [bodyTdClass, num, weight, tone]).filter(Boolean).join(" ");
  const [filters, setFilters] = useState<SummaryFilters>(
    () => initialFilters ?? { from: `${data.today.slice(0, 4)}-01-01`, to: data.today, owner: "", affiliation: "", kind: "" },
  );
  const { from, to, owner, affiliation, kind } = filters;
  const change = (patch: Partial<SummaryFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    onFiltersChange?.(next);
  };

  const allRows = useMemo<Row[]>(() => data.outcomeRows.map((r) => ({ ...r, line: r.outcome })), [data.outcomeRows]);
  const customerKeys = useMemo(() => new Set(data.customers.map((c) => c.customerKey)), [data.customers]);

  const owners = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of allRows) if (r.owner && !map.has(r.owner)) map.set(r.owner, r.affiliation);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b, "ko"));
  }, [allRows]);

  const affiliations = useMemo(() => {
    const found = new Set(allRows.map((r) => r.affiliation).filter(Boolean));
    const known = AFFILIATION_ORDER.filter((a) => found.has(a));
    const rest = [...found].filter((a) => !AFFILIATION_ORDER.includes(a)).sort((a, b) => a.localeCompare(b, "ko"));
    return [...known, ...rest];
  }, [allRows]);

  const picks = useMemo(
    () =>
      pickOutcomes(
        allRows,
        { from: from || undefined, to: to || undefined, owner: owner || undefined, affiliation: affiliation || undefined, kind: kind || undefined },
        data.today,
      ),
    [allRows, from, to, owner, affiliation, kind, data.today],
  );

  const kindRows = OUTCOME_KINDS.map((k) => ({
    kind: k,
    received: picks.received.filter((r) => r.line.kind === k),
    pending: picks.pending.filter((r) => r.line.kind === k),
  })).filter((k) => k.received.length || k.pending.length);

  const ownerRows = useMemo(() => {
    const map = new Map<string, { owner: string; affiliation: string; received: Row[]; pending: Row[] }>();
    for (const [list, slot] of [
      [picks.received, "received"],
      [picks.pending, "pending"],
    ] as const) {
      for (const r of list) {
        const key = `${r.owner}|${r.affiliation}`;
        const entry = map.get(key) ?? { owner: r.owner, affiliation: r.affiliation, received: [], pending: [] };
        entry[slot].push(r);
        map.set(key, entry);
      }
    }
    return [...map.values()].sort((a, b) => a.owner.localeCompare(b.owner, "ko") || a.affiliation.localeCompare(b.affiliation, "ko"));
  }, [picks]);

  return (
    <div className="space-y-4">
      <Card padding="sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className={labelClass}>
            기간(수령일·단계 날짜)
            <div className="flex items-center gap-1.5 font-normal">
              <input type="date" aria-label="기간 시작" className={`${inputClass} min-w-0 flex-1`} value={from} onChange={(e) => change({ from: e.target.value })} />
              <span className="text-wedly-muted">~</span>
              <input type="date" aria-label="기간 끝" className={`${inputClass} min-w-0 flex-1`} value={to} onChange={(e) => change({ to: e.target.value })} />
            </div>
          </div>
          <label className={labelClass}>
            담당 컨설턴트
            <CustomSelect
              aria-label="담당 컨설턴트"
              openAtSelected={partnerView}
              listFitsContent={partnerView}
              controlClassName={filterControlClass}
              value={owner}
              onChange={(value) => change({ owner: value })}
              options={[ALL_OPTION, ...owners.map(([name, aff]) => ({ value: name, label: aff ? `${name} (${aff})` : name }))]}
            />
          </label>
          <label className={labelClass}>
            소속
            <CustomSelect
              aria-label="소속"
              openAtSelected={partnerView}
              listFitsContent={partnerView}
              controlClassName={filterControlClass}
              value={affiliation}
              onChange={(value) => change({ affiliation: value })}
              options={[ALL_OPTION, ...affiliations.map((a) => ({ value: a, label: a }))]}
            />
          </label>
          <label className={labelClass}>
            종류
            <CustomSelect
              aria-label="종류"
              openAtSelected={partnerView}
              listFitsContent={partnerView}
              controlClassName={filterControlClass}
              value={kind}
              onChange={(value) => change({ kind: value as OutcomeKind | "" })}
              options={[ALL_OPTION, ...OUTCOME_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))]}
            />
          </label>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3 rounded-wedly-card border border-wedly-bd bg-white px-4 py-3.5 shadow-wedly-resting">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-wedly-accent text-white shadow-sm" aria-hidden="true">
            <IoCheckmarkCircle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="text-wedly-label font-medium text-wedly-t2">수령 완료</div>
            <div className="mt-0.5 text-wedly-value font-bold tracking-tight tabular-nums text-wedly-t1">
              {picks.received.length}건 · {formatWon(sum(picks.received))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-wedly-card border border-wedly-bd bg-white px-4 py-3.5 shadow-wedly-resting">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-wedly-bg-gray text-wedly-navy shadow-sm" aria-hidden="true">
            <IoHourglass className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="text-wedly-label font-medium text-wedly-t2">진행 중(선정·보증 완료)</div>
            <div className="mt-0.5 text-wedly-value font-bold tracking-tight tabular-nums text-wedly-t1">
              {picks.pending.length}건 · {formatWon(sum(picks.pending))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-wedly-card border border-wedly-bd bg-white px-4 py-3.5 shadow-wedly-resting">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-wedly-gold text-wedly-navy shadow-sm" aria-hidden="true">
            <IoWarning className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="text-wedly-label font-medium text-wedly-t2">30일 넘게 멈춘 건</div>
            <div className="mt-0.5 text-wedly-value font-bold tracking-tight tabular-nums text-wedly-gold-ink">{picks.stuck.length}건</div>
          </div>
        </div>
      </div>

      <Card padding="none">
        <div className="flex items-center gap-2.5 border-b border-wedly-bd bg-wedly-bg-page/60 px-4 py-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-wedly-accent text-white shadow-sm" aria-hidden="true">
            <IoLayers className={headIcon} />
          </span>
          <h2 className="text-wedly-section font-semibold text-wedly-t1">종류별</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead className="bg-wedly-accent text-wedly-tablehead text-white">
              <tr>
                <th className={blueThClass}>종류</th>
                <th className={`${blueThClass} text-right`}>수령 완료 건수</th>
                <th className={`${blueThClass} text-right`}>수령 완료 금액</th>
                <th className={`${blueThClass} text-right`}>진행 중 건수</th>
                <th className={`${blueThClass} text-right`}>진행 중 금액</th>
              </tr>
            </thead>
            <tbody>
              {kindRows.map((k) => (
                <tr key={k.kind} className="even:bg-wedly-bg-page/45">
                  <td className={`${bodyTdClass} font-medium`}>{KIND_LABEL[k.kind]}</td>
                  <td className={`${bodyTdClass} ${num}`}>{k.received.length}</td>
                  <td className={`${bodyTdClass} ${num} font-medium`}>{k.kind === "cert" ? "—" : formatWon(sum(k.received))}</td>
                  <td className={`${bodyTdClass} ${num}`}>{k.pending.length}</td>
                  <td className={`${bodyTdClass} ${num}`}>{formatWon(sum(k.pending))}</td>
                </tr>
              ))}
              <tr className={`${partnerView ? "bg-wedly-bg-page/70" : "bg-wedly-bg-gray/70"} font-bold`}>
                <td className={bodyTdClass}>합계</td>
                <td className={`${bodyTdClass} ${num}`}>{picks.received.length}</td>
                <td className={toneTd("text-wedly-accent-ink")}>{formatWon(sum(picks.received))}</td>
                <td className={`${bodyTdClass} ${num}`}>{picks.pending.length}</td>
                <td className={`${bodyTdClass} ${num}`}>{formatWon(sum(picks.pending))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {!partnerView && (
        <Card padding="none">
          <div className="flex items-center gap-2.5 border-b border-wedly-bd bg-wedly-bg-page/60 px-4 py-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-wedly-navy text-white shadow-sm" aria-hidden="true">
              <IoPeople className="h-4 w-4" />
            </span>
            <h2 className="text-wedly-section font-semibold text-wedly-t1">담당별</h2>
          </div>
          <div className="overflow-x-auto">
            {ownerRows.length === 0 ? (
              <div className="p-4">
                <EmptyState title="이 조건에 맞는 성과가 없습니다." description="기간이나 담당 필터를 넓혀서 다시 확인해 보세요." />
              </div>
            ) : (
              <table className="w-full border-collapse">
                <thead className="bg-wedly-accent text-wedly-tablehead text-white">
                  <tr>
                    <th className={blueThClass}>담당</th>
                    <th className={blueThClass}>소속</th>
                    <th className={`${blueThClass} text-right`}>수령 완료 건수</th>
                    <th className={`${blueThClass} text-right`}>수령 완료 금액</th>
                    <th className={`${blueThClass} text-right`}>진행 중 금액</th>
                  </tr>
                </thead>
                <tbody>
                  {ownerRows.map((o) => (
                    <tr key={`${o.owner}|${o.affiliation}`} className="even:bg-wedly-bg-page/45">
                      <td className={`${bodyTdClass} font-medium`}>{o.owner || "담당 없음"}</td>
                      <td className={`${bodyTdClass} text-wedly-t2`}>{o.affiliation || "—"}</td>
                      <td className={`${bodyTdClass} ${num}`}>{o.received.length}</td>
                      <td className={`${bodyTdClass} ${num} font-medium`}>{formatWon(sum(o.received))}</td>
                      <td className={`${bodyTdClass} ${num}`}>{formatWon(sum(o.pending))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      )}

      <Card padding="none">
        <div className="flex items-center gap-2.5 border-b border-wedly-bd bg-wedly-bg-page/60 px-4 py-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-wedly-gold text-wedly-navy shadow-sm" aria-hidden="true">
            <IoWarning className={headIcon} />
          </span>
          <h2 className="text-wedly-section font-semibold text-wedly-t1">선정·보증 완료 뒤 30일 넘게 「수령 완료」로 안 바뀐 건</h2>
        </div>
        <div className="overflow-x-auto">
          {picks.stuck.length === 0 ? (
            <div className="p-4">
              <EmptyState title="30일 넘게 멈춘 건이 없습니다." description="현재 선정·보증 이후 장기 지연된 성과 건이 없습니다." />
            </div>
          ) : (
            <table className="w-full min-w-[820px] border-collapse">
              <thead className="bg-wedly-accent text-wedly-tablehead text-white">
                <tr>
                  <th className={blueThClass}>업체</th>
                  <th className={blueThClass}>종류·정책명</th>
                  <th className={blueThClass}>단계</th>
                  <th className={blueThClass}>그 단계 날짜</th>
                  <th className={`${blueThClass} text-right`}>지난 일수</th>
                  <th className={`${blueThClass} text-right`}>금액</th>
                  <th className={blueThClass}>담당</th>
                </tr>
              </thead>
              <tbody>
                {picks.stuck.map((r) => {
                  const date = r.line.guaranteedAt || r.line.selectedAt;
                  const canOpen = customerKeys.has(r.line.customerKey);
                  return (
                    <tr
                      key={r.line.id}
                      tabIndex={canOpen ? 0 : undefined}
                      className={
                        canOpen
                          ? "cursor-pointer transition-colors duration-150 even:bg-wedly-bg-page/45 hover:bg-wedly-bg-blue/35 focus-visible:bg-wedly-bg-blue/35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-wedly-accent"
                          : "even:bg-wedly-bg-page/45"
                      }
                      onClick={canOpen ? () => onOpen(r.line.customerKey) : undefined}
                      onKeyDown={
                        canOpen
                          ? (e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                onOpen(r.line.customerKey);
                              }
                            }
                          : undefined
                      }
                    >
                      <td className={`${bodyTdClass} break-keep`}>
                        <b className="font-semibold text-wedly-t1">{r.companyName}</b>
                      </td>
                      <td className={`${bodyTdClass} break-keep`}>
                        {KIND_LABEL[r.line.kind]}
                        {r.line.policyName && <div className="text-wedly-hint text-wedly-t2">{r.line.policyName}</div>}
                      </td>
                      <td className={`${bodyTdClass} whitespace-nowrap`}>{STAGE_LABEL[r.line.stage]}</td>
                      <td className={`${bodyTdClass} whitespace-nowrap tabular-nums text-wedly-t2`}>{date ?? "—"}</td>
                      <td className={toneTd("text-wedly-gold-ink", "font-bold")}>{date ? `${daysBetween(date, data.today)}일` : "—"}</td>
                      <td className={`${bodyTdClass} ${num} font-medium`}>{formatWon(r.line.amount)}</td>
                      <td className={`${bodyTdClass} whitespace-nowrap text-wedly-t2`}>
                        {[r.owner, r.affiliation].filter(Boolean).join(" · ") || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
