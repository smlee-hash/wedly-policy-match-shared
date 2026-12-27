"use client";

// 「오늘 할 일」 화면이 나눠 쓰는 작은 부품 — 단추 모양 · 체크 동그라미 · 접힘.
import type { ReactNode } from "react";
import { TodayIcon } from "./TodayIcon";

export const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent";
/** 휴대폰에서 누르는 곳은 40px 이상. */
export const PRESS = "max-[861px]:min-h-10";

/** 화면에 하나뿐인 파란 채움 단추. */
export const MAIN_BUTTON = `inline-flex min-h-[52px] items-center justify-center gap-2 rounded-wedly-btn bg-wedly-accent px-7 text-center text-[17px] font-bold leading-6 text-white transition-colors hover:bg-wedly-accent-hover disabled:pointer-events-none disabled:opacity-50 focus-visible:ring-offset-2 max-[861px]:w-full ${RING}`;
export const PLAIN_BUTTON = `inline-flex min-h-11 items-center justify-center gap-2 rounded-wedly-btn border border-wedly-bd bg-white px-5 text-center text-wedly-section font-semibold text-wedly-t1 transition-colors hover:border-wedly-bd-blue hover:bg-wedly-bg-page disabled:pointer-events-none disabled:opacity-50 ${RING}`;
export const SMALL_BUTTON = `inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-wedly-btn border border-wedly-bd bg-white px-3 text-wedly-sub font-semibold text-wedly-t1 transition-colors hover:border-wedly-bd-blue hover:bg-wedly-bg-page disabled:pointer-events-none disabled:opacity-50 ${PRESS} ${RING}`;
export const TEXT_BUTTON = `rounded-wedly-btn py-0.5 text-wedly-tablehead font-semibold text-wedly-accent-ink hover:underline ${PRESS} ${RING}`;

/** 끝낸 것은 초록 체크, 아직이면 빈 동그라미. */
export const Check = ({ on, className = "size-4" }: { on: boolean; className?: string }) => (
  <span
    aria-hidden="true"
    className={`grid shrink-0 place-items-center rounded-full border-2 text-white ${on ? "border-wedly-green bg-wedly-green" : "border-wedly-bd bg-white"} ${className}`}
  >
    {on && <TodayIcon name="ok" size={12} />}
  </span>
);

export const Num = ({ value, unit, className = "" }: { value: number; unit: string; className?: string }) => (
  <span className={`whitespace-nowrap font-bold tabular-nums tracking-[-0.02em] text-wedly-t1 ${className}`}>
    {value.toLocaleString("ko-KR")}
    <small className="ml-0.5 font-semibold tracking-normal text-wedly-t2">{unit}</small>
  </span>
);

/** 접힌 한 줄. 누르면 펼쳐지고, 다시 그려도 펼친 채로 남는다. */
export function Fold({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className="mt-1.5 border-t border-wedly-bd px-2 pt-1.5">
      <summary className={`flex min-h-8 cursor-pointer list-none items-center gap-1 text-wedly-tablehead font-semibold text-wedly-t2 [&::-webkit-details-marker]:hidden ${PRESS} ${RING} rounded-wedly-btn`}>
        <span className="min-w-0 flex-1 break-keep">{title}</span>
        <span aria-hidden="true" className="transition-transform duration-150 motion-reduce:transition-none [details[open]>summary>&]:rotate-90">
          <TodayIcon name="right" size={14} />
        </span>
      </summary>
      <div className="pb-1">{children}</div>
    </details>
  );
}
