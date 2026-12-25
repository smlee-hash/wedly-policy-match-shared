"use client";

// 새 고객 시작과 돈 받기는 차례가 정해져 있다 — 지금이 네 칸 가운데 어디인지 보인다.
import { useState } from "react";
import { StepCell, StepFold, stepRowClass } from "../StepCell";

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
  return (
    <div role="group" aria-label="차례" className="border-y border-wedly-bd">
      <StepFold open={open} onToggle={() => setOpen(!open)}>
        <b className="font-semibold text-wedly-t1">
          {at}/4 {steps[at - 1]}
        </b>{" "}
        {done ? "끝냄" : "지금"}
      </StepFold>
      <ol className={stepRowClass(4, open)}>
        {steps.map((label, i) => {
          const finished = i + 1 < at || (done && i + 1 === at);
          const now = i + 1 === at && !done;
          return (
            <StepCell
              key={label}
              mark={finished ? "✓" : i + 1}
              hideMark
              label={label}
              sub={now ? "지금 할 일" : finished ? "끝냄" : "다음 차례"}
              state={finished ? "done" : now ? "now" : "rest"}
            />
          );
        })}
      </ol>
    </div>
  );
}
