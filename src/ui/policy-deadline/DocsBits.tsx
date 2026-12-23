"use client";

// 서류 준비 표시의 작은 부품(NO.1061) — 서류 마감 줄 · 표시 단추 셋 · 「받을 자료 모두 요청함」.
import { DOCS_DUE_RULES } from "../../serve/policy-deadline/docs-due";
import type { TrackedDoc, DocsSummary } from "../../serve/policy-deadline/docs-status";
import type { DocMark } from "../../serve/policy-deadline/types";
import { Badge } from "../Badge";
import { markClass } from "./GuideStates";
import { buttonClass } from "./classes";
import { DOCS_COPY } from "./guide-copy";
import { dayName, unaskedKeys } from "./guide-view";
import type { DocsMarking } from "./useDocMarks";

const MARKS: DocMark[] = ["asked", "ready", "skip"];

/** 안내 줄에는 단추가 없고, 이미 가진 자료는 표시가 남아 있을 때만(되돌릴 수 있게) 둔다. */
const canMark = (item: TrackedDoc): boolean => item.state !== "notice" && (item.state !== "have" || item.mark !== null);

/** 우리가 쓰는 서류는 고객에게 요청하지 않는다 — 이미 눌러 둔 표시는 풀 수 있게 남긴다. */
const marksOf = (item: TrackedDoc): DocMark[] => MARKS.filter((mark) => mark !== "asked" || item.state !== "write" || item.mark === "asked");

const PACE_TONE = { late: "red", soon: "yellow", ok: "blue", ready: "green", open: "default" } as const;

/** 서류를 언제까지 다 준비해야 하는가 — 남은 수는 단계 막대에 있어 여기서 되풀이하지 않는다. */
export function DocsDueLine({ summary }: { summary: DocsSummary }) {
  if (summary.due === null) return <p className="min-w-0 text-wedly-sub text-wedly-t1">{DOCS_COPY.noDue}</p>;
  const pace = DOCS_COPY.paces[summary.pace];
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-wedly-sub">
      <span className="text-wedly-t2">{DOCS_COPY.dueHead}</span>
      <span>
        <b className="font-semibold tabular-nums text-wedly-t1">{dayName(summary.due)}</b>
        <span className="ml-2 text-wedly-hint text-wedly-t2">{DOCS_COPY.dueWhy(DOCS_DUE_RULES.leadDays)}</span>
      </span>
      {pace && <Badge variant={PACE_TONE[summary.pace]}>{pace}</Badge>}
    </p>
  );
}

/** 자료 한 줄의 표시 — 단추 셋과 그 자리의 실패 알림. 보일 것이 없으면 아무것도 그리지 않는다. */
export function DocMarkLine({ item, marks, className = "" }: { item: TrackedDoc; marks: DocsMarking; className?: string }) {
  const buttons = canMark(item);
  const error = marks.errors[item.docKey];
  if (!buttons && !error) return null;
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {buttons && (
        <span role="group" aria-label={DOCS_COPY.markGroup(item.label)} className="inline-flex divide-x divide-wedly-bd overflow-hidden rounded-wedly-input border border-wedly-bd">
          {marksOf(item).map((value) => {
            const on = item.mark === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                disabled={marks.pending.has(item.docKey)}
                onClick={() => marks.mark([item.docKey], on ? null : value)}
                className={markClass(on, value === "ready")}
              >
                {DOCS_COPY.marks[value]}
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
      {DOCS_COPY.askAll}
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
