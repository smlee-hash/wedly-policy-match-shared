"use client";

// 「지난 통화」 — 같은 것을 고객에게 또 묻지 않도록 지금 할 일과 함께 최근 세 건을 보인다.
import { type ReactNode, useEffect, useId, useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { CallLine } from "../../serve/policy-journey/read";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass } from "../policy-deadline/classes";
import type { WorkView } from "./screen-types";
import { Tag } from "./WorkBits";
import { readJourney } from "./work-api";
import { shortDay } from "./work-format";

const SHOWN = 3;

/** 지금 할 일과 지난 통화를 함께 둔다 — 1200 폭부터는 옆, 좁으면 아래. 읽을 주소나 고객이 없으면 자리를 만들지 않는다. */
export function WithLastCalls({ view, customerKey, children }: { view: WorkView; customerKey: string; children: ReactNode }) {
  const url = view.endpoints.journey;
  if (!url || !customerKey) return <>{children}</>;
  const company = view.index.companies.get(customerKey);
  const { openLog } = view;
  return (
    <div className="min-[1200px]:grid min-[1200px]:grid-cols-[minmax(0,1fr)_260px] min-[1200px]:items-start">
      <div className="min-w-0">{children}</div>
      {/* 고객이 바뀌면 새로 시작해야 앞 고객의 통화가 한순간도 남지 않는다. */}
      <LastCalls key={customerKey} url={url} customerKey={customerKey} readAt={view.data.readAt} onAll={openLog && company ? () => openLog(company) : null} />
    </div>
  );
}

function LastCalls({ url, customerKey, readAt, onAll }: { url: string; customerKey: string; readAt: string; onAll: (() => void) | null }) {
  // 할 일 옆에 놓이는 1200 폭부터는 펴진 채로 시작한다.
  const [open, setOpen] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1200);
  const [calls, setCalls] = useState<CallLine[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const bodyId = useId();

  useEffect(() => {
    const abort = new AbortController();
    readJourney(url, customerKey, abort.signal).then(
      (found) => {
        if (abort.signal.aborted) return;
        setProblem(null);
        setCalls(found.lastCalls);
      },
      (error: Error) => {
        if (!abort.signal.aborted) setProblem(error.message);
      },
    );
    return () => abort.abort();
    // 저장하거나 되돌려 화면이 새로 읽히면(`readAt`) 통화도 다시 읽는다.
  }, [url, customerKey, readAt, tick]);

  return (
    <div data-calls className="min-w-0 border-t border-wedly-bg-gray min-[1200px]:border-l min-[1200px]:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
        className="flex min-h-10 w-full items-center justify-between gap-2 px-4 py-3 text-left text-wedly-sub font-semibold text-wedly-t1 hover:bg-wedly-bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent"
      >
        지난 통화
        <span className="shrink-0 font-normal text-wedly-accent-ink">{open ? "접기" : "펼치기"}</span>
      </button>
      <div id={bodyId} className={cn("px-4 pb-4", !open && "hidden")}>
        {problem !== null ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-wedly-sub text-wedly-t2">
            <span className="min-w-0 break-keep">{problem}</span>
            <button
              type="button"
              onClick={() => {
                setProblem(null);
                setTick(tick + 1);
              }}
              className={buttonClass("secondary", "xs", "max-[861px]:min-h-11")}
            >
              다시 불러오기
            </button>
          </div>
        ) : !calls ? (
          <p role="status" className="text-wedly-sub text-wedly-t2">
            불러오는 중입니다.
          </p>
        ) : calls.length === 0 ? (
          <p className="text-wedly-sub text-wedly-t2">통화 기록이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-wedly-bg-gray">
            {calls.slice(0, SHOWN).map((call, index) => (
              <li key={`${call.on}-${index}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2">
                <span className="min-w-0 break-words break-keep text-wedly-sub text-wedly-t1">
                  <Tag tone={call.result === "통화함" ? "green" : "gray"}>{call.result}</Tag> {call.line}
                </span>
                <span className="text-wedly-hint tabular-nums text-wedly-muted">{shortDay(call.on)}</span>
              </li>
            ))}
          </ul>
        )}
        {onAll && (
          <button
            type="button"
            onClick={onAll}
            className={`mt-2 rounded-wedly-input px-2 py-1.5 text-wedly-sub font-medium text-wedly-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH}`}
          >
            모두 보기
          </button>
        )}
      </div>
    </div>
  );
}
