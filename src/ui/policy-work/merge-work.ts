// 고객 몇 곳만 다시 읽은 답을 앞 답에 끼운다(NO.1092). 저장할 때마다 전체를 다시 읽으면 단추가 몇 초씩 멈춘다.
import { arrange } from "../../serve/policy-duty/arrange";
import type { DutyLine, DutyResult } from "../../serve/policy-work/duty";
import { byApplyEnd, type WorkCase, type WorkData } from "../../serve/policy-work/types";

/** 서버의 `only` 상한과 같다. */
const PARTIAL_MAX = 20;

/** `reload` 에 넘어온 값이 고객 열쇠(1~20개, 빈 글자 없음)면 그 목록, 아니면 null(전체를 읽는다). 단추에 그대로 걸면 누른 이벤트가 온다. */
export function partialKeys(input: unknown): string[] | null {
  const list: unknown[] = typeof input === "string" ? [input] : Array.isArray(input) ? input : [];
  if (!list.every((key): key is string => typeof key === "string" && key !== "")) return null;
  const keys = [...new Set(list)];
  return keys.length > 0 && keys.length <= PARTIAL_MAX ? keys : null;
}

/** 목록에서 `ids` 고객의 줄만 새것으로 바꾼다. 그 고객의 첫 줄이 있던 자리에 넣고, 새로 생긴 고객은 뒤에 붙인다. */
function swap<T>(prev: readonly T[], part: readonly T[], keyOf: (row: T) => string, ids: ReadonlySet<string>): T[] {
  const fresh = new Map<string, T[]>();
  for (const row of part) {
    const key = keyOf(row);
    if (ids.has(key)) fresh.set(key, [...(fresh.get(key) ?? []), row]);
  }
  const placed = new Set<string>();
  const out = prev.flatMap((row) => {
    const key = keyOf(row);
    if (!ids.has(key)) return [row];
    if (placed.has(key)) return [];
    placed.add(key);
    return fresh.get(key) ?? [];
  });
  for (const [key, rows] of fresh) if (!placed.has(key)) out.push(...rows);
  return out;
}

/** 고객 열쇠 → 값 표에서 `ids` 고객의 칸만 바꾼다. */
const swapRecord = <T>(prev: Readonly<Record<string, T>>, part: Readonly<Record<string, T>>, ids: ReadonlySet<string>): Record<string, T> =>
  Object.fromEntries([...Object.entries(prev).filter(([key]) => !ids.has(key)), ...Object.entries(part).filter(([key]) => ids.has(key))]);

/** 옛 답에 없는 칸은, 둘 다 없으면 없는 채로 둔다. */
const maybe = <T>(prev: T | undefined, part: T | undefined, empty: T, merge: (a: T, b: T) => T): T | undefined =>
  prev === undefined && part === undefined ? undefined : merge(prev ?? empty, part ?? empty);

/** 묶음 · 차례 · 앞날 줄에 없는 칸을 뗀 줄. */
function bare(line: DutyLine, ...drop: (keyof DutyLine)[]): DutyLine {
  const copy: Partial<DutyLine> = { ...line };
  for (const key of ["section", "first", "under", ...drop] as const) delete copy[key];
  return copy as DutyLine;
}

/**
 * 하루 몫과 「가장 먼저」는 담당의 일 전체를 놓고 정하는 것이라, 한 고객만 읽은 답은 그 고객이 전부인 줄 안다.
 * 앞 답에서 뒤로 미뤄 둔 일은 그 차례를 지키고, 합친 목록을 서버와 같은 함수로 다시 세운다.
 */
function settle(merged: DutyResult, prev: DutyResult, ids: ReadonlySet<string>, today: string): DutyResult {
  const waiting = new Map(prev.duties.flatMap((line) => (ids.has(line.customerKey) && line.movedFrom !== null && line.dueOn > today ? [[line.id, line] as const] : [])));
  const put = new Set<string>();
  const lines = merged.duties.map((line) => {
    const was = line.backlog && !line.silent && ids.has(line.customerKey) ? waiting.get(line.id) : undefined;
    // 판 번호가 다르면 사람이 미뤘던 것을 되돌린 일이라 새로 읽은 날을 쓴다. 하루 몫으로만 밀린 일은 판 번호가 같다.
    if (!was || was.movedFrom !== line.dueOn || was.version !== line.version) return bare(line);
    put.add(line.id);
    return { ...bare(line, "backlog", "time", "pill", "brief"), dueOn: was.dueOn, movedFrom: was.movedFrom, dueAt: null };
  });
  const duties = arrange(lines, merged.places ?? [], today);
  const leadOf = new Map(duties.flatMap(({ id, under }) => (under ? [[id, under] as const] : [])));
  const lead = <T extends { dutyId: string | null }>(row: T): T => (row.dutyId !== null && leadOf.has(row.dutyId) ? { ...row, dutyId: leadOf.get(row.dutyId)! } : row);
  /** 미뤄 둔 일을 앞세우던 단계는 그 고객의 오늘 일을 가리킨다. 입금 확인처럼 정책 열쇠가 없는 일도 있어 고객으로 찾는다. */
  const stepped = (row: NonNullable<DutyResult["steps"]>[number]) => {
    const own = row.dutyId !== null && put.has(row.dutyId) ? duties.find((line) => line.customerKey === row.customerKey && line.section && line.pill?.kind !== "made") : undefined;
    return lead(own ? { ...row, dutyId: own.id } : row);
  };
  /** 오늘 일인 줄 알았던 것이 미뤄 둔 일이면, 오늘 보이는 다른 일이나 다음 날짜를 가리킨다. */
  const placed = (row: NonNullable<DutyResult["places"]>[number]) => {
    if (row.dutyId === null || !put.has(row.dutyId)) return lead(row);
    const own = duties.filter((line) => line.customerKey === row.customerKey);
    const shown = own.find((line) => line.section);
    if (shown) return { ...row, dutyId: shown.id };
    const { quietOn, ...rest } = row;
    const next = own.reduce((a, b) => (b.dueOn < a.dueOn ? b : a));
    const work = quietOn !== undefined && quietOn < next.dueOn ? { kind: "check_in" as const, policyTitle: null, on: quietOn, exact: false } : { kind: next.kind, policyTitle: next.policyTitle, on: next.dueOn, exact: true };
    return { ...rest, place: "dated" as const, dutyId: null, nextOn: work.on, next: work };
  };
  return { ...merged, duties, ...(merged.places && { places: merged.places.map(placed) }), ...(merged.steps && { steps: merged.steps.map(stepped) }) };
}

function mergeDuties(prev: DutyResult, part: DutyResult, ids: ReadonlySet<string>, today: string): DutyResult {
  const rows = <T extends { customerKey: string }>(a: readonly T[], b: readonly T[]) => swap(a, b, (row) => row.customerKey, ids);
  const names = (a: readonly string[], b: readonly string[]) => swap(a, b, (key) => key, ids);
  // 칸을 하나씩 다룬다 — `DutyResult` 에 칸이 늘면 여기서 컴파일이 멈춘다.
  const { finished, places, stages, steps, days, ...rest } = {
    duties: rows(prev.duties, part.duties),
    doneToday: rows(prev.doneToday, part.doneToday),
    failed: rows(prev.failed, part.failed),
    noDuty: names(prev.noDuty, part.noDuty),
    noOwner: names(prev.noOwner, part.noOwner),
    notJudged: names(prev.notJudged, part.notJudged),
    finished: maybe(prev.finished, part.finished, [], names),
    checking: rows(prev.checking, part.checking),
    places: maybe(prev.places, part.places, [], rows),
    stages: maybe(prev.stages, part.stages, {}, (a, b) => swapRecord(a, b, ids)),
    steps: maybe(prev.steps, part.steps, [], rows),
    days: part.days,
  } satisfies Record<keyof DutyResult, unknown>;
  const merged = { ...rest, ...(finished && { finished }), ...(places && { places }), ...(stages && { stages }), ...(steps && { steps }), ...(days && { days }) };
  return settle(merged, prev, ids, today);
}

/** `waiting` 의 번호는 그 답의 `policies` 자리라, 합치기 전에 정책 열쇠로 풀어 둔다. */
const untouchedOf = (data: WorkData) =>
  Object.entries(data.waiting).map(([customerKey, { ready, materials }]) => {
    const keysAt = (numbers: readonly number[]) => numbers.flatMap((at) => data.policies[at]?.bucketKey ?? []);
    return { customerKey, ready: keysAt(ready), materials: keysAt(materials) };
  });

/** 정책을 합쳐 서버와 같은 순서로 세우고 번호를 새 자리로 옮긴다. 서버처럼 건과 손대지 않은 번호가 가리키는 것만 남긴다. */
function mergePolicies(prev: WorkData, part: WorkData, cases: readonly WorkCase[], ids: ReadonlySet<string>): Pick<WorkData, "policies" | "waiting"> {
  const untouched = [
    ...untouchedOf(prev).filter((row) => !ids.has(row.customerKey)),
    ...untouchedOf(part).filter((row) => ids.has(row.customerKey)),
  ];
  const used = new Set([...cases.map((c) => c.bucketKey), ...untouched.flatMap((row) => [...row.ready, ...row.materials])]);
  const all = new Map([...prev.policies, ...part.policies].map((p) => [p.bucketKey, p]));
  const policies = [...all.values()].filter((p) => used.has(p.bucketKey)).sort(byApplyEnd);
  const indexOf = new Map(policies.map((p, at) => [p.bucketKey, at]));
  const indexes = (keys: readonly string[]) => keys.flatMap((key) => indexOf.get(key) ?? []).sort((a, b) => a - b);
  return {
    policies,
    waiting: Object.fromEntries(untouched.map(({ customerKey, ready, materials }) => [customerKey, { ready: indexes(ready), materials: indexes(materials) }])),
  };
}

/**
 * `part`(`keys` 고객만 읽은 답)를 `prev` 에 끼운 답. 그 고객 것만 바꾼다.
 * 날이 바뀌었거나 할 일을 못 읽은 답이면 null — 부르는 쪽은 전체를 다시 읽는다.
 * `noFits.policies`(정책마다의 수)는 고객별로 나눌 수 없어 다음 전체 읽기까지 앞의 값을 둔다.
 */
export function mergeWork(prev: WorkData, part: WorkData, keys: readonly string[]): WorkData | null {
  if (part.today !== prev.today || !prev.duties || !part.duties) return null;
  // 어느 고객인지 모르는 줄(빈 글자)은 바꾸지 않는다.
  const wanted = new Set(keys.filter((key) => key !== ""));
  const ids = new Set(wanted);
  // 줄은 본 열쇠로 걸려 있다. 별칭(전화번호)은 여러 고객이 함께 쓸 수 있어 `ids` 에 넣지 않는다.
  for (const company of [...prev.companies, ...part.companies]) {
    if ([company.customerKey, ...company.aliases].some((key) => wanted.has(key))) ids.add(company.customerKey);
  }
  const rows = <T extends { customerKey: string }>(a: readonly T[], b: readonly T[]) => swap(a, b, (row) => row.customerKey, ids);
  const cases = rows(prev.cases, part.cases);
  return {
    readAt: part.readAt,
    today: part.today,
    daysOff: part.daysOff,
    ...mergePolicies(prev, part, cases, ids),
    companies: rows(prev.companies, part.companies),
    cases,
    duties: mergeDuties(prev.duties, part.duties, ids, part.today),
    reading: [...new Map([...prev.reading, ...part.reading].map((p) => [p.bucketKey, p])).values()],
    noFits: { companies: swapRecord(prev.noFits.companies, part.noFits.companies, ids), policies: prev.noFits.policies },
    failed: rows(prev.failed, part.failed),
  };
}
