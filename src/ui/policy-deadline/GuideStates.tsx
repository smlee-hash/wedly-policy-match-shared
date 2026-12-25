"use client";

// 오늘 안내 화면의 공통 상태 조각(NO.1061) — 뼈대·읽기 실패·빈 화면·아이콘 타일·알약 단추, 그리고 전체 진행·담당자별 읽기.
import { useEffect, useState, type ReactNode } from "react";
import { Skeleton, StatusBox } from "@wedly/ui-shared/ui";
import { buttonClass, sectionCardClass } from "./classes";
import { COMMON_COPY } from "./guide-copy";
import { GUIDE_READ_FAILED, guideErrorText } from "./useGuideToday";

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";

/** 보기·거르기 알약 단추 — 고른 것은 파랑 테두리와 파랑 글자. */
export const pillClass = (on: boolean): string =>
  `whitespace-nowrap rounded-full border bg-white px-3 py-1.5 text-wedly-sub max-[861px]:min-h-10 ${FOCUS} ${
    on ? "border-wedly-accent font-semibold text-wedly-accent-ink ring-1 ring-wedly-accent" : "border-wedly-bd text-wedly-t2 hover:bg-wedly-bg-gray"
  }`;

/** 줄마다 붙는 작은 표시 단추 — 누른 것은 바탕색으로 바로 보인다. `good` 은 다 된 표시(초록). */
export const markClass = (on: boolean, good: boolean): string =>
  `min-h-8 whitespace-nowrap px-3 text-wedly-hint text-wedly-t1 transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent disabled:opacity-50 motion-reduce:transition-none max-[861px]:min-h-10 ${
    on ? (good ? "bg-wedly-bg-green font-semibold" : "bg-wedly-bg-blue font-semibold") : "bg-white hover:bg-wedly-bg-gray"
  }`;

const TILE = {
  blue: "bg-wedly-accent text-white",
  gold: "bg-wedly-gold text-wedly-navy",
  purple: "bg-wedly-purple text-white",
  green: "bg-wedly-green text-white",
  red: "bg-wedly-red text-white",
};
/** 파랑 = 통화하며 안내 · 금색 = 고객에게 받기 · 보라 = 직접 준비하기 · 초록 = 고객 답과 끝난 일 · 빨강 = 급함. */
export type GuideTone = keyof typeof TILE;

export function GuideTile({ tone, small, children }: { tone: GuideTone; small?: boolean; children: ReactNode }) {
  return <span className={`grid shrink-0 place-items-center ${small ? "h-7 w-7 rounded-wedly-input" : "h-9 w-9 rounded-[10px]"} ${TILE[tone]}`}>{children}</span>;
}

export function GuideLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      <Skeleton variant="block" />
      <Skeleton variant="block" className="h-40" />
    </div>
  );
}

export function GuideLoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <StatusBox
      tone="error"
      title={message}
      actions={
        <button type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={onRetry}>
          {COMMON_COPY.retry}
        </button>
      }
    />
  );
}

/** 보일 것이 없는 화면 — 제목 한 줄, 필요하면 설명과 다음 행동 하나. */
export function GuideEmpty({ title, note, icon, action }: { title: string; note?: string; icon?: ReactNode; action?: { label: string; onClick: () => void } }) {
  return (
    <div className={sectionCardClass("none", "grid justify-items-center gap-3 px-6 py-12 text-center break-keep")}>
      {icon}
      <div>
        <h2 className="text-wedly-section font-semibold text-wedly-t1">{title}</h2>
        {note && <p className="mt-1 text-wedly-sub text-wedly-t2">{note}</p>}
      </div>
      {action && (
        <button type="button" className={buttonClass("secondary", "sm", "h-9 max-[861px]:min-h-10")} onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}

/** 「전체 안내 현황」「담당자별」 읽기 — `key` 가 바뀌면 다시 읽고, 앞 요청은 끊는다. */
export function useGuideRead<T>(load: (signal: AbortSignal) => Promise<T>, key: string) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>({ key: "" });
  const [tick, setTick] = useState(0);
  const want = JSON.stringify([key, tick]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ key: want, data });
      },
      (cause) => {
        if (!controller.signal.aborted) setResult({ key: want, error: guideErrorText(cause, GUIDE_READ_FAILED) });
      },
    );
    return () => controller.abort();
  }, [want]);

  const current = result.key === want ? result : null;
  return { data: current?.data, error: current?.error ?? "", retry: () => setTick((n) => n + 1) };
}

/** 안내 표 — 좁은 화면에서는 줄마다 이름·상태를 첫 줄에 두고 나머지를 아래로 편다(옆으로 밀지 않는다). */
export const FLOW_TABLE =
  "max-[861px]:block max-[861px]:[&>thead]:hidden max-[861px]:[&>tbody]:block max-[861px]:[&>tbody>tr]:flex max-[861px]:[&>tbody>tr]:flex-wrap max-[861px]:[&>tbody>tr]:items-center max-[861px]:[&>tbody>tr]:gap-x-4 max-[861px]:[&>tbody>tr]:gap-y-1.5 max-[861px]:[&>tbody>tr]:border-t max-[861px]:[&>tbody>tr]:border-wedly-bd max-[861px]:[&>tbody>tr]:px-4 max-[861px]:[&>tbody>tr]:py-3 max-[861px]:[&>tbody>tr>td]:border-0 max-[861px]:[&>tbody>tr>td]:p-0 max-[861px]:[&>tbody>tr>td]:text-left max-[861px]:[&>tbody>tr>td:first-child]:min-w-0 max-[861px]:[&>tbody>tr>td:first-child]:flex-1 max-[861px]:[&>tbody>tr>td:first-child]:basis-3/5";
/** 좁은 화면에서 한 줄을 다 쓰는 칸. */
export const FULL_CELL = "max-[861px]:basis-full";

/** 표 머리가 숨는 좁은 화면에서만 값 앞에 붙는 칸 이름. */
export function CellName({ children }: { children: string }) {
  return <span className="mr-1.5 text-wedly-hint text-wedly-t2 min-[861px]:hidden">{children}</span>;
}
