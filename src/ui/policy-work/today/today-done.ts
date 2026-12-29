// 「오늘 끝낸 일」의 상호 옆에 적는 말 — 무엇을 했는가.
import type { DutyDone } from "../../../serve/policy-work/duty";
import type { WorkDrafts } from "../work-drafts";
import { dutyNames, todayName } from "../duty-text";
import { shortDay } from "../work-format";

const doneKey = (id: string): string => `today-done:${id}`;
/** 저장한 시각은 서버가 적는다. 이만큼 안에 있으면 내가 저장한 그것이다. */
const SAME_SAVE_MS = 60_000;

interface KeptDone {
  /** 고른 결과. */
  label: string;
  /** 카드에 보이던 할 일 제목. */
  title: string;
}

/** 방금 저장한 결과를 화면이 떠 있는 동안 맡아 둔다. 서버의 기록에는 접수 번호와 성공보수 금액, 정책 이름이 든 제목이 빠져 있다. */
export function keepDone(drafts: WorkDrafts, id: string, kept: KeptDone, at: number = Date.now()): void {
  drafts.set(doneKey(id), { ...kept, at });
}

function keptOf(done: DutyDone, drafts: WorkDrafts): KeptDone | null {
  const mine = drafts.get<KeptDone & { at: number }>(doneKey(done.id));
  return mine && Math.abs(Date.parse(done.at) - mine.at) < SAME_SAVE_MS ? mine : null;
}

/** 끝낸 일의 제목. 다시 불러온 뒤에는 정책 이름 없이 종류의 이름만 안다. */
export const doneTitle = (done: DutyDone, drafts: WorkDrafts): string => keptOf(done, drafts)?.title ?? todayName(done.kind);

/** 되돌린 저장의 이름은 지운다. 남겨 두면 같은 일을 곧바로 다시 끝냈을 때 되돌린 이름이 나온다. */
export const forgetDone = (drafts: WorkDrafts, id: string): void => drafts.set(doneKey(id), undefined);

export function doneText(done: DutyDone, drafts: WorkDrafts): string {
  const mine = keptOf(done, drafts);
  if (mine) return mine.label;
  if (done.result) return done.result;
  // 끝낸 기록에는 까닭이 없다. 오래 연락이 없던 고객일 수도 있어 「첫 연락」이라고 단정하지 않는다.
  const title = done.kind === "first_contact" ? "고객에게 연락하기" : dutyNames(done.kind).title;
  return done.againOn ? `${title} · ${shortDay(done.againOn)}에 다시` : title;
}
