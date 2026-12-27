import { useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { pillClass } from "../../policy-work/WorkBits";
import { BUTTON, HINT, HOLD, SUB } from "../parts";
import { type LogEntry, logPage } from "./entries";
import { LOG_COPY } from "./log-copy";
import { AutoLines, PersonCard } from "./LogLines";
import type { Log } from "./use-log";

/** 이보다 많을 때만 「사람 기록만」. */
const FILTER_OVER = 10;

/** 지난 기록 — 날짜 묶음, 새것부터. */
export function PastList({ log, entries, today, truncated }: { log: Log; entries: LogEntry[]; today: string; truncated: boolean }) {
  const [peopleOnly, setPeopleOnly] = useState(false);
  const [all, setAll] = useState(false);
  if (entries.length === 0) return <p className={SUB}>{LOG_COPY.empty}</p>;
  const { days, rest } = logPage(entries, today, { peopleOnly, all });
  return (
    <>
      {entries.length > FILTER_OVER && (
        <button type="button" aria-pressed={peopleOnly} onClick={() => setPeopleOnly(!peopleOnly)} className={cn(pillClass(peopleOnly), "justify-self-start")}>
          {LOG_COPY.peopleOnly}
        </button>
      )}
      <div id={log.ids.list} tabIndex={-1} className={cn("grid min-w-0 gap-4", HOLD)}>
        {days.map((day) => (
          <div key={day.key} className="grid min-w-0 gap-2">
            <h3 className="text-wedly-sub font-semibold text-wedly-t2">{day.name}</h3>
            {day.people.map((entry) => (
              <PersonCard key={entry.id} log={log} entry={entry} />
            ))}
            <AutoLines entries={day.autos} />
          </div>
        ))}
      </div>
      {rest > 0 && (
        <button
          type="button"
          onClick={() => {
            setAll(true);
            log.focus(log.ids.list);
          }}
          className={cn(BUTTON, "justify-self-start")}
        >
          {LOG_COPY.more(rest)}
        </button>
      )}
      {truncated && rest === 0 && <p className={HINT}>{LOG_COPY.truncated}</p>}
    </>
  );
}
