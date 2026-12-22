"use client";

// 지표 카드 한 장 — 값·평균 대비·순위·막대(평균선·1위선)·설명. 누르면 아래 탭의 지표가 바뀐다.
import { cn } from "@wedly/ui-shared/ui/cn";
import type { KpiBetter, KpiKey } from "../../serve/consulting-kpi/types";
import { Badge } from "../Badge";
import { keepNumbers } from "../keep-numbers";
import { PLAIN_FILL, TONE_FILL, TONE_TEXT, diffText, labelsStacked, toneOf, wholePercent } from "./kpi-view";

export interface KpiCardValue {
  value: number | null;
  average: number | null;
  best: number | null;
  /** 「6명 중 2위」·「참고」. 본인 줄이 없으면 null. */
  chip: string | null;
  /** 본인 줄이 없어 전체 평균을 보이는 카드(관리자). */
  companyOnly: boolean;
  description: string;
}

const clamp = (value: number): number => Math.min(100, Math.max(0, value));

function Marker({ at, text, color, below }: { at: number; text: string; color: string; below?: boolean }) {
  const left = `${clamp(at)}%`;
  return (
    <>
      <span aria-hidden="true" className={cn("absolute -bottom-1 -top-1 w-0.5", color)} style={{ left }} />
      {/* 글자는 막대 끝에서 밖으로 나가지 않게 위치만큼 왼쪽으로 당긴다. */}
      <span
        className={cn("absolute whitespace-nowrap text-wedly-label text-wedly-t2", below ? "top-full mt-1" : "bottom-full mb-1")}
        style={{ left, transform: `translateX(-${clamp(at)}%)` }}
      >
        {text}
      </span>
    </>
  );
}

/** `view` 가 null 이면 통화 기록을 모으지 않아 비교하지 않는 카드다(눌리지 않는다). */
export default function KpiCard({
  metricKey,
  label,
  better,
  view,
  selected,
  onSelect,
}: {
  metricKey: KpiKey;
  label: string;
  better: KpiBetter;
  view: KpiCardValue | null;
  selected: boolean;
  onSelect: () => void;
}) {
  if (!view) {
    return (
      <div data-kpi={metricKey} className="rounded-wedly-card border border-wedly-bd bg-white p-4 shadow-wedly-resting">
        <p className="text-wedly-section font-semibold text-wedly-t1">{label}</p>
        <p className="mt-2 text-wedly-sub text-wedly-t2 break-keep">
          외부 컨설턴트의 통화 기록은 아직 모이지 않아 비교하지 않습니다.
        </p>
      </div>
    );
  }

  const { value, average, best, chip, companyOnly, description } = view;
  const tone = !companyOnly && value !== null && average !== null ? toneOf(value, average, better) : null;
  const stacked = average !== null && best !== null && labelsStacked(average, best);

  return (
    <button
      type="button"
      data-kpi={metricKey}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full flex-col items-stretch rounded-wedly-card border bg-white p-4 text-left shadow-wedly-resting transition-colors motion-reduce:transition-none hover:bg-wedly-bg-page",
        selected ? "border-wedly-accent ring-1 ring-wedly-accent" : "border-wedly-bd",
      )}
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-wedly-section font-semibold text-wedly-t1">{label}</span>
        {chip && (
          <Badge className="shrink-0 whitespace-nowrap">
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-wedly-muted" />
            {keepNumbers(chip)}
          </Badge>
        )}
      </span>
      <span className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-wedly-value font-semibold tabular-nums text-wedly-t1">
          {value === null ? "—" : `${wholePercent(value)}%`}
        </span>
        {tone && value !== null && average !== null && (
          <span className={cn("text-wedly-sub font-semibold", TONE_TEXT[tone])}>{diffText(value, average)}</span>
        )}
        {companyOnly && <span className="text-wedly-sub text-wedly-t2">전체 평균</span>}
      </span>
      <span className={cn("relative mt-7 block h-3 rounded-full bg-wedly-bg-sidebar", stacked ? "mb-6" : "mb-2")}>
        {value !== null && (
          <span
            className={cn("absolute inset-y-0 left-0 rounded-full", tone ? TONE_FILL[tone] : PLAIN_FILL)}
            style={{ width: `${clamp(value)}%` }}
          />
        )}
        {average !== null && <Marker at={average} text={`평균 ${wholePercent(average)}`} color="bg-wedly-navy" />}
        {best !== null && <Marker at={best} text={`1위 ${wholePercent(best)}`} color="bg-wedly-accent" below={stacked} />}
      </span>
      <span className="block text-wedly-hint text-wedly-t2 break-keep">{keepNumbers(description)}</span>
    </button>
  );
}
