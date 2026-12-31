// 가운데 카드의 저장과 금액 읽기. 저장은 한 번에 하나만 보내고, 못 했으면 적던 값을 그대로 둔다.
// 글을 함께 보낼 때는 보내기 접수가 먼저다. 접수하지 못했으면 저장도 하지 않는다.
import { useEffect, useRef, useState } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCase } from "../../../serve/policy-work/types";
import { todayText } from "../duty-text";
import type { WorkView } from "../screen-types";
import { cancelLetter, readDutyMoney, sendLetter, WorkRequestError, type DutyMoney, type SentLetter } from "../work-api";
import { draftKey, FRESH, type JobDraft } from "./job-desk";
import { forgetDone, keepDone } from "./today-done";
import { letterToast, undoFailed } from "./today-letter";
import type { SavePlan } from "./today-outs";
import { sendPlan, type Undo } from "./today-save";
import { withName } from "./today-text";
import type { Letter, Letters } from "./use-letters";
import type { SendDesk } from "./use-talk";

/** 저장하면서 함께 보낼 글. `keep` 은 되돌렸을 때 이 글을 다시 넣을 자리다. */
export interface Outgoing {
  text: string;
  keep: Partial<JobDraft>;
}

export interface JobProblem {
  id: string;
  text: string;
  /** 지금 어떤 상태인지: 글이 갔는지, 다시 눌러도 되는지. */
  note: string;
  stale: boolean;
  /** 글을 접수하지 못했다. 다른 방법으로 보냈다고 적고 넘어갈 수 있다. */
  refused: boolean;
}

export interface JobSave {
  saving: boolean;
  problem: JobProblem | null;
  save: (line: DutyLine, item: WorkCase | null, plan: SavePlan, letter?: Outgoing) => Promise<void>;
  /** 가지 않은 글: 저장을 되돌리고 그 글이 든 카드를 다시 연다. */
  reopen: (letter: Letter) => Promise<void>;
}

/** 보내려던 글. 접수가 끝났으면 `sent` 가 있고, 그 뒤로는 저장만 다시 한다. */
interface Attempt {
  key: string;
  text: string;
  version: number;
  sent?: SentLetter;
  /** 앞서 저장한 답을 받지 못했다. 저장이 됐을 수도 있다. */
  doubt?: boolean;
}

const attemptKey = (id: string): string => `today-letter:${id}`;
const statusOf = (error: unknown): number => (error instanceof WorkRequestError ? error.status : 0);
const codeOf = (error: unknown): string | null => (error instanceof WorkRequestError ? error.code : null);
/** 서버가 답을 주지 못했다. 됐는지 안 됐는지 알 수 없다. */
const unsure = (error: unknown): boolean => statusOf(error) === 0 || statusOf(error) >= 500;

const KEPT = "적은 것은 그대로 있어요.";
const RELOAD = "다시 불러오면 지금 할 일이 나와요.";
/** 서버가 준 글이 이미 한 말은 되풀이하지 않는다. */
const againNote = (text: string): string => [!text.includes("그대로") && KEPT, !text.includes("다시 눌러") && "다시 눌러 주세요."].filter(Boolean).join(" ");

function refusal(id: string, error: unknown): JobProblem {
  const stale = codeOf(error) === "STALE";
  const twice = unsure(error) && codeOf(error) === null;
  const note = stale ? RELOAD : twice ? `${KEPT} 다시 눌러도 같은 글이 두 번 가지 않아요.` : `글은 가지 않았고 저장도 하지 않았어요. ${KEPT}`;
  return { id, text: (error as Error).message, note, stale, refused: true };
}

/** `settle` 은 저장했을 때(줄을 빼고 다음 일로)와 되돌렸을 때(줄을 다시 넣고) 부른다. */
export function useJobSave(view: WorkView, letters: Letters, desk: SendDesk, settle: (line: DutyLine, undone: boolean) => void): JobSave {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<JobSave["problem"]>(null);
  // 되돌리기는 저장한 지 몇 초 뒤에 눌린다. 그때의 화면으로 부른다.
  const latest = useRef({ view, letters, settle });
  useEffect(() => {
    latest.current = { view, letters, settle };
  });

  const putBack = async (line: DutyLine, kept: unknown): Promise<void> => {
    const { view: now, settle: put } = latest.current;
    now.drafts.set(draftKey(line.id), kept);
    forgetDone(now.drafts, line.id);
    put(line, true);
    await now.reload(line.customerKey);
    // 되돌리기는 다른 탭에서도 눌린다.
    latest.current.view.go({ tab: "today", dutyId: line.id });
  };

  const takeBack = async (line: DutyLine, kept: unknown, undo: NonNullable<Undo>) => {
    const tell = latest.current.view.notify;
    let letter: "none" | "stopped" | "gone";
    try {
      letter = await latest.current.letters.stop(line.id);
    } catch (error) {
      return tell(undoFailed(error));
    }
    if (letter === "gone") return tell({ text: "이미 보낸 글은 되돌릴 수 없어요", note: "저장한 것도 그대로 두었어요.", tone: "error" });
    try {
      await undo();
    } catch (error) {
      return tell(undoFailed(error, letter === "stopped"));
    }
    const note = `${letter === "stopped" ? "글도 보내지 않았어요. " : ""}다시 할 차례에 넣었어요. 적었던 것도 그대로 있어요.`;
    tell({ text: withName(line.companyName, "되돌렸어요"), note });
    await putBack(line, kept);
  };

  const reopen: JobSave["reopen"] = async (letter) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    const { line, undo, sendId } = letter;
    try {
      if (!undo) throw new Error("이 일은 여기서 되돌릴 수 없어요.");
      await undo();
    } catch (error) {
      const note = `${(error as Error).message} 글을 복사해 직접 보내 주세요.`;
      return latest.current.view.notify({ text: "다시 열지 못했어요", note, tone: "error" });
    } finally {
      busy.current = false;
      setSaving(false);
    }
    latest.current.letters.drop(sendId);
    await putBack(line, letter.kept);
  };

  /** 글을 접수한다. 접수는 됐는데 저장만 못 한 글이면 다시 보내지 않는다. */
  const hand = async (url: string, line: DutyLine, text: string): Promise<SentLetter> => {
    const { drafts } = view;
    const slot = attemptKey(line.id);
    const before = drafts.get<Attempt>(slot);
    if (before?.sent && before.version === line.version) return before.sent;
    // 답을 못 받은 채 같은 글을 다시 누르면 같은 열쇠로 보낸다. 서버는 처음 접수한 한 번만 보낸다.
    const same = before && before.text === text && before.version === line.version;
    const attempt: Attempt = same ? before : { key: crypto.randomUUID(), text, version: line.version };
    drafts.set(slot, attempt);
    try {
      const sent = await sendLetter(url, { id: line.id, version: line.version, text, key: attempt.key });
      drafts.set(slot, { ...attempt, sent });
      return sent;
    } catch (error) {
      if (!unsure(error)) drafts.set(slot, undefined);
      throw error;
    }
  };

  /** 접수한 뒤 저장하지 못했다. 저장이 분명히 안 됐으면 글도 멈춘다. */
  const holdBack = async (url: string, line: DutyLine, sent: SentLetter, error: unknown): Promise<JobProblem> => {
    const problem = { id: line.id, text: (error as Error).message, stale: statusOf(error) === 409, refused: false };
    const slot = attemptKey(line.id);
    const before = view.drafts.get<Attempt>(slot);
    if (unsure(error)) {
      if (before) view.drafts.set(slot, { ...before, doubt: true });
      return { ...problem, note: `글은 접수됐어요. ${KEPT} 다시 누르면 저장만 해요.` };
    }
    // 앞서 누른 저장이 됐을 수 있다. 그 글까지 멈추면 안 보낸 글이 「보냄」으로 남는다.
    if (problem.stale && before?.doubt) return { ...problem, note: `글은 접수됐고, 앞서 누른 저장이 이미 끝났을 수 있어요. ${RELOAD}` };
    try {
      await cancelLetter(url, sent.sendId);
    } catch (failed) {
      const gone = codeOf(failed) === "SENT" ? "글은 이미 갔고 저장만 안 됐어요." : "글은 멈추지 못했고 저장만 안 됐어요.";
      return { ...problem, note: `${gone} ${problem.stale ? RELOAD : "다시 누르면 저장만 해요."}` };
    }
    view.drafts.set(slot, undefined);
    return { ...problem, note: `글도 보내지 않았어요. ${problem.stale ? RELOAD : againNote(problem.text)}`.trim() };
  };

  const save: JobSave["save"] = async (line, item, plan, letter) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setProblem(null);
    const url = view.endpoints.dutySend;
    let sent: SentLetter | null = null;
    try {
      if (letter && url) {
        try {
          sent = await hand(url, line, letter.text);
        } catch (error) {
          if (codeOf(error) === "OFF") desk.turnOff();
          return setProblem(refusal(line.id, error));
        }
      }
      let undo: Undo;
      try {
        undo = await sendPlan(view.endpoints, line, item, plan);
      } catch (error) {
        const stale = statusOf(error) === 409;
        const text = (error as Error).message;
        const plain = { id: line.id, text, note: stale ? RELOAD : againNote(text), stale, refused: false };
        return setProblem(sent && url ? await holdBack(url, line, sent, error) : plain);
      }
      const { view: now, settle: put } = latest.current;
      const key = draftKey(line.id);
      const kept = letter ? { ...FRESH, ...now.drafts.get<JobDraft>(key), ...letter.keep } : now.drafts.get<JobDraft>(key);
      // 앞서 접수만 된 글도 함께 기억한다. 글 없이 저장했더라도 되돌리면 그 글까지 멈춘다.
      const handed = now.drafts.get<Attempt>(attemptKey(line.id));
      now.drafts.set(key, undefined);
      now.drafts.set(attemptKey(line.id), undefined);
      if (handed?.sent && handed.version === line.version) {
        const { sendId, state, at } = handed.sent;
        latest.current.letters.add({ sendId, state, at, why: null, line, text: handed.text, since: Date.now(), looks: 0, undo, kept: kept ?? {} });
      }
      keepDone(now.drafts, line.id, { label: plan.label, title: todayText(line, now.today).title });
      put(line, false);
      // 저장하는 동안 다른 고객을 골랐으면 그 고객에 머문다.
      if (!now.state.dutyId || now.state.dutyId === line.id) now.go({ dutyId: null });
      now.notify({ ...letterToast(line.companyName, plan, sent, now.today), undo: undo ? () => void takeBack(line, kept, undo) : undefined });
      // 새로 읽는 동안에도 다음 일은 바로 할 수 있다.
      void now.reload(line.customerKey);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  return { saving, problem, save, reopen };
}

const MONEY_KINDS: ReadonlySet<string> = new Set(["received", "invoice", "paid"]);

/** 입금 · 청구 일을 열 때만 금액을 읽는다. 못 읽어도 일은 할 수 있다. 둘 다 비었으면 아직 읽는 중이다. */
export function useMoney(url: string | undefined, line: DutyLine): { money: DutyMoney | null; failed: boolean } {
  const { id, version } = line;
  const read = url !== undefined && MONEY_KINDS.has(line.kind);
  const reqKey = read ? `${url}|${id}|${version}` : null;
  const [got, setGot] = useState<{ key: string; money: DutyMoney | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (!read || !reqKey) return;
    const stop = new AbortController();
    readDutyMoney(url, id, stop.signal).then(
      (money) => !stop.signal.aborted && setGot({ key: reqKey, money, failed: !money }),
      () => !stop.signal.aborted && setGot({ key: reqKey, money: null, failed: true }),
    );
    return () => stop.abort();
  }, [read, reqKey, url, id, version]);
  if (!reqKey || got?.key !== reqKey) return { money: null, failed: false };
  return { money: got.money, failed: got.failed };
}
