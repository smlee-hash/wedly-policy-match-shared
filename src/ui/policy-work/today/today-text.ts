// 「오늘 할 일」의 글 — 할 일 줄의 값만으로 짧은 제목 · 기한 · 할 일 문장 · 까닭을 만든다. 자료에 없는 사실은 쓰지 않는다.
import { daysBetween, isValidDate } from "../../../customer-outcome/judgment";
import { CLOCK } from "../../../serve/policy-duty/today-work";
import type { DutyFactValue, DutyLine } from "../../../serve/policy-work/duty";
import type { BlockReason } from "../work-api";
import { particle } from "../duty/duty-form";
import { longDay, waitText } from "../work-format";
import type { TodayLine } from "./today-line";
import { closesToday, isLate, timeOf } from "./today-plan";

export interface WhyPart {
  text: string;
  /** `bad` 는 밀린 기한과 오늘 끝나는 마감에만 쓴다. */
  tone?: "strong" | "bad";
}
/** 서버가 확인해 준 금액(원). 모르는 금액은 null 이고 글에도 넣지 않는다. */
export interface JobMoney {
  grant: number | null;
  fee: number | null;
  paid?: number | null;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;
/** 12월 28일(월) */
export const longDayWeek = (day: string): string => `${longDay(day)}(${WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]})`;

/** 작은 단추에 적는 짧은 날 「12/29 화」. */
export const shortDayWeek = (day: string): string => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))} ${WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}`;

/** 「10:30」 → 「오전 10시 30분」, 「13:00」 → 「오후 1시」. 손으로 적은 「오후 2시」 같은 글은 적힌 그대로 둔다. */
export function clockText(time: string): string {
  const said = time.trim();
  const parts = CLOCK.exec(said);
  if (!parts) return said;
  const [hour, minute] = [Number(parts[1]), Number(parts[2])];
  return `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}시${minute ? ` ${minute}분` : ""}`;
}
/** 위 칸의 지금 시각 「오전 9:05」. */
export function clockShort(time: string): string {
  const [hour, minute] = time.split(":");
  return `${Number(hour) < 12 ? "오전" : "오후"} ${Number(hour) % 12 || 12}:${minute}`;
}

const MAN = 10_000;
/** 「1,800만 원」. 만 원으로 떨어지지 않는 금액은 줄이지 않고 원까지 적는다. */
export const wonText = (won: number): string =>
  won !== 0 && won % MAN === 0 ? `${(won / MAN).toLocaleString("ko-KR")}만 원` : `${won.toLocaleString("ko-KR")}원`;

/** 「12,340,000원」. 사람끼리 견주는 화면에서는 줄이지 않고 모두 원까지 적는다. */
export const exactWon = (won: number): string => `${won.toLocaleString("ko-KR")}원`;

/** 화면에 적을 때 「300만 원」이 줄 끝에서 갈라지지 않게 한다. 고객에게 보내는 글에는 쓰지 않는다. */
export const unbroken = (text: string): string => text.replaceAll("만 원", "만\u00a0원");

const hasFinal = (word: string): boolean => particle(word) === "을";
export const subject = (word: string): string => `${word}${hasFinal(word) ? "이" : "가"}`;
const object = (word: string): string => `${word}${particle(word)}`;

const said = (value: DutyFactValue | undefined): string => (typeof value === "string" ? value.trim() : "");
const dayOf = (value: DutyFactValue | undefined): string => (typeof value === "string" && isValidDate(value) ? longDayWeek(value) : "");
const policyOf = (line: DutyLine): string => line.policyTitle?.trim() || said(line.facts.policy);
const policyOr = (line: DutyLine, other: string): string => policyOf(line) || other;

const strong = (text: string): WhyPart => ({ text, tone: "strong" });
const bad = (text: string): WhyPart => ({ text, tone: "bad" });
const plain = (text: string): WhyPart => ({ text });

/** 아직 못 받은 것. 서류와 말로 답하면 되는 것을 나눈다. */
export function pendingAsks(line: Pick<DutyLine, "asks">): { docs: string[]; words: string[] } {
  const left = line.asks.filter((ask) => !ask.got);
  return { docs: left.flatMap((ask) => ask.doc || []), words: left.flatMap((ask) => (ask.doc ? [] : [ask.label])) };
}

function docsShort(line: DutyLine): string {
  const { docs, words } = pendingAsks(line);
  if (docs.length > 0) return `${docs.join(", ")} 받기`;
  return words.length > 0 ? `${words.join(", ")} 여쭤보기` : "서류 받기";
}
function docsSentence(line: DutyLine, today: string): string {
  const { docs, words } = pendingAsks(line);
  const what = docs.join(", ");
  const asks = words.join(", ");
  const [to, from] = [toName(line.companyName), fromName(line.companyName)];
  if (!what && words.length > 0) return `${to} 전화해서 ${object(asks)} 물어보세요.`;
  if (words.length > 0) return `${from} ${object(what)} 받고 ${object(asks)} 물어보세요.`;
  return isLate(line, today) ? `${to} 전화해서 ${object(what || "서류")} 오늘 받으세요.` : `${from} ${object(what || "서류")} 받으세요.`;
}

const nameOf = (line: DutyLine): string => line.companyName.trim() || "고객";
/** 상호가 비면 「고객」이라 뒤에 붙는 말도 달라진다. 「고객에 전화해서」라고 쓰지 않는다. */
export const toName = (name: string): string => (name.trim() ? `${name.trim()}에` : "고객에게");
const fromName = (name: string): string => (name.trim() ? `${name.trim()}에서` : "고객에게서");
/** 앞에 상호를 붙인 글. 상호가 없으면 빈칸을 남기지 않는다. */
export const withName = (name: string, text: string): string => (name.trim() ? `${name.trim()} ${text}` : text);
/** 목록에 적는 이름. 고객사와 이어지지 않은 통화·약속은 상호가 비어 있다. */
export const listName = ({ customerKey, companyName }: Pick<DutyLine, "customerKey" | "companyName">): string => companyName.trim() || (customerKey ? "이름 모르는 고객" : "고객사 모름");

/** 「오늘 」이나 「12월 21일(월)에 」. 날짜를 모르면 아무 말도 붙이지 않는다. */
const onDay = (value: DutyFactValue | undefined, today: string): WhyPart[] => {
  if (value === today) return [plain("오늘 ")];
  const day = dayOf(value);
  return day ? [plain(`${day}에 `)] : [];
};
/** 고객에게 전화하지 않는 일은 상호를 앞에 세운다. */
const whose = (line: DutyLine): string => line.companyName.trim() || "이 고객";

type Text = (line: DutyLine, today: string, money: JobMoney | null) => string;
type Why = (line: DutyLine, today: string) => WhyPart[];

/** 고객사와 이어지지 않은 약속. 날짜를 정한 적이 있는지 서버도 몰라서 약속한 날과 내용만 말한다. */
const strayPromise = (line: DutyLine): WhyPart[] => {
  const day = dayOf(line.facts.madeOn);
  const what = said(line.facts.what);
  const promise = what ? [plain(day ? `${day}에 ` : ""), strong(`「${what}」`), plain("라고 약속했어요. ")] : [plain(day ? `${day}에 한 약속이에요. ` : "")];
  return [...promise.filter(({ text }) => text), plain("어느 고객사인지 기록에 없어요.")];
};
interface JobText {
  /** 목록의 짧은 제목. */
  short: Text;
  /** 가운데 카드의 할 일 문장. */
  say: Text;
  /** 까닭 코드마다 하나. 첫 줄은 모르는 코드에도 쓴다. */
  why: Record<string, Why>;
}

const missed: Why = (line) => {
  const day = dayOf(line.facts.missedOn);
  return [plain(day ? `${day}에 전화를 안 받으셨어요. ` : "지난번에 전화를 안 받으셨어요. "), strong("다시 걸어 보세요.")];
};
const askedLater: Why = () => [strong("다시 연락하기로 한 지원금"), plain("이에요.")];
/** 막혀 있던 일이 다시 돌아온 날. */
const stuck: Why = (line) => {
  const why = said(line.facts.stuckWhy);
  return [strong("막혀 있던 일이에요."), plain(why ? ` ${why}` : " 풀렸는지 확인하세요.")];
};
const WAIT: Record<string, Why> = { asked_later: askedLater, not_answered: missed, stuck };

const closing = (line: DutyLine, today: string): WhyPart | null => {
  const day = typeof line.facts.closesOn === "string" ? line.facts.closesOn : line.applyEnd;
  if (!isValidDate(day)) return null;
  const left = daysBetween(today, day);
  if (left < 0) return null;
  return left === 0 ? bad("오늘 신청이 마감돼요.") : strong(left === 1 ? "내일 신청이 마감돼요." : `신청이 ${longDayWeek(day)}에 마감돼요.`);
};

const NOT_TOLD = "맞는 지원금을 찾았는데 아직 알려 드리지 않았어요.";
const guideWhy: Why = (line, today) => {
  const end = closing(line, today);
  const found = line.facts.foundOn === today ? "오늘 맞는 지원금을 새로 찾았어요." : NOT_TOLD;
  return end ? [plain(`${found} `), end] : [strong(found)];
};
const guideTurn: Why = (line, today) => (closing(line, today) ? guideWhy(line, today) : [plain("앞의 일이 끝나서 "), strong("이제 알려 드릴 차례예요.")]);
const GUIDE: Record<string, Why> = { guide_due: guideWhy, guide_closing: guideWhy, turn: guideTurn, ...WAIT };
const GUIDE_SAY: Text = (line) => `${toName(line.companyName)} 전화해서 ${object(policyOr(line, "새로 찾은 지원금"))} 신청할지 물어보세요.`;

const DOCS_WHY: Record<string, Why> = {
  common_docs: () => [plain("어느 지원을 신청해도 내는 서류예요. "), strong("미리 받아 두면 바로 신청을 준비할 수 있어요.")],
  materials_missing: (line) => {
    const name = policyOf(line);
    return [plain("이 자료가 오면 "), strong(`${name ? `${object(name)} ` : ""}신청할 수 있는지 AI가 바로 판단해요.`)];
  },
  materials_closing: (line, today) => [closing(line, today) ?? strong("신청 마감이 가까워요."), plain(" 이 서류가 먼저 필요해요.")],
  materials_stale: () => [plain("받아 둔 서류가 오래됐어요. "), strong("새로 받아야 해요.")],
  call_docs: (line) => {
    const day = dayOf(line.facts.calledOn);
    return [plain(day ? `${day} 통화에서 ` : "통화에서 "), strong("보내 주기로 한 서류"), plain("예요.")];
  },
};

const applyWhy: Why = (line, today) => {
  const left = line.facts.docsLeft;
  const decided = dayOf(line.facts.decidedOn);
  const head = closing(line, today) ?? plain(decided ? `${decided}에 신청하기로 했어요.` : "신청하기로 했어요.");
  if (typeof left !== "number") return [head, plain(" 아직 신청하지 않았어요.")];
  return [head, plain(left > 0 ? ` 서류 ${left}장이 아직 안 왔어요.` : " 서류가 다 모여서 오늘 끝낼 수 있어요.")];
};
const reviewWhy: Why = (line, today) => {
  const { appliedOn } = line.facts;
  if (typeof appliedOn !== "string" || !isValidDate(appliedOn)) return [strong("결과가 나왔는지 볼 날이에요."), plain(" 확인하면 고객에게 바로 알려 드리세요.")];
  const days = daysBetween(appliedOn, today);
  return [plain(`${longDayWeek(appliedOn)}에 신청했어요. `), strong(days > 0 ? `${days}일이 지나 결과를 볼 때예요.` : "결과를 볼 때예요.")];
};
const paidIn = (day: string, what: string): WhyPart[] => [plain(day ? `${day}에 ${what}. ` : `${what}. `), strong("들어온 날을 적어야 성공보수를 청구할 수 있어요.")];

const notLookedBack: Why = (line) => {
  const RESULT: Record<string, string> = { approved: "뽑힌", rejected: "떨어진", dropped: "그만둔" };
  const result = said(line.facts.result);
  const what = Object.hasOwn(RESULT, result) ? `${RESULT[result]} 까닭` : "이렇게 끝난 까닭";
  return [plain(`${what}을 적어 두면 `), strong("다음 고객을 도울 때 쓸 수 있어요.")];
};

/** 처음 까닭. 전화를 안 받으면 까닭이 바뀌어 서버가 `was` 에 남긴다. */
const firstReason = ({ reason, facts }: DutyLine): string => (reason === "not_answered" ? said(facts.was) : reason);
/** 새로 맡은 고객의 첫 전화인가. 연락한 기록이 없을 뿐인 오래된 고객은 아니다. */
export const isNewCustomer = (line: DutyLine): boolean => line.kind === "first_contact" && firstReason(line) === "newly_assigned";
/** 시작한 지 오래인데 연락한 기록이 없는 고객인가. */
export const isNeverLinked = (line: DutyLine): boolean => line.kind === "first_contact" && firstReason(line) === "never_linked";

const JOBS: Readonly<Record<string, JobText>> = {
  first_contact: {
    short: (line) => {
      const again = line.reason === "not_answered";
      if (isNewCustomer(line)) return again ? "새 고객 다시 전화" : "새 고객 첫 전화";
      return again ? "다시 전화하기" : "연락한 기록 없음";
    },
    say: (line) => {
      const to = toName(line.companyName);
      const docs = pendingAsks(line).docs.join(", ");
      if (line.reason === "not_answered") return `${to} 다시 전화하세요.`;
      if (isNewCustomer(line)) return docs ? `${to} 첫 전화를 하고 ${object(docs)} 부탁하세요.` : `${to} 첫 전화를 하세요.`;
      return docs ? `${to} 전화해서 ${object(docs)} 부탁하세요.` : `${to} 전화하세요.`;
    },
    why: {
      newly_assigned: ({ facts }, today) => {
        const signed = dayOf(facts.contractOn);
        const on = signed ? facts.contractOn : facts.assignedOn;
        const day = on === today ? "오늘 " : dayOf(on) && `${dayOf(on)}에 `;
        return [plain(day ? `${day}${signed ? "계약한" : "맡은"} ` : "새로 맡은 "), strong("새 고객"), plain("이에요. 첫 전화가 빠를수록 고객이 안심해요.")];
      },
      never_linked: (line) => {
        const day = dayOf(line.facts.startedOn);
        return [plain(day ? `${day}에 시작했는데 ` : ""), strong("연락한 기록이 아직 한 번도 없어요.")];
      },
      not_answered: missed,
    },
  },
  interview: {
    short: ({ reason }) => (reason === "answers_asked" ? "못 들은 답 확인하기" : "기업상태표 인터뷰하기"),
    say: (line, today) => {
      const to = toName(line.companyName);
      if (line.reason === "answers_asked") return `${to} 전화해서 못 들은 답을 확인하세요.`;
      if (line.reason === "not_answered") return `${to} 다시 전화해서 기업상태표 인터뷰를 하세요.`;
      const time = line.dueOn === today ? timeOf(line) : null;
      return `${to} ${time ? `${clockText(time)}에 ` : ""}전화해서 기업상태표 인터뷰를 하세요.`;
    },
    why: {
      assigned: ({ facts }, today) =>
        facts.startedOn === today
          ? [plain("오늘 해피콜이 끝나고 "), strong("내 고객으로 배정됐어요.")]
          : [...onDay(facts.assignedOn ?? facts.startedOn, today), strong("내 고객으로 배정됐어요.")],
      agreed_now: () => [plain("방금 통화에서 "), strong("바로 인터뷰하기로 했어요.")],
      day_set: (line, today) => {
        const day = line.movedFrom ?? line.dueOn;
        const time = timeOf(line);
        return [strong(`${day === today ? "오늘" : longDayWeek(day)}${time ? ` ${clockText(time)}` : ""}`), plain("에 인터뷰하기로 했어요.")];
      },
      blank_left: ({ facts }) => [strong(typeof facts.left === "number" && facts.left > 0 ? `기업상태표에 답이 ${facts.left}개 비어 있어요.` : "기업상태표에 빈칸이 있어요.")],
      answers_asked: ({ facts }) => [plain("카톡으로 부탁한 답이 "), strong(typeof facts.left === "number" && facts.left > 0 ? `${facts.left}개 남았어요.` : "남아 있어요.")],
      not_answered: missed,
    },
  },
  ai_feedback: {
    short: () => "AI 피드백 받기",
    say: (line) => `${whose(line)}의 AI 피드백을 받아 확인하세요.`,
    why: {
      interviewed: ({ facts }, today) =>
        facts.interviewedOn === null && typeof facts.filled === "number"
          ? [plain(`기업상태표 ${facts.total}칸 가운데 `), strong(`${facts.filled}칸이 채워져 있어요.`)]
          : [...onDay(facts.interviewedOn, today), strong("기업상태표 인터뷰를 마쳤어요.")],
    },
  },
  coach_feedback: {
    short: ({ reason }) => (reason === "coach_waiting" ? "강사 답 확인하기" : "강사 피드백 받기"),
    say: (line) => (line.reason === "coach_waiting" ? `${whose(line)} 일에 강사가 답했는지 확인하세요.` : `${whose(line)} 일을 강사에게 물어보세요.`),
    why: {
      ai_checked: () => [plain("AI 피드백을 확인했어요. "), strong("이제 강사에게 물어볼 차례예요.")],
      coach_waiting: ({ facts }, today) => [...onDay(facts.coachAskedOn, today), plain("강사에게 물었어요. "), strong("아직 답이 없어요.")],
    },
  },
  merge_feedback: {
    short: () => "강사 의견 보고 할 일 정하기",
    say: (line) => `${whose(line)}의 강사 의견을 보고 할 일을 정하세요.`,
    why: {
      coach_answered: ({ brief }) =>
        brief?.feedback?.ai.state === "ready" ? [plain("강사 피드백이 도착했어요. "), strong("AI 피드백과 함께 정리했어요.")] : [strong("강사 피드백이 도착했어요.")],
    },
  },
  promise: {
    short: (line) => {
      if (line.reason === "promised_work") return said(line.facts.what) || "하기로 한 일";
      const time = timeOf(line);
      if (time) return `${clockText(time)}에 전화하기로 함`;
      return (!line.customerKey && said(line.facts.what)) || "다시 전화하기로 한 약속";
    },
    say: (line, today) => {
      const to = toName(line.companyName);
      if (line.reason === "promised_work") return `${to} 하기로 한 일을 오늘 끝내세요.`;
      if (!line.customerKey) return "누구와 한 약속인지 확인하고 전화하세요.";
      if (isLate(line, today)) return `${to} 전화해서 늦어서 죄송하다고 먼저 말하세요.`;
      const time = timeOf(line);
      return time ? `${to} ${clockText(time)}에 전화하세요.` : `${to} 오늘 다시 전화하세요.`;
    },
    why: {
      promised_contact: (line, today) => {
        if (!line.customerKey) return strayPromise(line);
        const time = timeOf(line);
        const when = line.dueOn === today ? "오늘" : longDayWeek(line.dueOn);
        return [strong(`${when}${time ? ` ${clockText(time)}` : ""}`), plain("에 다시 전화드린다고 했어요.")];
      },
      promised_work: (line) => {
        if (!line.customerKey) return strayPromise(line);
        const day = dayOf(line.facts.madeOn);
        const what = said(line.facts.what);
        return [plain(`${day ? `${day}에 ` : ""}고객에게 하기로 한 일이에요${what ? ": " : "."}`), ...(what ? [strong(what)] : [])];
      },
    },
  },
  set_date: {
    short: () => "다시 연락할 날 정하기",
    say: (line) => `${toName(line.companyName)} 전화해서 다시 연락할 날을 정하세요.`,
    why: {
      no_date: (line) => {
        const { promises = [] } = line;
        if (promises.length > 1) {
          const list = promises.map(({ madeOn, what }) => (what.trim() ? `${dayOf(madeOn)} 「${what.trim()}」` : `${dayOf(madeOn)}에 한 약속`));
          return [plain(`약속이 ${promises.length}가지 있는데 `), strong("정한 날짜가 없어요."), plain(` ${list.join(", ")}. 날짜를 정하면 모두 그날로 잡혀요.`)];
        }
        const day = dayOf(line.facts.madeOn);
        const what = said(line.facts.what);
        return [plain(`${day ? `${day}에 ` : ""}${what ? `「${what}」라고 했는데 ` : "약속했는데 "}`), strong("정한 날짜가 없어요.")];
      },
    },
  },
  check_in: {
    short: ({ facts }) => (typeof facts.days === "number" ? `${facts.days}일 동안 연락 없음` : "한 달 가까이 연락 없음"),
    say: (line) => `${toName(line.companyName)} 전화해서 회사에 달라진 점이 있는지 물어보세요.`,
    why: { silent: quietWhy, long_time: quietWhy },
  },
  answer: {
    short: (line) => (line.reason === "thinking" || said(line.facts.answeredOn) ? "생각해 보겠다고 한 지원금" : "알려 드린 지원금 답 듣기"),
    say: (line) => `${toName(line.companyName)} 전화해서 ${object(policyOr(line, "알려 드린 지원금"))} 신청할지 물어보세요.`,
    why: {
      no_answer: () => [plain("지원금을 알려 드렸는데 "), strong("아직 답을 못 들었어요.")],
      thinking: thinkingWhy,
      ...WAIT,
      asked_later: (line, today) => (dayOf(line.facts.answeredOn) ? thinkingWhy(line) : askedLater(line, today)),
    },
  },
  first_guide: { short: () => "맞는 지원금 처음 알려 드리기", say: GUIDE_SAY, why: GUIDE },
  guide: { short: () => "새로 찾은 지원금 알려 드리기", say: GUIDE_SAY, why: GUIDE },
  next_chance: {
    short: () => "더 도와드릴 일 묻기",
    say: (line) => `${toName(line.companyName)} 전화해서 더 도와드릴 일이 있는지 물어보세요.`,
    why: {
      finished: () => [strong("계약이 끝난 고객"), plain("이에요. 새로 받을 수 있는 지원금이 있는지 볼 때예요.")],
      all_closed: () => [strong("하던 지원금이 모두 끝났어요."), plain(" 다음에 도와드릴 것을 찾을 때예요.")],
    },
  },
  docs: { short: docsShort, say: docsSentence, why: DOCS_WHY },
  basics: { short: docsShort, say: docsSentence, why: DOCS_WHY },
  proof: {
    short: (line) => (line.reason === "proof_amount" ? "승인 문서 금액 맞추기" : "승인 문서 다시 받기"),
    say: (line) => (line.reason === "proof_amount" ? `${nameOf(line)} 승인 문서의 금액을 맞춰 주세요.` : `${fromName(line.companyName)} 승인 문서를 다시 받으세요.`),
    why: {
      proof_redo: (line) => {
        const day = dayOf(line.facts.readOn);
        return [plain(day ? `${day}에 읽은 ` : "읽은 "), strong("승인 문서가 기록과 맞지 않아요.")];
      },
      proof_amount: () => [strong("승인 문서의 금액이 기록과 달라요."), plain(" 급하지 않으니 틈날 때 하세요.")],
    },
  },
  contract: {
    short: () => "약정이 끝났는지 묻기",
    say: (line) => `${toName(line.companyName)} 전화해서 약정이나 보증이 끝났는지 물어보세요.`,
    why: {
      selected_waiting: (line) => {
        const day = dayOf(line.facts.selectedOn);
        const name = policyOf(line);
        return [plain(`${day ? `${day}에 ` : ""}${name ? `${name}에 ` : ""}뽑혔어요. `), strong("끝난 날을 적으면 입금을 확인하는 날을 잡아 둬요.")];
      },
    },
  },
  apply: {
    short: (line) => `${policyOr(line, "지원금")} 신청`,
    say: (line, today) => {
      const what = `${nameOf(line)} ${object(policyOr(line, "지원금"))}`;
      if (line.reason === "apply_closed") return `${what} 신청했는지 적어 주세요.`;
      return `${what} ${closesToday(line, today) ? "오늘 안에 " : ""}신청하세요.`;
    },
    why: {
      apply_before_close: applyWhy,
      apply_open_ended: applyWhy,
      apply_closed: (line) => {
        const day = dayOf(line.applyEnd);
        return [strong(day ? `${day}에 신청이 마감됐어요.` : "신청 마감이 지났어요."), plain(" 신청했으면 접수 번호를, 못 했으면 까닭을 적어 주세요.")];
      },
      asked_later: applyWhy,
      not_answered: applyWhy,
      stuck,
    },
  },
  review: {
    short: () => "결과가 나왔는지 확인",
    say: (line) => `${subject(nameOf(line))} ${policyOr(line, "지원금")}에 뽑혔는지 확인하세요.`,
    why: {
      applied_waiting: reviewWhy,
      new_file: () => [strong("새 파일이 올라왔어요."), plain(" 결과가 나왔는지 확인하세요.")],
      asked_later: reviewWhy,
      not_answered: reviewWhy,
      stuck,
    },
  },
  received: {
    short: () => "지원금이 들어왔는지 묻기",
    say: (line, _today, money) => `${toName(line.companyName)} ${money?.grant ? `지원금 ${wonText(money.grant)}이` : "지원금이"} 들어왔는지 물어보세요.`,
    why: {
      guaranteed_waiting: (line) => paidIn(dayOf(line.facts.guaranteedOn), "약정했어요"),
      selected_waiting: (line) => paidIn(dayOf(line.facts.selectedOn), "뽑혔어요"),
    },
  },
  invoice: {
    short: () => "성공보수 청구서 보내기",
    say: (line, _today, money) => `${toName(line.companyName)} 성공보수 ${money?.fee ? `${wonText(money.fee)} ` : ""}청구서를 보내세요.`,
    why: {
      not_claimed: (line) => {
        const day = dayOf(line.facts.receivedOn);
        return [plain("지원금이 "), strong(`${day ? `${day}에 ` : ""}고객 통장에 들어왔어요.`), plain(" 기분 좋을 때 바로 보내세요.")];
      },
    },
  },
  paid: {
    short: () => "성공보수가 들어왔는지 확인",
    say: (line, _today, money) => {
      if (money?.paid && money.paid > 0 && money.fee && money.fee > money.paid) {
        return `${nameOf(line)} 성공보수 ${wonText(money.fee)} 가운데 ${wonText(money.paid)}만 들어왔습니다. 남은 ${wonText(money.fee - money.paid)}을 확인하세요.`;
      }
      if (line.facts.partial === 1) return `${nameOf(line)} 성공보수 가운데 덜 들어온 금액이 있는지 확인하세요.`;
      return `${nameOf(line)} ${money?.fee ? `성공보수 ${wonText(money.fee)}이` : "성공보수가"} 들어왔는지 확인하세요.`;
    },
    why: {
      not_paid: (line, today) => {
        if (line.facts.partial === 1) return [strong("일부만 입금됐어요."), plain(" 남은 금액이 들어왔는지 회사 통장에서 확인하세요.")];
        const { claimedOn } = line.facts;
        const days = typeof claimedOn === "string" && isValidDate(claimedOn) ? daysBetween(claimedOn, today) : 0;
        const check = plain(" 회사 통장에서 이름과 금액을 확인하세요.");
        return days > 0 ? [plain("청구서를 보낸 지 "), strong(`${days}일째`), plain("예요."), check] : [strong("청구서를 보냈어요."), check];
      },
      // 정산에는 이어졌는데 성공보수가 들어온 날이 비어 있다. 이미 들어왔을 수 있어 다시 청구하라고 하지 않는다.
      settle_unpaid: (line) => {
        const day = dayOf(line.facts.receivedOn);
        return [strong("성공보수가 들어왔는지 먼저 확인하세요."), plain(`${day ? ` 지원금은 ${day}에 들어왔어요.` : ""} 회사 통장에서 이름과 금액을 확인하세요.`)];
      },
    },
  },
  owner: {
    short: () => "담당 정하기",
    say: (line) => `${nameOf(line)}의 담당을 정해 주세요.`,
    why: {
      no_owner: () => [strong("맡은 사람이 없어요."), plain(" 담당이 없으면 아무에게도 할 일이 안 나와요.")],
      no_account: () => [strong("담당자의 계정이 없어요."), plain(" 이대로면 할 일이 안 나와요.")],
      no_reviewer: () => [strong("안에서 확인할 담당이 없어요.")],
    },
  },
  fill: {
    short: (line) => (line.reason === "no_stage" ? "빠진 단계 고르기" : "빠진 날짜 적기"),
    say: (line) => (line.reason === "no_stage" ? `${nameOf(line)} 기록에 빠진 단계를 골라 주세요.` : `${nameOf(line)} 기록에 빠진 날짜를 적어 주세요.`),
    why: { no_date: fillWhy("날짜가"), no_stage: fillWhy("단계가") },
  },
  link: {
    short: () => "신청 기록 맞추기",
    say: (line) => `${nameOf(line)}의 신청 기록이 맞는지 골라 주세요.`,
    why: { record_elsewhere: () => [strong("다른 화면에 신청 기록이 있어요."), plain(" 같은 신청이면 이어 두세요.")] },
  },
  call_note: {
    short: () => "통화 내용 적기",
    say: (line) => (line.companyName.trim() ? `${nameOf(line)}${hasFinal(nameOf(line)) ? "과" : "와"} 통화한 내용을 적어 주세요.` : "통화한 내용을 적어 주세요."),
    why: {
      no_text: callWhy("통화에 내용이 없어요."),
      read_failed: callWhy("통화 녹음을 읽지 못했어요."),
      no_customer: callWhy("통화가 어느 고객의 것인지 알 수 없어요."),
    },
  },
  look_back: {
    short: () => "이번 일 돌아보기",
    say: (line) => `${nameOf(line)}의 일이 왜 이렇게 끝났는지 적어 주세요.`,
    why: { not_reviewed: notLookedBack, asked_later: notLookedBack, not_answered: notLookedBack, stuck },
  },
  deal: {
    short: () => "계약 정보 적기",
    say: (line) => `${nameOf(line)}의 계약 정보를 적어 주세요.`,
    why: { no_contract_basis: () => [strong("계약한 날이나 계약서 기록이 없어요."), plain(" 급하지 않으니 틈날 때 하세요.")] },
  },
  plan: {
    short: () => "계획 확정하기",
    say: (line) => `${nameOf(line)}의 계획을 확정해 주세요.`,
    why: {
      plan_open: (line) => {
        const day = dayOf(line.facts.madeOn);
        return [plain(day ? `${day}에 만든 ` : "만들어 둔 "), strong("계획이 아직 확정되지 않았어요.")];
      },
    },
  },
};

function quietWhy(line: DutyLine): WhyPart[] {
  const { days } = line.facts;
  const day = dayOf(line.facts.lastOn);
  const rest = plain(" 직원이 늘거나 이사를 하면 새로 받을 수 있는 지원금이 생겨요.");
  const head = strong(typeof days === "number" ? `${days}일 동안 연락이 없었어요.` : "한 달 가까이 연락이 없었어요.");
  return day ? [plain(`마지막 연락이 ${day}이에요. `), head, rest] : [head, rest];
}
function thinkingWhy(line: DutyLine): WhyPart[] {
  const day = dayOf(line.facts.answeredOn);
  return [plain(day ? `${day}에 ` : "고객이 "), strong("「생각해 보겠다」"), plain("고 했어요.")];
}
function fillWhy(what: string): Why {
  return (line) => {
    const day = dayOf(line.facts.changedOn);
    const policy = said(line.facts.policy);
    const which = `${day ? `${day}에 고친 ` : ""}${policy ? `「${policy}」 ` : ""}기록에 `;
    return [plain(which), strong(`${what} 비어 있어요.`), plain(" 급하지 않으니 틈날 때 하세요.")];
  };
}
function callWhy(what: string): Why {
  return (line) => {
    const day = dayOf(line.facts.calledOn);
    return [plain(day ? `${day} ` : ""), strong(what), plain(" 급하지 않으니 틈날 때 하세요.")];
  };
}

/** 화면이 아직 모르는 종류. 없는 말을 지어내지 않고 고객 이름과 기한만 보인다. */
const UNKNOWN: JobText = { short: () => "할 일", say: (line) => `${nameOf(line)}의 할 일을 확인하세요.`, why: { unknown: () => [] } };
const jobOf = (kind: string): JobText => (Object.hasOwn(JOBS, kind) ? JOBS[kind] : UNKNOWN);

/** 글을 가진 종류 전부. 시험이 서버의 종류와 맞는지 본다. */
export const TEXT_KINDS: readonly string[] = Object.keys(JOBS);
export const whyCodes = (kind: string): string[] => Object.keys(jobOf(kind).why);

export const shortTitle = (line: DutyLine, today: string): string => jobOf(line.kind).short(line, today, null);
export const jobSentence = (line: DutyLine, today: string, money: JobMoney | null = null): string => jobOf(line.kind).say(line, today, money);

/** 까닭 뒤에 며칠 늦었는지를 붙인다. */
const BLOCKED: Readonly<Record<BlockReason, string>> = {
  wrong_number: "번호가 틀려서 팀장에게 맞는 번호를 물어봐 뒀어요.",
  no_docs: "서류를 못 구한다고 해서 대신 낼 서류를 팀장에게 물어봐 뒀어요.",
  more_docs: "서류가 더 필요해서 신청을 멈췄어요. 팀장에게도 보여요.",
  ask_lead: "팀장에게 물어봐 둔 일이에요.",
};
/** 같은 지원금에 받을 돈이 여럿이면 줄은 하나이고 금액은 앞선 한 건의 것이다. */
function moreMoney({ kind, facts: { count } }: DutyLine): WhyPart[] {
  if (!["received", "invoice", "paid"].includes(kind) || typeof count !== "number" || count < 2) return [];
  return [plain(` 같은 지원금에 확인할 돈이 ${count}건 있어요. 이 건을 끝내면 다음 건이 나와요.`)];
}

/** 막힌 까닭과 전화를 안 받은 횟수. 서버가 알려 줄 때만 붙는다. */
function troubles({ blocked, missedCount = 0, reason }: TodayLine): WhyPart[] {
  const parts: WhyPart[] = [];
  if (blocked && Object.hasOwn(BLOCKED, blocked.reason)) {
    const memo = blocked.memo?.trim();
    parts.push(strong(` ${BLOCKED[blocked.reason]}`), ...(memo ? [plain(` 적어 둔 말: 「${memo}」.`)] : []));
  }
  // 「전화를 안 받았다」가 까닭인 일은 한 번을 이미 말하고 있다.
  if (missedCount > (reason === "not_answered" ? 1 : 0)) parts.push(plain(` 지금까지 전화를 ${missedCount}번 안 받았어요.`));
  return parts;
}

export function jobWhy(line: TodayLine, today: string): WhyPart[] {
  const { why } = jobOf(line.kind);
  const say = Object.hasOwn(why, line.reason) ? why[line.reason] : Object.values(why)[0];
  const again = line.kind === "apply" && line.attempt > 1 ? [plain(` 이번이 ${line.attempt}번째 도전이에요.`)] : [];
  const parts = [...say(line, today), ...again, ...moreMoney(line), ...troubles(line)];
  const days = daysBetween(line.dueOn, today);
  // 마감이 지난 신청은 까닭이 이미 지난 날을 말한다.
  if (!isLate(line, today) || line.reason === "apply_closed") return parts;
  const gap = parts.length > 0 ? " " : "";
  const when = line.kind === "promise" && !line.customerKey ? "할 때가 " : `${longDayWeek(line.dueOn)}에 할 일이었는데 `;
  return [...parts, plain(`${gap}${when}`), bad(`${days}일 지났어요.`)];
}

/** 줄 오른쪽의 기한. 늦은 일만 빨갛게 보인다. */
export function dueLabel(line: DutyLine, today: string): { text: string; late: boolean } {
  // 늦었더라도 오늘이 신청 마지막 날이면 그 말이 먼저다.
  if (isLate(line, today)) return { text: closesToday(line, today) ? "오늘 마감" : `${daysBetween(line.dueOn, today)}일 지남`, late: true };
  const say = (text: string) => ({ text, late: false });
  const time = timeOf(line);
  if (time) return say(`${time} 약속`);
  const end = line.applyEnd ?? (typeof line.facts.closesOn === "string" ? line.facts.closesOn : null);
  if (isValidDate(end)) {
    const left = daysBetween(today, end);
    if (left === 0) return say("오늘 마감");
    if (left === 1) return say("내일 마감");
    if (left > 1 && left <= 14) return say(`마감 ${left}일 남음`);
  }
  if (line.kind === "paid") {
    const { claimedOn } = line.facts;
    const since = typeof claimedOn === "string" && isValidDate(claimedOn) ? daysBetween(claimedOn, today) : 0;
    return say(since > 0 ? `청구 ${since}일째` : "오늘 확인");
  }
  if (isNewCustomer(line)) return say("오늘 첫 전화");
  return say(DUE_TODAY[line.kind] ?? "오늘 안에");
}
const DUE_TODAY: Readonly<Record<string, string>> = {
  first_contact: "오늘 전화",
  docs: "오늘까지",
  basics: "오늘까지",
  proof: "오늘까지",
  contract: "오늘 확인",
  apply: "오늘까지",
  review: "오늘 확인",
  received: "오늘 확인",
  invoice: "오늘 청구",
};

/** `from` 에서 `to` 까지 며칠 지났는가. */
export const dayGap = (from: string, to: string): number => daysBetween(from, to);

/** 날짜 칩 — 종류마다 가장 먼저 물어볼 날 하나. */
const DAY_CHIPS: Readonly<Record<string, readonly (readonly [fact: string, name: string])[]>> = {
  first_contact: [["contractOn", "계약"], ["assignedOn", "맡은 날"], ["startedOn", "시작한 날"]],
  promise: [["madeOn", "지난 통화"]],
  set_date: [["madeOn", "지난 통화"]],
  check_in: [["lastOn", "지난 연락"]],
  answer: [["answeredOn", "지난 답"]],
  guide: [["foundOn", "찾은 날"]],
  first_guide: [["foundOn", "찾은 날"]],
  review: [["appliedOn", "신청한 날"]],
  contract: [["selectedOn", "뽑힌 날"]],
  received: [["guaranteedOn", "약정한 날"], ["selectedOn", "뽑힌 날"]],
  invoice: [["receivedOn", "지원금 들어온 날"]],
  paid: [["claimedOn", "청구한 날"]],
};
/** 신청 마감이 다른 날보다 먼저인 일. */
const CLOSING: readonly string[] = ["apply", "answer", "guide", "first_guide"];

/** 할 일 문장 위의 칩 — 날짜 하나와 지원금 이름. 모르는 값은 칩을 만들지 않는다. */
export function jobChips(line: DutyLine): { tag: string | null; days: string[] } {
  const policy = policyOf(line);
  const end = line.kind === "docs" || line.kind === "basics" ? (line.facts.closesOn ?? line.applyEnd) : CLOSING.includes(line.kind) ? line.applyEnd : null;
  const closes = dayOf(end ?? undefined);
  const chips = (day: string) => [day, policy].filter(Boolean);
  if (closes) return { tag: null, days: chips(`신청 마감 ${closes}`) };
  const [fact, name] = (DAY_CHIPS[line.kind] ?? []).find(([key]) => dayOf(line.facts[key])) ?? [];
  return { tag: isNewCustomer(line) ? "새 고객" : null, days: chips(fact ? `${name} ${dayOf(line.facts[fact])}` : "") };
}

/** 분이 0이면 「n시간째」. */
export const waitLabel = (minutes: number): string => (minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60}시간째 기다림` : waitText(minutes));
