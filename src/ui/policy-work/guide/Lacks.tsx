// 모자란 것: 물어볼 답과 받을 서류. 표시한 값(value)은 밖에서 들고 있고, 펼친 줄만 여기서 기억한다.
import { useState } from "react";
import { RiAlarmWarningLine, RiCheckLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Chip } from "@wedly/ui-shared/design/chip";
import { cx } from "@wedly/ui-shared/design/cx";
import { longDay } from "../work-format";
import { Lead, Mark, Save, Sheet } from "../kit";
import { NONE } from "./guide-format";
import type { Day, GuideLack } from "./guide-types";
import { badAnswer, finishWhy, GOT, lineName, markedCount, openPaper, orderLacks, pickAnswer, showLater, type Marks, type OpenPick } from "./lack-state";

const MISSING = "break-keep text-body-regular text-text-secondary";

/** 서류가 어떻게 생겼는지 보여 주는 그림. 꼭 보여야 하는 글자만 색으로 칠한다. */
function PaperPic({ name, look }: { name: string; look: string[] }) {
  return (
    <figure aria-label={`${name}에서 볼 곳: ${look.join(", ")}`} className="rounded-2lg border border-border-card bg-background-secondary-default p-3">
      <div className="mx-auto max-w-[220px] rounded-md border border-border-card bg-background-inner-default px-3.5 py-3">
        <p className="text-center text-body-2-semibold text-text-primary">{name}</p>
        <div aria-hidden className="mx-auto mt-1.5 h-px w-12 bg-separator-border" />
        <ul className="mt-2.5 flex flex-col gap-2">
          {look.map((x, i) => (
            <li key={x} className="flex items-center gap-2">
              <span className="break-keep rounded-md bg-accent-50 px-1.5 py-0.5 text-caption-1-semibold text-accent-600">{x}</span>
              <span aria-hidden className={cx("h-1.5 min-w-4 flex-1 rounded-full bg-background-tertiary-default", i % 2 === 1 && "mr-6")} />
            </li>
          ))}
        </ul>
        <div aria-hidden className="mt-2.5 flex flex-col gap-1.5">
          <span className="h-1.5 rounded-full bg-background-tertiary-default" />
          <span className="mr-10 h-1.5 rounded-full bg-background-tertiary-default" />
        </div>
      </div>
      <figcaption className="mt-2 break-keep text-center text-body-2-regular text-text-secondary">파란 글자가 모두 보이면 맞는 서류입니다.</figcaption>
    </figure>
  );
}

/** 이름 아래 한 줄. 서류는 받는 곳을 꼭 적고, 까닭이 같은 말이면 한 번만 적는다. 받는 곳을 모르면 까닭이라도 적는다. */
function whyText(item: GuideLack): string {
  if (item.kind === "ask") return item.why ?? NONE;
  const from = item.paper?.from;
  if (!from) return item.why ?? `쓰는 까닭은 아직 ${NONE}`;
  const where = from === "대표님" ? "대표님께 받습니다." : `${from}에서 받습니다.`;
  return [...new Set([item.why, where])].filter(Boolean).join(" ");
}

export function LackRow({ item, n, open, onOpen, value, onValue, busy, due }: { item: GuideLack; n: number; open: boolean; onOpen: () => void; value?: string; onValue?: (v: string | null) => void; busy?: boolean; due?: string }) {
  const done = Boolean(value);
  const paper = item.kind === "paper" ? item.paper : null;
  const noFrom = item.kind === "paper" && !paper?.from;
  const why = whyText(item);
  const how = paper?.how ?? [];
  const look = paper?.look ?? [];
  return (
    <li className="py-3.5">
      <div className="flex items-start gap-3">
        {done ? (
          <span role="img" aria-label="끝남" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-50 text-accent-600">
            <RiCheckLine aria-hidden className="size-4" />
          </span>
        ) : (
          <Mark n={n} />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="break-keep text-body-semibold text-text-primary">{lineName(item, Boolean(onValue))}</p>
            <Chip variant="caption" color={item.kind === "ask" ? "purple" : "neutral"}>
              {item.kind === "ask" ? "물어볼 것" : "받을 서류"}
            </Chip>
          </div>
          {why && <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">{why}</p>}
          {noFrom && due && <p className="mt-0.5 break-keep text-body-2-regular tabular-nums text-text-secondary">{due}</p>}
          {noFrom && <p className="mt-0.5 break-keep text-body-2-regular text-status-orange-text">받는 곳 확인 필요</p>}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {onValue &&
              item.kind === "ask" &&
              [item.ask.good, ...(item.ask.bad ? [item.ask.bad] : [])].map((v) => (
                <Button key={v} size="small" variant={value === v ? "primary" : "secondary"} aria-pressed={value === v} disabled={busy} onClick={() => onValue(pickAnswer(value, v))} className="max-sm:h-10">
                  {v}
                </Button>
              ))}
            {onValue && item.kind === "paper" && (
              <Button size="small" variant={done ? "primary" : "secondary"} aria-pressed={done} disabled={busy} leadingIcon={RiCheckLine} onClick={() => onValue(done ? null : GOT)} className="max-sm:h-10">
                받았어요
              </Button>
            )}
            {item.kind === "paper" && (
              <Button size="small" variant="ghost" aria-expanded={open} onClick={onOpen} className="max-sm:h-10">
                {open ? "받는 방법 닫기" : "받는 방법 보기"}
              </Button>
            )}
          </div>
        </div>
      </div>
      {open && item.kind === "paper" && (
        <div className="mt-3 grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_252px] sm:pl-9">
          {how.length ? (
            <ol className="flex flex-col">
              {how.map((t, i) => (
                <li key={t} className="relative flex gap-3 pb-4 last:pb-0">
                  {i < how.length - 1 && <span aria-hidden className="absolute bottom-0 left-[11px] top-7 w-0.5 rounded-full bg-background-tertiary-default" />}
                  <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-background-tertiary-default text-caption-1-semibold tabular-nums text-text-primary">
                    {i + 1}
                  </span>
                  <p className="min-w-0 break-keep pt-0.5 text-body-regular text-text-primary">{t}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className={MISSING}>받는 방법은 아직 자료에 없음</p>
          )}
          {look.length ? <PaperPic name={item.name} look={look} /> : <p className={MISSING}>맞는 서류인지 볼 글자는 아직 자료에 없음</p>}
        </div>
      )}
    </li>
  );
}

/** 목록 아래 끝내기 줄. 안 되는 답을 고르면 그 정책을 끝내는 줄로 바뀐다. */
export function LackFoot({ bad, label, why, later, onFinish, onLater, busy }: { bad?: string; label: string; why?: string; later: Day | null; onFinish?: (bad?: string) => void; onLater?: () => void; busy?: boolean }) {
  if (bad)
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-separator-border pt-4">
        <p className="flex w-full items-start gap-1.5 break-keep text-body-regular text-status-rose-text">
          <RiAlarmWarningLine aria-hidden className="mt-0.5 size-4 shrink-0" />
          「{bad}」이면 이 정책은 신청할 수 없습니다. 다음 정책을 준비하세요.
        </p>
        {onFinish && (
          <Button variant="secondary" disabled={busy} onClick={() => onFinish(bad)} className="h-10 px-4 max-sm:w-full">
            이 정책 끝내기
          </Button>
        )}
      </div>
    );
  if (!onFinish) return null;
  return (
    <Save label={label} why={why} busy={busy} onClick={() => onFinish()}>
      {later && (
        <Button variant="secondary" disabled={busy} onClick={onLater} className="h-10 px-4 max-sm:w-full">
          못 받은 것은 {longDay(later)}에 확인하기
        </Button>
      )}
    </Save>
  );
}

/** 모자란 것. onValue 가 있으면 받은 것을 하나씩 표시하고, 없으면 읽기만 한다. 저장하는 동안에는 busy 로 단추를 잠근다. */
export function Lacks({
  items,
  title,
  n,
  value = {},
  onValue,
  label,
  lock,
  onFinish,
  laterDay,
  onLater,
  busy,
  due,
}: {
  items: GuideLack[];
  title: string;
  n?: number;
  value?: Marks;
  onValue?: (id: string, value: string | null) => void;
  label?: string;
  lock?: string;
  onFinish?: (bad?: string) => void;
  laterDay?: Day | null;
  onLater?: () => void;
  busy?: boolean;
  /** 언제까지 받아야 하는지. 받는 곳을 모르는 서류 줄에만 적는다. */
  due?: string;
}) {
  const lines = orderLacks(items);
  const [pick, setPick] = useState<OpenPick>({ pick: null, got: null });
  const open = openPaper(lines, value, pick);
  const count = markedCount(lines, value);
  return (
    <Sheet>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Lead n={n}>{title}</Lead>
        {onValue && (
          <span className="text-body-medium tabular-nums text-text-secondary">
            {count}/{lines.length}
          </span>
        )}
      </div>
      {lines.length === 0 && <p className={cx("mt-2", MISSING)}>더 물어보거나 받을 것이 자료에 없습니다. 조건 목록에서 확인하세요.</p>}
      <ul className="-mb-1 mt-1 divide-y divide-separator-border">
        {lines.map((x, i) => (
          <LackRow
            key={x.id}
            item={x}
            n={i + 1}
            open={open === x.id}
            onOpen={() => setPick({ pick: open === x.id ? "" : x.id, got: null })}
            busy={busy}
            due={due}
            value={value[x.id]}
            onValue={
              onValue
                ? (v) => {
                    if (x.kind === "paper") setPick({ pick: open, got: v ? x.id : null });
                    onValue(x.id, v);
                  }
                : undefined
            }
          />
        ))}
      </ul>
      {onValue && (
        <LackFoot
          bad={badAnswer(lines, value)}
          label={label!}
          why={finishWhy(lock, count, lines.length)}
          later={onLater && showLater(lock, count, lines.length, laterDay) ? laterDay! : null}
          onFinish={onFinish}
          onLater={onLater}
          busy={busy}
        />
      )}
    </Sheet>
  );
}
