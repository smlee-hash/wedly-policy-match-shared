"use client";
import { useRef } from "react";
import { IoClipboard } from "react-icons/io5";
import { kstDateKey } from "../../../serve/policy-deadline/kst";
import { RESULT_TEXT } from "../../policy-work/work-format";
import type { ResultDraft } from "../drafts";
import { withUpload } from "../journey-api";
import { EditBlock, lackOf, Pills, SaveProblemLine, StageHead } from "../parts";
import type { BlockProps, SaveDone } from "../types";
import { draftKeyOf, useMain, useReturned } from "../use-case";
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

export function ResultBlock({ ctx, draft, onChange, focusAt }: BlockProps<ResultDraft> & { focusAt: number }) {
  const { slot, urls, read, saver } = ctx;
  const appliedAt = read.row?.appliedAt;
  const check = checkResult(draft, { today: slot.today, appliedOn: appliedAt ? kstDateKey(new Date(appliedAt)) : null });
  const ask = draft.fromFile && draft.result === "approved" ? ASK_DAY : ASK;

  const choices = useRef<HTMLDivElement>(null);
  useReturned(slot, () => choices.current?.querySelector<HTMLElement>('[aria-pressed="true"]'));

  const run = () => {
    const { action, file } = check;
    if (!action) return;
    const done: SaveDone = { text: `「결과 · ${RESULT_TEXT[action.result].text}」 저장했어요`, draftKey: draftKeyOf(slot.item, 5), leaves: true };
    void saver.save(file ? withUpload(urls.upload, file, onChange, (id) => ({ ...action, uploadIds: [id] })) : action, done);
  };
  const missed = useMain(slot.onMain, { label: "저장하고 돌아보기로", on: check.action !== null, why: check.why, busy: saver.busy, run });

  return (
    <>
      <EditBlock busy={saver.busy}>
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
      </EditBlock>
      <SaveProblemLine saver={saver} />
    </>
  );
}
