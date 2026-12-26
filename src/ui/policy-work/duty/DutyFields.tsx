// 할 일 판의 적는 칸. 칸의 종류(memo · date · owner · when · result)만 알고 할 일 종류는 모른다.
import type { ReactNode } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { choiceClass } from "../DelayPicker";
import { pillClass } from "../WorkBits";
import { dayWithWeek } from "../work-format";
import { type DutyDraft, type FieldSpec, RESULT_CHOICES, WHEN_CHOICES } from "./duty-form";

const INPUT = cn(
  "w-full min-w-0 rounded-wedly-input border border-wedly-bd bg-white px-3 py-1.5 text-wedly-sub text-wedly-t1 max-sm:text-base",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent",
  TOUCH,
);

function Choices({
  title,
  options,
  picked,
  onPick,
  firstId,
  wide = false,
}: {
  title: string;
  options: readonly { value: string; label: ReactNode }[];
  picked: string;
  onPick: (value: string) => void;
  firstId?: string;
  /** 날짜가 함께 서는 넓은 단추를 두 칸으로 놓는다. */
  wide?: boolean;
}) {
  return (
    <div role="group" aria-label={title} className={wide ? "grid grid-cols-2 gap-2 max-[861px]:grid-cols-1" : "flex flex-wrap gap-1"}>
      {options.map((option, i) => (
        <button
          key={option.value}
          type="button"
          id={i === 0 ? firstId : undefined}
          aria-pressed={picked === option.value}
          onClick={() => onPick(option.value)}
          className={wide ? choiceClass : pillClass(picked === option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function DutyFields({
  specs,
  draft,
  onChange,
  owners,
  ranges,
  days,
  firstId,
}: {
  specs: readonly FieldSpec[];
  draft: DutyDraft;
  onChange: (patch: Partial<DutyDraft>) => void;
  owners: readonly { name: string; count: number }[];
  ranges: Record<"date" | "when", { min?: string; max?: string }>;
  /** 「고객이 말한 때」의 고른 말이 가리키는 날. */
  days: Partial<Record<string, string>>;
  /** 「기록하기」로 열었을 때 초점이 갈 첫 입력의 id. 다른 칸은 뒤에 칸 이름이 붙는다. */
  firstId: string;
}) {
  return specs.map(({ name, label, required }, i) => {
    const id = i === 0 ? firstId : `${firstId}-${name}`;
    const title = (
      <span className={name === "when" || name === "owner" ? "break-keep text-wedly-sub font-semibold text-wedly-t1" : "break-keep text-wedly-tablehead text-wedly-t2"}>
        {label}
        {!required && <span className="font-normal">(없으면 비워 두세요)</span>}
      </span>
    );
    if (name === "memo" || name === "date") {
      return (
        <label key={name} className="grid gap-1">
          {title}
          {name === "memo" ? (
            <textarea id={id} rows={3} value={draft.memo} onChange={(event) => onChange({ memo: event.target.value })} className={INPUT} />
          ) : (
            <input id={id} type="date" {...ranges.date} value={draft.date} onChange={(event) => onChange({ date: event.target.value })} className={INPUT} />
          )}
        </label>
      );
    }
    return (
      <div key={name} className="grid gap-2">
        {title}
        {name === "owner" &&
          (owners.length === 0 ? (
            <p className="break-keep text-wedly-sub text-wedly-t2">고를 수 있는 담당자가 없습니다.</p>
          ) : (
            <Choices
              title={label}
              firstId={id}
              picked={draft.owner}
              onPick={(owner) => onChange({ owner })}
              options={owners.map((owner) => ({
                value: owner.name,
                label: (
                  <>
                    {owner.name} <span className="text-wedly-hint font-normal text-wedly-t2">맡은 고객 {owner.count}곳</span>
                  </>
                ),
              }))}
            />
          ))}
        {name === "result" && <Choices title={label} firstId={id} options={RESULT_CHOICES} picked={draft.result} onPick={(result) => onChange({ result })} />}
        {name === "when" && (
          <>
            <Choices
              wide
              title={label}
              firstId={id}
              // 직접 적은 날이 어느 단추의 날과 같으면 그 단추가 눌린 것으로 보인다.
              picked={draft.when || (WHEN_CHOICES.find(({ value }) => draft.whenDate !== "" && days[value] === draft.whenDate)?.value ?? "")}
              onPick={(when) => onChange({ when, whenDate: "" })}
              options={WHEN_CHOICES.map(({ value, label: said }) => {
                const day = days[value];
                return {
                  value,
                  label: day ? (
                    <>
                      <span>{said}</span> <span className="text-wedly-sub font-normal text-wedly-t2">{dayWithWeek(day)}</span>
                    </>
                  ) : (
                    said
                  ),
                };
              })}
            />
            <label className="grid gap-1">
              <span className="text-wedly-tablehead text-wedly-t2">다음 연락 날짜</span>
              <input
                type="date"
                {...ranges.when}
                value={draft.whenDate || (days[draft.when] ?? "")}
                onChange={(event) => onChange({ whenDate: event.target.value, when: "" })}
                className={INPUT}
              />
            </label>
          </>
        )}
      </div>
    );
  });
}
