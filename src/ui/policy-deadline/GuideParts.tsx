"use client";
// 구조화한 글 목록과 작은 묶음(NO.1061) — 오늘 안내와 정책별 고객사가 같은 모양으로 함께 쓴다. 상자는 두지 않는다.
import { useId, useState, type ReactNode } from "react";
import { CalendarDays, FileText, Phone, Zap, type LucideIcon } from "lucide-react";
import type { PlanReason } from "../../serve/policy-deadline/daily-plan";
import { FOCUS, type GuideTone } from "./GuideStates";
import { SAY_COPY } from "./guide-copy";
import { figureTokens, type RichLine } from "./rich-text";

/** 오늘 목록에 오른 까닭의 색과 모양 — 왼쪽 목록과 오른쪽 「오늘 할 일」이 같다. */
export const REASON_LOOK: Record<PlanReason, { tone: GuideTone; Icon: LucideIcon }> = {
  promise: { tone: "blue", Icon: Phone },
  docs: { tone: "gold", Icon: FileText },
  urgent: { tone: "gold", Icon: Zap },
  turn: { tone: "blue", Icon: CalendarDays },
};

export interface Fact {
  label: string;
  value: string;
  /** 카드에서 가장 큰 글자 — 카드마다 하나만. */
  big?: boolean;
  /** 값이 없어 안내 말만 있는 칸. */
  weak?: boolean;
  alert?: boolean;
}

/** 금액·날짜·비율만 굵게. */
export function Figures({ text }: { text: string }) {
  return (
    <>
      {figureTokens(text).map((token, index) =>
        token.strong ? (
          <b key={index} className="font-semibold">
            {token.text}
          </b>
        ) : (
          token.text
        ),
      )}
    </>
  );
}

/** 한 줄에 한 가지 사실. 많으면 앞의 몇 줄만 보이고 나머지는 눌러서 편다. */
export function RichList({ lines, icon, limit = 6 }: { lines: readonly RichLine[]; icon: ReactNode; limit?: number }) {
  const [all, setAll] = useState(false);
  const id = useId();
  const rest = lines.length - limit;
  const shown = all || rest === 1 ? lines : lines.slice(0, limit);
  return (
    <>
      <ul id={id} className="flex flex-col divide-y divide-wedly-bd/60">
        {shown.map((line, index) => (
          <li key={`${index}-${line.text}`} className="flex min-w-0 gap-2 py-1.5 text-wedly-sub text-wedly-t1 first:pt-0 last:pb-0">
            <span aria-hidden className="mt-0.5 shrink-0">
              {icon}
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {line.label && <b className="mr-1.5 font-semibold">{line.label}</b>}
              <Figures text={line.text} />
              {line.note && <span className="block text-wedly-hint text-wedly-t2">{line.note}</span>}
            </span>
          </li>
        ))}
      </ul>
      {rest > 1 && (
        <button
          type="button"
          aria-expanded={all}
          aria-controls={id}
          onClick={() => setAll((value) => !value)}
          className={`min-h-10 self-start rounded-sm text-wedly-hint font-semibold text-wedly-accent-ink hover:underline ${FOCUS}`}
        >
          {all ? SAY_COPY.less : SAY_COPY.more(rest)}
        </button>
      )}
    </>
  );
}

/** 카드 안의 작은 묶음 — 이름 하나와 그 내용. */
export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-wedly-sub font-semibold text-wedly-t1">{title}</h3>
      {children}
    </div>
  );
}
