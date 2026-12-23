"use client";

// 담당자별(NO.1061, 모든 업체를 볼 수 있는 사람만) — 담당 없는 업체 안내와 담당마다 한 줄.
import { Zap } from "lucide-react";
import { GuideBar } from "./GuideProgressCards";
import { GuideEmpty, GuideLoadFailed, GuideLoading, GuideTile, useGuideRead } from "./GuideStates";
import { buttonClass, sectionCardClass } from "./classes";
import { fetchGuideOwners } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { monthDay } from "./guide-view";

const HEADS: { label: string; className: string }[] = [
  { label: "담당", className: "text-left" },
  { label: "맡은 업체", className: "text-right" },
  { label: "오늘 할 곳", className: "text-right" },
  { label: "오늘 끝", className: "text-right" },
  { label: "밀린 곳", className: "text-right" },
  { label: "이번 바퀴", className: "w-[30%] text-left" },
  { label: "끝나는 날", className: "text-left" },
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
  if (!read.data) return <GuideLoading label="담당자별 현황을 불러오는 중입니다." />;
  const { rows, unassigned } = read.data;
  return (
    <>
      {unassigned.length > 0 && (
        <div className="flex items-center gap-3 rounded-2xl border border-wedly-bd bg-white px-4 py-3 break-keep">
          <GuideTile tone="gold">
            <Zap size={20} aria-hidden />
          </GuideTile>
          <div>
            <h3 className="text-wedly-sub font-semibold text-wedly-t1">{`담당자가 없는 업체가 ${unassigned.length}곳 있습니다`}</h3>
            <p className="text-wedly-sub text-wedly-t2">담당자를 정해야 오늘 목록에 들어갑니다. 고객사 상세에서 담당자를 정해 주세요.</p>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <GuideEmpty title="맡은 업체가 있는 담당자가 없습니다" />
      ) : (
        <div className={sectionCardClass("none", "min-w-0 break-keep")}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-wedly-sub text-wedly-t1">
              <thead className="bg-wedly-accent text-wedly-tablehead text-white">
                <tr>
                  {HEADS.map((head) => (
                    <th key={head.label} scope="col" className={`whitespace-nowrap px-3 py-2 font-semibold ${head.className}`}>
                      {head.label}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2">
                    <span className="sr-only">오늘 목록 열기</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.owner}>
                    <td className={`${CELL} whitespace-nowrap font-semibold`}>{row.owner}</td>
                    <td className={NUM}>{row.companies}</td>
                    <td className={NUM}>{row.today}</td>
                    <td className={NUM}>{row.handledToday}</td>
                    <td className={`${NUM} ${row.round.late > 0 ? "font-semibold text-wedly-red-ink" : ""}`}>{row.round.late}</td>
                    <td className={CELL}>
                      <GuideBar done={row.round.done} total={row.round.total} />
                      <span className="text-wedly-hint text-wedly-t2">{`${row.round.total}곳 중 ${row.round.done}곳`}</span>
                    </td>
                    <td className={`${CELL} whitespace-nowrap`}>{monthDay(row.round.endsOn)}</td>
                    <td className={CELL}>
                      <button type="button" className={buttonClass("secondary", "sm", "whitespace-nowrap max-[861px]:min-h-10")} onClick={() => onOpenOwner(row.owner)}>
                        오늘 목록 보기
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
