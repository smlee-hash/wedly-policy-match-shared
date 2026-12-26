// 접는 줄 — 오른쪽 파란 글자가 누르면 무엇이 되는지 말한다.
import { type ReactNode, useId } from "react";

export function Fold({
  title,
  label,
  open,
  onToggle,
  words = ["펼치기", "접기"],
  keep,
  children,
}: {
  title: ReactNode;
  /** 보이는 글이 바뀌는 줄의 늘 같은 이름. 그때 보이는 글은 설명으로 읽힌다. */
  label?: string;
  open: boolean;
  onToggle: () => void;
  /** 접혀 있을 때 · 펼쳐 있을 때의 글자. */
  words?: readonly [string, string];
  /** 접혀 있어도 붙여 둔다 — 안에서 받은 것과 누른 것이 남는다. */
  keep?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <div className="border-t border-wedly-bg-gray">
      <button
        type="button"
        aria-expanded={open}
        aria-label={label}
        aria-describedby={label ? titleId : undefined}
        onClick={onToggle}
        className="flex min-h-10 w-full items-center justify-between gap-2 px-4 py-2 text-left text-wedly-sub font-semibold text-wedly-t1 hover:bg-wedly-bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent"
      >
        {label ? (
          <span id={titleId} className="min-w-0 break-keep">
            {title}
          </span>
        ) : (
          title
        )}
        <span className="shrink-0 font-normal text-wedly-accent-ink">{words[open ? 1 : 0]}</span>
      </button>
      {keep ? <div hidden={!open}>{children}</div> : open && children}
    </div>
  );
}
