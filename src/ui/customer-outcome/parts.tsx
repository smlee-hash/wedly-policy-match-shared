/**
 * 고객사 성과·환불 판단 화면(NO.722)이 같이 쓰는 작은 조각 — 표준 딱지·날짜 줄임·성공보수 청구 상태·입력/버튼 스타일.
 */
import type { ReactNode } from "react";
import { Badge } from "../Badge";
import { keepNumbers } from "../keep-numbers";
import { formatWon, type ChipTone, type Judgment, type LineStatus } from "../../customer-outcome/judgment";
import type { FeeClaim, FeeInvoice } from "../../customer-outcome/types";

export { JUDGMENT_TONE, type ChipTone } from "../../customer-outcome/judgment";

const BADGE_VARIANT: Record<ChipTone, "red" | "yellow" | "default" | "blue" | "purple"> = {
  red: "red",
  warn: "yellow",
  gray: "default",
  blue: "blue",
  purple: "purple",
};

/** WEDLY 표준 「흰 칩 + 색 점」 배지. default(gray) 는 뜻 없는 회색 점 없이 깔끔한 흰 알약으로 표시한다. */
export function Chip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return (
    <Badge variant={BADGE_VARIANT[tone]} className="whitespace-nowrap">
      {children}
    </Badge>
  );
}

/** 판단 근거 칸 — 판단이 구한 짧은 칩(최대 4개, 넘치면 다음 줄로). 표와 옆 창이 같은 칩을 쓴다(NO.918). */
export function JudgmentChips({ judgment }: { judgment: Judgment }) {
  return (
    <div className="flex flex-wrap gap-1" data-testid="judgment-chips">
      {judgment.chips.map((c, i) => (
        <Chip key={`${c.label}-${i}`} tone={c.tone}>
          {c.label}
        </Chip>
      ))}
    </div>
  );
}

/**
 * 세부 내용 칸 — 한 줄에 사실 하나. 표와 옆 창이 같은 줄을 쓴다(NO.918).
 * 표(clamp)에서는 긴 메모 줄(최대 2,000자)이 줄 높이를 끝없이 늘리지 않게 3줄까지만 보이고, 전체는 마우스를 올리면 뜬다. 옆 창은 자르지 않는다.
 */
export function JudgmentDetails({ judgment, clamp = false }: { judgment: Judgment; clamp?: boolean }) {
  return (
    <ul className="space-y-0.5 break-keep" data-testid="judgment-details">
      {judgment.details.map((line, i) =>
        clamp ? (
          <li key={i} className="line-clamp-3" title={line}>
            {keepNumbers(line)}
          </li>
        ) : (
          <li key={i}>{keepNumbers(line)}</li>
        ),
      )}
    </ul>
  );
}

export const LINE_STATUS_TONE: Record<LineStatus, ChipTone> = {
  counted: "blue",
  "fee-only": "gray",
  review: "warn",
  "not-received": "gray",
  "no-amount-kind": "gray",
  "outside-edition": "gray",
  "outside-year": "gray",
};

/** 2026-09-01 → 9/1 */
export function md(date: string | null | undefined): string {
  if (!date) return "";
  const [, m, d] = date.split("-");
  return `${Number(m)}/${Number(d)}`;
}

const SEOUL_MINUTE = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** ISO 시각 → 서울 시간 「2026-12-03 14:05」. 읽을 수 없으면 「—」. */
export function formatSeoulMinute(iso: string | null | undefined): string {
  const ms = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(ms) ? "—" : SEOUL_MINUTE.format(ms);
}

/** 성과 기록 없음 알림 줄 — 「계산서 165만원 · 11/16」(여러 건이면 건수·합계·가장 늦은 작성일). */
export function invoiceSummaryText(invoices: FeeInvoice[]): string {
  const total = invoices.reduce((s, i) => s + i.totalAmount, 0);
  const latest = invoices.reduce((d, i) => (i.reportingDate > d ? i.reportingDate : d), "");
  return `계산서 ${invoices.length > 1 ? `${invoices.length}건 ` : ""}${formatWon(total)} · ${md(latest)}`;
}

export function sumClaims(claims: FeeClaim[]): { claimed: number; paid: number } {
  return {
    claimed: claims.reduce((s, c) => s + (c.amount ?? 0), 0),
    paid: claims.reduce((s, c) => s + (c.paidAmount ?? 0), 0),
  };
}

/**
 * 계산한 성공보수 대비 청구·받음 상태. 성공보수가 0이면 null. extraPaid 는 정산정보(고용지원금·정책자금) 수금 완료분.
 * 환불이 끝난 계약(refundDone)은 청구할 일이 없으므로 「청구 전」을 보이지 않는다 — 이미 청구·수금한 기록은 그대로 보인다.
 */
export function feeState(
  successFee: number,
  claims: FeeClaim[],
  extraPaid = 0,
  refundDone = false,
): { tone: ChipTone; label: string } | null {
  if (!successFee) return null;
  const { claimed, paid } = sumClaims(claims);
  if (paid + extraPaid >= successFee) return { tone: "blue", label: "받음" };
  if (claimed > 0 || extraPaid > 0) return { tone: "purple", label: "청구함" };
  return refundDone ? null : { tone: "gray", label: "청구 전" };
}

export const inputClass =
  "h-9 rounded-wedly-input border border-wedly-bd bg-white px-3 text-wedly-sub text-wedly-t1 placeholder:text-wedly-muted transition-colors duration-150 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-wedly-accent";

/** CustomSelect 여는 단추를 옆 입력 칸(inputClass)과 같은 h-9 높이·모서리로 맞춘다. */
export const selectControlClass = "h-9 py-0 pl-3 pr-8 text-wedly-sub rounded-wedly-input";

/**
 * 파트너 화면의 고르기 상자 — 승인 시안대로 입력 칸과 같은 8px 모서리, 올리면 파란 테두리, 키보드 초점 때만 다른 단추와 같은 윤곽선(NO.919).
 * `cn` 은 `rounded-wedly-input` 을 모서리 무리로 몰라 부품 기본 `rounded-xl`(12px)이 남는다. 직원 화면은 지금 모양을 그대로 둔다.
 */
export const partnerSelectControlClass =
  "h-9 py-0 pl-3 pr-8 text-wedly-sub rounded-[var(--radius-wedly-input)] hover:border-wedly-bd-blue focus:ring-0 focus:border-wedly-bd focus:hover:border-wedly-bd-blue focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";

export const buttonClass =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-wedly-btn border border-wedly-bd bg-white px-3.5 text-wedly-sub font-medium text-wedly-t1 shadow-sm transition-[background-color,transform] duration-150 ease-out hover:bg-wedly-bg-gray active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2 disabled:opacity-50";

export const primaryButtonClass =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-wedly-btn bg-wedly-accent px-4 text-wedly-sub font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 ease-out hover:bg-wedly-accent-hover active:bg-wedly-accent-active active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2 disabled:opacity-50";

/** 표준 파란 표 머리 칸 (WEDLY 표 머리 띠 표준: bg-wedly-accent + 흰 글자). */
export const blueThClass = "whitespace-nowrap px-3 py-2.5 text-left font-semibold text-white";

/** 표준 표 본문 칸. */
export const bodyTdClass = "border-b border-wedly-bd/60 px-3 py-2.5 align-top text-wedly-sub text-wedly-t1";
