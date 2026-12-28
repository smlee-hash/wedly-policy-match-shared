"use client";

// 신청하기의 몸통. 신청서를 쓰고(3단계), 대표님께 알린 뒤 냈다고 저장한다(4단계).
import { useState } from "react";
import { Button, ButtonLink } from "@wedly/ui-shared/design/button";
import { Tell, WIDE_BUTTON } from "../kit";
import { APPLIED } from "./day-outs";
import type { DayApplyWork, DayDesk, DayHead, DayRoad, DaySent, DayValues } from "./day-types";
import { DayFields, firstValues, missingField } from "./DayFields";
import { RoadTop, StepBox } from "./DayRoad";

const SEND_FIRST = "카톡을 보내고 「보냈어요」를 누르세요.";
const NOTE = "self-center break-keep text-body-2-regular text-text-secondary";

/** 일이 바뀌면 부르는 쪽이 `key` 로 새로 만든다. */
export function DayApply({ head, work, desk, road }: { head: Pick<DayHead, "name" | "phone">; work: DayApplyWork; desk: DayDesk; road: DayRoad }) {
  // 이 화면에서 단계를 바꾸기 전에는 받은 처음 단계를 따른다.
  const [moved, setMoved] = useState<3 | 4 | null>(null);
  const [typed, setTyped] = useState<DayValues>({});
  // 「보냈어요」를 누른 때의 글.
  const [marked, setMarked] = useState<DaySent | null>(null);
  const n = moved ?? work.start;
  const { words, fields, url } = work;
  const after = words?.talk.after ?? null;
  const missed = words?.talk.missed ?? null;
  const values = { ...firstValues(fields), ...typed };
  const why = desk.locked ?? (after !== null && marked === null ? SEND_FIRST : missingField(fields, values));
  const shut = desk.busy || desk.locked !== null;

  const page = url ? (
    <ButtonLink href={url} target="_blank" rel="noopener noreferrer" variant="secondary" className={WIDE_BUTTON}>
      신청 화면 열기
    </ButtonLink>
  ) : (
    <p className={NOTE}>신청 화면: 자료에 주소 없음</p>
  );
  const wrote = () => {
    work.onWrote?.();
    setMoved(4);
  };

  return (
    <>
      <RoadTop road={road} now={n} />
      {n === 4 && words && (
        <Tell
          name={head.name}
          phone={head.phone}
          words={words}
          n={1}
          sent={marked !== null}
          onSent={(on) => setMarked(on && after !== null ? { way: "after", text: after } : null)}
          miss={{ when: desk.again, busy: shut, run: () => desk.finish({ how: "missed", sent: missed === null ? null : { way: "missed", text: missed } }) }}
        />
      )}
      <StepBox
        road={road}
        n={n}
        foot={
          n === 3 ? (
            <>
              <Button disabled={shut} onClick={wrote} className={WIDE_BUTTON}>
                다 적었어요
              </Button>
              {page}
            </>
          ) : (
            <>
              {fields.length > 0 && (
                <div className="w-full">
                  <DayFields fields={fields} values={values} onChange={(id, value) => setTyped((before) => ({ ...before, [id]: value }))} />
                </div>
              )}
              <Button disabled={Boolean(why) || desk.busy} aria-busy={desk.busy || undefined} onClick={() => desk.finish({ how: "result", id: APPLIED, values, sent: marked })} className={WIDE_BUTTON}>
                {desk.busy ? "저장하는 중" : work.label}
              </Button>
              {page}
              <Button variant="ghost" onClick={() => setMoved(3)} className={WIDE_BUTTON}>
                신청서 다시 보기
              </Button>
              {why && <p className={NOTE}>{why}</p>}
            </>
          )
        }
      />
    </>
  );
}
