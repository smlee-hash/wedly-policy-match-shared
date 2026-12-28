"use client";

// 서류 받기의 몸통. 전화로 부탁하고 카톡을 보낸 뒤 받은 것을 하나씩 표시한다.
import { useState } from "react";
import { RiCheckboxCircleFill } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Lacks } from "../guide/Lacks";
import { Save, Sheet, Tell } from "../kit";
import { longDay } from "../work-format";
import type { DayDesk, DayDocsWork, DayHead, DayRoad, DaySent } from "./day-types";
import { RoadTop } from "./DayRoad";

const SEND_FIRST = "카톡을 보내고 「보냈어요」를 누르세요.";

/** 일이 바뀌면 부르는 쪽이 `key` 로 새로 만든다. */
export function DayDocs({ head, work, desk, road }: { head: Pick<DayHead, "name" | "phone">; work: DayDocsWork; desk: DayDesk; road: DayRoad }) {
  // 「보냈어요」를 누른 때의 글. 받은 것을 표시해 글이 바뀌어도 보낸 것은 그대로다.
  const [marked, setMarked] = useState<DaySent | null>(null);
  const [show, setShow] = useState(!work.told);
  const { words, told } = work;
  const after = words?.talk.after ?? null;
  const missed = words?.talk.missed ?? null;
  const unsent = !told && after !== null && marked === null;
  // 저장할 수 없으면 목록은 보기만 하고 까닭은 아래에 따로 적는다.
  const viewOnly = desk.locked ?? (work.onMark ? null : "받은 것을 저장할 수 없어 여기서는 끝낼 수 없습니다.");

  return (
    <>
      <RoadTop road={road} now={work.now} />
      {told && words && (
        <Sheet className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="flex min-w-0 items-start gap-2 break-keep text-body-medium text-text-primary">
            <RiCheckboxCircleFill aria-hidden className="mt-0.5 size-4 shrink-0 text-accent-500" />
            오늘 통화하고 카톡으로 정리해 보냈습니다. 받는 대로 아래에 표시하세요.
          </p>
          <Button size="small" variant="ghost" aria-expanded={show} onClick={() => setShow(!show)} className="max-sm:h-10">
            {show ? "말과 글 닫기" : "말과 글 다시 보기"}
          </Button>
        </Sheet>
      )}
      {show && words && (
        <Tell
          name={head.name}
          phone={head.phone}
          words={words}
          n={told ? undefined : 1}
          sent={marked !== null}
          onSent={told ? undefined : (on) => setMarked(on && after !== null ? { way: "after", text: after } : null)}
          miss={
            told
              ? undefined
              : { when: desk.again, busy: desk.busy || desk.locked !== null, run: () => desk.finish({ how: "missed", sent: missed === null ? null : { way: "missed", text: missed } }) }
          }
        />
      )}
      <Lacks
        items={[...work.items]}
        title="받은 것을 하나씩 표시하세요"
        n={told ? undefined : words ? 3 : 1}
        value={{ ...work.marks }}
        onValue={viewOnly === null ? (work.onMark ?? undefined) : undefined}
        label={work.label}
        lock={desk.locked ?? (unsent ? SEND_FIRST : undefined)}
        onFinish={(bad) => desk.finish(bad ? { how: "stop", answer: bad, sent: marked } : { how: "done", sent: marked })}
        laterDay={desk.askBy}
        onLater={() => desk.finish({ how: "wait", sent: marked })}
        busy={desk.busy}
        due={`${longDay(desk.askBy)}까지 받아야 합니다.`}
      />
      {viewOnly !== null && (
        <Sheet>
          <Save label={work.label} why={viewOnly} busy={desk.busy} onClick={() => undefined} />
        </Sheet>
      )}
    </>
  );
}
