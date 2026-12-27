"use client";
// 5단계 맨 위 — 언제 신청했고 무엇을 근거로 남겼는지.
import { useEffect, useRef } from "react";
import { kstDateKey } from "../../../serve/policy-deadline/kst";
import { StageLine } from "../../policy-work/case/StageForm";
import { HOLD, UndoButton } from "../parts";
import type { CaseCtx } from "../types";
import { draftKeyOf } from "../use-case";

export function AppliedLine({ ctx }: { ctx: CaseCtx }) {
  const { read, saver, slot } = ctx;
  const { row } = read;
  const box = useRef<HTMLDivElement>(null);
  const action = saver.last?.body.action;
  const savedId = action === "apply" || action === "link-outcome" ? saver.last?.eventId : undefined;
  const shown = Boolean(row?.appliedAt);

  // 저장하면 누른 단추가 사라진다. 그 저장에 한 번만 이 줄로 초점을 옮긴다.
  useEffect(() => {
    const seen = draftKeyOf(slot.item, 5, "focused");
    if (!savedId || !box.current || slot.drafts.get(seen) === savedId) return;
    slot.drafts.set(seen, savedId);
    box.current.focus();
  }, [savedId, shown]);

  if (!row?.appliedAt) return null;
  const { outcome } = row;
  const file = outcome?.files?.find((one) => one.id === row.appliedRef);
  const proof = [file && `접수증 ${file.name}`, outcome?.receiptNo && `접수 번호 ${outcome.receiptNo}`].filter(Boolean).join(" · ");
  return (
    <div ref={box} tabIndex={-1} className={HOLD}>
      <StageLine tag="신청함" tone="green" day={outcome?.appliedAt ?? kstDateKey(new Date(row.appliedAt))} text="결과 통보를 받으면 아래에 남깁니다.">
        {savedId && <UndoButton saver={saver} name="신청" />}
      </StageLine>
      {proof && <p className="-mt-2 break-keep px-4 pb-4 text-wedly-sub text-wedly-t2 [overflow-wrap:anywhere]">{proof}</p>}
    </div>
  );
}
