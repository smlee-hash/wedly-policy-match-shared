"use client";

// 캘린더의 달 표와, 달 표 · 주 띠 · 고른 날 목록이 함께 쓰는 이름표.
import { FileText, Flag, type LucideIcon, Phone } from "lucide-react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { Tag } from "./WorkBits";
import { type CalendarRow, cellLines, dayRows, monthCells } from "./work-calendar";
import { type BitTone, dayWithWeek, longDay } from "./work-format";
import type { CalendarKind } from "./work-state";

export const CALENDAR_KINDS: Record<CalendarKind, { name: string; tone: BitTone; Icon: LucideIcon }> = {
  deadline: { name: "정책 마감", tone: "red", Icon: Flag },
  call: { name: "통화 약속", tone: "blue", Icon: Phone },
  due: { name: "내부 기한", tone: "gray", Icon: FileText },
};

export function KindTag({ kind }: { kind: CalendarKind }) {
  const { name, tone, Icon } = CALENDAR_KINDS[kind];
  return (
    <Tag tone={tone}>
      <Icon aria-hidden className="mr-1 inline size-3" />
      {name}
    </Tag>
  );
}

export const rowKey = (row: CalendarRow): string => `${row.kind}|${row.day}|${row.customerKey}|${row.bucketKey}|${row.dutyId}`;

/** 「일」 ~ 「토」. */
export const weekdayName = (day: string): string => dayWithWeek(day).slice(-2, -1);

/** 「12월 25일(금) 쉬는 날」 — 주말 · 쉬는 날을 색이 아니라 이름으로 읽는다. */
export const dayName = (day: string, daysOff: readonly string[]): string =>
  `${longDay(day)}(${weekdayName(day)})${daysOff.includes(day) ? " 쉬는 날" : ""}`;

/** 사파리는 눌러도 단추에 초점이 가지 않는다 — 서랍이 닫힐 때 돌아올 자리를 남긴다. */
export const keepFocus = (event?: { currentTarget?: { focus?: () => void } }): void => event?.currentTarget?.focus?.();

const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent";

export function MonthGrid({
  month,
  rows,
  today,
  selected,
  daysOff,
  nameOf,
  onDay,
  onRow,
}: {
  /** YYYY-MM */
  month: string;
  rows: readonly CalendarRow[];
  today: string;
  selected: string;
  daysOff: readonly string[];
  nameOf: (row: CalendarRow) => string;
  onDay: (day: string) => void;
  onRow: (row: CalendarRow) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[760px] grid-cols-7">
        {[..."일월화수목금토"].map((name) => (
          <span key={name} className="border-t border-wedly-bg-gray px-2 py-1 text-wedly-hint text-wedly-t2">
            {name}
          </span>
        ))}
        {monthCells(month).map(({ day, inMonth }) => {
          const date = Number(day.slice(8));
          if (!inMonth) {
            return (
              <div key={day} className="min-h-24 border-t border-wedly-bg-gray bg-wedly-bg-page p-1">
                <span className="px-1 text-wedly-hint text-wedly-muted">{date}</span>
              </div>
            );
          }
          const { lines, rest } = cellLines(rows, day);
          return (
            <div key={day} className={cn("min-h-24 min-w-0 border-t border-wedly-bg-gray p-1", day === selected && "bg-wedly-bg-blue")}>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={day === selected}
                  aria-current={day === today ? "date" : undefined}
                  aria-label={`${dayName(day, daysOff)} ${dayRows(rows, day).length}건`}
                  onClick={() => onDay(day)}
                  className={cn("grid size-6 place-items-center rounded-full text-wedly-hint", RING, day === today ? "bg-wedly-accent font-bold text-white" : "text-wedly-t1 hover:bg-wedly-bg-gray")}
                >
                  {date}
                </button>
                {daysOff.includes(day) && <span className="text-wedly-hint text-wedly-t2">쉬는 날</span>}
              </div>
              {lines.map(({ first, more }) => (
                <button
                  key={rowKey(first)}
                  type="button"
                  title={`${CALENDAR_KINDS[first.kind].name} · ${nameOf(first)}`}
                  onClick={(event) => {
                    keepFocus(event);
                    onRow(first);
                  }}
                  className={cn("mt-1 flex w-full min-w-0 flex-wrap items-center gap-1 rounded-wedly-input text-left text-wedly-hint hover:bg-wedly-bg-gray", RING)}
                >
                  <KindTag kind={first.kind} />
                  <span className="min-w-0 break-keep text-wedly-t1">
                    {first.companyName || nameOf(first)}
                    {more > 0 && ` 외 ${more}건`}
                  </span>
                </button>
              ))}
              {rest > 0 && (
                <button type="button" onClick={() => onDay(day)} className={cn("mt-1 rounded-wedly-input px-1 text-wedly-hint font-semibold text-wedly-accent-ink hover:bg-wedly-bg-gray", RING)}>
                  +{rest}건
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
