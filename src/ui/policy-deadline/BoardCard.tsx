"use client";

// 목록 탭(정책별 고객사·연락 예정 업체)의 카드 한 장 —
// 제목·도구 / 거르기 한 줄 / 「필터 더 보기」 / 목록. 카드 안에 상자를 더 두지 않는다.
import { useId, useState, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { buttonClass, sectionCardClass } from "./classes";
import { TOUCH } from "./DeadlineBits";
import { LISTCARD_COPY } from "./guide-copy";

/** 큰 목록의 머리 띠 — 두 탭이 같은 파란 머리를 쓴다(펼친 안쪽 표는 연한 머리). */
export const LIST_HEAD = "bg-wedly-accent px-4 py-2 text-wedly-tablehead font-semibold text-white";

export function BoardCard({
  title,
  count,
  lead,
  tools,
  filters,
  more,
  changed = 0,
  busy,
  children,
}: {
  title: string;
  /** 지금 목록에 나온 줄 수 — 이 카드의 답 하나. 읽기 전이면 비운다. */
  count?: string;
  /** 이 목록에서 무엇을 하면 되는지 한 문장. */
  lead: string;
  tools?: ReactNode;
  /** 늘 보이는 거르기 — 두세 개만. */
  filters: ReactNode;
  /** 「필터 더 보기」 안에 접어 두는 거르기. */
  more: ReactNode;
  /** 접어 둔 거르기 가운데 처음 값과 달라진 개수 — 접혀 있어도 걸러진 줄 알게 한다. */
  changed?: number;
  busy?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const moreId = useId();
  return (
    <section aria-label={title} aria-busy={busy} className={sectionCardClass("none", "min-w-0 break-keep")}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2 className="text-wedly-section font-semibold text-wedly-navy">{title}</h2>
            {count && <b className="text-wedly-value font-bold tabular-nums text-wedly-navy">{count}</b>}
          </div>
          <p className="mt-0.5 text-wedly-sub text-wedly-t2">{lead}</p>
        </div>
        {tools}
      </div>
      <div role="group" aria-label="거르기" className="border-b border-wedly-bd px-4 pb-4 pt-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {filters}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={moreId}
            onClick={() => setOpen((v) => !v)}
            className={buttonClass("secondary", "sm", `ml-auto ${TOUCH}`)}
          >
            <SlidersHorizontal size={14} aria-hidden />
            {open ? LISTCARD_COPY.less : LISTCARD_COPY.more}
            {changed > 0 && (
              <b className="font-bold tabular-nums text-wedly-accent-ink">
                {changed}
                <span className="sr-only">{LISTCARD_COPY.changed}</span>
              </b>
            )}
            <ChevronDown
              size={14}
              aria-hidden
              className={`transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
            />
          </button>
        </div>
        <div id={moreId}>
          {open && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-wedly-bd pt-3">{more}</div>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}
