"use client";

// ④ 통화 결과·다음 연락일·저장(NO.1061). 오늘 이미 저장한 업체는 이 자리에 마친 안내만 보인다.
import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import type { GuideAnswer } from "../../serve/policy-deadline/daily-plan";
import type { GuidePolicyView, GuideTodayRow } from "../../serve/policy-deadline/guide-types";
import { DISMISS_REASONS, type DismissReason } from "../../serve/policy-deadline/types";
import { Badge } from "../Badge";
import { GuideTile } from "./GuideStates";
import { buttonClass } from "./classes";
import { COMMON_COPY, RESULT_COPY, STEP_COPY, WE_APPLIED_HINT } from "./guide-copy";
import { askablePolicies, dateRange, closeNote, dayOffOf, dDayInk, deadlineText, docsOnlyDone, followNote, missedToday, nextLabel, weekdayName, type GuideDraft } from "./guide-view";

const ANSWERS: { value: GuideAnswer; label: string }[] = [
  { value: "go", label: RESULT_COPY.answers.go },
  { value: "hold", label: RESULT_COPY.answers.hold },
  { value: "no", label: RESULT_COPY.answers.no },
];

const optionClass = (on: boolean): string =>
  `h-8 whitespace-nowrap rounded-full border px-3 text-wedly-sub max-[861px]:min-h-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 ${
    on ? "border-wedly-accent bg-wedly-accent font-semibold text-white" : "border-wedly-bd bg-white text-wedly-t1 hover:bg-wedly-bg-gray"
  }`;

export interface GuideResultProps {
  row: GuideTodayRow;
  dateKey: string;
  /** 평일 공휴일 — 다음 연락일을 영업일로만 고르게 한다. */
  offDays: readonly string[];
  draft: GuideDraft;
  status: { ready: boolean; computed: string | null; canSave: boolean };
  saving: boolean;
  error: string;
  /** 「신청하기로 함」을 고른 정책의 받을 자료 수 — 아직 모르면 null. */
  askCount: (bucketKey: string) => number | null;
  onAnswer: (bucketKey: string, answer: GuideAnswer) => void;
  onReason: (bucketKey: string, reason: DismissReason) => void;
  onMissed: () => void;
  onDate: (date: string) => void;
  onSave: () => void;
  /** 끝난 곳에서 고객 답을 남기거나 다시 남기는 단추를 눌렀나. */
  reopened: boolean;
  onReopen: () => void;
  /** 아직 안 끝난 다음 고객사로 — 남은 곳이 없으면 없다. */
  onNext?: () => void;
  /** 통화 결과를 저장할 권한. */
  canWrite: boolean;
  /** 저장하지 못했다는 알림을 닫는다. */
  onCloseError: () => void;
}

/** 저장하지 못했다는 알림 — 입력 자리와, 입력이 없는 자리(끝난 곳·다른 단계)에서 함께 쓴다. 입력이 없는 자리에서는 닫을 수 있다. */
export function SaveError({ text, onClose }: { text: string; onClose?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wedly-bd-red bg-wedly-bg-red px-3 py-2 text-wedly-sub text-wedly-t1">
      <p className="min-w-0 flex-1 basis-56">{text}</p>
      {onClose && (
        <button type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={onClose}>
          {COMMON_COPY.close}
        </button>
      )}
    </div>
  );
}

/** 오늘 끝낸 업체 — ④ 단계의 입력 자리에 나온다. 내 저장이 거절된 곳(failed)은 고른 답을 다시 볼 수 있게 한다. */
export function GuideDone({
  row,
  dateKey,
  onReopen,
  onNext,
  failed = false,
  canWrite = true,
}: { row: GuideTodayRow; failed?: boolean; canWrite?: boolean } & Pick<GuideResultProps, "dateKey" | "onReopen" | "onNext">) {
  const byDocs = docsOnlyDone(row, dateKey);
  const asks = askablePolicies(row.policies, dateKey).length > 0;
  const again = !canWrite ? null : missedToday(row, dateKey) || (failed && asks) ? RESULT_COPY.again : byDocs && asks ? RESULT_COPY.enter : null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <GuideTile tone="green">
        <Check size={20} aria-hidden />
      </GuideTile>
      <div className="min-w-0 flex-1">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">{byDocs ? RESULT_COPY.docsDoneTitle : RESULT_COPY.doneTitle}</h2>
        <p className="text-wedly-sub text-wedly-t1">
          {byDocs && row.state.nextContact === null ? RESULT_COPY.waitTurn : RESULT_COPY.nextContact(nextLabel(row.state.nextContact))}
        </p>
      </div>
      {again && (
        <button type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={onReopen}>
          {again}
        </button>
      )}
      {onNext && (
        <button type="button" className={buttonClass("primary", "sm", "max-[861px]:min-h-10")} onClick={onNext}>
          {RESULT_COPY.nextCompany}
        </button>
      )}
    </div>
  );
}

/** 정책 이름과 신청 마감 — 다음 연락일이 마감보다 늦으면 오늘 할 일을 한 줄 더한다. */
function PolicyName({ policy, warn, said }: { policy: GuidePolicyView; warn: string | null; said?: string }) {
  return (
    <span className="min-w-0 flex-1 basis-56 text-wedly-hint [overflow-wrap:anywhere]">
      <span className="block text-wedly-sub font-semibold text-wedly-t1">
        {policy.title}
        {said && <span className="ml-2 whitespace-nowrap text-wedly-hint font-normal text-wedly-t2">{said}</span>}
      </span>
      <span className={`tabular-nums ${dDayInk(policy.dDay)}`}>{RESULT_COPY.closeOn(deadlineText(policy.applyEnd, policy.dDay))}</span>
      {warn && <span className="block font-semibold text-wedly-red-ink">{warn}</span>}
    </span>
  );
}

export default function GuideResultForm(props: GuideResultProps) {
  const { row, dateKey, offDays, draft, status, saving, error, askCount, reopened } = props;
  const box = useRef<HTMLElement>(null);
  // 고객 답을 다시 남기는 단추를 누르면 그 단추가 사라지므로 입력 자리로 초점을 옮긴다.
  useEffect(() => {
    if (reopened) box.current?.focus();
  }, [reopened]);
  const range = dateRange(dateKey, dayOffOf(offDays));
  const asking = askablePolicies(row.policies, dateKey);
  // 이미 신청하기로 한 정책은 다시 묻지 않고, 정해졌다는 것만 보인다.
  const agreed = row.policies.filter((policy) => policy.applying && !asking.includes(policy));
  const date = draft.picked || status.computed || "";
  return (
    <section ref={box} tabIndex={-1} aria-label={STEP_COPY.names[4]} className="min-w-0 focus:outline-none">
      <fieldset disabled={saving} className="grid min-w-0 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-wedly-section font-semibold text-wedly-t1">{STEP_COPY.leads[4]}</h2>
            <p className="text-wedly-hint text-wedly-t2">{RESULT_COPY.note}</p>
          </div>
          <button type="button" aria-pressed={draft.missed} className={optionClass(draft.missed)} onClick={props.onMissed}>
            {RESULT_COPY.missed}
          </button>
        </div>
        <div className="flex flex-col divide-y divide-wedly-bd/60 border-t border-wedly-bd/60">
          {agreed.map((policy) => (
            <div key={policy.bucketKey} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <PolicyName policy={policy} warn={closeNote(policy, date, undefined, draft.missed)} />
              <Badge variant="green">{RESULT_COPY.answers.go}</Badge>
            </div>
          ))}
          {asking.map((policy) => {
            const given = draft.answers[policy.bucketKey];
            const count = given?.answer === "go" ? askCount(policy.bucketKey) : null;
            return (
              <div key={policy.bucketKey} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <PolicyName
                  policy={policy}
                  warn={closeNote(policy, date, given?.answer, draft.missed)}
                  said={policy.state === "follow" ? followNote(policy) : undefined}
                />
                <span role="group" aria-label={RESULT_COPY.answerLabel(policy.title)} className="inline-flex flex-wrap gap-1">
                  {ANSWERS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={given?.answer === option.value}
                      className={optionClass(given?.answer === option.value)}
                      onClick={() => props.onAnswer(policy.bucketKey, option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </span>
                {given?.answer === "no" && (
                  <div className="flex w-full flex-wrap items-center gap-2 rounded-wedly-inner border border-wedly-bd/60 bg-wedly-bg-gray px-3 py-2">
                    <span className="text-wedly-sub text-wedly-t2">{RESULT_COPY.reason}</span>
                    <span role="group" aria-label={RESULT_COPY.reasonLabel(policy.title)} className="inline-flex flex-wrap gap-1">
                      {DISMISS_REASONS.map((reason) => (
                        <button
                          key={reason}
                          type="button"
                          aria-pressed={given.reason === reason}
                          className={optionClass(given.reason === reason)}
                          onClick={() => props.onReason(policy.bucketKey, reason)}
                        >
                          {reason}
                        </button>
                      ))}
                    </span>
                    <p className="w-full break-keep text-wedly-hint text-wedly-t2">{WE_APPLIED_HINT}</p>
                  </div>
                )}
                {given?.answer === "go" && (
                  <p className="w-full rounded-wedly-inner border border-wedly-bd/60 bg-wedly-bg-gray px-3 py-2 text-wedly-sub text-wedly-t2">
                    {`${RESULT_COPY.willAdd}${count === null ? "" : RESULT_COPY.askCount(count)}`}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        {error && <SaveError text={error} />}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-wedly-bd pt-4">
          <div className="flex flex-wrap items-center gap-2 text-wedly-sub">
            <span className="font-semibold text-wedly-t1">{RESULT_COPY.date}</span>
            {status.ready || draft.picked ? (
              <>
                <input
                  type="date"
                  aria-label={RESULT_COPY.date}
                  value={date}
                  min={range.min}
                  max={range.max}
                  onChange={(event) => props.onDate(event.target.value)}
                  className="h-9 rounded-wedly-input border border-wedly-bd bg-white px-3 text-wedly-sub text-wedly-t1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent disabled:opacity-50 max-[861px]:min-h-10 max-[861px]:text-base"
                />
                <span className="text-wedly-t2">{date ? weekdayName(date) : nextLabel(null)}</span>
              </>
            ) : (
              <span className="text-wedly-t2">{RESULT_COPY.datePending}</span>
            )}
          </div>
          <button type="button" className={buttonClass("primary", "sm", "h-9 max-[861px]:min-h-10")} disabled={!status.canSave || saving} onClick={props.onSave}>
            {RESULT_COPY.save}
          </button>
        </div>
      </fieldset>
    </section>
  );
}
