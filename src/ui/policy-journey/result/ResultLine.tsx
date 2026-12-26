"use client";
// 6단계 맨 위의 끝난 결과 한 줄. 줄을 못 읽었어도 건에 적힌 결과로 표는 남긴다.
import { useEffect, useRef } from "react";
import { failureSummary, reasonName } from "../../../customer-outcome/failure";
import { kstDateKey } from "../../../serve/policy-deadline/kst";
import type { JourneyViewRow } from "../../../serve/policy-journey/read";
import type { JourneyResult } from "../../../serve/policy-journey/rules";
import type { WorkCase } from "../../../serve/policy-work/types";
import { StageLine } from "../../policy-work/case/StageForm";
import { type BitTone, RESULT_TEXT } from "../../policy-work/work-format";
import type { SlotAction } from "../journey-api";
import { HOLD, UndoButton } from "../parts";
import type { CaseCtx } from "../types";
import { draftKeyOf } from "../use-case";
import { undoneKeyOf } from "./ResultBlock";

const DECLINED_NOTE = "신청하지 않고 끝난 건입니다. 고객 마음이 바뀌면 아래에서 「다시 열기」를 누릅니다.";
const WON_NOTE = "보증서 발급일과 입금일은 나중에 「고객사 상세」에서 적습니다.";
const AGAIN_NOTE = "다시 신청하려면 아래에서 「다시 도전」을 누릅니다.";

interface Line {
  tag: string;
  tone: BitTone;
  day?: string;
  text: string;
}

function dayOf(result: JourneyResult, row: JourneyViewRow): string | undefined {
  const { outcome, closedAt } = row;
  const approvedOn = outcome?.kind === "guarantee" ? outcome.guaranteedAt : outcome?.selectedAt;
  const kept = result === "approved" ? approvedOn : outcome?.failedAt;
  // 통신으로 받은 시각은 글자라 다시 날짜로 만든다.
  return kept ?? (closedAt ? kstDateKey(new Date(closedAt)) : undefined);
}

function reasonOf(result: JourneyResult, row: JourneyViewRow): string {
  const { outcome } = row;
  if (result === "approved") {
    const names = (outcome?.files ?? []).filter((file) => file.id !== row.appliedRef).map((file) => file.name);
    return names.length > 0 ? `첨부 ${names.join(", ")}` : "";
  }
  if (result === "rejected" && outcome?.failure) return failureSummary(outcome.failure.category, outcome.failure.said ?? "", reasonName);
  return (result === "dropped" ? outcome?.failure?.said : undefined) ?? row.closedNote ?? "";
}

const joined = (...parts: (string | undefined)[]): string => parts.filter(Boolean).join(" · ");

function lineOf(item: Pick<WorkCase, "place" | "result">, row: JourneyViewRow | null): Line | null {
  if (item.place === "declined") {
    const why = row && (row.result ? row.closedNote : row.decisionReason);
    return { tag: "신청 안 함", tone: "yellow", text: row ? joined(DECLINED_NOTE, why ?? "") : "" };
  }
  const { result } = item;
  if (!result) return null;
  const { text: tag, tone } = RESULT_TEXT[result];
  if (!row) return { tag, tone, text: "" };
  return { tag, tone, day: dayOf(result, row), text: joined(reasonOf(result, row), result === "approved" ? WON_NOTE : AGAIN_NOTE) };
}

const undoable = (body: SlotAction): boolean =>
  body.action === "result" || body.action === "link-outcome" || (body.action === "decide" && body.decision === "exclude");

export function ResultLine({ ctx }: { ctx: CaseCtx }) {
  const { slot, read, saver } = ctx;
  const line = lineOf(slot.item, read.row);
  const box = useRef<HTMLDivElement>(null);
  const savedId = saver.last && undoable(saver.last.body) ? saver.last.eventId : undefined;
  const shown = line !== null;

  // 저장하면 누른 단추가 사라진다. 그 저장에 한 번만 이 줄로 초점을 옮긴다.
  useEffect(() => {
    const seen = draftKeyOf(slot.item, 6, "focused");
    if (!savedId || !box.current || slot.drafts.get(seen) === savedId) return;
    slot.drafts.set(seen, savedId);
    box.current.focus();
  }, [savedId, shown]);

  if (!line) return null;
  const undo = () => {
    if (saver.last?.body.action === "result") slot.drafts.set(undoneKeyOf(slot.item), true);
    saver.undo();
  };
  return (
    <div ref={box} tabIndex={-1} className={`${HOLD} [overflow-wrap:anywhere]`}>
      <StageLine tag={line.tag} tone={line.tone} day={line.day} text={line.text}>
        {savedId && <UndoButton saver={{ ...saver, undo }} name={line.tag} />}
      </StageLine>
    </div>
  );
}
