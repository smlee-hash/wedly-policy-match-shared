"use client";

// 정책별 고객사 화면의 작은 부품 — 마감 딱지·종류 표시·종류 단추·지원 형태 딱지와 단추·구간 단추·조건 칸·「업무 현황에 추가」 칸·알림.
import { Phone } from "lucide-react";
import { Toast } from "@wedly/ui-shared/ui";
import { plainCheckText } from "../../engine/plain-check";
import { SUPPORT_TYPES, SUPPORT_TYPE_LABEL, type SupportType } from "../../engine/support-type";
import { Badge } from "../Badge";
import { buttonClass } from "./classes";
import { phoneText, telHref } from "./guide-view";
import {
  dDayLabel,
  dDayTone,
  kindLabel,
  kindTone,
  needsSourceCheck,
  specificToCheck,
  UNSTRUCTURED_LABEL,
  type DDayTone,
  type KindTone,
} from "./deadline-view";

/** 누르면 바로 거는 대표 전화. 번호를 모르면 그리지 않는다. */
export function PhoneLink({ name, phone, className = "" }: { name: string; phone: string | null | undefined; className?: string }) {
  if (!phone) return null;
  return (
    <a
      href={telHref(phone)}
      aria-label={`${name} 전화 걸기 ${phoneText(phone)}`}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm tabular-nums text-wedly-accent-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH} ${className}`}
    >
      <Phone aria-hidden className="h-3.5 w-3.5 shrink-0" />
      {phoneText(phone)}
    </a>
  );
}

const DDAY_CLASS: Record<DDayTone, string> = {
  today: "bg-wedly-bg-red text-wedly-red-ink",
  soon: "bg-wedly-bg-yellow text-wedly-t1",
  later: "bg-wedly-bg-gray text-wedly-navy",
  always: "bg-wedly-bg-purple text-wedly-purple-ink",
};

export function DDayBadge({ dDay }: { dDay: number | null }) {
  return (
    <span className={`inline-block w-14 shrink-0 rounded-md py-0.5 text-center text-wedly-sub font-bold tabular-nums ${DDAY_CLASS[dDayTone(dDay)]}`}>
      {dDayLabel(dDay)}
    </span>
  );
}

/** 표 안의 작은 단추 — 넓은 화면은 28px, 손가락으로 누르는 좁은 화면은 40px. */
export const TOUCH = "max-[861px]:min-h-10";

const KIND_BADGE: Record<KindTone, Parameters<typeof Badge>[0]["variant"]> = { fund: "purple", grant: "green", other: "default" };

/** 종류 딱지 — 지원 형태 딱지와 같은 알약 모양이다(한 칸에 두 모양이 섞이지 않게). */
export function KindChip({ category, count }: { category: string; count?: number }) {
  return (
    <Badge variant={KIND_BADGE[kindTone(category)]} className="whitespace-nowrap">
      {kindLabel(category)}
      {count !== undefined && <b className="font-bold tabular-nums">{count}</b>}
    </Badge>
  );
}

// 자부담 없는 현금 지원만 바탕색을 깐다 — 먼저 안내할 것이라 한눈에 갈려야 하되, 같은 딱지가 줄마다 이어져도 무겁지 않게 연한 색을 쓴다.
const CASH_FREE_CLASS = "border-wedly-bd-green bg-wedly-bg-green text-wedly-green-ink";
const SUPPORT_BADGE: Record<SupportType, Pick<Parameters<typeof Badge>[0], "variant" | "strength">> = {
  cashFree: { variant: "green", strength: "soft" },
  cashShared: { variant: "blue", strength: "soft" },
  unknown: { variant: "yellow", strength: "soft" },
  nonCash: { variant: "default", strength: "soft" },
};

/** 무상지원금 지원 형태 딱지 — 무상지원금이 아니면(null) 아무것도 그리지 않는다. */
export function SupportBadge({ type }: { type: SupportType | null | undefined }) {
  if (!type) return null;
  return (
    <Badge {...SUPPORT_BADGE[type]} className={`break-keep ${type === "cashFree" ? CASH_FREE_CLASS : ""}`}>
      {SUPPORT_TYPE_LABEL[type]}
    </Badge>
  );
}

/** 지원 형태 나누기 단추 — 전체와 네 가지. 빈 글자 = 전체. */
export function SupportFilter({ value, onChange }: { value: SupportType | ""; onChange: (value: SupportType | "") => void }) {
  const items: { value: SupportType | ""; label: string }[] = [
    { value: "", label: "전체" },
    ...SUPPORT_TYPES.map((type) => ({ value: type, label: SUPPORT_TYPE_LABEL[type] })),
  ];
  return (
    <span className="inline-flex flex-wrap gap-1.5" role="group" aria-label="지원 형태">
      {items.map((item) => {
        const on = value === item.value;
        return (
          <button
            key={item.value || "all"}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(item.value)}
            className={`rounded-full border px-3 py-1 text-wedly-sub focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${on ? "border-wedly-accent bg-wedly-bg-blue text-wedly-accent-ink font-semibold" : "border-wedly-bd bg-white text-wedly-t2 hover:bg-wedly-bg-gray"}`}
          >
            {item.label}
          </button>
        );
      })}
    </span>
  );
}

/** 구간 단추 — 하나만 고른다. 잠긴 칸은 title 로 까닭을 보인다. */
export function Seg<T extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  /** count 는 그 칸을 골랐을 때 나올 줄 수 — 셀 수 없으면 비운다. */
  options: { value: T; label: string; disabledReason?: string; count?: number }[];
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-wedly-hint text-wedly-muted">{label}</span>
      <span className="inline-flex overflow-hidden rounded-lg border border-wedly-bd" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={value === o.value}
            disabled={!!o.disabledReason}
            title={o.disabledReason}
            onClick={() => onChange(o.value)}
            className={`inline-flex items-center justify-center gap-1 whitespace-nowrap border-r border-wedly-bd px-2.5 py-1 text-wedly-sub max-[861px]:min-h-10 max-[861px]:flex-col max-[861px]:gap-0 last:border-r-0 disabled:cursor-default disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent ${value === o.value ? "bg-wedly-bg-blue font-bold text-wedly-accent-ink" : "bg-white text-wedly-t2"}`}
          >
            {o.label}{" "}
            {o.count !== undefined && <span className="tabular-nums">{o.count.toLocaleString("ko-KR")}</span>}
          </button>
        ))}
      </span>
    </span>
  );
}

/**
 * 확인할 조건 칸 — 업체마다 다른 조건만 노랑 조각으로 + 「채울 칸: …」. 없으면 비워 둔다.
 * 「공고 원문 확인(조건 정리 전)」 같은 공고 전체 문구는 칸에 되풀이하지 않는다 —
 * unstructuredChip 이면 짧은 「AI가 다시 읽는 중」 조각만(연락 예정 업체), 아니면 표 위 한 줄이 알린다(정책별 고객사).
 */
export function CheckCell({ toCheck, gaps, unstructuredChip = false }: { toCheck: string[]; gaps: string[]; unstructuredChip?: boolean }) {
  const items = specificToCheck(toCheck);
  const unstructured = unstructuredChip && needsSourceCheck(toCheck);
  if (!items.length && !gaps.length && !unstructured) return null;
  return (
    <>
      {(items.length > 0 || unstructured) && (
        <span className="flex flex-wrap gap-1">
          {unstructured && (
            <span title="AI가 자격 조건을 아직 다 읽지 못한 정책입니다. 다 읽으면 맞는지 바로 보입니다." className="break-keep rounded bg-wedly-bg-gray px-1.5 text-wedly-hint text-wedly-t2">
              {UNSTRUCTURED_LABEL}
            </span>
          )}
          {items.map((label) => (
            <span key={label} className="break-keep rounded bg-wedly-bg-yellow px-1.5 text-wedly-hint text-wedly-t1">{plainCheckText(label)}</span>
          ))}
        </span>
      )}
      {gaps.length > 0 && (
        <span className={`block text-wedly-hint text-wedly-red-ink ${items.length || unstructured ? "mt-1" : ""}`}>
          채울 칸: <b className="font-bold">{gaps.join(" · ")}</b>
        </span>
      )}
    </>
  );
}

// 할 일 이름은 서버 PROGRESS_TODO(「신청 마감」)와 같은 글자다. 자격 확인·서류 준비는 공고 자료가 있을 때만 생긴다.
export const PROGRESS_HINT = "「업무 현황에 추가」를 누르면 그 고객사의 업무 현황에 이 정책과 할 일(서류 준비·신청 마감, 남은 조건이 있으면 자격 확인)이 생깁니다";

/**
 * 「업무 현황에 추가」 단추, 이미 넣었으면 「업무 현황에 있음」.
 * `canProgress` 를 끄면(업무 현황을 만들 권한이 없는 사람) 단추 자리를 비운다 — 「업무 현황에 있음」은 그대로 보인다.
 */
export function ProgressCell({
  inProgress,
  busy,
  canProgress = true,
  onProgress,
}: {
  inProgress: boolean;
  busy: boolean;
  canProgress?: boolean;
  onProgress: () => void;
}) {
  if (inProgress) {
    return <span className="inline-flex items-center whitespace-nowrap rounded-md bg-wedly-bg-green px-2.5 py-1 text-wedly-hint font-bold text-wedly-green-ink">업무 현황에 있음</span>;
  }
  if (!canProgress) return null;
  return (
    <button type="button" className={buttonClass("secondary", "xs", `border-wedly-bd-blue text-wedly-accent-ink ${TOUCH}`)} disabled={busy} onClick={onProgress}>
      업무 현황에 추가
    </button>
  );
}

/** 펼친 업체 표 마지막 칸(「업무 현황에 추가」) 폭 — 두 탭의 표가 같은 폭을 쓴다. */
export const ACTION_COL = "w-[220px]";

export interface DeadlineNotice {
  tone: "success" | "error";
  text: string;
  /** 둘 다 있으면 「업무 현황 보기」 단추를 붙인다 — 그 업체 상세를 연다(열기는 앱이 정한다). */
  customerKey?: string;
  companyName?: string;
  /** 방금 만들거나 이은 업무(정책 진행) 번호 — 앱이 상세를 그 업무에 맞춰 열 때 쓴다. */
  trackId?: string;
}

/** 알림이 떠 있는 시간 — 「업무 현황 보기」 단추가 있으면 누를 틈을 더 준다. */
export function noticeMs(notice: DeadlineNotice): number {
  return notice.customerKey ? 8000 : 4200;
}

/** 화면 아래 가운데 알림 — 「업무 현황에 추가」 결과·실패. `onOpen` 이 없으면 「업무 현황 보기」는 그리지 않는다. */
export function DeadlineToast({
  notice,
  onOpen,
}: {
  notice: DeadlineNotice | null;
  onOpen?: (customerKey: string, companyName: string, trackId?: string) => void;
}) {
  if (!notice) return null;
  const key = notice.customerKey;
  const name = notice.companyName;
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 w-max max-w-[calc(100%-32px)] -translate-x-1/2">
      <Toast variant="dark" tone={notice.tone}>
        {notice.text}
        {key && name !== undefined && onOpen && (
          <button
            type="button"
            onClick={() => onOpen(key, name, notice.trackId)}
            className="pointer-events-auto ml-3 whitespace-nowrap text-wedly-bg-blue underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            업무 현황 보기
          </button>
        )}
      </Toast>
    </div>
  );
}
