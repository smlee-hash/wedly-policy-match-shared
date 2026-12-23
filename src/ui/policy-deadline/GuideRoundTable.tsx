"use client";

// 「이번 바퀴 전체」(NO.1061) — 상태 거르기와 업체별 표.
import { useEffect, useState } from "react";
import type { GuideCompanyStatus, GuideRoundRow } from "../../serve/policy-deadline/guide-types";
import type { ScopeFilter } from "../../serve/policy-deadline/types";
import { Badge } from "../Badge";
import { GuideEmpty, GuideLoadFailed, GuideLoading, pillClass, useGuideRead } from "./GuideStates";
import { sectionCardClass } from "./classes";
import { fetchGuideRound } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { roundCells } from "./guide-view";

const STATUS: { value: GuideCompanyStatus; label: string; tone: "blue" | "green" | "yellow" | "default" }[] = [
  { value: "today", label: "오늘", tone: "blue" },
  { value: "done", label: "끝", tone: "green" },
  { value: "waiting", label: "순서 대기", tone: "yellow" },
  { value: "empty", label: "안내할 정책 없음", tone: "default" },
];
const HEADS = ["업체", "상태", "마지막 안내", "안내한 정책", "다음 연락일"];
const CELL = "border-t border-wedly-bg-gray px-3 py-2 align-middle";

function Line({ row }: { row: GuideRoundRow }) {
  const status = STATUS.find((s) => s.value === row.status) ?? STATUS[2];
  const cells = roundCells(row);
  return (
    <tr>
      <td className={`${CELL} font-semibold`}>{row.companyName}</td>
      <td className={`${CELL} whitespace-nowrap`}>
        <Badge variant={status.tone}>{status.label}</Badge>
      </td>
      <td className={`${CELL} whitespace-nowrap`}>{cells.lastGuided}</td>
      <td className={CELL}>{cells.guided}</td>
      <td className={`${CELL} whitespace-nowrap`}>{cells.next}</td>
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
  if (!read.data) return <GuideLoading label="이번 바퀴 현황을 불러오는 중입니다." />;
  const rows = read.data.rows;
  if (rows.length === 0) return <GuideEmpty title="이번 바퀴 현황이 아직 없습니다." />;
  const filters = [{ value: "" as const, label: "전체" }, ...STATUS];
  const shown = filter ? rows.filter((row) => row.status === filter) : rows;
  return (
    <>
      <div role="group" aria-label="상태로 거르기" className="flex flex-wrap gap-1.5">
        {filters.map((item) => (
          <button key={item.value || "all"} type="button" aria-pressed={filter === item.value} className={pillClass(filter === item.value)} onClick={() => setFilter(item.value)}>
            {`${item.label} ${item.value ? rows.filter((row) => row.status === item.value).length : rows.length}`}
          </button>
        ))}
      </div>
      <div className={sectionCardClass("none", "min-w-0 break-keep")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-wedly-sub text-wedly-t1">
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
    </>
  );
}
