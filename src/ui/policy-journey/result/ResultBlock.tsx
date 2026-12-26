"use client";
import { useEffect, useRef } from "react";
import { IoClipboard } from "react-icons/io5";
import type { WorkCase } from "../../../serve/policy-work/types";
import { RESULT_TEXT } from "../../policy-work/work-format";
import type { ResultDraft } from "../drafts";
import { uploadPicked } from "../journey-api";
import { BLOCK, lackOf, Pills, SaveProblemLine, StageHead } from "../parts";
import type { BlockProps, SaveDone } from "../types";
import { draftKeyOf, useMain } from "../use-case";
import { checkResult } from "./result-check";
import { ResultFields } from "./ResultFields";

const ASK = {
  title: "결과가 나왔나요?",
  sub: "통보받은 대로 고르세요. 신청한 뒤 그만두었으면 「포기」입니다. 아직이면 그대로 두면 됩니다.",
};
// 올라온 파일 물음에 「네」라고 답하고 왔으면 결과를 다시 묻지 않고 날짜를 묻는다.
const ASK_DAY = {
  title: "선정된 날이 맞나요?",
  sub: "올라온 파일을 보고 「선정」을 골라 두었습니다. 날짜를 확인하고 저장하세요. 결과가 다르면 다시 고르면 됩니다.",
};

const CHOICES = (["approved", "rejected", "dropped"] as const).map((key) => ({ key, name: RESULT_TEXT[key].text }));

/** 「되돌리기」로 결과 칸에 돌아온다는 표시를 맡기는 열쇠. */
export const undoneKeyOf = (item: Pick<WorkCase, "id">): string => draftKeyOf(item, 5, "undone");

export function ResultBlock({ ctx, draft, onChange, focusAt }: BlockProps<ResultDraft> & { focusAt: number }) {
  const { slot, urls, saver } = ctx;
  const check = checkResult(draft, slot.today);
  const ask = draft.fromFile && draft.result === "approved" ? ASK_DAY : ASK;

  const choices = useRef<HTMLDivElement>(null);

  // 되돌려서 돌아온 칸이면 골라 둔 결과로 초점을 옮긴다.
  useEffect(() => {
    const pressed = choices.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    const mark = undoneKeyOf(slot.item);
    if (!pressed || !slot.drafts.get(mark)) return;
    slot.drafts.set(mark, undefined);
    pressed.focus();
  });

  const run = () => {
    const { action, file } = check;
    if (!action) return;
    const done: SaveDone = { text: `「결과 · ${RESULT_TEXT[action.result].text}」 저장했어요`, draftKey: draftKeyOf(slot.item, 5), leaves: true };
    const body = file
      ? async () => {
          const uploaded = await uploadPicked(urls.upload, file);
          onChange((now) => ({ ...now, file: uploaded }));
          return { ...action, uploadIds: [uploaded.id] };
        }
      : action;
    void saver.save(body, done);
  };
  const missed = useMain(slot.onMain, { label: "저장하고 돌아보기로", on: check.action !== null, why: check.why, busy: saver.busy, run });

  return (
    <>
      <div className={BLOCK}>
        <StageHead icon={<IoClipboard className="size-5" />} title={ask.title} sub={ask.sub} />
        <div ref={choices} className="min-w-0">
          <Pills
            label="결과"
            options={CHOICES}
            on={(key) => key === draft.result}
            empty={lackOf(check.empty === "result", missed)}
            onPick={(result) => onChange((now) => ({ ...now, result }))}
          />
        </div>
        <ResultFields draft={draft} onChange={onChange} empty={check.empty} missed={missed} today={slot.today} upload={urls.upload} focusAt={focusAt} />
      </div>
      <SaveProblemLine saver={saver} />
    </>
  );
}
