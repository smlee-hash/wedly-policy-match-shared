// 「동료와 견주기」 — 이름과 지표만 그린다. 좁은 화면에서는 사람마다 두 칸 카드가 된다.
import { cn } from "@wedly/ui-shared/ui/cn";
import { KPI_DEFS } from "../../../serve/consulting-kpi/defs";
import type { KpiResponse } from "../../../serve/consulting-kpi/types";
import { KPI_CARDS } from "../../consulting-kpi/kpi-view";
import { METRIC_NOTE, peerLines } from "./owner-view";

/** `cn` 은 글자 크기 `text-wedly-tablehead` 를 색으로 보고 지우므로 글자를 그대로 잇는다. */
const HEAD ="break-keep px-2 py-2 align-bottom font-semibold text-wedly-t2";

export function PeerTable({ data }: { data: KpiResponse }) {
  return (
    <div className="p-4">
      <h2 className="text-wedly-section font-semibold text-wedly-t1">동료와 견주기</h2>
      <p className="break-keep text-wedly-hint text-wedly-t2">동료의 고객사 이름과 할 일은 나오지 않습니다. 순위는 좋은 값부터 셉니다.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left max-[861px]:block">
          <thead className="text-wedly-tablehead max-[861px]:hidden">
            <tr>
              <th scope="col" className={HEAD}>
                이름
              </th>
              {KPI_CARDS.map(({ key }) => (
                <th key={key} scope="col" className={`${HEAD} text-right`}>
                  {KPI_DEFS[key].label}
                  {METRIC_NOTE[key] && <span className="block text-wedly-hint font-normal">{METRIC_NOTE[key]}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-wedly-sub max-[861px]:block">
            {peerLines(data).map((line, at) => (
              <tr
                key={at}
                className={cn(
                  "border-t border-wedly-bd max-[861px]:grid max-[861px]:grid-cols-2 max-[861px]:gap-2 max-[861px]:py-3",
                  line.me && "bg-wedly-bg-page",
                )}
              >
                <th
                  scope="row"
                  className={cn(
                    "break-keep px-2 py-2 align-top text-wedly-t1 max-[861px]:col-span-2 max-[861px]:py-0",
                    line.me ? "font-semibold" : "font-normal",
                  )}
                >
                  {line.name}
                </th>
                {line.cells.map((cell, column) => {
                  const { key } = KPI_CARDS[column];
                  const note = METRIC_NOTE[key];
                  return (
                    <td key={key} className="px-2 py-2 text-right align-top max-[861px]:min-w-0 max-[861px]:py-0 max-[861px]:text-left">
                      {/* 좁은 화면에는 머리 줄이 없어 칸마다 지표 이름을 붙인다. */}
                      <span className="hidden break-keep text-wedly-hint text-wedly-t2 max-[861px]:block">
                        {note ? `${KPI_DEFS[key].label}(${note})` : KPI_DEFS[key].label}
                      </span>
                      <span className={cn("block text-wedly-sub tabular-nums text-wedly-t1", line.me && "font-semibold")}>
                        {cell.text}
                      </span>
                      {cell.note && (
                        <span className={cn("block break-keep text-wedly-hint", cell.lag ? "text-wedly-gold-ink" : "text-wedly-t2")}>
                          {cell.note}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
