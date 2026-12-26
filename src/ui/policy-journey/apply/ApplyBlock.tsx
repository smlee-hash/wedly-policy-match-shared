"use client";
// 「신청했나요?」 — 접수증이나 접수 번호를 남기거나, 우리가 신청하지 않는 이유를 적는다.
import { useCallback, useEffect, useRef, useState } from "react";
import { IoSend } from "react-icons/io5";
import { cn } from "@wedly/ui-shared/ui/cn";
import { kindOf } from "../../../customer-outcome/kind-of";
import { DISMISS_REASONS } from "../../../serve/policy-deadline/types";
import type { UnlinkedOutcome } from "../../../serve/policy-journey/read";
import { COPY } from "../copy";
import type { ApplyDraft } from "../drafts";
import { type PickedFile, uploadPicked } from "../journey-api";
import { BLOCK, BUTTON, lackOf, Pills, SaveProblemLine, StageHead, TextField } from "../parts";
import type { BlockProps } from "../types";
import { draftKeyOf, useMain } from "../use-case";
import { appliedDay, applyCheck } from "./apply-check";
import { ApplyFields } from "./ApplyFields";
import { LinkedBand, PickFold } from "./LinkParts";

const REASONS = "신청하지 않는 이유";
const REASON_OPTIONS = DISMISS_REASONS.map((reason) => ({ key: reason, name: reason }));
const MEMO_MAX = 500;

export function ApplyBlock({ ctx, draft, onChange }: BlockProps<ApplyDraft>) {
  const { slot, urls, read, saver } = ctx;
  const { row, view } = read;
  const linked = row && !row.appliedAt ? row.outcome : null;
  // 화면 위 물음이 지금 묻고 있는 신청은 두 곳에서 고르게 하지 않는다.
  const asked = row?.suggestion?.kind === "link" ? row.suggestion.outcome.id : null;
  const pickable = slot.item.attempt === 1 && !row?.outcome ? (view?.unlinked.filter((outcome) => outcome.id !== asked) ?? []) : [];
  const given = {
    today: slot.today,
    linkedDay: linked?.appliedAt ?? null,
    askKind: !linked && kindOf(slot.policy.category, null) === null,
  };
  const check = applyCheck(draft, given);

  // 누른 단추가 사라지는 자리마다 다음에 누를 곳으로 초점을 옮긴다.
  const box = useRef<HTMLDivElement>(null);
  const focusIn = useCallback((selector: string) => box.current?.querySelector<HTMLElement>(selector)?.focus(), []);
  const [focusNext, setFocusNext] = useState<{ selector: string } | null>(null);
  useEffect(() => {
    if (focusNext) focusIn(focusNext.selector);
  }, [focusNext, focusIn]);
  const linkedId = view ? (linked?.id ?? "") : null;
  const justLinked = saver.last?.body.action === "link-outcome";
  const before = useRef(linkedId);
  useEffect(() => {
    const was = before.current;
    before.current = linkedId;
    if (was === "" && linkedId && justLinked) focusIn("[data-linked] button");
    else if (was && linkedId === "") focusIn("[data-pick] button[aria-expanded]");
  }, [linkedId, justLinked, focusIn]);

  const change = (patch: Partial<ApplyDraft>) => {
    // 「다시 저장」은 실패한 때의 값을 보낸다 — 고치면 그 줄을 지운다.
    if (saver.problem?.from === "form" && !saver.problem.stale) saver.clearProblem();
    onChange((now) => ({ ...now, ...patch }));
  };
  const openDrop = () => {
    change({ mode: "exclude" });
    setFocusNext({ selector: `[aria-label="${REASONS}"] button` });
  };
  const closeDrop = () => {
    change({ mode: "apply" });
    setFocusNext({ selector: "[data-open-drop]" });
  };
  const pickReason = (why: string) => {
    change({ why });
    if (why === "기타") setFocusNext({ selector: "textarea" });
  };

  const link = ({ id, proof, ended }: UnlinkedOutcome) =>
    void saver.save({ action: "link-outcome", outcomeId: id }, { text: "「신청 기록 이음」 저장했어요", leaves: proof !== null || ended !== null });

  const submit = () => {
    const { action } = check;
    if (!action) return;
    const done = {
      text: action.action === "apply" ? "「신청」 저장했어요" : "「신청 안 함」 저장했어요",
      draftKey: draftKeyOf(slot.item, 4),
      leaves: true,
    };
    const chosen = draft.file;
    if (action.action !== "apply" || !chosen) return void saver.save(action, done);
    let file: PickedFile = chosen;
    void saver.save(async () => {
      const picked = file;
      const uploaded = await uploadPicked(urls.upload, picked);
      // 「다시 저장」이 같은 파일을 또 올리지 않게 받은 번호를 남긴다.
      file = uploaded;
      onChange((now) => (now.file === picked ? { ...now, file: uploaded } : now));
      return { ...action, uploadId: uploaded.id };
    }, done);
  };

  const missed = useMain(slot.onMain, {
    label: draft.mode === "exclude" ? "저장하고 끝내기" : "저장하고 결과로",
    on: check.why === "",
    why: check.why,
    busy: saver.busy,
    run: submit,
  });

  return (
    <>
      <div ref={box} className={BLOCK}>
        {draft.mode === "exclude" ? (
          <>
            <StageHead
              icon={<IoSend />}
              title="왜 우리가 신청하지 않나요?"
              sub="저장하면 이 건은 「신청 안 함」으로 끝납니다. 우리가 이미 신청했다면 「돌아가기」를 눌러 접수증이나 접수 번호를 적으세요."
            />
            <Pills label={REASONS} caption="이유 *" options={REASON_OPTIONS} on={(why) => draft.why === why} empty={lackOf(check.empty === "reason", missed)} onPick={pickReason} />
            {draft.why === "기타" && (
              <TextField label="어떤 이유인가요? *" value={draft.memo} max={MEMO_MAX} empty={lackOf(check.empty === "memo", missed)} onChange={(memo) => change({ memo })} />
            )}
            <button type="button" disabled={saver.busy} onClick={closeDrop} className={cn(BUTTON, "justify-self-start")}>
              {COPY.back}
            </button>
          </>
        ) : (
          <>
            <StageHead
              icon={<IoSend />}
              title="신청했나요?"
              sub="접수증이나 접수 번호를 남기면 결과를 기다리는 건이 됩니다. 아직이면 그대로 두면 됩니다."
              tag={slot.item.attempt > 1 ? `${slot.item.attempt}번째 도전` : undefined}
            />
            {pickable.length > 0 && <PickFold outcomes={pickable} busy={saver.busy} onLink={link} />}
            {linked && <LinkedBand name={linked.policyName} saver={saver} />}
            <ApplyFields
              value={{ file: draft.file, receiptNo: draft.receiptNo, day: appliedDay(draft, given), kind: draft.kind }}
              onChange={change}
              empty={check.empty}
              missed={missed}
              upload={urls.upload}
              today={slot.today}
              dayHint={`${given.linkedDay ? "이은 신청에 적힌 날입니다." : "오늘로 넣었습니다."} 다르면 바꿔 주세요.`}
              askKind={given.askKind}
            />
            <button type="button" data-open-drop disabled={saver.busy} onClick={openDrop} className={cn(BUTTON, "justify-self-start")}>
              신청 안 함
            </button>
          </>
        )}
      </div>
      <SaveProblemLine saver={saver} />
    </>
  );
}
