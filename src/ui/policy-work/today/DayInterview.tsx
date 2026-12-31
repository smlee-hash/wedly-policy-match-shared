"use client";

// 기업상태표 인터뷰 — 채운 칸 막대, 전화로 할 말, 질문지가 있는 기업상태표를 여는 단추, 마친 뒤 보낼 카톡 글.
// 질문은 이 화면에 늘어놓지 않는다. 인터뷰는 전화로 하고, 질문지는 고객 상세창의 기업상태표에 있다.
import { useState } from "react";
import { Button } from "@wedly/ui-shared/design/button";
import { cx } from "@wedly/ui-shared/design/cx";
import { ProgressBar } from "@wedly/ui-shared/design/progress";
import { Lead, Phone, Save, Sheet, Tell, WIDE_BUTTON } from "../kit";
import type { DayDesk, DayInterviewWork, DaySent } from "./day-types";
import { DayPapers } from "./DayNeeds";

export function DayInterview({ name, phone, work, desk, kept = false, onSheet }: {
  name: string;
  phone: string | null;
  work: DayInterviewWork;
  desk: DayDesk;
  /** 답을 적어 목록에서 빠진 뒤에도 열어 둔 카드다. 칸 수가 옛 값이라 막대를 그리지 않는다. */
  kept?: boolean;
  /** 이 고객의 기업상태표를 연다. 열 수 없으면 null. */
  onSheet: (() => void) | null;
}) {
  // 「보냈어요」를 누른 때의 글. 지금 글과 다르면 안 보낸 것이다.
  const [sent, setSent] = useState<string | null>(null);
  const { filled, total, words } = work;
  const told: DaySent | null = sent !== null && sent === words.talk.after ? { way: "after", text: sent } : null;
  const missed = words.talk.missed;

  return (
    <>
      <Phone words={words} phone={phone} n={1} />
      <DayPapers papers={work.papers} />
      <Sheet>
        <Lead n={2}>통화하면서 기업상태표에 답을 적으세요</Lead>
        {!kept && (
          <ProgressBar
            className="mt-3 break-keep"
            aria-label="기업상태표 채운 칸"
            label="기업상태표"
            value={filled}
            // 칸이 하나도 없으면 0으로 나누게 된다.
            maxValue={Math.max(total, 1)}
            valueLabel={`${filled}/${total}칸`}
          />
        )}
        {onSheet ? (
          <Button variant="secondary" onClick={onSheet} className={cx("mt-4", WIDE_BUTTON)}>
            기업상태표 열기
          </Button>
        ) : (
          <p className="mt-3 break-keep text-body-2-regular text-text-secondary">고객 상세창의 기업상태표에 적으면 됩니다.</p>
        )}
      </Sheet>
      <Tell
        only
        name={name}
        phone={phone}
        words={words}
        n={3}
        sent={told !== null}
        onSent={(yes) => setSent(yes ? words.talk.after : null)}
        miss={{
          when: desk.again,
          busy: desk.busy || desk.locked !== null,
          run: () => desk.finish({ how: "missed", sent: missed === null ? null : { way: "missed", text: missed } }),
        }}
      >
        <Save label={work.label} why={desk.locked ?? undefined} busy={desk.busy} onClick={() => desk.finish({ how: "done", sent: told })} />
      </Tell>
    </>
  );
}
