"use client";

// 가지 않은 글. 접수는 됐지만 나중에 못 간 글을 「보냄」으로 두지 않고, 다시 보내거나 직접 보내게 한다.
import { useState } from "react";
import type { WorkView } from "../screen-types";
import { copyText } from "./job-desk";
import { SMALL_BUTTON, TEXT_BUTTON } from "./TodayBits";
import { toName } from "./today-text";
import { TodayIcon } from "./TodayIcon";
import type { Letter, Letters, Lost } from "./use-letters";

/** 한꺼번에 여러 글이 안 가도 할 일을 덮지 않게 이만큼만 먼저 보인다. */
const FIRST = 2;

interface LostLettersProps {
  view: WorkView;
  letters: Letters;
  busy: boolean;
  onReopen: (letter: Letter) => void;
  /** 아직 끝나지 않은 할 일이면 그 일을 연다. */
  onOpen: (dutyId: string) => void;
}

export function LostLetters(props: LostLettersProps) {
  const { failed } = props.letters;
  const [all, setAll] = useState(false);
  const shown = all ? failed : failed.slice(0, FIRST);
  const rest = failed.length - shown.length;
  return (
    <>
      {shown.map((lost) => (
        <LostRow key={lost.sendId} lost={lost} {...props} />
      ))}
      {rest > 0 && (
        <button type="button" onClick={() => setAll(true)} className={`self-start ${SMALL_BUTTON}`}>
          가지 않은 글 {rest}건 더 보기
        </button>
      )}
    </>
  );
}

function LostRow({ lost, view, letters, busy, onReopen, onOpen }: LostLettersProps & { lost: Lost }) {
  const { sendId, id, companyName, text, why, letter } = lost;
  const open = view.data.duties?.duties.some((line) => line.id === id);
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-wedly-inner border border-wedly-bd-red bg-white px-4 py-3 text-wedly-sub text-wedly-t1">
      <span className="shrink-0 text-wedly-red-ink">
        <TodayIcon name="warn" size={18} />
      </span>
      <p className="min-w-0 flex-1 basis-60 break-keep [overflow-wrap:anywhere]">
        <b className="block font-semibold">{`${toName(companyName)} 보낸 글이 가지 않은 것 같아요`}</b>
        <span className="text-wedly-t2">{why || "까닭을 확인하지 못했어요."}</span>
      </p>
      {letter ? (
        <button type="button" disabled={busy} onClick={() => onReopen(letter)} className={SMALL_BUTTON}>
          다시 보내기
        </button>
      ) : (
        open && (
          <button type="button" onClick={() => onOpen(id)} className={SMALL_BUTTON}>
            할 일 열기
          </button>
        )
      )}
      <button type="button" onClick={() => void copyText(view, text)} className={SMALL_BUTTON}>
        글 복사
      </button>
      <button type="button" onClick={() => letters.drop(sendId)} className={TEXT_BUTTON}>
        알림 닫기
      </button>
    </div>
  );
}
