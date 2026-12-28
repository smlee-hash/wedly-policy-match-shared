// 가운데 카드가 일하는 동안 쥐고 있는 것 — 적던 값, 통화가 어디까지 갔는지, 저장과 복사.
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { WorkCase, WorkCompany, WorkPolicy } from "../../../serve/policy-work/types";
import { particle } from "../duty/duty-form";
import type { WorkView } from "../screen-types";
import type { DutyMoney } from "../work-api";
import { dayOffOf } from "../work-days";
import { useDraft, type WorkDrafts } from "../work-drafts";
import type { TodayLine } from "./today-line";
import { BLANK, manText, wonOf, type DueMoney, type Out, type OutInput, type OutPlace, type SavePlan } from "./today-outs";
import { firstWay, type PastTalk, type Talk } from "./today-talk";
import { oldWonLeft, swapWon, type TellKind } from "./today-tell";
import type { JobProblem, Outgoing } from "./use-job";
import { usePast, useScript, type SendDesk } from "./use-talk";

export interface JobDraft extends Omit<OutInput, "amount"> {
  /** 아직 고치지 않았으면 null. 서버가 알려 준 금액을 보인다. */
  amount: string | null;
  /** 칸이 열린 결과. */
  open: string | null;
  phase: "before" | "live" | "after";
  /** 통화를 시작한 때. */
  since: number;
  said: number[];
  way: "call" | "sms" | null;
  /** 신청 사이트나 공고 페이지를 열어 봤다. */
  seen: boolean;
  /** 통장에 없어 고객에게 여쭤보는 중. */
  asking: boolean;
  /** 청구하기 전에 전화로 알렸다. */
  told: boolean;
  /** 고쳐 쓴 글. 고치지 않았으면 null. */
  text: string | null;
  /** 글을 고칠 때의 금액(원). 금액을 바꾸면 글 속 금액도 바꾸려고 적어 둔다. */
  textWon: number | null;
  /** 결과와 신청을 알리는 글 가운데 고쳐 쓴 것. */
  tells: Partial<Record<TellKind, { text: string; won: number | null }>>;
  /** 전화를 안 받을 때 남기는 글을 고쳐 쓴 것. */
  leave: string | null;
}
export const FRESH: JobDraft = {
  ...BLANK,
  amount: null,
  open: null,
  phase: "before",
  since: 0,
  said: [],
  way: null,
  seen: false,
  asking: false,
  told: false,
  text: null,
  textWon: null,
  tells: {},
  leave: null,
};
const fresh = (): JobDraft => FRESH;
export const draftKey = (id: string): string => `today:${id}`;

/** 다른 고객으로 옮기면 통화와 열린 칸을 닫는다. 고쳐 쓴 글과 접수 번호는 남긴다. */
export function restDraft(drafts: WorkDrafts, id: string): void {
  const now = drafts.get<JobDraft>(draftKey(id));
  if (now) drafts.set(draftKey(id), { ...now, open: null, phase: now.phase === "live" ? "before" : now.phase });
}

export interface JobBodyProps {
  view: WorkView;
  line: TodayLine;
  item: WorkCase | null;
  /** 입금 · 청구 일의 금액. 모르면 null. */
  money: DutyMoney | null;
  /** 금액을 읽다가 실패했다. 「없음」과 다르게 말한다. */
  moneyFailed?: boolean;
  saving: boolean;
  /** 저장하지 못한 까닭. `stale` 이면 그 사이 바뀐 일이라 다시 읽어야 한다. */
  problem: JobProblem | null;
  /** 이 화면에서 글을 바로 보낼 수 있는지. */
  send: SendDesk;
  /** `letter` 가 있으면 글을 먼저 접수하고 저장한다. */
  onSave: (plan: SavePlan, letter?: Outgoing) => void;
  /** 전화를 걸거나 끊어 몸통이 통째로 바뀌었다. 화면이 카드 머리로 데려간다. */
  onTurn?: () => void;
}

export interface Desk extends JobBodyProps {
  place: OutPlace;
  company: WorkCompany | null;
  policy: WorkPolicy | null;
  talk: Talk;
  /** 전할 말을 읽는 중. */
  reading: boolean;
  /** 고친 금액에 맞춰 글을 다시 받는 중. */
  fixing: boolean;
  /** 고객사 기록에서 가져온 지난 통화와 접수 번호. */
  past: PastTalk;
  due: DueMoney;
  draft: JobDraft;
  input: OutInput;
  way: "call" | "sms";
  text: string;
  /** 고쳐 쓴 글에 옛 금액이 남아 있을 수 있다. */
  oldWon: boolean;
  onText: (text: string) => void;
  edit: (patch: Partial<JobDraft>) => void;
  /** 고치고 카드 머리로 올라간다. */
  turn: (patch: Partial<JobDraft>) => void;
  onInput: (patch: Partial<OutInput>) => void;
  /** 결과를 바꿔 열면 앞 결과에 적던 값은 비운다. */
  openOut: (out: Out | null) => void;
  copy: (text: string, name?: string) => Promise<void>;
}

export async function copyText({ notify }: Pick<WorkView, "notify">, text: string, name?: string): Promise<void> {
  if (!text.trim()) return notify({ text: "보낼 글이 비어 있어요", note: "글을 적은 뒤 다시 눌러 주세요.", tone: "error" });
  try {
    await navigator.clipboard.writeText(text);
    notify(name ? { text: `${name}${particle(name)} 복사했어요`, note: text } : { text: "복사했어요", note: "카카오톡에 붙여 넣으면 돼요." });
  } catch {
    notify({ text: "복사하지 못했어요", note: "글을 직접 골라 복사해 주세요.", tone: "error" });
  }
}

export function useDesk(props: JobBodyProps): Desk {
  const { view, line, item, money, moneyFailed, onTurn } = props;
  const { drafts, index, today, data, endpoints } = view;
  const [draft, setDraft] = useDraft(drafts, draftKey(line.id), fresh);
  const edit = useCallback((patch: Partial<JobDraft>) => setDraft((now) => ({ ...now, ...patch })), [setDraft]);
  // 바뀐 몸통이 그려진 뒤에 자리를 재야 해서 누른 때가 아니라 다음 그림에서 알린다.
  const turned = useRef(false);
  const turn = (patch: Partial<JobDraft>) => {
    turned.current = true;
    edit(patch);
  };
  useEffect(() => {
    if (!turned.current) return;
    turned.current = false;
    onTurn?.();
  }, [draft, onTurn]);
  const isDayOff = useMemo(() => dayOffOf(data.daysOff), [data.daysOff]);
  const due: DueMoney = { grant: money?.grant ?? null, fee: money?.fee == null ? null : Math.max(0, money.fee - (money.paid ?? 0)) };
  const known = line.kind === "received" ? due.grant : due.fee;
  const amount = draft.amount ?? (known ? manText(known) : "");
  const won = wonOf(amount);
  // 금액을 읽는 중이면 기다린다. 금액 없는 글을 먼저 보였다가 바꾸지 않는다.
  const hold = line.kind === "invoice" && !!endpoints.dutyMoney && !money && !moneyFailed;
  const { talk, reading, fixing } = useScript(endpoints.dutyScript, line, won, hold);
  const past = usePast(endpoints.journey, line);
  const text = draft.text === null ? talk.sms : swapWon(draft.text, draft.textWon, won);
  return {
    ...props,
    place: { line, staged: !!endpoints.journey && item !== null, today, isDayOff },
    company: index.companies.get(line.customerKey) ?? null,
    policy: line.bucketKey ? (index.policies.get(line.bucketKey) ?? null) : null,
    talk,
    reading,
    fixing: fixing && draft.text === null,
    past,
    due,
    draft,
    input: { ...draft, amount },
    way: draft.way ?? firstWay(line, talk, today),
    text,
    oldWon: draft.text !== null && oldWonLeft(text, draft.textWon, won),
    onText: (next) => edit({ text: next, textWon: line.kind === "invoice" ? won : null }),
    edit,
    turn,
    onInput: edit,
    openOut: (out) => edit({ open: out?.id ?? null, day: out?.form === "money" ? today : "", time: BLANK.time, memo: "", reason: "" }),
    copy: (text, name) => copyText(view, text, name),
  };
}
