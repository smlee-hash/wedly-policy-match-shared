"use client";

// 알약 선택 줄 — 탭(main)·거르기(sub)·작은 전환(seg). 휴대폰에서는 누르는 자리를 40px 로 키우고 한 줄로 가로 넘김.
import { cn } from "@wedly/ui-shared/ui/cn";

type Variant = "main" | "sub" | "seg";

const SIZE: Readonly<Record<Variant, string>> = {
  main: "min-h-[34px] px-3.5 py-1.5 text-wedly-sub font-medium",
  sub: "min-h-[34px] px-3.5 py-1.5 text-wedly-sub font-medium",
  seg: "min-h-7 px-2.5 py-1 text-xs",
};
const SELECTED: Readonly<Record<Variant, string>> = {
  main: "border-wedly-accent bg-wedly-accent font-semibold text-white",
  sub: "border-wedly-bd-blue bg-wedly-bg-blue font-semibold text-wedly-accent-ink",
  seg: "border-wedly-navy bg-wedly-navy text-white",
};

export default function KpiPills<T extends string>({
  label,
  options,
  value,
  onChange,
  variant = "main",
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  variant?: Variant;
}) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full gap-1.5 overflow-x-auto p-0.5">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.value)}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-full border transition-colors motion-reduce:transition-none max-[820px]:min-h-10",
              SIZE[variant],
              on ? SELECTED[variant] : "border-wedly-bd bg-white text-wedly-t2 hover:bg-wedly-bg-gray",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
