"use client";

// 찾음 · 안내 단계의 요약, 고객 답 적는 칸, 저장했거나 지난 단계의 한 줄.
import { type ReactNode, useId } from "react";
import { IoCall, IoChatbubble, IoSearch } from "react-icons/io5";
import { cn } from "@wedly/ui-shared/ui/cn";
import { addDays, type IsDayOff } from "../../../serve/policy-deadline/business-days";
import { DISMISS_REASONS } from "../../../serve/policy-deadline/types";
import type { DutyAsk } from "../../../serve/policy-work/duty";
import type { CaseFit, WorkPolicy } from "../../../serve/policy-work/types";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { buttonClass } from "../../policy-deadline/classes";
import { deadlineText } from "../../policy-deadline/guide-view";
import { IconTile } from "../BenchParts";
import { DutyAsks } from "../duty/DutyAsks";
import { Chip, pillClass, Tag } from "../WorkBits";
import { followUpAt, type JourneySave } from "../work-api";
import { pickError } from "../work-days";
import { type BitText, type BitTone, dayWithWeek, FIT_INFO, shortDay } from "../work-format";

export type Answer = "go" | "hold" | "no" | "missed";

export interface AnswerDraft {
  answer: Answer | null;
  /** 다시 연락할 날 · 다시 걸 날. 고치지 않았으면 null(다음 근무일). */
  day: string | null;
  reason: string | null;
  other: string;
  memo: string;
}

export const EMPTY_DRAFT: AnswerDraft = { answer: null, day: null, reason: null, other: "", memo: "" };

const ANSWERS: readonly { key: Answer; name: string }[] = [
  { key: "go", name: "신청하기로 함" },
  { key: "hold", name: "생각해 봄" },
  { key: "no", name: "신청 안 함" },
  { key: "missed", name: "전화를 안 받음" },
];
export const answerName = (answer: Answer): string => ANSWERS.find((row) => row.key === answer)!.name;

// 저장 값은 그대로 두고 보이는 이름만 바꾼다 — 「이미 신청함」은 우리가 신청한 것과 헷갈린다.
const reasonLabel = (reason: string): string => (reason === "이미 신청함" ? "고객이 따로 신청함" : reason);
const OTHER = "기타";
export const MEMO_MAX = 500;

export interface AnswerCheck {
  /** 맨 아래 단추 글. */
  label: string;
  /** 아직 저장할 수 없는 까닭. 저장할 수 있으면 빈 글. */
  why: string;
  /** 다시 연락 · 다시 걸 날. 그 밖의 답이면 빈 글. */
  day: string;
  save: JourneySave | null;
}

export function answerCheck(draft: AnswerDraft, rule: { today: string; next: string; limit: { max: string; closesOn: string | null }; isDayOff: IsDayOff }): AnswerCheck {
  const memo = draft.memo.trim();
  const note = memo ? { memo } : {};
  const no = (label: string, why: string, day = ""): AnswerCheck => ({ label, why, day, save: null });
  if (draft.answer === null) return no("저장하기", "고객 답을 골라 주세요.");
  if (draft.answer === "go") return { label: "저장하고 신청으로", why: "", day: "", save: { action: "decide", decision: "go", ...note } };
  if (draft.answer === "no") {
    const label = "저장하고 끝내기";
    if (draft.reason === null) return no(label, "이유를 골라 주세요.");
    const other = draft.reason === OTHER ? draft.other.trim() : "";
    if (draft.reason === OTHER && !other) return no(label, "기타 이유를 적어 주세요.");
    // 통로에 이유 글 칸이 따로 없어 메모에 앞뒤로 싣는다.
    const text = [other, memo].filter(Boolean).join("\n");
    if (text.length > MEMO_MAX) return no(label, "기타 이유와 메모는 합쳐서 500자까지 적을 수 있습니다.");
    return { label, why: "", day: "", save: { action: "decide", decision: "exclude", dismissReason: draft.reason, ...(text ? { memo: text } : {}) } };
  }
  const day = draft.day ?? rule.next;
  const why = pickError(day, rule.today, rule.limit, rule.isDayOff);
  if (why) return no("저장하기", why, day);
  const at = followUpAt(day, null);
  const save: JourneySave =
    draft.answer === "hold" ? { action: "decide", decision: "hold", followUpAt: at, ...note } : { action: "later", kind: "missed", followUpAt: at, ...note };
  return { label: `저장하고 ${shortDay(day)}에 다시 보기`, why: "", day, save };
}

const inputClass =
  "w-full rounded-wedly-input border border-wedly-bd bg-white px-3 py-1.5 text-wedly-sub max-sm:text-base text-wedly-t1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent";

/** 단계 머리: 아이콘 타일 + 할 일 + 설명 한 줄. */
function StageHead({ icon, title, sub }: { icon: ReactNode; title: string; sub: string | null }) {
  return (
    <div className="flex items-start gap-3">
      <IconTile>{icon}</IconTile>
      <div className="grid min-w-0 gap-0.5">
        <h2 className="break-keep text-wedly-section font-semibold text-wedly-t1">{title}</h2>
        {sub && <p className="break-keep text-wedly-sub text-wedly-t2">{sub}</p>}
      </div>
    </div>
  );
}

export function AnswerForm({
  draft,
  check,
  sub,
  quote,
  note,
  today,
  max,
  onChange,
}: {
  draft: AnswerDraft;
  check: AnswerCheck;
  /** 설명 글 — 지난번 답에 따라 다르다. */
  sub: string;
  /** 통화에서 고객이 한 말. 답을 고르는 것은 사람이다. */
  quote?: ReactNode;
  /** 안내 기한 말. 「전화를 안 받음」에서만 보인다. */
  note: BitText | null;
  today: string;
  max: string;
  onChange: (patch: Partial<AnswerDraft>) => void;
}) {
  const id = useId();
  const dayLabel = draft.answer === "hold" ? "다시 연락할 날" : "다시 걸 날";
  return (
    <div className="grid gap-4 p-4">
      <StageHead icon={<IoChatbubble className="size-5" />} title="고객이 어떻게 답했나요?" sub={sub} />
      {quote}
      <div role="group" aria-label="고객 답" className="flex flex-wrap gap-1">
        {ANSWERS.map(({ key, name }) => (
          <button key={key} type="button" aria-pressed={draft.answer === key} data-empty={draft.answer === null || undefined} onClick={() => onChange({ answer: key })} className={pillClass(draft.answer === key)}>
            {name}
          </button>
        ))}
      </div>

      {(draft.answer === "hold" || draft.answer === "missed") && (
        <div className="grid justify-items-start gap-1">
          <label htmlFor={`${id}-day`} className="text-wedly-tablehead text-wedly-t2">
            {dayLabel} *
          </label>
          <input
            id={`${id}-day`}
            type="date"
            min={addDays(today, 1)}
            max={max}
            value={check.day}
            aria-invalid={check.why !== ""}
            data-empty={check.why !== "" || undefined}
            onChange={(event) => onChange({ day: event.target.value })}
            className={cn(inputClass, "w-auto", TOUCH)}
          />
          {draft.answer === "missed" && note && (
            <p role="status">
              <Chip {...note} />
            </p>
          )}
        </div>
      )}

      {draft.answer === "no" && (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-wedly-sub text-wedly-t2">이유 *</span>
            <div role="group" aria-label="이유" className="flex min-w-0 flex-wrap gap-1">
              {DISMISS_REASONS.map((reason) => (
                <button key={reason} type="button" aria-pressed={draft.reason === reason} data-empty={draft.reason === null || undefined} onClick={() => onChange({ reason })} className={pillClass(draft.reason === reason)}>
                  {reasonLabel(reason)}
                </button>
              ))}
            </div>
          </div>
          <p className="break-keep text-wedly-sub text-wedly-t2">우리가 이미 신청했다면 위에서 「신청」 단계를 눌러 접수증이나 접수 번호를 적으세요.</p>
          {draft.reason === OTHER && (
            <label className="grid gap-1 text-wedly-tablehead text-wedly-t2">
              기타 이유 *
              <textarea rows={3} maxLength={MEMO_MAX} value={draft.other} data-empty={!draft.other.trim() || undefined} onChange={(event) => onChange({ other: event.target.value })} className={inputClass} />
            </label>
          )}
        </div>
      )}

      <label className="grid gap-1 text-wedly-tablehead text-wedly-t2">
        메모 (선택)
        <textarea
          rows={3}
          maxLength={MEMO_MAX}
          value={draft.memo}
          placeholder="예: 통장 사본은 금요일에 보낸다고 했습니다"
          onChange={(event) => onChange({ memo: event.target.value })}
          className={inputClass}
        />
      </label>
    </div>
  );
}

/** 찾음(1) · 안내(2) 단계의 요약. `onMissed` 가 있으면 「전화를 안 받음」을 보인다. */
export function StageInfo({
  stage,
  fit,
  policy,
  asks = [],
  onFile = null,
  onMissed,
  lined = false,
}: {
  /** 위에 한 일 한 줄이 있으면 그 줄과 나누는 선을 긋는다. */
  lined?: boolean;
  stage: 1 | 2;
  fit: CaseFit;
  policy: WorkPolicy;
  /** 「찾음」에서 받아야 정해지는 자료. 없으면 목록도 그 안내 글도 내지 않는다. */
  asks?: readonly DutyAsk[];
  onFile?: (() => void) | null;
  onMissed: (() => void) | null;
}) {
  const info = FIT_INFO[fit];
  // 판정이 바뀐 정책을 「알려 주세요」라고 하지 않는다.
  const guiding = stage === 2 && (fit === "can-apply" || fit === "need-materials");
  const title = guiding ? "전화해서 이 정책을 알려 주세요" : info.title;
  const sub =
    guiding
      ? `${fit === "need-materials" ? "받을 자료부터 부탁해 주세요. " : ""}위에 있는 「전화」를 누르고 아래 요약을 보면서 말하면 됩니다. 고객이 안 받았으면 「전화를 안 받음」을 누릅니다. 안내한 것으로 남지 않습니다.`
      : fit === "need-materials" && asks.length === 0
        ? null
        : info.sub;
  return (
    <div className={cn("grid justify-items-start gap-3 p-4", lined && "border-t border-wedly-bd")}>
      <StageHead icon={stage === 1 ? <IoSearch className="size-5" /> : <IoCall className="size-5" />} title={title} sub={sub} />
      <dl className="grid w-full grid-cols-[96px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-wedly-inner border border-wedly-bd bg-wedly-bg-gray p-4 text-wedly-sub max-[861px]:grid-cols-[80px_minmax(0,1fr)]">
        {policy.amountText && (
          <>
            <dt className="text-wedly-tablehead text-wedly-t2">받는 돈</dt>
            <dd className="min-w-0 break-keep font-semibold text-wedly-t1">{policy.amountText}</dd>
          </>
        )}
        <dt className="text-wedly-tablehead text-wedly-t2">신청 마감</dt>
        <dd className="min-w-0 break-keep font-semibold text-wedly-t1">{deadlineText(policy.applyEnd, null)}</dd>
      </dl>
      {stage === 1 && asks.length > 0 && (
        <div className="w-full">
          <DutyAsks asks={asks} onFile={onFile} />
        </div>
      )}
      {onMissed && (
        <button type="button" onClick={onMissed} className={buttonClass("secondary", "sm", TOUCH)}>
          전화를 안 받음
        </button>
      )}
    </div>
  );
}

/** 한 일 한 줄. `children` 은 줄 끝의 단추. */
export function StageLine({ tag, tone = "gray", day, text, children }: { tag: string; tone?: BitTone; day?: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-wedly-bd p-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Tag tone={tone}>{tag}</Tag>
        {day && <b className="text-wedly-sub font-semibold tabular-nums text-wedly-t1">{dayWithWeek(day)}</b>}
        <span className="min-w-0 break-keep text-wedly-sub text-wedly-t2">{text}</span>
      </div>
      {children}
    </div>
  );
}
