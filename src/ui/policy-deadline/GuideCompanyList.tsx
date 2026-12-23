"use client";

// 왼쪽 업체 목록(NO.1061) — 까닭별 묶음. 순서는 서버가 준 그대로.
import type { GuideTodayRow } from "../../serve/policy-deadline/guide-types";
import { Badge } from "../Badge";
import { sectionCardClass } from "./classes";
import { dDayLabel } from "./deadline-view";
import { afterLabel, chaseOf, docsDaysText, docsLeftText, groupRows, isSoon } from "./guide-view";

function Row({ row, dateKey, current, onPick }: { row: GuideTodayRow; dateKey: string; current: boolean; onPick: () => void }) {
  const first = row.policies[0];
  const done = row.handledToday;
  // 서류를 챙기러 오른 줄은 공고 마감 대신 서류 마감까지 남은 날을 보인다.
  const chase = row.reason === "docs" ? chaseOf(row) : undefined;
  const days = chase?.docs?.due && chase.docs.left > 0 ? docsDaysText(chase.docs.due, dateKey) : null;
  const urgent = days ? days.past : !!first && isSoon(first.dDay);
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onPick}
      className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 border-t border-wedly-bg-gray px-4 py-3 text-left text-wedly-sub transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent motion-reduce:transition-none ${current ? "bg-wedly-bg-blue" : "bg-white hover:bg-wedly-bg-page"}`}
    >
      <span className={`[overflow-wrap:anywhere] ${done ? "text-wedly-t2" : "font-semibold text-wedly-t1"}`}>{row.companyName}</span>
      {done ? (
        <Badge variant="green">끝</Badge>
      ) : (
        <span className={`text-wedly-hint font-semibold tabular-nums ${urgent ? "text-wedly-red-ink" : "text-wedly-t2"}`}>
          {days ? days.text : first ? dDayLabel(first.dDay) : ""}
        </span>
      )}
      <span className="col-span-2 text-wedly-t2 [overflow-wrap:anywhere]">
        {done
          ? afterLabel(row, dateKey)
          : chase?.docs
            ? `${chase.title} · ${docsLeftText(chase.docs)}`
            : (first?.title ?? "안내할 정책 없음")}
      </span>
    </button>
  );
}

export default function GuideCompanyList({
  rows,
  dateKey,
  late,
  current,
  onPick,
  className,
}: {
  rows: GuideTodayRow[];
  dateKey: string;
  late: number;
  current: string;
  onPick: (customerKey: string) => void;
  className?: string;
}) {
  return (
    <section aria-label="업체 목록" className={sectionCardClass("none", `min-w-0 break-keep ${className ?? ""}`)}>
      {groupRows(rows, late).map((group) => (
        <div key={group.reason}>
          <h3 className="flex justify-between gap-2 px-4 pb-1.5 pt-3 text-wedly-sub font-semibold text-wedly-t1">
            {group.label}
            <span className="whitespace-nowrap font-normal text-wedly-t2">{`${group.rows.length}곳`}</span>
          </h3>
          {group.rows.map((row) => (
            <Row key={row.customerKey} row={row} dateKey={dateKey} current={row.customerKey === current} onPick={() => onPick(row.customerKey)} />
          ))}
        </div>
      ))}
    </section>
  );
}
