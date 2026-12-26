import { COPY } from "../copy";
import { BUTTON, HINT, HOLD, SUB } from "../parts";
import { LOG_COPY } from "./log-copy";
import { PressedProblem } from "./PressedProblem";
import { LINKED, type Log, type Suggestion } from "./use-log";

/** 붙여 줄 것과, 마지막에 붙인 하나를 알리는 줄. */
export function SuggestedList({ log, rows }: { log: Log; rows: Suggestion[] }) {
  const { attached, ids, saver } = log;
  return (
    <>
      {rows.length > 0 && (
        <div className="grid min-w-0 gap-2">
          <h3 className="text-wedly-sub font-semibold text-wedly-t2">{LOG_COPY.suggested(rows.length)}</h3>
          {rows.map((row) => (
            <div key={row.key} className="grid min-w-0 gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="grid min-w-0 justify-items-start">
                  <span className="flex flex-wrap items-baseline gap-2">
                    <b className="text-wedly-sub font-semibold text-wedly-t1">{row.title}</b>
                    <span className={HINT}>{row.at}</span>
                  </span>
                  {row.reason && <span className={SUB}>{row.reason}</span>}
                </div>
                <button type="button" id={ids.link(row.key)} disabled={saver.busy} onClick={() => log.link(row)} className={BUTTON}>
                  {LOG_COPY.link}
                </button>
              </div>
              <PressedProblem log={log} at={row.key} />
            </div>
          ))}
        </div>
      )}
      <div id={ids.linked} tabIndex={-1} hidden={!attached} className={HOLD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span role="status" className={SUB}>
            {attached?.done}
          </span>
          {attached && (
            <button type="button" disabled={saver.busy} onClick={() => log.unlink(attached)} className={BUTTON}>
              {COPY.undo}
            </button>
          )}
        </div>
        <PressedProblem log={log} at={LINKED} />
      </div>
    </>
  );
}
