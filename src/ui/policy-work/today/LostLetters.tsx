"use client";

// 가지 않은 글. 접수는 됐지만 나중에 못 간 글을 「보냄」으로 두지 않고, 다시 보내거나 직접 보내게 한다.
import type { WorkView } from "../screen-types";
import { copyText } from "./job-desk";
import { SMALL_BUTTON, TEXT_BUTTON } from "./TodayBits";
import { TodayIcon } from "./TodayIcon";
import type { Letter, Letters } from "./use-letters";

export function LostLetters({ view, letters, busy, onReopen }: { view: WorkView; letters: Letters; busy: boolean; onReopen: (letter: Letter) => void }) {
  return letters.failed.map((letter) => {
    const { sendId, line, text, why } = letter;
    return (
      <div key={sendId} role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-wedly-inner border border-wedly-bd-red bg-white px-4 py-3 text-wedly-sub text-wedly-t1">
        <span className="shrink-0 text-wedly-red-ink">
          <TodayIcon name="warn" size={18} />
        </span>
        <p className="min-w-0 flex-1 basis-60 break-keep [overflow-wrap:anywhere]">
          <b className="block font-semibold">{line.companyName}에 보낸 글이 가지 않았어요</b>
          <span className="text-wedly-t2">{why || "까닭을 확인하지 못했어요."}</span>
        </p>
        <button type="button" disabled={busy} onClick={() => onReopen(letter)} className={SMALL_BUTTON}>
          다시 보내기
        </button>
        <button type="button" onClick={() => void copyText(view, text)} className={SMALL_BUTTON}>
          글 복사
        </button>
        <button type="button" onClick={() => letters.drop(sendId)} className={TEXT_BUTTON}>
          알림 닫기
        </button>
      </div>
    );
  });
}
