// 대표 · 팀장이 읽는 「왜 멈췄나요」. 컨설턴트에게 시키는 말이 아니라 지금 무엇이 안 됐는지만 말한다.
import { isValidDate } from "../../../customer-outcome/judgment";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { BlockReason } from "../work-api";
import type { TodayLine } from "./today-line";
import { closesToday } from "./today-plan";
import type { TeamStop } from "./team-plan";
import { dayGap, isNeverLinked, isNewCustomer, pendingAsks, subject } from "./today-text";

type Say = (line: DutyLine, today: string) => string;

const isDay = (value: unknown): value is string => typeof value === "string" && isValidDate(value);

const NOT_ARRIVED: Say = (line) => {
  const { docs, words } = pendingAsks(line);
  if (docs.length > 1) return `${docs[0]} 등 서류 ${docs.length}장이 아직 안 왔어요`;
  if (docs.length === 1) return `${subject(docs[0])} 아직 안 왔어요`;
  if (words.length > 0) return `물어볼 것 ${words.length}가지의 답을 아직 못 들었어요`;
  return "서류가 아직 안 왔어요";
};
const NOT_TOLD: Say = () => "맞는 지원금을 찾았는데 아직 알려 드리지 않았어요";

const STOPPED: Readonly<Record<string, Say>> = {
  first_contact: (line) => {
    const again = line.reason === "not_answered";
    if (isNewCustomer(line)) return again ? "첫 전화를 안 받아서 아직 이야기를 못 했어요" : "새 고객에게 아직 첫 전화를 안 했어요";
    return again ? "전화를 안 받아서 통화한 기록이 아직 없어요" : "연락한 기록이 아직 한 번도 없어요";
  },
  promise: ({ reason }) => (reason === "promised_work" ? "고객에게 하기로 한 일이 아직 남아 있어요" : "다시 전화하기로 했는데 아직 안 했어요"),
  set_date: () => "다시 연락할 날을 아직 안 정했어요",
  interview: ({ reason }) => {
    if (reason === "not_answered") return "전화를 안 받아서 기업상태표 인터뷰를 아직 못 했어요";
    if (reason === "answers_asked") return "카톡으로 부탁한 답이 아직 남아 있어요";
    return reason === "blank_left" ? "기업상태표에 빈칸이 남아 있어요" : "기업상태표 인터뷰를 아직 안 했어요";
  },
  check_in: ({ facts }) => (typeof facts.days === "number" ? `${facts.days}일 동안 연락한 기록이 없어요` : "한 달 가까이 연락한 기록이 없어요"),
  answer: () => "알려 드린 지원금을 신청할지 아직 답을 못 들었어요",
  first_guide: NOT_TOLD,
  guide: NOT_TOLD,
  next_chance: () => "하던 일이 끝났는데 다음에 도울 일을 아직 안 물어봤어요",
  docs: NOT_ARRIVED,
  basics: NOT_ARRIVED,
  proof: ({ reason }) => (reason === "proof_amount" ? "승인 문서의 금액이 기록과 달라요" : "승인 문서를 다시 받아야 해요"),
  contract: () => "약정이 끝났는지 아직 확인하지 않았어요",
  apply: (line, today) => {
    if (closesToday(line, today)) return "오늘이 마감인데 아직 신청 전이에요";
    return line.reason === "apply_closed" ? "마감이 지났는데 신청했는지 적혀 있지 않아요" : "신청하기로 했는데 아직 신청 전이에요";
  },
  review: () => "결과가 나왔는지 아직 확인하지 않았어요",
  received: () => "지원금이 들어왔는지 아직 확인하지 않았어요",
  invoice: () => "성공보수 청구서를 아직 안 보냈어요",
  paid: ({ reason }) => (reason === "settle_unpaid" ? "성공보수가 들어왔는지 아직 확인하지 않았어요" : "청구서를 보냈는데 돈이 안 들어왔어요"),
};
export const STOP_KINDS: readonly string[] = Object.keys(STOPPED);

const BLOCKED: Readonly<Record<BlockReason, string>> = {
  wrong_number: "번호가 틀려서 맞는 번호를 물어봤어요",
  no_docs: "서류를 못 구해서 대신 낼 서류를 물어봤어요",
  more_docs: "서류가 더 필요해서 신청을 멈췄어요",
  ask_lead: "혼자 정하기 어려워서 물어봤어요",
};

export function stopWhy(line: DutyLine, today: string): string {
  const { blocked, missedCount = 0, reason } = line as TodayLine;
  // 남긴 말은 표가 따로 한 줄로 보여 준다.
  if (blocked) return Object.hasOwn(BLOCKED, blocked.reason) ? BLOCKED[blocked.reason] : BLOCKED.ask_lead;
  const why = Object.hasOwn(STOPPED, line.kind) ? STOPPED[line.kind](line, today) : "아직 끝나지 않은 일이에요";
  // 「첫 전화를 안 받았다」는 까닭이 이미 한 번을 말한다.
  return missedCount > (reason === "not_answered" ? 1 : 0) ? `${why}. 전화를 ${missedCount}번 안 받았어요` : why;
}

/** 까닭 아래에 적는 날수. 연락한 기록이 없는 고객은 언제 멈췄는지 몰라 맡거나 시작한 날부터 센다. 할 말이 없으면 빈 글. */
export function stopDays({ line, days }: Pick<TeamStop, "line" | "days">, today: string): string {
  if (isNeverLinked(line)) {
    const { assignedOn, startedOn } = line.facts;
    if (isDay(assignedOn)) return `맡은 지 ${dayGap(assignedOn, today)}일`;
    if (isDay(startedOn)) return `시작한 지 ${dayGap(startedOn, today)}일`;
  }
  return days > 0 ? `${days}일째 멈춤` : "";
}
