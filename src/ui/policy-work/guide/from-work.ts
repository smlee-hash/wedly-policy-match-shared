// 「컨설팅 진행 관리」 한 묶음(`WorkData`)을 네 탭과 길잡이가 받는 값으로 바꾼다. 못 읽은 것은 null 이고 0건과 다르다.
import { CUSTOMER_STAGES, POLICY_STEPS, type NeedAnswer, type NeedDoc, type PolicyAt } from "../../../serve/policy-duty/today-types";
import type { DutyGroup, DutyLine } from "../../../serve/policy-work/duty";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { WorkCompany } from "../../../serve/policy-work/types";
import { CUSTOMER_STAGE_LABEL, dutyNames, dutyText, policyStepLabel } from "../duty-text";
import { dutyShown, matchesQuery, ownsCompany, type WorkIndex } from "../work-rows";
import type { WorkState } from "../work-state";
import { daysBetween } from "../../../customer-outcome/judgment";
import { byClose, KIND_ORDER, type JobKind } from "../kit";
import type { CalendarItem, CustomerLine, CustomerPage, Day, GuideLack, GuidePolicy, PolicyLine, PolicyPage, StepNo } from "./guide-types";
import { closeItem } from "./month";
import { blockedByAnswer } from "./verdict";

const stepNo = (at: PolicyAt): StepNo => (POLICY_STEPS.indexOf(at.step) + 1) as StepNo;
const beforeApply = (at: PolicyAt): boolean => at.ended === null && stepNo(at) <= 4;
/** 길잡이를 열 수 있는 건 — 진행 중이거나, 막혀서 까닭을 보여 줄 건. */
const openable = (at: PolicyAt): boolean => at.ended === null || at.ended === "not_fit" || at.ended === "closed";
/** 맞는 정책 · 맞는 고객으로 세는 건. 답으로 막힌 건은 까닭과 함께 남기고, 판정만으로 안 맞는 건은 「맞지 않는 정책」이 맡는다. */
const fits = (at: PolicyAt): boolean => at.ended === null || (at.ended === "not_fit" && at.notFit !== null);

/** 물어볼 답과 낼 서류를 목록의 줄로. 어느 답이 맞는지 자료가 모르면 「답 들음」으로 받는다. */
export const lacksOf = (answers: readonly NeedAnswer[], docs: readonly NeedDoc[]): GuideLack[] => [
  ...answers.map(({ key, name, why, ask, more, good, bad }): GuideLack => ({ kind: "ask", id: key, short: name, name, why, ask: { q: ask, more, good: good ?? "답 들음", bad } })),
  ...docs.map(({ key, name, why, source, how, look }): GuideLack => ({ kind: "paper", id: key, short: name, name, why, paper: { from: source, how, look } })),
];

export function guidePolicy(at: PolicyAt, customerName: string): GuidePolicy {
  const total = at.conds === null || at.papers === null ? null : at.conds + at.papers;
  return {
    customerKey: at.customerKey,
    customerName,
    bucketKey: at.bucketKey,
    name: at.name,
    amount: at.amount,
    close: at.closeOn,
    closeNote: at.closeNote,
    start: at.prep?.startOn ?? null,
    total,
    lacks: lacksOf(
      at.answers,
      at.docs.filter((doc) => !doc.got),
    ),
    allRead: at.allRead,
    step: stepNo(at),
    // 채용 지원금은 일해야 하는 달 수가 공고마다 다르고, 목록 값에는 그 수가 없다.
    stepName: at.step === "promise" && at.pays === "hire" ? "계속 일하기" : policyStepLabel(at.step, at.pays),
    blocked: at.ended === "not_fit" ? (at.notFit ? blockedByAnswer(at.notFit) : "신청 조건이 맞지 않습니다.") : at.ended === "closed" ? "접수가 끝났습니다." : null,
    jobId: at.dutyId,
  };
}

const companyOf = (index: WorkIndex, key: string): WorkCompany => index.companies.get(key)!;

/** 고객마다 정책 하나에 가장 나중 차수만 남긴다. 거르기 전에 고른다 — 거꾸로 하면 그만둔 건이 옛 차수로 되살아난다. */
function latestSteps(index: WorkIndex): PolicyAt[] | null {
  const steps = index.data.duties?.steps;
  if (!steps) return null;
  const latest = new Map<string, PolicyAt>();
  for (const at of steps) {
    const key = `${at.customerKey}:${at.bucketKey}`;
    const kept = latest.get(key);
    if (!kept || at.attempt > kept.attempt) latest.set(key, at);
  }
  // 목록에서 내려간 공고는 서버가 아직 끝났다고 적지 않았어도, 신청 전이면 접수가 끝난 것이다.
  return [...latest.values()].map((at) => (beforeApply(at) && index.policies.get(at.bucketKey)?.gone ? { ...at, ended: "closed" as const } : at));
}

export const openStep = (index: WorkIndex, customerKey: string, bucketKey: string): PolicyAt | undefined =>
  latestSteps(index)?.find((at) => at.customerKey === customerKey && at.bucketKey === bucketKey && openable(at));

/** 볼 수 있는 고객의 정책 건. 읽지 못했으면 null. */
const seenSteps = (index: WorkIndex, state: WorkState): PolicyAt[] | null => latestSteps(index)?.filter((at) => ownsCompany(index, state, at.customerKey)) ?? null;

/** 서버가 정한 다음 연락의 글. 무슨 일인지 모르면 「다시 연락하기」다. */
const nextText = ({ next, nextOn }: DutyPlace): string => (next && next.on === nextOn ? dutyNames(next.kind).title : "다시 연락하기");

/** 다음에 할 일 — 날짜가 잡힌 일과 서버가 정한 다음 연락 가운데 이른 것. */
function nextWork(ahead: DutyLine | undefined, place: DutyPlace | undefined, today: Day): CustomerLine["next"] {
  const on = place?.nextOn && place.nextOn > today ? place.nextOn : null;
  if (ahead && (on === null || ahead.dueOn <= on)) return { day: ahead.dueOn, text: dutyText(ahead).title };
  return on ? { day: on, text: nextText(place!) } : null;
}

function lineMaker(index: WorkIndex, today: Day): (company: WorkCompany) => CustomerLine {
  const result = index.data.duties;
  const failed = new Set([...index.data.failed, ...(result?.failed ?? [])].map((one) => one.customerKey));
  return (company) => {
    const key = company.customerKey;
    const mine = index.dutiesByCompany.get(key) ?? [];
    const place = result?.places?.find((one) => one.customerKey === key);
    const due = mine.filter((duty) => duty.dueOn <= today);
    const now = due.find((duty) => duty.id === place?.dutyId) ?? due[0];
    const ahead = mine.filter((duty) => duty.dueOn > today).sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
    const stage = result?.stages?.[key];
    return {
      key,
      name: company.companyName,
      field: company.industry,
      stage: stage ? CUSTOMER_STAGES.indexOf(stage) + 1 : null,
      stageName: stage ? CUSTOMER_STAGE_LABEL[stage] : null,
      today: now ? { jobId: now.id, title: dutyText(now).title } : null,
      next: now ? null : nextWork(ahead, place, today),
      unread: result === null || failed.has(key),
    };
  };
}

export function customerLines(index: WorkIndex, state: WorkState, today: Day): CustomerLine[] {
  return index.data.companies.filter((company) => ownsCompany(index, state, company.customerKey)).map(lineMaker(index, today));
}

export function customerPage(index: WorkIndex, key: string, today: Day, noFits: CustomerPage["noFits"]): CustomerPage | null {
  const company = index.companies.get(key);
  if (!company) return null;
  const line = lineMaker(index, today)(company);
  const mine = latestSteps(index)?.filter((at) => at.customerKey === key && fits(at)) ?? null;
  const shown = new Set(mine?.map((at) => at.bucketKey));
  return {
    line,
    people: company.employees ?? null,
    beforeInterview: line.stage === 1 || line.stage === 2,
    // 이 고객을 못 읽었는데 0건이면 「없음」이 아니라 「못 읽음」이다.
    policies: mine === null || (line.unread && mine.length === 0) ? null : byClose(mine.map((at) => guidePolicy(at, company.companyName))),
    checking: company.checking,
    noFits: noFits && noFits.filter((row) => !shown.has(row.bucketKey)),
  };
}

export function policyLines(index: WorkIndex, state: WorkState, today: Day): PolicyLine[] {
  const steps = seenSteps(index, state);
  const open: PolicyLine[] = [];
  // 접수가 끝난 정책은 이미 신청한 고객이 있을 때만, 이어 갈 수 있게 맨 뒤에 남긴다.
  const over: PolicyLine[] = [];
  for (const { bucketKey, title, applyEnd, gone } of index.data.policies) {
    const mine = steps && steps.filter((at) => at.bucketKey === bucketKey && fits(at));
    const ended = gone || (applyEnd !== null && applyEnd < today);
    if (ended ? !mine?.some((at) => at.ended === null && !beforeApply(at)) : mine?.length === 0) continue;
    const closeNote = applyEnd === null ? (steps?.find((at) => at.bucketKey === bucketKey && at.closeNote !== null)?.closeNote ?? null) : null;
    (ended ? over : open).push({ bucketKey, name: title, close: applyEnd, closeNote, customers: mine && mine.length });
  }
  return [...byClose(open), ...byClose(over)];
}

export function policyCustomers(index: WorkIndex, state: WorkState, bucketKey: string): PolicyPage["customers"] {
  const steps = seenSteps(index, state);
  if (!steps) return null;
  const rank = (row: GuidePolicy): number => (row.blocked ? 2 : row.step >= 5 ? 1 : 0);
  return steps
    .filter((at) => at.bucketKey === bucketKey && fits(at))
    .map((at) => {
      const company = companyOf(index, at.customerKey);
      return { ...guidePolicy(at, company.companyName), field: company.industry };
    })
    .sort((a, b) => rank(a) - rank(b) || a.lacks.length - b.lacks.length);
}

const GROUP_KIND: Record<DutyGroup, JobKind> = { start: "talk", policy: "apply", contact: "talk", money: "money", fill: "docs" };

export function calendarItems(index: WorkIndex, state: WorkState, today: Day): CalendarItem[] | null {
  const result = index.data.duties;
  if (!result) return null;
  const items = result.duties
    .filter((duty) => dutyShown(state, duty))
    .map((duty): CalendarItem => {
      const due = duty.dueOn <= today;
      return {
        id: `duty:${duty.id}`,
        day: due ? today : duty.dueOn,
        kind: duty.silent ? "quiet" : (duty.card ?? GROUP_KIND[duty.group]),
        name: duty.companyName,
        text: dutyText(duty).title,
        open: due || !duty.customerKey ? { to: "today", jobId: duty.id } : { to: "customer", customerKey: duty.customerKey },
      };
    });

  const closing = new Map<string, { bucketKey: string; name: string; close: Day; customers: Set<string> }>();
  for (const at of seenSteps(index, state) ?? []) {
    const { bucketKey, name, closeOn, customerKey } = at;
    if (!beforeApply(at) || !closeOn || closeOn < today || !matchesQuery(state.q, name, companyOf(index, customerKey).companyName)) continue;
    const key = `${bucketKey}:${closeOn}`;
    const row = closing.get(key) ?? { bucketKey, name, close: closeOn, customers: new Set<string>() };
    row.customers.add(customerKey);
    closing.set(key, row);
  }
  for (const [key, row] of closing) items.push({ ...closeItem(row, row.customers.size)!, id: `close:${key}` });

  for (const place of result.places ?? []) {
    const { customerKey, companyName, nextOn } = place;
    if (!nextOn || nextOn <= today || !ownsCompany(index, state, customerKey) || !matchesQuery(state.q, companyName)) continue;
    // 담당 · 찾는 말로 가려진 일이 그날 있어도 다른 일을 지어내지 않는다.
    if (result.duties.some((duty) => duty.customerKey === customerKey && duty.dueOn === nextOn)) continue;
    items.push({ id: `next:${customerKey}`, day: nextOn, kind: "talk", name: companyName, text: nextText(place), open: { to: "customer", customerKey } });
  }

  return items.sort((a, b) => a.day.localeCompare(b.day) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

export function soonPolicies(index: WorkIndex, state: WorkState, today: Day): GuidePolicy[] | null {
  const steps = seenSteps(index, state);
  if (!steps) return null;
  const soon = steps.filter((at) => {
    if (!beforeApply(at) || !at.closeOn) return false;
    const left = daysBetween(today, at.closeOn);
    return left >= 0 && left <= 14;
  });
  return byClose(soon.map((at) => guidePolicy(at, companyOf(index, at.customerKey).companyName)));
}
