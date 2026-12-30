"use client";

// 「오늘 할 일」 맨 위 요약 — 남은 일과 끝낸 일, 내 고객 네 묶음, 할 일 종류 여섯 칸.
import { RiCheckLine } from "@remixicon/react";
import { cx } from "@wedly/ui-shared/design/cx";
import { ProgressBar } from "@wedly/ui-shared/design/progress";
import { FOCUS, type JobKind, KIND_NAME, KIND_ORDER, KindTile, Panel, Sheet } from "../kit";
import type { DayCover } from "./day-types";

export interface DaySummaryProps {
  /** 남은 일. */
  left: number;
  /** 끝낸 일. */
  done: number;
  cover: DayCover;
  counts: Record<JobKind, number>;
  /** 지금 고른 종류. */
  kind: JobKind | null;
  /** 고른 칸을 다시 눌러도 부른다. 전체로 돌아갈지는 부모가 정한다. */
  onKind: (kind: JobKind) => void;
  /** 담당 없는 일과 고객만 보는 화면이다. */
  loose?: boolean;
}

export function DaySummary({ left, done, cover, counts, kind, onKind, loose = false }: DaySummaryProps) {
  const total = left + done;
  const facts = [
    { name: "연락 끊긴 고객", n: cover.quiet, warn: true },
    { name: "오늘 할 일이 있는 고객", n: cover.today },
    { name: "다음 날짜를 정한 고객", n: cover.dated },
    { name: "AI가 정책을 확인하는 고객", n: cover.checking },
  ];
  return (
    <Panel label="오늘 전체" flat>
      <Sheet className="grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div>
          <h2 className="text-title-1-semibold tracking-tight text-text-primary">
            오늘 할 일 <span className="text-accent-600">{left}건</span>
          </h2>
          <p className="mt-1 break-keep text-body-regular text-text-secondary">{loose ? "고객사나 담당자가 정해지지 않은 일입니다." : "이 일만 끝내면 오늘 챙길 고객을 모두 챙깁니다."}</p>
          <ProgressBar className="mt-4" aria-label="오늘 끝낸 일" label="끝낸 일" value={done} maxValue={Math.max(total, 1)} valueLabel={`${done}/${total}건`} />
        </div>
        <div>
          <h3 className="text-body-semibold text-text-primary">{`${loose ? "담당 없는 고객" : "내 고객"} ${cover.all}곳`}</h3>
          <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">{loose ? "담당이 정해지면 이 고객들의 할 일이 나옵니다." : "모든 고객이 이 넷 가운데 하나에 꼭 들어갑니다."}</p>
          {!loose && (
            <dl className="mt-2 grid grid-cols-2 gap-x-6 sm:grid-cols-4 lg:gap-x-4">
              {facts.map((f) => (
                <div key={f.name} className="flex flex-col-reverse justify-end gap-1 border-t border-separator-border pt-2.5 max-sm:mt-2">
                  <dt className="break-keep text-body-2-regular text-text-secondary">{f.name}</dt>
                  <dd className={cx("text-title-2-semibold tabular-nums", f.n === 0 ? "text-text-tertiary" : f.warn ? "text-status-rose-text" : "text-text-primary")}>
                    {f.n}
                    <span className="ml-0.5 text-body-2-regular text-text-secondary">곳</span>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </Sheet>
      <div role="group" aria-label="할 일 종류" className="flex snap-x gap-2 overflow-x-auto sm:grid sm:grid-cols-3 xl:grid-cols-6">
        {KIND_ORDER.map((k) => {
          const n = counts[k];
          const on = kind === k;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              disabled={n === 0}
              onClick={() => onKind(k)}
              className={cx(
                "flex min-h-14 shrink-0 snap-start items-center gap-2 rounded-2lg border bg-background-inner-default px-2.5 py-2.5 text-left transition-colors duration-150 ease-out max-sm:min-w-[168px]",
                FOCUS,
                on ? "border-accent-500 bg-pill-tab-blue-selected-background" : "border-transparent hover:border-border-button-default hover:bg-background-primary-hover",
                n === 0 && "cursor-default hover:border-transparent",
              )}
            >
              {n === 0 ? (
                <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-background-tertiary-default text-text-secondary">
                  <RiCheckLine className="size-[18px]" />
                </span>
              ) : (
                <KindTile kind={k} />
              )}
              <span className="min-w-0 flex-1 break-keep text-body-medium text-text-primary">{KIND_NAME[k]}</span>
              <span className={cx("text-headline-semibold tabular-nums", n === 0 ? "text-text-tertiary" : "text-text-primary")}>{n}</span>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}
