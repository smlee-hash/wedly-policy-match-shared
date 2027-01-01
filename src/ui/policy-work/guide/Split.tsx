"use client";

// 고르는 줄과 「왼쪽 목록 + 오른쪽 내용」 틀. 고객사 · 정책 탭이 함께 쓴다.
import { useState, type ReactNode } from "react";
import { RiArrowLeftSLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Panel } from "../kit";
import { cx } from "@wedly/ui-shared/design/cx";

/** 고르는 줄. 고른 줄은 색과 테두리로 함께 알린다. 누르면 다른 화면으로 가는 줄이면 `on` 을 주지 않는다. */
export function PickRow({ on, onClick, children }: { on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        onClick={onClick}
        className={cx(
          "flex min-h-14 w-full items-center gap-3 rounded-2lg p-3 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2",
          on ? "bg-background-inner-default ring-2 ring-inset ring-accent-500" : "bg-background-inner-default hover:bg-background-primary-hover",
        )}
      >
        {children}
      </button>
    </li>
  );
}

/** 긴 묶음에서 먼저 보이는 줄 수. */
export const FIRST = 10;

export function FoldButton({ all, onClick }: { all: boolean; onClick: () => void }) {
  return (
    <Button size="small" variant="ghost" aria-expanded={all} onClick={onClick} className="mt-3 w-full max-sm:h-10">
      {all ? "줄여 보기" : "모두 보기"}
    </Button>
  );
}

/** 앞의 열 건만 보이고 「모두 보기」를 둔다. 접은 채로는 다 보이지 않으니 전체 수를 머리에 적는다. */
export function useFold<T>(rows: readonly T[]): { shown: readonly T[]; fold: ReactNode } {
  const [all, setAll] = useState(false);
  if (rows.length <= FIRST) return { shown: rows, fold: null };
  return { shown: all ? rows : rows.slice(0, FIRST), fold: <FoldButton all={all} onClick={() => setAll(!all)} /> };
}

/** 목록 머리의 「엑셀 내려받기」. 받는 동안 다시 눌리지 않는다. */
export function SaveListButton({ onSave }: { onSave: () => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  };
  return (
    <Button size="small" variant="secondary" disabled={saving} onClick={() => void save()}>
      {saving ? "내려받는 중" : "엑셀 내려받기"}
    </Button>
  );
}

/** 왼쪽 목록 + 오른쪽 내용. 좁은 화면에서는 고른 뒤 내용만 보인다. */
export function Split({ list, detail, open, back, backLabel }: { list: ReactNode; detail: ReactNode; open: boolean; back: () => void; backLabel: string }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-5">
      <div className={cx("min-w-0", open && "max-lg:hidden")}>{list}</div>
      <div className={cx("flex min-w-0 flex-col gap-4", !open && "max-lg:hidden")}>
        <Button size="small" variant="secondary" leadingIcon={RiArrowLeftSLine} onClick={back} className="self-start max-sm:h-10 lg:hidden">
          {backLabel}
        </Button>
        {detail}
      </div>
    </div>
  );
}

/** 좁은 화면에서 목록으로 돌아온 자리. */
export interface Shut {
  key: string | null;
  guide: boolean;
}

/** 돌아온 뒤에 바깥에서 다른 것을 골랐거나 길잡이가 새로 열렸으면 내용을 다시 보인다. */
export const narrowOpen = (shut: Shut | null, key: string | null, guide: boolean): boolean =>
  (key !== null || guide) && (shut === null || shut.key !== key || (guide && !shut.guide));

/** 처음 열면 목록이 먼저다. 바깥에서 넘어온 때(`startOpen` · 길잡이)만 내용부터 보인다. */
export function useNarrow(key: string | null, startOpen: boolean, guide = false) {
  const [shut, setShut] = useState<Shut | null>(() => (startOpen || guide ? null : { key, guide }));
  return { open: narrowOpen(shut, key, guide), back: () => setShut({ key, guide }), show: () => setShut(null) };
}

/** 내용 자리에 아직 보일 것이 없을 때. */
export function Waiting({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="break-keep text-body-regular text-text-secondary">{text}</p>
        {retry && (
          <Button size="small" variant="secondary" onClick={retry} className="max-sm:h-10">
            다시 읽기
          </Button>
        )}
      </div>
    </Panel>
  );
}
