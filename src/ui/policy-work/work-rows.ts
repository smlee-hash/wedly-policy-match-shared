// 「컨설팅 진행 관리」 탭들의 목록과 건수 — 모두 한 묶음(`WorkData`)에서 뽑는다. 탭마다 따로 세면 같은 건의 숫자가 서로 달라진다.
import { daysBetween } from "../../customer-outcome/judgment";
import { SUPPORT_TYPE_CATEGORY } from "../../engine/support-type";
import { isProductKey } from "../../serve/policy-journey/codes";
import { inSide, type WorkSide } from "../../serve/policy-work/side";
import { DUTY_GROUPS, type DutyDone, type DutyGroup, type DutyLine } from "../../serve/policy-work/duty";
import type { WorkStage } from "../../serve/policy-work/stage";
import { caseId, casesOf, type WorkCase, type WorkCompany, type WorkData, type WorkPolicy } from "../../serve/policy-work/types";
import { dutyNames } from "./duty-text";
import { bucketOf } from "./today/today-plan";
import type { WaitingRoom } from "./screen-types";
import { FIT_INFO, RETRY_TAG, retryText } from "./work-format";
import { passesSignals, type WorkSignals } from "./work-signals";
import type { DutyWhen, ReachKey, WorkState } from "./work-state";

export interface WorkIndex {
  data: WorkData;
  companies: ReadonlyMap<string, WorkCompany>;
  /** 다른 열쇠 → 지금 열쇠. 두 고객이 함께 가진 열쇠는 어느 쪽인지 모르므로 없다. */
  byAlias: ReadonlyMap<string, string>;
  policies: ReadonlyMap<string, WorkPolicy>;
  /** 손대지 않은 정책까지 펼친 건. */
  cases: ReadonlyMap<string, WorkCase>;
  casesByCompany: ReadonlyMap<string, readonly WorkCase[]>;
  casesByPolicy: ReadonlyMap<string, readonly WorkCase[]>;
  dutiesByCompany: ReadonlyMap<string, readonly DutyLine[]>;
  /** 할 일이 관리자 몫뿐이라 이 사람에게는 보이지 않는 고객. */
  waitingAdmin: ReadonlySet<string>;
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function aliasKeys(companies: readonly WorkCompany[]): Map<string, string> {
  const found = new Map<string, string>();
  const shared = new Set<string>();
  for (const { customerKey, aliases } of companies) {
    for (const key of aliases) {
      if ((found.get(key) ?? customerKey) !== customerKey) shared.add(key);
      found.set(key, customerKey);
    }
  }
  for (const key of shared) found.delete(key);
  return found;
}

/** 주소에 적힌 고객 열쇠 → 지금 열쇠. 찾지 못하면 적힌 그대로다. */
export const companyKeyOf = (index: WorkIndex, key: string): string => (index.companies.has(key) ? key : (index.byAlias.get(key) ?? key));

/** 관리자만 저장할 수 있는 할 일은 일반 담당자의 목록·건수·캘린더 어디에도 두지 않는다. */
function withoutAdminDuties(data: WorkData): WorkData {
  if (!data.duties) return data;
  const duties = data.duties.duties.filter((duty) => duty.ownerRole !== "admin");
  // 끝낸 줄에는 역할이 없고, 관리자 몫만 사람 이름이 비어 있다.
  const doneToday = data.duties.doneToday.filter((done) => done.ownerName !== null);
  return { ...data, duties: { ...data.duties, duties, doneToday } };
}

/** 돌아보기 까닭은 결과마다 다른데 할 일 값에는 결과가 없어, 같은 도전의 건에서 싣는다. */
function withLookBackResults(data: WorkData, cases: ReadonlyMap<string, WorkCase>): WorkData {
  if (!data.duties?.duties.some((duty) => duty.kind === "look_back")) return data;
  const duties = data.duties.duties.map((duty) => {
    const item = duty.kind === "look_back" && duty.bucketKey ? cases.get(caseId(duty.customerKey, duty.bucketKey)) : undefined;
    return item?.result && item.attempt === duty.attempt ? { ...duty, facts: { ...duty.facts, result: item.result } } : duty;
  });
  return { ...data, duties: { ...data.duties, duties } };
}

/** 「담당 정하기」 줄을 뺀다. 그 아래 접힌 일은 첫 줄이 그 자리에 올라오고, 나머지는 그 줄 아래로 간다. */
export function liftFromAssigning(lines: readonly DutyLine[]): DutyLine[] {
  const gone = new Map(lines.flatMap((line) => (line.kind === "owner" ? [[line.id, line] as const] : [])));
  const heads = new Map<string, string>();
  return lines
    .filter((line) => !gone.has(line.id))
    .map((line): DutyLine => {
      const lead = line.under === undefined ? undefined : gone.get(line.under);
      if (!lead) return line;
      const head = heads.get(lead.id);
      if (head !== undefined) return { ...line, under: head };
      heads.set(lead.id, line.id);
      // 「n일째 이야기 없음」은 그 고객의 일이라 함께 옮긴다. 다른 꼬리표는 담당을 정하는 일의 것이다.
      const pill = line.pill ?? (lead.pill?.kind === "days" ? lead.pill : undefined);
      // 「연락 끊긴 고객」 묶음은 다시 연락하는 일의 자리다. 올라온 일은 그 일이 아니다.
      return { ...line, under: undefined, section: lead.section === "quiet" ? "today" : lead.section, ...(pill && { pill }) };
    });
}

/** 담당을 다른 화면에서 정하는 앱에는 「담당 정하기」를 두지 않는다. */
function withoutAssigning(data: WorkData): WorkData {
  if (!data.duties) return data;
  return { ...data, duties: { ...data.duties, duties: liftFromAssigning(data.duties.duties) } };
}

export function workIndex(all: WorkData, manager = true, assigns = true): WorkIndex {
  const mine = manager ? all : withoutAdminDuties(all);
  const shown = assigns ? mine : withoutAssigning(mine);
  const cases = casesOf(shown);
  const byId = new Map(cases.map((item) => [item.id, item]));
  const data = withLookBackResults(shown, byId);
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
    byAlias: aliasKeys(data.companies),
    policies: new Map(data.policies.map((policy) => [policy.bucketKey, policy])),
    cases: byId,
    casesByCompany,
    casesByPolicy,
    dutiesByCompany,
    waitingAdmin: new Set(
      (all.duties?.duties ?? []).flatMap((duty) => (duty.customerKey && !dutiesByCompany.has(duty.customerKey) ? [duty.customerKey] : [])),
    ),
  };
}

/** 찾는 말 — 빈칸과 대소문자 차이는 보지 않는다. */
export function matchesQuery(q: string, ...texts: (string | null | undefined)[]): boolean {
  const squash = (text: string) => text.replace(/\s+/g, "").toLowerCase();
  const needle = squash(q);
  return !needle || texts.some((text) => !!text && squash(text).includes(needle));
}

/** 담당을 골랐으면 그 사람만, 아니면 고른 소속만. */
const ofOwner = (state: Pick<WorkState, "owner" | "side">, name: string | null): boolean =>
  state.owner ? name === state.owner : inSide(state.side, name);

/**
 * 고른 소속의 목록만 남긴 색인. 찾아보기 지도와 건, 단계 줄은 그대로 둔다 —
 * 가려진 고객도 이름을 찾아야 하고, 안의 담당이 하는 일이 가려져도 다른 일을 지어내지 않아야 한다.
 */
export function sideIndex(index: WorkIndex, side: WorkSide): WorkIndex {
  if (side === "all") return index;
  const { data } = index;
  // 고객을 못 찾는 줄은 남긴다 — 읽지 못한 것을 숨기지 않는다.
  const customer = (key: string): boolean => {
    const owner = index.companies.get(companyKeyOf(index, key))?.owner;
    return owner === undefined || inSide(side, owner);
  };
  const person = (row: { ownerName: string | null }) => inSide(side, row.ownerName);
  const failed = <T extends { customerKey: string }>(list: readonly T[]): T[] => list.filter((row) => customer(row.customerKey));
  const result = data.duties;
  return {
    ...index,
    data: {
      ...data,
      companies: data.companies.filter((company) => inSide(side, company.owner)),
      duties: result && {
        ...result,
        duties: result.duties.filter(person),
        doneToday: result.doneToday.filter(person),
        checking: result.checking.filter(person),
        ...(result.places && { places: result.places.filter(person) }),
        noDuty: result.noDuty.filter(customer),
        // 담당이 없는 고객은 위들리 몫이다.
        noOwner: inSide(side, null) ? result.noOwner : [],
        failed: failed(result.failed),
      },
      failed: failed(data.failed),
      noFits: {
        ...data.noFits,
        policies: Object.fromEntries(
          Object.entries(data.noFits.policies).map(([bucket, owners]) => [
            bucket,
            Object.fromEntries(Object.entries(owners).filter(([name]) => inSide(side, name))),
          ]),
        ),
      },
    },
  };
}

/** 고른 담당의 고객인가. 담당을 고르지 않았으면 고른 소속의 고객 전부. */
export function ownsCompany(index: WorkIndex, state: WorkState, customerKey: string): boolean {
  const company = index.companies.get(customerKey);
  return !!company && ofOwner(state, company.owner);
}

const CASE_KINDS: readonly string[] = ["guide", "answer", "apply", "review", "look_back", "link"];
/** 정책 건에 선 할 일인가. 아니면 고객 할 일이고 같은 묶음에서는 먼저다. */
export const isCaseDuty = (duty: Pick<DutyLine, "kind">): boolean => CASE_KINDS.includes(duty.kind);
const STAGE_KINDS: readonly string[] = ["guide", "answer", "apply", "review", "look_back"];
/** 단계 저장으로 끝나는 할 일인가. 첫 안내 · 계약 · 청구 · 자료 받기 · 기록 잇기는 할 일 판에서 끝낸다. */
export const isStageDuty = (kind: string): boolean => STAGE_KINDS.includes(kind);
/** 한 건 화면이 제 줄로 붙드는 할 일 — 단계 할 일과 그 정책의 첫 안내(그 건의 안내를 저장하면 함께 끝난다). */
export const isBenchDuty = (kind: string): boolean => isStageDuty(kind) || kind === "first_guide";
/** 고객 할 일은 할 일 이름으로도 찾는다(tool-02). */
const searchName = (kind: string): string | null => (CASE_KINDS.includes(kind) ? null : dutyNames(kind).title);

/** 할 일은 고객의 담당이 아니라 할 사람으로 거른다 — 외부 컨설턴트 고객은 안의 확인 담당이 한다. */
export const dutyShown = (state: WorkState, duty: DutyLine): boolean =>
  ofOwner(state, duty.ownerName) && matchesQuery(state.q, duty.companyName, duty.policyTitle, searchName(duty.kind));

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const nullsLast = (a: string | null, b: string | null): number => (a === null || b === null ? Number(a === null) - Number(b === null) : byText(a, b));
const byDue = (a: DutyLine, b: DutyLine): number => byText(a.dueOn, b.dueOn) || nullsLast(a.dueAt, b.dueAt) || byText(a.id, b.id);

/** 「오늘」 안의 차례. 캘린더도 같은 차례를 쓴다. */
export const compareToday = (a: DutyLine, b: DutyLine): number =>
  DUTY_GROUPS.indexOf(a.group) - DUTY_GROUPS.indexOf(b.group) ||
  Number(isCaseDuty(a)) - Number(isCaseDuty(b)) ||
  nullsLast(a.applyEnd, b.applyEnd) ||
  byText(a.dueOn, b.dueOn) ||
  nullsLast(a.dueAt, b.dueAt) ||
  a.companyName.localeCompare(b.companyName, "ko") ||
  byText(a.id, b.id);

export interface TodayGroups {
  late: DutyLine[];
  today: { group: DutyGroup; lines: DutyLine[] }[];
  soon: DutyLine[];
  /** 오늘 저장해 오늘 할 일에서 빠진 것. */
  done: DutyDone[];
  /** `done` 가운데 끝낸 일로 세는 것. 정책 건을 미루거나 막혔다고 적은 것은 빼고, 전화를 안 받은 것은 센다. */
  finished: DutyDone[];
  /** 오늘 한 번이라도 저장한 할 일. 저장하고도 오늘 일로 남은 줄까지 든다. */
  saved: ReadonlySet<string>;
}

const whenOf = (dueOn: string, today: string): DutyWhen => {
  const left = daysBetween(today, dueOn);
  return left < 0 ? "late" : left === 0 ? "today" : left <= 7 ? "soon" : "later";
};

/** 「오늘 할 일」 목록에 나오는 줄인가. 7일보다 뒤인 일은 뒤로 미룬 것도 고객사 · 정책 · 캘린더 탭에서 본다. */
const inTodayList = (state: WorkState, duty: DutyLine, today: string): boolean =>
  dutyShown(state, duty) && whenOf(duty.dueOn, today) !== "later";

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

  const open = new Set(result.duties.filter((duty) => duty.dueOn <= today).map((duty) => duty.id));
  const unanswered = new Set(result.duties.filter((duty) => duty.reason === "not_answered").map((duty) => duty.id));
  const done = result.doneToday.filter(
    (entry) =>
      !open.has(entry.id) &&
      ofOwner(state, entry.ownerName) &&
      matchesQuery(state.q, entry.companyName, entry.bucketKey ? index.policies.get(entry.bucketKey)?.title : null, searchName(entry.kind)),
  );
  return {
    late: by.late,
    today: DUTY_GROUPS.map((group) => ({ group, lines: by.today.filter((duty) => duty.group === group) })).filter((g) => g.lines.length > 0),
    soon: by.soon,
    saved: new Set(result.doneToday.map((entry) => entry.id)),
    done,
    finished: done.filter((entry) => entry.againOn === null || !isStageDuty(entry.kind) || unanswered.has(entry.id)),
  };
}

/** 밀림과 오늘을 위에서부터 한 줄로. */
const queueOf = (groups: TodayGroups): DutyLine[] => [...groups.late, ...groups.today.flatMap((g) => g.lines)];

/** 답을 기다리는 팀채팅방 — 고객사마다 가장 오래 기다린 방 하나. 목록과 건수가 이것을 함께 센다. */
export function waitingRooms(rooms: readonly WaitingRoom[], state: Pick<WorkState, "owner" | "q" | "side">): WaitingRoom[] {
  const longest = new Map<string, WaitingRoom>();
  for (const room of rooms) {
    if (state.owner ? !room.ownerName.split(",").some((name) => name.trim() === state.owner) : !inSide(state.side, room.ownerName)) continue;
    if (!matchesQuery(state.q, room.companyName)) continue;
    const key = room.customerKey ?? room.companyName;
    if (room.waitedMinutes > (longest.get(key)?.waitedMinutes ?? -1)) longest.set(key, room);
  }
  return [...longest.values()].sort((a, b) => b.waitedMinutes - a.waitedMinutes);
}

/** 맨 위 「지금 할 일 하나」. */
export const nextDuty = (groups: TodayGroups): DutyLine | null => queueOf(groups)[0] ?? null;

/** 방금 끝낸 줄 다음에 열 줄과 남은 건수. `groups` 는 저장하기 전의 목록이다. */
export function afterSaved(groups: TodayGroups, id: string): { next: DutyLine | null; left: number } {
  const queue = queueOf(groups);
  const from = Math.max(queue.findIndex((duty) => duty.id === id), 0);
  const rest = queue.filter((duty) => duty.id !== id);
  // 그 자리부터 돌되 오늘 아직 저장하지 않은 줄이 먼저다(foot-04).
  const order = [...rest.slice(from), ...rest.slice(0, from)];
  return { next: order.find((duty) => !groups.saved.has(duty.id)) ?? order[0] ?? null, left: rest.length };
}

/** 자료를 받아야 정해지는 건은 안내 전까지만 따로 센다. 고객 답 단계부터는 맞는 정책이다. */
export const waitsForMaterials = (item: WorkCase): boolean => item.fit === "need-materials" && item.stage <= 2;

/** 맞는 정책 — 안내 전에는 AI가 신청할 수 있다고 한 건만, 고객 답 단계부터는 모두다. 판정하지 못한 건을 맞는 정책으로 세지 않는다. */
export const isSure = (item: WorkCase): boolean => item.stage > 2 || item.fit === "can-apply";

/** 안내 전인데 AI가 아직 조건을 확인하는 건. */
const isReading = (item: WorkCase): boolean => item.stage <= 2 && item.fit === "reading";

/** AI 가 아직 확인하는 동안 「0건」 · 「없음」 대신 적는 말. */
export const CHECKING_TEXT = "AI가 맞는 정책을 확인하고 있습니다";

/** 안내할 정책이 없는 고객의 빈 자리에 적는 말. */
export const noPolicyText = (company: WorkCompany | undefined): string => (company?.checking ? CHECKING_TEXT : "아직 안내할 정책이 없어요");

/** 이 정책이 맞는지 AI 가 아직 확인하는 고객사가 있나. */
export const seeksCompanies = (index: WorkIndex, bucketKey: string): boolean => index.data.reading.some((policy) => policy.bucketKey === bucketKey);

/** 고객 한 곳의 「맞는 정책」 수. */
export const fitCount = (index: WorkIndex, customerKey: string): number => (index.casesByCompany.get(customerKey) ?? []).filter(isSure).length;

/** 고객 상세 창에 넘기는 값. 확인하는 중의 0건은 넘기지 않는다 — 창이 「0건」이라고 적으면 틀린 말이다. */
export function companyFacts(index: WorkIndex, company: WorkCompany): { fits?: number } {
  const fits = fitCount(index, company.customerKey);
  return fits === 0 && company.checking ? {} : { fits };
}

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

/** 할 일이 걸리지 않은, 끝나지 않은 건의 까닭. */
const IDLE_WHY: Record<WorkStage, string> = {
  1: "앞선 정책부터 안내합니다. 차례가 되면 나옵니다",
  2: "앞선 정책부터 안내합니다. 차례가 되면 나옵니다",
  3: "안내했고 고객 답을 못 들었습니다",
  4: "신청하기로 했습니다. 아직 신청하지 않았습니다",
  5: "심사 결과를 기다립니다",
  6: "결과 뒤 돌아보기가 비어 있습니다",
};

/** 다시 도전은 고객 답이 아니라 담당자가 정한 것이라 「신청하기로 했습니다」로 적지 않는다. */
export const idleWhy = (item: WorkCase): string => {
  if (!isSure(item)) return FIT_INFO[item.fit].title;
  // 안내 할 일은 단계 줄에서 나온다. 손대지 않은 상품에는 그 줄이 저절로 생기지 않는다.
  if (item.journeyId === null && isProductKey(item.bucketKey)) return "상시 접수라 정해진 차례가 없습니다. 눌러서 안내하세요";
  return item.stage === 4 && item.retry ? [RETRY_TAG, retryText(item.retry)].filter(Boolean).join(" · ") : IDLE_WHY[item.stage];
};

/**
 * 할 일이 걸리지 않아 안내 기한이 없는 건 — 「아직 차례 아님」에 둔다. 캘린더의 「날짜 없음」도 이 안에서만 센다.
 * 맞는 정책인지 아직 정해지지 않은 건, 접수가 끝나 신청할 수 없는 건, 관리자가 담당을 정하는 중인 고객은 뺀다.
 */
export function waitingCases(index: WorkIndex, state: WorkState, today: string): WorkCase[] {
  if (!index.data.duties) return [];
  // 소속에 가려진 일이 걸린 건도 「차례 아님」이 아니다.
  const worked = new Set([...index.dutiesByCompany.values()].flat().flatMap((duty) => (duty.bucketKey ? [caseId(duty.customerKey, duty.bucketKey)] : [])));
  const names = (item: WorkCase) => [index.companies.get(item.customerKey)!.companyName, index.policies.get(item.bucketKey)?.title ?? ""] as const;
  return [...index.cases.values()]
    .filter((item) => {
      if (item.finished || !isSure(item) || worked.has(item.id) || index.waitingAdmin.has(item.customerKey)) return false;
      const policy = index.policies.get(item.bucketKey);
      if (item.stage <= 4 && (policy?.gone || (!!policy?.applyEnd && policy.applyEnd < today))) return false;
      return ownsCompany(index, state, item.customerKey) && matchesQuery(state.q, ...names(item));
    })
    .sort((a, b) => names(a)[0].localeCompare(names(b)[0], "ko") || names(a)[1].localeCompare(names(b)[1], "ko"));
}

/** AI 가 맞는 정책을 확인하고 있어 안내할 일을 아직 내지 않은 고객 — 「곧 할 일」에 남긴다. 할 일처럼 할 사람으로 거르고, 담당을 정하는 중인 고객은 뺀다. */
export const checkingCompanies = (index: WorkIndex, state: WorkState): WorkCompany[] =>
  (index.data.duties?.checking ?? []).flatMap(({ customerKey, ownerName }) => {
    const company = index.companies.get(customerKey);
    return company && ownerName !== null && ofOwner(state, ownerName) ? [company] : [];
  });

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
  /** AI가 아직 조건을 확인하는 정책 수. */
  reading: number;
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
    const sure = cases.filter(isSure);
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
        materials: cases.filter(waitsForMaterials).length,
        reading: cases.filter(isReading).length,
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

export interface PolicyCases {
  sure: WorkCase[];
  materials: WorkCase[];
  reading: WorkCase[];
  notFit: WorkCase[];
}

/** 정책 한 건의 고객사들. 맞는 곳이 아니면 까닭별로 따로 준다 — 진행하던 건을 말없이 빼지 않는다. */
export function policyCases(index: WorkIndex, state: WorkState, bucketKey: string): PolicyCases {
  const cases = (index.casesByPolicy.get(bucketKey) ?? []).filter((item) => ownsCompany(index, state, item.customerKey));
  return {
    sure: cases.filter(isSure),
    materials: cases.filter(waitsForMaterials),
    reading: cases.filter(isReading),
    notFit: cases.filter((item) => item.stage <= 2 && item.fit === "not-fit"),
  };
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
  reading: number;
}

/** 접수가 끝난 정책은 진행 중인 건이 있을 때만, 이어 갈 수 있게 맨 뒤에 남긴다(pol-01). */
const POLICY_GROUPS: readonly PolicyGroupKey[] = ["soon", "later", "always", "closed"];
const groupOf = (dDay: number | null): PolicyGroupKey => (dDay === null ? "always" : dDay < 0 ? "closed" : dDay <= 7 ? "soon" : "later");
/** 자부담 없는 현금 지원 → 정책자금 · 그 밖 → 현금이 아닌 지원. */
const supportRank = (supportType: string | null): number => (supportType === "cashFree" ? 0 : supportType === "nonCash" ? 2 : 1);

export function policyRows(index: WorkIndex, state: WorkState, today: string): { key: PolicyGroupKey; rows: PolicyRow[] }[] {
  const rows = index.data.policies.flatMap((policy): PolicyRow[] => {
    if (!isPolicyKind(policy, state.policyKind)) return [];
    const { sure, materials, reading, notFit } = policyCases(index, state, policy.bucketKey);
    const cases = [...sure, ...materials, ...reading, ...notFit];
    const names = cases.map((item) => index.companies.get(item.customerKey)?.companyName);
    const ended = policy.gone || (policy.applyEnd !== null && policy.applyEnd < today);
    if (ended && !cases.some((item) => !item.finished)) return [];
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
        reading: reading.length,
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
  // 접수 목록에서 빠진 정책은 마감일을 몰라도 「상시 접수」가 아니다.
  return POLICY_GROUPS.map((key) => ({ key, rows: rows.filter((row) => (row.policy.gone ? "closed" : groupOf(row.dDay)) === key) })).filter(
    (g) => g.rows.length > 0,
  );
}

export interface TabCounts {
  /** 밀림 + 오늘. 읽지 못했으면 null. */
  today: number | null;
  company: number;
  policy: number;
}

export function tabCounts(index: WorkIndex, state: WorkState, today: string, signals?: WorkSignals | null): TabCounts {
  // 「오늘 할 일」 딱지는 찾는 말로 바뀌지 않고, 화면의 「n건 남음」처럼 정리할 기록과 담당 정하기를 빼고 센다.
  const groups = todayGroups(index, { ...state, q: "" }, today);
  return {
    today: groups && queueOf(groups).filter((line) => !["rec", "owner"].includes(bucketOf(line))).length,
    company: companyRows(index, state, signals).length,
    policy: policyRows(index, state, today).reduce((sum, g) => sum + g.rows.length, 0),
  };
}

export interface ManagerGaps {
  /** 할 일을 읽지 못했으면 고객 수 둘은 null. */
  noDuty: number | null;
  noOwner: number | null;
  reading: number;
}

export function managerGaps(data: WorkData): ManagerGaps {
  const customers = (keys: readonly string[] | undefined): number | null => (keys ? keys.filter(Boolean).length : null);
  return {
    noDuty: customers(data.duties?.noDuty),
    noOwner: customers(data.duties?.noOwner),
    reading: data.reading.length,
  };
}
