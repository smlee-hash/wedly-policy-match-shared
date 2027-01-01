"use client";

// 다섯 탭이 함께 쓰는 모양 — 구역, 흰 칸, 일 종류 그림, 고객 단계, 마감 꼬리표, 빈 상태, 번호, 끝내기 줄.
import type { ComponentType, ReactNode } from "react";
import {
  RiCheckLine,
  RiFolderReceivedLine,
  RiPhoneLine,
  RiQuestionAnswerLine,
  RiSendPlaneLine,
  RiUserUnfollowLine,
  RiWallet3Line,
} from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Chip } from "@wedly/ui-shared/design/chip";
import { cx } from "@wedly/ui-shared/design/cx";
import { isValidDate } from "../../../customer-outcome/judgment";
import { closeTone, leftText, STAGES } from "./kit-text";
import type { JobKind } from "./kit-types";

export type KitIcon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

/** 누르는 줄과 칸의 초점 테두리. */
export const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus-ring";
/** 끝내기 단추. 좁은 화면에서는 폭 전체다. */
export const WIDE_BUTTON = "h-10 px-4 max-sm:w-full";
/** 칸 안의 보통 단추. 좁은 화면에서는 손가락으로 누를 만큼 높고 폭 전체다. */
export const SIDE_BUTTON = "max-sm:h-10 max-sm:w-full";
/** 고르는 카드의 긴 글을 자르지 않고 줄을 바꿔 모두 보인다. 카드를 감싸는 칸에 붙인다. */
export const WHOLE_TEXT = "[&_.truncate]:overflow-visible [&_.truncate]:text-clip [&_.truncate]:whitespace-normal [&_.truncate]:break-keep";

export const KIND_LOOK: Record<JobKind, { icon: KitIcon; tile: string }> = {
  quiet: { icon: RiUserUnfollowLine, tile: "bg-status-rose-background text-status-rose-text" },
  meet: { icon: RiQuestionAnswerLine, tile: "bg-status-purple-background text-status-purple-text" },
  talk: { icon: RiPhoneLine, tile: "bg-status-blue-background text-status-blue-text" },
  docs: { icon: RiFolderReceivedLine, tile: "bg-status-orange-background text-status-orange-text" },
  apply: { icon: RiSendPlaneLine, tile: "bg-status-cyan-background text-status-cyan-text" },
  money: { icon: RiWallet3Line, tile: "bg-status-lime-background text-status-lime-text" },
};

/** 일 종류 그림. 목록에서는 작은 원, 카드 머리에서는 큰 둥근 사각이다. */
export function KindTile({ kind, big }: { kind: JobKind; big?: boolean }) {
  const { icon: Icon, tile } = KIND_LOOK[kind];
  return (
    <span aria-hidden className={cx("flex shrink-0 items-center justify-center", big ? "size-10 rounded-2lg" : "size-8 rounded-full", tile)}>
      <Icon className={big ? "size-5" : "size-[18px]"} />
    </span>
  );
}

/** 구역 안의 흰 칸. */
export function Sheet({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("min-w-0 rounded-2lg bg-background-inner-default p-4", className)}>{children}</div>;
}

export interface PanelProps {
  title?: string;
  note?: string;
  /** 제목 줄 오른쪽 끝. */
  right?: ReactNode;
  children: ReactNode;
  /** 화면 낭독 이름. 없으면 제목을 쓴다. */
  label?: string;
  /** 흰 칸을 스스로 깔지 않는다. 안에 `Sheet` 를 여러 장 둘 때 쓴다. */
  flat?: boolean;
}

/** 구역 하나. 옅은 바탕 위에 흰 칸을 얹는다. */
export function Panel({ title, note, right, children, label, flat }: PanelProps) {
  return (
    <section aria-label={label ?? title} className="flex min-w-0 flex-col gap-2.5 rounded-2-5xl border border-border-card bg-background-secondary-default p-2.5">
      {title && (
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-3 gap-y-1 px-1.5 pt-1.5">
          <div className="min-w-0">
            <h3 className="text-headline-semibold text-text-primary">{title}</h3>
            {note && <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">{note}</p>}
          </div>
          {right}
        </div>
      )}
      {flat ? children : <Sheet>{children}</Sheet>}
    </section>
  );
}

const barColor = (at: number, now: number): string => {
  if (at === now) return "bg-accent-500";
  return at < now ? "bg-accent-300" : "bg-background-tertiary-default";
};
const stageColor = (at: number, now: number): string => {
  if (at === now) return "text-body-2-semibold text-accent-600";
  return at < now ? "text-body-2-regular text-text-secondary" : "text-body-2-regular text-text-tertiary";
};

/** 고객이 지금 있는 단계 일곱 칸. `now` 는 1부터 7까지다. */
export function Stages({ now }: { now: number }) {
  const at = Math.min(Math.max(now, 1), STAGES.length) - 1;
  return (
    <div>
      <p className="text-body-medium text-text-primary sm:hidden">
        {STAGES[at]}{" "}
        <span className="ml-1 text-body-2-regular tabular-nums text-text-secondary">
          {at + 1}/{STAGES.length}단계
        </span>
      </p>
      <ol aria-label="고객이 지금 있는 단계" className="mt-2 grid grid-cols-7 gap-1.5 sm:mt-0">
        {STAGES.map((name, i) => (
          <li key={name} aria-current={i === at ? "step" : undefined} className="min-w-0">
            <span aria-hidden className={cx("block h-1.5 rounded-full", barColor(i, at))} />
            <span className={cx("mt-2 hidden items-start gap-1 break-keep sm:flex", stageColor(i, at))}>
              {i < at && <RiCheckLine role="img" aria-label="끝남" className="mt-0.5 size-3.5 shrink-0" />}
              {name}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 길이를 모르는 이름이 든 이름표. 좁은 칸에서는 줄을 바꿔 카드 밖으로 나가지 않는다. */
export const LONG_CHIP = "max-w-full justify-start whitespace-normal break-keep [overflow-wrap:anywhere] text-left";

/** 신청 마감까지 남은 날. 마감 날짜가 없으면 그리지 않는다. */
export function CloseChip({ day, today }: { day: string | null; today: string }) {
  if (!isValidDate(day)) return null;
  return (
    <Chip variant="caption" color={closeTone(day, today)} className="shrink-0 tabular-nums">
      {leftText(day, today)}
    </Chip>
  );
}

/** 빈 상태. 왜 비었는지와 다음에 무슨 일이 생기는지를 함께 적는다. */
export function Empty({ icon: Icon, title, text, children }: { icon: KitIcon; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-2lg bg-background-tertiary-default text-accent-600">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="break-keep text-body-semibold text-text-primary">{title}</p>
        <p className="mt-0.5 break-keep text-body-regular text-text-secondary">{text}</p>
        {children}
      </div>
    </div>
  );
}

/** 할 일 번호. 그림 속 번호와 같은 모양이다. */
export function Mark({ n }: { n: number }) {
  return (
    <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-500 text-caption-1-semibold tabular-nums text-text-white">
      {n}
    </span>
  );
}

/** 구역 제목. 차례대로 할 때는 앞에 번호를 단다. */
export function Lead({ n, children }: { n?: number; children: ReactNode }) {
  return (
    <h3 className="break-keep text-headline-semibold text-text-primary">
      {n !== undefined && <span className="mr-1.5 tabular-nums text-accent-600">{n}.</span>}
      {children}
    </h3>
  );
}

export interface SaveProps {
  label: string;
  /** 누를 수 없는 까닭. 있으면 단추가 잠기고 옆에 적힌다. */
  why?: string;
  onClick: () => void;
  /** 저장하는 중. 두 번 눌리지 않게 잠근다. */
  busy?: boolean;
  /** 끝내기 단추 옆에 두는 다른 단추. */
  children?: ReactNode;
}

/** 끝내는 단추 줄. */
export function Save({ label, why, onClick, busy, children }: SaveProps) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-separator-border pt-4">
      <Button disabled={Boolean(why) || busy} aria-busy={busy || undefined} onClick={onClick} className={WIDE_BUTTON}>
        {busy ? "저장하는 중" : label}
      </Button>
      {children}
      {why && <p className="break-keep text-body-2-regular text-text-secondary">{why}</p>}
    </div>
  );
}
