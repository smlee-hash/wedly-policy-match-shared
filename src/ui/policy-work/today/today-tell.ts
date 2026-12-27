// 결과가 나왔거나 신청을 마쳤을 때 고객에게 알리는 글. 정해진 문장에 이 고객의 이름과 금액만 넣는다.
import { particle } from "../duty/duty-form";
import type { Talk } from "./today-talk";
import { subject, withName, wonText } from "./today-text";

export type TellKind = "won" | "lost" | "apply";

export interface TellOf {
  /** 글을 보내는 컨설턴트. */
  me: string;
  company: string;
  policy: string | null;
  /** 뽑힌 금액(원). 돈으로 받는 지원이 아니거나 아직 안 적었으면 `null`. */
  won: number | null;
}

export interface Tell {
  call: Talk["call"];
  sms: string;
}

const topic = (word: string): string => `${word}${particle(word) === "을" ? "은" : "는"}`;

function words(kind: TellKind, { company, policy, won }: TellOf): { news: string[]; next: string; ask: string; bye: string } {
  const name = policy?.trim() || "신청하신 지원금";
  if (kind === "won")
    return {
      news: [`${company.trim() ? `${subject(company.trim())} ` : ""}${name}${won === null ? "" : ` ${wonText(won)}`}에 선정되었습니다.`, "축하드립니다."],
      next: `${won === null ? "다음 절차를" : "지원금이 들어오는 날을"} 확인해 다시 연락드리겠습니다.`,
      ask: "다시 연락드리기 편한 시간을",
      bye: `다시 한번 축하드립니다. ${won === null ? "다음 절차를" : "날짜를"} 확인해 바로 연락드리겠습니다.`,
    };
  if (kind === "lost")
    return {
      news: [`${topic(name)} 이번에 선정되지 않았습니다.`, "기대하셨을 텐데 아쉬움이 큽니다."],
      next: "맞는 다른 지원금을 찾아 다시 연락드리겠습니다.",
      ask: "통화가 편하신 시간을",
      bye: "맞는 다른 지원금을 찾는 대로 바로 연락드리겠습니다. 감사합니다.",
    };
  return {
    news: [`${name} 신청을 마쳤습니다.`],
    next: "결과가 나오면 바로 연락드리겠습니다.",
    ask: "",
    bye: "기다리시는 동안 궁금한 점이 있으면 편하게 연락 주십시오. 감사합니다.",
  };
}

/** 전화로 할 말 네 줄과 보낼 글. */
export function tellOf(kind: TellKind, of: TellOf): Tell {
  const me = of.me.trim();
  const who = me ? `WEDLY 컨설턴트 ${me}입니다.` : "WEDLY입니다.";
  const { news, next, ask, bye } = words(kind, of);
  return {
    call: [
      { label: "첫인사", text: `안녕하세요, ${who} 대표님, 지금 잠시 통화 괜찮으실까요?` },
      { label: "용건", text: news.join(" ") },
      { label: "부탁", text: ask ? `${next} 그때 통화가 편하신 시간을 말씀해 주실 수 있을까요?` : next },
      { label: "마무리", text: bye },
    ],
    sms: [
      `안녕하세요, ${withName(of.company, "대표님")}. ${who}`,
      [...news, next].join("\n"),
      ask ? `${ask} 답장으로 남겨 주실 수 있을까요? 감사합니다.` : "궁금한 점이 있으면 답장으로 남겨 주십시오. 감사합니다.",
    ].join("\n\n"),
  };
}

const MONEY = /(?:\d[\d,]*억\s*)?\d[\d,.]*만\s?원|\d[\d,]*억\s*원|\d[\d,]*원/g;
const BASIS_LINE = /\n?[ \t]*통장에 들어온 자금 [^\n]*계산한 금액입니다\.[ \t]*/g;
const BASIS_HAS = /통장에 들어온 자금 [^\n]*계산한 금액입니다\./;
const CALC_RATE = /\d+(?:\.\d+)?\s*(?:%|퍼센트)/;

/** 글 속 금액 표기(「1,800,000원」 · 「180만 원」 · 「1억 2,000만 원」)를 원 단위 숫자로 읽는다. */
export function parseMoneyWon(token: string): number | null {
  const clean = token.replace(/,/g, "").trim();
  const eokMan = clean.match(/^(\d+)억\s*(\d+(?:\.\d+)?)만\s?원$/);
  if (eokMan) return Math.round(Number(eokMan[1]) * 100_000_000 + Number(eokMan[2]) * 10_000);
  const eok = clean.match(/^(\d+)억\s*원$/);
  if (eok) return Number(eok[1]) * 100_000_000;
  const man = clean.match(/^(\d+(?:\.\d+)?)만\s?원$/);
  if (man) return Math.round(Number(man[1]) * 10_000);
  const won = clean.match(/^(\d+)원$/);
  if (won) return Number(won[1]);
  return null;
}

const wonComma = (won: number): string => `${String(won).replace(/\B(?=(\d{3})+$)/g, ",")}원`;
const formatLike = (sample: string, won: number): string => (/만\s?원|억/.test(sample) ? wonText(won) : wonComma(won));

export const hasWon = (text: string, won: number): boolean => [...text.matchAll(MONEY)].some(([money]) => parseMoneyWon(money) === won);

/** 고쳐 쓴 글의 금액을 새 금액으로 바꾼다. 다른 숫자는 건드리지 않고, 금액이 바뀌면 모순된 계산 근거 줄을 지운다. */
export function swapWon(text: string, from: number | null, to: number | null): string {
  if (from === null || to === null || from === to) return text;
  const swapped = text.replace(MONEY, (money) => (parseMoneyWon(money) === from ? formatLike(money, to) : money));
  return swapped.replace(BASIS_LINE, "");
}

/** AI가 변형해 적은 계산 근거(다른 금액 + %)가 금액 변경 뒤에도 본문에 남아 있는지. */
const hasCalcBasis = (text: string, now: number | null): boolean =>
  CALC_RATE.test(text) &&
  [...text.matchAll(MONEY)].some(([money]) => {
    const parsed = parseMoneyWon(money);
    return parsed !== null && parsed !== now;
  });

/** 글에 옛 금액이나 어긋난 계산 근거가 남아 있는지. `text` 는 금액을 바꾼 뒤의 글이다. */
export const oldWonLeft = (text: string, from: number | null, now: number | null): boolean =>
  from !== null && from !== now && (BASIS_HAS.test(text) || hasCalcBasis(text, now) || (now === null ? hasWon(text, from) : !hasWon(text, now)));
