"use client";

// 「무엇 때문에 막혔나요?」 — 기다리는 일은 누르는 대로 저장하고, 방법을 모를 때만 강사에게 물어볼 글을 받는다.
import { useId, useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { WorkStage } from "../../../serve/policy-work/stage";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { buttonClass } from "../../policy-deadline/classes";
import { Chip } from "../WorkBits";
import { dayOffOf, guideDueText, lastDelayDay, stuckDay } from "../work-days";
import { useDraft, type WorkDrafts } from "../work-drafts";
import { shortDay } from "../work-format";

const WAITING = ["대표님과 연락이 안 됨", "서류를 기다리는 중", "기관 답을 기다리는 중"] as const;
export const ASK_WHY = "방법을 모르겠음";
const freshText = (): { asking: boolean; question: string } => ({ asking: false, question: "" });

export function StuckForm({
  today,
  daysOff,
  at,
  busy,
  drafts,
  draftKey,
  onSave,
}: {
  today: string;
  daysOff: readonly string[];
  at: { stage: WorkStage; applyEnd: string | null; guideDue: string | null };
  busy: boolean;
  /** 적던 글을 맡겨 두는 곳 — 저장에 성공하면 부르는 쪽이 비운다. */
  drafts: WorkDrafts;
  draftKey: string;
  /** `question` 은 강사에게 물어볼 글. */
  onSave: (why: string, day: string, question?: string) => void;
}) {
  const [{ asking, question }, setText] = useDraft(drafts, draftKey, freshText);
  const [error, setError] = useState("");
  const titleId = useId();
  const errorId = useId();
  const isDayOff = dayOffOf(daysOff);
  const day = stuckDay(today, lastDelayDay(at, today, isDayOff).max, isDayOff);
  const note = at.stage <= 2 ? guideDueText(at.guideDue, today, day) : null;

  const ask = () => {
    const text = question.trim();
    setError(text ? "" : "물어볼 글을 적어 주세요.");
    if (text) onSave(ASK_WHY, day, text);
  };

  return (
    <section aria-labelledby={titleId} className="grid gap-3 border-t border-wedly-bd p-4">
      <div className="grid gap-1">
        <h4 id={titleId} className="text-wedly-sub font-semibold text-wedly-t1">
          무엇 때문에 막혔나요?
        </h4>
        <p className="break-keep text-wedly-sub text-wedly-t2">기다리는 일이면 누르는 대로 저장되고 {shortDay(day)}에 다시 나옵니다. 방법을 모르면 강사에게 물어봅니다.</p>
        {note && note.tone !== "gray" && (
          <p role="status">
            <Chip {...note} />
          </p>
        )}
      </div>
      <div role="group" aria-label="막힌 이유" className="flex flex-wrap gap-2">
        {WAITING.map((why) => (
          <button key={why} type="button" disabled={busy} onClick={() => onSave(why, day)} className={buttonClass("secondary", "sm", TOUCH)}>
            {why}
          </button>
        ))}
        <button type="button" aria-expanded={asking} disabled={busy} onClick={() => setText((now) => ({ ...now, asking: !now.asking }))} className={buttonClass("secondary", "sm", TOUCH)}>
          {ASK_WHY}
        </button>
      </div>
      {asking && (
        <div className="grid justify-items-start gap-2">
          <label className="grid w-full gap-1 text-wedly-label font-semibold text-wedly-t2">
            강사에게 물어볼 글 *
            <textarea
              rows={3}
              maxLength={500}
              value={question}
              aria-invalid={error !== ""}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setText((now) => ({ ...now, question: event.target.value }));
                setError("");
              }}
              className={cn("w-full rounded-wedly-input border border-wedly-bd bg-white px-3 py-1.5 text-wedly-sub font-normal max-sm:text-base text-wedly-t1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent")}
            />
          </label>
          {error && (
            <p id={errorId} role="alert" className="text-wedly-sub text-wedly-red-ink">
              {error}
            </p>
          )}
          <button type="button" disabled={busy} onClick={ask} className={buttonClass("secondary", "sm", TOUCH)}>
            질문함에 넣기
          </button>
        </div>
      )}
    </section>
  );
}
