"use client";

// 고르는 칸 — 결과 하나를 고르거나 여러 개를 표시한다. 긴 글은 자르지 않고 줄을 바꿔 모두 보인다.
import type { ReactNode } from "react";
import { CheckboxCard } from "@wedly/ui-shared/design/checkbox-card";
import { cx } from "@wedly/ui-shared/design/cx";
import { RadioGroup } from "@wedly/ui-shared/design/radio";
import { RadioCard } from "@wedly/ui-shared/design/radio-card";
import type { CheckItem, PickChoice } from "./kit-types";
import { Lead, Sheet, WHOLE_TEXT } from "./KitBits";

/** 결과 하나를 고르는 칸. 고르기 전에는 `at` 이 빈 글자다. */
export function Pick({ choices, at, onPick, label = "결과 고르기" }: { choices: readonly PickChoice[]; at: string; onPick: (id: string) => void; label?: string }) {
  return (
    <div className={cx("mt-3", WHOLE_TEXT)}>
      <RadioGroup aria-label={label} value={at} onChange={onPick}>
        {choices.map((choice) => (
          <RadioCard key={choice.id} value={choice.id} title={choice.title} description={choice.desc} />
        ))}
      </RadioGroup>
    </div>
  );
}

export interface CheckListProps {
  items: readonly CheckItem[];
  title: string;
  note?: string;
  n?: number;
  /** 표시한 것의 번호. */
  on: readonly string[];
  onFlip: (id: string, on: boolean) => void;
  /** 표시를 바꿀 수 없다. 까닭은 부르는 쪽이 `children` 에 적는다. */
  locked?: boolean;
  /** 목록 아래, 끝내기 줄 자리. */
  children?: ReactNode;
}

/** 여러 개를 표시하는 칸. */
export function CheckList({ items, title, note, n, on, onFlip, locked = false, children }: CheckListProps) {
  // 없어진 것의 표시는 세지 않는다.
  const count = items.filter((item) => on.includes(item.id)).length;
  return (
    <Sheet>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Lead n={n}>{title}</Lead>
        <span className="text-body-medium tabular-nums text-text-secondary">
          {count}/{items.length}
        </span>
      </div>
      {note && <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">{note}</p>}
      <div className={cx("mt-3 flex flex-col gap-2", WHOLE_TEXT)}>
        {items.map((item) => (
          <CheckboxCard key={item.id} isSelected={on.includes(item.id)} isDisabled={locked} onChange={(yes) => onFlip(item.id, yes)} title={item.name} description={item.text} />
        ))}
      </div>
      {children}
    </Sheet>
  );
}
