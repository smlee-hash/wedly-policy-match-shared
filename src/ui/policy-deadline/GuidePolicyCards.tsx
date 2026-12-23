"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
// 안내할 정책 고르기(NO.1061) — 고른 정책의 내용이 아래 단계에 나온다. 하나뿐이면 누를 것 없이 이름만 보인다.
import type { GuidePolicyView } from "../../serve/policy-deadline/guide-types";
import { Badge } from "../Badge";
import { SupportBadge } from "./DeadlineBits";
import { FOCUS } from "./GuideStates";
import { buttonClass } from "./classes";
import { dDayLabel } from "./deadline-view";
import { CARDS_COPY, RESULT_COPY } from "./guide-copy";
import { dDayInk, deadlineText, docsLeftText } from "./guide-view";

/** 이름 옆 짧은 표시 — 이미 안내한 정책은 지금 상태를, 나머지는 맨 위 하나만 「먼저 안내」. */
const noteOf = (policy: GuidePolicyView, index: number): string | undefined => {
  if (policy.state === "follow") return policy.applying ? CARDS_COPY.applying : CARDS_COPY.waiting;
  return index === 0 ? CARDS_COPY.first : undefined;
};

/** 왜 이 순서인지 한 줄 — 맨 위 정책이 거기 있는 까닭. */
const chooseText = (policies: readonly GuidePolicyView[]): string => {
  const { dDay, state } = policies[0];
  if (dDay !== null && dDay <= 7 && policies.every((p) => p.dDay === null || p.dDay >= dDay)) return CARDS_COPY.chooseSoon;
  return state === "follow" ? CARDS_COPY.chooseWaiting : CARDS_COPY.choose;
};

/** 정책 한 줄 — 이름, 지원 형태, 남은 날. 서류가 늦었을 때만 한 줄을 더한다. */
function PolicyLine({ policy, note, alone = false }: { policy: GuidePolicyView; note?: string; /** 목록 없이 한 줄만 보이나 — 그러면 남은 날이 무엇의 마감인지 함께 적는다. */ alone?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <span className="min-w-0 flex-1 basis-48">
        <span className="block text-wedly-sub font-semibold text-wedly-t1 [overflow-wrap:anywhere]">
          {policy.title}
          {note && <span className="ml-2 whitespace-nowrap text-wedly-hint font-normal text-wedly-t2">{note}</span>}
        </span>
        {policy.applying && policy.docs?.pace === "late" && <span className="block text-wedly-hint font-semibold tabular-nums text-wedly-red-ink">{docsLeftText(policy.docs)}</span>}
      </span>
      <span className={`flex items-center ${alone ? "min-w-0 flex-wrap gap-x-3 gap-y-1" : "shrink-0 gap-3"}`}>
        {policy.supportType ? <SupportBadge type={policy.supportType} /> : <Badge>{policy.category}</Badge>}
        <span className={`min-w-10 text-right text-wedly-sub font-semibold tabular-nums ${dDayInk(policy.dDay)}`}>{alone ? RESULT_COPY.closeOn(deadlineText(policy.applyEnd, policy.dDay)) : dDayLabel(policy.dDay)}</span>
      </span>
    </span>
  );
}

export default function GuidePolicyCards({
  policies,
  current,
  onChoose,
  compact = false,
}: {
  policies: GuidePolicyView[];
  current: string;
  onChoose: (bucketKey: string) => void;
  /** 이미 고른 정책의 서류·할 일을 보는 단계 — 고른 정책 한 줄만 보이고, 나머지는 단추를 눌러 편다. */
  compact?: boolean;
}) {
  const many = policies.length > 1;
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const picked = useRef(false);
  // 고르면 목록이 접히면서 누른 줄이 사라지므로 편 단추로 초점을 되돌린다.
  useEffect(() => {
    if (!open && picked.current) toggle.current?.focus();
    picked.current = false;
  }, [open]);
  const listed = !compact || (many && open);
  const chosen = policies.find((policy) => policy.bucketKey === current) ?? policies[0];
  return (
    <div className="min-w-0 border-b border-wedly-bd px-4 py-3">
      <div className={`flex gap-x-3 gap-y-1 ${compact ? "items-start justify-between min-[861px]:items-center" : "flex-wrap items-baseline"}`}>
        {listed ? <h3 className="text-wedly-sub font-semibold text-wedly-t2">{CARDS_COPY.head(policies.length)}</h3> : <PolicyLine policy={chosen} alone />}
        {!compact && many && <p className="text-wedly-hint text-wedly-t2">{chooseText(policies)}</p>}
        {compact && many && (
          <button ref={toggle} type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={buttonClass("secondary", "xs", "shrink-0 max-[861px]:min-h-10")}>
            {CARDS_COPY.others(policies.length - 1)}
            <ChevronDown size={14} aria-hidden className={open ? "rotate-180" : ""} />
          </button>
        )}
      </div>
      {!listed ? null : many ? (
        <div role="group" aria-label={CARDS_COPY.label} className="-mx-2 mt-1 flex flex-col">
          {policies.map((policy, index) => {
            const on = policy.bucketKey === current;
            return (
              <button
                key={policy.bucketKey}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  onChoose(policy.bucketKey);
                  if (!compact) return;
                  picked.current = true;
                  setOpen(false);
                }}
                className={`flex min-h-10 min-w-0 items-start gap-3 rounded-wedly-input px-2 py-2 text-left transition-colors duration-150 ease-out motion-reduce:transition-none ${FOCUS} ${on ? "bg-wedly-bg-page" : "hover:bg-wedly-bg-page"}`}
              >
                <span aria-hidden className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 ${on ? "border-wedly-accent" : "border-wedly-muted"}`}>
                  {on && <span className="h-2 w-2 rounded-full bg-wedly-accent" />}
                </span>
                <PolicyLine policy={policy} note={noteOf(policy, index)} />
              </button>
            );
          })}
        </div>
      ) : (
        <div className="mt-1 flex">
          <PolicyLine policy={policies[0]} alone />
        </div>
      )}
    </div>
  );
}
