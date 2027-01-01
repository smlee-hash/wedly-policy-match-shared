// 할 일 줄의 값(`DutyLine`) → 화면 글. 고객사 · 담당 이름은 화면이 따로 보이므로 넣지 않고, 금액도 넣지 않는다.
// 정책 이름은 승인 시안의 까닭에 있는 두 자리(약정·보증 확인 · 자료 받기)에만 넣는다.
import { isValidDate } from "../../customer-outcome/judgment";
import { addDays } from "../../serve/policy-deadline/business-days";
import { DUTY_LIMITS } from "../../serve/policy-duty/limits";
import type { CustomerStage, DutyCard, DutyPill, DutySection } from "../../serve/policy-duty/today-types";
import { quietSay, todayWork, workName, type TodayWork } from "../../serve/policy-duty/today-work";
import type { DutyFactValue, DutyLine } from "../../serve/policy-work/duty";
import { particle } from "./duty/duty-form";

export { policyStepLabel } from "../../serve/policy-duty/today-work";

export interface DutyText {
  /** 할 일 이름 — 할 동작 하나. */
  title: string;
  /** 까닭 한 마디. */
  why: string;
  /** 주 단추 글. */
  main: string;
  /** 줄 왼쪽의 짧은 종류 이름. */
  doing: string;
}

type Why = (line: DutyLine, today?: string) => string;

/** 날짜 값이면 「12/18」, 아니면 빈 글자. */
const md = (value: DutyFactValue | undefined): string =>
  typeof value === "string" && isValidDate(value) ? `${Number(value.slice(5, 7))}/${Number(value.slice(8, 10))}` : "";
const said = (value: DutyFactValue | undefined): string => (typeof value === "string" ? value.trim() : "");

/** 날짜가 있으면 날짜를 넣은 문장, 없으면 날짜 없는 문장. */
const dated =
  (pick: (line: DutyLine) => DutyFactValue | undefined, withDate: (day: string) => string, without: string): Why =>
  (line) => {
    const day = md(pick(line));
    return day ? withDate(day) : without;
  };
const fact = (key: string) => (line: DutyLine) => line.facts[key];
const applyEnd = (line: DutyLine) => line.applyEnd;
const plain =
  (text: string): Why =>
  () =>
    text;

/** 오늘 생긴 줄이라는 말은 서버가 그 날을 줄 때만 쓴다. 기한으로 짐작하면 시작일이 빈 고객이 날마다 「오늘」이 된다. */
const startedToday =
  (key: string, text: string, other: string): Why =>
  (line, today) =>
    today !== undefined && line.facts[key] === today ? text : other;

const policyName = (line: DutyLine): string => line.policyTitle?.trim() || said(line.facts.policy);

const promisedContact: Why = (line, today) => {
  // 고객사와 이어지지 않은 약속은 날짜를 정한 적이 있는지 서버도 모른다. 약속한 날과 내용만 적는다.
  if (!line.customerKey) {
    const made = md(line.facts.madeOn);
    const what = said(line.facts.what);
    return `${made ? `${made}에 한 약속` : "다시 연락하기로 한 약속"}입니다${what && `: ${what}`}`;
  }
  // 뒤로 밀었거나 지난 약속은 「이날」이 가리킬 날이 없어 원래 날짜를 쓴다.
  const day = line.movedFrom ?? line.dueOn;
  const date = line.movedFrom !== null || (today !== undefined && day < today) ? md(day) : "";
  const time = said(line.facts.dueTime);
  const { madeOn, firstOn } = line.facts;
  const from = typeof firstOn === "string" && madeOn === firstOn ? "첫 연락에서 " : "";
  return from + (date ? `${date}${time && ` ${time}`}에 다시 연락하기로 했습니다` : `이날${time && ` ${time}에`} 다시 연락하기로 했습니다`);
};

/** 고객과 정한 날. 지났거나 옮긴 약속은 「이날」이 가리킬 날이 없어 원래 날짜를 쓴다. */
const interviewDay: Why = (line, today) => {
  const day = line.movedFrom ?? line.dueOn;
  const time = said(line.facts.dueTime) || line.time || "";
  const past = line.movedFrom !== null || (today !== undefined && day < today) ? md(day) : "";
  return `${past || "이날"}${time && ` ${time}`}에 인터뷰하기로 했습니다`;
};
/** 새로 맡은 날과 처음 들어온 날이 모두 오늘이면 해피콜이 막 끝난 고객이다. */
const newlyMine: Why = (line, today) => {
  const { startedOn, assignedOn } = line.facts;
  const day = md(assignedOn ?? startedOn);
  if (today !== undefined && startedOn === today) return "오늘 해피콜이 끝나고 내 고객으로 배정되었습니다";
  if (today !== undefined && assignedOn === today) return "오늘 내 고객으로 배정되었습니다";
  return day ? `${day}에 내 고객으로 배정되었습니다` : "내 고객으로 배정되었습니다";
};
/** 기업상태표에 남은 답의 수를 알면 함께 말한다. */
const left =
  (withCount: (count: string) => string, without: string): Why =>
  (line) => {
    const { left: count } = line.facts;
    return typeof count === "number" && count > 0 ? withCount(`${count}개`) : without;
  };
const interviewed: Why = (line, today) => {
  const { interviewedOn, filled, total } = line.facts;
  if (interviewedOn === null && typeof filled === "number") return `기업상태표 ${total}칸 가운데 ${filled}칸이 채워져 있습니다`;
  if (today !== undefined && interviewedOn === today) return "오늘 기업상태표 인터뷰를 마쳤습니다";
  const day = md(interviewedOn);
  return `${day && `${day}에 `}기업상태표 인터뷰를 마쳤습니다`;
};

const promisedWork: Why = (line) => {
  const day = md(line.facts.madeOn);
  const what = said(line.facts.what);
  const head = day ? `${day}에 하기로 한 일` : "하기로 한 일";
  return what ? `${head}입니다: ${what}` : `${head}이 있습니다`;
};

const noPromiseDate: Why = (line) => {
  const { promises = [] } = line;
  if (promises.length > 1) {
    const list = promises.map(({ madeOn, what }) => `${md(madeOn)} ${what.trim() ? `「${what.trim()}」` : "약속"}`);
    return `약속 ${promises.length}가지에 정한 날짜가 없습니다: ${list.join(", ")}`;
  }
  const day = md(line.facts.madeOn);
  const what = said(line.facts.what);
  const on = day ? `${day}에 ` : "";
  return what ? `${on}「${what}」라고 했습니다. 정한 날짜가 없습니다` : `${on}약속했는데 정한 날짜가 없습니다`;
};

/** 안부 연락의 승인 글. */
const quiet = dated(fact("lastOn"), (d) => `마지막 연락이 ${d}입니다. 한 달 가까이 연락이 없었습니다`, "한 달 가까이 연락이 없었습니다");
/** 7일 · 14일 만에 먼저 뜨는 줄까지 「한 달」이라고 하면 사실과 다르다. */
const silent: Why = (line, today) => {
  const { days } = line.facts;
  if (typeof days !== "number" || days >= 21) return quiet(line, today);
  const day = md(line.facts.lastOn);
  return `${day ? `마지막 연락이 ${day}입니다. ` : ""}${days}일 이상 연락이 없었습니다`;
};

const materialsClosing = dated(
  (line) => line.facts.closesOn ?? line.applyEnd,
  (d) => `접수 마감이 ${d}이라 이 자료가 먼저 필요합니다`,
  "접수 마감이 가까워 이 자료가 먼저 필요합니다",
);
const materialsStale = plain("받아 둔 자료가 오래돼 다시 필요합니다");
const callDocs = dated(fact("calledOn"), (d) => `${d} 통화에서 받기로 한 자료입니다`, "통화에서 받기로 한 자료입니다");

const reviewWait: Why = (line, today) => {
  const { appliedOn } = line.facts;
  const late =
    today !== undefined && typeof appliedOn === "string" && isValidDate(appliedOn) && today >= addDays(appliedOn, DUTY_LIMITS.resultDays);
  return late ? "신청한 지 2주가 됐습니다. 결과를 확인해 주세요" : "심사 결과를 기다립니다";
};

const selected: Why = (line) => {
  const name = policyName(line);
  const day = md(line.facts.selectedOn);
  if (name) return `「${name}」에 ${day && `${day} `}선정됐습니다`;
  return day ? `${day}에 선정됐습니다` : "선정됐습니다";
};

/** 약정이 없는 정책은 선정된 것을 알리면 끝난다. */
const selectedTell: Why = (line) => {
  const name = policyName(line);
  const day = md(line.facts.selectedOn);
  return `${day && `${day}에 `}${name && `「${name}」에 `}선정됐습니다. 아직 대표님께 알리지 않았습니다`;
};
const resultCome: Why = (line, today) => {
  const day = md(line.facts.resultOn);
  if (!day) return "심사 결과가 나오는 날입니다";
  return line.facts.resultOn === today ? "오늘 심사 결과가 나옵니다" : `심사 결과가 나오는 날은 ${day}입니다`;
};

/** 돈이 들어오기로 한 날 — 담당자가 적은 날이다. */
const cashCome: Why = (line, today) => {
  const day = md(line.facts.cashOn);
  if (!day) return "돈이 들어오기로 한 날입니다";
  return line.facts.cashOn === today ? "오늘 돈이 들어오기로 했습니다" : `돈이 들어오기로 한 날은 ${day}입니다`;
};

const docsMissing: Why = (line) => {
  const name = policyName(line);
  return name ? `이 자료를 받으면 「${name}」${particle(name)} 신청할 수 있는지 정해집니다` : "이 자료를 받으면 신청할 수 있는지 정해집니다";
};

const NOT_ANSWERED = "고객이 전화를 안 받았습니다";
const CALL_AGAIN = { title: "다시 전화하기" };
const missedCall = dated(fact("missedOn"), (d) => `${d}에 전화했지만 받지 않았습니다`, NOT_ANSWERED);
const THINKING = "고객이 생각해 본다고 했습니다";
const NOT_GUIDED = "아직 안내하지 않았습니다";
const TURN = "안내할 차례가 됐습니다";
const GUIDE: Record<string, Why> = {
  guide_due: plain(NOT_GUIDED),
  // 승인 글에는 마감 날짜가 없다.
  guide_closing: plain(NOT_GUIDED),
  turn: plain(TURN),
  asked_later: plain("다시 연락하기로 한 정책입니다. 아직 안내하지 않았습니다"),
  not_answered: plain(NOT_ANSWERED),
};
const FIRST_NOT_GUIDED = plain("맞는 정책이 정해졌습니다. 아직 안내하지 않았습니다");
/** 첫 안내는 승인 글이 따로 있어 「새로 맞는 정책」 글을 쓰지 않는다. */
const foundToday = (other: string): Why => startedToday("foundOn", "새로 맞는 정책을 찾았습니다", other);
const NEXT_GUIDE: Record<string, Why> = { ...GUIDE, guide_due: foundToday(NOT_GUIDED), guide_closing: foundToday(NOT_GUIDED), turn: foundToday(TURN) };

const CLOSED_NEXT = "신청했으면 접수 기록을, 못 했으면 「신청 안 함」을 남기세요";
const beforeClose = dated(applyEnd, (d) => `접수 마감이 ${d}입니다. 아직 신청하지 않았습니다`, "접수 마감 전에 신청해야 합니다");
const openEnded = dated(fact("decidedOn"), (d) => `${d}에 신청하기로 했습니다. 아직 신청하지 않았습니다`, "신청하기로 했습니다. 아직 신청하지 않았습니다");

/** 남은 서류 수를 읽었으면 그것부터 말한다. 못 읽었으면(null) 단계의 까닭이다. */
const docsFirst =
  (then: Why): Why =>
  (line, today) => {
    const left = line.facts.docsLeft;
    if (typeof left !== "number") return then(line, today);
    return left > 0 ? `서류 ${left}개가 남았습니다` : "서류가 다 모였습니다. 신청할 차례입니다";
  };

const RESULT_WORD: Record<string, string> = { approved: "선정", rejected: "탈락", dropped: "포기" };
const resultDay = dated(fact("closedOn"), (d) => `${d}에 결과가 나왔습니다. 돌아보기가 비어 있습니다`, "결과가 나왔는데 돌아보기가 비어 있습니다");
const notReviewed: Why = (line, today) => {
  const result = said(line.facts.result);
  return Object.hasOwn(RESULT_WORD, result) ? `${RESULT_WORD[result]} 뒤 돌아보기가 비어 있습니다` : resultDay(line, today);
};

interface KindText {
  title: string;
  doing: string;
  main: string;
  /** 까닭 코드마다 하나. 첫 줄은 모르는 코드에도 쓴다. */
  why: Record<string, Why>;
  /** 까닭에 따라 할 동작이 달라지는 일의 이름과 단추. */
  byReason?: Record<string, Partial<Pick<DutyText, "title" | "main">>>;
}

const KINDS: Record<string, KindText> = {
  owner: {
    title: "담당 정하기",
    doing: "담당",
    main: "담당 정하기",
    why: {
      no_owner: startedToday("startedOn", "오늘 새로 들어왔습니다. 맡은 사람이 없습니다", "맡은 사람이 없습니다"),
      no_account: plain("담당자의 계정이 없습니다"),
      no_reviewer: plain("안에서 확인할 담당이 없습니다"),
    },
  },
  first_contact: {
    title: "첫 연락 하기",
    doing: "첫 연락",
    main: "저장하고 기본 자료로",
    why: {
      newly_assigned: startedToday("assignedOn", "오늘 담당이 됐습니다. 아직 연락하지 않았습니다", "새로 맡은 고객입니다. 아직 연락하지 않았습니다"),
      never_linked: dated(fact("startedOn"), (d) => `${d}에 시작했는데 연결된 연락이 없습니다`, "연결된 연락이 한 번도 없습니다"),
      not_answered: dated(fact("missedOn"), (d) => `${d}에 전화를 받지 않았습니다. 다시 걸어 주세요`, "전화를 받지 않았습니다. 다시 걸어 주세요"),
    },
  },
  basics: {
    title: "기본 자료 받기",
    doing: "기본 자료",
    main: "저장하고 그날 다시 보기",
    why: {
      common_docs: plain("어느 지원을 신청해도 내는 서류입니다. 일을 시작할 때 미리 받아 두세요"),
      materials_missing: plain("맞는 정책을 정하려면 이 자료가 필요합니다"),
      materials_closing: materialsClosing,
      materials_stale: materialsStale,
      call_docs: callDocs,
    },
  },
  first_guide: {
    title: "첫 정책 안내 하기",
    doing: "첫 안내",
    main: "안내한 것으로 저장",
    why: { ...GUIDE, guide_due: FIRST_NOT_GUIDED, guide_closing: FIRST_NOT_GUIDED },
  },
  interview: {
    title: "기업상태표 인터뷰 하기",
    doing: "인터뷰",
    main: "인터뷰 마쳤어요",
    why: {
      assigned: newlyMine,
      agreed_now: plain("방금 통화에서 바로 인터뷰하기로 했습니다"),
      day_set: interviewDay,
      blank_left: left((count) => `기업상태표에 답이 ${count} 비어 있습니다`, "기업상태표에 빈칸이 있습니다"),
      answers_asked: left((count) => `카톡으로 부탁한 답이 ${count} 남았습니다`, "카톡으로 부탁한 답이 남았습니다"),
      not_answered: missedCall,
    },
    byReason: { answers_asked: { title: "못 들은 답 확인하기" } },
  },
  ai_feedback: { title: "AI 피드백 받기", doing: "AI 피드백", main: "확인했어요", why: { interviewed } },
  coach_feedback: {
    title: "강사 피드백 받기",
    doing: "강사 피드백",
    main: "강사에게 보내기",
    why: {
      ai_checked: plain("AI 피드백을 확인했습니다. 이제 강사에게 물어볼 차례입니다"),
      coach_waiting: dated(fact("coachAskedOn"), (d) => `${d}에 강사에게 물었습니다. 아직 답이 없습니다`, "강사에게 물었습니다. 아직 답이 없습니다"),
    },
    byReason: { coach_waiting: { title: "강사 답 확인하기", main: "확인했어요" } },
  },
  merge_feedback: {
    title: "강사 의견 보고 할 일 정하기",
    doing: "의견 정리",
    main: "고른 것을 할 일로 넣기",
    why: {
      coach_answered: ({ brief }) => (brief?.feedback?.ai.state === "ready" ? "강사 피드백이 도착했습니다. AI 피드백과 함께 정리했습니다" : "강사 피드백이 도착했습니다"),
    },
  },
  apply: {
    title: "신청하기",
    doing: "신청",
    main: "신청 저장하기",
    why: {
      apply_before_close: docsFirst(beforeClose),
      apply_open_ended: docsFirst(openEnded),
      apply_closed: dated(applyEnd, (d) => `${d}에 접수가 마감됐습니다. ${CLOSED_NEXT}`, `접수 마감이 지났습니다. ${CLOSED_NEXT}`),
      asked_later: docsFirst(
        dated(applyEnd, (d) => `다시 연락하기로 한 건입니다. 접수 마감은 ${d}입니다`, "다시 연락하기로 한 건입니다. 아직 신청하지 않았습니다"),
      ),
      not_answered: docsFirst((line, today) => (line.applyEnd ? beforeClose : openEnded)(line, today)),
    },
  },
  answer: {
    title: "답 받기",
    doing: "고객 답",
    main: "답 저장하기",
    why: {
      no_answer: plain("안내했고 고객 답을 못 들었습니다"),
      thinking: plain(THINKING),
      // 「생각해 본다」에 다시 볼 날을 정한 건은 `asked_later` 에 답을 들은 날이 실려 온다.
      asked_later: (line) => (md(line.facts.answeredOn) ? THINKING : "다시 연락하기로 한 건입니다. 아직 답이 없습니다"),
      not_answered: plain(NOT_ANSWERED),
    },
  },
  guide: { title: "안내하기", doing: "안내", main: "안내 저장하기", why: NEXT_GUIDE },
  promise: {
    title: "약속한 연락 하기",
    doing: "약속",
    main: "저장하기",
    why: {
      promised_contact: promisedContact,
      promised_work: promisedWork,
      promised_care: dated(fact("madeOn"), (d) => `${d} 통화에서 지금은 안 하기로 했습니다. 안부를 물을 날입니다`, "지금은 안 하기로 했습니다. 안부를 물을 날입니다"),
    },
    byReason: { promised_care: { title: "안부 전화하기" } },
  },
  set_date: { title: "연락일 정하기", doing: "연락일", main: "저장하고 그날 다시 보기", why: { no_date: noPromiseDate } },
  check_in: {
    title: "안부 연락 하기",
    doing: "안부",
    main: "저장하고 그날 다시 보기",
    why: {
      long_time: quiet,
      silent,
    },
  },
  review: {
    title: "심사 결과 확인",
    doing: "심사 결과",
    main: "결과 저장하기",
    // 미루거나 전화를 못 받은 건도 지금 단계의 까닭을 말한다(돌아보기도 같다).
    why: { applied_waiting: reviewWait, result_day: resultCome, new_file: plain("새 파일이 올라왔습니다. 결과를 확인해 주세요"), asked_later: reviewWait, not_answered: reviewWait },
  },
  contract: {
    title: "약정·보증 확인",
    doing: "약정·보증",
    main: "저장하고 수령 확인으로",
    why: { selected_waiting: selected, selected_tell: selectedTell, not_answered: missedCall },
    byReason: { selected_tell: { title: "선정된 것 알리기", main: "알린 것으로 저장" }, not_answered: CALL_AGAIN },
  },
  received: {
    title: "수령 확인",
    doing: "수령",
    main: "저장하고 성공보수 청구로",
    why: {
      guaranteed_waiting: dated(
        fact("guaranteedOn"),
        (d) => `${d}에 약정했습니다. 자금이 들어왔는지 확인합니다`,
        "약정했습니다. 자금이 들어왔는지 확인합니다",
      ),
      selected_waiting: dated(
        fact("selectedOn"),
        (d) => `${d}에 선정됐습니다. 자금이 들어왔는지 확인합니다`,
        "선정됐습니다. 자금이 들어왔는지 확인합니다",
      ),
      cash_day: cashCome,
      not_answered: missedCall,
    },
    byReason: { not_answered: CALL_AGAIN },
  },
  invoice: {
    title: "성공보수 청구",
    doing: "청구",
    main: "저장하고 입금 확인으로",
    why: {
      not_claimed: dated(fact("receivedOn"), (d) => `${d}에 자금이 들어왔습니다`, "자금이 들어왔습니다"),
      not_answered: missedCall,
    },
    byReason: { not_answered: CALL_AGAIN },
  },
  paid: {
    title: "입금 확인",
    doing: "입금",
    main: "입금된 것으로 저장",
    why: {
      not_paid: (line, today) =>
        line.facts.partial === 1
          ? "일부만 입금되었습니다. 남은 금액을 확인해 주세요"
          : dated(fact("claimedOn"), (d) => `${d}에 성공보수를 청구했습니다`, "성공보수를 청구했습니다")(line, today),
      settle_unpaid: dated(
        fact("receivedOn"),
        (d) => `성공보수가 들어왔는지 먼저 확인하세요. ${d}에 자금이 들어왔는데 성공보수를 받았다는 확인이 없습니다`,
        "성공보수가 들어왔는지 먼저 확인하세요. 성공보수를 받았다는 확인이 없습니다",
      ),
      not_answered: missedCall,
    },
    byReason: { not_answered: CALL_AGAIN },
  },
  docs: {
    title: "자료 받기",
    doing: "자료",
    main: "저장하고 그날 다시 보기",
    why: {
      materials_missing: docsMissing,
      materials_closing: materialsClosing,
      materials_stale: materialsStale,
      call_docs: callDocs,
    },
  },
  fill: {
    title: "날짜·단계 채우기",
    doing: "날짜·단계",
    main: "기록 채우기",
    why: {
      no_date: dated(fact("changedOn"), (d) => `${d}에 고친 기록에 날짜가 비어 있습니다`, "기록에 날짜가 비어 있습니다"),
      no_stage: dated(fact("changedOn"), (d) => `${d}에 고친 기록에 단계가 비어 있습니다`, "기록에 단계가 비어 있습니다"),
    },
  },
  deal: { title: "계약 정보 채우기", doing: "계약 정보", main: "계약 정보 적으러 가기", why: { no_contract_basis: plain("계약일이나 계약서 기록이 없습니다") } },
  plan: {
    title: "계획 확정",
    doing: "계획",
    main: "계획 확정하러 가기",
    why: { plan_open: dated(fact("madeOn"), (d) => `${d}에 만든 계획이 아직 확정되지 않았습니다`, "계획이 아직 확정되지 않았습니다") },
  },
  link: {
    title: "신청 기록 맞추기",
    doing: "기록 맞춤",
    main: "기록 연결하기",
    why: { record_elsewhere: plain("다른 화면에 신청 기록이 있습니다. 맞는지 봐 주세요") },
  },
  proof: {
    title: "승인 문서 맞추기",
    doing: "승인 문서",
    main: "승인 문서 올리러 가기",
    why: {
      proof_redo: dated(
        fact("readOn"),
        (d) => `${d}에 읽은 승인 문서가 기록과 맞지 않습니다. 문서를 다시 받아야 합니다`,
        "승인 문서가 기록과 맞지 않습니다. 문서를 다시 받아야 합니다",
      ),
      proof_amount: dated(fact("readOn"), (d) => `${d}에 읽은 승인 문서의 금액이 기록과 다릅니다`, "승인 문서의 금액이 기록과 다릅니다"),
    },
  },
  look_back: {
    title: "돌아보기 남기기",
    doing: "돌아보기",
    main: "돌아보기 저장하기",
    why: { not_reviewed: notReviewed, asked_later: notReviewed, not_answered: notReviewed },
  },
  call_note: {
    title: "통화 내용 적기",
    doing: "통화 내용",
    main: "내용 저장하기",
    why: {
      no_text: dated(fact("calledOn"), (d) => `${d} 통화에 내용이 없습니다`, "통화에 내용이 없습니다"),
      read_failed: dated(fact("calledOn"), (d) => `${d} 통화 내용을 읽지 못했습니다`, "통화 내용을 읽지 못했습니다"),
      no_customer: dated(fact("calledOn"), (d) => `${d} 통화가 어느 고객의 것인지 알 수 없습니다`, "어느 고객의 통화인지 알 수 없습니다"),
    },
  },
  next_chance: {
    title: "다시 신청할 날 보기",
    doing: "다시 신청",
    main: "다시 볼 날 정하기",
    why: {
      finished: plain("계약이 끝난 고객입니다. 다시 도울 것이 있는지 볼 때입니다"),
      all_closed: plain("진행하던 정책이 모두 끝났습니다. 다음 기회를 볼 때입니다"),
    },
  },
};

/** 종류만으로 정해지는 글. 끝난 줄에는 까닭이 없어 이것만 쓴다. */
export function dutyNames(kind: string): Omit<DutyText, "why"> {
  if (!Object.hasOwn(KINDS, kind)) return { title: "할 일", main: "저장하기", doing: "할 일" };
  const { title, doing, main } = KINDS[kind]!;
  return { title, main, doing };
}

/** 종류가 따로 글을 가진 까닭 코드. 시험이 할 일 규칙의 까닭과 빠짐없이 맞는지 본다. */
export const dutyWhyCodes = (kind: string): string[] => (Object.hasOwn(KINDS, kind) ? Object.keys(KINDS[kind]!.why) : []);

/** `today` 를 주면 날짜가 지나며 바뀌는 까닭까지 말한다. */
export function dutyText(line: DutyLine, today?: string): DutyText {
  if (!Object.hasOwn(KINDS, line.kind)) return { ...dutyNames(line.kind), why: "" };
  const { why, byReason = {} } = KINDS[line.kind]!;
  const names = { ...dutyNames(line.kind), ...(Object.hasOwn(byReason, line.reason) && byReason[line.reason]) };
  // 막힌 일은 어느 단계든 막힌 까닭이 먼저다.
  const stuck = line.reason === "stuck" ? said(line.facts.stuckWhy) : "";
  if (stuck) return { ...names, why: `막힘: ${stuck}` };
  const say = Object.hasOwn(why, line.reason) ? why[line.reason]! : Object.values(why)[0]!;
  return { ...names, why: say(line, today) };
}

/** 새 「오늘 할 일」 화면의 일 이름 · 까닭 · 끝내기 단추. 까닭은 마침표까지 든 문장이다. */
export function todayText(line: DutyLine, today: string): TodayWork {
  const own = todayWork(line, today);
  if (own) return own;
  const { title, why, main } = dutyText(line, today);
  return { title, main, why: [why && `${why}.`, quietSay(line)].filter(Boolean).join(" ") };
}

/** 줄이 없는 일(끝낸 일 · 앞날의 일)의 새 화면 이름. */
export const todayName = (kind: string): string => workName(kind) ?? dutyNames(kind).title;

export const CARD_LABEL: Record<DutyCard, string> = {
  quiet: "연락 끊긴 고객",
  meet: "인터뷰·피드백",
  talk: "고객 연락",
  docs: "서류 받기",
  apply: "정책 신청",
  money: "심사·입금",
};

export const SECTION_LABEL: Record<DutySection, string> = { first: "가장 먼저", quiet: "연락 끊긴 고객", today: "오늘 안에" };

export const CUSTOMER_STAGE_LABEL: Record<CustomerStage, string> = {
  assigned: "담당 배정",
  interview: "기업상태표 인터뷰",
  feedback: "AI·강사 피드백",
  guide: "정책 안내",
  docs: "서류·신청",
  review: "심사",
  paid: "입금·성공보수",
};

/** 줄 오른쪽 꼬리표의 글. */
export function pillText(pill: DutyPill): string {
  switch (pill.kind) {
    case "time":
      return `${pill.at} 약속`;
    case "late":
      return `${pill.days}일 늦음`;
    case "left":
      return `${pill.days}일 남음`;
    case "today":
      return "오늘";
    case "result":
      return "오늘 발표";
    case "next":
      return "이어서";
    case "opinion":
      return "의견 도착";
    case "made":
      return "새로 만듦";
    case "added":
      return "새로 생김";
    case "new":
      return "새 고객";
    case "days":
      return `${pill.days}일째 이야기 없음`;
  }
}
