"use client";
// 조각들이 같이 쓰는 작은 모양 — 칩 · 그림 칸 · 가는 단추 · 사례 한 건 · 막히는 곳 한 줄.
import type { MouseEvent, ReactNode } from "react";
import type { CaseResult, CaseView } from "../../serve/policy-case/types";
import { Badge } from "../Badge";
import { buttonClass } from "../policy-deadline/classes";
import { COPY, RESULT_LABEL, UNSOLVED_PREFIX } from "./copy";

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";
export const BUTTON = buttonClass("secondary", "sm", "shrink-0 whitespace-nowrap max-[861px]:h-10");
export const LINK = `min-h-10 rounded-wedly-btn px-1 text-wedly-hint text-wedly-t2 underline underline-offset-[3px] hover:text-wedly-t1 disabled:opacity-50 ${FOCUS}`;

/** 단추가 사라지는 자리에서 초점을 받는 구역. 누르는 것이 아니라 테두리를 그리지 않는다. */
export const HOLD = "focus:outline-none";
/** 조각 하나의 뿌리 — 좁은 화면에서 긴 글이 넘치지 않게. 카드는 두르지 않는다. */
export const ROOT = "flex min-w-0 flex-col gap-4 break-keep text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]";
export const PARTS = "flex min-w-0 flex-col gap-4 empty:hidden [&>*+*]:border-t [&>*+*]:border-wedly-bd [&>*+*]:pt-4";
export const PART = "flex min-w-0 flex-col gap-2";
export const SUB = "text-wedly-sub text-wedly-t2";
export const HINT = "text-wedly-hint text-wedly-t2";
export const ROWS = "divide-y divide-wedly-bd/60 [&>li]:py-3 [&>li:first-child]:pt-1 [&>li:last-child]:pb-0";
export const KV =
  "grid grid-cols-[72px_minmax(0,1fr)] gap-x-4 gap-y-1 max-[480px]:grid-cols-1 max-[480px]:gap-0 max-[480px]:[&>dd]:mb-2 max-[480px]:[&>dd:last-child]:mb-0";

export interface CaseLinks {
  cases: string;
  /** 앱이 자료 화면 주소를 주지 않으면 null — 「이 정책 자료 열기」를 그리지 않는다 */
  doc: string | null;
  /** 자료를 다른 화면이 아니라 이 화면 안 서랍으로 연다 — 주소가 없다 */
  docHere?: boolean;
  companies: string;
  /** 볼 수 없는 사람이면 null */
  noReview: string | null;
}

export interface CaseGo {
  slot: "C1" | "C2" | "C3";
  tab: "policy" | "doc" | "company";
  bucket: string;
  open?: "cases";
  filter?: "no-review";
  /** 이 화면 안에서 여는 것이면 null */
  href: string | null;
}

/** 「이 정책 자료 열기」가 갈 곳. 갈 곳이 없으면 null — 단추를 그리지 않는다. */
export function docGo(slot: CaseGo["slot"], bucket: string, links: CaseLinks): CaseGo | null {
  if (links.docHere) return { slot, tab: "doc", bucket, href: null };
  return links.doc === null ? null : { slot, tab: "doc", bucket, href: links.doc };
}

/** 보통 왼쪽 누름만 가로챈다 — 새 탭으로 여는 누름은 브라우저에 맡긴다. */
export function GoLink({ go, onGo, children }: { go: CaseGo; onGo: (go: CaseGo) => void; children: ReactNode }) {
  if (go.href === null) {
    return (
      <button type="button" aria-haspopup="dialog" className={BUTTON} onClick={() => onGo(go)}>
        {children}
      </button>
    );
  }
  const click = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    onGo(go);
  };
  return (
    <a href={go.href} className={BUTTON} onClick={click}>
      {children}
    </a>
  );
}

const TILE = { accent: "bg-wedly-accent text-white", gold: "bg-wedly-gold text-wedly-navy", red: "bg-wedly-red text-white" };
const ICON = {
  info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 5.2a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6Zm-1 5.3a1 1 0 1 1 2 0v4a1 1 0 1 1-2 0v-4Z",
  warn: "M12 2.8c.5 0 1 .27 1.25.72l8.6 15.2c.52.93-.15 2.08-1.25 2.08H3.4c-1.1 0-1.77-1.15-1.25-2.08l8.6-15.2c.25-.45.75-.72 1.25-.72Zm-1 6.7v5a1 1 0 1 0 2 0v-5a1 1 0 1 0-2 0Zm1 9.3a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Z",
  idea: "M12 2a7 7 0 0 0-4 12.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26A7 7 0 0 0 12 2Zm-3 18a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-.5H9v.5Z",
};

export function Tile({ icon, tone = "accent" }: { icon: keyof typeof ICON; tone?: keyof typeof TILE }) {
  return (
    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${TILE[tone]}`}>
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-5 w-5">
        <path fillRule="evenodd" clipRule="evenodd" d={ICON[icon]} />
      </svg>
    </span>
  );
}

/** 「포기」와 「신청 안 함」은 회색 점 — Badge 의 기본형은 점이 없어 여기서 그린다. */
export function ResultChip({ result }: { result: CaseResult }) {
  const label = RESULT_LABEL[result];
  if (result === "approved") return <Badge variant="green">{label}</Badge>;
  if (result === "rejected") return <Badge variant="red">{label}</Badge>;
  return (
    <Badge>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-wedly-t2" aria-hidden="true" />
      {label}
    </Badge>
  );
}

/** 요령의 상태 — 「확인됨」 초록 점, 「확인 중」 노랑 점. */
export function StatusChip({ status }: { status: "ok" | "recheck" }) {
  return <Badge variant={status === "ok" ? "green" : "yellow"}>{status === "ok" ? COPY.tipOk : COPY.tipRecheck}</Badge>;
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="min-w-0 rounded-md bg-wedly-bg-gray px-1.5 py-0.5 text-wedly-hint font-bold text-wedly-t2">{children}</span>;
}

export const isSolved = (solution: string) => {
  const text = solution.trim();
  return text !== "" && !text.startsWith(UNSOLVED_PREFIX);
};

/** 사례 한 건 — 결과 칩 · 곁말 · 막힌 점 · 푼 방법 · 아래 자리. `id` 를 주면 초점을 받을 수 있다. */
export function CaseRow({ id, item, extra, children }: { id?: string; item: CaseView; extra?: ReactNode; children?: ReactNode }) {
  return (
    <li id={id} tabIndex={id ? -1 : undefined} className={`flex min-w-0 flex-col gap-2 focus-visible:rounded-wedly-input ${FOCUS}`}>
      <div className="flex flex-wrap items-center gap-2">
        <ResultChip result={item.result} />
        {extra}
      </div>
      <dl className={KV}>
        {item.blocker && (
          <>
            <dt className={HINT}>{COPY.blocker}</dt>
            <dd className="min-w-0 font-semibold">{item.blocker}</dd>
          </>
        )}
        <dt className={HINT}>{COPY.solution}</dt>
        <dd className="min-w-0">{item.solution.trim() || COPY.unsolved}</dd>
      </dl>
      {children}
    </li>
  );
}

export function StuckRow({ label, detail, solution }: { label: string; detail?: string; solution?: string }) {
  return (
    <li className="grid grid-cols-[36px_minmax(0,1fr)] items-start gap-3">
      <Tile icon="warn" tone="gold" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p>
          <span className="font-semibold">{label}</span>
          {detail && <span className={SUB}>{` · ${detail}`}</span>}
        </p>
        {solution && (
          <p className={SUB}>
            {COPY.solvedPrefix}
            {solution}
          </p>
        )}
      </div>
    </li>
  );
}

/** 「12/22」 — 한국 시각. `YYYY-MM-DD` 와 ISO 시각을 모두 받는다. */
export function kstDay(value: string): string {
  const at = new Date(Date.parse(value) + 9 * 60 * 60 * 1000);
  return Number.isNaN(at.getTime()) ? "" : `${at.getUTCMonth() + 1}/${at.getUTCDate()}`;
}
