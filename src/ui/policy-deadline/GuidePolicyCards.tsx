"use client";

// 안내할 정책 카드(NO.1061) — 누른 정책의 내용과 자료가 아래에 나온다.
import type { GuidePolicyView } from "../../serve/policy-deadline/guide-types";
import { Badge } from "../Badge";
import { SupportBadge } from "./DeadlineBits";
import { dDayLabel } from "./deadline-view";
import { docsLeftText, isSoon } from "./guide-view";

export default function GuidePolicyCards({
  policies,
  current,
  onChoose,
}: {
  policies: GuidePolicyView[];
  current: string;
  onChoose: (bucketKey: string) => void;
}) {
  return (
    <div>
      <h2 className="text-wedly-section font-semibold text-wedly-t1">{`안내할 정책 ${policies.length}건`}</h2>
      <div role="group" aria-label="안내할 정책" className="mt-3 grid grid-cols-3 gap-2 max-[861px]:grid-cols-1">
        {policies.map((policy, index) => {
          const on = policy.bucketKey === current;
          return (
            <button
              key={policy.bucketKey}
              type="button"
              aria-pressed={on}
              onClick={() => onChoose(policy.bucketKey)}
              className={`grid min-w-0 content-start justify-items-start gap-1.5 rounded-2xl border bg-white p-3 text-left text-wedly-sub transition-colors duration-150 ease-out hover:bg-wedly-bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2 motion-reduce:transition-none ${on ? "border-wedly-accent ring-1 ring-wedly-accent" : "border-wedly-bd"}`}
            >
              <span className="flex w-full justify-between gap-2 text-wedly-hint">
                <span className="text-wedly-t2">{index === 0 ? "먼저 안내" : "함께 안내"}</span>
                <span className={`font-semibold tabular-nums ${isSoon(policy.dDay) ? "text-wedly-red-ink" : "text-wedly-t2"}`}>{dDayLabel(policy.dDay)}</span>
              </span>
              <span className="font-semibold text-wedly-t1 [overflow-wrap:anywhere]">{policy.title}</span>
              {policy.supportType ? <SupportBadge type={policy.supportType} /> : <Badge>{policy.category}</Badge>}
              <span className="text-wedly-t2 [overflow-wrap:anywhere]">{policy.amountText || "지원 금액은 공고에서 확인"}</span>
              {policy.docs && (
                <span className={`tabular-nums ${policy.docs.pace === "late" ? "font-semibold text-wedly-red-ink" : "text-wedly-t2"}`}>{docsLeftText(policy.docs)}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
