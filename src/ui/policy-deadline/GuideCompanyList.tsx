"use client";

// 왼쪽 업체 목록(NO.1061) — 카드 한 장. 머리에 오늘 진행, 아래에 까닭별 묶음(급한 곳이 맨 위). 약속·급한 묶음은 마감이 이른 순, 나머지는 서버가 준 순서.
import type { GuideTodayRow } from "../../serve/policy-deadline/guide-types";
import { Badge } from "../Badge";
import { REASON_LOOK } from "./GuideParts";
import { GuideBar } from "./GuideRoundProgress";
import type { GuideTone } from "./GuideStates";
import { sectionCardClass } from "./classes";
import { dDayLabel } from "./deadline-view";
import { LIST_COPY, PROGRESS_COPY } from "./guide-copy";
import { afterLabel, dayName, docsDaysText, docsLeftText, dDayInk, firstPolicy, groupRows, isClosing, type GuideGroup } from "./guide-view";

function Row({ row, dateKey, current, onPick }: { row: GuideTodayRow; dateKey: string; current: boolean; onPick: () => void }) {
  const first = firstPolicy(row);
  const done = row.handledToday;
  // 서류를 챙기러 오른 줄은 신청 마감 대신 서류 마감까지 남은 날을 보인다. 신청이 오늘·내일 끝나면 그 날이 먼저다.
  const docs = row.reason === "docs" && first?.applying ? first.docs : null;
  const days = docs?.due && docs.left > 0 && !isClosing(row) ? docsDaysText(docs.due, dateKey) : null;
  const ink = days ? (days.past ? "text-wedly-red-ink" : "text-wedly-gold-ink") : dDayInk(first?.dDay ?? null);
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onPick}
      className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 px-4 py-2.5 text-left text-wedly-sub transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent motion-reduce:transition-none bg-white hover:bg-wedly-bg-page ${current ? "min-[861px]:bg-wedly-bg-page min-[861px]:ring-2 min-[861px]:ring-inset min-[861px]:ring-wedly-accent" : ""}`}
    >
      <span className={`[overflow-wrap:anywhere] ${done ? "text-wedly-t2" : "font-semibold text-wedly-t1"}`}>{row.companyName}</span>
      {done ? (
        <Badge variant="green">{LIST_COPY.done}</Badge>
      ) : (
        <span className={`text-wedly-hint font-semibold tabular-nums ${ink}`}>
          {days ? days.text : first ? dDayLabel(first.dDay) : ""}
        </span>
      )}
      {/* 모든 줄을 두 줄로 맞춘다. 긴 정책 이름은 끝을 줄이고, 전체 이름은 누르면 오른쪽에 나온다. */}
      <span className="col-span-2 flex min-w-0 gap-1.5 text-wedly-t2">
        <span className="min-w-0 truncate">{done ? afterLabel(row, dateKey) : (first?.title ?? LIST_COPY.noPolicy)}</span>
        {!done && !docs && row.policies.length > 1 && <span className="shrink-0">{LIST_COPY.others(row.policies.length - 1)}</span>}
        {!done && docs && <span className="shrink-0 tabular-nums text-wedly-t1">{docsLeftText(docs)}</span>}
      </span>
    </button>
  );
}

const INK: Record<GuideTone, string> = {
  blue: "text-wedly-accent",
  gold: "text-wedly-gold-ink",
  red: "text-wedly-red",
  green: "text-wedly-green",
  purple: "text-wedly-purple",
};

/** 묶음 이름 — 아이콘과 색이 오른쪽 「오늘 할 일」과 같다. 넓은 색 면은 쓰지 않는다. */
function GroupHead({ group }: { group: GuideGroup }) {
  const { tone, Icon } = REASON_LOOK[group.reason];
  return (
    <h3 className="flex items-center gap-1.5 px-4 pb-1.5 pt-3 text-wedly-sub font-semibold text-wedly-t2">
      <Icon size={14} aria-hidden className={`shrink-0 ${INK[tone]}`} />
      <span className="min-w-0 flex-1">{group.label}</span>
      <span className="whitespace-nowrap tabular-nums">{LIST_COPY.count(group.rows.length)}</span>
    </h3>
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
  const done = rows.filter((row) => row.handledToday).length;
  return (
    <section aria-label={LIST_COPY.label} className={sectionCardClass("none", `min-w-0 break-keep ${className ?? ""}`)}>
      <div className="px-4 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-wedly-section font-semibold text-wedly-t1">{LIST_COPY.head}</h2>
          <span className="whitespace-nowrap text-wedly-sub tabular-nums text-wedly-t2">{PROGRESS_COPY.count(rows.length, done)}</span>
        </div>
        <GuideBar done={done} total={rows.length} />
        <p className="text-wedly-hint text-wedly-t2">{LIST_COPY.guide(dayName(dateKey))}</p>
      </div>
      {groupRows(rows, late).map((group) => (
        <div key={group.reason} className="border-t border-wedly-bd pb-1.5">
          <GroupHead group={group} />
          {group.rows.map((row) => (
            <Row key={row.customerKey} row={row} dateKey={dateKey} current={row.customerKey === current} onPick={() => onPick(row.customerKey)} />
          ))}
        </div>
      ))}
    </section>
  );
}
