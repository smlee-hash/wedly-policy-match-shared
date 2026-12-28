"use client";

// 「고객사」 탭 — 위에 신호 네 칸, 왼쪽에 고객사 목록, 오른쪽에 고른 고객사의 한 건.
import { useEffect, useRef, useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { daysBetween } from "../../customer-outcome/judgment";
import type { DutyLine } from "../../serve/policy-work/duty";
import { caseId } from "../../serve/policy-work/types";
import CustomSelect from "../CustomSelect";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { Bench } from "./Bench";
import { BenchTop } from "./BenchParts";
import { dutyText } from "./duty-text";
import { ReadNotice } from "./PolicyPanel";
import type { BenchProps, WorkView } from "./screen-types";
import { GapCard } from "./today/GapCard";
import { Chip, DueChip, EmptyBox, ListRow, StageBar, Tag, TwoPane } from "./WorkBits";
import { WorkDrawer } from "./WorkDrawer";
import { type BitTone, waitText } from "./work-format";
import { afterSaved, CHECKING_TEXT, compareToday, type CompanyRow, companyRows, dutyShown, isBenchDuty, isStageDuty, noPolicyText, todayGroups } from "./work-rows";
import { SIGNAL_LEVELS, signalCounts } from "./work-signals";
import type { SignalLevel } from "./work-state";

const SIGNAL_TONE: Record<SignalLevel, BitTone> = { ok: "green", check: "yellow", risk: "red" };
const SIGNAL_DOT: Record<SignalLevel, string> = { ok: "bg-wedly-green", check: "bg-wedly-gold-ink", risk: "bg-wedly-red" };

const pick = (on: boolean) => (on ? "border-wedly-accent bg-wedly-bg-blue text-wedly-accent-ink" : undefined);

function Signals({ view }: { view: WorkView }) {
  const { index, state, signals, go, retry } = view;
  if (signals === undefined || signals?.quickOnly) return null;
  if (!signals) {
    return (
      <div className={sectionCardClass("none")}>
        <ReadNotice text="신호를 읽지 못했습니다" reload={retry} />
      </div>
    );
  }
  const counts = signalCounts(index, state, signals);
  const { unread = [] } = signals;
  return (
    <section aria-label="신호" className={sectionCardClass("sm", "py-3")}>
      <div className="grid grid-cols-4 gap-px overflow-hidden rounded-wedly-inner border border-wedly-bd bg-wedly-bd max-[861px]:grid-cols-2">
        {[{ value: null, label: "전체" }, ...SIGNAL_LEVELS].map(({ value, label }) => (
          <button
            key={label}
            type="button"
            aria-pressed={state.signal === value}
            onClick={() => go({ signal: value })}
            className={`flex min-h-11 items-center justify-between gap-2 break-keep px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent ${
              state.signal === value ? "bg-wedly-bg-blue" : "bg-white"
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5 text-wedly-tablehead text-wedly-t2">
              {value && <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${SIGNAL_DOT[value]}`} />}
              {label}
            </span>
            <b className="shrink-0 text-wedly-value font-semibold tabular-nums text-wedly-t1">{value ? counts.levels[value] : counts.all}곳</b>
          </button>
        ))}
      </div>
      {unread.length > 0 && (
        <div className="mt-2 overflow-hidden rounded-wedly-inner">
          <ReadNotice text={`${unread.map((label) => `「${label}」`).join(" · ")} 거르기를 읽지 못했습니다`} reload={retry} />
        </div>
      )}
    </section>
  );
}

/** 「거르기」를 펼치면 나오는 세 묶음. 펼치고 접는 단추는 도구 줄의 것이다. */
export function CompanyFilters({ view }: { view: WorkView }) {
  const { index, state, signals, go } = view;
  if (!signals) return null;
  const { quicks } = signalCounts(index, state, signals);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {quicks.length > 0 && (
        <div role="group" aria-label="빠른 거르기" className="flex flex-wrap items-center gap-2">
          <span className="text-wedly-hint text-wedly-t2">빠른 거르기</span>
          {quicks.map((quick) => (
            <button
              key={quick.value}
              type="button"
              aria-pressed={state.quick === quick.value}
              onClick={() => go({ quick: state.quick === quick.value ? null : quick.value })}
              className={buttonClass("secondary", "sm", cn(TOUCH, pick(state.quick === quick.value)))}
            >
              {quick.label} {quick.count}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <span className="text-wedly-hint text-wedly-t2">업무 유형</span>
        <CustomSelect
          aria-label="업무 유형"
          value={state.workType ?? ""}
          onChange={(value) => go({ workType: value || null })}
          options={[{ value: "", label: "전체" }, ...signals.workTypes]}
          className="w-40"
          controlClassName="rounded-[var(--radius-wedly-input)] py-1 text-wedly-sub max-[861px]:min-h-10 max-[861px]:text-base"
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-wedly-hint text-wedly-t2">진행 상태</span>
        <CustomSelect
          aria-label="진행 상태"
          value={state.closed ? "done" : "open"}
          onChange={(value) => go({ closed: value === "done" })}
          options={[
            { value: "open", label: "진행 중" },
            { value: "done", label: "완료" },
          ]}
          className="w-32"
          controlClassName="rounded-[var(--radius-wedly-input)] py-1 text-wedly-sub max-[861px]:min-h-10 max-[861px]:text-base"
        />
      </div>
    </div>
  );
}

function CompanyLine({ view, row, selected, onOpen }: { view: WorkView; row: CompanyRow; selected: boolean; onOpen: () => void }) {
  const { index, signals, rooms, today } = view;
  const { company, next, unread } = row;
  const signal = signals?.quickOnly ? undefined : signals?.byCustomer[company.customerKey];
  const level = signal && SIGNAL_LEVELS.find((entry) => entry.value === signal.level);
  const item = next?.bucketKey ? index.cases.get(caseId(company.customerKey, next.bucketKey)) : undefined;
  const rest = company.checking ? CHECKING_TEXT : "남은 일이 없습니다";
  const idle = index.waitingAdmin.has(company.customerKey) ? "관리자가 담당을 정하는 중입니다" : rest;
  let why = unread ? "할 일을 읽지 못했습니다" : idle;
  if (next) {
    const text = dutyText(next, view.today);
    const policyName = next.bucketKey ? (index.policies.get(next.bucketKey)?.title ?? next.policyTitle) : null;
    why = `${policyName || text.title}: ${text.why}`;
  }
  // 판정이 끝나기 전의 0건은 「없다」가 아니다. 위 줄이 이미 그렇게 말했으면 되풀이하지 않는다.
  const counts =
    company.checking && row.fits === 0
      ? [why !== CHECKING_TEXT && CHECKING_TEXT, row.materials > 0 && `자료 받으면 정해짐 ${row.materials}건`]
      : [
          `맞는 정책 ${row.fits}건`,
          row.toGuide > 0 ? `안내할 것 ${row.toGuide}건` : row.fits > 0 && "모두 안내함",
          row.materials > 0 && `자료 받으면 정해짐 ${row.materials}건`,
          row.reading > 0 && `AI가 확인하는 중 ${row.reading}건`,
        ];
  const waits = rooms?.waiting?.filter((room) => room.customerKey === company.customerKey && room.waitedMinutes > 0) ?? [];
  return (
    <ListRow
      name={company.companyName}
      sub={level && <Chip text={level.label} tone={SIGNAL_TONE[level.value]} />}
      right={next && <DueChip dueOn={next.dueOn} today={today} />}
      selected={selected}
      onOpen={onOpen}
    >
      <span className="block text-wedly-sub text-wedly-t1">{why}</span>
      {next && unread && <span className="block text-wedly-tablehead text-wedly-t2">이 고객의 할 일을 다 읽지 못했습니다</span>}
      {signal?.complaint && (
        <span className="flex flex-wrap items-center gap-1">
          <Tag tone="red">불만·환불</Tag>
          <span>{signal.complaint}</span>
          {waits.map((room) => (
            <Chip key={room.id} text={waitText(room.waitedMinutes)} tone={room.waitedMinutes >= 1440 ? "red" : "yellow"} />
          ))}
        </span>
      )}
      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-wedly-tablehead text-wedly-t2">
        {item && <StageBar item={item} today={today} />}
        <span className="tabular-nums">{counts.filter(Boolean).join(", ")}</span>
      </span>
    </ListRow>
  );
}

/** 정책 건과 따로 있는 이 고객의 열린 할 일 — 한 건을 보다가 놓치지 않게 모두 알린다. */
function OtherDuties({ view, duties, onJump }: { view: WorkView; duties: readonly DutyLine[]; onJump: (duty: DutyLine) => void }) {
  if (duties.length === 0) return null;
  return (
    <div className="grid gap-3 border-t border-wedly-bd bg-wedly-bg-blue p-4">
      {duties.map((duty) => {
        const { title, why } = dutyText(duty, view.today);
        return (
          <div key={duty.id} className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 break-keep text-wedly-sub text-wedly-t1">
              <b className="mr-2 font-semibold">{title}</b>
              {why}
            </p>
            <span className="flex items-center gap-2">
              <DueChip dueOn={duty.dueOn} today={view.today} />
              <button type="button" aria-label={`${title} 이 일 하기`} onClick={() => onJump(duty)} className={buttonClass("secondary", "sm", TOUCH)}>
                이 일 하기
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 「오늘 할 일」에 아직 나오지 않는 일은 옮겨 가지 않고 여기 옆 서랍에서 연다. */
function DutyDrawer({ view, line, after, onClose }: { view: WorkView; line: DutyLine; after: BenchProps["after"]; onClose: () => void }) {
  const result = view.data.duties;
  // 저장 뒤 줄이 빠져도 서랍은 연 줄을 붙든다.
  const duty = result?.duties.find((entry) => entry.id === line.id) ?? line;
  const done = result?.doneToday.find((entry) => entry.id === line.id) ?? null;
  const openCompany = view.openCompany;
  return (
    <WorkDrawer title={`${line.companyName} · ${dutyText(line, view.today).title}`} wide onClose={onClose}>
      <div className="-m-4">
        <Bench
          view={{
            ...view,
            openCompany:
              openCompany &&
              ((company, place) => {
                onClose();
                openCompany(company, place);
              }),
          }}
          item={null}
          duty={duty}
          done={done}
          after={after}
          nav={null}
          back={null}
          start={null}
        />
      </div>
    </WorkDrawer>
  );
}

export function CompanyTab({ view }: { view: WorkView }) {
  const { data, index, state, today, viewer, signals, wide, go, reload } = view;
  const [held, setHeld] = useState<DutyLine | null>(null);
  /** 고객사마다 마지막으로 보던 정책. */
  const seen = useRef(new Map<string, string>());
  const last = useRef<string | null>(null);

  const rows = companyRows(index, state, signals);
  const selected = rows.find((row) => row.company.customerKey === state.company) ?? (wide ? rows[0] : undefined);
  // 휴대폰은 작업판을 저절로 열지 않고, 방금 본 줄(없으면 첫 줄)에 표시만 남긴다.
  const marked = selected ?? rows.find((row) => row.company.customerKey === last.current) ?? rows[0];
  const key = selected?.company.customerKey;
  const cases = index.casesByCompany.get(key ?? "") ?? [];
  // 넓은 화면에서 저절로 열린 고객은 `state.company` 가 비어 있어, 작업판에서 고른 정책도 이 고객의 것이다.
  const wanted = state.company === null || state.company === key ? state.bucket : null;
  const item = selected
    ? (cases.find((entry) => entry.bucketKey === wanted) ??
      cases.find((entry) => entry.bucketKey === seen.current.get(key!)) ??
      index.cases.get(selected.openCaseId ?? "") ??
      null)
    : null;
  const shownBucket = item?.bucketKey;
  useEffect(() => {
    if (key) last.current = key;
    if (key && shownBucket) seen.current.set(key, shownBucket);
  }, [key, shownBucket]);

  const open = (row: CompanyRow, how: "push" | "replace") => {
    const company = row.company.customerKey;
    go({ company, bucket: seen.current.get(company) ?? null, dutyId: null }, how);
  };

  const unreadNotice = data.duties === null && <ReadNotice text="할 일을 읽지 못했습니다" reload={reload} />;
  const jump = (line: DutyLine) => {
    // 「오늘 할 일」은 7일 안의 일만 보이고 담당 · 찾는 말로도 걸러진다.
    if (daysBetween(today, line.dueOn) > 7 || !dutyShown(state, line)) return setHeld(line);
    go({ tab: "today", dutyId: line.id, company: null, bucket: null, when: line.dueOn > today ? "soon" : null }, "push");
  };
  // 「놓친 것 확인」은 담당을 「전체」로 보는 관리자만, 신호 칸이 있는 앱에서만.
  const top = (
    <>
      <Signals view={view} />
      {viewer.manager && !state.owner && signals !== undefined && !signals?.quickOnly && <GapCard view={view} onAssign={jump} />}
    </>
  );
  const groups = todayGroups(index, state, today);
  /** 「다음 고객」은 어느 탭에서 저장했든 「오늘 할 일」의 차례를 따른다(foot-04 · foot-06). */
  const afterOf = (dutyId: string, close?: () => void): BenchProps["after"] => {
    if (!groups) return null;
    const { next, left } = afterSaved(groups, dutyId);
    return {
      left,
      saved: groups.finished.length,
      open: () => {
        close?.();
        go({ tab: "today", dutyId: next?.id ?? null, company: null, bucket: null, when: null }, "push");
      },
    };
  };
  const drawer = held && <DutyDrawer view={view} line={held} after={afterOf(held.id, () => setHeld(null))} onClose={() => setHeld(null)} />;

  if (rows.length === 0) {
    const mineEmpty = viewer.manager && state.owner === viewer.name && !data.companies.some((company) => company.owner === viewer.name);
    const filtered = !!(
      state.q ||
      (viewer.manager && state.owner) ||
      (signals && (state.signal || state.quick || state.workType || state.closed))
    );
    return (
      <div className="grid gap-4">
        {top}
        <section aria-label="목록" className={sectionCardClass("none")}>
          {unreadNotice}
          {data.companies.length === 0 ? (
            <EmptyBox
              title="아직 담당 고객사가 없습니다"
              note="관리자가 담당을 정하면 여기에 나옵니다."
              action={{ label: "정책 먼저 보기", run: () => go({ tab: "policy" }) }}
            />
          ) : mineEmpty ? (
            <EmptyBox
              title="내 담당 고객사가 없습니다"
              note="담당 고르기를 「전체」로 바꾸면 모든 고객사가 나옵니다."
              action={{ label: "전체 보기", run: () => go({ owner: "" }) }}
            />
          ) : filtered ? (
            <EmptyBox
              title="찾는 조건에 맞는 곳이 없습니다"
              note={state.q ? `찾는 말: ${state.q}` : undefined}
              action={{ label: "조건 지우기", run: () => go({ q: "", owner: "", signal: null, quick: null, workType: null, closed: false }) }}
            />
          ) : (
            <EmptyBox title="보이는 것이 없습니다" action={{ label: "오늘 할 일 보기", run: () => go({ tab: "today" }) }} />
          )}
        </section>
        {drawer}
      </div>
    );
  }

  const list = (
    <>
      {unreadNotice}
      {rows.map((row) => (
        <CompanyLine
          key={row.company.customerKey}
          view={view}
          row={row}
          selected={row === marked}
          onOpen={() => open(row, wide ? "replace" : "push")}
        />
      ))}
    </>
  );

  if (!selected) {
    return (
      <div className="grid gap-4">
        {top}
        <section aria-label="목록" className={sectionCardClass("none")}>
          {list}
        </section>
        {drawer}
      </div>
    );
  }

  const duties = index.dutiesByCompany.get(key!) ?? [];
  const duty = item ? null : (duties.find((line) => line.id === state.dutyId) ?? selected.next);
  /** 작업판이 붙드는 할 일 줄 — 건 화면은 그 건의 단계 할 일이다. 계약 · 청구처럼 할 일 판에서 끝낼 일은 아래에 따로 알린다. */
  const current = item ? duties.find((line) => line.bucketKey === item.bucketKey && isBenchDuty(line.kind)) : duty;
  const others = duties
    .filter((line) => line.id !== current?.id && !(line.bucketKey && isStageDuty(line.kind)))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || compareToday(a, b));

  const at = rows.indexOf(selected);
  const step = (to: number) => {
    const next = rows[to];
    return next ? () => open(next, "replace") : null;
  };
  const nav = { at, total: rows.length, prev: step(at - 1), next: step(at + 1) };
  const back = { label: "목록", run: () => go({ company: null, bucket: null, dutyId: null }, "replace") };
  const bench = { view, done: null, after: afterOf(current?.id ?? ""), nav, back, start: null, under: <OtherDuties view={view} duties={others} onJump={jump} /> };

  const right = (
    <section aria-label="고른 건" className="min-w-0">
      {item ? (
        <Bench key={item.id} {...bench} item={item} duty={null} />
      ) : duty ? (
        <Bench key={duty.id} {...bench} item={null} duty={duty} />
      ) : (
        <div className={sectionCardClass("none")}>
          <BenchTop back={back} nav={nav} wide={wide} />
          <h2 className="break-keep px-4 pt-4 text-wedly-section font-semibold text-wedly-t1">{selected.company.companyName}</h2>
          {others.length > 0 && <div className="pt-4">{bench.under}</div>}
          <EmptyBox
            title={noPolicyText(selected.company)}
            action={{ label: "정책 더 찾기", run: () => go({ tab: "policy", company: null, bucket: null, dutyId: null }) }}
          />
        </div>
      )}
    </section>
  );

  return (
    <div className="grid gap-4">
      {wide && top}
      <TwoPane wide={wide} opened={!wide} listLabel="목록" left={list} right={right} />
      {drawer}
    </div>
  );
}
