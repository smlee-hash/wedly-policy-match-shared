"use client";

// 「오늘 할 일」 목록의 줄 — 할 일 · 끝낸 일 · 답을 기다리는 팀채팅방, 그리고 맨 위 「지금 할 일 하나」.
import type { ReactNode } from "react";
import { ProgressBar } from "@wedly/ui-shared/ui";
import type { DutyDone, DutyLine } from "../../../serve/policy-work/duty";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { buttonClass } from "../../policy-deadline/classes";
import { telHref } from "../../policy-deadline/guide-view";
import { CONTACT_LABEL, sayText } from "../duty-say";
import { dutyNames, dutyText } from "../duty-text";
import type { WaitingRoom } from "../screen-types";
import { shortDay, waitText } from "../work-format";
import { Chip, DueChip, ListRow, RowButton, Tag } from "../WorkBits";

const Sub = ({ text }: { text: string }) => <span className="break-keep text-wedly-tablehead text-wedly-t2">{text}</span>;

export const doneTitle = (done: DutyDone): string => dutyNames(done.kind).title;

/** 다시 도전하는 건의 신청 줄에만 붙는다. */
const Retry = ({ line }: { line: DutyLine }) => (line.kind === "apply" && line.attempt > 1 ? <Tag tone="blue">{line.attempt}번째 도전</Tag> : null);

/** 분이 0이면 「N시간째」. */
export const waitLabel = (minutes: number): string => (minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60}시간째 기다림` : waitText(minutes));

function Contact({ line, phone, onCopy }: { line: DutyLine; phone: string | null; onCopy: (text: string) => void }) {
  if (line.contact === "phone") {
    if (!phone) return <span className="self-center text-wedly-hint text-wedly-t2">번호 없음</span>;
    return (
      <a href={telHref(phone)} aria-label={`${line.companyName} 전화`} className={buttonClass("secondary", "sm", TOUCH)}>
        {CONTACT_LABEL.phone}
      </a>
    );
  }
  const say = sayText(line);
  if (!line.contact || !say) return null;
  const label = CONTACT_LABEL[line.contact];
  return (
    <RowButton label={`${line.companyName} ${label}`} onClick={() => onCopy(say)}>
      {label}
    </RowButton>
  );
}

export interface DutyRowProps {
  line: DutyLine;
  today: string;
  manager: boolean;
  phone: string | null;
  selected: boolean;
  canDelay: boolean;
  onOpen: () => void;
  onRecord: () => void;
  onDelay: () => void;
  onCopy: (text: string) => void;
}

export function DutyRow({ line, today, manager, phone, selected, canDelay, onOpen, onRecord, onDelay, onCopy }: DutyRowProps) {
  const text = dutyText(line, today);
  const who = `${line.companyName} ${line.policyTitle ?? text.title}`;
  return (
    <ListRow
      name={line.companyName}
      sub={
        <>
          {line.policyTitle && <Sub text={line.policyTitle} />}
          <Retry line={line} />
        </>
      }
      right={<DueChip dueOn={line.dueOn} today={today} />}
      selected={selected}
      onOpen={onOpen}
      actions={
        <>
          <Contact line={line} phone={phone} onCopy={onCopy} />
          <RowButton label={`${who} 기록하기`} onClick={onRecord}>
            기록하기
          </RowButton>
          {canDelay && (
            <RowButton label={`${who} 미루기`} onClick={onDelay}>
              미루기
            </RowButton>
          )}
        </>
      }
    >
      <b className="font-semibold text-wedly-t1">{text.title}</b> {text.why}
      {manager && <span className="text-wedly-hint text-wedly-muted"> {line.ownerName ?? "담당 없음"}</span>}
    </ListRow>
  );
}

/** 할 일이 아직 걸리지 않은 건. 기한이 없어 미루기는 없다. */
export function IdleRow({ companyName, policyTitle, why, owner, selected, today, onOpen, onRecord }: {
  companyName: string;
  policyTitle: string;
  why: string;
  /** 관리자에게만 담당 이름을 준다. */
  owner: string | null;
  selected: boolean;
  today: string;
  onOpen: () => void;
  onRecord: () => void;
}) {
  return (
    <ListRow
      name={companyName}
      sub={<Sub text={policyTitle} />}
      right={<DueChip dueOn={null} today={today} />}
      selected={selected}
      onOpen={onOpen}
      actions={
        <RowButton label={`${companyName} ${policyTitle} 기록하기`} onClick={onRecord}>
          기록하기
        </RowButton>
      }
    >
      {why}
      {owner !== null && <span className="text-wedly-hint text-wedly-muted"> {owner || "담당 없음"}</span>}
    </ListRow>
  );
}

export function DoneRow({
  done,
  policyTitle,
  tag,
  selected,
  onOpen,
}: {
  done: DutyDone;
  policyTitle: string | null;
  tag: ReactNode;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <ListRow name={done.companyName} sub={policyTitle && <Sub text={policyTitle} />} right={tag} selected={selected} onOpen={onOpen}>
      저장한 것: {done.againOn ? `다시 볼 날 ${shortDay(done.againOn)}` : doneTitle(done)}
    </ListRow>
  );
}

export function RoomRow({ room, manager, onOpen }: { room: WaitingRoom; manager: boolean; onOpen: () => void }) {
  return (
    <ListRow name={room.companyName} right={<Chip text={waitLabel(room.waitedMinutes)} tone={room.waitedMinutes >= 1440 ? "red" : "yellow"} />} onOpen={onOpen}>
      {room.last}
      {manager && <span className="text-wedly-hint text-wedly-muted"> {room.ownerName || "담당 없음"}</span>}
    </ListRow>
  );
}

export function NowCard({ line, today, done, total, wide, onOpen }: { line: DutyLine; today: string; done: number; total: number; wide: boolean; onOpen: () => void }) {
  const text = dutyText(line, today);
  return (
    <div className="mx-3 mb-1 mt-3 grid gap-2 rounded-wedly-inner border border-wedly-bd-blue bg-wedly-bg-blue px-3.5 py-3">
      <div className="flex flex-wrap justify-between gap-2 text-wedly-hint text-wedly-t2">
        <span>지금 할 일 하나</span>
        <span className="tabular-nums">
          오늘 {total}건 중 {done}건 끝냄
        </span>
      </div>
      <ProgressBar value={total ? Math.round((done / total) * 100) : 0} className="rounded-full bg-white" />
      <button
        type="button"
        onClick={onOpen}
        className={`flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH}`}
      >
        <b className="min-w-0 break-keep text-wedly-section font-semibold text-wedly-t1">{line.companyName}</b>
        <span className="min-w-0 break-keep text-wedly-sub text-wedly-t1">{text.title}</span>
        <Retry line={line} />
      </button>
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 break-keep text-wedly-sub text-wedly-t1">{text.why}</span>
        <DueChip dueOn={line.dueOn} today={today} />
      </div>
      {/* 넓은 화면에서는 오른쪽 작업판에 파란 단추가 있어 여기는 흰 단추로 둔다. */}
      <button
        type="button"
        onClick={onOpen}
        className={buttonClass(wide ? "secondary" : "primary", "sm", wide ? "min-h-10 border-wedly-bd-blue text-wedly-accent-ink" : "min-h-10")}
      >
        바로 하기
      </button>
    </div>
  );
}
