"use client";

// 「캘린더」 탭 — 달 표(휴대폰은 주 띠)와 고른 날의 일. 줄을 누르면 옆 서랍에 그 건의 작업판이 열린다.
import { useEffect, useState } from "react";
import { addDays } from "../../serve/policy-deadline/business-days";
import type { DutyLine } from "../../serve/policy-work/duty";
import { caseId } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { Bench } from "./Bench";
import { KindTag, MonthGrid, keepFocus, rowKey, weekdayName } from "./MonthGrid";
import { WeekStrip } from "./WeekStrip";
import { EmptyBox, ListRow, Tag } from "./WorkBits";
import { WorkDrawer } from "./WorkDrawer";
import { dutyText } from "./duty-text";
import type { WorkView } from "./screen-types";
import { type CalendarRow, calendarRows, calendarSideCounts, dayRows } from "./work-calendar";
import { longDay } from "./work-format";
import { afterSaved, companyRows, isCaseDuty, noPolicyText, todayGroups } from "./work-rows";
import type { WorkState } from "./work-state";

interface Opened {
  /** 열 때의 그날 일. 저장 뒤 줄이 빠져도 서랍은 연 줄을 붙든다. */
  rows: readonly CalendarRow[];
  lines: ReadonlyMap<string, DutyLine>;
  at: number;
  /** 이 줄을 열면 나오는 정책과 할 일. */
  home: { bucket: string | null; dutyId: string | null };
  /** 서랍 안에서 고른 정책. */
  bucket: string | null;
}

/** 승인한 일 이름이 할 일 이름과 다른 줄만 바꾼다. 안내 기한이 뒤로 밀렸거나 고객이 나중에 듣겠다고 한 줄은 「다시 볼 날」이다. */
export function eventName(row: CalendarRow, duty: DutyLine | undefined): string {
  switch (duty?.kind) {
    case "first_guide":
    case "guide":
      return duty.movedFrom || duty.reason === "asked_later" ? "다시 볼 날" : "안내 기한";
    case "apply":
      return "서류와 신청";
    case "review":
      return "결과 확인";
    default:
      return row.title;
  }
}

/** 할 일 화면에서 여는 고객 할 일. 정책 이름 자리에 할 일의 말을 쓴다. */
const ownDuty = (duty: DutyLine | null | undefined): DutyLine | null => (duty && !isCaseDuty(duty) ? duty : null);

function addMonths(month: string, count: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

export function CalendarTab({ view }: { view: WorkView }) {
  const { data, index, state, today, wide } = view;
  const [opened, setOpened] = useState<Opened | null>(null);
  const duties = new Map((data.duties?.duties ?? []).map((duty) => [duty.id, duty]));
  const every = calendarRows(index, { ...state, calendarKind: null }, today);
  const rows = calendarRows(index, state, today);
  const side = calendarSideCounts(index, state, today);
  const selected = state.day ?? today;
  const month = selected.slice(0, 7);
  const nameOf = (row: CalendarRow) => eventName(row, row.dutyId ? (duties.get(row.dutyId) ?? opened?.lines.get(row.dutyId)) : undefined);
  const policyTitle = (bucket: string | null) => (bucket ? index.policies.get(bucket)?.title : undefined);
  const secondLine = (row: CalendarRow) => {
    const own = ownDuty(row.dutyId ? duties.get(row.dutyId) : null);
    return own ? dutyText(own, today).why : policyTitle(row.bucketKey);
  };

  const pick = (day: string) => view.go({ day: day === today ? null : day });
  const step = (by: -1 | 1) => {
    if (!wide) return pick(addDays(selected, by * 7));
    const next = addMonths(month, by);
    pick(next === today.slice(0, 7) ? today : `${next}-01`);
  };
  const toToday = (patch: Partial<WorkState>) => view.go({ tab: "today", dutyId: null, company: null, bucket: null, ...patch });

  // 고객사만 있는 「통화 약속」 줄은 「고객사」 탭과 같은 건(없으면 가장 급한 할 일)을 연다.
  const homeOf = (row: CalendarRow): Opened["home"] => {
    if (row.dutyId || row.bucketKey) return { bucket: row.bucketKey, dutyId: row.dutyId };
    // 달력에 걸어 둔 담당 · 찾는 말은 보지 않는다 — 「강사 질문함」에서 연 고객사는 거기 걸리지 않을 수 있다.
    const company = companyRows(index, { ...state, owner: "", q: "" }).find((item) => item.company.customerKey === row.customerKey);
    const bucket = company?.openCaseId ? index.cases.get(company.openCaseId)!.bucketKey : null;
    return { bucket, dutyId: bucket ? null : (company?.next?.id ?? null) };
  };
  const openAt = (list: readonly CalendarRow[], at: number, lines: ReadonlyMap<string, DutyLine>) => {
    const home = homeOf(list[at]!);
    setOpened({ rows: list, lines, at, home, bucket: home.bucket });
  };

  // 「강사 질문함」에서 고른 건은 달력에 줄이 없어도 같은 서랍으로 연다. 한 번만 받아, 탭을 옮겼다 돌아와도 다시 열리지 않는다.
  const picked = view.picked ?? null;
  useEffect(() => {
    if (!picked) return;
    const { customerKey } = picked;
    // 그 건이 받은 자료에 없으면 「고객사」 탭처럼 그 고객사의 다른 건을 연다.
    const bucketKey = picked.bucketKey && index.cases.has(caseId(customerKey, picked.bucketKey)) ? picked.bucketKey : null;
    openAt([{ day: today, kind: "call", customerKey, companyName: "", bucketKey, title: "", done: false, overdue: false, dutyId: null }], 0, duties);
    picked.took();
  }, [picked]);

  function drawer({ rows: list, lines, at, home, bucket }: Opened) {
    const row = list[at]!;
    const { customerKey } = row;
    const item = bucket ? (index.cases.get(caseId(customerKey, bucket)) ?? null) : null;
    // 정책을 바꾸면 연 줄의 할 일은 그 정책의 것이 아니다.
    const dutyId = bucket === home.bucket ? home.dutyId : null;
    const duty = dutyId ? (duties.get(dutyId) ?? lines.get(dutyId) ?? null) : null;
    const done = dutyId ? (data.duties?.doneToday.find((entry) => entry.id === dutyId) ?? null) : null;
    const groups = todayGroups(index, state, today);
    const queue = groups && afterSaved(groups, dutyId ?? "");
    const close = () => setOpened(null);
    const benchView: WorkView = {
      ...view,
      state: { ...state, company: customerKey || null, bucket, dutyId },
      go: (patch, how) => (patch.bucket && !patch.tab ? setOpened({ rows: list, lines, at, home, bucket: patch.bucket }) : view.go(patch, how)),
      openCompany:
        view.openCompany &&
        ((company, place) => {
          close();
          view.openCompany!(company, place);
        }),
    };
    const companyName = index.companies.get(customerKey)?.companyName ?? row.companyName;
    const own = ownDuty(duty);
    const about = own ? dutyText(own).title : (policyTitle(bucket) ?? duty?.policyTitle);
    const title = [companyName, about].filter(Boolean).join(" · ") || nameOf(row);
    return (
      <WorkDrawer title={title} wide onClose={close}>
        <div className="-m-4">
          {item || duty || done ? (
            <Bench
              key={`${rowKey(row)}|${bucket}`}
              view={benchView}
              item={item}
              duty={duty}
              done={done}
              after={
                groups &&
                queue && {
                  left: queue.left,
                  saved: groups.finished.length,
                  open: () => {
                    close();
                    toToday({ when: null, dutyId: queue.next?.id ?? null });
                  },
                }
              }
              nav={{
                at,
                total: list.length,
                prev: at > 0 ? () => openAt(list, at - 1, lines) : null,
                next: at < list.length - 1 ? () => openAt(list, at + 1, lines) : null,
              }}
              back={null}
              start={null}
            />
          ) : (
            <EmptyBox title={noPolicyText(view.index.companies.get(customerKey))} action={{ label: "정책 더 찾기", run: () => view.go({ tab: "policy" }) }} />
          )}
        </div>
      </WorkDrawer>
    );
  }

  const moveButton = (label: string, run: () => void) => (
    <button type="button" onClick={run} className={buttonClass("secondary", "sm", TOUCH)}>
      {label}
    </button>
  );

  function calendar() {
    if (!every || !rows || !side) {
      return (
        <section aria-label="캘린더" className={sectionCardClass("none")}>
          <EmptyBox title="일정을 읽지 못했습니다" action={{ label: "다시 불러오기", run: view.reload }} />
        </section>
      );
    }
    const emptyMonth = month === today.slice(0, 7) && !every.some((row) => !row.done && row.day.startsWith(month));
    const list = dayRows(rows, selected);
    return (
      <div className={wide && !emptyMonth ? "grid grid-cols-[minmax(0,1fr)_300px] items-start gap-4" : "grid gap-4"}>
        <section aria-label="캘린더" className={sectionCardClass("none", "min-w-0")}>
          {(side.late > 0 || side.undated > 0) && (
            <div className="flex flex-wrap items-center gap-2 border-b border-wedly-bg-gray px-4 py-3">
              {side.late > 0 && (
                <button type="button" onClick={() => toToday({ when: "late" })} className={buttonClass("secondary", "sm", TOUCH)}>
                  <Tag tone="red">밀린 일 {side.late}건</Tag> 보기
                </button>
              )}
              {side.undated > 0 && moveButton(`날짜 없음 ${side.undated}건 보기`, () => toToday({ when: "later" }))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <h2 className="text-wedly-section font-semibold text-wedly-t1">
              {month.slice(0, 4)}년 {Number(month.slice(5))}월
            </h2>
            <div className="flex flex-wrap gap-2">
              {moveButton(wide ? "이전 달" : "이전 주", () => step(-1))}
              {moveButton(wide ? "다음 달" : "다음 주", () => step(1))}
            </div>
          </div>
          {emptyMonth ? (
            <EmptyBox title="아직 이번 달에 잡힌 일이 없습니다" note="통화 약속과 기한이 생기면 여기에 나옵니다." action={{ label: "오늘 할 일 보기", run: () => toToday({ when: null }) }} />
          ) : wide ? (
            <MonthGrid
              month={month}
              rows={rows}
              today={today}
              selected={selected}
              daysOff={data.daysOff}
              nameOf={nameOf}
              onDay={pick}
              onRow={(row) => {
                const day = dayRows(rows, row.day);
                pick(row.day);
                openAt(day, day.indexOf(row), duties);
              }}
            />
          ) : (
            <WeekStrip rows={rows} today={today} selected={selected} daysOff={data.daysOff} onDay={pick} />
          )}
          {wide && side.alwaysOpen > 0 && (
            <p className="break-keep border-t border-wedly-bg-gray px-4 py-2 text-wedly-hint text-wedly-t2">
              상시 접수 정책 {side.alwaysOpen}건은 신청 마감이 없어 「정책 마감」에 나오지 않습니다.
            </p>
          )}
        </section>
        {!emptyMonth && (
          <section aria-label="고른 날의 일" className={sectionCardClass("none", "min-w-0")}>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <h2 className="text-wedly-section font-semibold text-wedly-t1">
                {longDay(selected)}({weekdayName(selected)}){selected === today && " 오늘"}
              </h2>
              <span className="text-wedly-sub tabular-nums text-wedly-t2">{list.length}건</span>
            </div>
            {list.map((row, at) => (
              <ListRow
                key={rowKey(row)}
                name={row.companyName || nameOf(row)}
                right={<KindTag kind={row.kind} />}
                onOpen={(event?: Parameters<typeof keepFocus>[0]) => {
                  keepFocus(event);
                  openAt(list, at, duties);
                }}
              >
                {row.companyName && <span className="block text-wedly-sub text-wedly-t1">{nameOf(row)}</span>}
                <span className="block break-keep text-wedly-tablehead text-wedly-t2">{secondLine(row)}</span>
              </ListRow>
            ))}
            {list.length === 0 && <p className="border-t border-wedly-bg-gray px-4 py-3 text-wedly-sub text-wedly-t2">이 날에 잡힌 일이 없습니다.</p>}
          </section>
        )}
      </div>
    );
  }

  // 서랍은 본문 밖 같은 자리에 둔다 — 다시 읽어 본문이 바뀌어도 서랍과 적던 값이 남는다.
  return (
    <>
      {calendar()}
      {opened && drawer(opened)}
    </>
  );
}
