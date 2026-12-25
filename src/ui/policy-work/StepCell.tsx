"use client";

// 단계 막대(여섯 칸)와 할 일 차례 막대(네 칸)가 함께 쓰는 접힌 한 줄과 칸 하나 — 두 막대는 같은 모양이다.
import type { ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

export type StepState = "done" | "now" | "stop" | "rest";

const TOP_LINE: Record<StepState, string> = {
  done: "border-t-transparent",
  now: "border-t-wedly-accent",
  stop: "border-t-wedly-gold-ink",
  rest: "border-t-transparent",
};

const DOT: Record<StepState, string> = {
  done: "border-wedly-green bg-wedly-green text-white",
  now: "border-wedly-accent bg-wedly-accent text-white",
  stop: "border-wedly-gold-ink bg-wedly-gold-ink text-white",
  rest: "border-wedly-bd bg-white text-wedly-t2",
};

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent";

/** 칸들이 놓이는 옅은 파란 띠. 좁은 화면에서는 펴기 전까지 숨고, 펴면 세로 목록이 된다. */
export const stepRowClass = (count: 4 | 6, open: boolean): string =>
  `grid bg-wedly-bg-gray max-[861px]:grid-cols-1 ${count === 6 ? "grid-cols-6" : "grid-cols-4"}${open ? "" : " max-[861px]:hidden"}`;

/** 좁은 화면에서 접힌 한 줄. */
export function StepFold({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className={`hidden min-h-12 w-full items-center justify-between gap-2 bg-white px-4 py-2 text-left max-[861px]:flex ${FOCUS}`}>
      <span className="min-w-0 break-keep text-wedly-sub text-wedly-t2">{children}</span>
      <Chevron aria-hidden className="size-4 shrink-0 text-wedly-t2" />
    </button>
  );
}

/** 번호 동그라미 · 이름 · 둘째 줄. `onClick` 이 있으면 누르는 칸, 없으면 목록 한 칸이다. */
export function StepCell({
  mark,
  hideMark,
  label,
  sub,
  state,
  pressed,
  onClick,
}: {
  /** 동그라미 안의 번호나 ✓. */
  mark: ReactNode;
  /** 차례가 목록으로 이미 읽히는 곳에서는 동그라미를 읽지 않는다. */
  hideMark?: boolean;
  label: string;
  sub: string;
  state: StepState;
  /** 눌러서 보고 있는 칸. */
  pressed?: boolean;
  onClick?: () => void;
}) {
  const here = state === "now" || state === "stop";
  const look = [
    "grid min-w-0 content-start gap-0.5 border-l border-t-[3px] border-l-wedly-bd px-3 py-2.5 text-left first:border-l-0",
    "max-[861px]:min-h-12 max-[861px]:w-full max-[861px]:grid-cols-[minmax(0,1fr)_auto] max-[861px]:content-center max-[861px]:items-center max-[861px]:border-l-0 max-[861px]:border-t max-[861px]:border-t-wedly-bd max-[861px]:px-4 max-[861px]:py-2",
    TOP_LINE[state],
    here || pressed ? "bg-white text-wedly-t1" : `text-wedly-t2${onClick ? " hover:bg-wedly-bg-page" : ""}`,
    here ? "max-[861px]:shadow-[inset_3px_0_0_var(--wedly-accent)]" : "",
  ].join(" ");
  const body = (
    <>
      <b className="flex items-center gap-1.5 break-keep text-wedly-sub font-semibold">
        <span aria-hidden={hideMark || undefined} className={`grid size-[18px] shrink-0 place-items-center rounded-full border text-wedly-hint ${DOT[state]}`}>
          {mark}
        </span>{" "}
        {label}
      </b>
      <small className="break-keep text-wedly-hint">{sub}</small>
    </>
  );
  const current = here ? "step" : undefined;
  return onClick ? (
    <button type="button" aria-pressed={pressed} aria-current={current} onClick={onClick} className={`${look} ${FOCUS}`}>
      {body}
    </button>
  ) : (
    <li aria-current={current} className={look}>
      {body}
    </li>
  );
}
