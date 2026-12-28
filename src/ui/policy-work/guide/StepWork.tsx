// 단계 하나를 할 일 번호와, 어디를 누르는지 알려 주는 그림으로 나란히 보여 준다.
import type { ReactNode } from "react";
import { RiAlarmWarningLine, RiFileTextLine } from "@remixicon/react";
import { Chip } from "@wedly/ui-shared/design/chip";
import { cx } from "@wedly/ui-shared/design/cx";
import { Mark, Sheet } from "../kit";
import { NONE } from "./guide-format";
import type { GuideScreen, GuideStep, StepNo, StepWho } from "./guide-types";

const WHO: Record<StepWho, { color: "blue" | "yellow" | "neutral"; label: string }> = {
  us: { color: "blue", label: "담당자가 할 일" },
  owner: { color: "yellow", label: "대표님이 할 일" },
  agency: { color: "neutral", label: "기관이 할 일" },
};

/** 실제 화면에서 어디를 누르는지 알려 주는 그림. 번호는 옆의 할 일 번호와 같다. */
function MiniScreen({ screen }: { screen: GuideScreen }) {
  return (
    <figure aria-label={`${screen.title} 그림`} className="min-w-0 overflow-hidden rounded-2lg border border-border-card bg-background-secondary-default">
      <figcaption className="border-b border-border-card bg-background-inner-default px-3.5 py-2 text-body-2-semibold text-text-primary">{screen.title}</figcaption>
      <ul className="flex flex-col gap-2.5 p-3">
        {screen.rows.map((r, i) => (
          <li key={`${i}:${r.name}`} className="flex items-center gap-2">
            {r.mark ? <Mark n={r.mark} /> : <span aria-hidden className="size-6 shrink-0" />}
            {r.kind === "button" ? (
              <span className="flex h-9 min-w-0 flex-1 items-center justify-center rounded-2lg border border-accent-500 bg-accent-50 px-3 text-body-semibold text-accent-600">{r.name}</span>
            ) : r.kind === "file" ? (
              <span className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-2lg border border-border-card bg-background-inner-default px-3 py-1.5">
                <RiFileTextLine aria-hidden className="size-4 shrink-0 text-text-secondary" />
                <span className="min-w-0 break-keep text-body-2-medium text-text-primary">{r.name}</span>
                {r.value !== null && <span className="ml-auto break-keep text-caption-1-medium text-text-secondary">{r.value}</span>}
              </span>
            ) : (
              <span className="min-w-0 flex-1 rounded-2lg border border-border-card bg-background-inner-default px-3 py-1.5">
                <span className="block break-keep text-caption-1-medium text-text-secondary">{r.name}</span>
                <span className={cx("block break-keep tabular-nums text-text-primary", r.kind === "money" ? "text-headline-semibold" : "text-body-2-semibold")}>{r.value ?? NONE}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** 단계의 번호 · 이름 · 목표와 걸리는 시간. */
export function StepHead({ step, n }: { step: GuideStep; n: StepNo }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h3 className="break-keep text-headline-semibold text-text-primary">
          <span className="mr-1.5 tabular-nums text-accent-600">{n}단계</span>
          {step.name}
        </h3>
        <p className="mt-0.5 break-keep text-body-regular text-text-secondary">{step.goal}</p>
      </div>
      {step.days && (
        <p className="shrink-0 text-body-2-regular text-text-secondary">
          걸리는 시간 <span className="text-body-2-semibold tabular-nums text-text-primary">{step.days}</span>
        </p>
      )}
    </div>
  );
}

/** 단계 하나를 할 일 번호와 그림으로 나란히 보여 준다. `foot` 은 그 단계의 단추들이다. */
export function StepWork({ step, n, foot }: { step: GuideStep; n: StepNo; foot?: ReactNode }) {
  return (
    <Sheet>
      <StepHead step={step} n={n} />
      <div className="mt-4 grid items-start gap-4 sm:grid-cols-2">
        <ol className="flex flex-col gap-3">
          {step.todo.map((t, i) => (
            <li key={t.text} className="flex items-start gap-2.5">
              <Mark n={i + 1} />
              <div className="min-w-0">
                <p className="break-keep text-body-medium text-text-primary">{t.text}</p>
                <Chip variant="caption" color={WHO[t.who].color} className="mt-1">
                  {WHO[t.who].label}
                </Chip>
              </div>
            </li>
          ))}
        </ol>
        {step.screen && (
          <div className="min-w-0">
            <MiniScreen screen={step.screen} />
            {step.screen.common && <p className="mt-1.5 break-keep px-1 text-body-2-regular text-text-tertiary">이 기관 화면은 아직 자료에 없음</p>}
          </div>
        )}
      </div>
      {step.careful && (
        <p className="mt-4 flex items-start gap-2 break-keep rounded-2lg bg-status-orange-background p-3 text-body-medium text-text-primary">
          <RiAlarmWarningLine aria-hidden className="mt-0.5 size-4 shrink-0 text-status-orange-text" />
          {step.careful}
        </p>
      )}
      {foot && <div className="mt-4 flex flex-wrap gap-2 border-t border-separator-border pt-4">{foot}</div>}
    </Sheet>
  );
}
