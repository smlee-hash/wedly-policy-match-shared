"use client";

// 가운데 카드 — 지금 할 일 하나. 머리 · 할 일 문장 · 까닭 · 지금 있는 단계까지 그리고, 할 일을 끝내는 자리는 받아서 둔다.
import type { ReactNode } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { RING } from "./TodayBits";
import { KindTile, TodayIcon } from "./TodayIcon";
import { SECTION_TEXT, STEP_NAMES, TONE_LOOK, TONE_NAME, type TodayTone } from "./today-look";
import { dayGap, jobChips, jobSentence, jobWhy, longDayWeek, shortTitle, unbroken, type JobMoney } from "./today-text";
import { closesToday, isLate, type TodayEntry, type TodayKind } from "./today-plan";

export interface JobCardProps {
  line: DutyLine;
  /** 목록 어디의 일인가. 앞으로 할 일이나 정리할 기록이면 목록의 묶음이 없다. */
  place: { is: "queue"; entry: TodayEntry } | { is: "soon"; kind: TodayKind } | { is: "record" };
  today: string;
  /** 「업종 · 직원 n명」. 모르면 빈 글자. */
  about: string;
  money: JobMoney | null;
  /** 7단계 가운데 지금 자리(1~7). 정리할 기록에는 없다. */
  step: number | null;
  nav: { at: number; total: number; prev: (() => void) | null; next: (() => void) | null } | null;
  children: ReactNode;
}

const HEAD_NAV = `inline-flex min-h-8 items-center rounded-wedly-btn border border-wedly-bd bg-white px-3 text-wedly-t1 transition-colors motion-reduce:transition-none hover:bg-wedly-bg-page disabled:pointer-events-none disabled:opacity-40 max-[861px]:size-10 max-[861px]:justify-center max-[861px]:px-0 ${RING}`;

function headText({ line, place, today }: Pick<JobCardProps, "line" | "place" | "today">): { tone: TodayTone; icon: TodayTone; name: string; note: string } {
  if (place.is === "record") return { tone: "rec", icon: "rec", name: TONE_NAME.rec, note: "급하지 않아요. 틈날 때 하세요." };
  if (place.is === "soon") {
    // 관리자가 다른 담당의 일을 열면 본인 차례에는 없지만 이미 할 날이 된 일일 수 있다.
    const note = line.dueOn > today ? `${longDayWeek(line.dueOn)}에 할 일이에요. 미리 해도 돼요.` : line.ownerName ? `${line.ownerName} 님이 맡은 일이에요.` : "아직 담당이 없는 일이에요.";
    return { tone: place.kind, icon: place.kind, name: TONE_NAME[place.kind], note };
  }
  const { entry } = place;
  if (isLate(line, today)) {
    return { tone: "late", icon: entry.kind, name: `${TONE_NAME.late} · ${TONE_NAME[entry.kind]}`, note: `${dayGap(line.dueOn, today)}일 지났어요. 지금 바로 하세요.` };
  }
  if (entry.when === "now" && line.id === entry.lines[0].id && !closesToday(line, today)) return { tone: entry.kind, icon: entry.kind, name: TONE_NAME[entry.kind], note: "시각이 됐어요. 지금 바로 하세요." };
  const { at, why } = SECTION_TEXT[entry.kind];
  return { tone: entry.kind, icon: entry.kind, name: TONE_NAME[entry.kind], note: why ?? `${at}에 하면 좋아요` };
}

export function JobCard({ line, place, today, about, money, step, nav, children }: JobCardProps) {
  const head = headText({ line, place, today });
  const look = TONE_LOOK[head.tone];
  const { tag, days } = jobChips(line);
  const also = place.is === "queue" ? place.entry.lines.filter((other) => other.id !== line.id) : [];
  const why = jobWhy(line, today);
  return (
    <article aria-label="지금 할 일" className={`overflow-hidden rounded-wedly-card border bg-white shadow-wedly-resting ${look.edge}`}>
      <div className={`flex items-center gap-3 px-5 py-3 max-[861px]:gap-2 max-[861px]:px-3 max-[861px]:py-2.5 ${look.head}`}>
        <KindTile tone={head.tone} name={head.icon} size="lg" />
        <div className="min-w-0">
          <h2 className="text-wedly-section font-bold text-wedly-t1">{head.name}</h2>
          <p className="break-keep text-wedly-tablehead text-wedly-t1">{head.note}</p>
        </div>
        {nav && (
          <div className="ml-auto flex shrink-0 items-center gap-2 max-[861px]:gap-1 text-wedly-tablehead tabular-nums text-wedly-t1">
            <span className="whitespace-nowrap max-[861px]:hidden">{`${nav.at + 1} / ${nav.total}`}</span>
            <button type="button" aria-label="앞 고객 보기" disabled={!nav.prev} onClick={nav.prev ?? undefined} className={HEAD_NAV}>
              <TodayIcon name="left" />
            </button>
            <button type="button" aria-label="다음 고객 보기" disabled={!nav.next} onClick={nav.next ?? undefined} className={HEAD_NAV}>
              <TodayIcon name="right" />
            </button>
          </div>
        )}
      </div>
      <div className="px-6 pb-6 pt-5 max-[861px]:px-3.5 max-[861px]:py-4">
        {(tag || about || days.length > 0) && (
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {tag && (
              <Chip>
                <i aria-hidden="true" className="size-1.5 rounded-full bg-wedly-accent" />
                {tag}
              </Chip>
            )}
            {[about, ...days].filter(Boolean).map((text) => (
              <Chip key={text}>
                <span className="truncate" title={text}>{text}</span>
              </Chip>
            ))}
          </div>
        )}
        <p className="text-balance break-keep text-[26px] font-bold leading-[35px] tracking-[-0.02em] text-wedly-t1 max-[861px]:text-[20px] max-[861px]:leading-7">{unbroken(jobSentence(line, today, money))}</p>
        {why.length > 0 && (
          <p className="mt-2 break-keep text-wedly-section leading-[22px] text-wedly-t2">
            {why.map((part, at) =>
              part.tone ? (
                <b key={at} className={`font-semibold ${part.tone === "bad" ? "text-wedly-red-ink" : "text-wedly-t1"}`}>
                  {part.text}
                </b>
              ) : (
                <span key={at}>{part.text}</span>
              ),
            )}
          </p>
        )}
        {also.length > 0 && (
          <div className="mt-3 rounded-wedly-inner bg-wedly-bg-page px-4 py-3">
            <h3 className="text-wedly-sub font-bold text-wedly-t1">이번 전화로 함께 할 일</h3>
            <ul className="mt-1 list-disc pl-4 text-wedly-sub text-wedly-t1">
              {also.map((other) => (
                <li key={other.id} className="break-keep">
                  {shortTitle(other, today)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {step !== null && <Steps at={step} />}
        {children}
      </div>
    </article>
  );
}

const Chip = ({ children }: { children: ReactNode }) => (
  <span className="inline-flex max-w-full items-center gap-[5px] whitespace-nowrap rounded-full border border-wedly-bd bg-white px-2 py-0.5 text-wedly-hint font-medium leading-[14px] tabular-nums text-wedly-t2">{children}</span>
);

/** 착수부터 성공보수까지 일곱 자리. 지난 자리는 체크, 지금 자리는 파란 번호, 남은 자리는 빈 동그라미다. */
function Steps({ at }: { at: number }) {
  return (
    <ol aria-label="이 고객이 지금 있는 단계" className="mb-4 mt-5 grid grid-cols-7">
      {STEP_NAMES.map((name, i) => {
        const number = i + 1;
        const past = number < at;
        const here = number === at;
        return (
          <li key={name} aria-current={here ? "step" : undefined} className="relative flex flex-col items-center gap-1.5 text-center">
            {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-[9px] h-1 w-full ${past || here ? "bg-wedly-green" : "bg-wedly-bg-gray"}`} />}
            <span
              className={`relative z-[1] grid size-[22px] place-items-center rounded-full text-wedly-hint font-bold tabular-nums ${
                past ? "bg-wedly-green text-white" : here ? "bg-wedly-accent text-white ring-4 ring-wedly-bg-blue" : "border-2 border-wedly-bd bg-white"
              }`}
            >
              {past ? <TodayIcon name="ok" size={12} /> : here ? number : null}
            </span>
            <span className={`break-keep text-wedly-tablehead max-[861px]:text-wedly-hint ${here ? "font-bold text-wedly-accent-ink" : past ? "text-wedly-t1" : "text-wedly-t2"}`}>
              {name}
              {past && <span className="sr-only"> 끝남</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
