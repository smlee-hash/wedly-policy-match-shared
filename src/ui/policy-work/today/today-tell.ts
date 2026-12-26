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

const MONEY = /\d[\d,.]*(?:만 원|원)/g;

export const hasWon = (text: string, won: number): boolean => [...text.matchAll(MONEY)].some(([money]) => money === wonText(won));

/** 고쳐 쓴 글의 금액을 새 금액으로 바꾼다. 다른 숫자는 건드리지 않는다. */
export const swapWon = (text: string, from: number | null, to: number | null): string =>
  from === null || to === null || from === to ? text : text.replace(MONEY, (money) => (money === wonText(from) ? wonText(to) : money));

/** 글에 옛 금액이 남아 있는지. `text` 는 금액을 바꾼 뒤의 글이다. */
export const oldWonLeft = (text: string, from: number | null, now: number | null): boolean =>
  from !== null && from !== now && (now === null ? hasWon(text, from) : !hasWon(text, now));
