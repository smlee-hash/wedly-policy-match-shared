"use client";

// 달력 탭 — 받은 일을 날짜별로 묶어 보인다. 어느 달이든 넘긴다.
import { useState } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Counter } from "@wedly/ui-shared/design/counter";
import { cx } from "@wedly/ui-shared/design/cx";
import { daysLeft, weekText } from "./guide-format";
import type { CalendarItem, Day } from "./guide-types";
import { addMonths, cellNames, itemsOn, monthDays, monthOf, monthRange, monthTitle, pickDay, turnable } from "./month";
import { KIND_LOOK, KIND_ORDER, KindTile, Panel, Sheet } from "./parts";
import { PickRow } from "./Split";

type OnOpen = (open: CalendarItem["open"]) => void;

export function DayCell({ day, today, items, on, onPick }: { day: Day; today: Day; items: CalendarItem[]; on: boolean; onPick: (day: Day) => void }) {
  const { shown, more } = cellNames(items);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${weekText(day)} 할 일 ${items.length}건`}
      onClick={() => onPick(day)}
      className={cx(
        "flex min-h-14 min-w-0 flex-col gap-1 rounded-2lg p-1 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2 sm:min-h-[104px] sm:p-1.5",
        on ? "bg-background-inner-default ring-2 ring-inset ring-accent-500" : "bg-background-secondary-default hover:bg-background-secondary-hover",
      )}
    >
      <span className="flex flex-col items-center gap-0.5 sm:flex-row sm:justify-between sm:gap-1">
        <span
          className={cx(
            "flex size-6 shrink-0 items-center justify-center rounded-full text-body-2-medium tabular-nums",
            day === today ? "bg-accent-500 text-text-white" : daysLeft(day, today) < 0 ? "text-text-tertiary" : "text-text-primary",
          )}
        >
          {Number(day.slice(8))}
        </span>
        {items.length > 0 && <span className="text-caption-1-medium tabular-nums text-text-secondary sm:hidden">{items.length}건</span>}
      </span>
      {shown.map((x) => (
        <span key={x.id} className={cx("hidden truncate rounded-md px-1.5 py-0.5 text-caption-1-medium sm:block", KIND_LOOK[x.kind].tile)}>
          {x.name}
        </span>
      ))}
      {more > 0 && <span className="hidden px-1.5 text-caption-1-medium tabular-nums text-text-secondary sm:block">+{more}건</span>}
    </button>
  );
}

/** 고른 날의 일. */
export function DayList({ day, today, items, onOpen }: { day: Day; today: Day; items: CalendarItem[]; onOpen: OnOpen }) {
  return (
    <Panel title={day === today ? `오늘 · ${weekText(day)}` : weekText(day)} right={<Counter color="neutral">{items.length}</Counter>} flat>
      {items.length ? (
        <ul className="flex flex-col gap-2">
          {items.map((x) => (
            <PickRow key={x.id} onClick={() => onOpen(x.open)}>
              <KindTile kind={x.kind} />
              <span className="min-w-0 flex-1">
                <span className="block break-keep text-body-semibold text-text-primary">{x.name}</span>
                <span className="block break-keep text-body-2-regular text-text-secondary">{x.text}</span>
              </span>
              <RiArrowRightSLine aria-hidden className="size-4 shrink-0 text-text-tertiary" />
            </PickRow>
          ))}
        </ul>
      ) : (
        <Sheet>
          <p className="text-body-semibold text-text-primary">정해진 일이 없습니다</p>
          <p className="mt-0.5 break-keep text-body-regular text-text-secondary">색이 있는 날짜를 누르면 그날 할 일이 나옵니다.</p>
        </Sheet>
      )}
    </Panel>
  );
}

export function CalendarView({ today, items, onOpen }: { today: Day; items: CalendarItem[]; onOpen: OnOpen }) {
  const [month, setMonth] = useState(monthOf(today));
  const [day, setDay] = useState(today);
  const can = turnable(month, monthRange(items, today));
  const turn = (step: 1 | -1) => {
    const next = addMonths(month, step);
    setMonth(next);
    setDay(pickDay(next, items, today));
  };
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-5">
      <Panel
        title={monthTitle(month)}
        right={
          <div className="flex gap-1.5">
            <Button size="small" variant="secondary" iconOnly leadingIcon={RiArrowLeftSLine} aria-label="앞 달" disabled={!can.prev} onClick={() => turn(-1)} className="max-sm:size-10" />
            <Button size="small" variant="secondary" iconOnly leadingIcon={RiArrowRightSLine} aria-label="다음 달" disabled={!can.next} onClick={() => turn(1)} className="max-sm:size-10" />
          </div>
        }
        flat
      >
        <Sheet className="p-2 sm:p-3">
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {["일", "월", "화", "수", "목", "금", "토"].map((d) => (
              <span key={d} className="rounded-md bg-background-secondary-default py-1 text-center text-body-2-medium text-text-secondary">
                {d}
              </span>
            ))}
            {monthDays(month).map((d, i) =>
              d ? <DayCell key={d} day={d} today={today} items={itemsOn(items, d)} on={d === day} onPick={setDay} /> : <span key={`x${i}`} aria-hidden />,
            )}
          </div>
          <ul className="mt-3 hidden flex-wrap gap-1.5 sm:flex" aria-label="색이 뜻하는 일">
            {KIND_ORDER.map((k) => (
              <li key={k} className={cx("rounded-md px-2 py-0.5 text-caption-1-medium", KIND_LOOK[k].tile)}>
                {KIND_LOOK[k].name}
              </li>
            ))}
          </ul>
        </Sheet>
      </Panel>
      <DayList day={day} today={today} items={itemsOn(items, day)} onOpen={onOpen} />
    </div>
  );
}
