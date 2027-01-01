// 「컨설팅 진행 관리」 한 묶음(`WorkData`)을 네 탭과 길잡이가 받는 값으로 바꾼다. 못 읽은 것은 null 이고 0건과 다르다.
import { fallbackDocGuide } from "../../../serve/policy-duty/script/doc-source";
import { CUSTOMER_STAGES, POLICY_STEPS, type NeedAnswer, type NeedDoc, type PolicyAt } from "../../../serve/policy-duty/today-types";
import type { DutyGroup, DutyLine } from "../../../serve/policy-work/duty";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { WorkCompany, WorkPolicy } from "../../../serve/policy-work/types";
import { CUSTOMER_STAGE_LABEL, policyStepLabel, todayName, todayText } from "../duty-text";
import { listName } from "../today/today-text";
import { CHECKING_TEXT, dutyShown, matchesQuery, ownsCompany, type WorkIndex } from "../work-rows";
import type { WorkState } from "../work-state";
import { daysBetween } from "../../../customer-outcome/judgment";
import { byClose, type JobKind } from "../kit";
import type { CalendarItem, CustomerLine, CustomerPage, Day, GuideLack, GuidePolicy, PolicyLine, PolicyPage, StepNo } from "./guide-types";
import { closeItem } from "./month";
import { policyGroup } from "./policy-groups";
import { blockedByAnswer, readyFirst } from "./verdict";

const stepNo = (at: PolicyAt): StepNo => (POLICY_STEPS.indexOf(at.step) + 1) as StepNo;
const beforeApply = (at: PolicyAt): boolean => at.ended === null && stepNo(at) <= 4;
/** 길잡이를 열 수 있는 건 — 진행 중이거나, 막혀서 까닭을 보여 줄 건. */
const openable = (at: PolicyAt): boolean => at.ended === null || at.ended === "not_fit" || at.ended === "closed";
/** 맞는 정책 · 맞는 고객으로 세는 건. 답으로 막힌 건은 까닭과 함께 남기고, 판정만으로 안 맞는 건은 「맞지 않는 정책」이 맡는다. */
const fits = (at: PolicyAt): boolean => at.ended === null || (at.ended === "not_fit" && at.notFit !== null);

/** 물어볼 답과 낼 서류를 목록의 줄로. 어느 답이 맞는지 자료가 모르면 「답 들음」으로 받는다. */
export const lacksOf = (answers: readonly NeedAnswer[], docs: readonly NeedDoc[]): GuideLack[] => [
  ...answers.map(({ key, name, why, ask, more, good, bad }): GuideLack => ({ kind: "ask", id: key, short: name, name, why, ask: { q: ask, more, good: good ?? "답 들음", bad } })),
  ...docs.map(({ key, name, why, source, how, look }): GuideLack => {
    const fb = !source || !how.length || !look.length ? fallbackDocGuide(name, why) : null;
    return {
      kind: "paper",
      id: key,
      short: name,
      name,
      why: why ?? fb?.why ?? null,
      paper: {
        from: source ?? fb?.from ?? null,
        how: how.length > 0 ? [...how] : [...(fb?.how ?? [])],
        look: look.length > 0 ? [...look] : [...(fb?.look ?? [])],
      },
    };
  }),
];

/**
 * 「지금 여기」로 보일 단계. 신청하기로 정하기 전에는 서버가 「조건 확인」으로 두므로, 모자란 것이 있는지로 할 차례를 고른다.
 * 공고를 다 읽지 못했으면 「조건 확인」이 끝났다고 하지 않는다.
 */
function hereOf(at: PolicyAt, lacks: number, total: number | null): StepNo {
  if (at.step !== "rules" || at.ended !== null || !at.allRead || !total) return stepNo(at);
  return lacks > 0 ? 2 : 3;
}

export function guidePolicy(at: PolicyAt, customerName: string): GuidePolicy {
  const total = at.conds === null || at.papers === null ? null : at.conds + at.papers;
  const lacks = lacksOf(
    at.answers,
    at.docs.filter((doc) => !doc.got),
  );
  const step = hereOf(at, lacks.length, total);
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
    lacks,
    allRead: at.allRead,
    step,
    // 채용 지원금은 일해야 하는 달 수가 공고마다 다르고, 목록 값에는 그 수가 없다.
    stepName: at.step === "promise" && at.pays === "hire" ? "계속 일하기" : policyStepLabel(POLICY_STEPS[step - 1]!, at.pays),
    blocked: at.ended === "not_fit" ? (at.notFit ? blockedByAnswer(at.notFit) : "신청 조건이 맞지 않습니다.") : at.ended === "closed" ? "접수가 끝났습니다." : null,
    jobId: at.dutyId,
  };
}

const companyOf = (index: WorkIndex, key: string): WorkCompany => index.companies.get(key)!;

/** 할 일이나 이야기를 못 읽은 고객. */
const failedKeys = ({ data }: WorkIndex): Set<string> => new Set([...data.failed, ...(data.duties?.failed ?? [])].map((one) => one.customerKey));

/** 신청한 뒤에 서는 할 일. */
const AFTER_APPLY: readonly string[] = ["review", "contract", "received", "invoice", "paid"];

/** 서버가 단계를 셈할 때(`read-journeys.ts`)와 같은 규칙이다. 「고용 · 인력」에서는 사람을 뽑아 받는 돈만 고른다. */
const HIRING = /채용|일자리|고용\s*(?:촉진|창출|증대)/;
const paysOf = ({ category, title }: WorkPolicy): PolicyAt["pays"] => (category === "정책자금" ? "loan" : category === "고용·인력" && HIRING.test(title) ? "hire" : "grant");

const stepKey = (at: Pick<PolicyAt, "customerKey" | "bucketKey">) => `${at.customerKey}:${at.bucketKey}`;

/** 서버는 손댄 정책의 단계만 준다. 맞는데 아직 손대지 않은 정책은 「조건 확인」 단계로 채운다 — 빼면 맞는 정책이 있는 고객을 「찾기 전」이라고 하게 된다. */
function untouched(index: WorkIndex, known: ReadonlyMap<string, PolicyAt>): PolicyAt[] {
  const { today } = index.data;
  const failed = failedKeys(index);
  const stepped = new Set([...known.values()].map((at) => at.customerKey));
  const found: PolicyAt[] = [];
  for (const [customerKey, cases] of index.casesByCompany) {
    // 손댄 정책이 있는데 단계가 하나도 오지 않은 고객은 못 읽은 것이다. 남은 정책만 보이면 그것이 전부로 보인다.
    if (failed.has(customerKey) && !stepped.has(customerKey) && cases.some((one) => one.journeyId !== null)) continue;
    const duties = index.dutiesByCompany.get(customerKey) ?? [];
    for (const { bucketKey, journeyId, fit, attempt } of cases) {
      const policy = index.policies.get(bucketKey);
      if (!policy || journeyId !== null || (fit !== "can-apply" && fit !== "need-materials") || known.has(stepKey({ customerKey, bucketKey }))) continue;
      const mine = duties.filter((duty) => duty.bucketKey === bucketKey);
      if (mine.some((duty) => AFTER_APPLY.includes(duty.kind))) continue;
      const open = mine.find((duty) => duty.kind === "apply" && duty.dueOn <= today);
      const { title, amountText, applyEnd } = policy;
      found.push({
        customerKey,
        bucketKey,
        attempt,
        name: title,
        pays: paysOf(policy),
        amount: amountText,
        closeOn: applyEnd,
        closeNote: null,
        step: "rules",
        ended: applyEnd !== null && applyEnd < today ? "closed" : null,
        notFit: null,
        conds: null,
        papers: null,
        allRead: false,
        answers: [],
        docs: [],
        dutyId: open ? (open.under ?? open.id) : null,
        prep: null,
        owedOn: null,
        resultOn: null,
        reviewText: null,
        payText: null,
        promiseText: null,
        fee: null,
      });
    }
  }
  return found;
}

/** 고객마다 정책 하나에 가장 나중 차수만 남긴다. 거르기 전에 고른다 — 거꾸로 하면 그만둔 건이 옛 차수로 되살아난다. */
function readSteps(index: WorkIndex): PolicyAt[] | null {
  const steps = index.data.duties?.steps;
  if (!steps) return null;
  const latest = new Map<string, PolicyAt>();
  for (const at of steps) {
    const key = stepKey(at);
    const kept = latest.get(key);
    if (!kept || at.attempt > kept.attempt) latest.set(key, at);
  }
  // 목록에서 내려간 공고는 서버가 아직 끝났다고 적지 않았어도, 신청 전이면 접수가 끝난 것이다.
  return [...latest.values(), ...untouched(index, latest)].map((at) => (beforeApply(at) && index.policies.get(at.bucketKey)?.gone ? { ...at, ended: "closed" as const } : at));
}

/** 고객마다 맞는 정책이 수십 건이라 한 묶음에 한 번만 셈한다. */
const stepsOnce = new WeakMap<WorkIndex, { steps: PolicyAt[] | null }>();
function latestSteps(index: WorkIndex): readonly PolicyAt[] | null {
  const kept = stepsOnce.get(index) ?? { steps: readSteps(index) };
  stepsOnce.set(index, kept);
  return kept.steps;
}

export const openStep = (index: WorkIndex, customerKey: string, bucketKey: string): PolicyAt | undefined =>
  latestSteps(index)?.find((at) => at.customerKey === customerKey && at.bucketKey === bucketKey && openable(at));

/** 볼 수 있는 고객의 정책 건. 읽지 못했으면 null. */
const seenSteps = (index: WorkIndex, state: WorkState): PolicyAt[] | null => latestSteps(index)?.filter((at) => ownsCompany(index, state, at.customerKey)) ?? null;

/** 서버가 정한 다음 연락의 글. 무슨 일인지 모르면 「다시 연락하기」다. */
const nextText = ({ next, nextOn }: DutyPlace): string => (next && next.on === nextOn ? todayName(next.kind) : "다시 연락하기");

/** 다음에 할 일 — 날짜가 잡힌 일과 서버가 정한 다음 연락 가운데 이른 것. 제목은 그날 「오늘 할 일」에 올라올 제목이다. */
function nextWork(ahead: DutyLine | undefined, place: DutyPlace | undefined, today: Day): CustomerLine["next"] {
  if (place?.place === "checking") return { day: null, text: CHECKING_TEXT };
  const on = place?.nextOn && place.nextOn > today ? place.nextOn : null;
  if (ahead && (on === null || ahead.dueOn <= on)) return { day: ahead.dueOn, text: todayText(ahead, ahead.dueOn).title };
  return on ? { day: on, text: nextText(place!) } : null;
}

function lineMaker(index: WorkIndex, today: Day): (company: WorkCompany) => CustomerLine {
  const result = index.data.duties;
  const failed = failedKeys(index);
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
      today: now ? { jobId: now.id, title: todayText(now, today).title } : null,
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
    policies: mine === null || (line.unread && mine.length === 0) ? null : byClose(mine.map((at) => ({ ...guidePolicy(at, company.companyName), group: policyGroup(index.policies.get(at.bucketKey), at.pays) }))),
    checking: company.checking,
    noFits: noFits && noFits.filter((row) => !shown.has(row.bucketKey)),
  };
}

export function policyLines(index: WorkIndex, state: WorkState, today: Day): PolicyLine[] {
  const steps = seenSteps(index, state);
  const byPolicy = new Map<string, PolicyAt[]>();
  for (const at of steps ?? []) {
    const rows = byPolicy.get(at.bucketKey);
    if (rows) rows.push(at);
    else byPolicy.set(at.bucketKey, [at]);
  }
  const open: PolicyLine[] = [];
  // 접수가 끝난 정책은 이미 신청한 고객이 있을 때만, 이어 갈 수 있게 맨 뒤에 남긴다.
  const over: PolicyLine[] = [];
  for (const { bucketKey, title, applyEnd, gone } of index.data.policies) {
    const all = byPolicy.get(bucketKey) ?? [];
    const mine = steps && all.filter(fits);
    const ended = gone || (applyEnd !== null && applyEnd < today);
    if (ended ? !mine?.some((at) => at.ended === null && !beforeApply(at)) : mine?.length === 0) continue;
    const closeNote = applyEnd === null ? (all.find((at) => at.closeNote !== null)?.closeNote ?? null) : null;
    (ended ? over : open).push({ bucketKey, name: title, close: applyEnd, closeNote, customers: mine && mine.length });
  }
  return [...byClose(open), ...byClose(over)];
}

export function policyCustomers(index: WorkIndex, state: WorkState, bucketKey: string): PolicyPage["customers"] {
  const steps = seenSteps(index, state);
  if (!steps) return null;
  return readyFirst(
    steps
      .filter((at) => at.bucketKey === bucketKey && fits(at))
      .map((at) => {
        const company = companyOf(index, at.customerKey);
        return { ...guidePolicy(at, company.companyName), field: company.industry };
      }),
  );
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
        name: listName(duty),
        text: todayText(duty, due ? today : duty.dueOn).title,
        open: due || !duty.customerKey ? { to: "today", jobId: duty.under ?? duty.id } : { to: "customer", customerKey: duty.customerKey },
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
    // AI가 맞는 정책을 찾는 동안은 언제 무슨 일이 생길지 모른다.
    if (place.place === "checking" || !nextOn || nextOn <= today || !ownsCompany(index, state, customerKey) || !matchesQuery(state.q, companyName)) continue;
    // 담당 · 찾는 말로 가려진 일이 그날 있어도 다른 일을 지어내지 않는다.
    if (index.dutiesByCompany.get(customerKey)?.some((duty) => duty.dueOn === nextOn)) continue;
    items.push({ id: `next:${customerKey}`, day: nextOn, kind: "talk", name: listName(place), text: nextText(place), open: { to: "customer", customerKey } });
  }

  // 같은 날은 서버가 세운 차례 그대로 둔다 — 오늘은 「오늘 할 일」 목록과 같은 차례다.
  return items.sort((a, b) => a.day.localeCompare(b.day));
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
