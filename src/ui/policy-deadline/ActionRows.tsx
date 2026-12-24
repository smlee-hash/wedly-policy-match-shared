"use client";

// 두 칸의 줄과 칸(NO.1061) — 서류는 오른쪽 표시 단추로, 할 일은 왼쪽 체크 칸으로 끝낸다. 그 밖의 설명·딱지는 두지 않는다.
// 칸이 좁으면 단추가 글 아래로 내려간다.
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, CircleCheck, FileText, Info, PenLine, Search } from "lucide-react";
import { todoDocKey, type ActionTodoView } from "../../engine/action-plan";
import type { TrackedDoc } from "../../serve/policy-deadline/docs-status";
import { DocMarkLine } from "./DocsBits";
import { FOCUS } from "./GuideStates";
import { docNote, rowGroups, todoNote, type ActionRow } from "./action-view";
import { fileHref } from "./brief-view";
import { ACTION_COPY, COMMON_COPY } from "./guide-copy";
import type { DocsMarking } from "./useDocMarks";

const ROW = "flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 last:pb-0";
const WORDS = "flex min-w-0 flex-1 basis-56 items-start gap-2";
const TEXT = "flex min-w-0 flex-col gap-0.5";
const NOTE = "min-w-0 text-wedly-hint text-wedly-t2 [overflow-wrap:anywhere]";
const LINK = `flex min-h-10 items-center rounded-sm text-wedly-hint text-wedly-accent-ink underline [overflow-wrap:anywhere] min-[861px]:min-h-7 ${FOCUS}`;

/** 서류 줄 앞의 모양 — 받을 서류·우리가 쓸 것·확인할 것·끝남을 글을 읽기 전에 가른다. */
function Mark({ kind }: { kind: TrackedDoc["state"] | "done" }) {
  const box = "mt-px shrink-0";
  if (kind === "done" || kind === "have") return <CircleCheck size={16} aria-hidden className={`${box} text-wedly-green`} />;
  if (kind === "need") return <FileText size={16} aria-hidden className={`${box} text-wedly-gold-ink`} />;
  if (kind === "write") return <PenLine size={16} aria-hidden className={`${box} text-wedly-purple`} />;
  if (kind === "check") return <Search size={16} aria-hidden className={`${box} text-wedly-purple`} />;
  return <Info size={16} aria-hidden className={`${box} text-wedly-t2`} />;
}

const labelClass = (done: boolean): string =>
  `min-w-0 text-wedly-sub [overflow-wrap:anywhere] ${done ? "font-normal text-wedly-t2" : "font-semibold text-wedly-t1"}`;

function FileLink({ item }: { item: TrackedDoc }) {
  const href = item.file ? fileHref(item.file.url) : "";
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {item.file?.name || COMMON_COPY.openFile}
    </a>
  );
}

function DocRow({ item, known, marks }: { item: TrackedDoc; known: boolean; marks?: DocsMarking }) {
  const note = docNote(item, known);
  return (
    <li className={ROW}>
      <div className={WORDS}>
        <Mark kind={item.done ? "done" : item.state} />
        <div className={TEXT}>
          <b className={labelClass(item.done && item.state !== "have")}>{item.label}</b>
          {note && <span className={NOTE}>{note}</span>}
          {known && <FileLink item={item} />}
        </div>
      </div>
      {marks && <DocMarkLine item={item} marks={marks} />}
    </li>
  );
}

/** 할 일의 체크 칸 — 끝난 일만 초록으로 채운다. */
function CheckBox({ done }: { done: boolean }) {
  return (
    <span aria-hidden className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded border-2 ${done ? "border-wedly-green bg-wedly-green text-white" : "border-wedly-muted bg-white"}`}>
      {done && <Check size={14} />}
    </span>
  );
}

function TodoRow({ todo, marks }: { todo: ActionTodoView; marks?: DocsMarking }) {
  const key = todoDocKey(todo.id);
  const error = marks?.errors[key];
  const words = (
    <>
      <CheckBox done={todo.done} />
      <span className={TEXT}>
        <b className={labelClass(todo.done)}>{todo.text}</b>
        <span className={NOTE}>{todoNote(todo)}</span>
      </span>
    </>
  );
  if (!marks) return <li className="flex min-w-0 items-start gap-2 py-3 last:pb-0">{words}</li>;
  return (
    <li className="min-w-0 py-1">
      <button
        type="button"
        role="checkbox"
        aria-checked={todo.done}
        disabled={marks.pending.has(key)}
        onClick={() => marks.mark([key], todo.done ? null : "ready")}
        className={`flex min-h-10 w-full min-w-0 items-start gap-2 rounded-wedly-input py-2 text-left transition-colors duration-150 ease-out hover:bg-wedly-bg-page disabled:opacity-50 motion-reduce:transition-none ${FOCUS}`}
      >
        {words}
      </button>
      {error && (
        <p role="alert" className="min-w-0 pl-7 text-wedly-hint text-wedly-red-ink">
          {error}
        </p>
      )}
    </li>
  );
}

function Row({ row, known, marks }: { row: ActionRow; known: boolean; marks?: DocsMarking }) {
  if (row.kind === "doc") return <DocRow item={row.item} known={known} marks={marks} />;
  return <TodoRow todo={row.todo} marks={marks} />;
}

const keyOf = (row: ActionRow, index: number): string => (row.kind === "doc" ? `doc-${index}-${row.item.docKey}` : `todo-${row.todo.id}`);

/**
 * 칸 하나. `settled` 가 참일 때만 「다 됐다·없다」를 말한다 — 할 일을 만드는 중이거나 자료를 못 읽었으면 말하지 않는다.
 * 상자와 번호 없이 제목 줄과 목록만 그린다 — 오늘 안내의 번호·남은 수는 단계 막대에 있다.
 */
export function ActionColumn({
  label,
  title,
  rows,
  names,
  known,
  settled,
  marks,
  due,
  actions,
  foot,
}: {
  label: string;
  title: string;
  rows: ActionRow[];
  /** 서류와 할 일이 함께 있을 때의 작은 제목. */
  names: { docs: string; todos: string };
  known: boolean;
  settled: boolean;
  marks?: DocsMarking;
  /** 목록 위 — 서류 마감. */
  due?: ReactNode;
  /** 복사·한 번에 표시 단추. */
  actions?: ReactNode;
  /** 목록 아래 — 작은 안내. */
  foot?: ReactNode;
}) {
  const groups = rowGroups(rows, names);
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="min-w-0 text-wedly-section font-semibold text-wedly-t1">{title}</h2>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {due}
      {settled && rows.length === 0 && <p className="text-wedly-sub text-wedly-t2">{ACTION_COPY.noRows}</p>}
      {groups.map(({ name, rows: part }) => (
        <div key={name} className="min-w-0">
          {groups.length > 1 && <h3 className="text-wedly-sub font-semibold text-wedly-t2">{name}</h3>}
          <ul className="flex flex-col divide-y divide-wedly-bd/60">
            {part.map((row, index) => (
              <Row key={keyOf(row, index)} row={row} known={known} marks={marks} />
            ))}
          </ul>
        </div>
      ))}
      {foot}
    </section>
  );
}

/** 이미 가진 자료 — 접힌 한 줄, 누르면 파일 이름·열기. */
export function HaveFold({ items, known, marks }: { items: TrackedDoc[]; known: boolean; marks?: DocsMarking }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`flex min-h-10 items-center gap-1 rounded-sm text-wedly-sub font-semibold tabular-nums text-wedly-accent-ink hover:underline ${FOCUS}`}
      >
        {ACTION_COPY.have(items.length)}
        <ChevronDown size={16} aria-hidden className={`transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="flex flex-col divide-y divide-wedly-bd/60">
          {items.map((item, index) => (
            <DocRow key={`${index}-${item.docKey}`} item={item} known={known} marks={marks} />
          ))}
        </ul>
      )}
    </div>
  );
}
