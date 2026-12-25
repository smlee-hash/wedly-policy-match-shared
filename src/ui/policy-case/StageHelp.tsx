"use client";
// 첫날 도움(조각 C4) — 지금 단계의 글만. 접고 펼친 것을 기억하는 것은 부모다.
import { useId } from "react";
import { COPY, stageKey, type ScreenStage } from "./copy";
import { STAGE_HELP } from "./help-copy";
import { LINK, ROOT } from "./parts";
import { recordUse } from "./use-knowhow";

export interface StageHelpProps {
  stage: ScreenStage;
  hasDue: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  /** 「도움 보기」를 누르면 쓰임을 보낸다 */
  use?: { endpoint: string; customerKey: string; bucketKey: string };
}

export default function StageHelp({ stage, hasDue, open, onToggle, use }: StageHelpProps) {
  const listId = useId();
  const { name, lines } = STAGE_HELP[stage];

  const toggle = () => {
    if (!open && use) {
      recordUse(use.endpoint, { kind: "help", bucketKey: use.bucketKey, customerKey: use.customerKey, stage: stageKey(stage) });
    }
    onToggle(!open);
  };

  return (
    <section aria-label={COPY.helpRegion} className={ROOT}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="min-w-0 text-wedly-sub font-semibold">{COPY.helpTitle(name)}</h4>
          <button type="button" className={LINK} aria-expanded={open} aria-controls={listId} onClick={toggle}>
            {open ? COPY.hideHelp : COPY.showHelp}
          </button>
        </div>
        <ul id={listId} hidden={!open} className="flex flex-col gap-2">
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
