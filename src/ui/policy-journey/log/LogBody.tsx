import { cn } from "@wedly/ui-shared/ui/cn";
import { Tag } from "../../policy-work/WorkBits";
import { COPY } from "../copy";
import { BUTTON, HINT, HOLD, SUB } from "../parts";
import { AheadList } from "./AheadList";
import { aheadRows, type LogEntry, suggestedRows, unsortedRows } from "./entries";
import { LOG_COPY } from "./log-copy";
import { PastList } from "./PastList";
import { SuggestedList } from "./SuggestedList";
import type { Log } from "./use-log";
import { UnsortedList } from "./UnsortedList";

/** 펼친 기록. 읽는 중 · 못 읽음 · 권한 없음을 빈 기록으로 보이지 않는다. */
export function LogBody({ log, entries, today }: { log: Log; entries: LogEntry[] | null; today: string }) {
  const { status, data } = log.history;
  return (
    <>
      <div id={log.ids.body} tabIndex={-1} className={cn("grid min-w-0 gap-4 p-4 break-keep [overflow-wrap:anywhere]", HOLD)}>
        {status === "loading" && (
          <div aria-busy="true" className="grid gap-2">
            <p role="status" className={SUB}>
              {LOG_COPY.loading}
            </p>
            {[0, 1, 2].map((at) => (
              <div key={at} aria-hidden className="h-12 animate-pulse rounded-wedly-inner bg-wedly-bg-gray motion-reduce:animate-none" />
            ))}
          </div>
        )}
        {status === "denied" && (
          <div className="flex flex-wrap items-center gap-2">
            <Tag>{LOG_COPY.deniedTag}</Tag>
            <p className={cn("min-w-0", SUB)}>{LOG_COPY.denied}</p>
          </div>
        )}
        {status === "error" && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
            <p className={cn("min-w-0", SUB)}>{COPY.logFailed}</p>
            <button type="button" onClick={log.reload} className={BUTTON}>
              {COPY.readAgain}
            </button>
          </div>
        )}
        {data && entries && (
          <>
            <AheadList rows={aheadRows(data.ahead, today)} />
            <SuggestedList log={log} rows={suggestedRows(data.suggested).filter((row) => row.key !== log.attached?.key)} />
            <PastList log={log} entries={entries} today={today} truncated={data.truncated} />
            {data.contactsNote && <p className={HINT}>{data.contactsNote}</p>}
          </>
        )}
      </div>
      {data && <UnsortedList rows={unsortedRows(data.unsorted)} count={data.unsortedCount} />}
    </>
  );
}
