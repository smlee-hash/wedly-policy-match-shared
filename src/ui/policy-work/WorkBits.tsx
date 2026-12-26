"use client";

// 「컨설팅 진행 관리」 탭들이 함께 쓰는 작은 조각 — 목록 줄 · 묶음 머리 · 꼬리표 · 여섯 칸 막대 · 빈 화면.
// 같은 뜻은 같은 모양이어야 하므로 탭마다 따로 만들지 않는다.
import type { ReactNode } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { WorkCase, WorkPolicy } from "../../serve/policy-work/types";
import { WORK_STAGES } from "../../serve/policy-work/stage";
import { Badge } from "../Badge";
import { SUPPORT_TYPE_LABEL } from "../../engine/support-type";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { type BitText, type BitTone, dueText, sinceText, stageLabel, stageText } from "./work-format";

const TAG_TONE: Record<BitTone, string> = {
  blue: "bg-wedly-bg-blue text-wedly-accent-ink",
  green: "bg-wedly-bg-green text-wedly-green-ink",
  red: "bg-wedly-bg-red text-wedly-red-ink",
  yellow: "bg-wedly-bg-yellow text-wedly-gold-ink",
  gray: "bg-wedly-bg-gray text-wedly-t2",
};

/** 상태 한 낱말. `cn` 은 글자 크기 `text-wedly-tablehead` 를 색으로 보고 지우므로 여기서는 쓰지 않는다. */
export function Tag({ tone = "gray", children }: { tone?: BitTone; children: ReactNode }) {
  return (
    <span data-tag={tone} className={`inline-block whitespace-nowrap rounded-md px-2 py-px text-wedly-tablehead font-semibold leading-[18px] ${TAG_TONE[tone]}`}>
      {children}
    </span>
  );
}

/** 여럿 가운데 하나를 고르는 알약 단추. 고른 것만 굵은 파랑이다. */
export const pillClass = (on: boolean): string =>
  `min-h-8 break-keep rounded-full border px-3 text-wedly-sub focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent disabled:cursor-not-allowed disabled:opacity-50 ${TOUCH} ${
    on ? "border-wedly-accent bg-wedly-bg-blue font-semibold text-wedly-accent-ink" : "border-wedly-bd bg-white text-wedly-t1 enabled:hover:bg-wedly-bg-page"
  }`;

/** 날짜 · 건수처럼 줄 오른쪽 끝에 서는 칩. 회색은 점을 그리지 않는다. */
export function Chip({ text, tone }: BitText) {
  return (
    <Badge variant={tone === "gray" ? "default" : tone} className="whitespace-nowrap tabular-nums">
      {text}
    </Badge>
  );
}

export const DueChip = ({ dueOn, today }: { dueOn: string | null; today: string }) => <Chip {...dueText(dueOn, today)} />;

export function StageTag({ item }: { item: WorkCase }) {
  const { text, tone } = stageText(item);
  return <Tag tone={tone}>{text}</Tag>;
}

/** 정책이 어떤 종류인지 — 무상지원금은 지원 형태, 나머지는 분야 이름. */
export function PolicyKindTag({ policy }: { policy: WorkPolicy }) {
  return <Tag>{policy.supportType ? SUPPORT_TYPE_LABEL[policy.supportType] : policy.category}</Tag>;
}

/** 여섯 칸 막대와 「안내 3일째」. 기록 없이 지나온 단계와 해당 없는 단계는 끝난 칸과 다르게 비운다. */
export function StageBar({ item, today }: { item: WorkCase; today: string }) {
  const cell = (no: WorkCase["stage"]): string => {
    const skipped = item.blanks.includes(no) || (item.stoppedAt !== null && no > item.stoppedAt && no < 6);
    if (skipped) return "bg-wedly-bg-gray ring-1 ring-inset ring-wedly-bd";
    if (no < item.stage || item.finished) return "bg-wedly-green";
    return no === item.stage ? "bg-wedly-accent" : "bg-wedly-bd";
  };
  const since = sinceText(item.since, today);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-wedly-tablehead text-wedly-t2">
      <span role="img" aria-label={`여섯 단계 가운데 ${item.stage}번째`} className="inline-flex gap-0.5">
        {WORK_STAGES.map(({ no }) => (
          <span key={no} className={cn("h-1.5 w-3 rounded-wedly-input", cell(no))} />
        ))}
      </span>
      {!item.finished && (
        <span>
          <b className="font-semibold text-wedly-t1">{stageLabel(item.stage)}</b> {since}
        </span>
      )}
      {(item.finished || item.result) && <StageTag item={item} />}
    </span>
  );
}

/** 묶음 머리. `open` 을 주면 접고 펼치는 단추가 된다. */
export function GroupHead({
  name,
  count,
  unit = "건",
  open,
  onToggle,
  level = 1,
}: {
  name: string;
  count?: number;
  unit?: string;
  open?: boolean;
  onToggle?: () => void;
  /** 2 = 묶음 안의 작은 머리. */
  level?: 1 | 2;
}) {
  const look = `flex w-full items-center justify-between gap-2 px-4 text-left font-semibold ${level === 1 ? "text-wedly-sub text-wedly-t1" : "text-wedly-tablehead text-wedly-t2"}`;
  const right = (
    <span className="shrink-0 font-normal tabular-nums text-wedly-t2">
      {count !== undefined && `${count}${unit}`}
      {onToggle && <span className="ml-2 text-wedly-accent-ink">{open ? "접기" : "펼치기"}</span>}
    </span>
  );
  if (!onToggle) {
    const Heading = level === 1 ? "h3" : "h4";
    // 작은 머리는 앞 줄들과 선으로 가르되, 큰 머리 바로 아래에서는 붙는다.
    return (
      <Heading className={`${look} ${level === 1 ? "pb-1.5 pt-3" : "border-t border-wedly-bg-gray pb-1 pt-2.5 [h3+&]:border-t-0 [h3+&]:pt-0.5"}`}>
        {name}
        {right}
      </Heading>
    );
  }
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className={`${look} ${TOUCH} min-h-10 border-t border-wedly-bd py-2 hover:bg-wedly-bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent`}>
      {name}
      {right}
    </button>
  );
}

/** 목록 한 줄: 이름과 꼬리표 | 오른쪽 칩, 그 아래 한 줄 설명, 맨 아래 바로 하는 단추들. */
export function ListRow({
  name,
  sub,
  right,
  children,
  selected,
  onOpen,
  actions,
  label,
}: {
  name: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  selected?: boolean;
  onOpen?: () => void;
  actions?: ReactNode;
  label?: string;
}) {
  const body = (
    <>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <b className="font-semibold text-wedly-t1">{name}</b>
        {sub}
      </span>
      {right && <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">{right}</span>}
      {children && <span className="col-span-2 min-w-0 break-keep text-wedly-sub text-wedly-t1">{children}</span>}
    </>
  );
  const grid = "grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 px-4 py-3 text-left text-wedly-sub";
  return (
    <div className={cn("border-t border-wedly-bg-gray", selected && "bg-wedly-bg-blue shadow-[inset_3px_0_0_var(--wedly-accent)]")}>
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-current={selected ? "true" : undefined}
          aria-label={label}
          className={cn(grid, "min-h-14 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent", !selected && "hover:bg-wedly-bg-page", actions && "pb-1")}
        >
          {body}
        </button>
      ) : (
        <div className={grid}>{body}</div>
      )}
      {actions && <div className="flex flex-wrap gap-2 px-4 pb-3">{actions}</div>}
    </div>
  );
}

/** 줄 안의 작은 단추. 같은 이름이 줄마다 있으므로 누구의 무엇인지 `label` 로 붙인다. */
export function RowButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className={buttonClass("secondary", "sm", TOUCH)}>
      {children}
    </button>
  );
}

/** 빈 화면 · 다 끝낸 화면 — 왜 비었는지 한 줄과 다음에 할 일 하나. */
export function EmptyBox({ title, note, action }: { title: string; note?: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="grid justify-items-center gap-3 px-6 py-12 text-center">
      <p className="break-keep text-wedly-section font-semibold text-wedly-t1">{title}</p>
      {note && <p className="break-keep text-wedly-sub text-wedly-t2">{note}</p>}
      {action && (
        <button type="button" onClick={action.run} className={buttonClass("secondary", "sm", TOUCH)}>
          {action.label}
        </button>
      )}
    </div>
  );
}

/** 왼쪽 목록 | 오른쪽 작업판. 좁은 화면에서는 고른 것이 있을 때 작업판만, 없으면 목록만 보인다. */
export function TwoPane({ wide, opened, left, right, listLabel }: { wide: boolean; opened: boolean; left: ReactNode; right: ReactNode; listLabel: string }) {
  if (!wide) return opened ? <>{right}</> : <section aria-label={listLabel} className={sectionCardClass("none")}>{left}</section>;
  return (
    <div className="grid grid-cols-[320px_minmax(0,1fr)] items-start gap-4 min-[1200px]:grid-cols-[400px_minmax(0,1fr)]">
      <section aria-label={listLabel} className={sectionCardClass("none")}>
        {left}
      </section>
      <div className="min-w-0">{right}</div>
    </div>
  );
}
