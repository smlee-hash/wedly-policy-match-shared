"use client";

// 오른쪽 작업판(NO.1061) — 카드 한 장. 업체와 오늘 할 일, 단계 막대, 고른 단계의 내용(정책 고르기부터). 안에는 상자를 더 두지 않고 선으로만 나눈다.
import { useRef, useState, type Ref } from "react";
import { ChevronRight, Phone } from "lucide-react";
import { Skeleton } from "@wedly/ui-shared/ui";
import type { ActionPlanView } from "../../engine/action-plan";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { GuideTodayRow } from "../../serve/policy-deadline/guide-types";
import ActionBoard from "./ActionBoard";
import { GuideBriefContent } from "./GuideBrief";
import { REASON_LOOK } from "./GuideParts";
import GuidePolicyCards from "./GuidePolicyCards";
import GuideResultForm, { GuideDone, SaveError, type GuideResultProps } from "./GuideResultForm";
import { GuideTile } from "./GuideStates";
import GuideSteps, { type GuideStep, type StepState } from "./GuideSteps";
import { actionColumns, leftCount, type ActionRow } from "./action-view";
import { buttonClass, sectionCardClass } from "./classes";
import type { DeadlineEndpoints } from "./endpoints";
import { COMMON_COPY, PANEL_COPY, RESULT_COPY, STEP_COPY, TASK_COPY } from "./guide-copy";
import { monthDay, phoneText, telHref, todayTask } from "./guide-view";
import type { DocsMarking } from "./useDocMarks";
import type { GuideBrief } from "./useGuideBriefs";

const HEAD_BUTTON = "h-9 max-[861px]:min-h-10";

/** 오늘 할 일 한 줄 — 이 화면에서 가장 먼저 읽는 자리. */
function TaskLine({ row, dateKey }: { row: GuideTodayRow; dateKey: string }) {
  const { Icon } = REASON_LOOK[row.reason];
  const task = todayTask(row, dateKey);
  return (
    <div className="flex items-center gap-3">
      <GuideTile tone={task.tone}>
        <Icon size={20} aria-hidden />
      </GuideTile>
      <div className="min-w-0 flex-1">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">
          <span className="sr-only">{TASK_COPY.head} </span>
          {task.title}
        </h2>
        {task.note && <p className="text-wedly-sub text-wedly-t2">{task.note}</p>}
      </div>
    </div>
  );
}

/** 지역 · 업종 · 마지막 안내 — 이름과 값을 나눠 적는다. */
function About({ row }: { row: GuideTodayRow }) {
  const facts = [
    { label: PANEL_COPY.about.region, value: row.region },
    { label: PANEL_COPY.about.industry, value: row.industry },
    { label: PANEL_COPY.about.last, value: row.state.guidedOn ? monthDay(row.state.guidedOn) : PANEL_COPY.never },
  ].filter((fact) => fact.value);
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1">
      {facts.map((fact) => (
        <div key={fact.label} className="flex min-w-0 items-baseline gap-2">
          <dt className="shrink-0 text-wedly-hint text-wedly-t2">{fact.label}</dt>
          <dd className="min-w-0 text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function GuideCompanyPanel({
  endpoints,
  row,
  policyKey,
  brief,
  company,
  plan,
  marks,
  stamp,
  onPlan,
  onChoose,
  onRetryBrief,
  onCopied,
  onBack,
  onDetail,
  panelRef,
  className,
  result,
}: {
  endpoints: DeadlineEndpoints;
  row: GuideTodayRow;
  /** 지금 내용을 보는 정책. */
  policyKey: string;
  brief: GuideBrief;
  /** 보는 정책의 업체 자료 — 저장한 표시가 얹힌 것. 못 읽었으면 null. */
  company: BriefCompanyDocs | null;
  /** 보는 정책의 실행 계획 — 저장한 표시가 얹힌 것. null = 맞춤 할 일 기능이 없다. */
  plan: ActionPlanView | null;
  /** 없으면(저장할 권한이 없음) 서류 표시와 만들기 단추를 그리지 않는다. */
  marks?: DocsMarking;
  stamp: () => number;
  onPlan: (plan: ActionPlanView, since: number) => void;
  onChoose: (bucketKey: string) => void;
  onRetryBrief: () => void;
  onCopied: () => void;
  onBack: () => void;
  onDetail?: (customerKey: string, companyName: string) => void;
  panelRef: Ref<HTMLElement>;
  className?: string;
  result: Omit<GuideResultProps, "row">;
}) {
  const policy = row.policies.find((p) => p.bucketKey === policyKey);
  const view = brief && "view" in brief ? brief.view : null;
  const finished = row.handledToday && !result.reopened;
  const columns = actionColumns(company?.items ?? [], plan);
  const settled = !!company && plan?.state !== "making";
  const [picked, setPicked] = useState<{ key: string; step: GuideStep } | null>(null);
  // 줄 수로만 정한다 — 남은 수로 정하면 마지막 서류를 표시하는 순간 단계가 저절로 바뀐다.
  const docsFirst: GuideStep = settled && columns.client.length === 0 && columns.consultant.length > 0 ? 3 : 2;
  const first: GuideStep = finished || result.reopened ? 4 : row.reason === "docs" && row.policies[0]?.applying ? docsFirst : 1;
  const step = picked?.key === row.customerKey ? picked.step : first;
  const asking = step === 4 || !policy;
  const showForm = asking && !finished && result.canWrite;
  const bar = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pick = (next: GuideStep) => setPicked({ key: row.customerKey, step: next });
  // 「다음」 단추는 자리가 바뀌거나 사라지므로 새 내용의 처음으로 데려온다.
  const goNext = () => {
    pick((step + 1) as GuideStep);
    body.current?.focus({ preventScroll: true });
    bar.current?.scrollIntoView?.({ block: "nearest" });
  };
  const stateOf = (rows: ActionRow[], side: 2 | 3): StepState | undefined => {
    const left = leftCount(rows);
    if (left > 0) return { text: STEP_COPY.left[side](left), done: false };
    return settled && rows.length > 0 ? { text: STEP_COPY.done, done: true } : undefined;
  };
  return (
    <section ref={panelRef} tabIndex={-1} aria-label={PANEL_COPY.label(row.companyName)} className={`@container flex min-w-0 flex-col gap-4 break-keep focus:outline-none ${className ?? ""}`}>
      <button type="button" className={buttonClass("secondary", "sm", "min-h-10 self-start min-[861px]:hidden")} onClick={onBack}>
        {PANEL_COPY.back}
      </button>
      <div className={sectionCardClass("none", "min-w-0 overflow-hidden")}>
        <div data-guide-head="" className="flex scroll-mt-4 flex-col gap-4 p-4">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-wedly-value font-semibold text-wedly-t1 [overflow-wrap:anywhere]">{row.companyName}</p>
              <About row={row} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onDetail && (
                <button type="button" className={buttonClass("secondary", "sm", HEAD_BUTTON)} onClick={() => onDetail(row.customerKey, row.companyName)}>
                  {PANEL_COPY.detail}
                </button>
              )}
              {row.phone ? (
                <a href={telHref(row.phone)} className={buttonClass("primary", "sm", HEAD_BUTTON)}>
                  <Phone size={14} aria-hidden />
                  {PANEL_COPY.call(phoneText(row.phone))}
                </a>
              ) : (
                <span className="text-wedly-sub text-wedly-t2">{PANEL_COPY.noPhone}</span>
              )}
            </div>
          </div>
          {!finished && <TaskLine row={row} dateKey={result.dateKey} />}
          {result.error && !showForm && <SaveError text={result.error} onClose={result.onCloseError} />}
        </div>
        {policy ? (
          <div ref={bar} className="scroll-mt-4">
            <GuideSteps
              current={step}
              states={{ 2: stateOf(columns.client, 2), 3: stateOf(columns.consultant, 3), 4: finished ? { text: STEP_COPY.finished, done: true } : undefined }}
              onPick={pick}
            />
          </div>
        ) : (
          <p className="border-t border-wedly-bd p-4 text-wedly-sub text-wedly-t1">{PANEL_COPY.noPolicy}</p>
        )}
        <div ref={body} tabIndex={-1} className="focus:outline-none">
          {/* 마지막 단계는 정책마다 결과를 고르는 자리라 정책 이름을 두 번 늘어놓지 않는다. */}
          {policy && step !== 4 && <GuidePolicyCards key={step} compact={step !== 1} policies={row.policies} current={policyKey} onChoose={onChoose} />}
          <div className={`p-4 ${policy ? "" : "border-t border-wedly-bd"}`}>
          {policy && view && (
            <>
              {step === 1 && (
                <GuideBriefContent key={`brief-${row.customerKey}-${policy.bucketKey}`} brief={view.brief} amountText={policy.amountText} supportType={policy.supportType} lead={STEP_COPY.leads[1]} />
              )}
              {/* 맞춤 할 일을 만드는 동안 다시 읽는 일이 여기서 돌아, 다른 단계를 볼 때도 지우지 않고 가려만 둔다. */}
              <div hidden={step !== 2 && step !== 3}>
                <ActionBoard
                  key={`board-${row.customerKey}-${policy.bucketKey}`}
                  endpoints={endpoints}
                  customerKey={row.customerKey}
                  companyName={row.companyName}
                  bucketKey={policy.bucketKey}
                  policyTitle={policy.title}
                  docsFrom={view.brief.docsFrom}
                  docs={company}
                  plan={plan}
                  side={step === 3 ? "consultant" : "client"}
                  marks={marks}
                  stamp={stamp}
                  onPlan={onPlan}
                  onCopied={onCopied}
                />
              </div>
            </>
          )}
          {policy && !view && step !== 4 && (
            brief ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-wedly-sub text-wedly-t1">
                <span>{PANEL_COPY.briefFailed}</span>
                <button type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={onRetryBrief}>
                  {COMMON_COPY.retry}
                </button>
              </div>
            ) : (
              <div role="status" aria-busy="true" className="grid gap-3">
                <span className="sr-only">{PANEL_COPY.briefLoading}</span>
                <Skeleton />
                <Skeleton variant="block" />
              </div>
            )
          )}
          {asking &&
            (finished ? (
              <GuideDone row={row} dateKey={result.dateKey} onReopen={result.onReopen} onNext={result.onNext} failed={!!result.error} canWrite={result.canWrite} />
            ) : showForm ? (
              <GuideResultForm row={row} {...result} />
            ) : (
              <p className="text-wedly-sub text-wedly-t2">{RESULT_COPY.locked}</p>
            ))}
          </div>
        </div>
        {policy && step < 4 && (
          <div className="flex justify-end border-t border-wedly-bd px-4 py-3">
            <button type="button" className={buttonClass("primary", "sm", HEAD_BUTTON)} onClick={goNext}>
              {STEP_COPY.next(STEP_COPY.names[(step + 1) as GuideStep])}
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
