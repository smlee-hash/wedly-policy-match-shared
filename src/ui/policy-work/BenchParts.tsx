"use client";

// 작업판 두 판(정책 한 건 · 고객 할 일)이 함께 쓰는 머리 · 앞뒤 이동 · 맨 아래 단추 줄.
// 어느 줄을 열어도 단추가 같은 자리에 있어야 하므로 판마다 따로 만들지 않는다.
import { type ReactNode, useId } from "react";
import { ChevronLeft } from "lucide-react";
import { IoBusiness, IoCall } from "react-icons/io5";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { WorkCompany } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass } from "../policy-deadline/classes";
import { phoneText, telHref } from "../policy-deadline/guide-view";
import type { BenchProps, WorkMain, WorkView } from "./screen-types";
import { DueChip } from "./WorkBits";
import { longDay } from "./work-format";

/** 구역 앞의 아이콘 타일. */
export function IconTile({ children }: { children: ReactNode }) {
  return <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-wedly-accent text-white">{children}</span>;
}

/** 「해야 할 일」 머리 줄. 화면에는 까닭과 기한이 먼저, 읽어 주는 순서는 제목이 먼저다. `due` 가 없으면 제목만 남는다. */
export function TodoHead({ due, today, children }: { due: { why: string; dueOn: string } | null; today: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col border-y border-wedly-bd px-4">
      <span className="py-2.5 text-wedly-sub font-semibold text-wedly-t1">해야 할 일</span>
      {due && (
        <span className="order-first flex items-center gap-2 pt-2.5">
          <span className="min-w-0 flex-1 break-keep text-wedly-sub text-wedly-t2">{due.why}</span>
          <DueChip dueOn={due.dueOn} today={today} />
          {children}
        </span>
      )}
    </div>
  );
}

/** 맨 위 한 줄: 돌아가기 + 「이전 · N / M번째 · 다음」. 둘 다 없으면 그리지 않는다. */
export function BenchTop({ back, nav, wide }: Pick<BenchProps, "back" | "nav"> & { wide: boolean }) {
  const showBack = back !== null && (back.always || !wide);
  const showNav = nav !== null && nav.total > 1;
  if (!showBack && !showNav) return null;
  return (
    // 돌아가기가 없는 넓은 화면에서는 앞뒤 이동이 왼쪽에 선다.
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 max-[861px]:pb-3">
      {showBack && (
        <button type="button" onClick={back.run} className={buttonClass("secondary", "sm", TOUCH)}>
          <ChevronLeft aria-hidden className="size-4" />
          {back.label}
        </button>
      )}
      {showNav && (
        <span className="flex items-center gap-2">
          <button type="button" disabled={!nav.prev} onClick={() => nav.prev?.()} className={buttonClass("secondary", "sm", TOUCH)}>
            이전
          </button>
          <span className="text-wedly-sub tabular-nums text-wedly-t2">
            {nav.at + 1} / {nav.total}번째
          </span>
          <button type="button" disabled={!nav.next} onClick={() => nav.next?.()} className={buttonClass("secondary", "sm", TOUCH)}>
            다음
          </button>
        </span>
      )}
    </div>
  );
}

/** 고객사 머리. `children` 은 이름 아래에 덧붙는 줄(좁은 화면의 정책 이름과 기한). */
export function CompanyHead({ company, openCompany, children }: { company: WorkCompany; openCompany: WorkView["openCompany"]; children?: ReactNode }) {
  const facts = [
    company.region,
    company.industry,
    company.lastContactOn
      ? `마지막 연락 ${longDay(company.lastContactOn)}${company.lastContactCalled ? " 통화" : ""}`
      : "마지막 연락 아직 없음",
    company.owner ? `담당 ${company.owner}` : "담당 아직 없음",
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 p-4">
      <div className="flex min-w-0 items-start gap-3">
        <IconTile>
          <IoBusiness className="size-5" />
        </IconTile>
        <div className="min-w-0">
          <h2 className="break-keep text-wedly-section font-semibold text-wedly-t1">{company.companyName}</h2>
          <p className="break-keep text-wedly-sub text-wedly-t2">{facts.join(" · ")}</p>
          {children}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {openCompany && (
          <button type="button" onClick={() => openCompany(company)} className={buttonClass("secondary", "sm", TOUCH)}>
            고객사 상세
          </button>
        )}
        {company.phone && (
          <a href={telHref(company.phone)} title={phoneText(company.phone)} aria-label={`${company.companyName} 전화 걸기 ${phoneText(company.phone)}`} className={buttonClass("secondary", "sm", TOUCH)}>
            <IoCall aria-hidden className="size-4" />
            전화
          </a>
        )}
      </div>
    </div>
  );
}

/**
 * 맨 아래 단추 줄 — 파란 단추는 늘 하나다.
 * 아직 못 누르는 단추는 회색으로 두고 까닭을 옆에 적는다. 눌러도 되돌아오는 말이 있어야 하므로 `disabled` 가 아니라 `aria-disabled` 로 둔다.
 */
export function BenchFoot({
  main,
  hint,
  count,
  delay,
  extra,
  onBlocked,
}: {
  main: WorkMain | null;
  /** 단추 옆 한 줄. 못 누르는 까닭이 있으면 그것이 먼저다. */
  hint?: string | null;
  /** 「오늘 N건 중 N건 끝냄」. */
  count?: { saved: number; total: number } | null;
  delay?: { open: boolean; toggle: () => void } | null;
  /** 「미루기」 옆 흰 단추. */
  extra?: { label: string; busy: boolean; run: () => void } | null;
  /** 아직 못 누르는 파란 단추를 눌렀을 때. */
  onBlocked?: () => void;
}) {
  const id = useId();
  if (!main && !delay && !count?.total) return null;
  const say = (main && !main.on && main.why) || hint || null;
  return (
    <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 rounded-b-wedly-card border-t border-wedly-bg-gray bg-white p-4">
      {!!count?.total && (
        <span className="mr-auto text-wedly-sub tabular-nums text-wedly-t2">
          오늘 {count.total}건 중 {count.saved}건 끝냄
        </span>
      )}
      {delay && (
        <button type="button" aria-expanded={delay.open} onClick={delay.toggle} className={buttonClass("secondary", "sm", cn("min-h-9 px-4", TOUCH))}>
          미루기
        </button>
      )}
      {extra && (
        <button type="button" disabled={extra.busy} onClick={extra.run} className={buttonClass("secondary", "sm", cn("min-h-9 px-4", TOUCH))}>
          {extra.label}
        </button>
      )}
      {say && (
        <span id={id} className="break-keep text-wedly-hint text-wedly-muted max-[861px]:basis-full">
          {say}
        </span>
      )}
      {main && (
        <button
          type="button"
          disabled={main.busy}
          aria-disabled={!main.on || undefined}
          aria-describedby={say ? id : undefined}
          onClick={() => (main.on ? main.run() : onBlocked?.())}
          className={buttonClass(main.quiet ? "secondary" : "primary", "sm", cn("min-h-9 px-4", TOUCH, !main.quiet && "max-[861px]:min-h-12 max-[861px]:basis-full", !main.on && "cursor-not-allowed border border-wedly-bd bg-wedly-bg-gray text-wedly-t2 hover:bg-wedly-bg-gray active:bg-wedly-bg-gray"))}
        >
          {main.busy ? "저장하는 중" : main.label}
        </button>
      )}
    </div>
  );
}
