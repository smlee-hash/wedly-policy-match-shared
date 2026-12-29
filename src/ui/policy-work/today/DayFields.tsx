"use client";

// 고른 결과 바로 아래에 뜨는 작은 입력 칸. 날짜 · 시각 · 금액 · 글 · 하나 고르기를 받아 적은 값만 넘긴다.
import { InputBase, Label, TextField } from "@wedly/ui-shared/design/input";
import { Radio, RadioGroup } from "@wedly/ui-shared/design/radio";
import { isValidDate } from "../../../customer-outcome/judgment";
import { josa } from "../kit";
import { longDay } from "../work-format";
import type { DayField, DayValues } from "./day-types";

type TypedField = Exclude<DayField, { kind: "choice" }>;

const TYPE = { day: "date", time: "time", won: "text", text: "text" } as const;
const WIDTH = { day: "sm:w-48", time: "sm:w-40", won: "sm:w-48", text: undefined } as const;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// 15자리를 넘으면 숫자가 어긋난다.
const DIGITS = /^\d{0,15}$/;

const commas = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** 칸마다 미리 채운 값. */
export function firstValues(fields: readonly DayField[]): DayValues {
  return Object.fromEntries(fields.map((field) => [field.id, field.value]));
}

/** 「12월 29일부터 1월 28일까지」. 해가 다르면 해도 적는다. */
function rangeText(min: string, max: string | null): string {
  if (max === null) return `${longDay(min)}부터`;
  const say = min.slice(0, 4) === max.slice(0, 4) ? longDay : (day: string) => `${day.slice(0, 4)}년 ${longDay(day)}`;
  return `${say(min)}부터 ${say(max)}까지`;
}

/** 칸 하나를 아직 못 끝내는 까닭. 다 됐으면 null. */
function missOf(field: DayField, value: string): string | null {
  const { label } = field;
  const ask = (verb: string) => `${label}${josa(label, "을", "를")} ${verb}.`;
  const about = `${label}${josa(label, "은", "는")}`;
  switch (field.kind) {
    case "day":
      if (!isValidDate(value)) return ask("적으세요");
      return value >= field.min && (field.max === null || value <= field.max) ? null : `${about} ${rangeText(field.min, field.max)} 고를 수 있습니다.`;
    case "time":
      return TIME.test(value) || (field.optional && value === "") ? null : ask("적으세요");
    case "won":
      if (field.optional && value === "") return null;
      if (!/^\d+$/.test(value)) return ask("적으세요");
      return field.zero || Number(value) > 0 ? null : `${about} 0보다 커야 합니다.`;
    case "text":
      return value.trim() ? null : ask("적으세요");
    case "choice":
      return field.choices.some((choice) => choice.value === value) ? null : ask("고르세요");
  }
}

/** 비었거나 범위 밖인 첫 칸의 까닭. 다 됐으면 null. */
export function missingField(fields: readonly DayField[], values: DayValues): string | null {
  for (const field of fields) {
    const miss = missOf(field, values[field.id] ?? "");
    if (miss) return miss;
  }
  return null;
}

function Typed({ field, value, onChange }: { field: TypedField; value: string; onChange: (value: string) => void }) {
  const won = field.kind === "won";
  const take = (typed: string) => {
    if (!won) return onChange(typed);
    // 쉼표 · 빈칸 · 「원」만 뗀다. 소수점이나 부호까지 지우고 받으면 금액이 달라지므로 그런 글은 받지 않는다.
    const digits = typed.replace(/[\s,원]/g, "");
    if (DIGITS.test(digits)) onChange(digits.replace(/^0+(?=\d)/, ""));
  };
  return (
    <TextField value={won ? commas(value) : value} onChange={take} autoComplete="off" className={WIDTH[field.kind]}>
      <Label className="break-keep">{field.label}</Label>
      <InputBase
        type={TYPE[field.kind]}
        min={field.kind === "day" ? field.min : undefined}
        max={field.kind === "day" ? (field.max ?? undefined) : undefined}
        inputMode={won ? "numeric" : undefined}
        placeholder={field.kind === "text" || field.kind === "won" ? field.placeholder : undefined}
        trailingAddon={won ? <span className="shrink-0 text-body-regular text-text-secondary">원</span> : undefined}
        fieldClassName="max-sm:min-h-10"
      />
    </TextField>
  );
}

export function DayFields({ fields, values, onChange }: { fields: readonly DayField[]; values: DayValues; onChange: (id: string, value: string) => void }) {
  if (fields.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-start gap-3">
      {fields.map((field) => {
        const value = values[field.id] ?? "";
        const change = (next: string) => onChange(field.id, next);
        if (field.kind !== "choice") return <Typed key={field.id} field={field} value={value} onChange={change} />;
        return (
          <RadioGroup key={field.id} value={value} onChange={change} className="w-full flex-row flex-wrap gap-x-4 gap-y-1">
            <Label className="w-full break-keep">{field.label}</Label>
            {field.choices.map((choice) => (
              <Radio key={choice.value} value={choice.value} className="min-h-8 break-keep max-sm:min-h-10">
                {choice.label}
              </Radio>
            ))}
          </RadioGroup>
        );
      })}
    </div>
  );
}
