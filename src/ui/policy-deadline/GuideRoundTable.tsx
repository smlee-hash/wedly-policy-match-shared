"use client";

// 「전체 안내 현황」(NO.1061) — 상태 거르기와 업체별 표.
import { useEffect, useState } from "react";
import type { GuideCompanyStatus, GuideRoundRow } from "../../serve/policy-deadline/guide-types";
import type { ScopeFilter } from "../../serve/policy-deadline/types";
import { Badge } from "../Badge";
import GuideRoundProgress from "./GuideRoundProgress";
import { CellName, FLOW_TABLE, FULL_CELL, GuideEmpty, GuideLoadFailed, GuideLoading, pillClass, useGuideRead } from "./GuideStates";
import { sectionCardClass } from "./classes";
import { fetchGuideRound } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { BOARD_COPY, ROUND_COPY } from "./guide-copy";
import { roundCells, sortRoundRows } from "./guide-view";

const STATUS: { value: GuideCompanyStatus; label: string; tone: "blue" | "green" | "yellow" | "default" }[] = [
  { value: "today", label: ROUND_COPY.status.today, tone: "blue" },
  { value: "waiting", label: ROUND_COPY.status.waiting, tone: "yellow" },
  { value: "done", label: ROUND_COPY.status.done, tone: "green" },
  { value: "empty", label: ROUND_COPY.status.empty, tone: "default" },
];
const HEADS = ROUND_COPY.heads;
const CELL = "border-t border-wedly-bg-gray px-3 py-2 align-middle";

function Line({ row }: { row: GuideRoundRow }) {
  const status = STATUS.find((s) => s.value === row.status) ?? STATUS[1];
  const cells = roundCells(row);
  return (
    <tr>
      <td className={`${CELL} font-semibold`}>{row.companyName}</td>
      <td className={`${CELL} whitespace-nowrap`}>
        <Badge variant={status.tone}>{status.label}</Badge>
      </td>
      <td className={`${CELL} whitespace-nowrap`}>
        <CellName>{HEADS[2]}</CellName>
        {cells.lastGuided}
      </td>
      <td className={`${CELL} ${cells.guided === ROUND_COPY.cells.none ? "max-[861px]:hidden" : FULL_CELL}`}>
        <CellName>{HEADS[3]}</CellName>
        {cells.guided}
      </td>
      <td className={`${CELL} whitespace-nowrap`}>
        <CellName>{HEADS[4]}</CellName>
        {cells.next}
      </td>
    </tr>
  );
}

export default function GuideRoundTable({
  endpoints,
  scope,
  owner,
  revision,
  onOwners,
}: {
  endpoints: DeadlineEndpoints;
  scope?: ScopeFilter;
  owner: string;
  revision: number;
  /** 담당 고르기 칸에 쓸 이름 — 읽은 뒤 위로 올린다. */
  onOwners: (owners: string[]) => void;
}) {
  const [filter, setFilter] = useState<GuideCompanyStatus | "">("");
  const read = useGuideRead((signal) => fetchGuideRound(endpoints, { scope, owner }, signal), JSON.stringify([scope ?? "", owner, revision]));
  const owners = read.data?.owners;

  useEffect(() => {
    if (owners) onOwners(owners);
  }, [owners]);

  if (read.error) return <GuideLoadFailed message={read.error} onRetry={read.retry} />;
  if (!read.data) return <GuideLoading label={ROUND_COPY.loading} />;
  const rows = sortRoundRows(read.data.rows);
  if (rows.length === 0) return <GuideEmpty title={read.data.owners.length === 0 ? BOARD_COPY.noCompanies : ROUND_COPY.empty} />;
  const filters = [{ value: "" as const, label: ROUND_COPY.all }, ...STATUS];
  const shown = filter ? rows.filter((row) => row.status === filter) : rows;
  return (
    <div className={sectionCardClass("none", "min-w-0 overflow-hidden break-keep")}>
      {read.data.round && (
        <div className="border-b border-wedly-bd p-4">
          <GuideRoundProgress round={read.data.round} />
        </div>
      )}
      <div role="group" aria-label={ROUND_COPY.filterLabel} className="flex flex-wrap gap-1.5 px-4 py-3">
        {filters.map((item) => (
          <button key={item.value || "all"} type="button" aria-pressed={filter === item.value} className={pillClass(filter === item.value)} onClick={() => setFilter(item.value)}>
            {ROUND_COPY.filterCount(item.label, item.value ? rows.filter((row) => row.status === item.value).length : rows.length)}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
          <table className={`w-full min-[861px]:min-w-[760px] ${FLOW_TABLE} border-collapse text-left text-wedly-sub text-wedly-t1`}>
            <thead className="bg-wedly-accent text-wedly-tablehead text-white">
              <tr>
                {HEADS.map((head) => (
                  <th key={head} scope="col" className="whitespace-nowrap px-3 py-2 text-left font-semibold">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <Line key={row.customerKey} row={row} />
              ))}
            </tbody>
          </table>
      </div>
    </div>
  );
}
