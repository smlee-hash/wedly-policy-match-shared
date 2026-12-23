"use client";

// 통화 결과·다음 연락일·저장(NO.1061). 오늘 이미 저장한 업체는 마친 안내만 보인다.
import { Check } from "lucide-react";
import type { GuideAnswer } from "../../serve/policy-deadline/daily-plan";
import type { GuideTodayRow } from "../../serve/policy-deadline/guide-types";
import { DISMISS_REASONS, type DismissReason } from "../../serve/policy-deadline/types";
import { GuideTile } from "./GuideStates";
import { buttonClass } from "./classes";
import { askablePolicies, dateRange, dayName, docsOnlyDone, missedToday, nextLabel, type GuideDraft } from "./guide-view";

const ANSWERS: { value: GuideAnswer; label: string }[] = [
  { value: "go", label: "신청하기로 함" },
  { value: "hold", label: "생각해 봄" },
  { value: "no", label: "신청 안 함" },
];

const optionClass = (on: boolean): string =>
  `h-8 whitespace-nowrap rounded-full border px-3 text-wedly-sub max-[861px]:min-h-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2 ${
    on ? "border-wedly-accent bg-wedly-accent font-semibold text-white" : "border-wedly-bd bg-white text-wedly-t1 hover:bg-wedly-bg-gray"
  }`;

export interface GuideResultProps {
  row: GuideTodayRow;
  dateKey: string;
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
  /** 끝난 곳의 「다시 입력」·「통화 결과 입력」을 눌렀나. */
  reopened: boolean;
  onReopen: () => void;
}

export default function GuideResultForm(props: GuideResultProps) {
  const { row, dateKey, draft, status, saving, error, askCount } = props;
  if (row.handledToday && !props.reopened) {
    const byDocs = docsOnlyDone(row, dateKey);
    const again = missedToday(row, dateKey) ? "다시 입력" : byDocs && askablePolicies(row.policies, dateKey).length > 0 ? "통화 결과 입력" : null;
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-wedly-bd bg-wedly-bg-gray px-4 py-3">
        <GuideTile tone="green">
          <Check size={20} aria-hidden />
        </GuideTile>
        <div className="min-w-0 flex-1">
          <h3 className="text-wedly-sub font-semibold text-wedly-t1">{byDocs ? "오늘 챙길 서류가 모두 준비됐습니다" : "오늘 안내를 마쳤습니다"}</h3>
          <p className="text-wedly-sub text-wedly-t2">
            {byDocs && row.state.nextContact === null
              ? "안내할 순서가 오면 오늘 목록에 다시 나옵니다."
              : `다음 연락은 ${nextLabel(row.state.nextContact)}입니다.`}
          </p>
        </div>
        {again && (
          <button type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={props.onReopen}>
            {again}
          </button>
        )}
      </div>
    );
  }
  const range = dateRange(dateKey);
  const date = draft.picked || status.computed || "";
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-wedly-section font-semibold text-wedly-t1">통화 결과</h2>
          <p className="text-wedly-sub text-wedly-t2">정책마다 고르면 다음 연락일이 정해집니다.</p>
        </div>
        <button type="button" aria-pressed={draft.missed} className={optionClass(draft.missed)} onClick={props.onMissed}>
          전화를 안 받음
        </button>
      </div>
      <div>
        {askablePolicies(row.policies, dateKey).map((policy) => {
          const given = draft.answers[policy.bucketKey];
          const count = given?.answer === "go" ? askCount(policy.bucketKey) : null;
          return (
            <div key={policy.bucketKey} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-wedly-bg-gray py-2">
              <span className="min-w-0 text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]">{policy.title}</span>
              <span role="group" aria-label={`${policy.title} 결과`} className="inline-flex flex-wrap gap-1">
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
                <div className="flex w-full flex-wrap items-center gap-2 rounded-xl bg-wedly-bg-gray px-3 py-2">
                  <span className="text-wedly-sub text-wedly-t2">이유</span>
                  <span role="group" aria-label={`${policy.title} 까닭`} className="inline-flex flex-wrap gap-1">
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
                </div>
              )}
              {given?.answer === "go" && (
                <p className="w-full rounded-xl bg-wedly-bg-gray px-3 py-2 text-wedly-sub text-wedly-t2">
                  {`저장하면 이 정책이 업무 현황에 추가됩니다.${count === null ? "" : ` 받을 자료는 ${count}개입니다.`}`}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-wedly-bd-red bg-wedly-bg-red px-3 py-2 text-wedly-sub text-wedly-t1">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-wedly-bd pt-3">
        <div className="flex flex-wrap items-center gap-2 text-wedly-sub">
          <span className="font-semibold text-wedly-t1">다음 연락일</span>
          {status.ready || draft.picked ? (
            <>
              <input
                type="date"
                aria-label="다음 연락일"
                value={date}
                min={range.min}
                max={range.max}
                onChange={(event) => props.onDate(event.target.value)}
                className="h-9 rounded-wedly-input border border-wedly-bd bg-white px-3 text-wedly-sub text-wedly-t1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent max-[861px]:min-h-10 max-[861px]:text-base"
              />
              <span className="text-wedly-t2">{date ? dayName(date) : nextLabel(null)}</span>
            </>
          ) : (
            <span className="text-wedly-t2">결과를 고르면 나옵니다</span>
          )}
        </div>
        <button type="button" className={buttonClass("primary", "sm", "h-9 max-[861px]:min-h-10")} disabled={!status.canSave || saving} onClick={props.onSave}>
          저장하고 다음 업체로
        </button>
      </div>
    </div>
  );
}
