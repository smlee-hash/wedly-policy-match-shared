// 「오늘 할 일」의 목록과 셈. 서버가 준 차례와 묶음을 그대로 옮긴다 — 여기서 다시 세우거나 나누지 않는다.
import { DUTY_LIMITS } from "../../../serve/policy-duty/limits";
import { DUTY_CARDS } from "../../../serve/policy-duty/today-types";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { DutyDone, DutyGroup, DutyLine, DutyResult } from "../../../serve/policy-work/duty";
import { pillText, todayName, todayText } from "../duty-text";
import type { JobKind } from "../kit/kit-types";
import type { WorkDrafts } from "../work-drafts";
import { CHECKING_TEXT, type WorkIndex } from "../work-rows";
import type { DayAgain, DayCover, DayPill, DayRow, DayWait } from "./day-types";
import { doneText, doneTitle } from "./today-done";
import { listName } from "./today-text";

/** 끝낸 일 한 줄의 재료. 되돌리는 길은 화면이 붙인다. */
export interface DayEnded {
  done: DutyDone;
  name: string;
  title: string;
  picked: string;
}

export interface DayBoard {
  /** 오늘 할 일. 서버가 준 차례다. */
  rows: DayRow[];
  /** 줄 번호 → 할 일. `rows` 에 있는 것만 있다. */
  lines: ReadonlyMap<string, DutyLine>;
  cover: DayCover;
  /** 오늘 줄이 없는 끊긴 고객에게 다시 전화할 날. 그런 고객이 없으면 null. */
  again: DayAgain | null;
  counts: Record<JobKind, number>;
  /** 오늘 할 일이 없는 고객마다 한 줄. 날짜가 빠른 차례이고 날짜를 모르는 것은 뒤다. */
  waits: DayWait[];
  /** 최근에 끝낸 것이 앞이다. */
  ended: DayEnded[];
}

/** 카드 종류가 오지 않은 옛 자료에만 쓴다. */
const GROUP_CARD: Record<DutyGroup, JobKind> = { start: "talk", policy: "apply", contact: "talk", money: "money", fill: "docs" };
export const cardOf = (line: Pick<DutyLine, "card" | "group">): JobKind => line.card ?? GROUP_CARD[line.group];

export const pillOf = (line: Pick<DutyLine, "pill">): DayPill | null => (line.pill ? { text: pillText(line.pill), tone: line.pill.tone } : null);

const isMine = (owner: string, name: string | null): boolean => !owner || name === owner;

/** 열어 둔 사이 목록에서 빠진 인터뷰인가(상세창에서 답을 적은 때가 많다). 보낼 글과 끝내기가 남아 있어 카드를 그대로 둔다. */
export const isLeftOpen = (line: DutyLine, { duties, doneToday, places = [] }: DutyResult, owner: string): boolean =>
  line.kind === "interview" &&
  !duties.some(({ kind, customerKey }) => kind === "interview" && customerKey === line.customerKey) &&
  !doneToday.some(({ id }) => id === line.id) &&
  places.some(({ customerKey, ownerName }) => customerKey === line.customerKey && isMine(owner, ownerName));

/** 목록에 보이는 일. 앞날의 일과 다른 줄에 딸린 일은 자리(`section`)가 없다. */
const shownOf = ({ duties }: DutyResult, owner: string) => duties.flatMap((line) => (line.section && isMine(owner, line.ownerName) ? [{ line, section: line.section }] : []));

/** 끝낸 일. 「지금 인터뷰하기로 함」은 끝낸 전화와 이어진 인터뷰가 같은 줄이라, 열려 있어도 끝낸 일에 적는다. */
function endedOf({ duties, doneToday }: DutyResult, owner: string, today: string): DutyDone[] {
  const open = new Set(duties.filter((line) => line.dueOn <= today && line.reason !== "agreed_now").map((line) => line.id));
  return doneToday.filter((done) => !open.has(done.id) && isMine(owner, done.ownerName));
}

/** 「오늘 할 일」의 남은 일과 끝낸 일. `dayBoard` 의 줄 수와 같다. 읽지 못했으면 null. */
export function dayTally({ data }: WorkIndex, owner: string, today: string): { left: number; done: number } | null {
  return data.duties ? { left: shownOf(data.duties, owner).length, done: endedOf(data.duties, owner, today).length } : null;
}

/** 그날 올라올 일의 제목. 그 줄이 있으면 정책 이름까지 든 제목을 쓴다. */
function nextTitle(place: DutyPlace, lines: readonly DutyLine[]): string {
  const { next } = place;
  if (!next) return "";
  const line = lines.find((one) => one.kind === next.kind && one.dueOn === next.on);
  return line ? todayText(line, line.dueOn).title : todayName(next.kind);
}

/** 오늘 줄이 없는 고객의 다음 할 일. `lines` 는 그 고객의 앞날 줄이고 빠른 날이 앞이다. */
function waitOf(place: DutyPlace, lines: readonly DutyLine[]): DayWait {
  const base = { key: place.customerKey, name: listName(place) };
  if (place.place === "checking") return { ...base, what: CHECKING_TEXT, day: null, by: place.next?.on ?? place.nextOn };
  if (place.next) {
    const { on, exact } = place.next;
    return { ...base, what: nextTitle(place, lines), day: exact ? on : null, by: exact ? null : on };
  }
  // 끊긴 고객이 전화를 안 받으면 다음 근무일에 다시 전화할 줄만 남고, 고객은 끊긴 수에 그대로 든다.
  const [line] = lines;
  if (line) return { ...base, what: todayText(line, line.dueOn).title, day: line.dueOn, by: null };
  const what = place.ownerName === null ? "담당을 정하면 할 일이 나옵니다." : "담당자가 아닌 사람이 할 일이 남아 있습니다.";
  return { ...base, what, day: place.nextOn, by: null };
}

const waitDay = (wait: DayWait): string => wait.day ?? wait.by ?? "9999";

/** 목록 줄에 보일 대표 정책 힌트. 제목에 이미 정책명이 들어 있더라도 금액·건수 맥락을 한눈에 보여 준다. */
function policyHintOf(line: DutyLine): string | null {
  const direct = line.policyTitle ?? line.brief?.policy?.name ?? null;
  const others = line.brief?.others ?? [];
  if (direct) {
    const amount = line.brief?.policy?.amount;
    const more = others.length > 0 ? ` 외 ${others.length}건` : "";
    return `${direct}${amount ? ` · ${amount}` : ""}${more}`;
  }
  if (others.length > 0) {
    const top = others[0]!;
    const more = others.length > 1 ? ` 외 ${others.length - 1}건` : "";
    return `${top.name}${top.amount ? ` · ${top.amount}` : ""}${more}`;
  }
  return null;
}

/** `owner` 는 고른 담당의 이름이고 빈 글자면 모두다. 할 일을 읽지 못했으면 null — 「할 일 없음」과 다르다. */
export function dayBoard(index: WorkIndex, owner: string, today: string, drafts: WorkDrafts): DayBoard | null {
  const result = index.data.duties;
  if (!result) return null;

  const mine = result.duties.filter((line) => isMine(owner, line.ownerName));
  const shown = shownOf(result, owner);
  const rows = shown.map(({ line, section }): DayRow => {
    const policyHint = policyHintOf(line);
    return {
      id: line.id,
      kind: cardOf(line),
      name: listName(line),
      title: todayText(line, today).title,
      ...(policyHint ? { policyHint } : {}),
      pill: pillOf(line),
      section,
    };
  });
  const counts = Object.fromEntries(DUTY_CARDS.map((kind) => [kind, rows.filter((row) => row.kind === kind).length])) as Record<JobKind, number>;

  const places = (result.places ?? []).filter((place) => isMine(owner, place.ownerName));
  const count = (at: DutyPlace["place"]): number => places.filter(({ place }) => place === at).length;
  const cover: DayCover = { all: places.length, quiet: count("silent"), today: count("today"), dated: count("dated"), checking: count("checking") };

  const busy = new Set(shown.map(({ line }) => line.customerKey));
  const ahead = new Map<string, DutyLine[]>();
  for (const line of mine) if (line.customerKey && line.dueOn > today) ahead.set(line.customerKey, [...(ahead.get(line.customerKey) ?? []), line]);
  for (const lines of ahead.values()) lines.sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0));
  const idle = places.filter((place) => !busy.has(place.customerKey));
  const waits = idle
    .map((place) => waitOf(place, ahead.get(place.customerKey) ?? []))
    .sort((a, b) => waitDay(a).localeCompare(waitDay(b)) || a.name.localeCompare(b.name, "ko"));

  const quietDays = idle.flatMap((place) => (place.place === "silent" ? (ahead.get(place.customerKey) ?? []).slice(0, 1).map((line) => line.dueOn) : [])).sort();
  const again = quietDays[0] ? { day: quietDays[0], more: quietDays[quietDays.length - 1] !== quietDays[0] } : null;

  const ended = endedOf(result, owner, today)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map((done): DayEnded => ({ done, name: listName(done), title: doneTitle(done, drafts), picked: doneText(done, drafts) }));

  return { rows, lines: new Map(shown.map(({ line }) => [line.id, line])), cover, again, counts, waits, ended };
}

/** 「오늘 할 일」 탭의 숫자. 목록의 줄 수와 같다. 읽지 못했으면 null. */
export const dayCount = ({ data }: WorkIndex, owner: string): number | null => (data.duties ? shownOf(data.duties, owner).length : null);

/** 끝낸 일에 이어진 줄. 「지금 인터뷰하기로 함」은 새 줄이 생기지 않고 같은 줄이 인터뷰로 바뀐다. */
export const followOf = (doneId: string, { rows, lines }: Pick<DayBoard, "rows" | "lines">): DayRow | null =>
  rows.find((row) => lines.get(row.id)?.follows === doneId) ?? rows.find((row) => row.id === doneId && lines.get(row.id)?.reason === "agreed_now") ?? null;

/** 이어진 일이 앉을 자리. 서버는 급한 차례로 다시 세우므로, 끝낸 일이 있던 자리는 화면이 기억한다. */
export interface DaySeat {
  doneId: string;
  /** 이어진 일. */
  id: string;
  /** 끝낸 일보다 앞에 있던 줄. */
  ahead: readonly string[];
  first: boolean;
}

/** `before` 는 끝내기 전의 목록, `rowId` 는 그때 보던 줄이다(서류 받기는 신청 줄에서 끝나 끝낸 일의 번호가 다르다). 이어진 일이 없으면 null. */
export function seatOf(before: readonly DayRow[], doneId: string, board: Pick<DayBoard, "rows" | "lines">, rowId = doneId): DaySeat | null {
  const follow = followOf(doneId, board);
  const at = before.findIndex((row) => row.id === rowId);
  return follow && at >= 0 ? { doneId, id: follow.id, ahead: before.slice(0, at).map((row) => row.id), first: before[at]!.section === "first" } : null;
}

function takeSeat(rows: DayRow[], seat: DaySeat): DayRow[] {
  const made = rows.find((row) => row.id === seat.id);
  if (!made) return rows;
  const rest = rows.filter((row) => row !== made);
  const at = rest.reduce((next, row, i) => (seat.ahead.includes(row.id) ? i + 1 : next), 0);
  const seated = [...rest.slice(0, at), seat.first ? { ...made, section: "first" as const } : made, ...rest.slice(at)];
  // 빈자리에 서버가 새로 올린 일까지 「가장 먼저」에 두면 정한 수를 넘는다. 그 일은 「오늘 안에」의 맨 앞에 남는다.
  const firsts = rest.filter((row) => row.section === "first");
  const over = seat.first && firsts.length >= DUTY_LIMITS.firstMax ? firsts.at(-1) : undefined;
  return over ? seated.map((row) => (row === over ? { ...row, section: "today" as const } : row)) : seated;
}

/** 이어진 일을 끝낸 일의 자리에 앉힌다. 그 일이 목록에 없으면 받은 차례 그대로다. */
export const takeSeats = (rows: DayRow[], seats: readonly DaySeat[]): DayRow[] => seats.reduce(takeSeat, rows);

/**
 * 일을 끝낸 뒤 열 일. 이어진 일이 있으면 그 일, 없으면 같은 자리의 다음 일, 그 자리가 끝이면 마지막 일이다.
 * `before` 와 `rowId` 는 `seatOf` 와 같다. `under` 는 끝낸 일이 접혀 있던 위 줄 — 그 줄이 남아 있으면 같은 고객의 일이 남은 것이라 거기 머문다.
 */
export function openAfter(before: readonly DayRow[], doneId: string, board: Pick<DayBoard, "rows" | "lines">, kind: JobKind | null, rowId = doneId, under?: string | null): { id: string | null; kind: JobKind | null } {
  const stay = followOf(doneId, board) ?? (under ? board.rows.find((row) => row.id === under) : undefined);
  if (stay) return { id: stay.id, kind: stay.kind === kind ? kind : null };
  const left = board.rows.filter((row) => row.id !== rowId);
  const seen = kind === null ? left : left.filter((row) => row.kind === kind);
  const list = seen.length > 0 ? seen : left;
  const was = (seen.length > 0 && kind !== null ? before.filter((row) => row.kind === kind) : before).findIndex((row) => row.id === rowId);
  return { id: list[Math.min(Math.max(was, 0), list.length - 1)]?.id ?? null, kind: seen.length > 0 ? kind : null };
}
