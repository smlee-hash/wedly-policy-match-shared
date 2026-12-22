"use client";

// 「동료 지표 비교」 — 고른 지표를 좋은 값부터 막대로 견준다. 다른 사람 줄은 비율만 보이고 눌리지 않는다.
import type { ReactNode } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { KpiBetter, KpiKey, KpiPeerRow } from "../../serve/consulting-kpi/types";
import { Badge } from "../Badge";
import { PLAIN_FILL, TONE_FILL, aliasAt, orderPeers, toneOf, wholePercent } from "./kpi-view";

const clamp = (value: number): number => Math.min(100, Math.max(0, value));

export default function PeerBars({
  metricKey,
  label,
  better,
  peers,
  average,
  useAlias,
  metricPills,
  nameControl,
}: {
  metricKey: KpiKey;
  label: string;
  better: KpiBetter;
  peers: readonly KpiPeerRow[];
  average: number | null;
  /** 관리자 화면에서 이름 표시 설정이 별칭일 때. */
  useAlias: boolean;
  metricPills: ReactNode;
  nameControl?: ReactNode;
}) {
  const rows = orderPeers(peers, metricKey, better);
  return (
    <section className="rounded-wedly-card border border-wedly-bd bg-white p-4 shadow-wedly-resting">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">{`${label} — 동료와 비교`}</h2>
        {nameControl}
      </div>
      <div className="mt-2">{metricPills}</div>
      <ul className="mt-3 px-3">
        {rows.map(({ peer, rate, rank, state }, index) => (
          <li
            key={peers.indexOf(peer)}
            data-peer-row=""
            className={cn(
              "grid grid-cols-[120px_1fr_120px] items-center gap-3 border-t border-wedly-bd/70 py-2.5 first:border-t-0 max-[820px]:grid-cols-[84px_1fr_84px] max-[820px]:gap-2",
              peer.me && "-mx-3 rounded-xl bg-wedly-bg-page px-3",
            )}
          >
            <span className="truncate text-wedly-sub font-semibold text-wedly-t1">
              {peer.me ? "나" : useAlias || !peer.label ? aliasAt(index) : peer.label}
            </span>
            {state === "uncollected" ? (
              <span>
                <Badge className="whitespace-nowrap">
                  <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-wedly-muted" />
                  수집 미연동
                </Badge>
              </span>
            ) : (
              <span className="relative block h-3 rounded-full bg-wedly-bg-sidebar">
                {rate !== null && (
                  <span
                    className={cn(
                      "absolute inset-y-0 left-0 rounded-full",
                      peer.me && average !== null ? TONE_FILL[toneOf(rate, average, better)] : PLAIN_FILL,
                    )}
                    style={{ width: `${clamp(rate)}%` }}
                  />
                )}
                {average !== null && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-1 -top-1 w-0.5 bg-wedly-navy"
                    style={{ left: `${clamp(average)}%` }}
                  />
                )}
              </span>
            )}
            <span className="flex flex-wrap items-baseline justify-end gap-x-2 text-right text-wedly-sub tabular-nums">
              {rate !== null && <span className="font-semibold text-wedly-t1">{`${wholePercent(rate)}%`}</span>}
              {rank !== null && <span className="text-wedly-t2">{`${rank}위`}</span>}
              {(state === "unranked" || state === "uncollected") && <span className="text-wedly-t2">순위에서 뺌</span>}
              {state === "none" && <span className="text-wedly-t2">—</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-wedly-hint text-wedly-t2 break-keep">
        {average === null ? "" : `세로줄은 전체 평균 ${wholePercent(average)}%입니다. `}
        다른 사람은 비율만 보이고, 그 사람의 고객사·통화·정산은 보이지 않습니다.
      </p>
    </section>
  );
}
