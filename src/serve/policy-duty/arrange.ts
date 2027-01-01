// 오늘 목록의 묶음 · 꼬리표 · 차례. 화면은 받은 차례 그대로 보이고 다시 정하지 않는다.
import { daysBetween } from "../../customer-outcome/judgment";
import { joinKey } from "./id";
import { DUTY_LIMITS } from "./limits";
import type { DutyCard, DutyPill, DutySection } from "./today-types";
import type { DutyAsk, DutyLine, DutyPlace } from "./types";

export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 담당 한 사람을 가리키는 열쇠. 같은 이름의 컨설턴트와 직원은 다른 사람이다. */
export const ownerKey = (owner: Pick<DutyLine, "ownerRole" | "ownerName">): string => joinKey(owner.ownerRole, owner.ownerName ?? "");

/** 어떤 카드로 여나. 신청할 정책이라도 받을 것이 남았으면 「서류 받기」다. */
export const cardOf = (card: DutyCard, asks: readonly DutyAsk[]): DutyCard => (card === "apply" && asks.some((ask) => !ask.got) ? "docs" : card);

/** 꼬리표는 가장 급한 것 하나만 단다. 끊긴 고객은 다른 까닭이 있어도 며칠째인지가 먼저다. */
function pillOf(line: DutyLine, silentDays: number | null, today: string): DutyPill {
  if (silentDays !== null) return { tone: "late", kind: "days", days: silentDays };
  if (line.pill?.kind === "made") return line.pill;
  if (line.time && line.dueOn === today) return { tone: "now", kind: "time", at: line.time };
  if (line.dueOn < today && !line.backlog) return { tone: "late", kind: "late", days: daysBetween(line.dueOn, today) };
  // 오늘 끝낸 일에서 이어진 일은 마감이 가까워도 이어졌다는 것부터 알린다.
  // 화면이 합친 목록을 다시 세울 때는 이미 단 꼬리표가 들어온다 — 다시 돌려도 같은 답이 나와야 한다.
  if (line.follows && (!line.pill || line.pill.kind === "added" || line.pill.kind === "next")) return { tone: "now", kind: line.card === "docs" ? "added" : "next" };
  if (line.applyEnd !== null && line.applyEnd >= today) {
    const days = daysBetween(today, line.applyEnd);
    return { tone: days <= DUTY_LIMITS.lateCloseDays ? "late" : "soon", kind: "left", days };
  }
  return line.pill ?? { tone: "plain", kind: "today" };
}

/** 먼저 할 일의 차례: 약속 시각 → 늦은 일 → 가까운 마감 → 나머지. 뒤의 값은 같은 차례 안의 앞뒤다. */
function rankOf(line: DutyLine, pill: DutyPill, today: string): readonly [number, string] {
  if (pill.kind === "time") return [0, pill.at];
  if (pill.kind === "late") return [1, line.dueOn];
  if (line.applyEnd !== null && line.applyEnd >= today && daysBetween(today, line.applyEnd) <= DUTY_LIMITS.nearCloseDays) return [2, line.applyEnd];
  return [LATER, line.dueOn];
}

const PLACE: Record<DutySection, number> = { first: 0, quiet: 1, today: 2 };
const LATER = 3;

interface Row {
  line: DutyLine;
  section: DutySection | null;
  rank: readonly [number, string];
  /** 담당이 의견에서 만든 일 — 저절로 올라온 일이 아니라 따로 보인다. */
  made: boolean;
}

const inOrder = (a: Row, b: Row): number =>
  a.rank[0] - b.rank[0] ||
  compare(a.rank[1], b.rank[1]) ||
  compare(a.line.applyEnd ?? "9999", b.line.applyEnd ?? "9999") ||
  compare(a.line.id, b.line.id);

/** 같은 고객의 두 일 가운데 보일 것 — 전순서(total order)를 만족하는 튜플 비교.
 * 끊긴 줄 → 오늘 시각 약속(rank 0) → 단순 공통 서류(basics)보다 정책/일반 할 일 우선 → 연체·이어진 줄·가까운 마감 → 인터뷰·피드백 우선 → 마감 임박순. */
function leadTuple(row: Row, today: string): readonly [number, number, number, number, number, string, string, string, string] {
  const quiet = row.section === "quiet" ? 0 : 1;
  const isTime = row.rank[0] === 0 ? 0 : 1;
  const basicsRank = row.rank[0] === 0 ? 0 : row.line.kind === "basics" ? 1 : 0;
  // 급한 일(rank 0·1)이 아니면 방금 끝낸 일에서 이어진 것을 앞세운다.
  const urgency = row.rank[0] <= 1 ? row.rank[0] : row.line.follows ? 1.5 : row.rank[0];
  const meet = row.rank[0] === LATER ? (row.line.card === "meet" ? 0 : 1) : 0;
  const closing = row.rank[0] === 0 ? "" : row.line.applyEnd !== null && row.line.applyEnd >= today ? row.line.applyEnd : "9999";
  return [quiet, isTime, basicsRank, urgency, meet, closing, row.rank[1], row.line.applyEnd ?? "9999", row.line.id];
}

function leads(a: Row, b: Row, today: string): number {
  const ka = leadTuple(a, today);
  const kb = leadTuple(b, today);
  return (
    ka[0] - kb[0] ||
    ka[1] - kb[1] ||
    ka[2] - kb[2] ||
    ka[3] - kb[3] ||
    ka[4] - kb[4] ||
    compare(ka[5], kb[5]) ||
    compare(ka[6], kb[6]) ||
    compare(ka[7], kb[7]) ||
    compare(ka[8], kb[8])
  );
}

/** 저절로 올라온 일은 고객 한 곳에 하나만 보인다. 담당이 만든 일과 고객을 모르는 일은 묶지 않는다. */
function onePerCustomer(rows: readonly Row[], today: string): Row[] {
  const keyOf = ({ line, section, made }: Row): string | null =>
    section === null || line.customerKey === "" || made ? null : joinKey(ownerKey(line), line.customerKey);
  const lead = new Map<string, Row>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) continue;
    const now = lead.get(key);
    if (!now || leads(row, now, today) < 0) lead.set(key, row);
  }
  return rows.map((row) => {
    const key = keyOf(row);
    const top = key === null ? row : lead.get(key)!;
    return top === row ? row : { ...row, section: null, line: { ...row.line, under: top.line.id } };
  });
}

/**
 * 오늘까지의 줄에 묶음과 꼬리표를 달고 볼 차례대로 놓는다. 앞날의 줄은 그대로 뒤에 둔다.
 * 「가장 먼저」는 담당마다 몇 건까지만이고, 넘친 일은 꼬리표를 지닌 채 「오늘 안에」의 맨 앞으로 간다.
 */
export function arrange(duties: readonly DutyLine[], places: readonly DutyPlace[], today: string): DutyLine[] {
  const silentDays = new Map(places.flatMap(({ place, dutyId, days }) => (place === "silent" && dutyId !== null ? [[dutyId, days ?? 0] as const] : [])));
  const rows = duties.map((line): Row => {
    const made = line.pill?.kind === "made";
    if (line.dueOn > today) return { line, made, section: null, rank: [LATER, line.dueOn] };
    const days = line.silent ? (silentDays.get(line.id) ?? null) : null;
    const pill = pillOf(line, days, today);
    if (days !== null) return { line: { ...line, pill, card: "quiet" }, made, section: "quiet", rank: [-days, line.dueOn] };
    return { line: { ...line, pill }, made, section: "today", rank: rankOf(line, pill, today) };
  });
  const taken = new Map<string, number>();
  const placed = onePerCustomer(rows, today).sort(inOrder).map((row): Row => {
    if (row.made || row.section !== "today" || row.rank[0] >= LATER) return row;
    const owner = ownerKey(row.line);
    const count = taken.get(owner) ?? 0;
    if (count >= DUTY_LIMITS.firstMax) return row;
    taken.set(owner, count + 1);
    return { ...row, section: "first" };
  });
  // 딸린 줄은 보이는 줄들 뒤, 앞날의 줄 앞이다.
  const place = ({ section, line }: Row): number => (section !== null ? PLACE[section] : line.under ? LATER : LATER + 1);
  // 담당이 「할 일로 만들기」로 만든 일은 같은 고객의 마지막 일 뒤(없으면 보이는 목록의 끝)에 넣는다.
  // 단, 끊긴 고객 묶음(quiet)은 끊긴 줄만 두고 비-끊긴 줄과 섞지 않는다.
  const ordered = placed.filter((row) => !(row.made && row.section !== null && row.section !== "quiet")).sort((a, b) => place(a) - place(b) || inOrder(a, b));
  for (const row of placed.filter((one) => one.made && one.section !== null && one.section !== "quiet").sort(inOrder)) {
    const owner = ownerKey(row.line);
    let lastOwn = -1;
    let lastVisible = -1;
    for (let i = 0; i < ordered.length; i += 1) {
      const cur = ordered[i]!;
      if (cur.section === null) continue;
      lastVisible = i;
      if (cur.section !== "quiet" && ownerKey(cur.line) === owner && cur.line.customerKey === row.line.customerKey) lastOwn = i;
    }
    if (lastOwn !== -1) {
      ordered.splice(lastOwn + 1, 0, { ...row, section: ordered[lastOwn]!.section });
    } else {
      ordered.splice(lastVisible + 1, 0, { ...row, section: "today" });
    }
  }
  const started = new Set<string>();
  return ordered.map(({ line, section }) => {
      if (section === null) {
        const later = { ...line };
        delete later.pill;
        return later;
      }
      const owner = ownerKey(line);
      if (started.has(owner)) return { ...line, section };
      started.add(owner);
      return { ...line, section, first: true };
    });
}
