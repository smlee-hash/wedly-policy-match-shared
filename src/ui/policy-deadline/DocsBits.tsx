"use client";

// 서류 준비 표시의 작은 부품(NO.1061) — 서류 마감 줄 · 표시 단추 셋 · 「받을 자료 모두 요청함」.
import type { TrackedDoc, DocsSummary } from "../../serve/policy-deadline/docs-status";
import type { DocMark } from "../../serve/policy-deadline/types";
import { Badge } from "../Badge";
import { FOCUS } from "./GuideStates";
import { buttonClass } from "./classes";
import { docsBadge, docsDueLine, unaskedKeys } from "./guide-view";
import type { DocsMarking } from "./useDocMarks";

export const DOCS_SAVE_NOTE = "자료 표시는 누르는 즉시 저장됩니다.";

const MARKS: { value: DocMark; label: string }[] = [
  { value: "asked", label: "요청함" },
  { value: "ready", label: "준비됨" },
  { value: "skip", label: "해당 없음" },
];

/** 안내 줄에는 단추가 없고, 이미 가진 자료는 표시가 남아 있을 때만(되돌릴 수 있게) 둔다. */
const canMark = (item: TrackedDoc): boolean => item.state !== "notice" && (item.state !== "have" || item.mark !== null);

/** 서류 준비 마감 한 줄과 상태 딱지. */
export function DocsDueLine({ summary }: { summary: DocsSummary }) {
  const badge = docsBadge(summary);
  return (
    <p className="mt-1 flex flex-wrap items-center justify-between gap-2 break-keep text-wedly-sub text-wedly-t1">
      <span className="min-w-0">{docsDueLine(summary.due)}</span>
      <Badge variant={badge.tone}>{badge.label}</Badge>
    </p>
  );
}

/** 표시가 정한 자료 상태 — 있으면 「고객에게 받기」 같은 처음 상태 대신 이것을 보인다. */
export function markState(item: TrackedDoc): { label: string; tone: "green" | "blue" } | null {
  if (item.mark === "ready") return { label: "준비됨", tone: "green" };
  if (item.mark === "skip") return { label: "해당 없음", tone: "green" };
  return item.mark === "asked" && !item.done ? { label: "요청함", tone: "blue" } : null;
}

/** 자료 한 줄의 표시 — 단추 셋과 그 자리의 실패 알림. 보일 것이 없으면 아무것도 그리지 않는다. */
export function DocMarkLine({ item, marks, className = "" }: { item: TrackedDoc; marks: DocsMarking; className?: string }) {
  const buttons = canMark(item);
  const error = marks.errors[item.docKey];
  if (!buttons && !error) return null;
  return (
    <div className={`mt-1 flex flex-wrap items-center gap-2 ${className}`}>
      {buttons && (
        <span role="group" aria-label={`${item.label} 준비 표시`} className="flex flex-wrap gap-1">
          {MARKS.map((option) => {
            const on = item.mark === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={on}
                disabled={marks.pending.has(item.docKey)}
                onClick={() => marks.mark([item.docKey], on ? null : option.value)}
                className={`min-h-[26px] whitespace-nowrap rounded-wedly-btn border bg-white px-2.5 text-wedly-hint transition-colors duration-150 disabled:opacity-50 max-[861px]:min-h-10 ${FOCUS} ${
                  on ? "border-wedly-accent font-semibold text-wedly-accent-ink" : "border-wedly-bd text-wedly-t2 hover:bg-wedly-bg-gray"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </span>
      )}
      {error && (
        <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">
          {error}
        </span>
      )}
    </div>
  );
}

/** 아직 표시가 없는 받을 자료를 한 번에 「요청함」으로 — 남은 것이 없으면 그리지 않는다. */
export function AskAllButton({ items, marks }: { items: readonly TrackedDoc[]; marks: DocsMarking }) {
  const keys = unaskedKeys(items);
  if (keys.length === 0) return null;
  return (
    <button type="button" className={buttonClass("secondary", "sm", "min-h-10")} onClick={() => marks.mark(keys, "asked", true)}>
      받을 자료 모두 요청함
    </button>
  );
}

export function DocsListError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">
      {message}
    </span>
  );
}
