"use client";

// 여섯 단계 막대 — 한 건 화면에는 이것 하나뿐이다. 좁은 화면에서는 한 줄로 접힌다.
import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { WORK_STAGES, type WorkStage } from "../../../serve/policy-work/stage";
import type { WorkCase } from "../../../serve/policy-work/types";
import { sinceText, stageLabel } from "../work-format";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent";

export function StageSteps({
  item,
  here,
  at,
  today,
  stuck,
  onPick,
}: {
  item: WorkCase;
  /** 지금 할 차례인 단계. */
  here: WorkStage;
  /** 눌러서 보고 있는 단계. */
  at: WorkStage;
  today: string;
  stuck: boolean;
  onPick: (stage: WorkStage) => void;
}) {
  const [open, setOpen] = useState(false);
  const since = sinceText(item.since, today);
  const nowText = `${stuck ? "멈춤" : "지금"}${since ? ` · ${since}` : ""}`;
  const Chevron = open ? ChevronUp : ChevronDown;

  return (
    <nav aria-label="단계" className="border-y border-wedly-bg-gray">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn("hidden min-h-12 w-full items-center justify-between gap-2 px-4 py-2 text-left max-[861px]:flex", FOCUS)}>
        <span className="break-keep text-wedly-sub text-wedly-t2">
          <b className="font-semibold text-wedly-t1">
            {here}/6 {stageLabel(here)}
          </b>{" "}
          {item.finished ? "끝남" : nowText}
          {at !== here && `, 「${stageLabel(at)}」 보는 중`}
        </span>
        <Chevron aria-hidden className="size-4 shrink-0 text-wedly-t2" />
      </button>
      <div className={cn("grid grid-cols-6 max-[861px]:grid-cols-1", !open && "max-[861px]:hidden")}>
        {WORK_STAGES.map(({ no, label, sub }) => {
          const blank = item.blanks.includes(no);
          const skipped = blank || (item.stoppedAt !== null && no > item.stoppedAt && no < 6);
          // 돌아보기 칸은 결과가 나온 건을 돌아본 뒤에만 끝난 것이다.
          const done = !skipped && (no < here || (no === 6 && item.finished && item.result !== null && item.place !== "declined"));
          const now = no === here && !item.finished;
          return (
            <button
              key={no}
              type="button"
              aria-pressed={no === at}
              aria-current={now ? "step" : undefined}
              onClick={() => onPick(no)}
              className={cn(
                "grid min-w-0 content-start gap-0.5 border-b-2 px-2 py-2 text-left max-[861px]:min-h-12 max-[861px]:px-4",
                now ? "border-wedly-accent" : "border-transparent",
                no === at ? "bg-wedly-bg-blue" : "bg-white hover:bg-wedly-bg-page",
                FOCUS,
              )}
            >
              <b className={cn("break-keep text-wedly-sub font-semibold", done ? "text-wedly-green-ink" : skipped ? "text-wedly-t2" : "text-wedly-t1")}>
                {done ? "✓" : no} {label}
              </b>
              <small className="break-keep text-wedly-hint text-wedly-t2">{now ? nowText : blank ? "기록 없음" : skipped ? "해당 없음" : sub}</small>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
