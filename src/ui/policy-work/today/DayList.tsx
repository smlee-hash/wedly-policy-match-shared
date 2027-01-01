"use client";

// 「오늘 할 일」 왼쪽 — 오늘 할 차례 세 묶음, 다음에 할 일, 끝낸 일. 받은 차례 그대로 그린다.
import { useState } from "react";
import { RiArrowGoBackLine, RiCheckboxCircleFill, RiCloseLine, RiSearchLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Chip } from "@wedly/ui-shared/design/chip";
import { Counter } from "@wedly/ui-shared/design/counter";
import { cx } from "@wedly/ui-shared/design/cx";
import { DUTY_LIMITS } from "../../../serve/policy-duty/limits";
import { DUTY_SECTIONS, type DutySection } from "../../../serve/policy-duty/today-types";
import { SECTION_LABEL } from "../duty-text";
import { dayText, FOCUS, type JobKind, KIND_NAME, KindTile, Panel, SIDE_BUTTON } from "../kit";
import type { DayPast, DayRow, DayWait } from "./day-types";

const PILL = { now: "blue", late: "rose", soon: "yellow", plain: "neutral", new: "blue" } as const;
const SECTION_NOTE: Partial<Record<DutySection, string>> = {
  quiet: `${DUTY_LIMITS.silentDays}일 동안 나눈 이야기도 없고 다음 일정도 없습니다. 오늘 모두 연락하세요.`,
};
/** 묶음마다 처음에 보이는 줄 수. */
const FIRST_SHOWN = 10;

/** 앞의 10건만 보이고 나머지는 눌러서 편다. 고른 줄이 그 뒤에 있으면 편 채로 둔다. */
function useCapped<T>(items: readonly T[], pickedAt = -1) {
  const [opened, setOpened] = useState(false);
  const open = opened || pickedAt >= FIRST_SHOWN || items.length <= FIRST_SHOWN;
  return { shown: open ? items : items.slice(0, FIRST_SHOWN), more: open ? null : () => setOpened(true) };
}

/** 화면 낭독 이름에 묶음과 건수를 넣어, 거르기를 푸는 「모두 보기」와 구별한다. */
function More({ name, total, onClick }: { name: string; total: number; onClick: () => void }) {
  return (
    <Button size="small" variant="ghost" aria-label={`${name} ${total}건 모두 보기`} onClick={onClick} className={cx("mt-2", SIDE_BUTTON)}>
      모두 보기
    </Button>
  );
}

function Row({ row, on, onPick }: { row: DayRow; on: boolean; onPick: (id: string) => void }) {
  return (
    <li>
      <button
        type="button"
        aria-current={on || undefined}
        onClick={() => onPick(row.id)}
        className={cx(
          "flex w-full items-center gap-2.5 rounded-2lg border p-2.5 text-left transition-colors duration-150 ease-out",
          FOCUS,
          on ? "border-accent-500 bg-pill-tab-blue-selected-background" : "border-transparent bg-background-inner-default hover:border-border-button-default hover:bg-background-primary-hover",
        )}
      >
        <KindTile kind={row.kind} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-body-semibold text-text-primary">{row.name}</span>
            {row.pill && (
              <Chip variant="caption" color={PILL[row.pill.tone]} className="shrink-0 tabular-nums">
                {row.pill.text}
              </Chip>
            )}
          </span>
          {row.policyHint && (
            <span className="mt-0.5 block truncate text-caption-1-semibold text-accent-600">{row.policyHint}</span>
          )}
          <span className="block break-keep text-body-2-regular text-text-secondary">{row.title}</span>
        </span>
      </button>
    </li>
  );
}

interface GroupProps {
  section: DutySection;
  rows: readonly DayRow[];
  picked: string | null;
  onPick: (id: string) => void;
}

function Group({ section, rows, picked, onPick }: GroupProps) {
  const title = SECTION_LABEL[section];
  const note = SECTION_NOTE[section];
  const { shown, more } = useCapped(rows, rows.findIndex((row) => row.id === picked));
  return (
    <div>
      <div className="px-1.5 pb-2">
        <h3 className="flex items-center gap-1.5 text-body-semibold text-text-primary">
          {title}
          <Counter>{rows.length}</Counter>
        </h3>
        {note && <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">{note}</p>}
      </div>
      <ul className="flex flex-col gap-2">
        {shown.map((row) => (
          <Row key={row.id} row={row} on={row.id === picked} onPick={onPick} />
        ))}
      </ul>
      {more && <More name={title} total={rows.length} onClick={more} />}
    </div>
  );
}

function Waits({ waits, loose }: { waits: readonly DayWait[]; loose: boolean }) {
  const { shown, more } = useCapped(waits);
  return (
    <Panel title="다음에 할 일" note={loose ? "담당을 정하면 그 담당의 「오늘 할 일」에 나옵니다." : "날이 되면 「오늘 할 일」로 저절로 올라옵니다."} right={<Counter>{waits.length}</Counter>}>
      {waits.length === 0 ? (
        <p className="text-body-regular text-text-secondary break-keep">
          {loose ? "담당 없는 일 가운데 나중에 할 일이 없습니다." : "모든 고객에게 오늘 할 일이 있습니다. 끝내면 다음 할 일이 여기에 나옵니다."}
        </p>
      ) : (
        <ul className="-my-1.5 divide-y divide-separator-border">
          {shown.map((w) => (
            <li key={w.key} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-body-medium text-text-primary">{w.name}</p>
                <p className="break-keep text-body-2-regular text-text-secondary">{w.what}</p>
              </div>
              <span className="shrink-0 text-body-2-medium tabular-nums text-text-secondary">{w.day ? dayText(w.day) : w.by ? `늦어도 ${dayText(w.by)}` : loose ? "담당 없음" : "확인 중"}</span>
            </li>
          ))}
        </ul>
      )}
      {more && <More name="다음에 할 일" total={waits.length} onClick={more} />}
    </Panel>
  );
}

function Done({ past, busy }: { past: readonly DayPast[]; busy: boolean }) {
  const { shown, more } = useCapped(past);
  return (
    <Panel title="끝낸 일" right={<Counter>{past.length}</Counter>}>
      <ul className="-my-1.5 divide-y divide-separator-border">
        {shown.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="flex min-w-0 items-start gap-2">
              <RiCheckboxCircleFill aria-hidden className="mt-0.5 size-4 shrink-0 text-accent-500" />
              <div className="min-w-0">
                <p className="text-body-medium text-text-primary">{d.name}</p>
                <p className="break-keep text-body-2-regular text-text-secondary">
                  {d.title}: {d.picked}
                </p>
              </div>
            </div>
            {d.undo && (
              <Button size="small" variant="ghost" leadingIcon={RiArrowGoBackLine} disabled={busy} onClick={() => d.undo?.()} className="shrink-0 max-sm:h-10">
                되돌리기
              </Button>
            )}
          </li>
        ))}
      </ul>
      {more && <More name="끝낸 일" total={past.length} onClick={more} />}
    </Panel>
  );
}

export interface DayListProps {
  rows: DayRow[];
  /** 고른 종류. 없으면 모두 보인다. */
  kind: JobKind | null;
  picked: string | null;
  onPick: (id: string) => void;
  /** 종류 거르기를 푼다. */
  onAll: () => void;
  waits: DayWait[];
  past: DayPast[];
  /** 저장하는 중. 되돌리기를 잠근다. */
  busy: boolean;
  /** 일부 고객의 자료를 못 읽어 남은 일이 더 있을 수 있다. */
  unread?: boolean;
  /** 담당 없는 일과 고객만 보는 화면이다. */
  loose?: boolean;
}

export function DayList({ rows, kind, picked, onPick, onAll, waits, past, busy, unread = false, loose = false }: DayListProps) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const byKind = kind === null ? rows : rows.filter((row) => row.kind === kind);
  const seen = needle
    ? byKind.filter(
        (row) =>
          row.name.toLowerCase().includes(needle) ||
          row.title.toLowerCase().includes(needle) ||
          (row.policyHint ?? "").toLowerCase().includes(needle),
      )
    : byKind;
  return (
    <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
      <section aria-label="오늘 할 차례" className="flex flex-col gap-4 rounded-2-5xl border border-border-card bg-background-secondary-default p-2.5 pt-3">
        {rows.length > 0 && (
          <div className="relative px-1">
            <RiSearchLine aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-text-tertiary" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="고객사·정책명 검색"
              aria-label="고객사 또는 정책명 검색"
              className="h-9 w-full rounded-xl border border-border-card bg-background-inner-default pl-8 pr-8 text-body-2-regular text-text-primary placeholder:text-text-tertiary focus:border-accent-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-text-tertiary hover:text-text-primary"
              >
                <RiCloseLine aria-hidden className="size-4" />
              </button>
            )}
          </div>
        )}
        {kind !== null && (
          <div className="flex items-center justify-between gap-2 px-1.5">
            <p className="text-body-semibold text-text-primary">{KIND_NAME[kind]}만 보는 중</p>
            <Button size="small" variant="ghost" onClick={onAll} className="shrink-0 max-sm:h-10">
              모두 보기
            </Button>
          </div>
        )}
        {DUTY_SECTIONS.map((section) => {
          const group = seen.filter((row) => row.section === section);
          return group.length > 0 && <Group key={section} section={section} rows={group} picked={picked} onPick={onPick} />;
        })}
        {seen.length === 0 && (
          <p className="px-1.5 pb-1.5 text-body-regular text-text-secondary">
            {rows.length > 0 && needle
              ? "검색과 맞는 고객이나 정책이 없습니다."
              : unread
                ? "일부 고객의 할 일을 읽지 못했습니다."
                : loose
                  ? "담당 없는 할 일이 남아 있지 않습니다."
                  : "오늘 할 일을 모두 끝냈습니다."}
          </p>
        )}
      </section>

      {/* 오늘 할 일도 기다리는 고객도 없으면 맡은 고객이 없는 것이라 이 칸에 적을 말이 없다. */}
      {(rows.length > 0 || waits.length > 0) && <Waits waits={waits} loose={loose} />}

      {past.length > 0 && <Done past={past} busy={busy} />}
    </div>
  );
}
