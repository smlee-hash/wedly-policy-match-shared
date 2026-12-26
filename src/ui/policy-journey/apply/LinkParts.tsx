"use client";
// 다른 화면에 적어 둔 신청을 담당자가 직접 고르는 접힌 줄과, 근거 없는 신청을 이은 뒤의 안내.
import { useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { UnlinkedOutcome } from "../../../serve/policy-journey/read";
import { Fold } from "../../policy-work/case/Fold";
import { RESULT_TEXT, shortDay } from "../../policy-work/work-format";
import { Tag } from "../../policy-work/WorkBits";
import { sourceText } from "../ask/ask-text";
import { BUTTON, HINT, SUB, UndoButton } from "../parts";
import type { Saver } from "../types";

const PROOF_TEXT: Record<NonNullable<UnlinkedOutcome["proof"]>, string> = { number: "접수 번호 있음", file: "접수증 있음" };

function factsOf(outcome: UnlinkedOutcome): string {
  const { appliedAt, proof, ended } = outcome;
  return [
    appliedAt && `${shortDay(appliedAt)} 신청`,
    sourceText(outcome).short,
    proof ? PROOF_TEXT[proof] : "접수증도 접수 번호도 없음",
    ended && [ended.on && shortDay(ended.on), RESULT_TEXT[ended.result].text].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function PickFold({ outcomes, busy, onLink }: { outcomes: UnlinkedOutcome[]; busy: boolean; onLink: (outcome: UnlinkedOutcome) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-pick className="-mx-4">
      <Fold title={`이미 다른 화면에 적었다면 여기서 고르세요 · ${outcomes.length}건`} open={open} onToggle={() => setOpen((now) => !now)}>
        <div className="grid gap-3 px-4 pb-1">
          <p className={SUB}>적힌 이름이 조금 달라도 같은 신청이면 이으세요. 누르면 바로 저장되고, 되돌릴 수 있습니다.</p>
          <ul className="grid">
            {outcomes.map((outcome) => (
              <li key={outcome.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-t border-wedly-bg-gray py-2 first:border-t-0">
                <b className="min-w-0 text-wedly-sub font-semibold text-wedly-t1">{outcome.policyName}</b>
                <button type="button" aria-label={`${outcome.policyName} 이 건에 잇기`} disabled={busy} onClick={() => onLink(outcome)} className={BUTTON}>
                  이 건에 잇기
                </button>
                <small className={cn("col-span-full", HINT)}>{factsOf(outcome)}</small>
              </li>
            ))}
          </ul>
        </div>
      </Fold>
    </div>
  );
}

export function LinkedBand({ name, saver }: { name: string; saver: Saver }) {
  return (
    <div data-linked className="grid min-w-0 gap-1 rounded-wedly-inner border border-wedly-bd bg-wedly-bg-gray px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Tag tone="blue">이은 신청</Tag>
          <b className="min-w-0 text-wedly-sub font-semibold text-wedly-t1">{name}</b>
        </div>
        {saver.last?.body.action === "link-outcome" && <UndoButton saver={saver} name="신청 기록 이음" />}
      </div>
      <p className="text-wedly-sub text-wedly-t1">접수증이나 접수 번호가 필요합니다. 아래에 넣고 저장하면 이 기록에 더해집니다.</p>
    </div>
  );
}
