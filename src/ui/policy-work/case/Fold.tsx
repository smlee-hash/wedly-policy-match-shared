// 접는 줄 — 오른쪽 파란 글자가 누르면 무엇이 되는지 말한다.
import type { ReactNode } from "react";

export function Fold({
  title,
  open,
  onToggle,
  words = ["펼치기", "접기"],
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  /** 접혀 있을 때 · 펼쳐 있을 때의 글자. */
  words?: readonly [string, string];
  children: ReactNode;
}) {
  return (
    <div className="border-t border-wedly-bg-gray">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-10 w-full items-center justify-between gap-2 px-4 py-2 text-left text-wedly-sub font-semibold text-wedly-t1 hover:bg-wedly-bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent"
      >
        {title}
        <span className="shrink-0 font-normal text-wedly-accent-ink">{words[open ? 1 : 0]}</span>
      </button>
      {open && children}
    </div>
  );
}
