// 「컨설팅 진행 관리」 탭들의 목록과 건수 — 모두 한 묶음(`WorkData`)에서 뽑는다. 탭마다 따로 세면 같은 건의 숫자가 서로 달라진다.
import { daysBetween } from "../../customer-outcome/judgment";
import { SUPPORT_TYPE_CATEGORY } from "../../engine/support-type";
import { DUTY_GROUPS, type DutyDone, type DutyGroup, type DutyLine } from "../../serve/policy-work/duty";
import type { WorkStage } from "../../serve/policy-work/stage";
import { casesOf, type WorkCase, type WorkCompany, type WorkData, type WorkPolicy } from "../../serve/policy-work/types";
import { passesSignals, type WorkSignals } from "./work-signals";
import type { DutyWhen, ReachKey, WorkState } from "./work-state";

export interface WorkIndex {
  data: WorkData;
  companies: ReadonlyMap<string, WorkCompany>;
  policies: ReadonlyMap<string, WorkPolicy>;
  /** 손대지 않은 정책까지 펼친 건. */
  cases: ReadonlyMap<string, WorkCase>;
  casesByCompany: ReadonlyMap<string, readonly WorkCase[]>;
  casesByPolicy: ReadonlyMap<string, readonly WorkCase[]>;
  dutiesByCompany: ReadonlyMap<string, readonly DutyLine[]>;
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function workIndex(data: WorkData): WorkIndex {
  const cases = casesOf(data);
  const casesByCompany = new Map<string, WorkCase[]>();
  const casesByPolicy = new Map<string, WorkCase[]>();
  for (const item of cases) {
    push(casesByCompany, item.customerKey, item);
    push(casesByPolicy, item.bucketKey, item);
  }
  const dutiesByCompany = new Map<string, DutyLine[]>();
  // 어느 고객의 통화인지 모르는 줄(고객 열쇠가 빈 글자)은 고객 아래에 두지 않는다.
  for (const duty of data.duties?.duties ?? []) if (duty.customerKey) push(dutiesByCompany, duty.customerKey, duty);
  return {
    data,
    companies: new Map(data.companies.map((company) => [company.customerKey, company])),
    policies: new Map(data.policies.map((policy) => [policy.bucketKey, policy])),
    cases: new Map(cases.map((item) => [item.id, item])),
    casesByCompany,
    casesByPolicy,
    dutiesByCompany,
  };
}

/** 찾는 말 — 빈칸과 대소문자 차이는 보지 않는다. */
export function matchesQuery(q: string, ...texts: (string | null | undefined)[]): boolean {
  const squash = (text: string) => text.replace(/\s+/g, "").toLowerCase();
  const needle = squash(q);
  return !needle || texts.some((text) => !!text && squash(text).includes(needle));
}

/** 고른 담당의 고객인가. 담당을 고르지 않았으면 전부. */
export function ownsCompany(index: WorkIndex, state: WorkState, customerKey: string): boolean {
  const company = index.companies.get(customerKey);
  return !!company && (!state.owner || company.owner === state.owner);
}

/** 할 일은 고객의 담당이 아니라 할 사람으로 거른다 — 외부 컨설턴트 고객은 안의 확인 담당이 한다. */
export const dutyShown = (state: WorkState, duty: DutyLine): boolean =>
  (!state.owner || duty.ownerName === state.owner) && matchesQuery(state.q, duty.companyName, duty.policyTitle);

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const nullsLast = (a: string | null, b: string | null): number => (a === null || b === null ? Number(a === null) - Number(b === null) : byText(a, b));
const byDue = (a: DutyLine, b: DutyLine): number => byText(a.dueOn, b.dueOn) || nullsLast(a.dueAt, b.dueAt) || byText(a.id, b.id);

/** 「오늘」 안의 차례. 캘린더도 같은 차례를 쓴다. */
export const compareToday = (a: DutyLine, b: DutyLine): number =>
  DUTY_GROUPS.indexOf(a.group) - DUTY_GROUPS.indexOf(b.group) ||
  nullsLast(a.applyEnd, b.applyEnd) ||
  byText(a.dueOn, b.dueOn) ||
  nullsLast(a.dueAt, b.dueAt) ||
  a.companyName.localeCompare(b.companyName, "ko") ||
  byText(a.id, b.id);

export interface TodayGroups {
  late: DutyLine[];
  today: { group: DutyGroup; lines: DutyLine[] }[];
  soon: DutyLine[];
  /** 뒤로 미룬 일만. 원래 7일보다 뒤인 일은 고객사 · 정책 · 캘린더 탭에서 본다. */
  later: DutyLine[];
  /** 오늘 저장해 오늘 할 일에서 빠진 것. */
  done: DutyDone[];
}

const whenOf = (dueOn: string, today: string): DutyWhen => {
  const left = daysBetween(today, dueOn);
  return left < 0 ? "late" : left === 0 ? "today" : left <= 7 ? "soon" : "later";
};

/** 「오늘 할 일」 목록에 나오는 줄인가. */
const inTodayList = (state: WorkState, duty: DutyLine, today: string): boolean =>
  dutyShown(state, duty) && (whenOf(duty.dueOn, today) !== "later" || duty.movedFrom !== null);

/** 할 일을 읽지 못했으면 null — 「할 일 없음」과 다르다. */
export function todayGroups(index: WorkIndex, state: WorkState, today: string): TodayGroups | null {
  const result = index.data.duties;
  if (!result) return null;
  const by: Record<DutyWhen, DutyLine[]> = { late: [], today: [], soon: [], later: [] };
  for (const duty of result.duties) if (inTodayList(state, duty, today)) by[whenOf(duty.dueOn, today)].push(duty);

  // 밀림은 접수 마감이 3일 안인 줄이 먼저, 그다음 오래 지난 순이다. 돌아보기는 고객이 기다리는 일이 아니라 맨 뒤다.
  const closing = (duty: DutyLine): string | null => {
    if (duty.applyEnd === null) return null;
    const left = daysBetween(today, duty.applyEnd);
    return left >= 0 && left <= 3 ? duty.applyEnd : null;
  };
  const last = (duty: DutyLine): number => Number(duty.kind === "look_back");
  by.late.sort((a, b) => last(a) - last(b) || nullsLast(closing(a), closing(b)) || byText(a.dueOn, b.dueOn) || compareToday(a, b));
  by.today.sort(compareToday);
  by.soon.sort(byDue);
  by.later.sort(byDue);

  const open = new Set(result.duties.filter((duty) => duty.dueOn <= today).map((duty) => duty.id));
  return {
    late: by.late,
    today: DUTY_GROUPS.map((group) => ({ group, lines: by.today.filter((duty) => duty.group === group) })).filter((g) => g.lines.length > 0),
    soon: by.soon,
    later: by.later,
    done: result.doneToday.filter(
      (done) =>
        !open.has(done.id) &&
        (!state.owner || done.ownerName === state.owner) &&
        matchesQuery(state.q, done.companyName, done.bucketKey ? index.policies.get(done.bucketKey)?.title : null),
    ),
  };
}

/** 밀림과 오늘을 위에서부터 한 줄로. */
const queueOf = (groups: TodayGroups): DutyLine[] => [...groups.late, ...groups.today.flatMap((g) => g.lines)];

/** 맨 위 「지금 할 일 하나」. */
export const nextDuty = (groups: TodayGroups): DutyLine | null => queueOf(groups)[0] ?? null;

/** 방금 끝낸 줄 다음에 열 줄과 남은 건수. `groups` 는 저장하기 전의 목록이다. */
export function afterSaved(groups: TodayGroups, id: string): { next: DutyLine | null; left: number } {
  const queue = queueOf(groups);
  const at = queue.findIndex((duty) => duty.id === id);
  const rest = queue.filter((duty) => duty.id !== id);
  return { next: rest[at] ?? rest[0] ?? null, left: rest.length };
}

/** 자료를 받아야 정해지는 건은 안내 전까지만 따로 센다. 고객 답 단계부터는 맞는 정책이다. */
export const waitsForMaterials = (item: WorkCase): boolean => item.fit === "need-materials" && item.stage <= 2;

/** 한 고객 안에서 급한 차례. */
const byUrgency = (a: DutyLine, b: DutyLine): number => byText(a.dueOn, b.dueOn) || compareToday(a, b);

/** 이 건의 신청 여부가 걸린 자료를 고객에게 부탁하는 할 일. */
export function askDuty(index: WorkIndex, item: WorkCase): DutyLine | null {
  if (!waitsForMaterials(item)) return null;
  const mine = (index.dutiesByCompany.get(item.customerKey) ?? []).filter((line) => line.bucketKey === null || line.bucketKey === item.bucketKey);
  return mine.filter((line) => line.asks.some((ask) => !ask.got)).sort(byUrgency)[0] ?? null;
}

/** 「찾음」 건보다 먼저 할 고객 할 일. 목록에서 볼 수 없는 할 일로는 보내지 않는다. */
export function dutyBefore(index: WorkIndex, state: WorkState, item: WorkCase): DutyLine | null {
  const first = askDuty(index, item) ?? [...(index.dutiesByCompany.get(item.customerKey) ?? [])].sort(byUrgency)[0];
  return first && first.bucketKey === null && inTodayList(state, first, index.data.today) ? first : null;
}

export interface CompanyRow {
  company: WorkCompany;
  /** 이 고객의 할 일을 다 읽지 못했다 — 「남은 일이 없습니다」로 보이면 안 된다. */
  unread: boolean;
  dutyCount: number;
  /** 가장 급한 할 일. */
  next: DutyLine | null;
  stageCounts: Record<WorkStage, number>;
  fits: number;
  toGuide: number;
  materials: number;
  /** 줄을 눌렀을 때 처음 열 건(앞서 보던 정책이 없을 때). */
  openCaseId: string | null;
}

export function companyRows(index: WorkIndex, state: WorkState, signals?: WorkSignals | null): CompanyRow[] {
  const failed = new Set([...index.data.failed, ...(index.data.duties?.failed ?? [])].map((f) => f.customerKey));
  return index.data.companies.flatMap((company) => {
    const { customerKey } = company;
    const cases = index.casesByCompany.get(customerKey) ?? [];
    const titles = cases.map((item) => index.policies.get(item.bucketKey)?.title);
    if (!ownsCompany(index, state, customerKey) || !matchesQuery(state.q, company.companyName, ...titles)) return [];
    if (signals && !passesSignals(state, signals.byCustomer[customerKey])) return [];
    const duties = index.dutiesByCompany.get(customerKey) ?? [];
    const stageCounts: Record<WorkStage, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    for (const item of cases) stageCounts[item.stage] += 1;
    const sure = cases.filter((item) => !waitsForMaterials(item));
    const furthest = cases.filter((item) => !item.finished).sort((a, b) => b.stage - a.stage)[0] ?? cases[0];
    return [
      {
        company,
        unread: index.data.duties === null || failed.has(customerKey),
        dutyCount: duties.length,
        next: [...duties].sort(byUrgency)[0] ?? null,
        stageCounts,
        fits: sure.length,
        toGuide: sure.filter((item) => item.stage <= 2).length,
        materials: cases.length - sure.length,
        openCaseId: furthest?.id ?? null,
      },
    ];
  });
}

/** 「정책」 탭 종류 거르기. 값은 분야 이름이거나 무상지원금의 지원 형태다. */
export const isPolicyKind = (policy: WorkPolicy, kind: string | null): boolean =>
  !kind || policy.category === kind || (policy.category === SUPPORT_TYPE_CATEGORY && policy.supportType === kind);

/** 신청하지 않고 끝난 건은 「신청하기로 함」부터 빼고, 안내한 기록이 없는 건은 「안내함」에서 뺀다. */
const REACHED: Record<ReachKey, (item: WorkCase) => boolean> = {
  all: () => true,
  told: (item) => item.stage >= 3 && !item.blanks.includes(2),
  yes: (item) => item.stage >= 4 && item.place !== "declined" && item.place !== "unknown",
  sent: (item) => item.stage >= 5 && item.place !== "declined" && item.place !== "unknown",
  result: (item) => item.place === "won" || item.place === "lost",
};
export const hasReached = (item: WorkCase, key: ReachKey): boolean => REACHED[key](item);

/** 정책 한 건에 맞는 고객사들. 자료를 받아야 정해지는 곳은 따로 준다. */
export function policyCases(index: WorkIndex, state: WorkState, bucketKey: string): { sure: WorkCase[]; materials: WorkCase[] } {
  const cases = (index.casesByPolicy.get(bucketKey) ?? []).filter((item) => ownsCompany(index, state, item.customerKey));
  return { sure: cases.filter((item) => !waitsForMaterials(item)), materials: cases.filter(waitsForMaterials) };
}

export type PolicyGroupKey = "soon" | "later" | "always" | "closed";

export interface PolicyRow {
  policy: WorkPolicy;
  /** 접수 마감까지 남은 날. 상시면 null. */
  dDay: number | null;
  /** 맞는 곳 · 안내함 · 신청하기로 함 · 신청함 · 결과 나옴(고객사 수). */
  reach: Record<ReachKey, number>;
  toGuide: number;
  materials: number;
}

/** 접수가 끝난 정책은 진행하던 건을 이어 갈 수 있게 맨 뒤에 남긴다. */
const POLICY_GROUPS: readonly PolicyGroupKey[] = ["soon", "later", "always", "closed"];
const groupOf = (dDay: number | null): PolicyGroupKey => (dDay === null ? "always" : dDay < 0 ? "closed" : dDay <= 7 ? "soon" : "later");
/** 자부담 없는 현금 지원 → 정책자금 · 그 밖 → 현금이 아닌 지원. */
const supportRank = (supportType: string | null): number => (supportType === "cashFree" ? 0 : supportType === "nonCash" ? 2 : 1);

export function policyRows(index: WorkIndex, state: WorkState, today: string): { key: PolicyGroupKey; rows: PolicyRow[] }[] {
  const rows = index.data.policies.flatMap((policy): PolicyRow[] => {
    if (!isPolicyKind(policy, state.policyKind)) return [];
    const { sure, materials } = policyCases(index, state, policy.bucketKey);
    const cases = [...sure, ...materials];
    const names = cases.map((item) => index.companies.get(item.customerKey)?.companyName);
    // 접수 목록에서 빠진 정책은 진행하던 건이 보일 때만 남긴다.
    if (policy.gone && cases.length === 0) return [];
    if (state.noReview && !cases.some((item) => item.stage === 6 && !item.finished)) return [];
    if (!matchesQuery(state.q, policy.title, ...names)) return [];
    const count = (key: ReachKey) => sure.filter((item) => hasReached(item, key)).length;
    return [
      {
        policy,
        dDay: policy.applyEnd === null ? null : daysBetween(today, policy.applyEnd),
        reach: { all: sure.length, told: count("told"), yes: count("yes"), sent: count("sent"), result: count("result") },
        toGuide: sure.filter((item) => item.stage <= 2).length,
        materials: materials.length,
      },
    ];
  });
  rows.sort(
    (a, b) =>
      supportRank(a.policy.supportType) - supportRank(b.policy.supportType) ||
      nullsLast(a.policy.applyEnd, b.policy.applyEnd) ||
      a.policy.title.localeCompare(b.policy.title, "ko") ||
      byText(a.policy.bucketKey, b.policy.bucketKey),
  );
  return POLICY_GROUPS.map((key) => ({ key, rows: rows.filter((row) => groupOf(row.dDay) === key) })).filter((g) => g.rows.length > 0);
}

export interface TabCounts {
  /** 밀림 + 오늘. 읽지 못했으면 null. */
  today: number | null;
  company: number;
  policy: number;
}

export function tabCounts(index: WorkIndex, state: WorkState, today: string, signals?: WorkSignals | null): TabCounts {
  // 「오늘 할 일」 딱지는 찾는 말로 바뀌지 않는다.
  const groups = todayGroups(index, { ...state, q: "" }, today);
  return {
    today: groups && queueOf(groups).length,
    company: companyRows(index, state, signals).length,
    policy: policyRows(index, state, today).reduce((sum, g) => sum + g.rows.length, 0),
  };
}

export interface ManagerGaps {
  /** 할 일을 읽지 못했으면 고객 수 셋은 null. */
  noDuty: number | null;
  noOwner: number | null;
  notJudged: number | null;
  reading: number;
}

export function managerGaps(data: WorkData): ManagerGaps {
  const customers = (keys: readonly string[] | undefined): number | null => (keys ? keys.filter(Boolean).length : null);
  return {
    noDuty: customers(data.duties?.noDuty),
    noOwner: customers(data.duties?.noOwner),
    notJudged: customers(data.duties?.notJudged),
    reading: data.reading.length,
  };
}
