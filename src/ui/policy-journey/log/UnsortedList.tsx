import { useState } from "react";
import { Fold } from "../../policy-work/case/Fold";
import { HINT, SUB } from "../parts";
import type { unsortedRows } from "./entries";
import { LOG_COPY } from "./log-copy";

/** 어느 정책 이야기인지 모르는 연락. `count` 는 모두 센 수, `rows` 는 그 가운데 최근 것. */
export function UnsortedList({ rows, count }: { rows: ReturnType<typeof unsortedRows>; count: number }) {
  const [open, setOpen] = useState(false);
  if (count === 0) return null;
  return (
    <Fold title={LOG_COPY.unsorted(count)} open={open} onToggle={() => setOpen(!open)}>
      <div className="grid min-w-0 gap-2 px-4 pb-4 break-keep [overflow-wrap:anywhere]">
        <p className={HINT}>{LOG_COPY.unsortedHint}</p>
        {rows.map((row) => (
          <div key={row.key} className="flex items-baseline justify-between gap-2">
            <span className={SUB}>{row.title}</span>
            <span className={HINT}>{row.at}</span>
          </div>
        ))}
        {count > rows.length && <p className={HINT}>{LOG_COPY.unsortedLimit(rows.length)}</p>}
      </div>
    </Fold>
  );
}
