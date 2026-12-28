// 조건 확인부터 성공보수까지의 길 지도와, 준비된 것을 보여 주는 고리.
import { RiBankLine, RiBillLine, RiCheckLine, RiFolderReceivedLine, RiHourglassLine, RiQuillPenLine, RiScales3Line, RiShakeHandsLine, RiUploadCloud2Line } from "@remixicon/react";
import { cx } from "@wedly/ui-shared/design/cx";
import { FOCUS, type KitIcon, Sheet } from "../kit";
import type { GuideStep, StepId, StepNo } from "./guide-types";

const STEP_ICON: Record<StepId, KitIcon> = {
  rules: RiScales3Line,
  lacks: RiFolderReceivedLine,
  form: RiQuillPenLine,
  send: RiUploadCloud2Line,
  wait: RiHourglassLine,
  promise: RiShakeHandsLine,
  cash: RiBankLine,
  fee: RiBillLine,
};

/** 조건 확인부터 성공보수까지 여덟 칸. 누르면 그 단계로 간다. */
export function Road({ steps, now, at, onPick }: { steps: GuideStep[]; now: StepNo; at?: StepNo; onPick: (n: StepNo) => void }) {
  return (
    <Sheet className="px-2 sm:px-3">
      <ol aria-label="신청부터 받을 때까지" className="grid grid-cols-4 gap-y-3 sm:grid-cols-8">
        {steps.map((x, i) => {
          const n = (i + 1) as StepNo;
          const StepIcon = STEP_ICON[x.id];
          const past = n < now;
          const here = n === now;
          return (
            <li key={x.id} aria-current={here ? "step" : undefined} className="relative min-w-0">
              {i > 0 && <span aria-hidden className={cx("absolute left-[calc(-50%+24px)] right-[calc(50%+24px)] top-[23px] h-0.5 rounded-full", i === 4 && "max-sm:hidden", n <= now ? "bg-accent-300" : "bg-background-tertiary-default")} />}
              <button
                type="button"
                aria-pressed={at === undefined ? undefined : at === n}
                onClick={() => onPick(n)}
                className={cx("flex w-full flex-col items-center gap-1.5 rounded-2lg px-0.5 py-1.5 text-center transition-colors duration-150 ease-out hover:bg-background-primary-hover", FOCUS, at === n && "bg-pill-tab-blue-selected-background hover:bg-pill-tab-blue-selected-background")}
              >
                <span aria-hidden className={cx("flex size-[34px] items-center justify-center rounded-full", here ? "bg-accent-500 text-text-white" : past ? "bg-accent-50 text-accent-600" : "bg-background-tertiary-default text-text-secondary")}>
                  {past ? <RiCheckLine className="size-[18px]" /> : <StepIcon className="size-[18px]" />}
                </span>
                <span className={cx("break-keep text-body-2-medium", here ? "text-body-2-semibold text-accent-600" : past ? "text-text-secondary" : "text-text-primary")}>{x.name}</span>
                <span className={cx("text-caption-1-medium tabular-nums", here ? "text-accent-600" : "text-text-secondary")}>{here ? "지금 여기" : past ? "끝남" : `${n}단계`}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </Sheet>
  );
}

/** 준비된 것이 얼마나 되는지 보여 주는 고리 */
export function Ring({ done, total }: { done: number; total: number }) {
  const r = 34;
  const all = 2 * Math.PI * r;
  return (
    <div role="img" aria-label={`준비된 것 ${total}가지 가운데 ${done}가지`} className="relative size-[88px] shrink-0">
      <svg viewBox="0 0 88 88" className="size-full -rotate-90">
        <circle cx="44" cy="44" r={r} fill="none" strokeWidth="9" className="stroke-background-tertiary-default" />
        <circle cx="44" cy="44" r={r} fill="none" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${total ? (all * done) / total : 0} ${all}`} className="stroke-accent-500" />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-headline-semibold tabular-nums text-text-primary">
          {done}/{total}
        </span>
        <span className="text-caption-1-medium text-text-secondary">준비됨</span>
      </span>
    </div>
  );
}
