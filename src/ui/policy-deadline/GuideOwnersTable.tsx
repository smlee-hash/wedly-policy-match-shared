"use client";

// 담당자별(NO.1061, 모든 업체를 볼 수 있는 사람만) — 담당 없는 업체 안내와 담당마다 한 줄.
import { Zap } from "lucide-react";
import { GuideBar } from "./GuideRoundProgress";
import { CellName, FLOW_TABLE, FULL_CELL, GuideEmpty, GuideLoadFailed, GuideLoading, GuideTile, useGuideRead } from "./GuideStates";
import { buttonClass, sectionCardClass } from "./classes";
import { fetchGuideOwners } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { OWNERS_COPY } from "./guide-copy";
import { monthDay } from "./guide-view";

const HEADS: { label: string; className: string }[] = [
  { label: OWNERS_COPY.heads.owner, className: "text-left" },
  { label: OWNERS_COPY.heads.companies, className: "text-right" },
  { label: OWNERS_COPY.heads.today, className: "text-right" },
  { label: OWNERS_COPY.heads.handled, className: "text-right" },
  { label: OWNERS_COPY.heads.late, className: "text-right" },
  { label: OWNERS_COPY.heads.round, className: "w-[30%] text-left" },
  { label: OWNERS_COPY.heads.ends, className: "text-left" },
];
const CELL = "border-t border-wedly-bg-gray px-3 py-2 align-middle";
const NUM = `${CELL} whitespace-nowrap text-right tabular-nums`;

export default function GuideOwnersTable({
  endpoints,
  revision,
  onOpenOwner,
}: {
  endpoints: DeadlineEndpoints;
  revision: number;
  onOpenOwner: (owner: string) => void;
}) {
  const read = useGuideRead((signal) => fetchGuideOwners(endpoints, signal), String(revision));

  if (read.error) return <GuideLoadFailed message={read.error} onRetry={read.retry} />;
  if (!read.data) return <GuideLoading label={OWNERS_COPY.loading} />;
  const { rows, unassigned } = read.data;
  return (
    <div className={sectionCardClass("none", "min-w-0 overflow-hidden break-keep")}>
      <div className="px-4 py-3">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">{OWNERS_COPY.title}</h2>
        {rows.length > 0 && <p className="mt-1 text-wedly-hint text-wedly-t2">{OWNERS_COPY.lead}</p>}
      </div>
      {unassigned.length > 0 && (
        <div className="flex items-center gap-3 border-t border-wedly-bd p-4">
          <GuideTile tone="gold">
            <Zap size={20} aria-hidden />
          </GuideTile>
          <div>
            <h3 className="text-wedly-sub font-semibold text-wedly-t1">{OWNERS_COPY.unassigned(unassigned.length)}</h3>
            <p className="text-wedly-sub text-wedly-t2">{OWNERS_COPY.unassignedNote}</p>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <GuideEmpty title={OWNERS_COPY.empty} />
      ) : (
        <div className="overflow-x-auto">
          <table className={`w-full min-[861px]:min-w-[820px] ${FLOW_TABLE} border-collapse text-wedly-sub text-wedly-t1`}>
            <thead className="bg-wedly-accent text-wedly-tablehead text-white">
              <tr>
                {HEADS.map((head) => (
                  <th key={head.label} scope="col" className={`whitespace-nowrap px-3 py-2 font-semibold ${head.className}`}>
                    {head.label}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2">
                  <span className="sr-only">{OWNERS_COPY.openHead}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.owner}>
                  <td className={`${CELL} whitespace-nowrap font-semibold max-[861px]:!basis-full`}>{row.owner}</td>
                  <td className={NUM}>
                    <CellName>{OWNERS_COPY.heads.companies}</CellName>
                    {row.companies}
                  </td>
                  <td className={NUM}>
                    <CellName>{OWNERS_COPY.heads.today}</CellName>
                    {row.today}
                  </td>
                  <td className={NUM}>
                    <CellName>{OWNERS_COPY.heads.handled}</CellName>
                    {row.handledToday}
                  </td>
                  <td className={`${NUM} ${row.round.late > 0 ? "font-semibold text-wedly-red-ink" : ""}`}>
                    <CellName>{OWNERS_COPY.heads.late}</CellName>
                    {row.round.late}
                  </td>
                  <td className={`${CELL} ${FULL_CELL}`}>
                    <CellName>{OWNERS_COPY.heads.round}</CellName>
                    <GuideBar done={row.round.done} total={row.round.total} />
                    <span className="text-wedly-hint text-wedly-t2">{OWNERS_COPY.progress(row.round.total, row.round.done)}</span>
                  </td>
                  <td className={`${CELL} whitespace-nowrap max-[861px]:flex-1`}>
                    <CellName>{OWNERS_COPY.heads.ends}</CellName>
                    {monthDay(row.round.endsOn)}
                  </td>
                  <td className={CELL}>
                    <button type="button" className={buttonClass("secondary", "sm", "whitespace-nowrap max-[861px]:min-h-10")} onClick={() => onOpenOwner(row.owner)}>
                      {OWNERS_COPY.open}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
