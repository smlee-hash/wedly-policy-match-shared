/** 「인터뷰 · 피드백」 묶음 — 기업상태표 인터뷰 → AI 피드백 → 강사 피드백 → 의견 정리. 앱이 자료를 꽂은 때만 나온다. */
import { addBusinessDays } from "../../policy-deadline/business-days";
import { kstDateKey } from "../../policy-deadline/kst";
import type { CustomerFacts, DutyClock, FactPart, InterviewFact, MarkFact, PromiseFact, Ready } from "../facts";
import { DUTY_LIMITS } from "../limits";
import { quietOf } from "../silent";
import type { DutyOutcomeId } from "../today-types";
import type { DutyFactValue } from "../types";
import { assignedDue, awaited, defineKind, doneMark, FIRST_CONTACT_MARK, firstContactOn, INTERVIEW_MARK, kstOn, mayWait, newest, ownerGap, redated, type DutyDraft } from "./define";

const MET_PARTS = ["contacts", "interview", "journeys", "outcomes"] as const satisfies readonly FactPart[];
type Met = Ready<(typeof MET_PARTS)[number]>;

/** 인터뷰 자료를 읽은 고객인가. 앱이 꽂지 않았거나 못 읽었으면 「첫 연락 하기」가 대신한다. */
export const readsInterview = (facts: CustomerFacts): facts is Met =>
  MET_PARTS.every((part) => facts[part] !== null && facts[part] !== undefined);

/**
 * 성공보수를 청구해 뒀거나 받은 고객인가. 성과 줄이 없어도 돈 기록이 있으면 이미 일을 마친 적이 있는 고객이다.
 * 지금 계약보다 먼저 청구했거나 받은 돈은 옛 계약의 것이라 세지 않는다. 언제 청구했는지 모르는 돈도 옛 계약의 것일 수 있어 세지 않는다.
 */
export function hasEarned({ customer, claims, contract }: CustomerFacts): boolean {
  const isCurrent = (day: string | null): boolean => customer.contractOn === null || (day !== null && day >= customer.contractOn);
  if (claims?.some((one) => one.paidOn === null && isCurrent(one.undated ? null : one.since))) return true;
  const paidOn = contract?.paidBeforeOn ?? null;
  return paidOn !== null && isCurrent(paidOn);
}

/** 정책을 안내했거나 신청했거나 성공보수가 오간 고객은 인터뷰 단계를 지났다. */
const isPast = (facts: Met): boolean =>
  facts.journeys.some((row) => row.guidedAt !== null) || facts.outcomes.length > 0 || hasEarned(facts);

/** 아직 못 들은 빈칸 수 — 기업상태표에 적힌 칸(`filled`)과 「들었다」 표시(`heard`)를 모두 뺀다. */
function unheardCount({ filled, total, asks, heard }: InterviewFact): number {
  const uniqueHeard = heard ? new Set(asks.length > 0 ? heard.filter((k) => asks.some((a) => a.key === k)) : heard).size : 0;
  return Math.max(0, total - filled - uniqueHeard);
}

/** 인터뷰를 할지 고객이 답한 결과. */
const MEET_ANSWERS: readonly (DutyOutcomeId | undefined)[] = ["interview_now", "interview_later", "interview_no"];

/** 이 화면에서 인터뷰를 시작한 고객인가. 이때는 표가 많이 찼어도 끝냈다고 적을 때까지 하는 중이다. */
const isAsking = ({ interview: { heard }, marks }: Met): boolean =>
  (heard?.length ?? 0) > 0 || (marks ?? []).some(({ key, outcome }) => key === INTERVIEW_MARK || (key === FIRST_CONTACT_MARK && MEET_ANSWERS.includes(outcome)));

/** 끝난 인터뷰. `known` 이 false 면 마친 날이 적혀 있지 않아 `on` 은 이야기한 날로 대신한 것이다. */
interface InterviewEnd {
  on: string;
  known: boolean;
}

/**
 * 끝낸 인터뷰. 아직이면 null.
 * 마쳤다고 적은 날이 먼저다. 적지 않고 다음으로 넘어간 고객이 많아, 강사가 이미 답했거나 이야기한 고객의 표가 절반 넘게 찼으면 끝난 것으로 본다.
 */
function interviewEnd(facts: Met): InterviewEnd | null {
  const { filled, total, doneOn } = facts.interview;
  const mark = doneMark(facts.marks, "interview");
  // 「지금 인터뷰하기로 함」은 이제 묻기 시작한다는 표시다. 「인터뷰 마쳤어요」를 눌러야 끝난다.
  const wrote = doneOn ?? (mark?.outcome === "interview_now" ? null : (mark?.on ?? null));
  if (wrote !== null) return { on: wrote, known: true };
  const { talked } = quietOf(facts);
  const metOn = firstContactOn(facts) ?? talked;
  const coach = facts.feedback?.coach;
  if (coach?.state === "answered") {
    const on = coach.answeredOn ?? metOn ?? kstOn(facts.customer.assignedAt) ?? facts.customer.startedOn;
    if (on !== null) return { on, known: false };
  }
  if (metOn === null || total <= 0) return null;
  // 우리가 보낸 글만 있으면 이야기한 것이 아니다.
  const isMostlyFilled = talked !== null && !isAsking(facts) && filled >= total * ENOUGH;
  return filled >= total || isMostlyFilled ? { on: metOn, known: false } : null;
}

/** 기업상태표가 이만큼 찼으면 인터뷰를 한 것이다. */
const ENOUGH = 0.5;

/** 인터뷰를 마친 날. 적힌 날이 없으면 이야기한 날이다. */
export const interviewedOn = (facts: Met): string | null => interviewEnd(facts)?.on ?? null;

/** 고객이 「지금은 안 하기로 함」이라 했나. 그 뒤로 다시 이야기했으면 지난 답이다. */
export function refused(facts: Ready<"contacts">): boolean {
  const said = newest((facts.marks ?? []).filter((mark) => MEET_ANSWERS.includes(mark.outcome)));
  const { talked } = quietOf(facts);
  return said?.outcome === "interview_no" && (talked === null || talked <= said.on);
}

const isOpen = (facts: Met): boolean =>
  !facts.customer.finished &&
  ownerGap(facts.customer) === null &&
  !isPast(facts) &&
  facts.interview.total > facts.interview.filled &&
  interviewedOn(facts) === null &&
  !refused(facts);

/** 인터뷰 줄에 고객이 말한 것을 적은 날. 통화 기록이 이어지기 전에도 그날까지의 연락 약속은 지킨 것이다. */
function saidOn(marks: readonly MarkFact[] | null): string | null {
  const mark = newest(
    (marks ?? []).filter(({ key, outcome }) => key === INTERVIEW_MARK || (key === FIRST_CONTACT_MARK && MEET_ANSWERS.includes(outcome))),
  );
  if (mark === null || mark.missed || mark.blocked) return null;
  const isSaid = mark.state === "done" || mark.wrote === "save" || mark.wrote === "callback" || mark.outcome !== undefined;
  return isSaid && mark.state !== "dropped" ? mark.on : null;
}

/** 약속을 지켰는지 볼 마지막 연락일. */
export function lastSeenOn({ contacts, marks }: Ready<"contacts">, p: PromiseFact): string | null {
  const said = p.kind === "contact" ? saidOn(marks) : null;
  return said !== null && (contacts.lastOn === null || said > contacts.lastOn) ? said : contacts.lastOn;
}

/** 인터뷰하기로 한 약속. 인터뷰가 그 전화를 겸하므로 「약속한 전화」로 또 세우지 않는다. */
export function interviewPromise(facts: CustomerFacts, { isDayOff }: Pick<DutyClock, "isDayOff">): (PromiseFact & { dueOn: string }) | null {
  if (!readsInterview(facts) || !isOpen(facts)) return null;
  return (
    (facts.promises ?? [])
      .map((p) => redated(p, facts.marks))
      .filter((p): p is PromiseFact & { dueOn: string } => p.kind === "contact" && awaited(p, lastSeenOn(facts, p), isDayOff))
      .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))[0] ?? null
  );
}

export function interviewDrafts(facts: Met, clock: DutyClock): DutyDraft[] {
  if (!isOpen(facts)) return [];
  const { today } = clock;
  const { customer, interview } = facts;
  const { talked, silentOn } = quietOf(facts);
  const { since, dueOn, old } = assignedDue(customer, clock);
  const left = unheardCount(interview);
  const base = {
    target: "",
    since,
    spread: old && mayWait(facts),
    version: customer.version + interview.version,
    facts: {
      startedOn: customer.startedOn,
      contractOn: customer.contractOn,
      assignedOn: customer.assignedAt === null ? null : since,
      talkedOn: talked,
      left,
    },
  };
  const day = interviewPromise(facts, clock);
  if (talked === null && day === null) {
    // 7일이 지나도록 이야기하지 못했으면 인터뷰보다 인사가 먼저다 — 「첫 연락 하기」가 선다.
    if (silentOn !== null && silentOn <= today) return [];
    return [{ ...base, dueOn, reason: "assigned", pill: { tone: "now", kind: "new" } }];
  }

  const mine = newest((facts.marks ?? []).filter((mark) => mark.key === INTERVIEW_MARK));
  if (mine?.state === "later" && mine.outcome === "asked_again" && (day === null || day.madeOn <= mine.on)) {
    return [{ ...base, since: mine.on, dueOn: mine.on, backlog: true, reason: "answers_asked", facts: { ...base.facts, askedOn: mine.on } }];
  }
  if (day !== null) {
    return [
      {
        ...base,
        // 약속보다 앞서 미룬 날은 약속이 대신한다.
        since: day.madeOn,
        dueOn: day.dueOn,
        spread: false,
        version: base.version + day.version,
        reason: day.retry ? "not_answered" : "day_set",
        facts: { ...base.facts, madeOn: day.madeOn, ...(day.retry && { missedOn: day.madeOn }) },
        ...(day.dueTime && { time: { on: day.dueOn, at: day.dueTime } }),
        ...(day.retry ? { actedOn: day.madeOn } : { agreed: "customer" }),
      },
    ];
  }
  const now = (facts.marks ?? []).some((mark) => mark.outcome === "interview_now" && mark.on === today);
  return [
    {
      ...base,
      // 안 받아서 넘긴 날은 그 뒤로 이야기했으면 끝난 것이다.
      since: mine?.missed && talked !== null && talked > mine.on ? talked : since,
      dueOn: talked !== null && talked > dueOn ? talked : dueOn,
      backlog: true,
      reason: now ? "agreed_now" : "blank_left",
      // 지금 하기로 한 표시는 이 줄을 여는 것이라, 끝낸 일처럼 뒤로 미루지 않는다.
      ...(mine?.outcome === "interview_now" && { stageAt: mine.at }),
    },
  ];
}

export const interview = defineKind({
  kind: "interview",
  card: "meet",
  group: "start",
  needs: MET_PARTS,
  reasons: ["assigned", "agreed_now", "day_set", "blank_left", "answers_asked", "not_answered"],
  retries: true,
  doneWhen: "interviewed",
  contact: "phone",
  fields: ["memo", "date"],
  spreads: true,
  raises: true,
  agrees: true,
  recalls: true,
  find: interviewDrafts,
});

/** 의견을 정리한 날. 앱이 적기 전에는 「의견 정리하기」를 끝낸 날이고, 그 뒤에 온 의견은 아직 정리하지 않은 것이다. */
export function settledOn({ feedback, marks }: Pick<Ready<"feedback">, "feedback" | "marks">): string | null {
  const { coach, cameAt } = feedback;
  const mark = coach.state === "answered" ? doneMark(marks, "merge_feedback") : null;
  const covers = mark !== null && (coach.answeredOn === null || mark.on >= coach.answeredOn) && (!cameAt || mark.at > cameAt);
  return feedback.settledOn ?? (covers ? mark.on : null);
}

/** 피드백 단계에 있는 고객의 끝난 인터뷰. 지났거나 아직이면 null. */
function feedbackFrom(facts: Met & Ready<"feedback">): InterviewEnd | null {
  if (facts.customer.finished || ownerGap(facts.customer) !== null || isPast(facts) || settledOn(facts) !== null) return null;
  return interviewEnd(facts);
}

/** 우리 차례의 일이라 지난 날은 「늦음」이 아니다. 오래 밀린 것은 하루 몫으로 나눈다. */
const ourTurn = (on: string, { today, isDayOff }: DutyClock): Pick<DutyDraft, "target" | "since" | "dueOn" | "backlog" | "spread"> => ({
  target: "",
  since: on,
  dueOn: on,
  backlog: true,
  spread: addBusinessDays(on, DUTY_LIMITS.neverLinkedWorkdays, isDayOff) < today,
});

export const aiFeedback = defineKind({
  kind: "ai_feedback",
  card: "meet",
  group: "start",
  needs: [...MET_PARTS, "feedback"],
  reasons: ["interviewed"],
  doneWhen: "ai_checked",
  contact: null,
  fields: [],
  spreads: true,
  find(facts, clock) {
    const end = feedbackFrom(facts);
    if (end === null || facts.feedback.coach.state !== "none" || doneMark(facts.marks, "ai_feedback") !== null) return [];
    const { filled, total } = facts.interview;
    const said: Record<string, DutyFactValue> = end.known ? { interviewedOn: end.on } : { interviewedOn: null, filled, total };
    return [{ ...ourTurn(end.on, clock), reason: "interviewed", facts: said, version: facts.feedback.version }];
  },
});

export const coachFeedback = defineKind({
  kind: "coach_feedback",
  card: "meet",
  group: "start",
  needs: [...MET_PARTS, "feedback"],
  reasons: ["ai_checked", "coach_waiting"],
  doneWhen: "coach_answered",
  contact: null,
  fields: [],
  spreads: true,
  find(facts, clock) {
    const { coach, version } = facts.feedback;
    if (feedbackFrom(facts) === null || coach.state === "answered") return [];
    const askedOn = coach.askedOn ?? doneMark(facts.marks, "coach_feedback")?.on ?? null;
    if (askedOn !== null) {
      const dueOn = addBusinessDays(askedOn, DUTY_LIMITS.coachAnswerWorkdays, clock.isDayOff);
      // 묻기 전 일과 id 가 같다. 판까지 같으면 옛 화면에서 두 번 누른 저장이 이 일을 끝내므로, 겹치지 않는 음수로 적는다.
      return [{ target: "", markTarget: "wait", since: askedOn, dueOn, reason: "coach_waiting", facts: { coachAskedOn: askedOn }, version: -1 - version }];
    }
    const checkedOn = doneMark(facts.marks, "ai_feedback")?.on ?? null;
    return checkedOn === null ? [] : [{ ...ourTurn(checkedOn, clock), reason: "ai_checked", facts: { checkedOn }, version }];
  },
});

export const mergeFeedback = defineKind({
  kind: "merge_feedback",
  card: "meet",
  group: "start",
  needs: [...MET_PARTS, "feedback"],
  reasons: ["coach_answered"],
  doneWhen: "opinions_settled",
  contact: null,
  fields: [],
  spreads: true,
  find(facts, clock) {
    const { coach, cameAt, version } = facts.feedback;
    if (feedbackFrom(facts) === null || coach.state !== "answered") return [];
    // 새 의견 때문에 다시 선 일은 그 의견이 온 날의 일이다. 앞의 의견을 정리한 표시로 뒤로 미루지 않는다.
    const again = cameAt && doneMark(facts.marks, "merge_feedback") !== null ? cameAt : null;
    const on = again !== null ? kstDateKey(new Date(again)) : (coach.answeredOn ?? clock.today);
    return [
      {
        ...ourTurn(on, clock),
        reason: "coach_answered",
        facts: { answeredOn: coach.answeredOn },
        pill: { tone: "now", kind: "opinion" },
        // 화면을 연 뒤에 온 의견은 아직 못 본 것이라, 옛 화면에서 정리한 것으로 저장하지 않게 판을 바꾼다.
        version: version + (cameAt ?? 0),
        ...(again !== null && { stageAt: again }),
      },
    ];
  },
});
