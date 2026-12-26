"use client";
// 조각들이 같이 쓰는 모양 — 머리 · 칸 · 고르는 단추 · 파일 고르기 · 저장 실패 · 권한 없음.
import { type ReactNode, type Ref, type RefObject, useEffect, useId, useRef, useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass } from "../policy-deadline/classes";
import { IconTile } from "../policy-work/BenchParts";
import { pillClass, Tag } from "../policy-work/WorkBits";
import { COPY } from "./copy";
import { fileProblem, fileUrl, type PickedFile } from "./journey-api";
import type { CaseCtx, SaveFrom, Saver } from "./types";

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";
export const BUTTON = buttonClass("secondary", "sm", cn("shrink-0 whitespace-nowrap", TOUCH));
/** 단추가 사라지는 자리에서 초점을 받는 구역. */
export const HOLD = "focus:outline-none";
/** 단계 안의 한 묶음. 앞 묶음과는 선으로 나눈다. */
export const BLOCK = "grid min-w-0 gap-4 border-t border-wedly-bd p-4 break-keep [overflow-wrap:anywhere] first:border-t-0";
export const LABEL = "text-wedly-tablehead text-wedly-t2";
export const HINT = "text-wedly-hint text-wedly-t2";
export const SUB = "text-wedly-sub text-wedly-t2";
export const INPUT =
  "w-full rounded-wedly-input border border-wedly-bd bg-white px-3 py-1.5 text-wedly-sub max-sm:text-base text-wedly-t1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent aria-[invalid=true]:border-wedly-red-ink";

/** 빠진 칸. `true` 면 흐린 저장 단추가 이 칸을 찾아오고, 글이면 그 단추를 누른 뒤라 테두리와 까닭까지 알린다. */
export type Lack = boolean | string;
export const lackOf = (empty: boolean, missed: string): Lack => (empty && missed ? missed : empty);
const lackBorder = (empty: Lack | undefined) => typeof empty === "string" && "border-wedly-red-ink";
const spoken = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;

/** 빠진 까닭. 눈으로는 저장 단추 옆에서 읽고, 화면 낭독기는 그 칸에서 듣는다. */
const LackWhy = ({ id, empty }: { id: string; empty: Lack | undefined }) =>
  typeof empty === "string" && (
    <span id={`${id}-why`} className="sr-only">
      {empty}
    </span>
  );

/** 한 묶음의 적는 칸. 저장하는 동안 잠가, 보낸 글과 화면의 글이 어긋나지 않게 한다. */
export function EditBlock({ box, busy, children }: { box?: Ref<HTMLFieldSetElement>; busy: boolean; children: ReactNode }) {
  return (
    <fieldset ref={box} role="none" disabled={busy} tabIndex={-1} className={cn(BLOCK, HOLD)}>
      {children}
    </fieldset>
  );
}

/** 물음 머리: 아이콘 타일 + 물음 + 설명 한 줄. */
export function StageHead({ icon, title, sub, tag }: { icon: ReactNode; title: string; sub?: ReactNode; tag?: string }) {
  return (
    <div className="flex items-start gap-3">
      <IconTile>{icon}</IconTile>
      <div className="grid min-w-0 gap-0.5">
        <h2 className="flex flex-wrap items-center gap-2 break-keep text-wedly-section font-semibold text-wedly-t1">
          {title}
          {tag && <Tag tone="blue">{tag}</Tag>}
        </h2>
        {sub && <p className="break-keep text-wedly-sub text-wedly-t2">{sub}</p>}
      </div>
    </div>
  );
}

interface FieldProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "data-empty"?: true;
}

/** 이름표가 붙은 칸. `hint` 는 칸 아래 작은 글이고 화면 낭독기가 함께 읽는다. */
export function Field({ label, hint, empty, children }: { label: string; hint?: string; empty?: Lack; children: (props: FieldProps) => ReactNode }) {
  const id = useId();
  const missed = typeof empty === "string";
  return (
    <div className="grid min-w-0 justify-items-start gap-1">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {children({
        id,
        "aria-describedby": spoken(missed && `${id}-why`, hint && `${id}-hint`),
        "aria-invalid": missed || undefined,
        "data-empty": !!empty || undefined,
      })}
      <LackWhy id={id} empty={empty} />
      {hint && (
        <p id={`${id}-hint`} className={HINT}>
          {hint}
        </p>
      )}
    </div>
  );
}
export function TextField({
  label,
  hint,
  value,
  max,
  rows = 2,
  placeholder,
  empty,
  focusHere,
  boxRef,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  max: number;
  /** 1이면 한 줄 칸. */
  rows?: number;
  placeholder?: string;
  empty?: Lack;
  /** 이 칸이 나타날 때 초점을 옮긴다. */
  focusHere?: boolean;
  /** 부르는 쪽이 직접 초점을 줄 때. */
  boxRef?: RefObject<(HTMLInputElement & HTMLTextAreaElement) | null>;
  onChange: (value: string) => void;
}) {
  const own = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const box = boxRef ?? own;
  useEffect(() => {
    if (focusHere) box.current?.focus();
  }, [focusHere, box]);
  return (
    <Field label={label} hint={hint} empty={empty}>
      {(ids) => {
        const shared = {
          ...ids,
          ref: box,
          value,
          maxLength: max,
          placeholder,
          onChange: (event: { target: { value: string } }) => onChange(event.target.value),
        };
        return rows === 1 ? <input type="text" {...shared} className={cn(INPUT, TOUCH)} /> : <textarea rows={rows} {...shared} className={INPUT} />;
      }}
    </Field>
  );
}

export function DayField({
  label,
  hint,
  value,
  max,
  empty,
  focusAt = 0,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  max: string;
  empty?: Lack;
  /** 오를 때마다 초점을 이 칸으로 옮긴다. 0이면 옮기지 않는다. */
  focusAt?: number;
  onChange: (value: string) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusAt > 0) box.current?.focus();
  }, [focusAt]);
  return (
    <Field label={label} hint={hint} empty={empty}>
      {(ids) => (
        <input
          {...ids}
          ref={box}
          type="date"
          value={value}
          max={max}
          onChange={(event) => onChange(event.target.value)}
          className={cn(INPUT, "w-auto", TOUCH)}
        />
      )}
    </Field>
  );
}

/** 알약 단추 묶음. 하나만 고르는지 여럿을 고르는지는 부르는 쪽이 `on` 으로 정한다. */
export function Pills<Key extends string>({
  label,
  caption,
  options,
  on,
  empty,
  onPick,
}: {
  /** 화면 낭독기가 읽는 묶음 이름. */
  label: string;
  /** 묶음 위에 보이는 이름. 물음 바로 아래 묶음이면 비운다. */
  caption?: string;
  options: readonly { key: Key; name: string }[];
  on: (key: Key) => boolean;
  empty?: Lack;
  onPick: (key: Key) => void;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-1">
      {caption && <span className={LABEL}>{caption}</span>}
      <LackWhy id={id} empty={empty} />
      <div role="group" aria-label={label} aria-describedby={spoken(typeof empty === "string" && `${id}-why`)} className="flex flex-wrap gap-1">
        {options.map(({ key, name }) => (
          <button key={key} type="button" aria-pressed={on(key)} data-empty={!!empty || undefined} onClick={() => onPick(key)} className={cn(pillClass(on(key)), lackBorder(empty))}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 파일 하나 고르기. 올리는 것은 저장할 때다. */
export function FilePick({
  label,
  hint,
  picked,
  upload,
  empty,
  onPick,
}: {
  label: string;
  hint?: string;
  picked: PickedFile | null;
  /** 이미 올라간 파일을 여는 주소의 앞부분. */
  upload: string;
  empty?: Lack;
  onPick: (picked: PickedFile) => void;
}) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState("");
  return (
    <div role="group" aria-labelledby={id} className="grid min-w-0 justify-items-start gap-1">
      <span id={id} className={LABEL}>
        {label}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          data-empty={!!empty || undefined}
          aria-describedby={spoken(typeof empty === "string" && `${id}-why`, !wrong && hint && `${id}-hint`)}
          onClick={() => box.current?.click()}
          className={cn(BUTTON, lackBorder(empty))}
        >
          {picked ? COPY.pickOther : COPY.pickFile}
        </button>
        <LackWhy id={id} empty={empty} />
        {picked?.id ? (
          <a href={fileUrl(upload, picked.id)} target="_blank" rel="noreferrer" className={cn("min-w-0 text-wedly-sub text-wedly-accent-ink underline underline-offset-[3px]", FOCUS)}>
            {picked.name}
          </a>
        ) : (
          <span className={SUB}>{picked?.name ?? COPY.noFile}</span>
        )}
      </div>
      <input
        ref={box}
        type="file"
        tabIndex={-1}
        aria-hidden
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // 같은 파일을 다시 골라도 바뀐 것으로 알게 비운다.
          event.target.value = "";
          if (!file) return;
          const problem = fileProblem(file);
          setWrong(problem);
          if (!problem) onPick({ name: file.name, id: null, file });
        }}
      />
      {wrong ? (
        <p role="alert" className="text-wedly-hint text-wedly-red-ink">
          {wrong}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className={HINT}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

/** 저장하지 못한 까닭과 다음에 할 한 가지. `from` 은 이 줄이 놓인 자리다. */
export function SaveProblemLine({ saver, from = "form" }: { saver: Saver; from?: SaveFrom }) {
  const { problem } = saver;
  if (problem?.from !== from) return null;
  const run = problem.stale ? saver.showNow : problem.again;
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
      <p role="alert" className="min-w-0 break-keep text-wedly-sub text-wedly-red-ink">
        {problem.text}
      </p>
      {run && (
        <button type="button" disabled={saver.busy} onClick={run} className={BUTTON}>
          {problem.stale ? COPY.showNow : COPY.saveAgain}
        </button>
      )}
    </div>
  );
}

/** 방금 저장한 줄 끝의 「되돌리기」. 되돌릴 수 없으면 그리지 않는다. */
export function UndoButton({ saver, name }: { saver: Saver; name: string }) {
  if (!saver.last) return null;
  return (
    <button type="button" aria-label={`${name} ${COPY.undo}`} disabled={saver.busy} onClick={() => saver.undo()} className={BUTTON}>
      {COPY.undo}
    </button>
  );
}

/** 저장할 권한이 없는 사람에게 — 적는 칸 대신 왜 못 적는지와 할 수 있는 일. */
export function ViewOnly({ text, onOpenList }: { text: string; onOpenList?: () => void }) {
  return (
    <div className={BLOCK}>
      <div className="flex flex-wrap items-center gap-2">
        <Tag>{COPY.viewOnly}</Tag>
        <p className={cn("min-w-0", SUB)}>{text}</p>
      </div>
      {onOpenList && (
        <button type="button" onClick={onOpenList} className={cn(BUTTON, "justify-self-start")}>
          {COPY.openList}
        </button>
      )}
    </div>
  );
}

const SLOW_MS = 5000;

/** 저장한 뒤 새 단계를 기다리는 동안. 오래 걸리면 다시 읽는 단추를 보인다. */
export function Settling({ ctx }: { ctx: CaseCtx }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="flex flex-wrap items-center gap-2 p-4">
      <p role="status" className={SUB}>
        {COPY.saved}
      </p>
      {slow && (
        <button type="button" onClick={ctx.saver.showNow} className={BUTTON}>
          {COPY.readAgain}
        </button>
      )}
    </div>
  );
}

/** 못 읽었거나 옛 내용을 보이는 중. 적는 칸은 이것과 상관없이 그린다 — 못 읽었다고 적지 못하게 하지 않는다. */
export function ReadProblemLine({ ctx }: { ctx: CaseCtx }) {
  if (ctx.read.status !== "error" && !ctx.read.behind) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-wedly-bd p-4 first:border-t-0">
      <p role="alert" className={SUB}>
        {COPY.readFailed}
      </p>
      <button type="button" onClick={ctx.read.reload} className={BUTTON}>
        {COPY.readAgain}
      </button>
    </div>
  );
}
