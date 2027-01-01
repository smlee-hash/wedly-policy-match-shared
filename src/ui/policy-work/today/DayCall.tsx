"use client";

// 전화하는 일의 몸통. 전화로 말하고, 결과를 고르고, 카카오톡으로 정리해 보낸다. 고른 결과와 카톡 글은 늘 함께 바뀐다.
import { useState } from "react";
import { cx } from "@wedly/ui-shared/design/cx";
import { Kakao, type KakaoWay, Lead, Phone, Pick as ResultPick, Save, Sent, Sheet } from "../kit";
import type { DayCallWork, DayDesk, DayHead, DayPlanStep, DaySent, DayValues } from "./day-types";
import { DayFields, firstValues, missingField } from "./DayFields";
import { DayPapers } from "./DayNeeds";

const SEND_FIRST = "카톡을 보내고 「보냈어요」를 누르세요.";

/** 연락 끊긴 고객을 다시 챙기는 차례. 지금은 첫 칸만 하고, 나머지는 끝날 때마다 이어진다. */
function Plan({ plan }: { plan: readonly DayPlanStep[] }) {
  return (
    <Sheet>
      <Lead>이 차례로 하세요</Lead>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3">
        {plan.map((p, i) => (
          <li key={p.name} aria-current={i === 0 ? "step" : undefined} className={cx("flex min-w-0 items-start gap-2.5 rounded-2lg border p-3", i === 0 ? "border-accent-500 bg-pill-tab-blue-selected-background" : "border-border-card")}>
            <span aria-hidden className={cx("mt-px flex size-6 shrink-0 items-center justify-center rounded-md text-caption-1-semibold tabular-nums", i === 0 ? "bg-accent-500 text-text-white" : "bg-background-tertiary-default text-text-secondary")}>
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className={cx("break-keep text-text-primary", i === 0 ? "text-body-semibold" : "text-body-medium")}>{p.name}</p>
              <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">{p.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}

/** 일이 바뀌면 부르는 쪽이 `key` 로 새로 만든다. */
export function DayCall({ head, work, desk }: { head: Pick<DayHead, "name" | "phone">; work: DayCallWork; desk: DayDesk }) {
  const [at, setAt] = useState("");
  const [typed, setTyped] = useState<DayValues>({});
  const [marked, setMarked] = useState<DaySent | null>(null);
  const chosen = work.choices.find((choice) => choice.id === at);
  const fields = chosen?.fields ?? [];
  const values = { ...firstValues(fields), ...typed };
  const words = work.words(at || null, values);
  const way: KakaoWay = at === work.missedId ? "missed" : "after";
  const text = words.talk[way];
  // 「보냈어요」를 누를 때의 글을 담아 둔다. 그 뒤에 글이 달라지면 다시 눌러야 한다.
  const sent = marked && marked.way === way && marked.text === text ? marked : null;
  // 결과마다 정한 까닭이 칸마다 붙는 까닭보다 먼저다. 날과 시각을 함께 적어야 하는 결과가 있다.
  const miss = chosen && (work.miss?.(chosen.id, values) ?? missingField(fields, values));
  const why = desk.locked ?? (chosen ? (miss ?? (text && !sent ? SEND_FIRST : undefined)) : "통화 결과를 먼저 고르세요.");

  const choose = (id: string) => {
    if (id === at) return;
    setAt(id);
    setTyped({});
    setMarked(null);
  };
  const write = (id: string, value: string) => {
    setTyped((before) => ({ ...before, [id]: value }));
    // 통화 메모는 카톡 글에 영향을 주지 않으므로 「보냈어요」 표시를 초기화하지 않는다.
    if (id !== "memo") setMarked(null);
  };

  return (
    <>
      {work.plan.length > 0 && <Plan plan={work.plan} />}
      <Phone words={words} phone={head.phone} n={1} />
      <DayPapers papers={work.papers} />
      <Sheet>
        <Lead n={2}>통화 결과를 하나만 고르세요</Lead>
        <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">고른 결과에 맞는 카톡 글이 아래에 나옵니다.</p>
        <ResultPick choices={work.choices} at={at} onPick={choose} />
        <DayFields key={at} fields={fields} values={values} onChange={write} />
        {chosen?.acceptsMemo && (
          <div className="mt-3">
            <label htmlFor="day-call-memo" className="block text-body-2-medium text-text-secondary">
              통화 메모 (선택)
            </label>
            <input
              id="day-call-memo"
              type="text"
              maxLength={450}
              value={typed.memo ?? ""}
              onChange={(e) => write("memo", e.target.value)}
              placeholder="대표님과 나눈 핵심 내용이나 특이사항을 적어 두세요"
              className="mt-1 h-10 w-full rounded-xl border border-border-card bg-background-inner-default px-3 text-body-regular text-text-primary placeholder:text-text-tertiary focus:border-accent-500 focus:outline-none"
            />
          </div>
        )}
      </Sheet>
      <Kakao
        name={head.name}
        words={words}
        n={3}
        way={way}
        onWay={(next) => choose(next === "missed" ? work.missedId : way === "missed" ? "" : at)}
        none={chosen?.none}
        sent={chosen && <Sent on={sent !== null} onChange={(on) => setMarked(on && text ? { way, text } : null)} />}
      >
        <Save label={work.label} why={why} busy={desk.busy} onClick={() => chosen && desk.finish({ how: "result", id: chosen.id, values, sent })} />
      </Kakao>
    </>
  );
}
