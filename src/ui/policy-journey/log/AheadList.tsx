import { Chip } from "../../policy-work/WorkBits";
import { HINT } from "../parts";
import type { aheadRows } from "./entries";
import { LOG_COPY } from "./log-copy";

export function AheadList({ rows }: { rows: ReturnType<typeof aheadRows> }) {
  if (rows.length === 0) return null;
  return (
    <div className="grid min-w-0 gap-2">
      <h3 className="text-wedly-sub font-semibold text-wedly-t2">{LOG_COPY.ahead}</h3>
      {rows.map((row) => (
        <div key={row.key} className="grid min-w-0 gap-0.5">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <b className="min-w-0 text-wedly-sub font-semibold text-wedly-t1">{row.title}</b>
            <Chip {...row.due} />
          </div>
          {row.small && <small className={HINT}>{row.small}</small>}
        </div>
      ))}
    </div>
  );
}
