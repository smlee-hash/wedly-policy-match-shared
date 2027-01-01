/**
 * 「오늘 할 일」 새 화면(NO.1092)의 일 이름 · 까닭 · 끝내기 단추. 화면이 바로 부르는 순수 함수다.
 * 까닭은 마침표까지 든 온전한 문장이고, 값이 없으면 지어내지 않고 그 문장을 뺀다. 옛 화면의 글(`duty-text.ts`)과 따로 둔다.
 */
import { isValidDate } from "../../customer-outcome/judgment";
import { addDays } from "../policy-deadline/business-days";
import { DUTY_LIMITS } from "./limits";
import type { PolicyBrief, PolicyPays, PolicyStep } from "./today-types";
import type { DutyLine } from "./types";
import { closeSay, eul, fact, isMeetCall, josa, md, onlyCommon, sentences, stayMonths, weekday, won } from "./words";

export interface TodayWork {
  title: string;
  /** 이 일을 오늘 해야 하는 까닭. */
  why: string;
  /** 끝내기 단추. */
  main: string;
}

type Say = (line: DutyLine, today: string) => string;

interface Own {
  /** 줄이 없을 때(끝낸 일 · 앞날의 일) 쓰는 이름. `title` 이 없으면 줄의 이름도 이것이다. */
  name: string;
  main: string;
  title?: Say;
  why: Say;
}

const PROMISE_LABEL: Record<PolicyPays, string> = { loan: "약정 맺기", hire: "6개월 일하기", grant: "협약하고 쓰기" };
const STEP_LABEL: Record<Exclude<PolicyStep, "promise" | "cash">, string> = {
  rules: "조건 확인",
  lacks: "모자란 것 받기",
  form: "신청서 쓰기",
  send: "신청서 내기",
  wait: "심사 기다리기",
  fee: "성공보수 받기",
};

/** 정책 단계의 이름. 뽑힌 뒤 할 일과 받는 돈은 정책마다 다르다. */
export function policyStepLabel(step: PolicyStep, pays: PolicyPays): string {
  if (step === "promise") return PROMISE_LABEL[pays];
  if (step === "cash") return pays === "loan" ? "융자금 받기" : "지원금 받기";
  return STEP_LABEL[step];
}

// ---------------------------------------------------------------- 날 · 이름

/** 지난 날을 부르는 말 — 「오늘」 「어제」 「월요일」 「12월 8일」. 날짜가 아니면 빈 글자다. */
function dayWord(day: string, today: string): string {
  if (!isValidDate(day) || !isValidDate(today)) return md(day);
  if (day === today) return "오늘";
  if (addDays(day, 1) === today) return "어제";
  return day < today && addDays(day, 6) >= today ? `${weekday(day)}요일` : md(day);
}
/** 「월요일에」. 「오늘」 「어제」에는 「에」를 붙이지 않는다. */
function onDay(day: string, today: string): string {
  const word = dayWord(day, today);
  return !word || word === "오늘" || word === "어제" ? word : `${word}에`;
}
/** 시각 하나. 「14:00~15:00」처럼 뒤에 말이 더 있으면 시각 하나가 아니다. */
export const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
/** 「14시」 「10시 30분」. 「오후 2시」처럼 손으로 적은 때는 그대로 둔다. */
function clockText(time: string): string {
  const said = time.trim();
  const clock = CLOCK.exec(said);
  if (!clock) return said;
  const [hour, minute] = clock.slice(1).map(Number);
  return sentences(`${hour}시`, minute ? `${minute}분` : "");
}
/** 고객과 정한 때 — 「오늘 14시에」 「오늘」 「12월 30일에」. */
function atTime(day: string, time: string, today: string): string {
  if (time) return `${sentences(dayWord(day, today), clockText(time))}에`;
  return onDay(day, today);
}

const nameOf = (line: DutyLine): string => line.policyTitle?.trim() || line.brief?.policy?.name || fact(line.facts.policy);
const quoted = (line: DutyLine): string => (nameOf(line) ? `「${nameOf(line)}」` : "");
const count = (line: DutyLine, key: string): number | null => {
  const value = line.facts[key];
  return typeof value === "number" && value > 0 ? value : null;
};

/** 고객이 받는 돈의 이름. 정책을 몰라 종류도 모르면 「돈」이다. */
const cashWord = (policy: PolicyBrief | null | undefined): string => (policy ? (policy.pays === "loan" ? "융자금" : "지원금") : "돈");

/** 「신청 마감은 12월 30일입니다.」 — 지난 마감은 말하지 않는다. */
function closing(line: DutyLine, today: string, lead = "신청 마감은"): string {
  const policy = line.brief?.policy;
  const day = line.applyEnd ?? (fact(line.facts.closesOn) || (policy?.closeOn ?? ""));
  if (md(day)) return day < today ? "" : `${lead} ${md(day)}입니다.`;
  return policy ? closeSay(policy) : "";
}

/** 무엇을 받아야 하는지 담당자가 카드만 보고 알도록 이름을 줄이지 않는다. */
const lackNames = ({ asks }: DutyLine): string[] => asks.flatMap(({ got, label, doc }) => (got ? [] : label || doc || []));
const lackCount = ({ asks }: DutyLine): number => asks.filter(({ got }) => !got).length;
/** 처음 이야기하는 전화에서 함께 부탁할 서류. */
function papersWhy({ brief }: DutyLine): string {
  const names = (brief?.papers ?? []).map(({ name }) => name).join(", ");
  return names && `이 통화에서 부탁할 서류는 ${names}입니다.`;
}
/** 정책 서류는 신청 마감 2주 전까지 다 받는다. 마감이 지난 뒤에는 말하지 않는다. */
function docsDueWhy(line: DutyLine, today: string): string {
  const day = fact(line.facts.docsDue);
  if (!md(day) || (line.applyEnd !== null && line.applyEnd < today)) return "";
  return day < today ? `마감 2주 전인 ${md(day)}이 지났으니 오늘 바로 받아야 합니다.` : `서류는 마감 2주 전인 ${md(day)}까지 모두 받아야 합니다.`;
}

const owedOf = (line: DutyLine): string => line.brief?.policy?.owedOn ?? "";
const isMissed = (line: DutyLine): boolean => line.reason === "not_answered" || fact(line.facts.missedOn) !== "" || Boolean(line.missedCount);

// ---------------------------------------------------------------- 종류마다

const CALLED = "통화 결과 저장";

const assigned: Say = ({ facts }, today) => {
  if (facts.startedOn === today) return "오늘 해피콜이 끝나고 내 고객으로 배정되었습니다.";
  return sentences(onDay(fact(facts.assignedOn) || fact(facts.startedOn), today), "내 고객으로 배정되었습니다.");
};

/** 통화에서 정한 날 — 「월요일 통화에서 오늘 14시에 다시 통화하기로 했습니다.」 */
const agreed =
  (what: string): Say =>
  (line, today) => {
    // 정한 시각은 그날에 선 줄에만 있다. 뒤로 옮긴 줄은 원래 정한 날을 말한다.
    const day = line.time ? line.dueOn : (line.movedFrom ?? line.dueOn);
    const made = fact(line.facts.madeOn);
    const talk = made === today ? "앞선 통화에서" : dayWord(made, today) && `${dayWord(made, today)} 통화에서`;
    return sentences(talk, atTime(day, line.time ?? fact(line.facts.dueTime), today), `${what} 했습니다.`);
  };
const callAgain = agreed("다시 통화하기로");
const callToMeet = agreed("통화하기로");

/** 이 서류·질문이 연결된 대표 정책 이름. 정책 줄이면 그 정책명, 공통 서류 줄이라도 추천 정책이 있으면 최우선 정책을 앞세운다. */
export function leadPolicySummary(line: DutyLine): { title: string; count: number; amount: string | null; closeOn: string | null } | null {
  const direct = nameOf(line);
  if (direct) return { title: direct, count: 1, amount: line.brief?.policy?.amount ?? null, closeOn: line.brief?.policy?.closeOn ?? line.applyEnd };
  const others = line.brief?.others ?? [];
  if (others.length === 0) return null;
  const top = others[0]!;
  return { title: top.name, count: others.length, amount: top.amount ?? null, closeOn: top.closeOn ?? null };
}

const lackTitle: Say = (line, today) => {
  if (owedOf(line) === today) return "부탁한 것을 받았는지 확인하기";
  const n = lackCount(line);
  const direct = nameOf(line);
  if (direct) return `${direct}, ${onlyCommon(line) ? "공통 서류" : "모자란 것"}${n > 0 ? ` ${n}가지` : ""} 받기`;
  const lead = leadPolicySummary(line);
  if (lead) {
    const scope = lead.count > 1 ? `${lead.title} 외 ${lead.count - 1}건` : lead.title;
    return `${scope} 준비 · 모자란 것${n > 0 ? ` ${n}가지` : ""}`;
  }
  return `${onlyCommon(line) ? "공통 서류" : "모자란 것"}${n > 0 ? ` ${n}가지` : ""} 받기`;
};
const LACK_NOTE: Record<string, Say> = {
  common_docs: () => "어느 지원을 신청해도 내는 서류라 미리 받아 둡니다.",
  materials_stale: () => "받아 둔 것이 오래되어 다시 필요합니다.",
  call_docs: ({ facts }, today) => (md(fact(facts.calledOn)) ? `${dayWord(fact(facts.calledOn), today)} 통화에서 받기로 했습니다.` : ""),
};
const lackWhy: Say = (line, today) => {
  const lacks = lackNames(line);
  const names = lacks.join(", ");
  // 문장 안에서는 둘을 「견적서와 설비 목록」으로 잇는다.
  const both = lacks.length === 2 ? `${lacks[0]}${josa(lacks[0]!, "과", "와")} ${lacks[1]}` : names;
  const owed = owedOf(line);
  const isOver = md(owed) !== "" && owed < today;
  const lead = !nameOf(line) ? leadPolicySummary(line) : null;
  const policyContext = lead
    ? (() => {
        const meta = [lead.amount, lead.closeOn && md(lead.closeOn) ? `${md(lead.closeOn)} 마감` : ""].filter(Boolean).join(", ");
        const named = `「${lead.title}」${meta ? `(${meta})` : ""}`;
        return lead.count > 1
          ? `${named} 등 신청 가능한 정책 ${lead.count}건 준비에 필요한 자료입니다.`
          : `${named} 신청 준비에 필요한 자료입니다.`;
      })()
    : "";
  const note = policyContext || (Object.hasOwn(LACK_NOTE, line.reason) ? LACK_NOTE[line.reason]!(line, today) : "");
  return sentences(
    isOver && `${dayWord(owed, today)}까지 받기로 한 ${both ? `${both}${josa(both, "이", "가")}` : "것이"} 아직 오지 않았습니다.`,
    owed === today && "오늘까지 받기로 했습니다.",
    !isOver && (names ? `받을 것은 ${names}입니다.` : "받을 것이 남았습니다."),
    !owed && note,
    line.kind === "basics" && !owed && !note && "맞는 정책을 찾는 데 필요합니다.",
    closing(line, today),
    docsDueWhy(line, today),
  );
};
const LACKS: Own = { name: "모자란 것 받기", main: "모두 받았어요", title: lackTitle, why: lackWhy };

const isClosed = (line: DutyLine, today: string): boolean => line.applyEnd !== null && line.applyEnd < today;
const applyTitle: Say = (line, today) => {
  if (isClosed(line, today)) return `${nameOf(line) && `${nameOf(line)}, `}신청했는지 확인하기`;
  return line.card === "docs" ? lackTitle(line, today) : sentences(nameOf(line), "신청하기");
};
const applyWhy: Say = (line, today) => {
  if (isClosed(line, today)) return `신청 마감이 ${md(line.applyEnd)}이었습니다. 신청했는지 확인하세요.`;
  if (line.card === "docs") return lackWhy(line, today);
  const all = line.facts.docsLeft === 0 ? count(line, "docsAll") : null;
  const decided = onDay(fact(line.facts.decidedOn), today);
  // 방금 다 받아 이어진 일이면 받은 수를 되풀이하지 않고, 이제 신청할 수 있다고 말한다.
  const ready = line.follows ? "모든 조건이 맞습니다." : `서류 ${all}개를 모두 받았습니다.`;
  return sentences(all ? ready : sentences(decided, "신청하기로 했습니다."), closing(line, today, "마감은"));
};

const isThinking = (line: DutyLine): boolean => md(fact(line.facts.answeredOn)) !== "";
const answerWhy: Say = (line, today) => {
  const { answeredOn, guidedOn } = line.facts;
  const policy = quoted(line) && eul(quoted(line));
  return isThinking(line)
    ? sentences(`${dayWord(fact(answeredOn), today)} 통화에서`, policy, "더 생각해 보겠다고 했습니다.", closing(line, today))
    : sentences(onDay(fact(guidedOn), today), policy, "안내했습니다. 신청할지 아직 듣지 못했습니다.", closing(line, today));
};

/** 정책 이름 없이 차례만 온 줄은 맞는 정책을 모두 센다. */
const guideWhy: Say = (line, today) => {
  const merged = line.follows ? "강사 의견까지 정리했습니다." : "";
  const found = count(line, "found");
  if (found === null) {
    const foundOn = fact(line.facts.foundOn);
    const said = foundOn === today ? "오늘 새로 맞는 정책을 찾았습니다." : sentences(onDay(foundOn, today), "찾은 맞는 정책입니다. 아직 안내하지 않았습니다.");
    return sentences(merged, said, closing(line, today));
  }
  const close = md(fact(line.facts.closesOn));
  if (!close) return sentences(merged, `맞는 정책이 ${found}건입니다.`);
  if (merged) return `${merged} 맞는 정책이 ${found}건이고 가장 빠른 마감이 ${close}입니다.`;
  const startOn = fact(line.facts.startOn);
  return `맞는 정책이 ${found}건입니다. 가장 빠른 마감이 ${close}${startOn && startOn <= today ? "이라 오늘 준비를 시작해야 합니다." : "입니다."}`;
};
const GUIDE: Own = {
  name: "맞는 정책 안내하기",
  main: CALLED,
  title: (line) => {
    if (line.bucketKey !== null && nameOf(line)) return `${nameOf(line)} 안내하기`;
    return line.facts.next ? "다음 정책 안내하기" : "맞는 정책 안내하기";
  },
  why: guideWhy,
};

const WORK_TITLE_MAX = 40;
const promiseTitle: Say = ({ reason, facts }) => {
  if (reason === "promised_care") return "안부 전화하기";
  if (reason !== "promised_work") return "약속한 전화 하기";
  const what = fact(facts.what);
  return what && what.length <= WORK_TITLE_MAX && !what.includes("\n") ? what : "하기로 한 일 하기";
};
const promiseWhy: Say = (line, today) => {
  const { reason, facts, customerKey } = line;
  const made = onDay(fact(facts.madeOn), today);
  const what = fact(facts.what).replace(/[.\s]+$/, "");
  if (reason === "promised_work") return sentences(made, promiseTitle(line, today) === fact(facts.what) || !what ? "하기로 한 일입니다." : `하기로 했습니다: ${what}.`);
  // 고객사와 이어지지 않은 약속은 날짜를 정한 적이 있는지 서버도 모른다.
  if (!customerKey) return sentences(made, what ? `한 약속입니다: ${what}.` : "다시 통화하기로 한 약속입니다.");
  if (reason !== "promised_care") return callAgain(line, today);
  const day = dayWord(fact(facts.madeOn), today);
  return sentences(day && `${day} 통화에서`, "지금은 인터뷰를 안 하기로 했습니다. 안부를 물을 날입니다.");
};

const reviewWhy: Say = (line, today) => {
  const { resultOn, appliedOn, fileOn } = line.facts;
  const day = fact(resultOn);
  if (line.reason === "result_day" && md(day)) {
    const head = sentences(nameOf(line), "발표일이");
    if (day === today) return `${head} 오늘입니다.`;
    if (day > today) return `${head} ${md(day)}입니다.`;
    const word = dayWord(day, today);
    return `${head} ${word}${josa(word, "이었", "였")}습니다. 아직 결과를 적지 않았습니다.`;
  }
  if (line.reason === "new_file") return sentences(onDay(fact(fileOn), today), "새 파일이 올라왔습니다. 심사 결과인지 확인하세요.");
  return sentences(onDay(fact(appliedOn), today), quoted(line) && eul(quoted(line)), "신청했습니다. 아직 결과를 적지 않았습니다.");
};

/** 선정된 뒤 지켜야 하는 것. 일하는 달수는 공고에 적혀 있을 때만 말한다. */
function promiseGoal(policy: PolicyBrief | null | undefined): string {
  if (!policy) return "";
  if (policy.pays === "loan") return "돈을 빌리고 갚는 약속을 은행과 문서로 적습니다.";
  if (policy.pays === "grant") return "협약(기관과 하는 약속)을 문서로 적은 뒤에 돈을 씁니다.";
  const months = stayMonths(policy.promiseText);
  return `뽑은 직원이 ${months && `${months} 동안 `}계속 일해야 지원금이 나옵니다.`;
}
/** 선정된 것을 알리고 나서 다시 올라온 줄이다. */
const isTold = ({ facts }: DutyLine): boolean => fact(facts.toldOn) !== "" || fact(facts.askedOn) !== "";
const contractTitle: Say = (line) => {
  const policy = line.brief?.policy;
  const step = policy ? policyStepLabel("promise", policy.pays) : "";
  if (isTold(line)) return `${step && `${step}, `}잘 되고 있는지 묻기`;
  return `${nameOf(line) && `${nameOf(line)}, `}${step || "선정된 것 알리기"}`;
};
const contractWhy: Say = (line, today) => {
  const day = fact(line.facts.selectedOn);
  const isNew = day === today && !isTold(line);
  return sentences(!isNew && onDay(day, today), isTold(line) && quoted(line) && `${quoted(line)}에`, "선정되었습니다.", promiseGoal(line.brief?.policy));
};

/** 돈이 들어오기로 한 날 — 「수출 바우처 4,000만 원이 오늘 들어올 예정입니다.」 */
function cashDayWhy(line: DutyLine, cashOn: string, today: string): string {
  const policy = line.brief?.policy;
  const amount = policy?.fee?.received ?? 0;
  const head = sentences(nameOf(line), `${amount > 0 ? won(amount) : cashWord(policy)}이`, onDay(cashOn, today));
  return cashOn < today ? `${head} 들어올 예정이었습니다. 아직 돈이 들어온 날이 적혀 있지 않습니다.` : `${head} 들어올 예정입니다.`;
}

const receivedWhy: Say = (line, today) => {
  const cashOn = fact(line.facts.cashOn);
  if (line.reason === "cash_day" && md(cashOn)) return cashDayWhy(line, cashOn, today);
  const { guaranteedOn, selectedOn } = line.facts;
  const signed = fact(guaranteedOn);
  const to = quoted(line);
  return sentences(
    onDay(signed || fact(selectedOn), today),
    signed ? to && `${to} 자금을` : to && `${to}에`,
    signed ? "약정했습니다." : "선정되었습니다.",
    "아직 돈이 들어온 날이 적혀 있지 않습니다.",
  );
};

const invoiceWhy: Say = (line, today) => {
  const policy = line.brief?.policy;
  const { received = null, rate = null } = policy?.fee ?? {};
  const cash = sentences(cashWord(policy), received !== null && received > 0 && won(received));
  return sentences(
    onDay(fact(line.facts.receivedOn), today),
    `${cash}이 들어왔습니다.`,
    rate !== null && rate > 0 && `계약서의 성공보수는 ${rate}%입니다.`,
    // 청구서를 만들어 두는 기능은 없다. 만들어 둔 것은 카톡 글뿐이다.
    "보낼 카톡 글은 아래에 있습니다. 청구서는 담당자가 붙여 보냅니다.",
  );
};

const paidWhy: Say = (line, today) => {
  const { claimedOn, receivedOn, partial } = line.facts;
  const to = quoted(line);
  if (line.reason === "settle_unpaid") {
    return sentences(onDay(fact(receivedOn), today), to, `${cashWord(line.brief?.policy)}이 들어왔는데 성공보수를 받았다는 기록이 없습니다.`);
  }
  if (partial === 1) return sentences(to, "성공보수 일부만 입금되었습니다. 남은 금액이 들어왔는지 확인해 주세요.");
  return sentences(onDay(fact(claimedOn), today), to, "성공보수를 청구했습니다. 아직 들어왔다는 기록이 없습니다.");
};

const lastTalk: Say = ({ facts }, today) => {
  const last = fact(facts.lastOn);
  return md(last) ? `마지막으로 이야기한 날은 ${last === today ? "오늘" : md(last)}입니다. 안부를 물을 차례입니다.` : "안부를 물을 차례입니다.";
};

const meetWhy: Say = (line, today) => {
  const left = count(line, "left");
  if (line.reason === "agreed_now") return "방금 통화에서 바로 인터뷰하기로 했습니다.";
  if (line.reason === "day_set") return callToMeet(line, today);
  if (line.reason === "blank_left") return left ? `기업상태표에 답 ${left}개가 비어 있습니다.` : "기업상태표에 빈칸이 있습니다.";
  if (line.reason !== "answers_asked") return assigned(line, today);
  return sentences(onDay(fact(line.facts.askedOn), today), left ? `부탁한 답 ${left}개가 남았습니다.` : "부탁한 답이 남았습니다.");
};

const KINDS: Record<string, Own> = {
  first_contact: {
    name: "첫 인사 전화 하기",
    main: CALLED,
    why: (line, today) =>
      sentences(
        ...(line.reason === "never_linked"
          ? [onDay(fact(line.facts.startedOn), today), "시작한 고객입니다. 아직 한 번도 이야기하지 못했습니다."]
          : [assigned(line, today), "아직 이야기하지 못했습니다."]),
        papersWhy(line),
      ),
  },
  interview: {
    name: "기업상태표 인터뷰 하기",
    main: "인터뷰 마쳤어요",
    title: ({ reason }) => (reason === "answers_asked" ? "못 들은 답 확인하기" : "기업상태표 인터뷰 하기"),
    why: (line, today) => sentences(meetWhy(line, today), papersWhy(line)),
  },
  ai_feedback: {
    name: "AI 피드백 받기",
    main: "확인했어요",
    why: (line, today) => {
      const { interviewedOn, filled, total } = line.facts;
      // 마친 날이 적혀 있지 않으면 지어내지 않고, 표가 찬 만큼을 말한다.
      if (!line.follows && interviewedOn === null && typeof filled === "number") return `기업상태표 ${total}칸 가운데 ${filled}칸이 채워져 있습니다.`;
      return sentences(line.follows ? "방금" : onDay(fact(interviewedOn), today), "기업상태표 인터뷰를 마쳤습니다.");
    },
  },
  coach_feedback: {
    name: "강사 피드백 받기",
    main: "강사에게 보내기",
    title: ({ reason }) => (reason === "coach_waiting" ? "강사 답 확인하기" : "강사 피드백 받기"),
    why: (line, today) =>
      line.reason === "coach_waiting"
        ? sentences(onDay(fact(line.facts.coachAskedOn), today), "강사에게 물었습니다. 아직 답이 없습니다.")
        : "AI 피드백을 확인했습니다. 이제 강사에게 물어볼 차례입니다.",
  },
  merge_feedback: {
    name: "강사 의견 보고 할 일 정하기",
    main: "고른 것을 할 일로 넣기",
    why: ({ brief }) => (brief?.feedback?.ai.state === "ready" ? "강사 피드백이 도착했습니다. AI 피드백과 함께 정리했습니다." : "강사 피드백이 도착했습니다."),
  },
  docs: LACKS,
  basics: LACKS,
  first_guide: GUIDE,
  guide: GUIDE,
  answer: {
    name: "신청할지 전화로 묻기",
    main: CALLED,
    title: (line) => (isThinking(line) ? "생각해 봤는지 전화하기" : "신청할지 전화로 묻기"),
    why: answerWhy,
  },
  apply: { name: "신청하기", main: "신청했어요", title: applyTitle, why: applyWhy },
  promise: { name: "약속한 전화 하기", main: CALLED, title: promiseTitle, why: promiseWhy },
  check_in: { name: "안부 전화하기", main: CALLED, why: lastTalk },
  next_chance: {
    name: "다음 정책 안내하기",
    main: CALLED,
    why: ({ reason }) =>
      reason === "finished"
        ? "계약이 끝난 고객입니다. 다시 도울 것이 있는지 볼 때입니다."
        : "진행하던 정책이 모두 끝났습니다. 다음 정책을 준비할 때입니다.",
  },
  review: { name: "심사 결과 확인하기", main: "결과 저장", why: reviewWhy },
  contract: { name: "선정된 것 알리기", main: "대표님께 알렸어요", title: contractTitle, why: contractWhy },
  received: {
    name: "지원금 입금 확인하기",
    main: "확인 결과 저장",
    title: (line) => `${cashWord(line.brief?.policy)}${line.movedFrom === null ? "이 들어왔는지" : " 입금"} 확인하기`,
    why: receivedWhy,
  },
  invoice: { name: "성공보수 청구하기", main: "청구 결과 저장", why: invoiceWhy },
  paid: { name: "성공보수 입금 확인하기", main: "확인 결과 저장", why: paidWhy },
};

// ---------------------------------------------------------------- 끊긴 고객 · 다시 거는 전화

const AGAIN = "다시 전화하기";
const quietDays = ({ silent, pill }: DutyLine): number | null => (silent && pill?.kind === "days" ? pill.days : null);

/** 왜 일정이 없는 고객으로 보나 — 이야기 없이 두 번 미뤘거나, 미룰 수 있는 날을 넘겼으면 그렇게 말한다. */
function noPlan({ facts }: DutyLine): string {
  if (typeof facts.delays !== "number") return "다음 일정도 없습니다.";
  return facts.delays > 1 ? `이야기하지 못한 채 ${facts.delays}번 미뤘습니다.` : `${DUTY_LIMITS.delayMaxDays}일이 넘어 더 미룰 수 없습니다.`;
}

/** 끊긴 고객의 줄에 붙이는 까닭. 끊긴 줄이 아니면 빈 글자다. */
export function quietSay(line: DutyLine): string {
  const days = quietDays(line);
  return days === null ? "" : `${days}일 동안 나눈 이야기가 없습니다. ${noPlan(line)}`;
}

/** 연락이 끊긴 고객의 첫 일. 지금 단계의 일이 그대로면 null. */
function quietWork(line: DutyLine): Pick<TodayWork, "title" | "why"> | null {
  const days = quietDays(line);
  if (days === null) return null;
  if (isMissed(line)) {
    const { missedCount = 0 } = line;
    const isDelayed = typeof line.facts.delays === "number";
    return {
      title: "다시 전화하고, 안 받으면 카톡 남기기",
      why: sentences(
        `전화를 ${missedCount > 0 ? `${missedCount}번 ` : ""}걸었지만 받지 않았습니다.`,
        `${days}일 동안 나눈 이야기가 없습니다.`,
        isDelayed && noPlan(line),
      ),
    };
  }
  if (line.kind === "first_contact" || line.brief?.interview?.greet) {
    return { title: "첫 인사 전화 하기", why: `배정되고 ${days}일 동안 한 번도 이야기하지 못했습니다. ${noPlan(line)}` };
  }
  if ((line.kind === "answer" && !isThinking(line)) || (line.kind === "check_in" && line.brief?.policy)) {
    return { title: "신청할지 전화로 묻기", why: `정책을 안내한 뒤 ${quietSay(line)}` };
  }
  return line.kind === "check_in" ? { title: "안부 전화하기", why: quietSay(line) } : null;
}

/** 고객이 다시 걸어 달라고 한 시각에 거는 전화. 약속 · 인터뷰 · 생각해 보는 정책은 자기 말이 따로 있다. */
const isCallback = (line: DutyLine): boolean => Boolean(line.time) && !["promise", "interview"].includes(line.kind) && !isThinking(line);

/** 전화를 안 받아 다시 거는 일. 그 뒤에 카톡으로 부탁한 것이 있으면 부탁한 것을 확인하는 일이다. */
const isRetry = (line: DutyLine): boolean =>
  line.contact !== null && line.kind !== "review" && isMissed(line) && (owedOf(line) === "" || fact(line.facts.missedOn) !== "");

/** 할 일 줄 하나의 이름 · 까닭 · 끝내기 단추. 새 화면 글이 따로 없는 종류면 null — 옛 글을 그대로 쓴다. */
export function todayWork(line: DutyLine, today: string): TodayWork | null {
  if (!Object.hasOwn(KINDS, line.kind)) return null;
  const { name, title = () => name, why } = KINDS[line.kind]!;
  // 이야기가 끊긴 고객의 인터뷰는 전화부터 한다. 마치는 단추도 통화를 적는 말이다.
  const main = line.brief && isMeetCall(line, line.brief) ? CALLED : KINDS[line.kind]!.main;
  const own = title(line, today);
  const stuck = line.reason === "stuck" ? fact(line.facts.stuckWhy).replace(/[.\s]+$/, "") : "";
  if (stuck) return { title: own, why: sentences(`막힘: ${stuck}.`, quietSay(line)), main };
  const quiet = quietWork(line);
  if (quiet) return { ...quiet, main };

  // 전화하기로 한 약속은 다시 거는 것이 곧 할 일이다.
  const task = own !== KINDS.promise!.name && `이번 전화로 할 일은 「${own}」입니다.`;
  if (isRetry(line)) {
    const day = onDay(fact(line.facts.missedOn), today);
    return { title: AGAIN, why: sentences(day, "전화했지만 받지 않았습니다.", task, quietSay(line)), main };
  }
  if (isCallback(line)) return { title: "약속한 전화 하기", why: sentences(callAgain(line, today), task, quietSay(line)), main };
  return { title: own, why: sentences(why(line, today), quietSay(line)), main };
}

/** 줄이 없는 일(끝낸 일 · 앞날의 일)의 이름. 새 화면 이름이 따로 없는 종류면 null. */
export const workName = (kind: string): string | null => (Object.hasOwn(KINDS, kind) ? KINDS[kind]!.name : null);
