"use client";
// 6단계 — 적는 칸, 저장한 돌아보기, 다시 도전.
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { IoBulb, IoRefresh } from "react-icons/io5";
import { Skeleton } from "@wedly/ui-shared/ui";
import { cn } from "@wedly/ui-shared/ui/cn";
import { BLOCKER_KINDS } from "../../../serve/policy-journey/codes";
import type { ReviewView } from "../../../serve/policy-journey/read";
import type { WorkMain } from "../../policy-work/screen-types";
import { Tag } from "../../policy-work/WorkBits";
import { COPY } from "../copy";
import type { ReviewDraft, ReviewText } from "../drafts";
import type { SlotAction } from "../journey-api";
import { BLOCK, BUTTON, EditBlock, HOLD, type Lack, lackOf, Pills, SaveProblemLine, StageHead, SUB, TextField, UndoButton } from "../parts";
import type { BlockProps, Saver } from "../types";
import { draftKeyOf, useMain, useReturned } from "../use-case";
import { BLOCKER_NAMES } from "./blocker-names";
import { againOf, filledNote, knownKinds, NOTE_MAX, retryCheck, reviewCheck, savedText, shownOf } from "./review-check";
import { useSolvedFieldTarget } from "./solved-field";

/** 누른 단추가 사라지는 자리 — 새로 놓인 구역이 초점을 받는다. */
const focusOnAttach = (node: HTMLElement | null) => node?.focus();
const BLOCKERS = BLOCKER_KINDS.map((key) => ({ key, name: BLOCKER_NAMES[key] }));
const AGAIN = { retry: "다시 도전", reopen: "다시 열기" } as const;

/** 지금 모습의 첫 칸. */
type FirstBox = RefObject<(HTMLInputElement & HTMLTextAreaElement) | null>;
/** 모습을 바꾼 뒤 초점이 갈 곳. */
type Arrive = "tip" | "reason" | "view" | null;

export function ReviewBlock({ ctx, draft, onChange }: BlockProps<ReviewDraft>) {
  const { slot, read, saver } = ctx;
  const { item } = slot;
  const [arrive, setArrive] = useState<Arrive>(null);
  const [reopening, setReopening] = useState(false);

  const review = read.row?.review ?? null;
  const shown = shownOf(item, read, draft.mode);
  const again = againOf(item, read.row);
  const text = draft.text ?? savedText(review);
  const check = reviewCheck(text, review?.version ?? null);
  const retry = retryCheck(draft.reason);

  // 저장하면 새 내용을 기다리는 동안 이 조각이 사라진다. 돌아왔을 때 초점을 줄지는 보관함에 맡긴다.
  const focusKey = draftKeyOf(item, 6, "focus");
  const justSaved = slot.drafts.get<boolean>(focusKey) === true;
  useEffect(() => {
    if (shown === "done") slot.drafts.set(focusKey, undefined);
  }, [slot.drafts, focusKey, shown]);
  const first = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useReturned(slot, () => first.current);

  const save = (action: SlotAction, name: string, then?: () => void) =>
    saver.save(action, { text: `「${name}」 저장했어요`, draftKey: draftKeyOf(item, 6), leaves: true, then });

  const main: WorkMain | null =
    shown === "form"
      ? {
          label: "저장하고 끝내기",
          on: !check.why,
          why: check.why,
          busy: saver.busy,
          run: () => {
            if (!check.action) return;
            void save(check.action, "돌아보기", () => slot.drafts.set(focusKey, true));
          },
        }
      : shown === "retry"
        ? {
            label: "저장하고 신청으로",
            on: !retry.why,
            why: retry.why,
            busy: saver.busy,
            run: () => {
              if (retry.action) void save(retry.action, "다시 도전");
            },
          }
        : null;
  const missed = useMain(slot.onMain, main);

  if (shown === "none") return null;
  if (shown === "wait") {
    return (
      <div aria-busy className={BLOCK}>
        <Skeleton className="w-3/4" />
        <Skeleton className="w-1/2" />
      </div>
    );
  }

  const show = (mode: ReviewDraft["mode"], to: Arrive) => {
    saver.clearProblem();
    setArrive(to);
    onChange((now) => ({ ...now, mode }));
  };
  const reopen = () => {
    setReopening(true);
    void save({ action: "reopen" }, "다시 열기").then(() => setReopening(false));
  };
  const againButton = again && (
    <button type="button" data-starts disabled={saver.busy} onClick={again === "retry" ? () => show("retry", "reason") : reopen} className={BUTTON}>
      {reopening ? "저장하는 중" : AGAIN[again]}
    </button>
  );

  return (
    <>
      {shown === "retry" ? (
        <RetryView
          reason={draft.reason}
          empty={lackOf(retry.empty === "reason", missed)}
          focusHere={arrive === "reason"}
          first={first}
          busy={saver.busy}
          onReason={(reason) => onChange((now) => ({ ...now, reason }))}
          onBack={() => show(null, "view")}
        />
      ) : shown === "done" && review ? (
        <DoneView review={review} saver={saver} focus={arrive === "view" || justSaved} again={againButton} onEdit={() => show("edit", "tip")} />
      ) : (
        <FormView
          caseId={item.id}
          text={text}
          empty={lackOf(check.empty === "tip", missed)}
          arrive={arrive}
          first={first}
          busy={saver.busy}
          again={review ? null : againButton}
          onBack={review ? () => show(null, "view") : null}
          onText={(change) => onChange((now) => ({ ...now, text: { ...(now.text ?? savedText(review)), ...change } }))}
        />
      )}
      <SaveProblemLine saver={saver} />
    </>
  );
}

function FormView({
  caseId,
  text,
  empty,
  arrive,
  first,
  busy,
  again,
  onBack,
  onText,
}: {
  caseId: string;
  text: ReviewText;
  empty: Lack;
  arrive: Arrive;
  first: FirstBox;
  busy: boolean;
  again: ReactNode;
  /** 저장한 것을 고치는 중일 때만 있다. */
  onBack: (() => void) | null;
  onText: (change: Partial<ReviewText>) => void;
}) {
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (filled) setFilled(false);
  }, [filled]);
  useSolvedFieldTarget(caseId, (request) => {
    if (busy || request.field !== "solvedNote") return false;
    const solvedNote = filledNote(text.solvedNote, request);
    if (solvedNote === null) return false;
    onText({ solvedNote });
    if (!request.undo) setFilled(true);
    return true;
  });
  // 막힌 점을 풀어도 이미 적은 글이 있으면 칸을 감추지 않는다.
  const open = text.blockerKinds.length > 0 || !!text.blockerNote || !!text.solvedNote;
  return (
    <EditBlock box={arrive === "view" ? focusOnAttach : undefined} busy={busy}>
      <StageHead
        icon={<IoBulb aria-hidden className="size-5" />}
        title="다음에는 어떻게 하면 좋을까요?"
        sub="적은 글 그대로는 나와 관리자만 봅니다. 관리자가 확인한 글만 다른 담당자에게 보입니다. 고객사 이름은 적지 마세요."
      />
      <TextField
        label="다음에 쓸 요령 *"
        value={text.tip}
        max={NOTE_MAX}
        placeholder="예: 과세표준증명은 접수 전 주에 미리 받아 둔다"
        empty={empty}
        focusHere={arrive === "tip"}
        boxRef={first}
        onChange={(tip) => onText({ tip })}
      />
      <Pills
        label="막힌 점"
        caption="막힌 점 (선택 · 여러 개 가능)"
        options={BLOCKERS}
        on={(kind) => text.blockerKinds.includes(kind)}
        onPick={(picked) => {
          const has = (kind: (typeof BLOCKER_KINDS)[number]) => text.blockerKinds.includes(kind);
          onText({ blockerKinds: BLOCKER_KINDS.filter((kind) => (kind === picked ? !has(kind) : has(kind))) });
        }}
      />
      {open && (
        <>
          <TextField label="무엇에서 막혔나요 (선택)" value={text.blockerNote} max={NOTE_MAX} onChange={(blockerNote) => onText({ blockerNote })} />
          <TextField label="어떻게 풀었나요 (선택)" value={text.solvedNote} max={NOTE_MAX} focusHere={filled} onChange={(solvedNote) => onText({ solvedNote })} />
        </>
      )}
      {(again || onBack) && (
        <div className="flex flex-wrap gap-2">
          {again}
          {onBack && (
            <button type="button" disabled={busy} onClick={onBack} className={BUTTON}>
              {COPY.back}
            </button>
          )}
        </div>
      )}
    </EditBlock>
  );
}

function DoneView({ review, saver, focus, again, onEdit }: { review: ReviewView; saver: Saver; focus: boolean; again: ReactNode; onEdit: () => void }) {
  const names = knownKinds(review.blockerKinds).map((kind) => BLOCKER_NAMES[kind]);
  return (
    <div ref={focus ? focusOnAttach : undefined} tabIndex={-1} className={cn(BLOCK, HOLD)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Tag tone="green">돌아보기 남김</Tag>
          <span className={cn("min-w-0", SUB)}>막힌 점: {names.length > 0 ? names.join(" · ") : "없음"}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" data-starts disabled={saver.busy} onClick={onEdit} className={BUTTON}>
            고치기
          </button>
          {saver.last?.body.action === "review" && <UndoButton saver={saver} name="돌아보기" />}
        </div>
      </div>
      {review.tip && (
        <p className="min-w-0 text-wedly-sub text-wedly-t1">
          <b className="font-semibold">요령</b> {review.tip}
        </p>
      )}
      {again && <div>{again}</div>}
    </div>
  );
}

function RetryView({
  reason,
  empty,
  focusHere,
  first,
  busy,
  onReason,
  onBack,
}: {
  reason: string;
  empty: Lack;
  focusHere: boolean;
  first: FirstBox;
  busy: boolean;
  onReason: (reason: string) => void;
  onBack: () => void;
}) {
  return (
    <EditBlock busy={busy}>
      <StageHead
        icon={<IoRefresh aria-hidden className="size-5" />}
        title="지난번과 무엇이 달라졌나요?"
        sub="「신청」 단계부터 다시 합니다. 지난 기록은 그대로 남습니다."
      />
      <TextField label="달라진 점 *" value={reason} max={NOTE_MAX} placeholder="예: 모자랐던 서류를 갖췄다" empty={empty} focusHere={focusHere} boxRef={first} onChange={onReason} />
      <button type="button" disabled={busy} onClick={onBack} className={cn(BUTTON, "justify-self-start")}>
        {COPY.back}
      </button>
    </EditBlock>
  );
}
