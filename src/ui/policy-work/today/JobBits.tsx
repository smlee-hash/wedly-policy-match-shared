"use client";

// 가운데 카드의 몸통이 나눠 쓰는 부품 — 상자 · 사실 목록 · 단추 줄 · 적는 칸.
import type { ReactNode } from "react";
import { MAIN_BUTTON, RING } from "./TodayBits";
import type { Fact } from "./today-talk";

/** 두 칸. 화면 틀(@container/work)이 980px보다 좁으면 오른쪽 칸에 전화번호 한 줄이 들어가지 않아 위아래로 쌓는다. */
export const Two = ({ children }: { children: ReactNode }) => (
  <div className="mt-4 grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] items-start gap-4 @max-[980px]/work:grid-cols-1">{children}</div>
);

export const Box = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => (
  <section className="min-w-0 rounded-wedly-inner border border-wedly-bd bg-wedly-bg-page px-4 py-3.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <h3 className="text-wedly-sub font-bold text-wedly-t1">{title}</h3>
      {note && <p className="break-keep text-wedly-hint text-wedly-t2">{note}</p>}
    </div>
    {children}
  </section>
);

export const Facts = ({ rows }: { rows: Fact[] }) => (
  <dl className="mt-2 grid gap-2">
    {rows.map(({ label, text }) => (
      <div key={label} className="flex items-baseline justify-between gap-3">
        <dt className="shrink-0 text-wedly-sub text-wedly-t2">{label}</dt>
        <dd className="min-w-0 break-keep text-right text-wedly-sub font-semibold text-wedly-t1 [overflow-wrap:anywhere]">{text}</dd>
      </div>
    ))}
  </dl>
);

/** 카드의 맨 아래 단추 줄. 휴대폰에서는 테두리 단추가 남은 폭을 나눠 채우고, 글자뿐인 단추는 그대로 둔다. 안내 글은 단추를 좁히지 않게 제 줄을 쓴다. */
export const Acts = ({ top = "mt-5", children }: { top?: string; children: ReactNode }) => (
  <div className={`flex flex-wrap items-center gap-2 max-[861px]:[&>.border]:flex-auto max-[861px]:[&>p]:basis-full ${top}`}>{children}</div>
);

/** 덧붙이는 안내. 단추 줄 밖에 홀로 서면 `small` 로 한 단계 작게 둔다. */
export const Hint = ({ id, small = false, children }: { id?: string; small?: boolean; children: ReactNode }) => (
  <p id={id} className={`min-w-0 break-keep text-wedly-t2 ${small ? "text-wedly-hint" : "text-wedly-tablehead"}`}>
    {children}
  </p>
);

/** 저장을 막은 까닭. 바로 읽어 준다. */
export const MissText = ({ id, text }: { id?: string; text: string | null }) => (
  <p id={id} role="status" className={`break-keep text-wedly-tablehead font-semibold text-wedly-red-ink ${text ? "mt-2" : ""}`}>
    {text}
  </p>
);

export const FIELD = `min-h-11 w-[200px] max-w-full rounded-wedly-btn border border-wedly-bd bg-white px-3 text-wedly-section font-semibold text-wedly-t1 transition-colors motion-reduce:transition-none hover:border-wedly-bd-blue aria-[invalid=true]:border-wedly-red max-[861px]:w-full max-[861px]:text-base ${RING}`;
export const AREA = `block min-h-[118px] w-full resize-y rounded-wedly-btn border border-wedly-bd bg-wedly-bg-page p-3 text-wedly-section leading-[22px] [field-sizing:content] text-wedly-t1 aria-[invalid=true]:border-wedly-red max-[861px]:text-base ${RING}`;

/** 휴대폰에서 옆 칸과 나란히 설 수 있는 가장 좁은 폭. 모자라면 다음 줄로 내려간다. 날짜 칸은 달력 그림까지 들어가 더 넓다. */
const ROOM = { day: "max-[861px]:flex-[1_1_160px]", text: "max-[861px]:flex-[1_1_140px]", amount: "max-[861px]:flex-[1_1_120px]" } as const;

/** 이름이 붙은 적는 칸. 칸은 제 폭보다 커지지 않아 옆 칸을 덮지 않는다. */
export const Labeled = ({ id, label, room = "text", children }: { id: string; label: string; room?: keyof typeof ROOM; children: ReactNode }) => (
  <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 ${ROOM[room]}`}>
    <label htmlFor={id} className="text-wedly-tablehead text-wedly-t2">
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
