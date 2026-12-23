"use client";

// 진행 카드 둘(NO.1061) — 오늘 몇 곳 중 몇 곳, 이번 바퀴 몇 곳 중 몇 곳.
import type { GuideTodayView } from "../../serve/policy-deadline/guide-types";
import { sectionCardClass } from "./classes";
import { dayName, lateText, monthDay, roundWaitText, todayLeftText } from "./guide-view";

export function GuideBar({ done, total }: { done: number; total: number }) {
  return (
    <div aria-hidden className="my-2 h-2 overflow-hidden rounded-full bg-wedly-bg-sidebar">
      <div
        className="h-full rounded-full bg-wedly-accent transition-[width] duration-[250ms] ease-out motion-reduce:transition-none"
        style={{ width: `${total > 0 ? Math.min(100, (done / total) * 100) : 0}%` }}
      />
    </div>
  );
}

function Head({ title, note }: { title: string; note: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-wedly-sub font-semibold text-wedly-t1">{title}</h3>
      <span className="text-wedly-sub text-wedly-t2">{note}</span>
    </div>
  );
}

export default function GuideProgressCards({ view, owner }: { view: GuideTodayView; owner: string }) {
  const done = view.rows.filter((row) => row.handledToday).length;
  const total = view.rows.length;
  const who = owner || (view.owners.length === 1 ? view.owners[0] : "전체");
  const round = view.round;
  const late = round ? lateText(round) : null;
  return (
    <section aria-label="오늘 진행" className={sectionCardClass("sm", "grid grid-cols-2 gap-6 break-keep max-[861px]:grid-cols-1")}>
      <div>
        <Head title="오늘 안내할 고객사" note={`${who} 담당 · ${dayName(view.dateKey)}`} />
        <p className="mt-1 text-wedly-value font-semibold tabular-nums text-wedly-t1">{`${total}곳 중 ${done}곳 끝`}</p>
        <GuideBar done={done} total={total} />
        <p className="text-wedly-sub text-wedly-t2">{todayLeftText(total - done)}</p>
      </div>
      {round && (
        <div>
          <Head title="이번 바퀴" note={`${monthDay(round.startedOn)} ~ ${monthDay(round.endsOn)}`} />
          <p className="mt-1 text-wedly-value font-semibold tabular-nums text-wedly-t1">{`${round.total}곳 중 ${round.done}곳 끝`}</p>
          <GuideBar done={round.done} total={round.total} />
          {late ? (
            <p className="text-wedly-sub text-wedly-t2">
              <b className="font-bold text-wedly-red-ink">{late[0]}</b> {late[1]}
            </p>
          ) : (
            <p className="text-wedly-sub text-wedly-t2">{roundWaitText(round, !owner && view.owners.length > 1)}</p>
          )}
        </div>
      )}
    </section>
  );
}
