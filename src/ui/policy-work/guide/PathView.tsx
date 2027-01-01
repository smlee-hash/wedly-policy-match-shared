"use client";

// 정책 길잡이 한 장. 판정, 길 지도, 지금 보는 단계 하나를 보여 준다.
import { Fragment, useState, type ReactNode } from "react";
import { RiAlarmWarningLine, RiArrowLeftLine, RiArrowRightLine, RiCheckboxCircleFill } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { CloseChip, dayText, Sheet } from "../kit";
import { buildSteps } from "./build-steps";
import { NONE } from "./guide-format";
import type { Day, GuideActions, GuidePath, StepNo } from "./guide-types";
import { Lacks } from "./Lacks";
import { announceMake } from "./make-job";
import { Ring, Road } from "./Road";
import { Rules } from "./Rules";
import { StepHead, StepWork } from "./StepWork";
import { applied, firstStep, keyOf, mainButton, NO_CONDITIONS, readAll, readiness, UNREAD, verdictOf } from "./verdict";

export function PathView({
  path,
  today,
  onClose,
  actions,
  tell,
  start,
  marks,
  onMark,
  markBusy,
}: {
  path: GuidePath;
  today: Day;
  onClose: () => void;
  actions: GuideActions;
  tell?: (step: StepNo) => ReactNode;
  /** 처음 보일 단계. 없으면 정책 상태로 고른다. */
  start?: StepNo;
  /** 2단계 서류·질문 체크 상태. onMark 와 함께 넘기면 길잡이에서 바로 저장할 수 있다. */
  marks?: Readonly<Record<string, string>>;
  onMark?: (id: string, value: string | null) => void;
  markBusy?: boolean;
}) {
  const { policy } = path;
  const key = keyOf(policy);
  const [view, setView] = useState(() => ({ key, at: start ?? firstStep(policy) }));
  const [making, setMaking] = useState<readonly string[]>([]);
  // 다른 정책으로 바뀌면 앞 정책에서 보던 단계를 이어 쓰지 않는다.
  const at = view.key === key ? view.at : (start ?? firstStep(policy));
  const go = (n: StepNo) => setView({ key, at: n });
  const steps = buildSteps(path.facts, today);
  // 단계 이름은 길 지도와 같은 것을 쓴다. 목록 값은 일해야 하는 달 수를 모른다.
  const head = verdictOf({ ...policy, stepName: steps[policy.step - 1].name });
  const main = mainButton(policy);
  const n = policy.lacks.length;
  const ready = readiness(policy);
  const complete = readAll(policy);
  const due = policy.close ? `신청 마감 ${dayText(policy.close)}까지 필요합니다.` : policy.closeNote ? `신청 마감: ${policy.closeNote}` : `신청 마감은 ${NONE}`;
  const press = () => {
    if (policy.jobId) {
      actions.openJob(policy.jobId);
      return;
    }
    setMaking((keys) => [...keys, key]);
    void announceMake(policy, actions).finally(() => setMaking((keys) => keys.filter((k) => k !== key)));
  };
  const action = main && (main === "open" || actions.makeJob) && (
    <Button className="h-10 shrink-0 px-4 max-sm:w-full" disabled={making.includes(key)} onClick={press}>
      {main === "open" ? "할 일 열기" : main === "lacks" ? `모자란 ${n}가지를 할 일로 만들기` : "신청하기를 할 일로 만들기"}
    </Button>
  );
  return (
    <article aria-label={`${policy.name} 길잡이`} className="flex min-w-0 flex-col gap-2.5 rounded-2-5xl border border-border-card bg-background-secondary-default p-2.5">
      <div className="px-1 pt-0.5">
        <Button size="small" variant="ghost" leadingIcon={RiArrowLeftLine} onClick={onClose} className="max-sm:h-10">
          돌아가기
        </Button>
      </div>
      <Sheet className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
        {ready?.total ? <Ring {...ready} /> : <p className="shrink-0 break-keep text-body-2-regular text-text-secondary">{ready ? NO_CONDITIONS : NONE}</p>}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-medium text-text-secondary">
            <span className="text-body-semibold text-text-primary">{policy.customerName}</span>
            {policy.name}
            <span className="tabular-nums">{policy.amount ?? NONE}</span>
          </p>
          <h2 className="mt-0.5 break-keep text-title-1-semibold tracking-tight text-text-primary">{head.title}</h2>
          <p className="mt-0.5 break-keep text-body-regular text-text-secondary">{head.text}</p>
          {!applied(policy) && !policy.blocked && (
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-body-2-regular text-text-secondary">
              신청 마감 <span className="text-body-2-semibold tabular-nums text-text-primary">{policy.close ? dayText(policy.close) : (policy.closeNote ?? NONE)}</span>
              {policy.close && <CloseChip day={policy.close} today={today} />}
            </p>
          )}
        </div>
        {action}
      </Sheet>
      <Road steps={steps} now={policy.step} at={at} onPick={go} />
      {at <= 2 && (
        <Sheet>
          <StepHead step={steps[at - 1]} n={at} />
        </Sheet>
      )}
      {at === 1 ? (
        <Rules key={key} sources={path.sources} rules={path.rules} />
      ) : at === 2 ? (
        n ? (
          <>
            <Lacks
              key={key}
              items={policy.lacks}
              title={`더 있어야 하는 것 ${n}가지`}
              due={due}
              value={marks ? { ...marks } : undefined}
              onValue={onMark}
              busy={markBusy}
            />
            <Fragment key={`${key}:2`}>{tell?.(2)}</Fragment>
          </>
        ) : (
          <Sheet>
            <p className="flex items-center gap-2 text-body-semibold text-text-primary">
              {complete ? <RiCheckboxCircleFill aria-hidden className="size-5 text-accent-500" /> : <RiAlarmWarningLine aria-hidden className="size-5 text-status-orange-text" />}
              {complete ? "모두 받았습니다. 더 받을 것이 없습니다." : UNREAD}
            </p>
          </Sheet>
        )
      ) : (
        <>
          <StepWork step={steps[at - 1]} n={at} />
          <Fragment key={`${key}:${at}`}>{tell?.(at)}</Fragment>
        </>
      )}
      <div className="flex items-center justify-between gap-2 px-1 pb-0.5">
        <Button variant="ghost" leadingIcon={RiArrowLeftLine} disabled={at === 1} onClick={() => go((at - 1) as StepNo)} className="max-sm:h-10">
          이전 단계
        </Button>
        {at < steps.length && (
          <Button variant="secondary" trailingIcon={RiArrowRightLine} onClick={() => go((at + 1) as StepNo)} className="max-sm:h-10">
            다음 단계: {steps[at].name}
          </Button>
        )}
      </div>
    </article>
  );
}
