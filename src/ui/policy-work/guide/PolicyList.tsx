"use client";

// 신청할 수 있는 정책 줄. 지원금 종류로 나누고, 그 안에서 늘 마감이 가까운 차례로 놓고, 모자란 것을 이름까지 보여 준다.
import { useState } from "react";
import { RiAlarmWarningLine, RiArrowRightLine, RiCheckboxCircleFill } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Chip } from "@wedly/ui-shared/design/chip";
import { ProgressTrack } from "@wedly/ui-shared/design/progress";
import { longDay } from "../work-format";
import { byClose, CloseChip, LONG_CHIP } from "../kit";
import { NONE } from "./guide-format";
import type { Day, GuideActions, GuidePolicy, ListedPolicy } from "./guide-types";
import { announceMake } from "./make-job";
import { groupPolicies } from "./policy-groups";
import { FoldButton } from "./Split";
import { applied, keyOf, NO_CONDITIONS, readiness, rowAction, rowNote, SEE_DETAIL, topKey, UNREAD } from "./verdict";

/** 종류마다 접은 채로 보이는 줄 수. 한 고객에게 맞는 정책이 수십 건이라 다 펴면 아래 종류가 보이지 않는다. */
const FIRST = 3;

export function PolicyList({ policies, today, actions, currentJobId }: { policies: readonly ListedPolicy[]; today: Day; actions: GuideActions; currentJobId?: string | null }) {
  const [making, setMaking] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<readonly string[]>([]);
  if (!policies.length) return null;
  const rows = byClose(policies);
  const top = topKey(rows, today);
  const make = (policy: GuidePolicy) => {
    const key = keyOf(policy);
    setMaking((keys) => [...keys, key]);
    void announceMake(policy, actions).finally(() => setMaking((keys) => keys.filter((k) => k !== key)));
  };
  const line = (p: ListedPolicy, i: number) => {
    const key = keyOf(p);
    const sent = applied(p);
    const note = rowNote(p);
    const action = rowAction(p, today, currentJobId);
    const ready = readiness(p);
    return (
      <li key={key} className="flex items-start gap-3 py-4">
        <span aria-hidden className="mt-px flex size-6 shrink-0 items-center justify-center rounded-md bg-background-tertiary-default text-caption-1-semibold tabular-nums text-text-secondary">
          {i + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <p className="break-keep text-body-semibold text-text-primary">{p.name}</p>
              <p className="break-keep text-body-2-regular tabular-nums text-text-secondary">{p.amount ?? NONE}</p>
            </div>
            {sent ? (
              <Chip variant="caption" color="lime">
                {p.stepName}
              </Chip>
            ) : (
              <p className="flex items-center gap-1.5 text-body-2-regular text-text-secondary">
                마감 <span className="text-body-2-semibold tabular-nums text-text-primary">{p.close ? longDay(p.close) : (p.closeNote ?? NONE)}</span>
                {p.close && <CloseChip day={p.close} today={today} />}
              </p>
            )}
          </div>
          {!sent && note !== "unopened" && (
            <div className="mt-2.5 flex items-center gap-3">
              {ready?.total ? <ProgressTrack percentage={(ready.done / ready.total) * 100} size="sm" /> : null}
              <span className="shrink-0 text-body-2-regular text-text-secondary">
                {ready?.total ? (
                  <>
                    준비된 것{" "}
                    <span className="text-body-2-semibold tabular-nums text-text-primary">
                      {ready.done}/{ready.total}
                    </span>
                  </>
                ) : ready ? (
                  NO_CONDITIONS
                ) : (
                  NONE
                )}
              </span>
            </div>
          )}
          {note === "blocked" && <p className="mt-2 break-keep text-body-2-medium text-status-rose-text">{p.blocked}</p>}
          {note === "lacks" && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 text-body-2-medium text-text-primary">더 필요한 것 {p.lacks.length}가지</span>
              {p.lacks.map((x) => (
                <Chip key={x.id} variant="caption" color={x.kind === "ask" ? "purple" : "neutral"} className={LONG_CHIP}>
                  {x.short}
                </Chip>
              ))}
            </div>
          )}
          {note === "unopened" && <p className="mt-2.5 break-keep text-body-2-regular text-text-secondary">{SEE_DETAIL}</p>}
          {(note === "ready" || note === "unread") && (
            <p className="mt-2.5 flex items-center gap-1.5 text-body-2-medium text-text-primary">
              {note === "ready" ? <RiCheckboxCircleFill aria-hidden className="size-4 text-accent-500" /> : <RiAlarmWarningLine aria-hidden className="size-4 text-status-orange-text" />}
              {note === "ready" ? "모든 조건이 맞습니다. 바로 신청하세요." : UNREAD}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="small" variant="secondary" onClick={() => actions.openPath(p.customerKey, p.bucketKey)} className="max-sm:h-10">
              자세히 보기
            </Button>
            {action === "open" && (
              <Button size="small" variant="ghost" trailingIcon={RiArrowRightLine} onClick={() => p.jobId && actions.openJob(p.jobId)} className="max-sm:h-10">
                할 일 열기
              </Button>
            )}
            {action === "current" && <span className="text-body-2-regular text-text-secondary">지금 하고 있는 일입니다.</span>}
            {action === "later" && p.start && <span className="break-keep text-body-2-regular tabular-nums text-text-secondary">{longDay(p.start)}에 할 일로 올라옵니다.</span>}
            {action === "make" && actions.makeJob && (
              <Button size="small" variant={key === top ? "primary" : "secondary"} disabled={making.includes(key)} onClick={() => make(p)} className="max-sm:h-10">
                할 일로 만들기
              </Button>
            )}
          </div>
        </div>
      </li>
    );
  };
  // 접어도 지금 보는 일과 가장 먼저 만들 일은 남긴다.
  const stays = (p: ListedPolicy, i: number) => i < FIRST || keyOf(p) === top || (p.jobId !== null && p.jobId === currentJobId);
  return (
    <div className="divide-y divide-separator-border">
      {groupPolicies(rows).map(({ group, rows: list }) => {
        const all = open.includes(group);
        const lines = list.map((p, i) => ({ p, i }));
        const short = lines.filter(({ p, i }) => stays(p, i));
        return (
          <section key={group} className="py-4">
            <h3 className="flex items-baseline gap-2 break-keep text-body-semibold text-text-primary">
              {group}
              <span className="text-body-2-regular tabular-nums text-text-secondary">{`${list.length}건`}</span>
            </h3>
            <ol className="divide-y divide-separator-border">{(all ? lines : short).map(({ p, i }) => line(p, i))}</ol>
            {short.length < list.length && <FoldButton all={all} onClick={() => setOpen((groups) => (all ? groups.filter((one) => one !== group) : [...groups, group]))} />}
          </section>
        );
      })}
    </div>
  );
}
