import { cn } from "@wedly/ui-shared/ui/cn";
import { COPY } from "../copy";
import { BUTTON, FOCUS, HINT, SUB } from "../parts";
import type { LogEntry } from "./entries";
import { LOG_COPY } from "./log-copy";
import { PressedProblem } from "./PressedProblem";
import type { Log } from "./use-log";

const QUIET = "text-wedly-hint text-wedly-muted";

/** 사람이 남긴 줄. */
export function PersonCard({ log, entry }: { log: Log; entry: LogEntry }) {
  return (
    <div className="grid min-w-0 gap-1 rounded-wedly-inner bg-wedly-bg-gray px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <b className="min-w-0 text-wedly-sub font-semibold text-wedly-t1">{entry.title}</b>
          <span className={SUB}>{entry.byName}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className={HINT}>{entry.time}</span>
          {entry.canUndo && (
            <button type="button" aria-label={`${entry.title} ${COPY.undo}`} disabled={log.saver.busy} onClick={() => log.undo(entry.id)} className={BUTTON}>
              {COPY.undo}
            </button>
          )}
        </span>
      </div>
      {entry.sub && <span className={SUB}>{entry.sub}</span>}
      <PressedProblem log={log} at={entry.id} />
    </div>
  );
}

const autoLine = (entry: LogEntry) => (
  <div key={entry.id} className={cn("flex items-baseline justify-between gap-2", QUIET)}>
    <span className="min-w-0">{entry.title}</span>
    <span className="shrink-0">{entry.time}</span>
  </div>
);

/** 같은 날의 자동 기록. 둘 이상이면 접는다. */
export function AutoLines({ entries }: { entries: LogEntry[] }) {
  if (entries.length < 2) return entries.map(autoLine);
  return (
    <details className="group">
      <summary className={cn("flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden", QUIET, FOCUS)}>
        <span>{LOG_COPY.autos(entries.length)}</span>
        <span className="text-wedly-accent-ink group-open:hidden">{LOG_COPY.show}</span>
        <span className="hidden text-wedly-accent-ink group-open:inline">{LOG_COPY.hide}</span>
      </summary>
      <div className="grid gap-1 pt-1">{entries.map(autoLine)}</div>
    </details>
  );
}
