/**
 * 「오늘 할 일」(NO.1092)의 전화 말 · 카카오톡 글 · 결과 카드 · 나눈 이야기 한 줄. 화면이 바로 부르는 순수 함수라 서버도 DB 도 모른다.
 * 문장은 승인 시안의 틀을 옮긴 것이다. 값이 없으면 지어내지 않고 그 문장을 뺀다. 전화 말은 「~습니다」, 글은 해요체다.
 */
import { formatWon, isValidDate } from "../../customer-outcome/judgment";
import { addDays } from "../policy-deadline/business-days";
import { ownerActsOf, type OwnerAct } from "./owner-acts";
import {
  commonDocOf,
  type DutyBrief,
  type DutyOutcomeId,
  type DutyTalked,
  type DutyWords,
  type NeedAnswer,
  type NeedDoc,
  type OutcomeCard,
  type PolicyAt,
  type PolicyBrief,
  type PolicyStep,
  type WordDays,
  type WordsPick,
} from "./today-types";
import type { DutyFactValue, DutyLine } from "./types";

type Text = string | false | null | undefined;
type Other = Pick<PolicyBrief, "name" | "amount" | "closeOn">;

const HELLO = "대표님, 안녕하세요.";
const GREET = `${HELLO}\nWEDLY 담당자예요.`;
const NEW_GREET = `${HELLO}\n앞으로 대표님 회사를 맡을 WEDLY 담당자예요.`;
const BYE = "감사합니다.";
const RECAP = "전화를 끊고 나서 카톡으로 다시 정리해 보내 드리겠습니다.";
const TEN_MINUTES = "10분쯤 걸립니다. 지금 괜찮으세요?";

const compact = (parts: readonly Text[]): string[] => parts.filter((part): part is string => Boolean(part));
const text = (...parts: Text[]): string => compact(parts).join("\n\n");
const lines = (...parts: Text[]): string => compact(parts).join("\n");
export const sentences = (...parts: Text[]): string => compact(parts).join(" ");
const nums = (items: readonly string[]): string => items.map((item, i) => `${i + 1}. ${item}`).join("\n");
const dots = (items: readonly string[]): string => items.map((item) => `• ${item}`).join("\n");
const section = (title: string, items: readonly string[], list = dots): Text => items.length > 0 && `◆ ${title}\n${list(items)}`;
const COUNT = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
const many = (n: number): string => (COUNT[n] ? `${COUNT[n]} 가지` : `${n}가지`);

// ---------------------------------------------------------------- 조사 · 날짜 · 금액

/** 숫자를 읽었을 때의 받침 — 영 일 이 삼 사 오 육 칠 팔 구. 8 은 ㄹ 이다. */
const DIGIT_FINAL = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0];

/** 마지막 글자의 받침 번호. 뒤에 붙은 괄호 묶음은 빼고 앞말을 본다. 한글 · 숫자가 아니면 받침이 없는 것으로 친다. */
function finalOf(word: string): number {
  const bare = word.replace(/(\s*[([（][^()[\]（）]*[)\]）])+\s*$/, "") || word;
  const last = bare.replace(/[^0-9A-Za-z가-힣]+$/, "").slice(-1);
  if (/[0-9]/.test(last)) return DIGIT_FINAL[Number(last)]!;
  return /[가-힣]/.test(last) ? (last.charCodeAt(0) - 0xac00) % 28 : 0;
}
export const josa = (word: string, closed: string, open: string): string => (finalOf(word) ? closed : open);
export const eul = (word: string): string => `${word}${josa(word, "을", "를")}`;
/** ㄹ 받침 뒤에는 「로」다. */
const ro = (word: string): string => `${word}${finalOf(word) && finalOf(word) !== 8 ? "으로" : "로"}`;

const WEEK = "일월화수목금토";
/** 요일 한 글자. 날짜인 것만 넘긴다. */
export const weekday = (day: string): string => WEEK[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
/** 전화로 말하는 날짜 「12월 30일」. 날짜가 아니면 빈 글자다. */
export const md = (day: string | null | undefined): string =>
  isValidDate(day) ? `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일` : "";
/** 글에 적는 날짜 「12월 30일(수)」. */
const mdw = (day: string | null | undefined): string =>
  isValidDate(day) ? `${md(day)}(${weekday(day)})` : "";
const isPast = (day: string | null, today: string): boolean => isValidDate(day) && isValidDate(today) && day < today;
/** `tomorrow` 는 다음 근무일이라 바로 다음 날이 아니면 날짜로 말한다. */
const nextDay = ({ today, tomorrow }: WordDays): string => {
  if (!isValidDate(tomorrow)) return "";
  return isValidDate(today) && addDays(today, 1) === tomorrow ? "내일" : `${md(tomorrow)}에`;
};
/** 약속 한 줄 — 「12월 30일(수) 14:00 다시 전화하기」. 날짜가 아니면 null. */
export const promiseSay = (day: string, time: string, what: string): string | null => (mdw(day) ? sentences(mdw(day), time, what) : null);

const positive = (n: number | null | undefined): number | null => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);
export const won = (n: number): string => formatWon(n).replace(/(만|억)원$/, "$1 원");
export const fact = (value: DutyFactValue | undefined): string => (typeof value === "string" ? value.trim() : "");

/** 받는 법 · 물을 말은 해요체로 올 수 있어 전화 말투로 바꾼다. 묻는 말과 「~주세요」는 그대로 둔다. */
const FORMAL: readonly [RegExp, string][] = [
  [/거예요(?=[.!]|$)/gm, "것입니다"],
  [/(?:이에요|예요)(?=[.!]|$)/gm, "입니다"],
  [/(?:돼요|되어요)(?=[.!]|$)/gm, "됩니다"],
  [/해요(?=[.!]|$)/gm, "합니다"],
  [/있어요(?=[.!]|$)/gm, "있습니다"],
  [/없어요(?=[.!]|$)/gm, "없습니다"],
  [/드려요(?=[.!]|$)/gm, "드립니다"],
  [/받아요(?=[.!]|$)/gm, "받습니다"],
  [/나와요(?=[.!]|$)/gm, "나옵니다"],
];
const formal = (value: string): string => FORMAL.reduce((out, [from, to]) => out.replace(from, to), value);

// ---------------------------------------------------------------- 정책 한 건의 공통 말

const moneyWord = (p: PolicyBrief): string => (p.pays === "loan" ? "빌릴" : "받을");
const amountSay = (p: PolicyBrief): Text => p.amount && `${moneyWord(p)} 수 있는 돈은 ${p.amount}입니다.`;

/** 마감 날짜가 없으면 까닭(「예산이 떨어지면 끝남」)을 말한다. */
export function closeSay(p: PolicyBrief): string {
  if (md(p.closeOn)) return `신청은 ${md(p.closeOn)}에 끝납니다.`;
  if (!p.closeNote) return "";
  return /끝남$/.test(p.closeNote) ? `신청은 ${p.closeNote.replace(/끝남$/, "끝납니다")}.` : `신청 마감은 ${p.closeNote}입니다.`;
}
function closeTalk(p: PolicyBrief): string {
  if (mdw(p.closeOn)) return `신청은 ${mdw(p.closeOn)}에 끝나요.`;
  if (!p.closeNote) return "";
  return /끝남$/.test(p.closeNote)
    ? `신청은 ${p.closeNote.replace(/끝남$/, "끝나요")}.`
    : `신청 마감은 ${p.closeNote}${josa(p.closeNote, "이에요", "예요")}.`;
}
const policyFacts = (p: PolicyBrief): string[] =>
  compact([p.amount && `${moneyWord(p)} 수 있는 돈: ${p.amount}`, (mdw(p.closeOn) || p.closeNote) && `신청 마감: ${mdw(p.closeOn) || p.closeNote}`]);

/** 전화를 안 받을 때의 글 — 왜 전화했는지 알려 통화가 되게 한다. */
const missTalk = (days: WordDays, about: string, points: readonly Text[], head = "통화로 말씀드릴 것", hello = GREET): string =>
  text(
    hello,
    `${about} 전화드렸는데 연결되지 않아 카톡 남겨요.`,
    section(head, compact(points)),
    lines("통화하기 편한 날과 시각을 이 카톡방에 남겨 주세요.", sentences("답이 없으시면", nextDay(days), "다시 전화드릴게요."), BYE),
  );

const words = (say: readonly Text[], after: string | null, missed: string, end: string | null = null, needs: DutyWords["needs"] = []): DutyWords => ({
  say: compact(say),
  needs,
  end,
  talk: { after, missed },
});

// ---------------------------------------------------------------- 모자란 것 부탁

interface Wanted {
  answers: { name: string; say: string; talk: string }[];
  /** `name` 은 서류 이름, `label` 은 부탁 목록의 이름. `how` 는 글에 덧붙일 받는 법. */
  docs: { name: string; label: string; say: string; how: string | null }[];
}

const NONE: ReadonlySet<string> = new Set();
const isEmpty = (w: Wanted): boolean => w.answers.length === 0 && w.docs.length === 0;

const answerWanted = (a: NeedAnswer): Wanted["answers"][number] => {
  const ask = a.ask || `${eul(a.name)} 알려 주세요.`;
  return { name: a.name, say: formal(sentences(ask, a.more)), talk: compact([ask, a.more]).join("\n   ") };
};
/** 받는 곳 · 받는 법을 모르면 이름과 쓰는 까닭만 말한다. */
const docWanted = (d: NeedDoc): Wanted["docs"][number] => ({
  name: d.name,
  label: d.name,
  say: d.tell ? formal(d.tell) : sentences(`${eul(d.name)} 보내 주세요.`, d.source ? `받는 곳은 ${d.source}입니다.` : d.why && formal(d.why)),
  how: d.tell ?? (d.source ? `받는 곳: ${d.source}` : d.why),
});

const wantedOf = (p: PolicyBrief, heard: ReadonlySet<string>): Wanted => ({
  answers: p.answers.filter((a) => !heard.has(a.key)).map(answerWanted),
  docs: p.docs.filter((d) => !d.got && !heard.has(d.key)).map(docWanted),
});

/** 정책이 정해지기 전에는 할 일 줄의 `asks` 가 부탁할 것이다. 공통 서류는 받는 법까지 안다. */
function lineWanted(line: DutyLine, { papers = [] }: Pick<DutyBrief, "papers">, heard: ReadonlySet<string>): Wanted {
  const left = line.asks.filter((a) => !a.got && !heard.has(a.factKey));
  const paperOf = (factKey: string): NeedDoc | undefined => papers.find(({ key }) => key === commonDocOf(factKey));
  return {
    answers: left
      .filter((a) => !a.doc)
      .map((a) => {
        const ask = a.ask || `${eul(a.label)} 알려 주세요.`;
        return { name: a.label, say: formal(ask), talk: ask };
      }),
    docs: left
      .filter((a) => a.doc)
      .map((a) => {
        const paper = paperOf(a.factKey);
        if (paper) return docWanted(paper);
        return {
          name: a.doc,
          label: a.label || a.doc,
          say: a.ask ? formal(a.ask) : sentences(`${eul(a.doc)} 보내 주세요.`, a.source && `받는 곳은 ${a.source}입니다.`),
          how: a.source ? `받는 곳: ${a.source}` : null,
        };
      }),
  };
}

/** 글에 적는 서류 한 줄 — 이름 아래에 받는 법을 붙인다. */
const docTalk = ({ name, how }: Pick<Wanted["docs"][number], "name" | "how">): string => lines(name, how && `   ${how}`);

// ---------------------------------------------------------------- 대표님이 직접 하실 일

/** 말로는 가장 먼저 하실 일만 부르고, 나머지는 카톡 글에 차례대로 적는다. */
const actsSay = (acts: readonly OwnerAct[]): Text => {
  const [first] = acts;
  if (!first) return false;
  const now = acts.filter(({ when }) => when === first.when);
  return sentences(
    `신청하시면 대표님이 직접 하실 일이 ${many(acts.length)}입니다.`,
    `${first.when}에 하실 일은 ${now.map(({ name }) => name).join(", ")}입니다.`,
    acts.length > now.length && "나머지는 카톡에 차례대로 적어 보내 드리겠습니다.",
  );
};
const actsTalk = (acts: readonly OwnerAct[]): Text => section("대표님이 직접 하실 일", acts.map(({ when, name }) => `${when}: ${name}`), nums);

const needsOf = (w: Wanted): DutyWords["needs"] => [
  ...w.answers.map((a) => ({ name: a.name, say: a.say })),
  ...w.docs.map((d) => ({ name: d.label, say: d.say })),
];

function countSay(w: Wanted, lead: string): Text {
  const counts = compact([
    w.answers.length > 0 && `알려 주실 것이 ${many(w.answers.length)}`,
    w.docs.length > 0 && `보내 주실 서류가 ${many(w.docs.length)}`,
  ]);
  return counts.length > 0 && `${lead} ${counts.join(", ")} 있습니다. 하나씩 말씀드리겠습니다.`;
}

function askEnd(w: Wanted, days: WordDays, deal: boolean): string {
  const by = md(days.askBy);
  const papers = w.docs.map((d) => d.name).join(", ");
  let ask = "";
  if (w.docs.length > 0) {
    ask = sentences(eul(papers), by && `${by}까지`, "보내 주세요.", w.answers.length > 0 && "여쭤본 것은 지금 말씀해 주셔도 됩니다.");
  } else if (w.answers.length > 0) {
    ask = by ? `여쭤본 것은 지금 말씀해 주시거나 ${by}까지 알려 주세요.` : "여쭤본 것은 지금 말씀해 주세요.";
  }
  return sentences(deal && "신청하시겠어요?", deal && ask !== "" && "신청하신다면", ask, RECAP);
}

/** 부탁을 정리한 글. `tail` 은 맺음말 앞에 덧붙일 묶음이다. */
function askTalk(w: Wanted, days: WordDays, intro: string, known: readonly string[], closing: string, ...tail: readonly Text[]): string {
  const how =
    w.docs.length === 0 ? "" : w.answers.length > 0 ? "답은 글로, 서류는 파일이나 사진으로 보내시면 돼요." : "파일이나 사진으로 보내시면 돼요.";
  return text(
    GREET,
    intro,
    section("알아 두실 것", known),
    section("답해 주실 것", w.answers.map((a) => a.talk), nums),
    section("보내 주실 서류", w.docs.map(docTalk), nums),
    !isEmpty(w) && lines(sentences(mdw(days.askBy) && `${mdw(days.askBy)}까지`, "이 카톡방에 보내 주세요."), how),
    ...tail,
    lines(closing, BYE),
  );
}

interface AskOpt {
  /** 전화의 첫마디. 없으면 부탁하는 말로 시작한다. */
  open?: readonly string[];
  /** 신청할지 아직 묻는 전화. */
  deal?: boolean;
  /** 글 끝에 함께 적을 다른 정책. */
  others?: readonly Other[];
}

/** 접수까지 가는 데 모자란 것을 부탁하는 말. */
function askWords(p: PolicyBrief, days: WordDays, heard: ReadonlySet<string>, { open, deal = false, others = [] }: AskOpt = {}): DutyWords {
  const w = wantedOf(p, heard);
  const papers = w.docs.map((d) => d.name).join(", ");
  const got = p.docs.filter((d) => d.got).map((d) => d.name).join(", ");
  const acts = ownerActsOf(p, "lacks");
  // 받기로 한 날이 지났으면 처음 부탁하는 말이 아니라 다시 부탁하는 말을 한다.
  const late = w.docs.length > 0 && isPast(p.owedOn, days.today);
  const opening = open ?? [
    late
      ? `${HELLO} ${md(p.owedOn)}까지 보내 주시기로 한 ${papers}${josa(papers, "이", "가")} 아직 오지 않아서 전화드렸습니다.`
      : `${HELLO} ${p.name} 신청에 필요한 것을 부탁드리려고 전화드렸습니다.`,
    closeSay(p),
  ];
  const rest = others.map((o) => {
    const detail = compact([o.amount, mdw(o.closeOn) && `${mdw(o.closeOn)}까지`]).join(", ");
    return detail ? `${o.name}: ${detail}` : o.name;
  });
  return words(
    [...opening, got && `${got}${josa(got, "은", "는")} 잘 받았습니다.`, actsSay(acts), countSay(w, "신청하려면")],
    askTalk(
      w,
      days,
      `방금 통화로 말씀드린 「${p.name}」 신청 준비를 정리해 드려요.`,
      policyFacts(p),
      isEmpty(w) ? "저희가 신청서를 준비할게요." : "받으면 저희가 확인하고 신청서를 준비할게요.",
      actsTalk(acts),
      section("다음으로 신청할 수 있는 지원", rest),
    ),
    missTalk(days, late ? `${mdw(p.owedOn)}까지 부탁드린 「${p.name}」 서류 일로` : `「${p.name}」 신청 일로`, [
      ...policyFacts(p),
      w.answers.length > 0 && `여쭤볼 것: ${w.answers.map((a) => a.name).join(", ")}`,
      w.docs.length > 0 && `부탁드릴 서류: ${papers}`,
    ]),
    askEnd(w, days, deal),
    needsOf(w),
  );
}

const gotAllTalk = (name: string | undefined): string =>
  text(
    GREET,
    name ? `「${name}」 신청에 필요한 것을 모두 받았어요.` : "부탁드린 것을 모두 받았어요.",
    lines(name ? "받은 것을 확인하고 신청서를 준비할게요." : "받은 것을 확인하고 회사에 맞는 지원을 찾을게요.", BYE),
  );

/** 서류 받기 일. 처음부터 받을 것이 없으면 null, 방금 다 받았으면 받았다고 알리는 글이 된다. */
function docsWords(line: DutyLine, brief: DutyBrief, heard: ReadonlySet<string>): DutyWords | null {
  const p = brief.policy;
  const all = p ? wantedOf(p, NONE) : lineWanted(line, brief, NONE);
  if (isEmpty(all)) return null;
  const left = p ? wantedOf(p, heard) : lineWanted(line, brief, heard);
  const asked = p ? askWords(p, brief, heard) : basicWords(line, brief, heard);
  return isEmpty(left) ? { ...asked, talk: { ...asked.talk, after: gotAllTalk(p?.name) } } : asked;
}

/** 어느 지원이든 함께 내는 서류만 남은 줄인가. 이때는 지원을 찾는 전화가 아니라 신청을 미리 준비하는 전화다. */
export const onlyCommon = ({ asks }: DutyLine): boolean => {
  const left = asks.filter(({ got }) => !got);
  return left.length > 0 && left.every(({ factKey }) => commonDocOf(factKey) !== null);
};
const COMMON_ABOUT = "지원을 신청할 때마다 내는 서류를 미리 받으려고";
const COMMON_CLOSING = "미리 받아 두면 지원이 정해졌을 때 바로 신청을 준비할 수 있어요.";

function basicWords(line: DutyLine, brief: DutyBrief, heard: ReadonlySet<string>): DutyWords {
  const w = lineWanted(line, brief, heard);
  const isCommon = onlyCommon(line);
  const others = brief.others ?? [];
  const lead = others[0];
  const days: WordDays = brief;
  if (lead) {
    const leadClose = lead.closeOn ? mdw(lead.closeOn) : "";
    const meta = [lead.amount, leadClose ? `${leadClose} 마감` : ""].filter(Boolean).join(", ");
    const leadLabel = `「${lead.name}」${meta ? `(${meta})` : ""}`;
    const multi = others.length > 1 ? ` 등 ${others.length}건의 지원` : " 지원";
    const about = `${leadLabel}${multi} 신청 준비를 안내해 드리려고`;
    const listLines = others.slice(0, 3).map((item) => {
      const c = item.closeOn ? mdw(item.closeOn) : "";
      const m = [item.amount, c ? `${c} 마감` : ""].filter(Boolean).join(" · ");
      return m ? `검토 지원: ${item.name} (${m})` : `검토 지원: ${item.name}`;
    });
    return words(
      [
        `${HELLO} ${about} 전화드렸습니다.`,
        countSay(w, `「${lead.name}」 신청을 준비하려면`),
      ],
      askTalk(
        w,
        days,
        `방금 통화로 말씀드린 ${leadLabel} 신청 준비를 정리해 드려요.`,
        listLines,
        "자료가 모이면 바로 신청서를 준비해서 접수까지 도와드릴게요.",
      ),
      missTalk(days, `「${lead.name}」 신청 준비 일로`, [
        ...listLines,
        w.answers.length > 0 && `여쭤볼 것: ${w.answers.map((a) => a.name).join(", ")}`,
        w.docs.length > 0 && `부탁드릴 서류: ${w.docs.map((d) => d.name).join(", ")}`,
      ]),
      askEnd(w, days, false),
      needsOf(w),
    );
  }
  const about = isCommon ? COMMON_ABOUT : "받을 수 있는 지원을 찾으려고";
  return words(
    [`${HELLO} ${about} 전화드렸습니다.`, countSay(w, isCommon ? "신청을 빨리 시작하려면" : "지원을 찾으려면")],
    askTalk(w, days, "방금 통화로 말씀드린 것을 정리해 드려요.", [], isCommon ? COMMON_CLOSING : "받으면 저희가 회사에 맞는 지원을 찾을게요."),
    missTalk(days, about, [
      w.answers.length > 0 && `여쭤볼 것: ${w.answers.map((a) => a.name).join(", ")}`,
      w.docs.length > 0 && `부탁드릴 서류: ${w.docs.map((d) => d.name).join(", ")}`,
    ]),
    askEnd(w, days, false),
    needsOf(w),
  );
}

function askedAgainTalk(line: DutyLine, brief: DutyBrief, heard: ReadonlySet<string>, askBy: string): string | undefined {
  const p = brief.policy;
  const w = p ? wantedOf(p, heard) : lineWanted(line, brief, heard);
  if (isEmpty(w)) return undefined;
  const days = { ...brief, askBy };
  if (!p) return askTalk(w, days, "부탁드린 것을 다시 말씀드려요.", [], onlyCommon(line) ? COMMON_CLOSING : "받으면 저희가 회사에 맞는 지원을 찾을게요.");
  const intro =
    w.docs.length > 0 && isPast(p.owedOn, brief.today)
      ? `${mdw(p.owedOn)}까지 부탁드린 「${p.name}」 서류가 아직 오지 않아 다시 부탁드려요.`
      : `「${p.name}」 신청에 필요한 것을 다시 부탁드려요.`;
  return askTalk(w, days, intro, policyFacts(p), "받으면 저희가 확인하고 신청서를 준비할게요.");
}

// ---------------------------------------------------------------- 안내 · 약속 · 안부

/** 정책 안내 전화의 첫 두 문장. 주인공은 마감이 가장 가까운 정책이다. */
function guideOpen(p: PolicyBrief, others: readonly Other[]): string[] {
  const names = [p.name, ...others.map((o) => o.name)];
  const detail = sentences(amountSay(p), closeSay(p));
  if (names.length === 1) return compact([`${HELLO} 지금 신청할 수 있는 ${ro(p.name)} 전화드렸습니다.`, detail]);
  return [
    `${HELLO} 지금 신청할 수 있는 지원 ${many(names.length)}를 찾아서 전화드렸습니다. ${names.join(", ")}입니다.`,
    sentences(md(p.closeOn) ? `마감이 가장 가까운 ${p.name}부터 말씀드리겠습니다.` : `${p.name}부터 말씀드리겠습니다.`, detail),
  ];
}

/** 전에 이야기한 정책으로 다시 거는 전화의 첫 두 문장. */
const recallOpen = (p: PolicyBrief, on: string): string[] =>
  compact([`${HELLO} ${md(on) ? `${md(on)}에` : "지난번에"} 말씀드린 ${ro(p.name)} 전화드렸습니다.`, sentences(amountSay(p), closeSay(p))]);

/** 정책 없이 한 약속 — 약속한 말로 이야기한다. */
function promiseWords(line: DutyLine, days: WordDays): DutyWords {
  const what = fact(line.facts.what);
  const on = md(fact(line.facts.madeOn));
  const open = what
    ? `${HELLO} ${on ? `${on}에` : "지난번에"} 말씀 나눈 「${what}」 일로 전화드렸습니다.`
    : `${HELLO} ${on ? `${on}에 ` : ""}약속드린 대로 전화드렸습니다.`;
  return words(
    [open],
    text(
      GREET,
      what ? `방금 통화로 말씀 나눈 「${what}」 일을 정리해 드려요.` : "방금 통화 감사해요.",
      lines("더 필요하신 것이 있으면 이 카톡방에 남겨 주세요.", BYE),
    ),
    missTalk(days, what ? `「${what}」 일로` : "약속드린 대로", [what && `약속한 이야기: ${what}`]),
    RECAP,
  );
}

function checkInWords(line: DutyLine, days: WordDays): DutyWords {
  const on = md(fact(line.facts.lastOn));
  const open =
    line.silent && on
      ? `${HELLO} ${on}에 말씀드린 뒤 어떻게 지내시는지 여쭈려고 전화드렸습니다.`
      : `${HELLO} WEDLY 담당자입니다. 잘 지내시는지 안부를 여쭈려고 전화드렸습니다.`;
  return words(
    [open],
    text(GREET, "방금 통화 감사해요.", lines("필요하신 것이 생기면 이 카톡방에 남겨 주세요.", BYE)),
    missTalk(days, "안부를 여쭈려고", []),
    RECAP,
  );
}

/** 날짜를 정하지 않은 약속의 날짜를 묻는다. 무슨 약속인지도 언제 했는지도 모르면 말을 만들지 않는다. */
function setDateWords(line: DutyLine, days: WordDays): DutyWords | null {
  const promises = line.promises?.length ? line.promises : [{ what: fact(line.facts.what), madeOn: fact(line.facts.madeOn) }];
  const named = compact(promises.map((one) => one.what.trim()));
  const on = promises.length === 1 ? md(promises[0]!.madeOn) : "";
  if (named.length === 0 && !on) return null;
  const subject = named.length > 0 ? named.map((what) => `「${what}」`).join(", ") : `${on}에 약속하신 일`;
  return words(
    [`${HELLO} ${on && named.length > 0 ? `${on}에 말씀하신 ` : ""}${subject}의 날짜를 여쭈려고 전화드렸습니다.`, "언제가 좋으신지 날짜를 정해 주세요."],
    text(
      GREET,
      "방금 통화로 날짜를 여쭤본 일을 정리해 드려요.",
      section("날짜를 정할 일", named.length > 0 ? named : [subject], nums),
      lines("정하신 날짜를 이 카톡방에 남겨 주세요.", BYE),
    ),
    missTalk(days, "약속하신 일의 날짜를 여쭈려고", named.map((what) => `${what} 날짜`)),
    RECAP,
    named.length > 1 ? named.map((what) => ({ name: what, say: `「${what}」${josa(what, "은", "는")} 언제로 정할까요?` })) : [],
  );
}

// ---------------------------------------------------------------- 인터뷰

// 질문은 고객 상세창의 기업상태표에 있다. 말과 글에는 옮기지 않는다.
const leftOf = (brief: DutyBrief): number => brief.interview?.left ?? 0;
const ASKING = "여쭤볼 것: 회사 사정";
const TAKES = "걸리는 시간: 10분쯤";

/** 처음 이야기하는 전화에서 함께 부탁하는 공통 서류. 이미 이야기한 고객이면 비어 있다. */
const firstPapers = ({ papers = [] }: DutyBrief): Wanted["docs"] => papers.map(docWanted);
const papersSay = (docs: Wanted["docs"]): Text =>
  docs.length > 0 && `지원을 신청할 때마다 내는 서류 ${many(docs.length)}도 미리 부탁드리겠습니다. ${docs.map(({ name }) => name).join(", ")}입니다.`;
const papersPoint = (docs: Wanted["docs"]): Text => docs.length > 0 && `미리 부탁드릴 서류: ${docs.map(({ name }) => name).join(", ")}`;
const papersTalk = (docs: Wanted["docs"]): Text => section("미리 보내 주실 서류", docs.map(docTalk), nums);

const appointmentTalk = (day: string, docs: Wanted["docs"]): string =>
  text(
    GREET,
    "방금 통화로 정한 약속을 정리해 드려요.",
    mdw(day) && `◆ 약속한 날\n• ${mdw(day)}에 전화드려 회사 사정을 여쭤볼게요.\n• 10분쯤 걸려요.`,
    papersTalk(docs),
    docs.length > 0 && "서류는 약속한 날까지 이 카톡방에 파일이나 사진으로 보내 주세요.",
    lines("날짜를 바꾸고 싶으시면 이 카톡방에 남겨 주세요.", BYE),
  );

/**
 * 이야기가 끊긴 고객의 인터뷰인가. 답을 묻기 전에 지금 해도 되는지부터 여쭙는다.
 * 통화에서 방금 들은 답이 아니라 저장된 것으로 가른다 — 통화 도중 말이 바뀌지 않게.
 */
export function isMeetCall(line: DutyLine, brief: DutyBrief): boolean {
  if (line.kind !== "interview" || !line.silent || line.reason === "answers_asked") return false;
  return leftOf(brief) > 0;
}

/** 통화 기록 가운데 「…다고 했습니다」 한 문장. 여러 문장이면 어느 말이 까닭인지 알 수 없다. */
const ONE_SAYING = /^([^.!?。\n]{4,60}[다자라])고 (?:했습니다|하셨습니다|했음|하셨음|함|하심)\.?$/;
/** 다음으로 미룬 말 — 바쁘다는 말, 나중에 이야기하자는 말, 이야기를 미루자는 말. 때만 말한 것은 미룬 말이 아니다. */
const PUT_OFF = [
  /(?:바쁘다|일이 많다|(?:출장|휴가) ?중이라)$/,
  /(?:바쁘|바빠|일이 많|출장|휴가|나중에|다음 ?(?:주|달|해|번|에)|연말|연초|내년|다시).*(?:전화|통화|연락|인터뷰|상담|미팅|이야기|얘기).*(?:자|달라|싶다|좋겠다|가능하다|된다|괜찮다|어렵다|힘들다)$/,
  /(?:전화|통화|연락|인터뷰|상담|미팅|이야기|얘기).*(?:미루|미뤄|나중에|다음 ?(?:주|달|해|번|에)|연말|연초|내년).*(?:자|달라|싶다|좋겠다|가능하다|된다|괜찮다)$/,
];
/** 거절한 말. 다시 거는 까닭으로 옮기면 안 된다. */
const REFUSED = /말라|말아|말고|마라|마시|않|안 ?(?:하|한|해|받|할|되|된|돼|됨)|못 ?(?:하|한|할)|불가|없다|싫|그만|거절|해지|취소|포기|환불|중단|철회|끊|에도/;
/** 고객이 한 말이 아니거나 다른 곳과 이야기한 것일 수 있는 기록. */
const NOT_THEIRS = /우리|저희|담당|강사|WEDLY|웨들리|컨설턴트|매니저|팀장|실장|상담사|세무|노무|회계|은행|기관|다른/;

/** 지난 통화에서 고객이 미룬 까닭 — 「연말에 바쁘다고」. 확실하지 않으면 빈 글이다. */
function putOffSaying(said: WordsPick["said"], talkedOn: string): string {
  if (!said || said.on !== talkedOn) return "";
  const saying = ONE_SAYING.exec(said.text.trim())?.[1] ?? "";
  return PUT_OFF.some((form) => form.test(saying)) && !REFUSED.test(saying) && !NOT_THEIRS.test(saying) ? `${saying}고` : "";
}

/** 첫 연락, 그리고 이야기가 끊긴 고객 — 인터뷰를 잡으려는 전화. */
function meetWords(line: DutyLine, brief: DutyBrief, said?: WordsPick["said"]): DutyWords {
  const asks = leftOf(brief) > 0;
  const docs = firstPapers(brief);
  const greet = brief.interview?.greet ?? true;
  // 전에 이야기한 고객에게는 인사가 늦은 것이 아니다. 마지막으로 이야기한 날을 말한다.
  const talkedOn = line.kind === "interview" ? md(fact(line.facts.talkedOn)) : "";
  const putOff = talkedOn && putOffSaying(said, fact(line.facts.talkedOn));
  const isLateHello = Boolean(line.silent) && !talkedOn;
  const hello = lines(greet ? NEW_GREET : GREET, isLateHello && "인사가 늦어 죄송해요.");
  return words(
    [
      sentences(
        HELLO,
        greet ? "앞으로 대표님 회사를 맡을 WEDLY 담당자입니다." : "WEDLY 담당자입니다.",
        isLateHello && "인사가 늦어 죄송합니다.",
        talkedOn && (putOff ? `지난 ${talkedOn}에 ${putOff} 하셔서 오늘 다시 전화드렸습니다.` : `${talkedOn}에 말씀 나눈 뒤 오늘 다시 전화드렸습니다.`),
      ),
      asks ? "받을 수 있는 지원을 찾으려고 회사 사정을 여쭙겠습니다." : "받을 수 있는 지원을 찾으려고 전화드렸습니다.",
      papersSay(docs),
    ],
    appointmentTalk(brief.askBy, docs),
    missTalk(
      brief,
      isLateHello ? "첫 인사를 드리려고" : "받을 수 있는 지원을 찾으려고",
      [asks && ASKING, asks && TAKES, papersPoint(docs)],
      "통화 안내",
      hello,
    ),
    sentences(TEN_MINUTES, md(brief.askBy) && `어려우시면 ${md(brief.askBy)}에 다시 전화드리겠습니다.`),
  );
}

const START_NOW = "대표님, 시간 내 주셔서 고맙습니다. 바로 시작하겠습니다.";

const ASK_ALL = "회사 사정을 하나씩 여쭙겠습니다.";

/** 기업상태표 인터뷰. 물을 빈칸이 없으면 말도 없다. */
function interviewWords(line: DutyLine, brief: DutyBrief): DutyWords | null {
  if (!brief.interview || brief.interview.filled >= brief.interview.total) return null;
  const docs = firstPapers(brief);
  const greet = brief.interview?.greet ?? false;
  const about = greet ? "받을 수 있는 지원을 찾으려고" : "기업상태표 인터뷰를 하려고";
  const who = greet ? "앞으로 대표님 회사를 맡을 WEDLY 담당자입니다." : "WEDLY 담당자입니다.";
  return words(
    [
      // 하던 통화에서 이어진 인터뷰다. 전화를 새로 건 것처럼 인사하지 않는다.
      line.reason === "agreed_now" ? START_NOW : sentences(HELLO, who, greet && line.silent && "인사가 늦어 죄송합니다.", `${about} 전화드렸습니다.`),
      ASK_ALL,
      papersSay(docs),
    ],
    text(
      GREET,
      "방금 통화로 회사 이야기를 자세히 들려주셔서 감사해요.",
      papersTalk(docs),
      docs.length > 0 && sentences(mdw(brief.askBy) && `${mdw(brief.askBy)}까지`, "이 카톡방에 파일이나 사진으로 보내 주세요."),
      "◆ 앞으로 저희가 할 일\n1. 회사에 맞는 지원 찾기\n2. 강사에게 의견을 물어 신청할 차례 정하기",
      lines("정리되면 저희가 먼저 전화드릴게요.", BYE),
    ),
    missTalk(brief, about, [ASKING, TAKES, papersPoint(docs)], "통화 안내", greet ? NEW_GREET : GREET),
    TEN_MINUTES,
  );
}

/** 지금 하기로 하면 바로 묻기 시작한다. 정리 글은 인터뷰를 마친 뒤에 보낸다. */
function startNow(base: DutyWords, brief: DutyBrief): DutyWords {
  return words([START_NOW, leftOf(brief) > 0 && ASK_ALL, papersSay(firstPapers(brief))], null, base.talk.missed);
}

// ---------------------------------------------------------------- 신청부터 받기까지

/** 공고에 적힌 기간 · 조건은 그 글 그대로 옮긴다. */
const noticeSay = (lead: string, notice: string | null): Text => notice && `${lead} 「${notice}」${josa(notice, "이라고", "라고")} 적혀 있습니다.`;

function sendWords(p: PolicyBrief, days: WordDays): DutyWords {
  return words(
    [`${HELLO} 지금 ${p.name} 신청서를 냅니다.`, "휴대폰으로 본인 확인이 갑니다. 대표님이 직접 눌러 주셔야 신청됩니다."],
    text(
      GREET,
      `방금 통화로 말씀드린 본인 확인을 정리해 드려요.\n지금 「${p.name}」 신청서를 내고 있어요.`,
      "◆ 하실 일\n1. 휴대폰으로 온 본인 확인 열기\n2. 「확인」 누르기",
      lines("1분이면 끝나요.", "누르시면 이 카톡방에 「눌렀어요」라고 남겨 주세요.", BYE),
    ),
    missTalk(days, `「${p.name}」 신청서를 내려고`, [
      "휴대폰으로 오는 본인 확인을 눌러 주시는 것",
      "걸리는 시간: 1분쯤",
      mdw(p.closeOn) && `신청 마감: ${mdw(p.closeOn)}`,
    ]),
    RECAP,
    [{ name: "본인 확인 누르기", say: "휴대폰에 온 본인 확인을 열고 「확인」을 눌러 주세요. 1분이면 끝납니다." }],
  );
}

function waitWords(p: PolicyBrief, days: WordDays): DutyWords {
  return words(
    [
      `${HELLO} ${p.name} 신청을 마쳤습니다.`,
      sentences(
        md(p.resultOn) && `결과는 ${md(p.resultOn)}에 나옵니다.`,
        noticeSay("심사 기간은 공고에", p.reviewText),
        md(p.resultOn) ? "그때까지 부탁드릴 것을 말씀드리겠습니다." : "기다리시는 동안 부탁드릴 것을 말씀드리겠습니다.",
      ),
    ],
    text(
      GREET,
      `방금 통화로 말씀드린 「${p.name}」 심사 일정을 정리해 드려요.\n신청은 잘 마쳤어요.`,
      section("알아 두실 것", compact([mdw(p.resultOn) && `결과 발표: ${mdw(p.resultOn)}`, p.reviewText && `심사 기간: ${p.reviewText}`])),
      "◆ 부탁드릴 것\n1. 기관에서 전화가 오면 꼭 받기\n2. 기관이 서류를 더 달라고 하면 어떤 서류인지 저희에게 바로 알리기",
      lines("결과가 나오면 저희가 먼저 연락드릴게요.", BYE),
    ),
    missTalk(days, `「${p.name}」 신청을 마쳐서`, [mdw(p.resultOn) && `결과 발표: ${mdw(p.resultOn)}`, "기관에서 온 전화를 꼭 받아 주시는 것"]),
    RECAP,
    [
      { name: "기관 전화 받기", say: "기관에서 전화가 오면 꼭 받아 주세요." },
      { name: "서류 요청 알리기", say: "기관이 서류를 더 달라고 하면 어떤 서류인지 저에게 바로 알려 주세요." },
    ],
  );
}

const quoted = (name: string): string => (name.trim() ? `「${name.trim()}」 ` : "");

/** 글에서 찾은 기간이 한 가지로 분명할 때만 돌려준다. 고객에게 틀린 기한을 말하지 않는다. */
const onlyOne = (found: readonly string[]): string => (new Set(found).size === 1 ? found[0]! : "");

/** 기한 바로 뒤에 약정이 온다. 사이에는 어디서 어떻게 하는지만 올 수 있다. */
const SIGN_BY =
  /(?<![\d./-])(?<!월\s*)\d+\s*(?:영업일|일)\s*(?:안|이내|내)(?:에|로)?\s*(?:[가-힣]*(?:은행|기관|회사|공단|재단|진흥원|센터)(?:과|와|에|에서)?\s+)?(?:방문(?:해|하여)\s+)?(?:(?:전자|대출|융자|자금)\s*)?(?:약정|서명|(?:대출|융자)\s*계약)(?!서?\s*(?:해지|취소|변경|철회))/;

/** 공고에 적힌 약정 기한 — 「5일」 「10영업일」. 기한이 여럿이거나 다른 일의 기한이면 빈 글이다. */
function signDays(notice: string | null): string {
  if (!notice || !SIGN_BY.test(notice)) return "";
  return onlyOne([...notice.matchAll(/(?<![\d./-])(?<!월\s*)(\d+)\s*(영업일|일|주일?|개월|달)\s*(?:안|이내|내(?!지))/g)].map(([, n, unit]) => `${n}${unit}`));
}

/** 기간 바로 뒤에 고용을 이어 가라는 말이 온다. 앞에 「최근」 「신청 전」이 붙으면 첫 묶음에 잡힌다. */
const STAY_FOR =
  /(?:(최근|최대|지난|직전|이전|전|매)(?:부터|에)?)?\s*\d+\s*개월\s*(?:이상|동안|간)?\s*(?:(?:계속|상시|정규직(?:으로)?|직원을?)\s*)*(?:고용(?!\s*(?:보험|조정|안정|장려|지원|창출|유지\s*(?:지원|했|한(?!다))|한|했))|유지(?!\s*(?:보수|지원|했|한(?!다)))|(?:근무|근속|재직)(?!\s*(?:경력|이력|중|한|했|자)))/;

/** 새로 뽑은 직원이 일해야 하는 기간 — 「6개월」. 신청하는 때처럼 다른 기간이거나 해로 적은 기간이 섞이면 빈 글이다. */
export function stayMonths(notice: string | null): string {
  if (!notice || /\d+\s*년/.test(notice)) return "";
  const stay = STAY_FOR.exec(notice);
  return stay && !stay[1] ? onlyOne([...notice.matchAll(/(\d+)\s*개월/g)].map(([, n]) => `${n}개월`)) : "";
}

/** 선정을 알리고 약속을 지키는 말 — 융자는 약정, 채용은 고용, 그 밖은 협약이다. */
function selectedWords(p: PolicyBrief, days: WordDays): DutyWords {
  const name = p.name.trim();
  const hello = name ? `${HELLO} 축하드립니다. ${name}에 선정되셨습니다.` : `${HELLO} 축하드립니다. 신청하신 지원에 선정되셨습니다.`;
  const notice = noticeSay("공고에는", p.promiseText);
  const noticeTalk = section("공고에 적힌 내용", compact([p.promiseText]));
  const about = name ? `「${name}」에 선정되셔서` : "신청하신 지원에 선정되셔서";
  const cheer = "선정되신 것을 축하드려요!";
  if (p.pays === "loan") {
    const limit = signDays(p.promiseText);
    const late = /취소|무효|포기|철회/.test(p.promiseText ?? "") ? "늦으면 선정이 취소돼요." : "늦으면 선정이 취소될 수 있어요.";
    return words(
      [hello, sentences("이제 은행에 가서 약정서에 서명하셔야 합니다.", notice)],
      text(
        GREET,
        `방금 통화로 말씀드린 ${quoted(p.name)}약정을 정리해 드려요.\n${cheer}`,
        "◆ 하실 일\n1. 은행에 갈 날을 이 카톡방에 남기기\n2. 그날 은행에 가서 약정서에 서명하기",
        "◆ 가져가실 것\n• 대표님 신분증\n• 회사 도장",
        noticeTalk,
        lines(limit && `${limit} 안에 서명해 주세요. ${late}`, "날을 남겨 주시면 저희가 은행에 예약할게요.", BYE),
      ),
      missTalk(days, about, [
        "은행에 가서 약정서에 서명할 날",
        "가져가실 것: 대표님 신분증, 회사 도장",
        p.promiseText && `공고에 적힌 내용: ${p.promiseText}`,
      ]),
      RECAP,
      [
        { name: "은행에 갈 날", say: "언제 가실 수 있으세요? 날을 정해 주시면 제가 은행에 예약하겠습니다." },
        { name: "가져가실 것", say: "대표님 신분증과 회사 도장을 챙겨 주세요." },
      ],
    );
  }
  if (p.pays === "hire") {
    const stay = stayMonths(p.promiseText);
    return words(
      [hello, sentences("새로 뽑은 직원이 계속 일하면 지원금이 나옵니다.", notice, "그동안 지켜 주실 것을 말씀드리겠습니다.")],
      text(
        GREET,
        `방금 통화로 말씀드린 ${quoted(p.name)}약속을 정리해 드려요.\n${cheer}`,
        "◆ 지켜 주실 것\n1. 새로 뽑은 직원이 계속 일하기\n2. 월급을 달마다 정해진 날에 회사 통장에서 보내기\n3. 직원이 그만두겠다고 하면 저희에게 먼저 알리기",
        noticeTalk,
        lines(`회사가 ${stay || "정해진 기간"} 안에 그 직원을 내보내면 지원금을 받지 못해요.`, `${stay ? `${stay}이 되면` : "기간이 차면"} 저희가 지원금을 신청할게요.`, BYE),
      ),
      missTalk(days, about, ["새로 뽑은 직원이 계속 일해야 하는 것", "월급을 달마다 정해진 날에 보내는 것"]),
      RECAP,
      [
        { name: "월급 보내기", say: "월급을 달마다 정해진 날에 회사 통장에서 보내 주세요." },
        { name: "그만둘 때 알리기", say: "직원이 그만두겠다고 하면 저에게 먼저 전화해 주세요." },
      ],
    );
  }
  return words(
    [hello, sentences("이제 하실 일을 차례대로 말씀드리겠습니다.", notice)],
    text(
      GREET,
      `방금 통화로 말씀드린 ${quoted(p.name)}협약을 정리해 드려요.\n${cheer}`,
      "◆ 하실 일\n1. 기관 화면에서 협약서에 서명하기\n2. 서명한 뒤에 돈 쓰기\n3. 끝나면 계산서와 사진을 이 카톡방에 보내기",
      noticeTalk,
      lines(
        "서명하기 전에 쓴 돈은 지원받지 못해요. 꼭 서명을 먼저 해 주세요.",
        "서명을 마치시면 이 카톡방에 「서명했어요」라고 남겨 주세요.",
        BYE,
      ),
    ),
    missTalk(days, about, ["기관 화면에서 협약서에 서명하는 방법", "서명하기 전에 쓴 돈은 지원받지 못하는 것"]),
    RECAP,
    [
      { name: "협약서에 서명하기", say: "기관 화면에서 협약서에 서명해 주세요. 지금 저와 통화하면서 함께 하셔도 됩니다." },
      { name: "서명한 뒤에 돈 쓰기", say: "서명하기 전에 쓴 돈은 지원받지 못합니다. 꼭 서명한 뒤에 써 주세요." },
      { name: "계산서와 사진 보내기", say: "일이 끝나면 계산서와 사진을 카톡으로 보내 주세요." },
    ],
  );
}

const cashOf = (p: PolicyBrief): string => (p.pays === "loan" ? "융자금" : "지원금");
/** 「구축 지원 지원금」처럼 같은 말이 겹치지 않게 한다. 이름이 비었으면 돈의 종류만 말한다. */
const paidName = (p: PolicyBrief): string => {
  const name = p.name.trim();
  if (!name) return cashOf(p);
  return name.endsWith("금") ? name : p.pays === "loan" ? `${name}금` : `${name} 사업의 지원금`;
};

function cashWords(p: PolicyBrief, days: WordDays): DutyWords {
  const cash = cashOf(p);
  return words(
    [`${HELLO} 오늘 ${paidName(p)}이 들어오는 날이라 전화드렸습니다.`, "회사 통장을 보시고 알려 주세요."],
    text(
      GREET,
      `방금 통화로 말씀드린 ${quoted(p.name)}입금을 정리해 드려요.`,
      "◆ 보내 주실 것\n1. 회사 통장에서 들어온 날과 금액이 보이는 화면",
      lines("오늘 안에 사진으로 찍어 이 카톡방에 보내 주세요.", "아직 안 들어왔으면 「아직이에요」라고 남겨 주세요.", BYE),
    ),
    missTalk(days, `${quoted(p.name)}입금을 확인하려고`, [`${cash}이 회사 통장에 들어왔는지`, "들어온 금액"]),
    `통장 화면을 찍어 카톡으로 보내 주세요. ${RECAP}`,
    [
      { name: "들어왔는지", say: `회사 통장에 ${cash}이 들어왔나요?` },
      { name: "들어온 금액", say: "얼마가 들어왔나요?" },
    ],
  );
}

/** 일부만 들어온 성공보수. 남은 금액만 말한다 — 이미 보낸 돈을 또 보내 달라고 하지 않는다. 금액을 볼 수 없는 사람의 화면에는 `paid` 도 없다. */
function restFeeWords(p: PolicyBrief, days: WordDays, paid: number | null, amount: number | null): DutyWords {
  const sent = paid === null ? "금액" : won(paid);
  const known =
    amount !== null && paid !== null
      ? `남은 금액: ${won(amount - paid)}(전체 ${won(amount)} 가운데 ${won(paid)} 받음)`
      : "남은 금액: 청구서 금액에서 보내 주신 금액을 뺀 나머지";
  return words(
    [`${HELLO} ${paidName(p)}의 성공보수 일로 전화드렸습니다.`, `보내 주신 ${sent}은 잘 받았습니다. 남은 금액을 안내해 드리겠습니다.`],
    text(
      GREET,
      `방금 통화로 말씀드린 ${quoted(p.name)}성공보수를 정리해 드려요.\n보내 주신 ${sent}은 잘 받았어요.`,
      section("남은 성공보수 안내", [known, "보내실 곳: 청구서에 적힌 계좌"]),
      lines("보내신 뒤에 이 카톡방에 「보냈어요」라고 남겨 주세요.", BYE),
    ),
    missTalk(days, `${quoted(p.name)}성공보수 일로`, [known, "보내실 곳"]),
    RECAP,
    [
      {
        name: "남은 금액",
        say:
          amount !== null && paid !== null
            ? `전체 ${won(amount)} 가운데 ${won(paid)}을 받았고, 남은 금액은 ${won(amount - paid)}입니다.`
            : `청구서에 적힌 금액에서 이미 받은 ${sent}을 뺀 나머지입니다.`,
      },
      { name: "보내실 곳", say: "청구서에 적힌 계좌로 보내 주세요." },
    ],
  );
}

/** 성공보수 금액은 받은 값만 말한다. 비율로 금액을 셈하지 않는다. `partial` 은 일부만 들어온 청구라는 표시다. */
function feeWords(p: PolicyBrief, days: WordDays, partial = false): DutyWords {
  const cash = cashOf(p);
  const rate = positive(p.fee?.rate);
  const amount = positive(p.fee?.amount);
  const received = positive(p.fee?.received);
  const paid = positive(p.fee?.paid);
  if (paid === null ? partial : amount === null || paid < amount) return restFeeWords(p, days, paid, amount);
  const share = received !== null && rate !== null ? `받으신 ${won(received)}의 ${rate}%` : "";
  const say =
    amount !== null
      ? share
        ? `${share}인 ${won(amount)}입니다.`
        : `${won(amount)}입니다.`
      : sentences(rate !== null && `받으신 돈의 ${rate}%입니다.`, "정확한 금액은 청구서에 적혀 있습니다.");
  const known =
    amount !== null ? `금액: ${won(amount)}${share && `(${share})`}` : rate !== null ? `금액: 받으신 돈의 ${rate}%(계약서 기준)` : "";
  return words(
    [`${HELLO} ${paidName(p)}을 받으신 것을 축하드립니다.`, "계약서에 적힌 성공보수를 안내해 드리려고 전화드렸습니다."],
    text(
      GREET,
      `방금 통화로 말씀드린 ${quoted(p.name)}성공보수를 정리해 드려요.\n${cash}을 받으신 것을 축하드려요!`,
      section(
        "성공보수 안내",
        compact([
          known,
          amount === null && "정확한 금액은 청구서에 적혀 있어요",
          "보내실 곳: 청구서에 적힌 계좌",
          "기한: 청구서를 받은 날부터 일주일",
        ]),
      ),
      lines("청구서를 함께 보내 드려요.", "보내신 뒤에 이 카톡방에 「보냈어요」라고 남겨 주세요.", BYE),
    ),
    missTalk(days, `${quoted(p.name)}성공보수 일로`, [known, "보내실 곳과 기한"]),
    "전화를 끊고 나서 카톡으로 청구서와 함께 정리해 보내 드리겠습니다.",
    [
      { name: "보내실 금액", say },
      { name: "보내실 곳과 기한", say: "청구서에 적힌 계좌로 일주일 안에 보내 주세요." },
    ],
  );
}

/** 탈락했을 때의 말과 글. `next` 는 다음에 안내할 정책. */
export function lostWords(policy: PolicyBrief, next: Other | null, days: WordDays): DutyWords {
  const when = nextDay(days);
  const name = policy.name.trim();
  return words(
    [
      name
        ? `대표님, ${name} 결과가 나왔습니다. 아쉽게도 이번에는 선정되지 않았습니다.`
        : "대표님, 심사 결과가 나왔습니다. 아쉽게도 이번에는 선정되지 않았습니다.",
      next
        ? sentences(
            `다음으로 ${eul(next.name)} 준비하겠습니다.`,
            next.amount && `받을 수 있는 돈은 ${next.amount}입니다.`,
            md(next.closeOn) && `신청은 ${md(next.closeOn)}에 끝납니다.`,
          )
        : "다음에 신청할 수 있는 지원을 찾아보겠습니다.",
      next ? sentences(when, "다시 전화드려서 필요한 서류를 하나씩 말씀드리겠습니다.", RECAP) : RECAP,
    ],
    text(
      GREET,
      `방금 통화로 말씀드린 ${quoted(policy.name)}결과를 정리해 드려요.\n아쉽게도 이번에는 선정되지 않았어요.`,
      next &&
        section(
          "다음으로 준비할 지원",
          compact([
            `이름: ${next.name}`,
            next.amount && `받을 수 있는 돈: ${next.amount}`,
            mdw(next.closeOn) && `신청 마감: ${mdw(next.closeOn)}`,
          ]),
        ),
      lines(
        next ? sentences(when, "전화로 필요한 서류를 하나씩 말씀드릴게요.") : "다음에 신청할 수 있는 지원을 찾아 다시 연락드릴게요.",
        BYE,
      ),
    ),
    missTalk(days, `${quoted(policy.name)}심사 결과가 나와서`, [
      "심사 결과",
      next && `다음으로 준비할 지원: ${next.name}${next.amount ? `(${next.amount})` : ""}`,
    ]),
  );
}

// ---------------------------------------------------------------- 고른 결과에 맞는 글

const thinkTalk = (p: PolicyBrief, heard: ReadonlySet<string>, day: string): string => {
  const w = wantedOf(p, heard);
  return text(
    GREET,
    `방금 통화로 말씀드린 「${p.name}」${josa(p.name, "을", "를")} 정리해 드려요.\n읽어 보시고 정해 주세요.`,
    section("알아 두실 것", policyFacts(p)),
    section("신청하시면 필요한 것", [...w.answers.map((a) => a.name), ...w.docs.map((d) => d.name)], nums),
    lines(
      mdw(day) && `${mdw(day)}에 다시 전화드릴게요.`,
      sentences(mdw(day) && "그 전에", "정하시면 이 카톡방에 「신청할게요」라고 남겨 주세요."),
      BYE,
    ),
  );
};

const noTalk = (p: PolicyBrief, next: string | undefined, day: string): string =>
  text(
    GREET,
    `방금 통화로 말씀하신 것을 정리해 드려요.\n이번에는 「${p.name}」${josa(p.name, "을", "를")} 신청하지 않기로 하셨어요.`,
    lines(closeTalk(p), sentences(closeTalk(p) && "그 전에", "마음이 바뀌시면 이 카톡방에 남겨 주세요.")),
    next && `◆ 다음 연락\n• ${sentences(mdw(day) && `${mdw(day)}에`, `「${next}」 일로 전화드릴게요.`)}`,
    BYE,
  );

const callbackTalk = (about: string, day: string, time: string): string =>
  text(
    GREET,
    "방금 통화로 정한 약속을 정리해 드려요.",
    section("다시 전화드릴 때", compact([mdw(day) && sentences(mdw(day), time)])),
    section("그날 말씀드릴 것", compact([about])),
    lines("날짜를 바꾸고 싶으시면 이 카톡방에 남겨 주세요.", BYE),
  );
/** 다시 전화해서 이야기할 것. 모르면 빈 글자다. */
function subjectOf(line: DutyLine, brief: DutyBrief): string {
  const name = brief.policy?.name;
  if (name) return `「${name}」 신청`;
  if (line.kind === "first_contact" || line.kind === "interview" || (line.kind === "promise" && line.reason === "promised_care")) {
    return "기업상태표 인터뷰";
  }
  const next = brief.others[0]?.name;
  return fact(line.facts.what) || (next ? `「${next}」 신청` : "");
}

const declineTalk = (day: string): string =>
  text(
    GREET,
    "방금 통화로 말씀하신 것을 정리해 드려요.\n지금은 진행하지 않기로 하셨어요.",
    mdw(day) && `◆ 다음 연락\n• ${mdw(day)}에 안부 전화드릴게요.`,
    lines(sentences(mdw(day) && "그 전에", "지원이 필요하시면 이 카톡방에 남겨 주세요."), BYE),
  );

const pickedDay = (pick: WordsPick, fallback: string): string => (isValidDate(pick.date) ? pick.date : fallback);

/** 고른 결과로 바뀌는 「통화한 뒤」 글. undefined 면 그대로 둔다. */
function outcomeTalk(line: DutyLine, brief: DutyBrief, pick: WordsPick, heard: ReadonlySet<string>): string | undefined {
  const p = brief.policy;
  switch (pick.outcome) {
    case "think":
      return p ? thinkTalk(p, heard, pickedDay(pick, brief.againOn)) : undefined;
    case "no":
      return p ? noTalk(p, brief.others[0]?.name, pickedDay(pick, brief.tomorrow)) : undefined;
    case "callback":
      return callbackTalk(subjectOf(line, brief), pickedDay(pick, brief.againOn), pick.time ?? "");
    case "interview_later":
      return appointmentTalk(pickedDay(pick, brief.askBy), firstPapers(brief));
    case "interview_no":
      return declineTalk(pickedDay(pick, brief.careOn));
    case "asked_again":
      return askedAgainTalk(line, brief, heard, pickedDay(pick, brief.askBy));
    case "got_all":
      return gotAllTalk(p?.name);
    default:
      return undefined;
  }
}

function baseWords(line: DutyLine, brief: DutyBrief, pick: WordsPick, heard: ReadonlySet<string>): DutyWords | null {
  const p = brief.policy;
  switch (line.kind) {
    case "guide":
    case "first_guide":
    case "next_chance":
      return p && askWords(p, brief, heard, { open: guideOpen(p, brief.others), deal: true, others: brief.others });
    case "answer":
      return p && askWords(p, brief, heard, { open: recallOpen(p, fact(line.facts.guidedOn) || fact(line.facts.answeredOn)), deal: true });
    case "promise": {
      const base = p ? askWords(p, brief, heard, { open: recallOpen(p, fact(line.facts.madeOn)), deal: true }) : promiseWords(line, brief);
      return !p && line.reason === "promised_care" && pick.outcome === "interview_now" ? startNow(base, brief) : base;
    }
    case "check_in":
      return p ? askWords(p, brief, heard, { open: recallOpen(p, fact(line.facts.lastOn)), deal: true }) : checkInWords(line, brief);
    case "set_date":
      return setDateWords(line, brief);
    case "docs":
    case "basics":
      return docsWords(line, brief, heard);
    case "fill":
      return p && docsWords(line, brief, heard);
    case "apply":
      // 부탁과 신청 가운데 어느 말인지는 통화에서 들은 것이 아니라 저장된 것으로 가른다 — 통화 도중 말이 바뀌지 않게.
      return p && (isEmpty(wantedOf(p, NONE)) ? sendWords(p, brief) : docsWords(line, brief, heard));
    case "first_contact":
    case "interview": {
      if (line.kind === "interview" && !isMeetCall(line, brief)) return interviewWords(line, brief);
      const base = meetWords(line, brief, pick.said);
      return pick.outcome === "interview_now" ? startNow(base, brief) : base;
    }
    case "review":
      // 결과를 고르기 전, 그리고 선정 · 발표 전에는 고객에게 알릴 말이 없다.
      return p && pick.outcome === "lost" ? lostWords(p, brief.others[0] ?? null, brief) : null;
    case "contract":
      return p && selectedWords(p, brief);
    case "received":
      return p && cashWords(p, brief);
    case "invoice":
    case "paid":
      return p && feeWords(p, brief, line.facts.partial === 1);
    default:
      return null;
  }
}

/** 끊긴 고객에게는 어느 일이든 사과부터 한다. 인사가 늦었다고 이미 말한 것은 그대로 둔다. */
function apologize(made: DutyWords): DutyWords {
  const [first, ...rest] = made.say;
  if (!first || first.includes("늦어 죄송")) return made;
  const head = first.startsWith(HELLO) ? HELLO : "대표님,";
  return { ...made, say: [first.replace(head, `${head} 연락이 늦어 죄송합니다.`), ...rest] };
}

/** 그 할 일의 전화 말과 카톡 글. `brief` 가 없거나 고객에게 할 말이 없는 일이면 null. */
export function dutyWords(line: DutyLine, pick: WordsPick = {}): DutyWords | null {
  const { brief } = line;
  if (!brief) return null;
  const heard: ReadonlySet<string> = new Set(pick.heard ?? []);
  const base = baseWords(line, brief, pick, heard);
  if (!base) return null;
  const after = outcomeTalk(line, brief, pick, heard);
  const made = after === undefined ? base : { ...base, talk: { ...base.talk, after } };
  return line.silent && pick.outcome !== "interview_now" && !isMeetCall(line, brief) ? apologize(made) : made;
}

/** 정책 길잡이의 단계마다 보일 말과 글. 알릴 말이 없는 단계와, 부탁할 것이 없는 2단계는 null. */
export function policyStepWords(at: PolicyAt, step: PolicyStep, days: WordDays): DutyWords | null {
  if (step === "rules" || step === "form") return null;
  if (at.ended) return at.ended === "lost" ? lostWords(at, null, days) : null;
  switch (step) {
    case "lacks":
      return isEmpty(wantedOf(at, NONE)) ? null : askWords(at, days, NONE);
    case "send":
      return sendWords(at, days);
    case "wait":
      return waitWords(at, days);
    case "promise":
      return selectedWords(at, days);
    case "cash":
      return cashWords(at, days);
    case "fee":
      return feeWords(at, days);
  }
}

/** 줄의 돈 값 가운데 말과 글에 넣는 것 — 비율 · 성공보수 · 고객이 받은 돈 · 이미 들어온 성공보수. */
interface FeeMoney {
  rate: number | null;
  fee: number | null;
  grant: number | null;
  paid?: number | null;
}
/** 성공보수 값을 볼 수 있는 사람의 화면만 부른다 — 말과 글에 그 값을 넣은 줄. */
export function withFee(line: DutyLine, money: FeeMoney | null): DutyLine {
  const { brief } = line;
  if (!brief?.policy || !money) return line;
  const fee = { rate: money.rate, amount: money.fee, received: money.grant, ...(money.paid && { paid: money.paid }) };
  return { ...line, brief: { ...brief, policy: { ...brief.policy, fee } } };
}

// ---------------------------------------------------------------- 결과 카드 · 나눈 이야기

const card = (id: DutyOutcomeId, title: string, note: string): OutcomeCard => ({ id, title, note });
/** 날짜를 모르면 날짜 없이 적는다. */
const onDay = (day: string, rest: string): string => sentences(md(day) && `${md(day)}에`, rest);

/** 고를 수 있는 결과. 고를 것이 없는 일은 빈 목록이다. */
export function outcomeCards(line: DutyLine): OutcomeCard[] {
  const { brief } = line;
  if (!brief) return [];
  const callback = card("callback", "다시 걸어 달라고 함", "고객이 정한 날에 다시 전화할 일로 넣습니다.");
  const missed = card(
    "missed",
    "전화를 안 받음",
    sentences(nextDay(brief), "다시 전화할 일로 넣습니다.", line.silent && "이야기할 때까지 「연락 끊긴 고객」에 남습니다."),
  );
  const later = card("interview_later", "인터뷰 날짜를 잡음", onDay(brief.askBy, "인터뷰할 일로 넣습니다."));
  const notNow = card("interview_no", "지금은 안 하기로 함", "한 달 뒤에 안부 전화할 일로 넣습니다.");
  const unpaid = card("unpaid", "아직 안 들어옴", sentences(nextDay(brief), "다시 확인할 일로 넣습니다."));
  const next = brief.others[0]?.name;
  const policyCards = [
    card("go", "신청하기로 함", "신청에 필요한 답과 서류를 받을 일이 바로 이어집니다."),
    card("think", line.silent ? "더 생각해 보겠다고 함" : "생각해 보겠다고 함", onDay(brief.againOn, "다시 전화할 일로 넣습니다.")),
    missed,
    card(
      "no",
      "이번에는 안 하기로 함",
      next ? onDay(brief.tomorrow, `「${next}」${josa(next, "을", "를")} 안내할 일로 넣습니다.`) : "이 정책을 끝냅니다.",
    ),
    callback,
  ];
  const meetCards = [card("interview_now", "지금 인터뷰하기로 함", "인터뷰할 일이 바로 이어집니다."), later, missed, notNow, callback];
  const docsCards = [
    card("got_all", "모두 받았음", "받은 것을 확인하는 일은 끝납니다."),
    card("asked_again", "다시 부탁함", onDay(brief.askBy, "받았는지 확인할 일로 넣습니다.")),
    callback,
    missed,
  ];
  switch (line.kind) {
    case "guide":
    case "first_guide":
    case "answer":
    case "next_chance":
      return policyCards;
    case "promise":
    case "check_in":
      if (brief.policy) return policyCards;
      // 한 달 뒤의 안부 전화는 미뤄 둔 인터뷰를 다시 여쭙는 전화다.
      if (line.reason === "promised_care") return meetCards;
      return [
        card(
          "done",
          line.reason === "promised_work" ? "약속한 일을 마침" : line.kind === "check_in" ? "안부 통화를 마침" : "통화를 마침",
          "이 할 일을 끝냅니다.",
        ),
        callback,
        missed,
      ];
    case "set_date":
      return [callback, missed];
    case "first_contact":
      return meetCards;
    case "interview":
      return isMeetCall(line, brief) ? meetCards : [later, missed, notNow, callback];
    case "docs":
    case "basics":
    case "fill":
      return docsCards;
    case "apply":
      // 받을 것이 남은 신청은 서류 받기로 보인다. 방금 다 받아도 카드가 사라지지 않게 줄의 카드도 함께 본다.
      return line.card === "docs" || (brief.policy && !isEmpty(wantedOf(brief.policy, NONE))) ? docsCards : [];
    case "review": {
      const pays = brief.policy?.pays;
      const signs = pays === "loan" ? "약정을 맺는" : pays === "hire" ? "고용을 지키는" : "협약서에 서명하는";
      return [
        card("won", "선정됨", `${signs} 일이 바로 이어집니다.`),
        card("lost", "떨어짐", sentences(nextDay(brief), "다음 정책을 안내할 일로 넣습니다.")),
        card("waiting", "아직 발표 전", sentences(nextDay(brief), "다시 확인할 일로 넣습니다.")),
      ];
    }
    case "received":
      return [card("paid", "들어옴", "성공보수를 청구할 일이 바로 생깁니다."), unpaid];
    case "invoice":
      return [
        card("invoiced", "청구서를 보냄", onDay(brief.paidCheckOn ?? "", "입금을 확인할 일로 넣습니다.")),
        card("paid", "이미 입금됨", "이 정책을 끝내고 다음 정책을 준비합니다."),
      ];
    case "paid":
      return [card("paid", "성공보수가 들어옴", "이 정책을 끝내고 다음 정책을 준비합니다."), unpaid];
    default:
      return [];
  }
}

/** 저장하면서 바뀌는 약속 글. 칸이 없으면 그대로 두고, null 이면 지운다. */
function promiseAfter(line: DutyLine, brief: DutyBrief, pick: WordsPick): Pick<DutyTalked, "promise"> {
  const { policy, others } = brief;
  const next = others[0]?.name;
  const on = (fallback: string, what: string, time = ""): Pick<DutyTalked, "promise"> => ({
    promise: promiseSay(pickedDay(pick, fallback), time, what),
  });
  // 인터뷰에서는 서류를 부탁한 적이 없다.
  const asked = line.kind === "interview" ? "답" : "답과 서류";
  const sendBy = (day: string) => ({ promise: mdw(day) ? `${mdw(day)}까지 ${asked} 보내기` : null });
  switch (pick.outcome) {
    case "go":
      return policy && isEmpty(wantedOf(policy, new Set(pick.heard ?? []))) ? { promise: null } : sendBy(brief.askBy);
    case "asked_again":
      return sendBy(pickedDay(pick, brief.askBy));
    case "think":
      return on(brief.againOn, "생각해 봤는지 전화하기");
    case "no":
      return next ? on(brief.tomorrow, `${next} 안내하기`) : { promise: null };
    case "callback":
      return on(brief.againOn, "다시 전화하기", pick.time ?? "");
    case "interview_later":
      return on(brief.askBy, "기업상태표 인터뷰 하기");
    case "interview_no":
      return on(brief.careOn, "안부 전화하기");
    case "interview_now":
    case "got_all":
    case "done":
    case "won":
    case "lost":
    case "waiting":
    case "paid":
    case "unpaid":
    case "invoiced":
      return { promise: null };
    default:
      return !pick.outcome && (line.kind === "interview" || line.kind === "contract") ? { promise: null } : {};
  }
}

function talkedText(line: DutyLine, brief: DutyBrief, pick: WordsPick): string | null {
  const name = brief.policy?.name ?? line.policyTitle?.trim() ?? "";
  const title = outcomeCards(line).find((one) => one.id === pick.outcome)?.title;
  const result = title ? `결과는 「${title}」입니다.` : "";
  const about = name ? `「${name}」 일로 통화했습니다.` : "통화했습니다.";
  switch (line.kind) {
    case "docs":
    case "basics":
    case "fill":
    case "apply": {
      if (pick.outcome === "callback") return sentences(about, result);
      if (pick.outcome !== "got_all" && pick.outcome !== "asked_again") return null;
      return sentences(name && `「${name}」에`, "필요한 것을", pick.outcome === "got_all" ? "모두 확인했습니다." : "다시 부탁했습니다.");
    }
    case "interview": {
      if (pick.outcome && pick.outcome !== "asked_again") return result && sentences("기업상태표 인터뷰 일로 통화했습니다.", result);
      return pick.outcome === "asked_again" ? "기업상태표 인터뷰를 했습니다. 남은 답은 다시 확인하기로 했습니다." : "기업상태표 인터뷰를 마쳤습니다.";
    }
    case "first_contact":
      return result && sentences("기업상태표 인터뷰 일로 통화했습니다.", result);
    case "check_in":
      return result && (pick.outcome === "done" ? "안부 통화를 마쳤습니다." : "안부를 묻고 다음 일을 정했습니다.");
    case "set_date":
      return result && sentences("약속한 일로 통화했습니다.", result);
    case "guide":
    case "first_guide":
    case "answer":
    case "next_chance":
    case "promise":
      if (!result) return null;
      return sentences(brief.policy ? `「${name}」${josa(name, "을", "를")} 안내했습니다.` : "약속한 일로 통화했습니다.", result);
    case "review":
      // 선정 · 발표 전은 기관 화면만 본 것이고, 떨어진 것은 대표님께 전화로 알린다.
      return pick.outcome === "lost" ? sentences(about, result) : null;
    case "received":
    case "invoice":
    case "paid":
      return result && sentences(about, result);
    case "contract":
      return name ? about : null;
    default:
      return null;
  }
}

/** 저장한 결과를 「지금까지 나눈 이야기」 한 줄로. 더할 것이 없으면(안 받은 전화) null. */
export function talkedOf(line: DutyLine, pick: WordsPick): DutyTalked | null {
  const { brief } = line;
  if (!brief || pick.outcome === "missed") return null;
  const said = talkedText(line, brief, pick);
  if (!said) return null;
  const isWritten = line.kind !== "interview" && (pick.outcome === "got_all" || pick.outcome === "asked_again");
  const how = isWritten ? "talk" : "phone";
  return { customerKey: line.customerKey, how, text: said, ...promiseAfter(line, brief, pick) };
}
