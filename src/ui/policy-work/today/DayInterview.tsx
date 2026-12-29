"use client";

// 기업상태표 인터뷰 — 빈칸 막대, 전화로 할 말, 하나씩 묻고 표시하는 칸, 못 들은 질문만 남는 카톡 글.
import { useState } from "react";
import { Button } from "@wedly/ui-shared/design/button";
import { ProgressBar } from "@wedly/ui-shared/design/progress";
import { isValidDate } from "../../../customer-outcome/judgment";
import { CheckList, Phone, Save, Sheet, Tell, WIDE_BUTTON } from "../kit";
import { longDay } from "../work-format";
import type { DayDesk, DayInterviewWork, DaySent } from "./day-types";
import { DayPapers } from "./DayNeeds";

export function DayInterview({ name, phone, work, desk }: { name: string; phone: string | null; work: DayInterviewWork; desk: DayDesk }) {
  // 「보냈어요」를 누른 때의 글. 지금 글과 다르면 안 보낸 것이다.
  const [sent, setSent] = useState<string | null>(null);
  const { asks, words, onHeard } = work;
  const heard = asks.filter((ask) => work.heard.includes(ask.key)).map((ask) => ask.key);
  const left = asks.length - heard.length;
  const filled = work.filled + heard.length;
  const told: DaySent | null = sent !== null && sent === words.talk.after ? { way: "after", text: sent } : null;
  const markLock = desk.locked ?? (onHeard ? null : "지금은 답 표시를 저장할 수 없습니다.");
  const shut = desk.busy || desk.locked !== null;
  const missed = words.talk.missed;
  const by = isValidDate(desk.askBy) ? longDay(desk.askBy) : desk.askBy;

  return (
    <>
      <Sheet>
        <ProgressBar
          className="break-keep"
          aria-label="기업상태표 채운 칸"
          label="기업상태표"
          description={asks.length > 0 ? `빈칸은 ${asks.map((ask) => ask.name).join(", ")}입니다.` : undefined}
          value={filled}
          // 칸이 하나도 없으면 0으로 나누게 된다.
          maxValue={Math.max(work.total, 1)}
          valueLabel={`${filled}/${work.total}칸`}
        />
      </Sheet>
      <Phone words={words} phone={phone} n={1} />
      <DayPapers papers={work.papers} />
      <CheckList
        n={2}
        title="하나씩 묻고 답을 들으면 표시하세요"
        items={asks.map((ask) => ({ id: ask.key, name: ask.ask, text: ask.why }))}
        on={heard}
        locked={markLock !== null}
        onFlip={(key, on) => {
          if (markLock !== null) return;
          setSent(null);
          onHeard?.(key, on);
        }}
      >
        {markLock && <p className="mt-2 break-keep text-body-2-regular text-text-secondary">{markLock}</p>}
      </CheckList>
      <Tell
        only
        name={name}
        phone={phone}
        words={words}
        n={3}
        sent={told !== null}
        onSent={(yes) => setSent(yes ? words.talk.after : null)}
        miss={{ when: desk.again, busy: shut, run: () => desk.finish({ how: "missed", sent: missed === null ? null : { way: "missed", text: missed } }) }}
      >
        <Save
          label={work.label}
          why={desk.locked ?? (left > 0 ? `답을 ${left}개 더 들으면 끝낼 수 있습니다.` : undefined)}
          busy={desk.busy}
          onClick={() => desk.finish({ how: "done", sent: told })}
        >
          {left > 0 && heard.length > 0 && told && (
            <Button variant="secondary" disabled={shut} onClick={() => desk.finish({ how: "wait", sent: told })} className={WIDE_BUTTON}>
              남은 답은 {by}에 확인하기
            </Button>
          )}
        </Save>
      </Tell>
    </>
  );
}
