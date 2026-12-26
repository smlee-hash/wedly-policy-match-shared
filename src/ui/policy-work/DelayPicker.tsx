"use client";

// 「언제 다시 볼까요?」 — 줄의 「미루기」와 작업판의 「미루기」가 같은 칸을 쓴다. 고르면 바로 저장하고, 날짜 고르기만 단추를 한 번 더 누른다.
import { useId } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { WorkStage } from "../../serve/policy-work/stage";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass } from "../policy-deadline/classes";
import { Chip } from "./WorkBits";
import { dayOffOf, delayChoices, guideDueText, lastDelayDay, pickError } from "./work-days";
import { useDraft, type WorkDrafts } from "./work-drafts";
import { dayWithWeek, longDay, shortDay } from "./work-format";

export interface DelayPickerProps {
  today: string;
  daysOff: readonly string[];
  /** 정책 한 건을 미룰 때. 고객 단위 할 일이면 null — 고르는 단추가 둘로 줄고 달력은 없다. */
  at: { stage: WorkStage; applyEnd: string | null; guideDue: string | null } | null;
  /** 고객 단위 할 일에 접수가 끝나지 않은 정책이 걸려 있으면 그 마감. 그 전날까지만 미룬다. */
  within?: { stage: WorkStage; applyEnd: string } | null;
  busy: boolean;
  drafts: WorkDrafts;
  /** 이 건의 고르던 날짜를 맡아 두는 이름. `delay:<건 번호>` 또는 `delay:<할 일 번호>`. */
  draftKey: string;
  onPick: (day: string, part: "am" | "pm" | null) => void;
}

const freshDelay = () => ({ open: false, day: "", error: "" });

export const choiceClass = cn(
  "flex min-h-11 items-center justify-between gap-2 rounded-xl border border-wedly-bd bg-white px-3.5 py-2 text-left text-wedly-sub font-medium text-wedly-t1",
  "hover:bg-wedly-bg-page aria-expanded:border-wedly-accent aria-expanded:bg-wedly-bg-blue aria-pressed:border-wedly-accent aria-pressed:bg-wedly-bg-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent disabled:cursor-not-allowed disabled:opacity-50",
);

export function DelayPicker({ today, daysOff, at, within = null, busy, drafts, draftKey, onPick }: DelayPickerProps) {
  const [{ open, day, error }, setDraft] = useDraft(drafts, draftKey, freshDelay);
  const titleId = useId();
  const errorId = useId();
  const isDayOff = dayOffOf(daysOff);
  const limit = lastDelayDay(at ?? within, today, isDayOff);
  const choices = delayChoices(today, limit.max, isDayOff, at !== null);
  const guideDue = at && at.stage <= 2 ? at.guideDue : null;
  const next = choices[0]!.day;
  // 위의 한 줄은 달력에서 고른 날이 있으면 그 날로 말한다.
  const note = guideDueText(guideDue, today, open && day ? day : next);
  // 가장 가까운 날부터 넘기면 단추마다 붙이지 않고 위의 한 줄로만 알린다.
  const isOver = (to: string) => guideDue !== null && guideDue >= next && to > guideDue;

  const save = () => {
    const why = pickError(day, today, limit, isDayOff);
    setDraft((now) => ({ ...now, error: why }));
    if (!why) onPick(day, null);
  };

  const about = (
    <>
      {at ? "누르면 바로 저장됩니다. 단계는 그대로입니다." : "할 일은 그대로 남습니다. 고른 날에 다시 나옵니다."}
      {limit.closesOn && ` 신청 마감이 ${longDay(limit.closesOn)}이라 ${shortDay(limit.max)}까지만 미룰 수 있습니다.`}
    </>
  );

  return (
    <section aria-labelledby={titleId} className={`grid gap-3 border-wedly-bd p-4 ${at ? "border-b" : "border-t"}`}>
      <div className="grid gap-1">
        <h4 id={titleId} className="text-wedly-sub font-semibold text-wedly-t1">
          언제 다시 볼까요?
        </h4>
        {at && <p className="break-keep text-wedly-sub text-wedly-t2">{about}</p>}
        {note && (
          <p role="status">
            <Chip {...note} />
          </p>
        )}
      </div>
      <div role="group" aria-label="다시 볼 날" className="grid grid-cols-2 gap-2 max-[861px]:grid-cols-1">
        {choices.map((choice) => (
          <button key={choice.key} type="button" className={choiceClass} disabled={busy || choice.off} onClick={() => onPick(choice.day, choice.part)}>
            <span>{choice.name}</span>
            <span className="text-wedly-sub font-normal text-wedly-t2">
              {dayWithWeek(choice.day)}
              {isOver(choice.day) && " · 기한 넘김"}
            </span>
          </button>
        ))}
        {at && (
          <button type="button" className={choiceClass} aria-expanded={open} disabled={busy} onClick={() => setDraft((now) => ({ ...now, open: !now.open }))}>
            <span>날짜 고르기</span>
            <span className="text-wedly-sub font-normal text-wedly-t2">달력 열기</span>
          </button>
        )}
      </div>
      {/* 고객 할 일은 고르는 단추가 먼저고, 고르면 어떻게 되는지는 그 아래에 작게 적는다. */}
      {!at && <p className="break-keep text-wedly-hint text-wedly-t2">{about}</p>}
      {open && (
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="다시 볼 날"
              aria-invalid={error !== ""}
              aria-describedby={error ? errorId : undefined}
              value={day}
              onChange={(event) => {
                const next = event.target.value;
                setDraft((now) => ({ ...now, day: next, error: "" }));
              }}
              className={cn("rounded-wedly-input border border-wedly-bd bg-white px-3 py-1.5 text-wedly-sub text-wedly-t1 max-sm:text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent", TOUCH)}
            />
            <button type="button" className={buttonClass("secondary", "sm", TOUCH)} disabled={busy} onClick={save}>
              이 날로 미루기
            </button>
          </div>
          {error && (
            <p id={errorId} role="alert" className="text-wedly-sub text-wedly-red-ink">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
