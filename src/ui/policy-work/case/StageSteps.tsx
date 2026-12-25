"use client";

// 여섯 단계 막대 — 한 건 화면에는 이것 하나뿐이다. 좁은 화면에서는 한 줄로 접힌다.
import { useState } from "react";
import { WORK_STAGES, type WorkStage } from "../../../serve/policy-work/stage";
import type { WorkCase } from "../../../serve/policy-work/types";
import { StepCell, StepFold, stepRowClass } from "../StepCell";
import { sinceText, stageLabel } from "../work-format";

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

  return (
    <nav aria-label="단계" className="border-y border-wedly-bd">
      <StepFold open={open} onToggle={() => setOpen(!open)}>
        <b className="font-semibold text-wedly-t1">
          {here}/6 {stageLabel(here)}
        </b>{" "}
        {item.finished ? "끝남" : nowText}
        {at !== here && `, 「${stageLabel(at)}」 보는 중`}
        <span className="sr-only">{open ? "접기" : "펼치기"}</span>
      </StepFold>
      <div className={stepRowClass(6, open)}>
        {WORK_STAGES.map(({ no, label, sub }) => {
          const blank = item.blanks.includes(no);
          const skipped = blank || (item.stoppedAt !== null && no > item.stoppedAt && no < 6);
          // 돌아보기 칸은 결과가 나온 건을 돌아본 뒤에만 끝난 것이다.
          const done = !skipped && (no < here || (no === 6 && item.finished && item.result !== null && item.place !== "declined"));
          const now = no === here && !item.finished;
          return (
            <StepCell
              key={no}
              mark={done ? "✓" : no}
              label={label}
              sub={now ? nowText : blank ? "기록 없음" : skipped ? "해당 없음" : sub}
              state={done ? "done" : now ? (stuck ? "stop" : "now") : "rest"}
              pressed={no === at}
              onClick={() => onPick(no)}
            />
          );
        })}
      </div>
    </nav>
  );
}
