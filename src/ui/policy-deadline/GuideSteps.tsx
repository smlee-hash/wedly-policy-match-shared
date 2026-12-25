"use client";
// 단계 막대(NO.1061) — 통화로 안내하기 → 고객에게 받기 → 직접 준비하기 → 고객 답 남기기. 고른 단계의 내용만 아래에 나온다.
import { Check } from "lucide-react";
import { STEP_COPY } from "./guide-copy";

export type GuideStep = 1 | 2 | 3 | 4;
export interface StepState { text: string; done: boolean }

const STEPS: GuideStep[] = [1, 2, 3, 4];

export default function GuideSteps({ current, states, onPick }: {
  current: GuideStep; states: Partial<Record<GuideStep, StepState>>; onPick: (step: GuideStep) => void;
}) {
  return (
    <ol aria-label={STEP_COPY.label} className="grid grid-cols-4 border-y border-wedly-bd bg-wedly-bg-gray">
      {STEPS.map((step) => {
        const active = step === current;
        const state = states[step];
        // 색은 뜻 둘만 — 지금 보는 단계는 파랑, 끝난 단계는 초록 체크.
        const mark = state?.done ? "bg-wedly-green text-white" : active ? "bg-wedly-accent text-white" : "border border-wedly-bd bg-white text-wedly-t2";
        return (
          <li key={step} className="min-w-0 border-l border-wedly-bd first:border-l-0">
            <button type="button" aria-current={active ? "step" : undefined} onClick={() => onPick(step)}
              className={`relative flex h-full min-h-14 w-full items-center gap-2 px-3 py-2 text-left transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent motion-reduce:transition-none max-[861px]:flex-col max-[861px]:items-start max-[861px]:gap-1 max-[861px]:px-2 ${active ? "bg-white" : "hover:bg-wedly-bg-page"}`}>
              {active && <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-wedly-accent" />}
              <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-wedly-hint font-semibold ${mark}`}>
                {state?.done ? <Check size={14} /> : step}
              </span>
              <span className="min-w-0">
                <span className={`block text-wedly-sub ${active ? "font-semibold text-wedly-t1" : "text-wedly-t2"}`}>{STEP_COPY.names[step]}</span>
                {state?.text && <span className="block text-wedly-hint tabular-nums text-wedly-t2">{state.text}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
