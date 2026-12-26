"use client";

// 이 고객사의 정책 고르기 — 한 줄에 정책 이름 · 단계 · 신청 마감. 네 줄까지만 펴 두고 고른 건은 늘 보인다.
import { useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { WorkCase, WorkPolicy } from "../../../serve/policy-work/types";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { StageTag } from "../WorkBits";
import { shortDay } from "../work-format";

const SHOWN = 4;

export function CasePolicies({
  cases,
  policies,
  current,
  onPick,
}: {
  cases: readonly WorkCase[];
  policies: ReadonlyMap<string, WorkPolicy>;
  /** 지금 열린 건의 id. */
  current: string;
  onPick: (bucketKey: string) => void;
}) {
  const [all, setAll] = useState(false);
  const full = all || cases.length <= SHOWN;
  const head = cases.slice(0, SHOWN);
  const rows = full ? cases : head.some((c) => c.id === current) ? head : [...cases.slice(0, SHOWN - 1), ...cases.filter((c) => c.id === current)];

  return (
    <div className="grid gap-3 border-t border-wedly-bd p-4">
      {cases.length > 1 && <h3 className="text-wedly-sub font-semibold text-wedly-t1">이 고객사의 정책 {cases.length}건</h3>}
      <div className="grid w-full overflow-hidden rounded-wedly-inner border border-wedly-bd">
        {rows.map((c) => {
          const policy = policies.get(c.bucketKey);
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.id === current}
              onClick={() => onPick(c.bucketKey)}
              className={cn(
                "flex min-h-10 w-full flex-wrap max-[861px]:min-h-12 items-center gap-2 border-t border-wedly-bg-gray px-3 py-2 text-left first:border-t-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent",
                // 고른 줄은 바탕이 파랑이라 파란 꼬리표만 흰 바탕으로 뜬다.
                c.id === current ? "bg-wedly-bg-blue shadow-[inset_3px_0_0_var(--wedly-accent)] [&_[data-tag=blue]]:bg-white" : "bg-white hover:bg-wedly-bg-page",
              )}
            >
              <b className="min-w-0 flex-1 break-keep text-wedly-sub font-semibold text-wedly-t1">{policy?.title ?? "정책 이름을 읽지 못했습니다"}</b>
              <StageTag item={c} />
              {/* 신청을 마친 건에는 마감이 뜻이 없다. */}
              {c.stage < 5 && policy && !policy.gone && (
                <span className="text-wedly-hint tabular-nums text-wedly-t2">{policy.applyEnd ? `신청 마감 ${shortDay(policy.applyEnd)}` : "상시 접수"}</span>
              )}
            </button>
          );
        })}
      </div>
      {!full && (
        <button type="button" onClick={() => setAll(true)} className={`justify-self-start rounded-wedly-input px-2 py-1.5 text-wedly-sub font-medium text-wedly-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH}`}>
          모두 보기({cases.length})
        </button>
      )}
    </div>
  );
}
