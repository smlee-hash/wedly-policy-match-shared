"use client";

// 「오늘 할 일」 윗줄 — 오늘 전체와 종류 여섯 칸. 칸을 누르면 그 종류만 본다.
import { RING, Num } from "./TodayBits";
import { KindTile, TodayIcon } from "./TodayIcon";
import { TONE_LOOK, TONE_NAME } from "./today-look";
import { TODAY_KINDS, type KindCount, type TodayFilter, type TodayKind, type TodayPlan } from "./today-plan";
import { clockShort, longDayWeek } from "./today-text";

const CARD = "rounded-wedly-card border bg-white shadow-wedly-resting";

export interface TodaySummaryProps {
  plan: Pick<TodayPlan, "kinds" | "left" | "late" | "finished" | "total">;
  today: string;
  now: string;
  filter: TodayFilter;
  onFilter: (filter: TodayFilter) => void;
}

export function TodaySummary({ plan, today, now, filter, onFilter }: TodaySummaryProps) {
  const toggle = (value: Exclude<TodayFilter, null>) => onFilter(filter === value ? null : value);
  const { left, late, finished, total } = plan;
  return (
    <section aria-label="오늘 전체" className="@container">
      <div className="grid grid-cols-[232px_minmax(0,1fr)] gap-4 max-[861px]:gap-2 @max-[1080px]:grid-cols-1">
        <div className={`flex flex-col justify-between gap-1.5 px-4 py-3.5 ${CARD} border-wedly-bd`}>
          <div className="flex items-baseline justify-between gap-2">
            <b className="text-wedly-section font-semibold text-wedly-t1">오늘 할 일</b>
            <span className="whitespace-nowrap text-wedly-tablehead tabular-nums text-wedly-t2">{`${longDayWeek(today)} ${clockShort(now)}`}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Num value={left} unit="건 남음" className="text-[26px] leading-8 [&>small]:text-wedly-section" />
            {late > 0 && (
              <button
                type="button"
                aria-pressed={filter === "late"}
                onClick={() => toggle("late")}
                className={`min-h-8 whitespace-nowrap rounded-wedly-btn border border-wedly-bd-red bg-wedly-bg-red px-2.5 text-wedly-tablehead font-bold tabular-nums text-wedly-red-ink max-[861px]:min-h-10 ${RING} ${filter === "late" ? "ring-2 ring-wedly-red" : ""}`}
              >
                {`늦은 일 ${late}건 먼저`}
              </button>
            )}
          </div>
          <div role="img" aria-label={total === 0 ? "오늘 잡힌 일이 없음" : `${total}건 가운데 ${finished}건 끝냄`} className="h-2 overflow-hidden rounded-full bg-wedly-bg-gray">
            <i className="block h-full rounded-full bg-wedly-green transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${total ? (finished / total) * 100 : 0}%` }} />
          </div>
          <div className="flex items-baseline justify-between gap-2 text-wedly-tablehead tabular-nums text-wedly-t2">
            {total === 0 ? (
              <span>오늘 잡힌 일이 없어요</span>
            ) : (
              <span>
                {`${total}건 중 `}
                <b className="font-semibold text-wedly-t1">{`${finished}건`}</b> 끝냄
              </span>
            )}
            {left === 0 && total > 0 && <span>다 끝냈어요</span>}
          </div>
        </div>
        {/* 넓은 화면에서는 이름 · 숫자 · 늦음 · 막대가 칸끼리 같은 줄을 나눠 쓴다 — 이름이 두 줄로 꺾인 칸이 있어도 숫자가 나란하다. */}
        <div role="group" aria-label="종류별로 보기" className="grid grid-cols-6 gap-3 max-[861px]:gap-1.5 min-[861px]:auto-rows-[auto_auto_1fr_auto] @max-[820px]:grid-cols-3">
          {TODAY_KINDS.map((kind, at) => (
            <KindCell key={kind} kind={kind} count={plan.kinds[kind]} pressed={filter === kind} last={at === TODAY_KINDS.length - 1} onPress={() => toggle(kind)} />
          ))}
        </div>
      </div>
    </section>
  );
}

function KindCell({ kind, count, pressed, last, onPress }: { kind: TodayKind; count: KindCount; pressed: boolean; last: boolean; onPress: () => void }) {
  const look = TONE_LOOK[kind];
  const places = count.late + count.today;
  const empty = places === 0;
  const all = count.left + count.finished;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={empty}
      onClick={onPress}
      className={`relative flex min-w-0 flex-col gap-1.5 px-3 pb-2.5 pt-3 text-left transition-colors motion-reduce:transition-none min-[861px]:row-span-4 min-[861px]:grid min-[861px]:grid-cols-[minmax(0,1fr)] min-[861px]:grid-rows-subgrid max-[861px]:min-h-[72px] max-[861px]:items-center max-[861px]:gap-0.5 max-[861px]:!rounded-wedly-btn max-[861px]:px-1.5 max-[861px]:py-2 max-[861px]:text-center ${CARD} ${RING} ${pressed ? look.pressed : `border-wedly-bd ${empty ? "" : look.cell}`}`}
    >
      <span className="flex min-w-0 items-center gap-2 text-wedly-tablehead font-semibold text-wedly-t1 min-[861px]:text-wedly-sub">
        {empty ? (
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-wedly-bg-gray text-wedly-t2 max-[861px]:hidden">
            <TodayIcon name={kind} />
          </span>
        ) : (
          <KindTile tone={kind} className="max-[861px]:hidden" />
        )}
        <span className="min-w-0 break-keep">{TONE_NAME[kind]}</span>
      </span>
      <Num
        value={places}
        unit="곳"
        className={`text-[26px] leading-8 max-[861px]:text-wedly-value max-[861px]:leading-[26px] [&>small]:text-wedly-tablehead ${empty ? "!text-wedly-muted" : look.count}`}
      />
      {/* 휴대폰에서도 이 줄의 자리는 비워 둔다 — 늦은 일이 있는 칸과 없는 칸의 숫자가 같은 높이에 선다. */}
      <span className="flex min-h-5 flex-wrap items-center gap-x-1.5 gap-y-1 text-wedly-tablehead tabular-nums text-wedly-t2">
        {count.late > 0 && <b className="whitespace-nowrap rounded-full bg-wedly-red px-2 py-0.5 text-wedly-hint font-bold text-white">{`늦음 ${count.late}곳`}</b>}
        {count.today > 0 && <span className="whitespace-nowrap max-[861px]:hidden">{`오늘 ${count.today}곳`}</span>}
        {empty && <span className="max-[861px]:hidden">{count.finished > 0 ? "다 했어요" : "오늘은 없어요"}</span>}
      </span>
      <span aria-hidden="true" className="mt-auto h-1 overflow-hidden rounded-full bg-wedly-bg-gray max-[861px]:hidden">
        <i className={`block h-full rounded-full ${look.bar}`} style={{ width: `${all ? (count.finished / all) * 100 : 0}%` }} />
      </span>
      {!last && (
        <span aria-hidden="true" className="absolute -right-2.5 top-1/2 size-[7px] -translate-y-1/2 rotate-45 border-r-2 border-t-2 border-wedly-muted @max-[820px]:hidden" />
      )}
    </button>
  );
}
