"use client";
// 첫날 도움(조각 C4) — 지금 단계의 글만. 접는 줄과 접힘 기억 · 쓰임 기록은 부모가 맡는다.
import { COPY, type ScreenStage } from "./copy";
import { STAGE_HELP } from "./help-copy";
import { ROOT } from "./parts";

export interface StageHelpProps {
  stage: ScreenStage;
  hasDue: boolean;
}

export default function StageHelp({ stage, hasDue }: StageHelpProps) {
  const { name, lines } = STAGE_HELP[stage];
  return (
    <section aria-label={COPY.helpRegion} className={ROOT}>
      <div className="flex flex-col gap-2">
        <h4 className="min-w-0 text-wedly-sub font-semibold">{COPY.helpTitle(name)}</h4>
        <ul className="flex flex-col gap-2">
          {lines.map((line, index) => (
            <li key={index} className="grid grid-cols-[16px_minmax(0,1fr)] gap-2">
              <span aria-hidden="true" className="mx-[5px] mt-[7px] h-1.5 w-1.5 rounded-full bg-wedly-accent" />
              <span className="min-w-0">{typeof line === "string" ? line : line[hasDue ? 0 : 1]}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
