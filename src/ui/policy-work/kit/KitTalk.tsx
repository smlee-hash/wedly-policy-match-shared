"use client";

// 고객과 나눈 이야기와 대표님께 하는 말. 전화로 설명하고, 카카오톡으로 정리해서 한 번 더 보낸다.
import { useState, type ReactNode } from "react";
import { RiCalendarScheduleLine, RiChatSmile3Line, RiCheckLine, RiFileCopyLine, RiKakaoTalkLine, RiPhoneLine } from "@remixicon/react";
import { Button, ButtonLink } from "@wedly/ui-shared/design/button";
import { cx } from "@wedly/ui-shared/design/cx";
import { SegmentedControl, SegmentedControlItem } from "@wedly/ui-shared/design/segmented-control";
import { toast } from "@wedly/ui-shared/design/toast";
import { TALK_KINDS } from "../../../serve/policy-duty/today-types";
import { TALK_TEXT } from "../duty-say";
import { talkDayText } from "./kit-text";
import type { CallWords, KakaoWay, TalkNote } from "./kit-types";
import { type KitIcon, Lead, Mark, Panel, Sheet, SIDE_BUTTON } from "./KitBits";

const HOW: Record<TalkNote["how"], { name: string; icon: KitIcon }> = { phone: { name: "전화", icon: RiPhoneLine }, talk: { name: "카톡", icon: RiChatSmile3Line } };

const PROMISE = "고객과 한 약속";

export interface TalkProps {
  /** 최근 것이 앞이다. */
  talks: readonly TalkNote[];
  promise: string | null;
  today: string;
}

const BLANK = {
  failed: "연락 기록을 읽지 못했습니다. 화면을 새로 고쳐 주세요.",
  nobody: "어느 고객인지 정하면 나눈 이야기가 여기에 나옵니다.",
} as const;

/** 일을 시작하기 전에 볼 것. 지난번 이야기와 고객과 한 약속. */
export function LastTalk({ talks, promise, today, blank }: TalkProps & { /** 이야기를 모르는 까닭. 못 읽었거나 어느 고객인지 모른다. */ blank?: keyof typeof BLANK }) {
  const last = blank ? undefined : talks.find((talk) => !talk.missed);
  const none = blank ? BLANK[blank] : "아직 나눈 이야기가 없습니다. 이번이 첫 연락입니다.";
  return (
    <Sheet>
      <dl className={cx("grid gap-x-8 gap-y-3", promise && "sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]")}>
        <div className="min-w-0">
          <dt className="flex flex-wrap items-center gap-x-2 text-body-2-regular text-text-secondary">
            지난번 이야기
            {last && (
              <span className="text-body-2-medium tabular-nums text-text-primary">
                {talkDayText(last.day, today)} {HOW[last.how].name}
              </span>
            )}
          </dt>
          <dd className="mt-1 break-keep text-body-regular text-text-primary">{last ? last.text : none}</dd>
        </div>
        {promise && (
          <div className="min-w-0">
            <dt className="text-body-2-regular text-text-secondary">{PROMISE}</dt>
            <dd className="mt-1 break-keep text-body-semibold text-text-primary">{promise}</dd>
          </div>
        )}
      </dl>
    </Sheet>
  );
}

/** 고객과 나눈 이야기 전체. 약속이 있으면 맨 위에 둔다. */
export function Talks({ talks, promise, today }: TalkProps) {
  return (
    <Panel title="지금까지 나눈 이야기" note={talks.length > 1 ? "최근 것이 위에 있습니다." : undefined} flat>
      {promise && (
        <Sheet className="flex items-start gap-2.5">
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-status-orange-background text-status-orange-text">
            <RiCalendarScheduleLine className="size-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="text-body-2-regular text-text-secondary">{PROMISE}</p>
            <p className="break-keep text-body-semibold text-text-primary">{promise}</p>
          </div>
        </Sheet>
      )}
      <Sheet className="py-1">
        {talks.length === 0 && <p className="py-3 text-body-regular text-text-secondary">아직 나눈 이야기가 없습니다.</p>}
        <ul className="divide-y divide-separator-border">
          {talks.map((talk) => {
            const { name, icon: Icon } = HOW[talk.how];
            return (
              <li key={talk.id} className="flex gap-3 py-3">
                <div className="w-20 shrink-0">
                  <p className="text-body-medium tabular-nums text-text-primary">{talkDayText(talk.day, today)}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-body-2-regular text-text-secondary">
                    <Icon aria-hidden className="size-3.5" />
                    {talk.missed ? "못 받음" : name}
                  </p>
                </div>
                <p className="min-w-0 flex-1 break-keep text-body-regular text-text-primary">{talk.text}</p>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </Panel>
  );
}

/** 전화를 걸 수 있는 번호만 남긴다. 숫자가 없으면 번호가 없는 것이다. */
const dialOf = (phone: string | null): string => (phone && /\d/.test(phone) ? phone.replace(/[^\d+]/g, "") : "");

export interface PhoneProps {
  words: Pick<CallWords, "say" | "needs" | "end">;
  /** 고객 자료에 번호가 없으면 null. */
  phone: string | null;
  n?: number;
}

/** 전화로 할 말. 부탁할 것은 이름을 굵게 하고 하나씩 나눈다. */
export function Phone({ words, phone, n }: PhoneProps) {
  const { needs } = words;
  const dial = dialOf(phone);
  return (
    <Sheet>
      <Lead n={n}>전화로 이렇게 말하세요</Lead>
      <div className="mt-3 flex flex-col gap-2">
        {words.say.map((line, i) => (
          <p key={`${i}:${line}`} className="break-keep text-headline-regular text-text-primary">
            {line}
          </p>
        ))}
      </div>
      {needs.length > 0 && (
        <ol className="mt-3.5 divide-y divide-separator-border border-y border-separator-border">
          {needs.map((need, i) => (
            <li key={`${i}:${need.name}`} className="flex items-start gap-3 py-3">
              <Mark n={i + 1} />
              <div className="min-w-0">
                <p className="break-keep text-body-semibold text-text-primary">{need.name}</p>
                <p className="mt-0.5 break-keep text-headline-regular text-text-primary">{need.say}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {words.end && <p className="mt-3.5 break-keep text-headline-regular text-text-primary">{words.end}</p>}
      {dial ? (
        <ButtonLink href={`tel:${dial}`} variant="secondary" leadingIcon={RiPhoneLine} className={cx("mt-4", SIDE_BUTTON)}>
          전화 걸기
        </ButtonLink>
      ) : (
        <p className="mt-4 break-keep text-body-2-regular text-text-secondary">고객사 정보에 전화번호가 없습니다.</p>
      )}
    </Sheet>
  );
}

/** 카톡을 보냈다고 표시하는 단추. */
export function Sent({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Button variant={on ? "primary" : "secondary"} aria-pressed={on} leadingIcon={RiCheckLine} onClick={() => onChange(!on)} className={SIDE_BUTTON}>
      보냈어요
    </Button>
  );
}

/** 글을 줄 나눈 그대로 복사한다. 막히면 성공했다고 말하지 않는다. */
export async function copyKakao(text: string, name: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("카카오톡 글을 복사했습니다.", { description: `${name} 대표님 카톡방에 붙여 넣으세요.` });
  } catch {
    toast.error("카카오톡 글을 복사하지 못했습니다.", { description: "글을 직접 골라 복사해 주세요." });
  }
}

const isWay = (key: unknown): key is KakaoWay => TALK_KINDS.some((kind) => kind === key);

export interface KakaoProps {
  /** 고객 회사 이름. */
  name: string;
  words: Pick<CallWords, "talk">;
  way: KakaoWay;
  onWay: (way: KakaoWay) => void;
  n?: number;
  /** 보낼 글이 없을 때 그 까닭. */
  none?: string;
  /** 복사 단추 옆 「보냈어요」 자리. */
  sent?: ReactNode;
  /** 글 아래, 끝내기 줄 자리. */
  children?: ReactNode;
}

/** 카톡 글. 언제 보내는 글인지에 따라 둘로 나눈다. */
export function Kakao({ name, words, way, onWay, n, none = "지금은 보낼 글이 없습니다.", sent, children }: KakaoProps) {
  const body = words.talk[way];
  return (
    <Sheet>
      <Lead n={n}>{TALK_TEXT[way].title}</Lead>
      <SegmentedControl
        aria-label="카톡 글 고르기"
        selectedKeys={new Set([way])}
        onSelectionChange={(keys) => {
          const [key] = [...keys];
          if (isWay(key)) onWay(key);
        }}
        className="mt-3 max-sm:w-full"
      >
        {TALK_KINDS.map((kind) => (
          <SegmentedControlItem key={kind} id={kind}>
            {TALK_TEXT[kind].pick}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      {body ? (
        <>
          <p className="mt-2.5 break-keep text-body-regular text-text-secondary">{TALK_TEXT[way].note}</p>
          <figure aria-label="카카오톡 글 미리 보기" className="mt-3 overflow-hidden rounded-2lg border border-border-card">
            <figcaption className="flex items-center gap-2 border-b border-border-card px-3.5 py-2.5 text-body-medium text-text-primary">
              <RiKakaoTalkLine aria-hidden className="size-[18px] shrink-0 text-text-secondary" />
              {name} 대표님
            </figcaption>
            <div className="flex justify-end bg-background-secondary-default p-3.5">
              <p className="max-w-[420px] whitespace-pre-wrap break-keep rounded-2lg rounded-tr-none bg-status-yellow-background px-4 py-3.5 text-body-regular text-text-primary">{body}</p>
            </div>
          </figure>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="secondary" leadingIcon={RiFileCopyLine} onClick={() => void copyKakao(body, name)} className={SIDE_BUTTON}>
              카톡 글 복사하기
            </Button>
            {sent}
          </div>
        </>
      ) : (
        <p className="mt-2.5 break-keep text-body-regular text-text-secondary">{none}</p>
      )}
      {children}
    </Sheet>
  );
}

export interface TellProps {
  name: string;
  phone: string | null;
  words: CallWords;
  n?: number;
  /** 카톡 글만 보인다. 전화로 할 말을 앞에서 따로 보여 줄 때 쓴다. */
  only?: boolean;
  sent?: boolean;
  /** 있으면 「보냈어요」 단추가 나온다. */
  onSent?: (on: boolean) => void;
  /** 있으면 안 받을 때 글을 보낸 뒤 다음 근무일에 다시 전화할 일로 넘긴다. `when` 은 「내일」이나 「1월 4일(월)에」. */
  miss?: { when: string; busy?: boolean; run: () => void };
  none?: string;
  children?: ReactNode;
}

/** 말과 글 한 벌. */
export function Tell({ name, phone, words, n, only, sent = false, onSent, miss, none, children }: TellProps) {
  const [way, setWay] = useState<KakaoWay>("after");
  // 안 받을 때 보낼 글이 없으면 미루는 단추도 없다. 그때 끝내기 줄까지 숨기면 일이 막힌다.
  const later = way === "missed" && words.talk.missed ? miss : undefined;
  const kakaoNo = only ? n : n && n + 1;
  return (
    <>
      {!only && <Phone words={words} phone={phone} n={n} />}
      <Kakao
        name={name}
        words={words}
        n={kakaoNo}
        way={way}
        onWay={setWay}
        none={none}
        sent={
          later ? (
            <Button leadingIcon={RiCheckLine} disabled={later.busy} onClick={later.run} className={SIDE_BUTTON}>
              보냈어요, {later.when} 다시 전화하기
            </Button>
          ) : (
            onSent && <Sent on={sent} onChange={onSent} />
          )
        }
      >
        {!later && children}
      </Kakao>
    </>
  );
}
