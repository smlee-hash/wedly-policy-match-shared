"use client";
// 서류 두 묶음. 저장은 모르고, `onMark` 가 없으면 읽기만 한다.
import { useId, useRef } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { TrackedDoc } from "../../../serve/policy-deadline/docs-status";
import { Tag } from "../../policy-work/WorkBits";
import { COPY } from "../copy";
import { BUTTON, HINT, HOLD } from "../parts";
import { canMark, type DocGroup, docBoard } from "./doc-groups";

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
  const text = item.done ? COPY.undo : `${word}으로 표시`;
  const press = () => {
    // `disabled` 는 누른 단추의 초점을 빼앗는다. 가진 자료를 되돌리거나 다시 저장하면 단추가 사라진다.
    (item.state === "have" ? row : toggle).current?.focus();
    onMark?.(item.docKey, item.done ? null : "ready");
  };
  return (
    <li ref={row} tabIndex={-1} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-wedly-bg-gray py-2 first:border-t-0", HOLD)}>
      <span className="min-w-0 break-keep text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]">
        {item.label}
        {item.when && <small className={cn("ml-1.5", HINT)}>{item.when}</small>}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <Tag tone={item.done && item.mark !== "skip" ? "green" : "gray"}>{stateText(item, word)}</Tag>
        {onMark && canMark(item) && (
          <button
            ref={toggle}
            type="button"
            aria-label={`${item.label} ${text}`}
            aria-disabled={locked || undefined}
            onClick={() => void (locked || press())}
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
            onClick={press}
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
    // 화면 너비가 아니라 이 칸의 너비로 나눈다 — 왼쪽 메뉴가 열려 있거나 묶음이 하나뿐이면 반쪽 칸에서 서류 이름이 낱말 가운데에서 끊긴다.
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-4">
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
