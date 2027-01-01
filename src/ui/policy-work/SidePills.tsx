"use client";

// 관리자의 「컨설턴트 소속」 고르기 — 위들리 · 외부 · 전체. 앱이 머리를 직접 그릴 때도 이것을 쓴다.
import { cx } from "@wedly/ui-shared/design/cx";
import { WORK_SIDES, type WorkSide } from "../../serve/policy-work/side";
import { FOCUS } from "./kit";
import type { WorkState } from "./work-state";

/** 소속을 누를 때 바꿀 상태. 담당과 고른 고객 · 할 일은 풀고, 정책 탭에서 보던 정책만 남긴다. */
export function sidePatch(state: Pick<WorkState, "tab" | "bucket">, side: WorkSide): Partial<WorkState> {
  return { side, owner: "", dutyId: null, when: null, company: null, bucket: state.tab === "policy" ? state.bucket : null };
}

/** `side` 가 null 이면 어느 것도 눌리지 않은 것으로 보인다 — 담당을 골라 둔 동안이다. */
export function SidePills({ side, onPick, className }: { side: WorkSide | null; onPick: (side: WorkSide) => void; className?: string }) {
  return (
    <div
      role="group"
      aria-label="컨설턴트 소속"
      className={cx("inline-flex gap-1 rounded-2lg border border-border-card bg-background-inner-default p-1", className)}
    >
      {WORK_SIDES.map(({ value, label }) => {
        const active = side === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => onPick(value)}
            className={cx(
              "min-h-8 rounded-lg px-3.5 text-body-medium transition-colors duration-150 max-sm:min-h-10",
              FOCUS,
              active ? "bg-accent-50 text-accent-600" : "text-text-secondary hover:text-text-primary",
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
