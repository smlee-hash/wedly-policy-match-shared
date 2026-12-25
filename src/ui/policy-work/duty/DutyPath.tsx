"use client";

// 새 고객 시작과 돈 받기는 차례가 정해져 있다 — 지금이 네 칸 가운데 어디인지 보인다.
import { useState } from "react";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@wedly/ui-shared/ui/cn";

const PATHS = {
  start: ["담당 정하기", "첫 연락", "기본 자료", "첫 정책 안내"],
  money: ["약정·보증 확인", "수령 확인", "성공보수 청구", "입금 확인"],
} as const;

const AT: Record<string, readonly [keyof typeof PATHS, number]> = {
  owner: ["start", 1],
  first_contact: ["start", 2],
  basics: ["start", 3],
  first_guide: ["start", 4],
  contract: ["money", 1],
  received: ["money", 2],
  invoice: ["money", 3],
  paid: ["money", 4],
};

export function DutyPath({ kind, done }: { kind: string; done: boolean }) {
  const [open, setOpen] = useState(false);
  if (!Object.hasOwn(AT, kind)) return null;
  const [path, at] = AT[kind]!;
  const steps = PATHS[path];
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <div role="group" aria-label="차례" className="border-t border-wedly-bg-gray px-4 py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="hidden min-h-10 w-full items-center justify-between gap-2 text-left max-[861px]:flex"
      >
        <span className="min-w-0 break-keep text-wedly-sub text-wedly-t2">
          <b className="font-semibold text-wedly-t1">
            {at}/4 {steps[at - 1]}
          </b>{" "}
          {done ? "끝냄" : "지금"}
        </span>
        <Chevron aria-hidden className="size-4 shrink-0 text-wedly-t2" />
      </button>
      <ol className={cn("grid grid-cols-4 gap-2 max-[861px]:grid-cols-1", !open && "max-[861px]:hidden")}>
        {steps.map((label, i) => {
          const finished = i + 1 < at || (done && i + 1 === at);
          const now = i + 1 === at && !done;
          return (
            <li
              key={label}
              aria-current={now ? "step" : undefined}
              className={cn("min-w-0 border-t-2 pt-1", finished ? "border-wedly-green" : now ? "border-wedly-accent" : "border-wedly-bd")}
            >
              <span className={cn("flex items-start gap-1 break-keep text-wedly-sub font-semibold", now ? "text-wedly-accent-ink" : "text-wedly-t1")}>
                {finished ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-wedly-green-ink" /> : <span aria-hidden>{i + 1}</span>}
                {label}
              </span>
              <span className="block text-wedly-hint text-wedly-t2">{now ? "지금 할 일" : finished ? "끝냄" : "다음 차례"}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
