"use client";

// 「오늘 할 차례」 — 늦은 일이 맨 위, 그 아래 오늘 일을 종류별로 묶는다. 번호가 곧 하는 순서다.
import { useState, type ReactNode } from "react";
import type { DutyDone, DutyLine } from "../../../serve/policy-work/duty";
import { Check, Fold, PRESS, RING, TEXT_BUTTON } from "./TodayBits";
import { KindTile } from "./TodayIcon";
import { RIGHT_NOW, SECTION_TEXT, TONE_LOOK, TONE_NAME, type TodayTone } from "./today-look";
import type { TodayEntry, TodayFilter, TodaySection } from "./today-plan";
import { dueLabel, listName, shortTitle } from "./today-text";

/** 여섯 곳까지는 다 보이고, 넘으면 다섯 곳만 보인다. */
const SHOWN = 5;

export interface TodayListProps {
  today: string;
  viewed: { now: TodayEntry[]; sections: TodaySection[]; queue: TodayEntry[] };
  filter: TodayFilter;
  /** 지금 가운데에 열린 할 일. */
  currentId: string | null;
  records: DutyLine[];
  done: DutyDone[];
  doneText: (done: DutyDone) => string;
  onPick: (id: string) => void;
  onFilter: (filter: TodayFilter) => void;
  /** 가장 최근에 끝낸 일을 되돌린다. 되돌릴 수 없으면 주지 않는다. */
  onUndo?: () => void;
  /** 할 차례 바로 아래 접힘 — 팀채팅방 · 다음 7일 · 아직 차례 아님. 정리할 기록과 오늘 끝낸 일이 그 아래 맨 끝이다. */
  more?: ReactNode;
}

const holds = (entry: TodayEntry, id: string | null): boolean => entry.lines.some((line) => line.id === id);

export function TodayList({ today, viewed, filter, currentId, records, done, doneText, onPick, onFilter, onUndo, more }: TodayListProps) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const groups: { key: string; tone: TodayTone; icon: "clock" | undefined; name: string; when: string; entries: TodayEntry[] }[] = [
    ...(viewed.now.length > 0 ? [{ key: "now", tone: viewed.now[0].kind as TodayTone, icon: "clock" as const, name: "시각이 된 일", when: RIGHT_NOW, entries: viewed.now }] : []),
    ...viewed.sections.map(({ kind, when, entries }) => ({
      key: `${when}:${kind}`,
      tone: when === "late" ? ("late" as const) : kind,
      icon: undefined,
      name: SECTION_TEXT[kind][when],
      when: when === "late" ? RIGHT_NOW : SECTION_TEXT[kind].at,
      entries,
    })),
  ];
  let number = 0;
  return (
    <section
      aria-label="오늘 할 차례"
      className="sticky top-3 max-h-[calc(100vh-24px)] self-start overflow-y-auto overscroll-contain rounded-wedly-card border border-wedly-bd bg-white px-2 pb-2 pt-3.5 shadow-wedly-resting @max-[712px]/work:static @max-[712px]/work:max-h-none max-[861px]:static max-[861px]:max-h-none"
    >
      <div className="flex items-baseline justify-between gap-2 px-2 pb-2">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">{filter ? `${TONE_NAME[filter]}만 보는 중` : "오늘 할 차례"}</h2>
        {filter ? (
          <button type="button" onClick={() => onFilter(null)} className={TEXT_BUTTON}>
            모두 보기
          </button>
        ) : (
          <span className="text-wedly-hint text-wedly-t2">위에서부터 하세요</span>
        )}
      </div>
      {groups.length === 0 && <p className="px-4 pb-4 pt-2 text-wedly-hint text-wedly-t2">남은 일이 없어요.</p>}
      {groups.map((group, at) => {
        const all = group.entries.length;
        const mine = group.entries.findIndex((entry) => holds(entry, currentId));
        const shown = opened.has(group.key) || all <= SHOWN + 1 ? all : Math.max(SHOWN, mine + 1);
        const from = number;
        number += all;
        return (
          <div key={group.key} role="group" aria-label={group.name} className={`pt-2.5 ${at > 0 ? "mt-1.5 border-t border-wedly-bd" : ""}`}>
            <div className="flex items-center gap-2 px-2 pb-1 text-wedly-sub">
              <KindTile tone={group.tone} name={group.icon ?? (group.entries[0].kind as TodayTone)} size="sm" />
              <b className="font-bold text-wedly-t1">{group.name}</b>
              <span className={`font-bold tabular-nums ${group.tone === "late" ? "text-wedly-red-ink" : "text-wedly-t1"}`}>{all}</span>
              <span className="ml-auto text-wedly-hint text-wedly-t2">{group.when}</span>
            </div>
            {group.entries.slice(0, shown).map((entry, i) => (
              <EntryRow key={entry.lines[0].id} entry={entry} number={from + i + 1} today={today} current={holds(entry, currentId)} onPick={onPick} />
            ))}
            {shown < all && (
              <button type="button" onClick={() => setOpened(new Set(opened).add(group.key))} className={`min-h-8 pl-9 text-wedly-tablehead font-semibold text-wedly-accent-ink hover:underline ${PRESS} ${RING}`}>
                {`${all - shown}곳 더 보기`}
              </button>
            )}
          </div>
        );
      })}
      {more}
      {!filter && records.length > 0 && (
        <Fold title={`틈날 때 정리할 기록 ${records.length}건`} open={records.some((line) => line.id === currentId)}>
          {records.map((line) => (
            <SmallRow key={line.id} on={false} name={listName(line)} note={shortTitle(line, today)}>
              <button type="button" aria-label={`${listName(line)} ${shortTitle(line, today)} 하기`} onClick={() => onPick(line.id)} className={TEXT_BUTTON}>
                하기
              </button>
            </SmallRow>
          ))}
        </Fold>
      )}
      {done.length > 0 && (
        <Fold title={`오늘 끝낸 일 ${done.length}건`}>
          {done.map((entry, at) => (
            <SmallRow key={`${entry.id}:${entry.at}`} on name={listName(entry)} note={doneText(entry)}>
              {at === 0 && onUndo && (
                <button type="button" onClick={onUndo} className={TEXT_BUTTON}>
                  되돌리기
                </button>
              )}
            </SmallRow>
          ))}
        </Fold>
      )}
    </section>
  );
}

function EntryRow({ entry, number, today, current, onPick }: { entry: TodayEntry; number: number; today: string; current: boolean; onPick: (id: string) => void }) {
  const [line] = entry.lines;
  const due = dueLabel(line, today);
  const also = entry.lines.length > 1 ? ` · 함께 ${entry.lines.length}건` : "";
  const soft = current ? "text-wedly-t1" : "text-wedly-t2";
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={() => onPick(line.id)}
      className={`grid w-full grid-cols-[20px_minmax(0,1fr)_auto] gap-2 rounded-wedly-btn px-2 py-[7px] text-left transition-colors motion-reduce:transition-none max-[861px]:min-h-11 ${RING} ${current ? TONE_LOOK[entry.late ? "late" : entry.kind].row : "hover:bg-wedly-bg-page"}`}
    >
      <span className={`text-center text-wedly-tablehead font-semibold leading-[18px] tabular-nums ${current ? "text-wedly-t1" : "text-wedly-muted"}`}>{number}</span>
      <span className="min-w-0">
        <b className="block break-keep text-wedly-sub font-semibold text-wedly-t1">{listName(line)}</b>
        <span className={`mt-px block break-keep text-wedly-tablehead ${soft}`}>{shortTitle(line, today) + also}</span>
      </span>
      <span className={`whitespace-nowrap text-wedly-hint leading-[18px] tabular-nums ${due.late ? "font-bold text-wedly-red-ink" : entry.when === "now" ? "font-bold text-wedly-t1" : soft}`}>{due.text}</span>
    </button>
  );
}

export function SmallRow({ on, name, note, children }: { on: boolean; name: string; note: string; children?: ReactNode }) {
  return (
    <div className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-2 py-1.5">
      <Check on={on} className="size-[22px]" />
      <div className="min-w-0">
        <b className="block break-keep text-wedly-sub font-semibold text-wedly-t1">{name}</b>
        <p className="break-keep text-wedly-tablehead text-wedly-t2">{note}</p>
      </div>
      {children}
    </div>
  );
}
