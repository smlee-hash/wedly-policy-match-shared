"use client";
// 4 · 5 · 6단계 — 지금 단계에서 무엇을 어떤 차례로 놓을지만 정한다. 적는 칸과 저장은 각 조각이 맡는다.
import { type ReactNode, useState } from "react";
import type { SlotProps } from "../policy-work/screen-types";
import { useDraft } from "../policy-work/work-drafts";
import { AppliedLine } from "./apply/AppliedLine";
import { ApplyBlock } from "./apply/ApplyBlock";
import { FileBand, LinkBand } from "./ask/Bands";
import { CaseDocs } from "./docs/CaseDocs";
import { freshApply, freshResult, freshReview } from "./drafts";
import { ReadProblemLine, Settling, ViewOnly } from "./parts";
import { ResultBlock } from "./result/ResultBlock";
import { ResultLine } from "./result/ResultLine";
import { ReviewBlock } from "./review/ReviewBlock";
import type { CaseCtx, JourneyUrls } from "./types";
import { draftKeyOf, useCase } from "./use-case";

interface StageProps {
  slot: SlotProps;
  urls: JourneyUrls;
}

const ASK_MANAGER = "적어야 하면 관리자에게 권한을 요청하세요.";

/** 어느 단계든 같은 것 — 권한이 없거나 저장한 뒤 새 내용을 기다리는 동안에는 적는 칸을 그리지 않는다. */
function Stage({ ctx, denied, children }: { ctx: CaseCtx; denied: string; children: ReactNode }) {
  const { read, saver, slot } = ctx;
  if (read.status === "denied") return <ViewOnly text={denied} onOpenList={slot.onOpenList} />;
  if (saver.left) return <Settling ctx={ctx} />;
  return (
    <>
      {slot.item.stage === slot.stage && <LinkBand ctx={ctx} />}
      {children}
      <ReadProblemLine ctx={ctx} />
    </>
  );
}

const NO_APPLY = `이 건에 신청을 적을 권한이 없습니다. ${ASK_MANAGER}`;
const NO_RESULT = `이 건의 결과를 적을 권한이 없습니다. ${ASK_MANAGER}`;
const NO_REVIEW = `이 건의 돌아보기를 적을 권한이 없습니다. ${ASK_MANAGER}`;

export function ApplyStage({ slot, urls }: StageProps) {
  const ctx = useCase(slot, urls);
  const [draft, onChange] = useDraft(slot.drafts, draftKeyOf(slot.item, 4), freshApply);
  const { view } = ctx.read;
  return (
    <Stage ctx={ctx} denied={NO_APPLY}>
      <CaseDocs ctx={ctx} canWrite={view?.saves !== false} />
      {view?.savesOutcome === false ? <ViewOnly text={NO_APPLY} onOpenList={slot.onOpenList} /> : <ApplyBlock ctx={ctx} draft={draft} onChange={onChange} />}
    </Stage>
  );
}

export function ResultStage({ slot, urls }: StageProps) {
  const ctx = useCase(slot, urls);
  const [draft, onChange] = useDraft(slot.drafts, draftKeyOf(slot.item, 5), freshResult);
  const [focusAt, setFocusAt] = useState(0);
  return (
    <Stage ctx={ctx} denied={NO_RESULT}>
      {draft.result === null && (
        <FileBand
          ctx={ctx}
          onYes={(file) => {
            onChange((now) => ({ ...now, result: "approved", fromFile: true, file }));
            setFocusAt((count) => count + 1);
          }}
        />
      )}
      <AppliedLine ctx={ctx} />
      {ctx.read.view?.savesOutcome === false ? (
        <ViewOnly text={NO_RESULT} onOpenList={slot.onOpenList} />
      ) : (
        <ResultBlock ctx={ctx} draft={draft} onChange={onChange} focusAt={focusAt} />
      )}
    </Stage>
  );
}

export function ReviewStage({ slot, urls }: StageProps) {
  const ctx = useCase(slot, urls);
  const [draft, onChange] = useDraft(slot.drafts, draftKeyOf(slot.item, 6), freshReview);
  return (
    <Stage ctx={ctx} denied={NO_REVIEW}>
      <ResultLine ctx={ctx} />
      {ctx.read.view?.saves === false ? <ViewOnly text={NO_REVIEW} onOpenList={slot.onOpenList} /> : <ReviewBlock ctx={ctx} draft={draft} onChange={onChange} />}
    </Stage>
  );
}
