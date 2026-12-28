"use client";

// 신청할 수 있는 정책 줄. 늘 마감이 가까운 차례로 놓고, 모자란 것을 이름까지 보여 준다.
import { useState } from "react";
import { RiAlarmWarningLine, RiArrowRightLine, RiCheckboxCircleFill } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Chip } from "@wedly/ui-shared/design/chip";
import { ProgressTrack } from "@wedly/ui-shared/design/progress";
import { longDay } from "../work-format";
import { byClose, CloseChip } from "../kit";
import { NONE } from "./guide-format";
import type { Day, GuideActions, GuidePolicy } from "./guide-types";
import { announceMake } from "./make-job";
import { applied, keyOf, NO_CONDITIONS, readiness, rowAction, rowNote, SEE_DETAIL, topKey, UNREAD } from "./verdict";

export function PolicyList({ policies, today, actions, currentJobId }: { policies: readonly GuidePolicy[]; today: Day; actions: GuideActions; currentJobId?: string | null }) {
  const [making, setMaking] = useState<readonly string[]>([]);
  if (!policies.length) return null;
  const rows = byClose(policies);
  const top = topKey(rows, today);
  const make = (policy: GuidePolicy) => {
    const key = keyOf(policy);
    setMaking((keys) => [...keys, key]);
    void announceMake(policy, actions).finally(() => setMaking((keys) => keys.filter((k) => k !== key)));
  };
  return (
    <ol className="divide-y divide-separator-border">
      {rows.map((p, i) => {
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
                    <Chip key={x.id} variant="caption" color={x.kind === "ask" ? "purple" : "neutral"}>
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
      })}
    </ol>
  );
}
