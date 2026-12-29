"use client";

// 결과 확인의 몸통 셋. 그림대로 하고 알리는 일, 결과를 하나 고르는 일, 빠진 날짜를 적는 일.
import { useState } from "react";
import { type CallWords, Kakao, type KakaoWay, Lead, Phone, Pick as ResultPick, Save, Sent, Sheet, Tell, type TellProps } from "../kit";
import type { DayDesk, DayFillWork, DayHead, DayPickWork, DayRoad, DaySent, DayStepWork, DayValues } from "./day-types";
import { DayFields, firstValues, missingField } from "./DayFields";
import { RoadTop, StepBox } from "./DayRoad";

const SEND_FIRST = "카톡을 보내고 「보냈어요」를 누르세요.";
const PICK_FIRST = "결과를 먼저 고르세요.";

/** 안 받을 때 글을 보낸 뒤 다음 근무일로 넘기는 일. */
function missOf(desk: DayDesk, words: CallWords): TellProps["miss"] {
  const text = words.talk.missed;
  return { when: desk.again, busy: desk.busy || desk.locked !== null, run: () => desk.finish({ how: "missed", sent: text === null ? null : { way: "missed", text } }) };
}

/** 일이 바뀌면 부르는 쪽이 `key` 로 새로 만든다. */
export function DayStep({ head, work, desk, road }: { head: Pick<DayHead, "name" | "phone">; work: DayStepWork; desk: DayDesk; road: DayRoad }) {
  const [marked, setMarked] = useState<DaySent | null>(null);
  const { words } = work;
  const after = words?.talk.after ?? null;
  const why = desk.locked ?? (after !== null && marked === null ? SEND_FIRST : undefined);
  const save = <Save label={work.label} why={why} busy={desk.busy} onClick={() => desk.finish({ how: "done", sent: marked })} />;

  return (
    <>
      <RoadTop road={road} now={work.now} />
      <StepBox road={road} n={work.now} />
      {words ? (
        <Tell
          name={head.name}
          phone={head.phone}
          words={words}
          n={1}
          sent={marked !== null}
          onSent={(on) => setMarked(on && after !== null ? { way: "after", text: after } : null)}
          miss={missOf(desk, words)}
        >
          {save}
        </Tell>
      ) : (
        <Sheet>{save}</Sheet>
      )}
    </>
  );
}

/** 일이 바뀌면 부르는 쪽이 `key` 로 새로 만든다. */
export function DayPick({ head, work, desk, road }: { head: Pick<DayHead, "name" | "phone">; work: DayPickWork; desk: DayDesk; road: DayRoad }) {
  const [at, setAt] = useState("");
  const [typed, setTyped] = useState<DayValues>({});
  const [marked, setMarked] = useState<DaySent | null>(null);
  const [way, setWay] = useState<KakaoWay>("after");
  // 고르기 전에도 할 말이 있으면 대표님께 먼저 묻는 일이다.
  const lead = work.words(null, {});
  const chosen = work.choices.find((choice) => choice.id === at);
  const fields = chosen?.fields ?? [];
  const values = { ...firstValues(fields), ...typed };
  // 결과를 고른 뒤에 알리는 말과 글.
  const told = !lead && chosen ? work.words(chosen.id, values) : null;
  const words = lead ?? told;
  // 말이 먼저인 일도 누른 때의 글이 지금 글과 같아야 보낸 것이다. 로딩 중 금액이 바뀌면 다시 확인하게 한다.
  const sent = marked && (lead ? lead.talk.after === marked.text : told?.talk[marked.way] === marked.text) ? marked : null;
  const unsent = words !== null && words.talk.after !== null && sent === null && !chosen?.noTalk;
  const why = desk.locked ?? (!chosen ? PICK_FIRST : unsent ? SEND_FIRST : (work.miss?.(chosen.id, values) ?? missingField(fields, values) ?? undefined));

  const choose = (id: string) => {
    if (id === at) return;
    setAt(id);
    setTyped({});
    if (!lead) {
      setMarked(null);
      setWay("after");
    }
  };
  const write = (id: string, value: string) => {
    setTyped((before) => ({ ...before, [id]: value }));
    if (!lead) setMarked(null);
  };
  const save = <Save label={work.label} why={why} busy={desk.busy} onClick={() => chosen && desk.finish({ how: "result", id: chosen.id, values, sent })} />;

  return (
    <>
      <RoadTop road={road} now={work.now} />
      <StepBox road={road} n={work.now} />
      {lead && (
        <Tell
          name={head.name}
          phone={head.phone}
          words={lead}
          sent={sent !== null}
          onSent={(on) => setMarked(on && lead.talk.after !== null ? { way: "after", text: lead.talk.after } : null)}
          miss={missOf(desk, lead)}
        />
      )}
      <Sheet>
        <Lead>{work.ask}</Lead>
        <ResultPick choices={work.choices} at={at} onPick={choose} />
        <DayFields key={at} fields={fields} values={values} onChange={write} />
        {!told && save}
      </Sheet>
      {told && (
        <>
          <Phone words={told} phone={head.phone} />
          {/* `Tell` 은 어느 글을 보고 「보냈어요」를 눌렀는지 알려 주지 않는다. 안 받을 때 글을 보낸 것도 그대로 기록하려고 따로 잇는다. */}
          <Kakao
            name={head.name}
            words={told}
            way={way}
            onWay={setWay}
            none={chosen?.none}
            sent={
              <Sent
                on={sent?.way === way}
                onChange={(on) => {
                  const text = told.talk[way];
                  setMarked(on && text !== null ? { way, text } : null);
                }}
              />
            }
          >
            {save}
          </Kakao>
        </>
      )}
    </>
  );
}

/** 일이 바뀌면 부르는 쪽이 `key` 로 새로 만든다. */
export function DayFill({ work, desk }: { work: DayFillWork; desk: DayDesk }) {
  const [typed, setTyped] = useState<DayValues>({});
  const values = { ...firstValues(work.fields), ...typed };
  return (
    <Sheet>
      <Lead>빠진 날짜를 적으세요</Lead>
      <DayFields fields={work.fields} values={values} onChange={(id, value) => setTyped((before) => ({ ...before, [id]: value }))} />
      <Save
        label={work.label}
        why={desk.locked ?? missingField(work.fields, values) ?? undefined}
        busy={desk.busy}
        onClick={() => desk.finish({ how: "result", id: "got_all", values, sent: null })}
      />
    </Sheet>
  );
}
