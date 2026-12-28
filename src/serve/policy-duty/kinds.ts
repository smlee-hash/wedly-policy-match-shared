/**
 * 할 일 종류의 등록식 목록(NO.1092). 종류를 더하려면 묶음 파일에 한 덩어리를 만들고 여기 한 줄을 더한다.
 * 이 차례로 만들어지고, 뒤 종류는 앞에서 만든 줄을 본다 — 「안부」가 맨 뒤인 까닭이다.
 */
import { checkIn, promise, setDate } from "./kinds/contact";
import type { DutyKind } from "./kinds/define";
import { callNote, deal, docs, fill, link, lookBack, nextChance, plan, proof } from "./kinds/fill";
import { aiFeedback, coachFeedback, interview, mergeFeedback } from "./kinds/meet";
import { contract, invoice, paid, received, review } from "./kinds/money";
import { answer, apply, guide } from "./kinds/policy";
import { basics, firstContact, firstGuide, owner } from "./kinds/start";

export type { DutyDraft, DutyKind } from "./kinds/define";

export const DUTY_KINDS: readonly DutyKind[] = [
  owner,
  firstContact,
  interview,
  aiFeedback,
  coachFeedback,
  mergeFeedback,
  basics,
  firstGuide,
  apply,
  answer,
  guide,
  promise,
  setDate,
  review,
  contract,
  received,
  invoice,
  paid,
  docs,
  fill,
  deal,
  plan,
  link,
  proof,
  lookBack,
  callNote,
  nextChance,
  checkIn,
];
