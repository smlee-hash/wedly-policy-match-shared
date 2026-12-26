"use client";
// 서류 두 묶음. 저장은 모르고, `onMark` 가 없으면 읽기만 한다.
import { useId, useRef } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { TrackedDoc } from "../../../serve/policy-deadline/docs-status";
import { Tag } from "../../policy-work/WorkBits";
import { COPY } from "../copy";
import { BUTTON, HINT, HOLD } from "../parts";
import { type DocGroup, docBoard } from "./doc-groups";

type Mark = (docKey: string, mark: "ready" | null) => void;

interface DocListProps {
  items: readonly TrackedDoc[];
  /** 저장 중인 서류. */
  pending?: ReadonlySet<string>;
  /** 서류마다의 저장 실패 까닭. */
  errors?: Readonly<Record<string, string>>;
  onMark?: Mark;
}

const stateText = (item: TrackedDoc, word: DocGroup["word"]): string => (item.mark === "skip" ? "필요 없음" : item.done ? word : "아직");

function DocRow({ item, word, locked, error, onMark }: { item: TrackedDoc; word: DocGroup["word"]; locked: boolean; error?: string; onMark?: Mark }) {
  const row = useRef<HTMLLIElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // 자료에서 스스로 찾은 것은 되돌릴 표시가 없다.
  const marked = item.state !== "have" || item.mark !== null;
  const text = item.done ? COPY.undo : `${word}으로 표시`;
  const press = () => onMark?.(item.docKey, item.done ? null : "ready");
  return (
    <li ref={row} tabIndex={-1} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-wedly-bg-gray py-2 first:border-t-0", HOLD)}>
      <span className="min-w-0 break-keep text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]">
        {item.label}
        {item.when && <small className={cn("ml-1.5", HINT)}>{item.when}</small>}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <Tag tone={item.done && item.mark !== "skip" ? "green" : "gray"}>{stateText(item, word)}</Tag>
        {onMark && marked && (
          // `disabled` 는 누른 단추의 초점을 빼앗는다.
          <button
            ref={toggle}
            type="button"
            aria-label={`${item.label} ${text}`}
            aria-disabled={locked || undefined}
            onClick={() => {
              if (locked) return;
              // 가진 자료를 되돌리면 단추가 사라진다.
              if (item.state === "have") row.current?.focus();
              press();
            }}
            className={cn(BUTTON, locked && "cursor-not-allowed opacity-50")}
          >
            {text}
          </button>
        )}
      </span>
      {onMark && error && (
        <div className="col-span-full flex flex-wrap items-center gap-2">
          <p role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">
            {error}
          </p>
          <button
            type="button"
            aria-label={`${item.label} ${COPY.saveAgain}`}
            onClick={() => {
              toggle.current?.focus();
              press();
            }}
            className={BUTTON}
          >
            {COPY.saveAgain}
          </button>
        </div>
      )}
    </li>
  );
}

export function DocList({ items, pending, errors, onMark }: DocListProps) {
  const id = useId();
  const { groups, unlisted } = docBoard(items);
  if (groups.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-4 max-[861px]:grid-cols-1">
      {groups.map((group) => (
        <div key={group.word} role="group" aria-labelledby={`${id}-${group.word}`} className="min-w-0">
          <h3 id={`${id}-${group.word}`} className="text-wedly-sub font-semibold text-wedly-t1">
            {group.title}
            {!unlisted && (
              <>
                {" "}
                <span className={cn(HINT, "font-normal")}>
                  {group.word} {group.done}/{group.items.length}
                </span>
              </>
            )}
          </h3>
          <ul>
            {group.items.map((item) => (
              <DocRow key={item.docKey} item={item} word={group.word} locked={pending?.has(item.docKey) ?? false} error={errors?.[item.docKey]} onMark={onMark} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
