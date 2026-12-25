"use client";

// 진행 막대와 전체 고객사 연락 한 줄(NO.1061) — 「전체 연락 현황」 맨 위에서 어디까지 왔는지 먼저 답한다.
import type { GuideRoundView } from "../../serve/policy-deadline/guide-types";
import { PROGRESS_COPY } from "./guide-copy";
import { lateText, monthDay, roundWaitText } from "./guide-view";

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

export default function GuideRoundProgress({ round }: { round: GuideRoundView }) {
  const late = lateText(round);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">{PROGRESS_COPY.roundTitle}</h2>
        <span className="text-wedly-sub tabular-nums text-wedly-t2">{PROGRESS_COPY.period} {PROGRESS_COPY.range(monthDay(round.startedOn), monthDay(round.endsOn))}</span>
      </div>
      <p className="mt-1 text-wedly-value font-semibold tabular-nums text-wedly-t1">{PROGRESS_COPY.roundCount(round.total, round.done)}</p>
      <GuideBar done={round.done} total={round.total} />
      {late ? (
        <p className="text-wedly-sub text-wedly-t2">
          <b className="font-semibold text-wedly-red-ink">{late[0]}</b> {late[1]}
        </p>
      ) : (
        <p className="text-wedly-sub text-wedly-t2">{roundWaitText(round)}</p>
      )}
    </div>
  );
}
