"use client";
// 지금 단계 맨 위의 확인 물음 — 다른 화면에서 적은 신청이 이 정책의 것인가, 새로 올라온 파일이 선정 통보서인가.
import { type ReactNode, useEffect, useRef } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { fileUrl, type PickedFile } from "../journey-api";
import { BLOCK, BUTTON, FOCUS, HINT, SaveProblemLine, UndoButton } from "../parts";
import type { CaseCtx, Saver } from "../types";
import { fileWhen, linkText } from "./ask-text";

/** 방금 이 띠에서 「아니요」로 닫은 물음의 열쇠. */
const closedKey = (last: Saver["last"], prefix: "outcome:" | "files:"): string | null =>
  last?.body.action === "dismiss-suggestion" && last.body.key.startsWith(prefix) ? last.body.key : null;

interface Ask {
  key: string;
  words: ReactNode;
  yes: string;
  /** 「네」가 저장하지 않고 아래 칸을 채우기만 하는가. */
  fills?: boolean;
  onYes: () => void;
}

function Band({ ctx, name, prefix, closedText, ask }: { ctx: CaseCtx; name: string; prefix: "outcome:" | "files:"; closedText: string; ask: Ask | null }) {
  const { saver } = ctx;
  const box = useRef<HTMLDivElement>(null);
  const goTo = useRef<"ask" | "closed" | null>(null);
  useEffect(() => {
    if (!goTo.current) return;
    const button = box.current?.querySelector<HTMLButtonElement>(`[data-part="${goTo.current}"] button`);
    if (!button) return;
    button.focus();
    goTo.current = null;
  });

  const closed = closedKey(saver.last, prefix);
  // 닫는 저장 뒤 새 내용을 읽기 전에는 옛 물음이 남아 있다.
  const shown = ask && ask.key !== closed ? ask : null;
  if (!closed && !shown) return null;

  // 저장에 성공한 뒤에만 옮긴다 — 실패했는데 옮기면 다음 그림에서 엉뚱한 단추로 간다.
  const going = (part: "ask" | "closed") => () => {
    goTo.current = part;
  };
  const dismiss = (key: string) =>
    void saver.save({ action: "dismiss-suggestion", key }, { text: "「확인 물음」 닫았어요", from: "band", then: going("closed") });
  const next = ctx.read.row?.suggestion;
  // 다른 띠의 물음이 따로 있으면 못 저장한 까닭은 그 띠가 보인다.
  const elsewhere = !shown && !!next && next.key !== closed;

  return (
    <>
      <div ref={box} className={cn(BLOCK, "gap-3")}>
        {closed && (
          <div data-part="closed" className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className={HINT}>
              {closedText}
            </p>
            <UndoButton saver={{ ...saver, undo: () => saver.undo(going("ask")) }} name={name} />
          </div>
        )}
        {shown && (
          <div data-part="ask" role="group" aria-label={name} className="flex flex-wrap items-center gap-3 rounded-wedly-card border border-wedly-bd bg-wedly-bg-gray px-4 py-3">
            <div className="grid min-w-0 flex-[1_1_260px] justify-items-start gap-0.5 text-wedly-sub text-wedly-t1">{shown.words}</div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" data-starts={shown.fills} disabled={saver.busy} onClick={shown.onYes} className={BUTTON}>
                {shown.yes}
              </button>
              <button type="button" disabled={saver.busy} onClick={() => dismiss(shown.key)} className={BUTTON}>
                아니요
              </button>
            </div>
          </div>
        )}
      </div>
      {!elsewhere && <SaveProblemLine saver={saver} from="band" />}
    </>
  );
}

export function LinkBand({ ctx }: { ctx: CaseCtx }) {
  const suggestion = ctx.read.row?.suggestion;
  let ask: Ask | null = null;
  if (suggestion?.kind === "link") {
    const { key, outcome } = suggestion;
    const { who, effect } = linkText(outcome);
    ask = {
      key,
      words: (
        <>
          <b className="font-semibold">이 신청 기록이 이 정책의 것인가요?</b>
          <span>{who}</span>
          <span className={HINT}>{effect}</span>
        </>
      ),
      yes: "네, 이 건입니다",
      onYes: () =>
        void ctx.saver.save(
          { action: "link-outcome", outcomeId: outcome.id },
          { text: "「신청 기록 이음」 저장했어요", from: "band", leaves: outcome.proof !== null || outcome.ended !== null },
        ),
    };
  }
  return <Band ctx={ctx} name="신청 기록 확인" prefix="outcome:" closedText="이 기록으로는 다시 묻지 않습니다." ask={ask} />;
}

export function FileBand({ ctx, onYes }: { ctx: CaseCtx; onYes: (file: PickedFile) => void }) {
  const suggestion = ctx.read.row?.suggestion;
  let ask: Ask | null = null;
  if (suggestion?.kind === "evidence") {
    const { key, fileId, fileName, uploadedOn } = suggestion;
    ask = {
      key,
      words: (
        <>
          <b className="font-semibold">새로 올라온 파일이 선정 통보서인가요?</b>
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <a
              href={fileUrl(ctx.urls.upload, fileId)}
              target="_blank"
              rel="noreferrer"
              className={cn("inline-flex min-w-0 items-center text-wedly-accent-ink underline underline-offset-2", TOUCH, FOCUS)}
            >
              {fileName}
            </a>
            <span className={HINT}>{fileWhen(uploadedOn, ctx.slot.today)}</span>
          </span>
          <span className={HINT}>「네」면 아래에 「선정」을 골라 두고, 저장은 따로 누릅니다. 「아니요」면 결과를 아래에서 직접 고릅니다.</span>
        </>
      ),
      yes: "네, 선정입니다",
      fills: true,
      onYes: () => onYes({ name: fileName, id: fileId, file: null }),
    };
  }
  return (
    <Band ctx={ctx} name="올라온 파일 확인" prefix="files:" closedText="이 파일로는 다시 묻지 않습니다. 결과가 나왔으면 아래에서 직접 고르세요." ask={ask} />
  );
}
