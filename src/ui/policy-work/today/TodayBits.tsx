"use client";

// 「오늘 할 일」 화면이 나눠 쓰는 작은 부품 — 단추 모양 · 체크 동그라미 · 접힘.
import type { ReactNode } from "react";
import { TodayIcon } from "./TodayIcon";

export const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent";
/** 휴대폰에서 누르는 곳은 40px 이상. */
export const PRESS = "max-[861px]:min-h-10";

/** 화면에 하나뿐인 파란 채움 단추. */
export const MAIN_BUTTON = `inline-flex min-h-[52px] items-center justify-center gap-2 rounded-wedly-btn bg-wedly-accent px-7 text-center text-[17px] font-bold leading-6 text-white transition-colors motion-reduce:transition-none hover:bg-wedly-accent-hover active:bg-wedly-accent-active disabled:pointer-events-none disabled:bg-wedly-bg-gray disabled:text-wedly-t2 focus-visible:ring-offset-2 max-[861px]:w-full ${RING}`;
export const PLAIN_BUTTON = `inline-flex min-h-11 items-center justify-center gap-2 rounded-wedly-btn border border-wedly-bd bg-white px-5 text-center text-wedly-section font-semibold text-wedly-t1 transition-colors motion-reduce:transition-none hover:border-wedly-bd-blue hover:bg-wedly-bg-page disabled:pointer-events-none disabled:opacity-50 ${RING}`;
export const SMALL_BUTTON = `inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-wedly-btn border border-wedly-bd bg-white px-3.5 text-wedly-sub font-semibold text-wedly-t1 transition-colors motion-reduce:transition-none hover:border-wedly-bd-blue hover:bg-wedly-bg-page disabled:pointer-events-none disabled:opacity-50 ${PRESS} ${RING}`;
/** 값 옆에 붙는 복사 단추. */
export const COPY_BUTTON = `inline-flex min-h-8 items-center justify-center whitespace-nowrap rounded-wedly-btn border border-wedly-bd bg-white px-3 text-wedly-tablehead font-semibold text-wedly-t1 transition-colors motion-reduce:transition-none hover:border-wedly-accent hover:bg-wedly-bg-page ${PRESS} ${RING}`;
export const TEXT_BUTTON = `rounded-wedly-btn py-0.5 text-wedly-tablehead font-semibold text-wedly-accent-ink hover:underline ${PRESS} ${RING}`;
/** 글자뿐인 단추처럼 보이는 주소 링크. 단추와 달리 글자가 칸 위쪽에 붙으므로 가운데로 맞춘다. */
export const TEXT_LINK = `inline-flex items-center ${TEXT_BUTTON}`;

/** 끝낸 것은 초록 체크, 아직이면 빈 동그라미, 와야 하는데 안 온 것(`miss`)은 빨간 엑스. */
export const Check = ({ on, miss = false, className = "size-4" }: { on: boolean; miss?: boolean; className?: string }) => (
  <span
    aria-hidden="true"
    className={`grid shrink-0 place-items-center rounded-full border-2 text-white ${on ? "border-wedly-green bg-wedly-green" : miss ? "border-wedly-red bg-wedly-red" : "border-wedly-bd bg-white"} ${className}`}
  >
    {(on || miss) && <TodayIcon name={on ? "ok" : "no"} size={12} />}
  </span>
);

export const Num = ({ value, unit, className = "" }: { value: number; unit: string; className?: string }) => (
  <span className={`whitespace-nowrap font-bold tabular-nums tracking-[-0.02em] text-wedly-t1 ${className}`}>
    {value.toLocaleString("ko-KR")}
    <small className="font-semibold tracking-normal text-wedly-t2">{unit}</small>
  </span>
);

/** 접힌 한 줄. 누르면 펼쳐지고, 다시 그려도 펼친 채로 남는다. 상자 안의 덧붙임은 `inline` 으로 파란 글자만 둔다. */
export function Fold({ title, open, inline = false, children }: { title: string; open?: boolean; inline?: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className={inline ? "mt-2" : "mt-2 border-t border-wedly-bd px-2 pb-1 pt-2"}>
      <summary
        className={`cursor-pointer list-none items-center gap-2 rounded-wedly-btn font-semibold [&::-webkit-details-marker]:hidden ${inline ? "inline-flex min-h-7 text-wedly-tablehead text-wedly-accent-ink" : "flex min-h-7 text-wedly-sub text-wedly-t1"} ${PRESS} ${RING}`}
      >
        <span className={`min-w-0 break-keep ${inline ? "" : "flex-1"}`}>{title}</span>
        <span
          aria-hidden="true"
          className={`shrink-0 rotate-45 border-b-2 border-r-2 transition-transform duration-150 motion-reduce:transition-none [details[open]>summary>&]:rotate-[225deg] ${
            inline ? "size-1.5 -translate-y-0.5 border-current [details[open]>summary>&]:translate-y-0.5" : "size-[7px] border-wedly-muted"
          }`}
        />
      </summary>
      <div>{children}</div>
    </details>
  );
}
