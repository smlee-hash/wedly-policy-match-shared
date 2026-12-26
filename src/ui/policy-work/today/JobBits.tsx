"use client";

// 가운데 카드의 몸통이 나눠 쓰는 부품 — 상자 · 사실 목록 · 단추 줄 · 적는 칸.
import type { ReactNode } from "react";
import { MAIN_BUTTON, RING } from "./TodayBits";
import type { Fact } from "./today-talk";

/** 두 칸. 좁은 화면에서는 위아래로 쌓인다. */
export const Two = ({ children }: { children: ReactNode }) => (
  <div className="mt-4 grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] items-start gap-4 max-[1180px]:grid-cols-1">{children}</div>
);

export const Box = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => (
  <section className="min-w-0 rounded-wedly-inner border border-wedly-bd bg-wedly-bg-page px-4 py-3.5">
    <h3 className="text-wedly-sub font-bold text-wedly-t1">{title}</h3>
    {note && <p className="break-keep text-wedly-tablehead text-wedly-t2">{note}</p>}
    {children}
  </section>
);

export const Facts = ({ rows }: { rows: Fact[] }) => (
  <dl className="mt-2 grid gap-1.5">
    {rows.map(({ label, text }) => (
      <div key={label} className="flex items-baseline justify-between gap-3">
        <dt className="shrink-0 text-wedly-sub text-wedly-t2">{label}</dt>
        <dd className="min-w-0 break-keep text-right text-wedly-sub font-semibold text-wedly-t1 [overflow-wrap:anywhere]">{text}</dd>
      </div>
    ))}
  </dl>
);

/** 카드의 맨 아래 단추 줄. */
export const Acts = ({ top = "mt-5", children }: { top?: string; children: ReactNode }) => <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${top}`}>{children}</div>;

export const Hint = ({ id, children }: { id?: string; children: ReactNode }) => (
  <p id={id} className="min-w-0 break-keep text-wedly-tablehead text-wedly-t2">
    {children}
  </p>
);

/** 저장을 막은 까닭. 바로 읽어 준다. */
export const MissText = ({ id, text }: { id?: string; text: string | null }) => (
  <p id={id} role="status" className={`break-keep text-wedly-tablehead font-semibold text-wedly-red-ink ${text ? "mt-2" : ""}`}>
    {text}
  </p>
);

export const FIELD = `min-h-11 w-full max-w-[200px] rounded-wedly-input border border-wedly-bd bg-white px-3 text-wedly-section text-wedly-t1 aria-[invalid=true]:border-wedly-red max-[861px]:max-w-none max-[861px]:text-base ${RING}`;
export const AREA = `w-full rounded-wedly-input border border-wedly-bd bg-white px-3 py-2.5 text-wedly-section leading-[22px] text-wedly-t1 aria-[invalid=true]:border-wedly-red max-[861px]:text-base ${RING}`;

export const Labeled = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <div className="grid min-w-0 gap-1 max-[861px]:w-full">
    <label htmlFor={id} className="text-wedly-tablehead font-semibold text-wedly-t2">
      {label}
    </label>
    {children}
  </div>
);

export const MainButton = ({ children, onClick, disabled, why }: { children: ReactNode; onClick: () => void; disabled?: boolean; why?: string }) => (
  <button type="button" onClick={onClick} disabled={disabled} aria-describedby={why} className={MAIN_BUTTON}>
    {children}
  </button>
);

/** 틀린 칸으로 초점을 옮긴다. */
export function focusField(id: string): void {
  if (typeof document === "undefined") return;
  document.getElementById?.(id)?.focus();
}

/** 새로 열린 칸이나 안내가 화면 밖에 있으면 보이는 데까지만 움직인다. `ref` 로 쓴다. */
export const bringIntoView = (node: HTMLElement | null): void => node?.scrollIntoView?.({ block: "nearest" });
