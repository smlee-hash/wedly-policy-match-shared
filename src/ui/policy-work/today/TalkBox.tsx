"use client";

// 「고객에게 이렇게 전하세요」 — 전화로 말하기와 글로 보내기, 통화하는 동안 볼 할 말.
import { useEffect, useState, type ReactNode } from "react";
import { Skeleton } from "@wedly/ui-shared/ui";
import { telHref } from "../../policy-deadline/guide-view";
import { AREA, Acts, Hint, MainButton } from "./JobBits";
import { Check, COPY_BUTTON, Fold, MAIN_BUTTON, PLAIN_BUTTON, PRESS, RING, TEXT_BUTTON } from "./TodayBits";
import { TodayIcon } from "./TodayIcon";
import type { Talk } from "./today-talk";
import { withName } from "./today-text";

export interface TalkBoxProps {
  talk: Talk;
  /** 전할 말을 읽는 중. 전화는 바로 걸 수 있다. */
  reading?: boolean;
  way: "call" | "sms";
  onWay: (way: "call" | "sms") => void;
  company: string;
  phone: string | null;
  /** 고쳐 쓴 글. */
  text: string;
  onText: (text: string) => void;
  onCall: () => void;
  onCalled: () => void;
  onCopy: () => void;
  saving: boolean;
  /** 이 글 칸 아래에 놓을 보내기. 없으면 복사만 보인다. */
  send?: ReactNode;
  /** 글을 보낸 뒤 언제 다시 알리는지. */
  after?: string;
  /** 보내기 전에 고칠 것. */
  notice?: string;
  /** 화면의 파란 단추가 다른 곳에 있으면 거짓. */
  main?: boolean;
}

const WAYS = [
  { key: "call", name: "전화로 말하기" },
  { key: "sms", name: "문자로 보내기" },
] as const;

export function TalkBox({ talk, reading, way, onWay, company, phone, text, onText, onCall, onCalled, onCopy, saving, send, after, notice, main = true }: TalkBoxProps) {
  const both = talk.sms !== "";
  return (
    <section className="min-w-0 rounded-wedly-inner border border-wedly-bd-blue bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="text-wedly-section font-bold text-wedly-t1">고객에게 이렇게 전하세요</h3>
        {both && (
          <div role="group" aria-label="연락하는 방법" className="flex gap-1 rounded-full bg-wedly-bg-gray p-1 max-[861px]:w-full">
            {WAYS.map(({ key, name }) => (
              <button
                key={key}
                type="button"
                aria-pressed={way === key}
                onClick={() => onWay(key)}
                className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-wedly-sub font-semibold text-wedly-t2 transition-colors motion-reduce:transition-none aria-pressed:bg-white max-[861px]:flex-1 max-[861px]:justify-center max-[861px]:px-2 aria-pressed:text-wedly-t1 aria-pressed:shadow-wedly-resting ${PRESS} ${RING}`}
              >
                <TodayIcon name={key} size={16} />
                {name}
              </button>
            ))}
          </div>
        )}
      </div>
      {way === "sms" && both && reading ? (
        <Reading />
      ) : way === "sms" && both ? (
        <>
          <label htmlFor="job-text" className="sr-only">
            보낼 문자
          </label>
          <textarea id="job-text" rows={11} value={text} onChange={({ target }) => onText(target.value)} className={`mt-3 ${AREA}`} />
          {notice && (
            <div className="mt-2.5">
              <Hint small>{notice}</Hint>
            </div>
          )}
          <Acts>
            {send}
            <button type="button" onClick={onCopy} className={PLAIN_BUTTON}>
              복사
            </button>
          </Acts>
          <div className="mt-2.5">
            <Hint small>{[talk.made ? "AI가 이 고객에 맞춰 써 둔 글이에요. 고쳐 써도 돼요." : "고쳐 써도 돼요.", after].filter(Boolean).join(" ")}</Hint>
          </div>
        </>
      ) : (
        <>
          <Acts top="mb-1 mt-3 border-b border-wedly-bd px-6 py-2 max-[861px]:px-4 max-[861px]:py-3">
            {phone ? (
              <a href={telHref(phone)} aria-label={withName(company, "전화 걸기")} onClick={onCall} className={main ? MAIN_BUTTON : PLAIN_BUTTON}>
                <TodayIcon name="call" size={18} />
                전화 걸기
              </a>
            ) : (
              <Hint>고객사에 적힌 전화번호가 없어요. 번호를 찾아 전화한 뒤 결과를 골라 주세요.</Hint>
            )}
            <button type="button" disabled={saving} onClick={onCalled} className={phone || !main ? TEXT_BUTTON : MAIN_BUTTON}>
              이미 통화했어요
            </button>
          </Acts>
          {reading ? (
            <Reading />
          ) : (
            <>
              <Lines rows={talk.call} />
              <Asks talk={talk} />
              <div className="mt-2.5">
                <Hint small>{talk.made ? "AI가 이 고객에 맞춰 써 둔 말이에요. 편하게 바꿔 말해도 돼요." : "편하게 바꿔 말해도 돼요."}</Hint>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

const Reading = () => (
  <div role="status" aria-busy="true" className="mt-3 grid gap-3">
    <span className="sr-only">전할 말을 불러오는 중이에요.</span>
    {["w-full", "w-11/12", "w-full", "w-3/5"].map((width, at) => (
      <Skeleton key={at} className={`h-5 ${width}`} />
    ))}
  </div>
);

export const Lines = ({ rows }: { rows: Talk["call"] }) => (
  <dl>
    {rows.map(({ label, text }, at) => (
      <div key={at} className="grid grid-cols-[52px_minmax(0,1fr)] gap-3 border-b border-wedly-bd py-2.5 last:border-b-0 max-[861px]:grid-cols-1 max-[861px]:gap-0">
        <dt className="text-wedly-tablehead font-bold leading-[22px] text-wedly-accent-ink">{label}</dt>
        <dd className="break-keep text-wedly-section leading-[22px] text-wedly-t1">{text}</dd>
      </div>
    ))}
  </dl>
);

const Asks = ({ talk }: { talk: Talk }) =>
  talk.asks.length > 0 ? (
    <Fold title="고객이 이렇게 말하면">
      <dl className="grid gap-2 pt-2">
        {talk.asks.map(({ q, a }, at) => (
          <div key={at}>
            <dt className="break-keep text-wedly-sub font-semibold text-wedly-t1">{`“${q}”`}</dt>
            <dd className="break-keep text-wedly-sub text-wedly-t2">{a}</dd>
          </div>
        ))}
      </dl>
    </Fold>
  ) : null;

const mmss = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

/** 통화 중. 한 말을 눌러 지워 가며 다음 할 말을 본다. */
export function LiveBox({ talk, company, since, said, onSaid, onEnd, children }: { talk: Talk; company: string; since: number; said: number[]; onSaid: (said: number[]) => void; onEnd: () => void; children?: ReactNode }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const next = talk.call.findIndex((_, at) => !said.includes(at));
  return (
    <>
    <section aria-label="통화 중" className="mt-4 rounded-wedly-card border-2 border-wedly-accent bg-white px-5 pb-5 pt-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-wedly-accent motion-safe:animate-pulse" />
        <h3 className="min-w-0 flex-1 break-keep text-wedly-section font-bold text-wedly-t1">{company.trim() ? `${company} 대표님과 통화 중` : "고객과 통화 중"}</h3>
        <span role="timer" className="text-wedly-value font-bold tabular-nums text-wedly-t1">
          {mmss(now - since)}
        </span>
      </div>
      <ul className="mt-3">
        {talk.call.map(({ label, text }, at) => {
          const done = said.includes(at);
          return (
            <li key={at}>
              <button
                type="button"
                aria-pressed={done}
                onClick={() => onSaid(done ? said.filter((one) => one !== at) : [...said, at])}
                className={`grid w-full grid-cols-[28px_minmax(0,1fr)] items-start gap-3 rounded-wedly-btn p-3 text-left transition-colors motion-reduce:transition-none hover:bg-wedly-bg-page ${at === next ? "bg-wedly-bg-page" : ""} ${RING}`}
              >
                <Check on={done} className="size-[26px]" />
                <span className="min-w-0">
                  <span className="block text-wedly-tablehead font-bold text-wedly-accent-ink">{label}</span>
                  <span className={`block break-keep text-[17px] leading-[25px] ${done ? "text-wedly-t2" : "text-wedly-t1"} ${at === next ? "font-semibold" : ""}`}>{text}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <Asks talk={talk} />
    </section>
    <Acts>
      <MainButton onClick={onEnd}>통화 끝냄</MainButton>
      <Hint>말한 것은 눌러서 지워 가세요. 다 안 눌러도 끝낼 수 있어요.</Hint>
    </Acts>
    {children}
    </>
  );
}

export const CopyButton = ({ onCopy, name = "복사", label }: { onCopy: () => void; name?: string; label?: string }) => (
  <button type="button" aria-label={label} onClick={onCopy} className={COPY_BUTTON}>
    {name}
  </button>
);
