"use client";

// 휴대폰의 달력 — 달 표 대신 고른 날이 든 주의 일곱 칸.
import { cn } from "@wedly/ui-shared/ui/cn";
import { dayName, weekdayName } from "./MonthGrid";
import { type CalendarRow, dayRows, weekStrip } from "./work-calendar";

export function WeekStrip({
  rows,
  today,
  selected,
  daysOff,
  onDay,
}: {
  rows: readonly CalendarRow[];
  today: string;
  selected: string;
  daysOff: readonly string[];
  onDay: (day: string) => void;
}) {
  return (
    <div role="group" aria-label="날짜 고르기" className="grid grid-cols-7 gap-1 px-3 pb-3">
      {weekStrip(selected).map((day) => {
        const count = dayRows(rows, day).length;
        return (
          <button
            key={day}
            type="button"
            aria-pressed={day === selected}
            aria-current={day === today ? "date" : undefined}
            aria-label={`${dayName(day, daysOff)} ${count}건`}
            onClick={() => onDay(day)}
            className={cn(
              "grid min-h-16 min-w-0 content-start justify-items-center rounded-[10px] py-1.5 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent",
              day === selected && "bg-wedly-bg-blue shadow-[inset_0_0_0_2px_var(--wedly-accent)]",
            )}
          >
            <span className="text-wedly-hint text-wedly-t2">{weekdayName(day)}</span>
            <b className={cn("text-wedly-sub", day === today ? "text-wedly-accent-ink" : "text-wedly-t1")}>{Number(day.slice(8))}</b>
            <small className="text-wedly-hint tabular-nums text-wedly-t2">{count > 0 && `${count}건`}</small>
            {daysOff.includes(day) && <small className="text-wedly-hint text-wedly-t2">쉬는 날</small>}
          </button>
        );
      })}
    </div>
  );
}
