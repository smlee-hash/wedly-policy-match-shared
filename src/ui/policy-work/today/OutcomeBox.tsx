"use client";

// 결과 고르기 — 하나를 누르면 저장되고 다음 고객이 나온다. 적을 것이 있는 결과는 그 자리에서 칸이 열린다.
import { useState, type ReactNode } from "react";
import { addDays } from "../../../serve/policy-deadline/business-days";
import { AREA, bringIntoView, FIELD, focusField, Hint, Labeled, MainButton, MissText } from "./JobBits";
import { PLAIN_BUTTON, PRESS, RING, SMALL_BUTTON } from "./TodayBits";
import { TodayIcon } from "./TodayIcon";
import { DECLINE_CHOICES, isMiss, LOST_CHOICES, quickWhens, type Miss, type Out, type OutForm, type OutInput, type OutPlace, type SavePlan } from "./today-outs";
import { clockText, longDayWeek, unbroken } from "./today-text";

const TILE = { good: "bg-wedly-bg-green text-wedly-green-ink", wait: "bg-wedly-bg-yellow text-wedly-t1", stop: "bg-wedly-bg-red text-wedly-red-ink" };
export const SAVE_NEXT = "저장하고 다음 고객";

/** 적은 값으로 저장할 것을 만든다. 틀린 칸이 있으면 그 칸을 가리키고 null. */
export type MakePlan = () => SavePlan | null;

interface FormProps {
  place: OutPlace;
  input: OutInput;
  saving: boolean;
  onInput: (patch: Partial<OutInput>) => void;
  onSave: (plan: SavePlan) => void;
  /** 결과마다 더 보일 것(고객에게 알릴 글). 주면 저장 단추까지 대신 그린다. */
  extra?: (out: Out, make: MakePlan) => ReactNode;
}
export interface OutcomeBoxProps extends FormProps {
  title: string;
  note?: string;
  outs: Out[];
  /** 지금 칸이 열린 결과. */
  openId: string | null;
  /** 카드 끝까지 바탕을 깔아 여기를 고르라고 알린다. */
  hi?: boolean;
  onOpen: (id: string | null) => void;
  onAsk?: () => void;
}

export function OutcomeBox({ title, note, outs, openId, hi, onOpen, onAsk, ...form }: OutcomeBoxProps) {
  const { input, saving, onSave } = form;
  const open = outs.find((out) => out.id === openId && out.form) ?? null;
  const press = (out: Out) => {
    if (out.ask) return onAsk?.();
    if (out.form) return onOpen(openId === out.id ? null : out.id);
    const made = out.save(input);
    if (!isMiss(made)) onSave(made);
  };
  return (
    <section className={hi ? "-mx-6 mt-5 border-t-2 border-wedly-accent bg-wedly-bg-page px-6 py-4 max-[861px]:-mx-4 max-[861px]:px-4" : "mt-5 border-t border-wedly-bd pt-4"}>
      <h3 className="text-wedly-sub font-bold text-wedly-t1">{title}</h3>
      {note && <Hint>{note}</Hint>}
      <div className="mt-3 grid grid-cols-3 gap-2 max-[1180px]:grid-cols-2 max-[861px]:grid-cols-1">
        {outs.map((out) => (
          <button
            key={out.id}
            type="button"
            disabled={saving}
            aria-expanded={out.form ? openId === out.id : undefined}
            onClick={() => press(out)}
            className={`flex min-h-16 items-start gap-2.5 rounded-wedly-inner border border-wedly-bd bg-white px-3 py-2.5 text-left transition-colors hover:border-wedly-bd-blue disabled:opacity-50 aria-expanded:border-wedly-accent aria-expanded:ring-1 aria-expanded:ring-wedly-accent ${RING}`}
          >
            <span className={`mt-px grid size-6 shrink-0 place-items-center rounded-lg ${TILE[out.tone]}`}>
              <TodayIcon name={out.icon} size={14} />
            </span>
            <span className="min-w-0">
              <span className="block break-keep text-wedly-section font-semibold text-wedly-t1">{out.title}</span>
              <span className="block break-keep text-wedly-tablehead text-wedly-t2">{out.note}</span>
            </span>
          </button>
        ))}
      </div>
      {open && <FormPane key={open.id} {...form} out={open} />}
    </section>
  );
}

const ASKS: Record<OutForm, string> = {
  when: "언제 다시 할까요?",
  memo: "무엇이 달라졌나요?",
  reason: "왜 안 하겠다고 했나요?",
  won: "얼마로 뽑혔나요?",
  lost: "왜 떨어졌나요?",
  money: "언제, 얼마가 들어왔나요?",
  day: "언제였나요?",
  missed: "전화를 안 받으면 이 문자를 남겨 두세요",
};

export function FormPane({ out, ask, place, input, saving, onInput, onSave, extra }: FormProps & { out: Out; ask?: string }) {
  const [miss, setMiss] = useState<Miss | null>(null);
  const [picking, setPicking] = useState(!!input.day);
  const form = out.form!;
  const edit = (patch: Partial<OutInput>) => {
    setMiss(null);
    onInput(patch);
  };
  const make = (over: Partial<OutInput> = {}): SavePlan | null => {
    const made = out.save({ ...input, ...over });
    if (!isMiss(made)) return made;
    setMiss(made);
    focusField(`job-${made.field}`);
    return null;
  };
  const save = (over?: Partial<OutInput>) => {
    const made = make(over);
    if (made) onSave(made);
  };
  const mark = (field: keyof OutInput) => ({ id: `job-${field}`, "aria-invalid": miss?.field === field, "aria-describedby": miss ? "job-miss" : undefined });
  const { today } = place;
  const handed = extra?.(out, make);
  const title = ask ?? (form === "memo" ? `${out.title} — ${ASKS.memo}` : form === "money" && place.line.kind === "paid" ? "언제 들어왔나요?" : ASKS[form]);
  const amountHint = (form === "money" || form === "won") && input.amount && !input.noMoney ? "금액이 다르면 고쳐 주세요." : null;
  const hint = amountHint ?? (out.id === "changed" ? "적어 두면 새로 맞는 지원금을 찾아 드려요." : null);

  return (
    <div ref={bringIntoView} className="mt-3 rounded-wedly-inner border border-wedly-bd-blue bg-white p-4">
      <h4 className="text-wedly-sub font-bold text-wedly-t1">{title}</h4>
      {form === "when" && (
        <>
          <div className="mt-2 flex flex-wrap gap-2">
            {quickWhens(place).map(({ key, name, day, time }) => (
              <button key={key} type="button" disabled={saving} onClick={() => save({ day, time })} className={`${PLAIN_BUTTON} flex-col !gap-0 py-1.5 max-[861px]:w-full`}>
                {name}
                <span className="text-wedly-hint font-medium text-wedly-t2">{`${longDayWeek(day)} ${clockText(time)}`}</span>
              </button>
            ))}
            <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)} className={`${PLAIN_BUTTON} max-[861px]:w-full`}>
              날짜 고르기
            </button>
          </div>
          {picking && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Labeled id="job-day" label="날짜">
                <input {...mark("day")} type="date" min={addDays(today, 1)} value={input.day} onChange={({ target }) => edit({ day: target.value })} className={FIELD} />
              </Labeled>
              <Labeled id="job-time" label="시각">
                <input {...mark("time")} type="time" value={input.time} onChange={({ target }) => edit({ time: target.value })} className={FIELD} />
              </Labeled>
              <MainButton disabled={saving} onClick={() => save()}>
                이 날짜로 저장
              </MainButton>
            </div>
          )}
        </>
      )}
      {form === "reason" && <Choices choices={DECLINE_CHOICES} value={null} saving={saving} onPick={(reason) => save({ reason })} />}
      {form === "lost" && <Choices choices={LOST_CHOICES} value={input.reason} saving={saving} onPick={(reason) => edit({ reason })} />}
      {form === "memo" && <textarea {...mark("memo")} aria-label={title} rows={2} maxLength={1000} value={input.memo} onChange={({ target }) => edit({ memo: target.value })} className={`mt-2 ${AREA}`} />}
      {(form === "money" || form === "day" || form === "won") && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          {form !== "won" && (
            <Labeled id="job-day" label={form === "money" ? "들어온 날" : "날짜"}>
              <input {...mark("day")} type="date" max={today} value={input.day} onChange={({ target }) => edit({ day: target.value })} className={FIELD} />
            </Labeled>
          )}
          {form !== "day" && (
            <Labeled id="job-amount" label={form === "won" ? "뽑힌 금액(만 원)" : "들어온 금액(만 원)"}>
              <input
                {...mark("amount")}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                disabled={form === "won" && input.noMoney}
                value={input.amount}
                onChange={({ target }) => edit({ amount: target.value })}
                className={`${FIELD} tabular-nums disabled:bg-wedly-bg-gray`}
              />
            </Labeled>
          )}
        </div>
      )}
      {form === "won" && (
        <label className={`mt-2 inline-flex items-center gap-2 text-wedly-sub text-wedly-t1 ${PRESS}`}>
          <input type="checkbox" checked={input.noMoney} onChange={({ target }) => edit({ noMoney: target.checked })} className="size-4 accent-wedly-accent" />
          돈으로 받는 지원이 아니에요
        </label>
      )}
      <MissText id="job-miss" text={miss?.error ?? null} />
      {handed ??
        (form === "when" || form === "reason" || form === "missed" ? null : (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <MainButton disabled={saving} onClick={() => save()}>
              {SAVE_NEXT}
            </MainButton>
            {hint && <Hint>{hint}</Hint>}
          </div>
        ))}
    </div>
  );
}

function Choices({ choices, value, saving, onPick }: { choices: { value: string; label: string }[]; value: string | null; saving: boolean; onPick: (value: string) => void }) {
  return (
    <div role="group" aria-label="이유" id="job-reason" tabIndex={-1} className="mt-2 flex flex-wrap gap-1.5 focus:outline-none">
      {choices.map((one) => (
        <button
          key={one.value}
          type="button"
          disabled={saving}
          aria-pressed={value === null ? undefined : value === one.value}
          onClick={() => onPick(one.value)}
          className={`${SMALL_BUTTON} aria-pressed:border-wedly-accent aria-pressed:bg-wedly-bg-blue aria-pressed:text-wedly-accent-ink`}
        >
          {unbroken(one.label)}
        </button>
      ))}
    </div>
  );
}
