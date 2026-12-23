"use client";

// 오늘 안내 화면의 공통 상태 조각(NO.1061) — 뼈대·읽기 실패·빈 화면·아이콘 타일·알약 단추, 그리고 바퀴·담당자별 읽기.
import { useEffect, useState, type ReactNode } from "react";
import { Skeleton, StatusBox } from "@wedly/ui-shared/ui";
import { buttonClass, sectionCardClass } from "./classes";
import { GUIDE_READ_FAILED, guideErrorText } from "./useGuideToday";

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";

/** 보기·거르기 알약 단추 — 고른 것은 파랑 테두리와 파랑 글자. */
export const pillClass = (on: boolean): string =>
  `whitespace-nowrap rounded-full border bg-white px-3 py-1.5 text-wedly-sub max-[861px]:min-h-10 ${FOCUS} ${
    on ? "border-wedly-accent font-semibold text-wedly-accent-ink ring-1 ring-wedly-accent" : "border-wedly-bd text-wedly-t2 hover:bg-wedly-bg-gray"
  }`;

const TILE = { blue: "bg-wedly-accent text-white", green: "bg-wedly-green text-white", gold: "bg-wedly-gold text-wedly-navy" };

export function GuideTile({ tone, children }: { tone: keyof typeof TILE; children: ReactNode }) {
  return <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${TILE[tone]}`}>{children}</span>;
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
          다시 읽기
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

/** 「이번 바퀴 전체」「담당자별」 읽기 — `key` 가 바뀌면 다시 읽고, 앞 요청은 끊는다. */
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
