"use client";

// AI 피드백을 받아 확인하는 카드와, 강사에게 물어볼 것이나 할 일을 골라 끝내는 카드.
import { useState } from "react";
import { RiBuilding2Line, RiFileTextLine, RiLoader4Line, RiPhoneLine, RiSparkling2Line } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { cx } from "@wedly/ui-shared/design/cx";
import { CheckList, Lead, Save, Sheet, WIDE_BUTTON } from "../kit";
import { COACH_ASK_LIMITS } from "./day-read";
import type { DayAiWork, DayChecksWork, DayDesk } from "./day-types";

const SOURCES = [
  { icon: RiBuilding2Line, name: "기업상태표", text: "인터뷰에서 들은 답" },
  { icon: RiPhoneLine, name: "통화 내용", text: "고객이 바라는 것" },
  { icon: RiFileTextLine, name: "받은 서류", text: "매출과 직원 수" },
];

export function DayAi({ work, desk }: { work: DayAiWork; desk: DayDesk }) {
  const { state, items, failure, run } = work;
  if (state === "ready")
    return (
      <Sheet>
        <Lead>{items.length > 0 ? "AI 피드백이 나왔습니다" : "나온 의견이 없습니다"}</Lead>
        {items.length > 0 && (
          <ol className="mt-2 divide-y divide-separator-border">
            {items.map((item, i) => (
              <li key={`${i}:${item}`} className="flex gap-3 py-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-accent-50 text-caption-1-semibold tabular-nums text-accent-600">{i + 1}</span>
                <p className="min-w-0 break-keep text-body-regular text-text-primary">{item}</p>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-2 break-keep text-body-2-regular text-text-secondary">확인하면 「강사 피드백 받기」가 바로 이어집니다.</p>
        <Save label={work.label} why={desk.locked ?? undefined} busy={desk.busy} onClick={() => desk.finish({ how: "done", sent: null })} />
      </Sheet>
    );

  const reading = state === "running";
  const trouble = reading ? null : (failure ?? (state === "failed" ? "AI 피드백을 만들지 못했습니다." : null));
  // 읽는 중에는 단추 글이 까닭을 말한다.
  const why = reading ? null : (desk.locked ?? (run || failure ? null : "지금은 AI 피드백을 시작할 수 없습니다."));
  const start = state === "failed" ? "AI 피드백 다시 받기" : "AI 피드백 받기";
  return (
    <Sheet>
      <Lead>AI가 이 자료를 읽고 할 일을 적어 줍니다</Lead>
      <ul className="mt-3 grid gap-2 sm:grid-cols-3">
        {SOURCES.map((source) => (
          <li key={source.name} className="flex items-center gap-2.5 rounded-2lg border border-border-card p-3">
            <source.icon aria-hidden className="size-5 shrink-0 text-accent-600" />
            <div className="min-w-0">
              <p className="text-body-medium text-text-primary">{source.name}</p>
              <p className="break-keep text-body-2-regular text-text-secondary">{source.text}</p>
            </div>
          </li>
        ))}
      </ul>
      {trouble && (
        <p role="alert" className="mt-3 break-keep text-body-2-regular text-status-rose-text">
          {trouble}
        </p>
      )}
      <Button
        leadingIcon={reading ? RiLoader4Line : RiSparkling2Line}
        disabled={reading || !run || desk.locked !== null}
        aria-busy={reading || undefined}
        onClick={() => run?.()}
        className={cx("mt-4", WIDE_BUTTON, reading && "[&_svg]:animate-spin")}
      >
        {reading ? "AI가 읽고 있습니다" : start}
      </Button>
      {why && <p className="mt-2 break-keep text-body-2-regular text-text-secondary">{why}</p>}
    </Sheet>
  );
}

const CHECKS = {
  coach: { title: "강사에게 물어볼 것", note: "기업상태표와 AI 피드백도 함께 보냅니다." },
  merge: { title: "이 고객에게 할 일", note: "할 것만 고르세요." },
} as const;

/** 강사에게 보낼 수 있는 한도를 넘었으면 얼마나 넘었는지 적는다. */
function overWhy(questions: readonly string[]): string | undefined {
  const { count, letters } = COACH_ASK_LIMITS;
  const more = questions.length - count;
  const long = questions.reduce((sum, question) => sum + question.length, 0) - letters;
  const lines = [
    more > 0 && `한 번에 ${count}개까지 보낼 수 있습니다. ${more}개 넘었습니다.`,
    long > 0 && `모두 합쳐 ${letters.toLocaleString("ko-KR")}자까지 보낼 수 있습니다. ${long.toLocaleString("ko-KR")}자 넘었습니다.`,
  ].filter(Boolean);
  return lines.length > 0 ? lines.join(" ") : undefined;
}

/** `onRead` 는 읽고 와야 할 것이 있는 고객 상세창을 연다. 열 수 없으면 null. */
export function DayChecks({ work, desk, onRead }: { work: DayChecksWork; desk: DayDesk; onRead: (() => void) | null }) {
  const [on, setOn] = useState<readonly string[]>([]);
  const { title, note } = CHECKS[work.type];
  if (work.items.length === 0)
    return (
      <Sheet>
        <Lead>{title}</Lead>
        <p className="mt-2 break-keep text-body-regular text-text-secondary">{work.none}</p>
        {work.read && onRead && (
          <Button variant="secondary" onClick={onRead} className={cx("mt-4", WIDE_BUTTON)}>
            {work.read}
          </Button>
        )}
        {work.pass && <Save label={work.pass} why={desk.locked ?? undefined} busy={desk.busy} onClick={() => desk.finish({ how: "done", sent: null })} />}
      </Sheet>
    );

  // 누른 차례가 아니라 화면에 보인 차례다.
  const chosen = work.items.filter((item) => on.includes(item.id));
  const over = work.type === "coach" ? overWhy(chosen.map((item) => item.name)) : undefined;
  const short = chosen.length === 0 ? "하나 이상 고르세요." : over;
  return (
    <CheckList
      title={title}
      note={note}
      items={work.items}
      on={on}
      onFlip={(id, yes) => setOn((before) => (yes ? [...before, id] : before.filter((other) => other !== id)))}
    >
      <Save label={work.label} why={desk.locked ?? short} busy={desk.busy} onClick={() => desk.finish({ how: "chosen", ids: chosen.map((item) => item.id), sent: null })} />
    </CheckList>
  );
}
