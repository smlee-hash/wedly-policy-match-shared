// 「컨설팅 진행 관리」 한 묶음(`WorkData`)을 네 탭과 길잡이가 받는 값으로 바꾼다. 못 읽은 것은 null 이고 0건과 다르다.
import { CUSTOMER_STAGES, POLICY_STEPS, type PolicyAt } from "../../../serve/policy-duty/today-types";
import type { DutyGroup } from "../../../serve/policy-work/duty";
import type { WorkCompany } from "../../../serve/policy-work/types";
import { CUSTOMER_STAGE_LABEL, dutyText, policyStepLabel } from "../duty-text";
import { dutyShown, matchesQuery, ownsCompany, type WorkIndex } from "../work-rows";
import type { WorkState } from "../work-state";
import { daysLeft } from "./guide-format";
import type { CalendarItem, CustomerLine, CustomerPage, Day, GuideLack, GuidePolicy, PolicyLine, PolicyPage, StepNo, WorkKind } from "./guide-types";
import { closeItem } from "./month";
import { KIND_ORDER } from "./parts";
import { byClose } from "./verdict";

const stepNo = (at: PolicyAt): StepNo => (POLICY_STEPS.indexOf(at.step) + 1) as StepNo;
const beforeApply = (at: PolicyAt): boolean => at.ended === null && stepNo(at) <= 4;

export function guidePolicy(at: PolicyAt, customerName: string): GuidePolicy {
  const total = at.conds === null || at.papers === null ? null : at.conds + at.papers;
  const asks = at.answers.map(({ key, name, why, ask, more }): GuideLack => ({ kind: "ask", id: key, short: name, name, why, ask: { q: ask, more, good: "답 들음", bad: null } }));
  const papers = at.docs
    .filter((doc) => !doc.got)
    .map(({ key, name, why, source, how, look }): GuideLack => ({ kind: "paper", id: key, short: name, name, why, paper: { from: source, how, look } }));
  return {
    customerKey: at.customerKey,
    customerName,
    bucketKey: at.bucketKey,
    name: at.name,
    amount: at.amount,
    close: at.closeOn,
    // 통합 B 가 까닭 칸을 넣으면 잇는다
    closeNote: null,
    start: at.prep?.startOn ?? null,
    total,
    lacks: [...asks, ...papers],
    allRead: total !== null,
    step: stepNo(at),
    stepName: policyStepLabel(at.step, at.pays),
    blocked: at.ended === "not_fit" ? "신청 조건이 맞지 않습니다." : at.ended === "closed" ? "접수가 끝났습니다." : null,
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
  return [...latest.values()];
}

/** 볼 수 있는 고객의 정책 건. 읽지 못했으면 null. */
const seenSteps = (index: WorkIndex, state: WorkState): PolicyAt[] | null => latestSteps(index)?.filter((at) => ownsCompany(index, state, at.customerKey)) ?? null;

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
    const later = ahead ? { day: ahead.dueOn, text: dutyText(ahead).title } : place?.nextOn ? { day: place.nextOn, text: "다시 연락하기" } : null;
    const stage = result?.stages?.[key];
    return {
      key,
      name: company.companyName,
      field: company.industry,
      stage: stage ? CUSTOMER_STAGES.indexOf(stage) + 1 : null,
      stageName: stage ? CUSTOMER_STAGE_LABEL[stage] : null,
      today: now ? { jobId: now.id, title: dutyText(now).title } : null,
      next: now ? null : later,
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
  const mine = latestSteps(index)?.filter((at) => at.customerKey === key && at.ended === null) ?? null;
  return {
    line,
    people: company.employees ?? null,
    beforeInterview: line.stage === 1 || line.stage === 2,
    // 이 고객을 못 읽었는데 0건이면 「없음」이 아니라 「못 읽음」이다.
    policies: mine === null || (line.unread && mine.length === 0) ? null : byClose(mine.map((at) => guidePolicy(at, company.companyName))),
    checking: company.checking,
    noFits,
  };
}

export function policyLines(index: WorkIndex, state: WorkState, today: Day): PolicyLine[] {
  const steps = seenSteps(index, state);
  const lines = index.data.policies.flatMap((policy): PolicyLine[] => {
    const { bucketKey, title, applyEnd } = policy;
    if (policy.gone || (applyEnd !== null && applyEnd < today)) return [];
    const customers = steps && steps.filter((at) => at.bucketKey === bucketKey && at.ended === null).length;
    // 통합 B 가 까닭 칸을 넣으면 잇는다
    return customers === 0 ? [] : [{ bucketKey, name: title, close: applyEnd, closeNote: null, customers }];
  });
  return byClose(lines);
}

export function policyCustomers(index: WorkIndex, state: WorkState, bucketKey: string): PolicyPage["customers"] {
  const steps = seenSteps(index, state);
  if (!steps) return null;
  const rank = (row: GuidePolicy): number => (row.blocked ? 2 : row.step >= 5 ? 1 : 0);
  return steps
    .filter((at) => at.bucketKey === bucketKey && (at.ended === null || at.ended === "not_fit" || at.ended === "closed"))
    .map((at) => {
      const company = companyOf(index, at.customerKey);
      return { ...guidePolicy(at, company.companyName), field: company.industry };
    })
    .sort((a, b) => rank(a) - rank(b) || a.lacks.length - b.lacks.length);
}

const GROUP_KIND: Record<DutyGroup, WorkKind> = { start: "talk", policy: "apply", contact: "talk", money: "money", fill: "docs" };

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

  for (const { customerKey, companyName, nextOn } of result.places ?? []) {
    if (!nextOn || nextOn <= today || !ownsCompany(index, state, customerKey) || !matchesQuery(state.q, companyName)) continue;
    // 담당 · 찾는 말로 가려진 일이 그날 있어도 「다시 연락하기」를 지어내지 않는다.
    if (result.duties.some((duty) => duty.customerKey === customerKey && duty.dueOn === nextOn)) continue;
    items.push({ id: `next:${customerKey}`, day: nextOn, kind: "talk", name: companyName, text: "다시 연락하기", open: { to: "customer", customerKey } });
  }

  return items.sort((a, b) => a.day.localeCompare(b.day) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

export function soonPolicies(index: WorkIndex, state: WorkState, today: Day): GuidePolicy[] | null {
  const steps = seenSteps(index, state);
  if (!steps) return null;
  const soon = steps.filter((at) => {
    if (!beforeApply(at) || !at.closeOn) return false;
    const left = daysLeft(at.closeOn, today);
    return left >= 0 && left <= 14;
  });
  return byClose(soon.map((at) => guidePolicy(at, companyOf(index, at.customerKey).companyName)));
}
