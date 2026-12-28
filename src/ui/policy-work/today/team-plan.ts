// 대표 · 팀장 화면의 셈 — 고객이 지금 있는 단계, 손대야 할 곳, 컨설턴트별 오늘.
import { daysBetween, isValidDate } from "../../../customer-outcome/judgment";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCase } from "../../../serve/policy-work/types";
import type { WorkSignals } from "../work-signals";
import type { WorkState } from "../work-state";
import { companyKeyOf, todayGroups, type WorkIndex } from "../work-rows";
import type { TodayLine } from "./today-line";
import { STEP_NAMES, stepOf } from "./today-look";
import { bucketOf, closesToday, isLate, todayPlan } from "./today-plan";

/** 고객 한 곳에 걸린 성공보수. 금액을 아는 것만 더했다. */
export interface Stake {
  sum: number;
  known: number;
  total: number;
}

export interface TeamStop {
  line: DutyLine;
  /** 1(연락)~7(성공보수). */
  step: number;
  /** 며칠째 멈췄나. 아직 기한이 안 지났으면 0. */
  days: number;
  /** 오늘 신청이 마감된다. */
  closing: boolean;
  /** 팀장에게 물어봐 두고 기다린다. */
  blocked: boolean;
  /** 같은 고객에게 이 일 말고 더 손대야 할 일. */
  more: number;
  /** 모르면 null. */
  stake: number | null;
}

export interface TeamStep {
  step: number;
  name: string;
  count: number;
  /** 금액을 아는 고객이 없으면 null. `known` 은 금액을 아는 고객 수. */
  stake: { sum: number; known: number } | null;
  status: string;
  stop: boolean;
  /** 멈춘 단계는 아니지만 기한이 지난 일이 있다. */
  late: boolean;
}

export interface TeamOwner {
  name: string;
  finished: number;
  total: number;
  /** 할 일을 읽지 못했으면 null. */
  late: number | null;
  missed: number | null;
  customers: number;
  /** 이번 달 받은 성공보수. 아직 모르면 null. */
  paid: number | null;
}

export interface TeamPlan {
  today: { finished: number; total: number; late: number } | null;
  missed: number | null;
  /** 할 일을 읽지 못했으면 빈 목록. */
  steps: TeamStep[];
  stops: TeamStop[];
  owners: TeamOwner[];
  ownerless: DutyLine[];
}

export interface TeamInput {
  index: WorkIndex;
  state: WorkState;
  today: string;
  now: string;
  signals: WorkSignals | null | undefined;
  /** 고객 번호마다 걸린 성공보수. 받지 못했으면 null. */
  stakes: Readonly<Record<string, Stake>> | null;
  /** 이번 달 받은 성공보수. 받지 못했으면 null. */
  fees: { rows: readonly { name: string; amount: number }[] } | null;
}

/** 이보다 오래되면 멈춘 단계다. 돈은 들어오는 데 시간이 걸려 더 기다린다. */
const limitOf = (step: number): number => (step >= 6 ? 14 : 7);
/** 돈이 들어오기를 기다리는 일. */
const WAITS_MONEY = ["received", "paid"];

/** 담당 이름이 없는 일만 남긴다. 고객사와 이어지지 않은 통화처럼 관리자가 처리할 일이다. 「담당 정하기」는 따로 보인다. */
export function looseIndex(index: WorkIndex): WorkIndex {
  const { duties: result } = index.data;
  if (!result) return index;
  const duties = result.duties.filter((line) => !line.ownerName && bucketOf(line) !== "owner");
  return { ...index, data: { ...index.data, duties: { ...result, duties, doneToday: result.doneToday.filter((done) => !done.ownerName) } } };
}

/** 멈춘 날수를 세기 시작하는 날. 청구서는 보낸 날부터 센다. */
function stoppedFrom(line: DutyLine): string {
  const { claimedOn } = line.facts;
  return line.kind === "paid" && typeof claimedOn === "string" && isValidDate(claimedOn) && claimedOn < line.dueOn ? claimedOn : line.dueOn;
}

/** `needed` 는 지금 손대야 하는 일이라는 뜻이다. 가장 급한 일이 아니면 나머지도 아니다. */
type Urgent = Pick<TeamStop, "line" | "days" | "closing" | "blocked"> & { needed: boolean };
function urgencyOf(line: DutyLine, today: string): Urgent {
  const late = isLate(line, today);
  const passed = Math.max(0, daysBetween(stoppedFrom(line), today));
  const unpaid = line.kind === "paid" && passed > limitOf(7);
  const closing = closesToday(line, today);
  const blocked = Boolean((line as TodayLine).blocked);
  return { line, days: late || unpaid ? passed : 0, closing, blocked, needed: line.dueOn < today || unpaid || closing || blocked };
}
/** 오늘 마감 → 물어봐 둔 일 → 오래 멈춘 일 → 기한이 이른 일. */
const compareUrgent = (a: Urgent, b: Urgent): number =>
  Number(b.closing) - Number(a.closing) || Number(b.blocked) - Number(a.blocked) || b.days - a.days || a.line.dueOn.localeCompare(b.line.dueOn) || a.line.id.localeCompare(b.line.id);
const compareStops = (a: TeamStop, b: TeamStop): number => b.days - a.days || Number(b.closing) - Number(a.closing) || a.line.companyName.localeCompare(b.line.companyName, "ko");

/** 할 일이 없는 고객은 안 끝난 정책 가운데 가장 앞선 자리. 뽑힌 뒤에는 돈을 기다린다. */
const caseStep = (cases: readonly WorkCase[]): number => Math.max(1, ...cases.filter((item) => !item.finished).map((item) => (item.stage === 6 ? 6 : stepOf("", item.stage))));

function statusOf(step: number, stops: readonly TeamStop[], checks: number, customers: number): Pick<TeamStep, "status" | "stop" | "late"> {
  const over = stops.filter((stop) => stop.days > limitOf(step));
  if (over.length > 0) {
    const unpaid = over.every((stop) => WAITS_MONEY.includes(stop.line.kind));
    return { status: `${over.length}곳이 ${limitOf(step)}일 넘게 ${unpaid ? "안 들어옴" : "멈춤"}`, stop: true, late: true };
  }
  const count = (test: (stop: TeamStop) => boolean): number => stops.filter(test).length;
  const blocked = count((stop) => stop.blocked);
  if (blocked > 0) return { status: `${blocked}곳이 답을 기다려요`, stop: true, late: false };
  const closing = count((stop) => stop.closing);
  if (closing > 0) return { status: `${closing}곳이 오늘 마감`, stop: false, late: false };
  const late = count((stop) => stop.days > 0);
  if (late > 0) return { status: `${late}곳이 늦었어요`, stop: false, late: true };
  if (stops.length > 0) return { status: `${stops.length}곳이 오늘 할 차례`, stop: false, late: false };
  const calm = customers > 0 ? "잘 가고 있어요" : "지금은 없어요";
  return { status: checks > 0 ? `오늘 ${checks}곳 결과 확인` : calm, stop: false, late: false };
}

function push<T>(into: Map<string, T[]>, key: string, value: T): void {
  const own = into.get(key);
  if (own) own.push(value);
  else into.set(key, [value]);
}

export function teamPlan({ index, state, today, now, signals, stakes, fees }: TeamInput): TeamPlan {
  const { duties: result } = index.data;
  const planOf = (owner: string, from = index) => {
    const groups = todayGroups(from, { ...state, q: "", when: null, owner }, today);
    return groups && todayPlan(groups, today, now);
  };
  // 신호를 넘기지 않는 앱에서도 끝난 고객을 뺄 수 있게 서버가 알린 것을 함께 본다.
  const over = new Set(result?.finished?.map((key) => companyKeyOf(index, key)));
  const customers = index.data.companies.filter(({ customerKey }) => !over.has(customerKey) && !signals?.byCustomer[customerKey]?.done);

  const byCustomer = new Map<string, Urgent[]>();
  const noContract = new Set<string>();
  const missedKeys = new Set(result?.noDuty.filter(Boolean).map((key) => companyKeyOf(index, key)));
  for (const line of result?.duties ?? []) {
    const key = companyKeyOf(index, line.customerKey);
    if (line.kind === "deal") noContract.add(key);
    // 고객사를 모르는 약속은 서로 다른 고객으로 센다.
    if (line.kind === "promise" && isLate(line, today)) missedKeys.add(key || line.id);
    const bucket = bucketOf(line);
    if (bucket !== "rec" && bucket !== "owner") push(byCustomer, key, urgencyOf(line, today));
  }

  const stops: TeamStop[] = [];
  const members = STEP_NAMES.map((): string[] => []);
  const checks = STEP_NAMES.map(() => 0);
  const place = (key: string): void => {
    const cases = index.casesByCompany.get(key) ?? [];
    const urgent = [...(byCustomer.get(key) ?? [])].sort(compareUrgent);
    const [first] = urgent;
    let step = caseStep(cases);
    if (first) {
      const { line } = first;
      step = stepOf(line.kind, cases.find((item) => item.bucketKey === line.bucketKey)?.stage ?? null);
    }
    if (step === 1 && noContract.has(key) && !urgent.some(({ line }) => line.kind === "first_contact")) step = 2;
    members[step - 1].push(key);
    if (!first) return;
    if (first.line.kind === "review" && first.line.dueOn === today) checks[step - 1] += 1;
    if (!first.needed) return;
    const stake = stakes?.[key];
    stops.push({
      line: first.line,
      step,
      days: first.days,
      closing: first.closing,
      blocked: first.blocked,
      more: urgent.filter((other) => other.needed).length - 1,
      stake: stake && stake.known > 0 ? stake.sum : null,
    });
  };
  const known = new Set(customers.map((company) => company.customerKey));
  for (const key of known) place(key);
  // 고객 목록에 없거나 끝난 고객이라도 할 일이 남아 있으면 빠뜨리지 않는다.
  for (const key of byCustomer.keys()) if (key && !known.has(key)) place(key);
  const stakeOf = (keys: readonly string[]): TeamStep["stake"] => {
    const own = keys.flatMap((key) => stakes?.[key] ?? []).filter((stake) => stake.known > 0);
    return own.length > 0 ? { sum: own.reduce((sum, stake) => sum + stake.sum, 0), known: own.length } : null;
  };
  const steps = STEP_NAMES.map((name, at): TeamStep => {
    const step = at + 1;
    const own = stops.filter((stop) => stop.step === step);
    return { step, name, count: members[at].length, stake: stakeOf(members[at]), ...statusOf(step, own, checks[at], members[at].length) };
  });

  // 고객사와 이어지지 않은 일은 고객 수에는 안 넣고 줄로만 보인다.
  for (const { needed, ...urgent } of byCustomer.get("") ?? []) if (needed) stops.push({ ...urgent, step: stepOf(urgent.line.kind, null), more: 0, stake: null });
  stops.sort(compareStops);

  const loose = looseIndex(index);
  const count = new Map<string, number>();
  for (const { owner } of customers) if (owner) count.set(owner, (count.get(owner) ?? 0) + 1);
  const missedBy = new Map<string, number>();
  for (const key of missedKeys) {
    const owner = index.companies.get(key)?.owner ?? "";
    missedBy.set(owner, (missedBy.get(owner) ?? 0) + 1);
  }
  const paid = new Map(fees?.rows.map((row) => [row.name, row.amount]));
  const names = new Set([
    ...count.keys(),
    ...(result?.duties ?? []).filter((line) => bucketOf(line) !== "owner").flatMap((line) => line.ownerName || []),
    ...(result?.doneToday ?? []).flatMap((done) => done.ownerName || []),
    ...[...paid].flatMap(([name, amount]) => (amount > 0 ? name : [])),
    ...(loose.data.duties?.duties.some((line) => line.dueOn <= today) ? [""] : []),
  ]);
  const owners = [...names].map((name): TeamOwner => {
    const plan = name ? planOf(name) : planOf("", loose);
    return {
      name,
      finished: plan?.finished ?? 0,
      total: plan?.total ?? 0,
      late: plan && plan.late,
      missed: result && (missedBy.get(name) ?? 0),
      customers: count.get(name) ?? 0,
      // 담당 없는 일은 사람이 아니라서 받은 돈이 없으면 0원이라고 적지 않는다.
      paid: fees && (paid.get(name) || (name ? 0 : null)),
    };
  });
  owners.sort((a, b) => Number(!a.name) - Number(!b.name) || (b.late ?? 0) - (a.late ?? 0) || (b.missed ?? 0) - (a.missed ?? 0) || a.name.localeCompare(b.name, "ko"));

  const all = planOf("");
  return {
    today: all && { finished: all.finished, total: all.total, late: all.late },
    missed: result && missedKeys.size,
    steps: result ? steps : [],
    stops: result ? stops : [],
    owners,
    ownerless: (result?.duties ?? []).filter((line) => bucketOf(line) === "owner"),
  };
}
