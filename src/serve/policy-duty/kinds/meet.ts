/** 「인터뷰 · 피드백」 묶음 — 기업상태표 인터뷰 → AI 피드백 → 강사 피드백 → 의견 정리. 앱이 자료를 꽂은 때만 나온다. */
import { addBusinessDays } from "../../policy-deadline/business-days";
import type { CustomerFacts, DutyClock, FactPart, MarkFact, PromiseFact, Ready } from "../facts";
import { DUTY_LIMITS } from "../limits";
import { quietOf } from "../silent";
import { assignedDue, awaited, defineKind, doneMark, firstContactOn, INTERVIEW_MARK, mayWait, ownerGap, type DutyDraft } from "./define";

type Met = Ready<"contacts" | "interview" | "journeys">;

/** 인터뷰 자료를 읽은 고객인가. 앱이 꽂지 않았거나 못 읽었으면 「첫 연락 하기」가 대신한다. */
export const readsInterview = (facts: CustomerFacts): facts is Met =>
  (["contacts", "interview", "journeys"] satisfies FactPart[]).every((part) => facts[part] !== null && facts[part] !== undefined);

/** 정책을 안내했거나 신청한 고객은 인터뷰 단계를 지났다. */
const isPast = ({ journeys, outcomes }: Met): boolean => journeys.some((row) => row.guidedAt !== null) || (outcomes ?? []).length > 0;

/** 인터뷰를 마친 날. 남은 답이 있으면 마쳤다고 적었어도 아직이고, 다 채웠으면 적지 않았어도 첫 이야기를 한 날로 본다. */
export function interviewedOn(facts: Met): string | null {
  const { filled, total, doneOn } = facts.interview;
  if (total > filled) return null;
  return doneOn ?? doneMark(facts.marks, "interview")?.on ?? (total > 0 ? firstContactOn(facts) : null);
}

const newest = (marks: readonly MarkFact[]): MarkFact | null =>
  marks.reduce<MarkFact | null>((best, mark) => (best === null || mark.at > best.at ? mark : best), null);

/** 고객이 「지금은 안 하기로 함」이라 했나. 그 뒤로 다시 이야기했으면 지난 답이다. */
export function refused(facts: Ready<"contacts">): boolean {
  const said = newest((facts.marks ?? []).filter((mark) => mark.outcome !== undefined));
  const { talked } = quietOf(facts);
  return said?.outcome === "interview_no" && (talked === null || talked <= said.on);
}

const isOpen = (facts: Met): boolean =>
  !facts.customer.finished && ownerGap(facts.customer) === null && !isPast(facts) && interviewedOn(facts) === null && !refused(facts);

/** 인터뷰하기로 한 약속. 인터뷰가 그 전화를 겸하므로 「약속한 전화」로 또 세우지 않는다. */
export function interviewPromise(facts: CustomerFacts, { isDayOff }: Pick<DutyClock, "isDayOff">): (PromiseFact & { dueOn: string }) | null {
  if (!readsInterview(facts) || !isOpen(facts)) return null;
  const { lastOn } = facts.contacts;
  return (
    (facts.promises ?? [])
      .filter((p): p is PromiseFact & { dueOn: string } => p.kind === "contact" && awaited(p, lastOn, isDayOff))
      .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))[0] ?? null
  );
}

export function interviewDrafts(facts: Met, clock: DutyClock): DutyDraft[] {
  if (!isOpen(facts)) return [];
  const { today } = clock;
  const { customer, interview } = facts;
  const { talked, silentOn } = quietOf(facts);
  const { since, dueOn, old } = assignedDue(customer, clock);
  const left = interview.total - interview.filled;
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
    },
  ];
}

export const interview = defineKind({
  kind: "interview",
  card: "meet",
  group: "start",
  needs: ["contacts", "interview", "journeys"],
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

/** 피드백 단계에 있는 고객이 인터뷰를 마친 날. 지났거나 아직이면 null. */
function feedbackFrom(facts: Ready<"contacts" | "interview" | "journeys" | "feedback">): string | null {
  if (facts.customer.finished || ownerGap(facts.customer) !== null || isPast(facts) || facts.feedback.settledOn !== null) return null;
  return interviewedOn(facts);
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
  needs: ["contacts", "interview", "journeys", "feedback"],
  reasons: ["interviewed"],
  doneWhen: "ai_checked",
  contact: null,
  fields: [],
  spreads: true,
  find(facts, clock) {
    const on = feedbackFrom(facts);
    if (on === null || facts.feedback.coach.state !== "none" || doneMark(facts.marks, "ai_feedback") !== null) return [];
    return [{ ...ourTurn(on, clock), reason: "interviewed", facts: { interviewedOn: on }, version: facts.feedback.version }];
  },
});

export const coachFeedback = defineKind({
  kind: "coach_feedback",
  card: "meet",
  group: "start",
  needs: ["contacts", "interview", "journeys", "feedback"],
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
      return [{ target: "", markTarget: "wait", since: askedOn, dueOn, reason: "coach_waiting", facts: { coachAskedOn: askedOn }, version }];
    }
    const checkedOn = doneMark(facts.marks, "ai_feedback")?.on ?? null;
    return checkedOn === null ? [] : [{ ...ourTurn(checkedOn, clock), reason: "ai_checked", facts: { checkedOn }, version }];
  },
});

export const mergeFeedback = defineKind({
  kind: "merge_feedback",
  card: "meet",
  group: "start",
  needs: ["contacts", "interview", "journeys", "feedback"],
  reasons: ["coach_answered"],
  doneWhen: "opinions_settled",
  contact: null,
  fields: [],
  spreads: true,
  find(facts, clock) {
    const { coach, version } = facts.feedback;
    if (feedbackFrom(facts) === null || coach.state !== "answered") return [];
    const on = coach.answeredOn ?? clock.today;
    const settled = doneMark(facts.marks, "merge_feedback");
    if (settled !== null && settled.on >= on) return [];
    return [{ ...ourTurn(on, clock), reason: "coach_answered", facts: { answeredOn: coach.answeredOn }, pill: { tone: "now", kind: "opinion" }, version }];
  },
});
