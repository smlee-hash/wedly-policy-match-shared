// 승인된 시안의 공용 조각. 통합 C의 공용 부품이 오면 이 파일만 그쪽으로 바꿔 잇는다 — 다른 파일은 여기서만 가져온다.
import type { ReactNode } from "react";
import { RiCheckLine, RiFolderReceivedLine, RiPhoneLine, RiQuestionAnswerLine, RiSendPlaneLine, RiUserUnfollowLine, RiWallet3Line } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Chip } from "@wedly/ui-shared/design/chip";
import { cx } from "@wedly/ui-shared/design/cx";
import { daysLeft, leftText } from "./guide-format";
import type { Day, WorkKind } from "./guide-types";

export type Icon = typeof RiPhoneLine;
export const FOCUS = "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus-ring";

export const KIND_ORDER: readonly WorkKind[] = ["quiet", "meet", "talk", "docs", "apply", "money"];
export const KIND_LOOK: Record<WorkKind, { name: string; icon: Icon; tile: string }> = {
  quiet: { name: "연락 끊긴 고객", icon: RiUserUnfollowLine, tile: "bg-status-rose-background text-status-rose-text" },
  meet: { name: "인터뷰·피드백", icon: RiQuestionAnswerLine, tile: "bg-status-purple-background text-status-purple-text" },
  talk: { name: "고객 연락", icon: RiPhoneLine, tile: "bg-status-blue-background text-status-blue-text" },
  docs: { name: "서류 받기", icon: RiFolderReceivedLine, tile: "bg-status-orange-background text-status-orange-text" },
  apply: { name: "정책 신청", icon: RiSendPlaneLine, tile: "bg-status-cyan-background text-status-cyan-text" },
  money: { name: "심사·입금", icon: RiWallet3Line, tile: "bg-status-lime-background text-status-lime-text" },
};

export function KindTile({ kind }: { kind: WorkKind }) {
  const { icon: Icon, tile } = KIND_LOOK[kind];
  return (
    <span aria-hidden className={cx("flex size-8 shrink-0 items-center justify-center rounded-full", tile)}>
      <Icon className="size-[18px]" />
    </span>
  );
}

export function Sheet({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("min-w-0 rounded-2lg bg-background-inner-default p-4", className)}>{children}</div>;
}

/** 구역 하나. 옅은 바탕 위에 흰 칸을 얹는다. `flat` 이면 흰 칸 없이 그대로 둔다. */
export function Panel({ title, note, right, children, label, flat }: { title?: string; note?: string; right?: ReactNode; children: ReactNode; label?: string; flat?: boolean }) {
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

const STAGES = ["담당 배정", "기업상태표 인터뷰", "AI·강사 피드백", "정책 안내", "서류·신청", "심사", "입금·성공보수"];
/** 고객이 지금 있는 단계 일곱 칸. `now` 는 1~7. */
export function Stages({ now }: { now: number }) {
  return (
    <div>
      <p className="text-body-medium text-text-primary sm:hidden">
        {STAGES[now - 1]} <span className="ml-1 text-body-2-regular tabular-nums text-text-secondary">{`${now}/${STAGES.length}단계`}</span>
      </p>
      <ol aria-label="고객이 지금 있는 단계" className="mt-2 grid grid-cols-7 gap-1.5 sm:mt-0">
        {STAGES.map((name, i) => {
          const at = i + 1;
          return (
            <li key={name} aria-current={at === now ? "step" : undefined} className="min-w-0">
              <span aria-hidden className={cx("block h-1.5 rounded-full", at < now ? "bg-accent-300" : at === now ? "bg-accent-500" : "bg-background-tertiary-default")} />
              <span className={cx("mt-2 hidden items-start gap-1 break-keep sm:flex", at === now ? "text-body-2-semibold text-accent-600" : at < now ? "text-body-2-regular text-text-secondary" : "text-body-2-regular text-text-tertiary")}>
                {at < now && <RiCheckLine role="img" aria-label="끝남" className="mt-0.5 size-3.5 shrink-0" />}
                {name}
              </span>
            </li>
          );
        })}
      </ol>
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
      {n && <span className="mr-1.5 tabular-nums text-accent-600">{n}.</span>}
      {children}
    </h3>
  );
}

/** 끝내는 단추 줄. 누를 수 없을 때는 까닭을 옆에 적는다. */
export function Save({ label, why, onClick, busy, children }: { label: string; why?: string; onClick: () => void; busy?: boolean; children?: ReactNode }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-separator-border pt-4">
      <Button disabled={busy || Boolean(why)} onClick={onClick} className="h-10 px-4 max-sm:w-full">
        {label}
      </Button>
      {children}
      {why && <p className="break-keep text-body-2-regular text-text-secondary">{why}</p>}
    </div>
  );
}

/** 마감까지 남은 날. 3일 안은 빨강, 10일 안은 노랑. */
export function CloseChip({ day, today }: { day: Day; today: Day }) {
  const n = daysLeft(day, today);
  return (
    <Chip variant="caption" color={n <= 3 ? "rose" : n <= 10 ? "yellow" : "neutral"} className="shrink-0 tabular-nums">
      {leftText(day, today)}
    </Chip>
  );
}

export function Empty({ icon: Icon, title, text }: { icon: Icon; title: string; text: string }) {
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-2lg bg-background-tertiary-default text-accent-600">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="break-keep text-body-semibold text-text-primary">{title}</p>
        <p className="mt-0.5 break-keep text-body-regular text-text-secondary">{text}</p>
      </div>
    </div>
  );
}
