// 대표 · 팀장 화면의 셈 — 고객이 지금 있는 단계와 손대야 할 곳. 컨설턴트마다 견주는 셈은 `team-people.ts`.
import { daysBetween, isValidDate } from "../../../customer-outcome/judgment";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCase, WorkCompany } from "../../../serve/policy-work/types";
import type { WorkSignals } from "../work-signals";
import { companyKeyOf, type WorkIndex } from "../work-rows";
import type { TodayLine } from "./today-line";
import { STEP_NAMES, stepOf } from "./today-look";
import { bucketOf, closesToday, isLate } from "./today-plan";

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
}

export interface TeamPlan {
  /** 할 일을 읽지 못했으면 빈 목록. */
  steps: TeamStep[];
  stops: TeamStop[];
  /** 고객 열쇠 → 지금 있는 단계(1~7). */
  seats: ReadonlyMap<string, number>;
  ownerless: DutyLine[];
}

export interface TeamInput {
  index: WorkIndex;
  today: string;
  signals: WorkSignals | null | undefined;
  /** 고객 번호마다 걸린 성공보수. 받지 못했으면 null. */
  stakes: Readonly<Record<string, Stake>> | null;
  /** 이번 달 받은 성공보수. 받지 못했으면 null. */
  fees: { rows: readonly { name: string; amount: number }[] } | null;
}

/** 이보다 오래되면 멈춘 단계다. 돈은 들어오는 데 시간이 걸려 더 기다린다. */
const limitOf = (step: number): number => (step >= 6 ? 14 : 7);

/** 담당 이름이 없는 일과 고객만 남긴다. 고객사와 이어지지 않은 통화처럼 관리자가 처리할 일이다. 「담당 정하기」는 따로 보인다. */
export function looseIndex(index: WorkIndex): WorkIndex {
  const { duties: result } = index.data;
  if (!result) return index;
  const none = result.duties.filter((line) => !line.ownerName);
  const gone = new Map(none.flatMap((line) => (bucketOf(line) === "owner" ? [[line.id, line] as const] : [])));
  // 「담당 정하기」 아래 접힌 일은 첫 줄이 그 자리에 올라오고, 나머지는 그 줄 아래로 간다.
  const heads = new Map<string, string>();
  const duties = none.filter((line) => !gone.has(line.id)).map((line): DutyLine => {
    const lead = line.under === undefined ? undefined : gone.get(line.under);
    if (!lead) return line;
    const head = heads.get(lead.id);
    if (head !== undefined) return { ...line, under: head };
    heads.set(lead.id, line.id);
    return { ...line, under: undefined, section: lead.section };
  });
  const doneToday = result.doneToday.filter((done) => !done.ownerName);
  const places = result.places?.filter((place) => !place.ownerName);
  return { ...index, data: { ...index.data, duties: { ...result, duties, doneToday, ...(places && { places }) } } };
}

/** 끝나지 않은 고객. 신호를 넘기지 않는 앱에서도 끝난 고객을 뺄 수 있게 서버가 알린 것을 함께 본다. */
export function openCompanies({ index, signals }: TeamInput): WorkCompany[] {
  const over = new Set(index.data.duties?.finished?.map((key) => companyKeyOf(index, key)));
  return index.data.companies.filter(({ customerKey }) => !over.has(customerKey) && !signals?.byCustomer[customerKey]?.done);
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

function push<T>(into: Map<string, T[]>, key: string, value: T): void {
  const own = into.get(key);
  if (own) own.push(value);
  else into.set(key, [value]);
}

export function teamPlan(input: TeamInput): TeamPlan {
  const { index, today, stakes } = input;
  const { duties: result } = index.data;
  const byCustomer = new Map<string, Urgent[]>();
  const noContract = new Set<string>();
  for (const line of result?.duties ?? []) {
    const key = companyKeyOf(index, line.customerKey);
    if (line.kind === "deal") noContract.add(key);
    const bucket = bucketOf(line);
    if (bucket !== "rec" && bucket !== "owner") push(byCustomer, key, urgencyOf(line, today));
  }

  const stops: TeamStop[] = [];
  const seats = new Map<string, number>();
  const seatOf = (key: string, first?: DutyLine): number => {
    const cases = index.casesByCompany.get(key) ?? [];
    const step = first ? stepOf(first.kind, cases.find((item) => item.bucketKey === first.bucketKey)?.stage ?? null) : caseStep(cases);
    return step === 1 && noContract.has(key) && !byCustomer.get(key)?.some(({ line }) => line.kind === "first_contact") ? 2 : step;
  };
  const place = (key: string): void => {
    const urgent = [...(byCustomer.get(key) ?? [])].sort(compareUrgent);
    const [first] = urgent;
    const step = seatOf(key, first?.line);
    seats.set(key, step);
    if (!first?.needed) return;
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
  for (const { customerKey } of openCompanies(input)) place(customerKey);
  // 고객 목록에 없거나 끝난 고객이라도 할 일이 남아 있으면 빠뜨리지 않는다.
  for (const key of byCustomer.keys()) if (key && !seats.has(key)) place(key);
  const members = STEP_NAMES.map((_, at) => [...seats].flatMap(([key, step]) => (step === at + 1 ? key : [])));
  for (const { customerKey } of result?.places ?? []) {
    const key = companyKeyOf(index, customerKey);
    if (!seats.has(key)) seats.set(key, seatOf(key));
  }
  const stakeOf = (keys: readonly string[]): TeamStep["stake"] => {
    const own = keys.flatMap((key) => stakes?.[key] ?? []).filter((stake) => stake.known > 0);
    return own.length > 0 ? { sum: own.reduce((sum, stake) => sum + stake.sum, 0), known: own.length } : null;
  };
  const steps = STEP_NAMES.map((name, at): TeamStep => ({ step: at + 1, name, count: members[at].length, stake: stakeOf(members[at]) }));

  // 고객사와 이어지지 않은 일은 고객 수에는 안 넣고 줄로만 보인다.
  for (const { needed, ...urgent } of byCustomer.get("") ?? []) if (needed) stops.push({ ...urgent, step: stepOf(urgent.line.kind, null), more: 0, stake: null });
  stops.sort(compareStops);

  return {
    steps: result ? steps : [],
    stops: result ? stops : [],
    seats,
    ownerless: (result?.duties ?? []).filter((line) => bucketOf(line) === "owner"),
  };
}
