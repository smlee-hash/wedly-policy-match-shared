"use client";

// 성과 탭 — 이번 달 카드 네 장, 2주 안에 마감하는 신청, 달마다 모은 표. 돈은 원으로 받아 만 원으로 적는다.
import { useState } from "react";
import { RiArrowRightSLine, RiAwardLine, RiHandCoinLine, RiMoneyCnyCircleLine, RiSendPlaneLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Counter } from "@wedly/ui-shared/design/counter";
import { cx } from "@wedly/ui-shared/design/cx";
import { CloseChip, Empty, Panel } from "../kit";
import { NONE } from "./guide-format";
import type { Day, GuidePolicy, ScoreMonth } from "./guide-types";
import { monthName, monthOf } from "./month";
import { Waiting } from "./Split";

/** 마감 임박 목록에서 접었을 때 보이는 줄 수. */
const SOON_FIRST = 10;

export function manwon(won: number): string {
  if (won > 0 && won < 10_000) return "1만 원 미만";
  return Math.round(won / 10_000).toLocaleString("ko-KR");
}

/** 성과 한 칸. 기록이 없거나 값이 단위까지 든 말이면 `unit` 은 null. */
function scoreText(value: number | null, money: boolean): { text: string; unit: string | null } {
  if (value === null) return { text: "기록 없음", unit: null };
  if (!money) return { text: value.toLocaleString("ko-KR"), unit: "건" };
  const text = manwon(value);
  return { text, unit: text.endsWith("미만") ? null : "만 원" };
}

export function soonShown(soon: GuidePolicy[], all: boolean): GuidePolicy[] {
  const sorted = [...soon].sort((a, b) => (a.close ?? "9999").localeCompare(b.close ?? "9999"));
  return all ? sorted : sorted.slice(0, SOON_FIRST);
}

/** `soon` 이 null 이면 못 읽은 것이다. 0건과 다르게 적는다. */
export function SoonList({ today, soon, all, onAll, onToday }: { today: Day; soon: GuidePolicy[] | null; all: boolean; onAll: () => void; onToday: () => void }) {
  return (
    <Panel title="2주 안에 마감하는 신청" note="먼저 끝내면 성과가 됩니다." right={soon && <Counter color="neutral">{soon.length}</Counter>}>
      {soon?.length ? (
        <ul className="divide-y divide-separator-border">
          {soonShown(soon, all).map((x) => (
            <li key={`${x.customerKey}|${x.bucketKey}`} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <span className="min-w-0 flex-1">
                <span className="block text-body-semibold text-text-primary">{x.customerName}</span>
                <span className="block break-keep text-body-2-regular text-text-secondary">{x.name}</span>
              </span>
              {x.close ? <CloseChip day={x.close} today={today} /> : <span className="shrink-0 text-body-2-regular text-text-secondary">{x.closeNote ?? NONE}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          icon={RiSendPlaneLine}
          title={soon ? "2주 안에 마감하는 신청이 없습니다" : "2주 안에 마감하는 신청을 읽지 못했습니다"}
          text={soon ? "오늘 할 일에서 다음 정책을 준비하세요." : "잠시 뒤 다시 열어 보세요."}
        />
      )}
      {soon && soon.length > SOON_FIRST && (
        <Button size="small" variant="ghost" aria-expanded={all} onClick={onAll} className="mt-3 w-full max-sm:h-10">
          {all ? "줄여 보기" : "모두 보기"}
        </Button>
      )}
      <Button size="medium" variant="secondary" trailingIcon={RiArrowRightSLine} onClick={onToday} className="mt-4 w-full max-sm:h-11">
        오늘 할 일로 가기
      </Button>
    </Panel>
  );
}

/** `months` 가 배열이 아니면 아직 없거나 못 읽은 것이다. 카드와 표 대신 그 말만 적는다. */
export function ScoreView({ today, months, soon, onToday }: { today: Day; months: ScoreMonth[] | { text: string; retry?: () => void }; soon: GuidePolicy[] | null; onToday: () => void }) {
  const [all, setAll] = useState(false);
  const soonList = <SoonList today={today} soon={soon} all={all} onAll={() => setAll(!all)} onToday={onToday} />;
  if (!Array.isArray(months))
    return (
      <div className="flex flex-col gap-4 lg:gap-5">
        <Waiting text={months.text} retry={months.retry} />
        {soonList}
      </div>
    );
  const thisMonth = monthOf(today);
  const now = months.find((m) => m.month === thisMonth) ?? { month: thisMonth, sent: null, won: null, grant: null, fee: null };
  const rows = [now, ...months.filter((m) => m.month !== thisMonth)].sort((a, b) => b.month.localeCompare(a.month));
  const cards = [
    { icon: RiSendPlaneLine, name: "신청한 정책", ...scoreText(now.sent, false) },
    { icon: RiAwardLine, name: "선정된 정책", ...scoreText(now.won, false) },
    { icon: RiHandCoinLine, name: "고객이 받은 지원금", ...scoreText(now.grant, true) },
    { icon: RiMoneyCnyCircleLine, name: "입금된 성공보수", ...scoreText(now.fee, true) },
  ];
  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      <section aria-label="이번 달 성과">
        <h2 className="text-title-2-semibold tracking-tight text-text-primary">이번 달 성과</h2>
        <ul className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          {cards.map((x) => (
            <li key={x.name} className="min-w-0 rounded-2xl border border-border-card bg-background-secondary-default p-4">
              <span aria-hidden className="inline-flex rounded-md bg-stat-card-icon-background p-1.5 text-accent-600">
                <x.icon className="size-5" />
              </span>
              <p className="mt-3 break-keep text-body-medium text-text-secondary">{x.name}</p>
              <p className="mt-1 break-keep text-title-1-semibold tracking-tight tabular-nums text-text-primary">
                {x.text}
                {x.unit && <span className="ml-1 text-body-regular tracking-normal text-text-secondary">{x.unit}</span>}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
        {soonList}
        <Panel title="달마다 모은 성과" note="돈은 만 원으로 적습니다.">
          <table className="w-full table-fixed break-keep text-right text-body-regular tabular-nums text-text-primary">
            <thead>
              <tr className="border-b border-separator-border-strong text-body-2-medium text-text-secondary">
                {["달", "신청", "선정", "지원금", "성공보수"].map((h, i) => (
                  <th key={h} scope="col" className={cx("pb-2 font-medium", i === 0 && "w-[16%] text-left")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-separator-border">
              {rows.map((m) => (
                <tr key={m.month} className={m.month === thisMonth ? "text-body-semibold" : undefined}>
                  <th scope="row" className="py-3 text-left font-[inherit]">
                    {monthName(m.month, today)}
                  </th>
                  <td>{scoreText(m.sent, false).text}</td>
                  <td>{scoreText(m.won, false).text}</td>
                  <td>{scoreText(m.grant, true).text}</td>
                  <td>{scoreText(m.fee, true).text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}
