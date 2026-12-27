"use client";

// 「담당자별 성과」 — 관리자가 담당자마다 밀린 일 · 받은 성공보수 · 지표를 보고 그 사람의 할 일과 고객사로 간다.
import { KPI_DEFS } from "../../../serve/consulting-kpi/defs";
import type { KpiFeeMonth, KpiResponse } from "../../../serve/consulting-kpi/types";
import { KPI_CARDS } from "../../consulting-kpi/kpi-view";
import { sectionCardClass } from "../../policy-deadline/classes";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import type { WorkView } from "../screen-types";
import type { BitTone } from "../work-format";
import { Tag } from "../WorkBits";
import { PAID, headText, ownerCompanyPatch, ownerLines, ownerTodayPatch, type OwnerLine } from "./owner-view";
import { CELL, CellLabel, CellNote, HEAD, MetricHeads, ROW, ROW_NAME, TABLE, TBODY, metricLabel } from "./PeerTable";
import { useKpi } from "./useKpi";

const LINK = `rounded-wedly-input text-wedly-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH}`;

const won = (amount: number): string => `${amount.toLocaleString("ko-KR")}원`;

function DutyCount({ name, label, count, tone, open }: { name: string; label: string; count: number | null; tone: BitTone; open: () => void }) {
  return (
    <td className={CELL}>
      <CellLabel text={label} />
      {count === null ? (
        <span className="text-wedly-t2">못 읽음</span>
      ) : count === 0 ? (
        <span className="tabular-nums text-wedly-t1">0건</span>
      ) : (
        <button type="button" aria-label={`${name} ${label} ${count}건 보기`} onClick={open} className={LINK}>
          <Tag tone={tone}>{`${count}건`}</Tag>
        </button>
      )}
    </td>
  );
}

function Line({ view, line, showFee }: { view: WorkView; line: OwnerLine; showFee: boolean }) {
  const openDuties = () => view.go(ownerTodayPatch(line.name), "push");
  return (
    <tr className={ROW}>
      <th scope="row" className={`${ROW_NAME} font-normal`}>
        <button type="button" onClick={openDuties} className={`${LINK} text-left font-semibold`}>
          {line.name}
        </button>
      </th>
      <DutyCount name={line.name} label="밀린 일" count={line.late} tone="red" open={openDuties} />
      <DutyCount name={line.name} label="오늘까지" count={line.today} tone="blue" open={openDuties} />
      {showFee && (
        <td className={CELL}>
          <CellLabel text={PAID} />
          <span className="tabular-nums text-wedly-t1">{line.paid === null ? "아직 모름" : won(line.paid)}</span>
        </td>
      )}
      {line.cells.map((cell, column) => {
        const { key } = KPI_CARDS[column];
        const { care } = cell;
        return (
          <td key={key} className={CELL}>
            <CellLabel text={metricLabel(key)} />
            {care && care.count > 0 ? (
              <button
                type="button"
                aria-label={`${line.name} ${KPI_DEFS[key].label} ${cell.text}, 해당 고객사 보기`}
                onClick={() => view.go(ownerCompanyPatch(line.name, care.quick), "push")}
                className={`${LINK} block w-full text-right tabular-nums max-[861px]:text-left`}
              >
                {cell.text}
              </button>
            ) : (
              <span className="block tabular-nums text-wedly-t1">{cell.text}</span>
            )}
            <CellNote cell={cell} />
          </td>
        );
      })}
    </tr>
  );
}

function Total({ fee }: { fee: NonNullable<KpiFeeMonth["admin"]> }) {
  const sum = fee.rows.reduce((total, row) => total + row.amount, 0);
  const notes = [
    fee.undated > 0 && `입금일이 비어 있는 돈 ${won(fee.undated)}은 넣지 않았습니다.`,
    sum > fee.total && "담당이 둘인 고객은 두 사람에게 모두 들어갑니다.",
  ].filter(Boolean);
  return (
    <p className="break-keep px-4 pb-4 text-wedly-hint text-wedly-t2">
      {`이번 달 회사 전체 ${won(fee.total)}${notes.length ? `. ${notes.join(" ")}` : ""}`}
    </p>
  );
}

function Lines({ view, data }: { view: WorkView; data: KpiResponse }) {
  const showFee = data.feeMonth !== undefined;
  const heads = showFee ? ["밀린 일", "오늘까지", PAID] : ["밀린 일", "오늘까지"];
  return (
    <>
      <div className="overflow-x-auto px-4 pb-4">
        <table className={TABLE}>
          <thead className="text-wedly-tablehead max-[861px]:hidden">
            <tr>
              <th scope="col" className={HEAD}>
                담당자
              </th>
              {heads.map((label) => (
                <th key={label} scope="col" className={`${HEAD} text-right`}>
                  {label}
                </th>
              ))}
              <MetricHeads />
            </tr>
          </thead>
          <tbody className={TBODY}>
            {ownerLines(view, data).map((line) => (
              <Line key={line.name} view={view} line={line} showFee={showFee} />
            ))}
          </tbody>
        </table>
      </div>
      {data.feeMonth?.admin && <Total fee={data.feeMonth.admin} />}
    </>
  );
}

export function OwnerTable({ view, read }: { view: WorkView; read: string }) {
  const { data, blocked } = useKpi(view, read);
  return (
    <section aria-label="담당자별 성과" className={sectionCardClass("none")}>
      <div className="p-4">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">담당자별 성과</h2>
        {data?.asOf && (
          <p className="break-keep text-wedly-sub text-wedly-t2">
            {`${headText(data.asOf, view.state.period)}. 이름이나 숫자를 누르면 그 담당자의 할 일이나 고객사가 열립니다.`}
          </p>
        )}
      </div>
      {blocked ?? (data && <Lines view={view} data={data} />)}
    </section>
  );
}
