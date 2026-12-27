// 「동료와 견주기」 — 이름과 지표만 그린다. 좁은 화면에서는 사람마다 두 칸 카드가 된다. 표 모양은 「담당자별 성과」 표도 함께 쓴다.
import { cn } from "@wedly/ui-shared/ui/cn";
import { KPI_DEFS } from "../../../serve/consulting-kpi/defs";
import type { KpiResponse } from "../../../serve/consulting-kpi/types";
import { KPI_CARDS, type KpiCardKey } from "../../consulting-kpi/kpi-view";
import { METRIC_NOTE, peerLines, type PeerCell } from "./owner-view";

/** `cn` 은 글자 크기 `text-wedly-tablehead` 를 색으로 보고 지우므로 글자를 그대로 잇는다. */
export const HEAD = "break-keep px-2 py-2 align-bottom font-semibold text-wedly-t2";
export const TABLE = "w-full text-left max-[861px]:block";
export const THEAD = "text-wedly-tablehead max-[861px]:hidden";
export const TBODY = "text-wedly-sub max-[861px]:block";
export const ROW = "border-t border-wedly-bd max-[861px]:grid max-[861px]:grid-cols-2 max-[861px]:gap-2 max-[861px]:py-3";
export const ROW_NAME = "break-keep px-2 py-2 align-top text-wedly-t1 max-[861px]:col-span-2 max-[861px]:py-0";
export const CELL = "px-2 py-2 text-right align-top max-[861px]:min-w-0 max-[861px]:py-0 max-[861px]:text-left";

export function MetricHeads() {
  return KPI_CARDS.map(({ key }) => (
    <th key={key} scope="col" className={`${HEAD} text-right`}>
      {KPI_DEFS[key].label}
      {METRIC_NOTE[key] && <span className="block text-wedly-hint font-normal">{METRIC_NOTE[key]}</span>}
    </th>
  ));
}

export const metricLabel = (key: KpiCardKey): string =>
  METRIC_NOTE[key] ? `${KPI_DEFS[key].label}(${METRIC_NOTE[key]})` : KPI_DEFS[key].label;

/** 좁은 화면에는 머리 줄이 없어 칸마다 이름을 붙인다. */
export function CellLabel({ text }: { text: string }) {
  return <span className="hidden break-keep text-wedly-hint text-wedly-t2 max-[861px]:block">{text}</span>;
}

/** 지표 값 아래 순위 글. */
export function CellNote({ cell }: { cell: PeerCell }) {
  return cell.note && <span className={cn("block break-keep text-wedly-hint", cell.lag ? "text-wedly-gold-ink" : "text-wedly-t2")}>{cell.note}</span>;
}

export function PeerTable({ data }: { data: KpiResponse }) {
  return (
    <div className="p-4">
      <h2 className="text-wedly-section font-semibold text-wedly-t1">동료와 견주기</h2>
      <p className="break-keep text-wedly-hint text-wedly-t2">동료의 고객사 이름과 할 일은 나오지 않습니다. 순위는 좋은 값부터 셉니다.</p>
      <div className="mt-3 overflow-x-auto">
        <table className={TABLE}>
          <thead className="text-wedly-tablehead max-[861px]:hidden">
            <tr>
              <th scope="col" className={HEAD}>
                이름
              </th>
              <MetricHeads />
            </tr>
          </thead>
          <tbody className={TBODY}>
            {peerLines(data).map((line, at) => (
              <tr key={at} className={cn(ROW, line.me && "bg-wedly-bg-page")}>
                <th scope="row" className={cn(ROW_NAME, line.me ? "font-semibold" : "font-normal")}>
                  {line.name}
                </th>
                {line.cells.map((cell, column) => {
                  const { key } = KPI_CARDS[column];
                  return (
                    <td key={key} className={CELL}>
                      <CellLabel text={metricLabel(key)} />
                      <span className={cn("block text-wedly-sub tabular-nums text-wedly-t1", line.me && "font-semibold")}>
                        {cell.text}
                      </span>
                      <CellNote cell={cell} />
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
