// 고쳐 다시 올린 공고(수정·정정·변경·연장 공고)가 있으면 옛 공고를 뺀다.
// 옛 공고를 함께 두면 같은 사업이 옛 마감 날짜·옛 조건으로 판정된다(2026-12-25 — 관제실에 두 줄로 나왔다).
// 잘못 빼면 열려 있는 기회가 말없이 사라진다. 같은 공고인지, 어느 쪽이 새것인지 확실할 때만 뺀다.
import { amendedKeysOf, isAmendedTitle } from "../engine/types";
import type { ServeQuery } from "./types";

type Query = Pick<ServeQuery, "findAnnouncements">;
export type NoticeStamp = { id: string; title: string; dedupKey: string; source: string; firstSeenAt: Date };
/** 짝이 될 수 있는 공고만 더 읽는 칸. operator 는 실제로 모집하는 기관 — 기업마당만 소관부처와 따로 주고, 모르면 빈 값이다. */
type Detail = { operator: string; sourceId: string };
type Group = { amended: NoticeStamp[]; open: NoticeStamp[] };

export const DAY_MS = 86_400_000;
/** 다른 곳에 남은 옛 사본으로 보는 기간. 이보다 늦게 나온 것은 새 회차일 수 있다. */
const COPY_DAYS = 30;

/** 이름에 고친 표시가 있는 공고. 접수가 끝난 것도 넣는다 — 빼면 마감일이 없는 옛 공고가 되살아난다. */
export async function listAmendedNotices(q: Query, since: Date): Promise<NoticeStamp[]> {
  const rows = await q.findAnnouncements<NoticeStamp>({
    where: { firstSeenAt: { gte: since }, OR: ["수정", "정정", "변경", "연장"].map((word) => ({ title: { contains: word } })) },
    select: { id: true, title: true, dedupKey: true, source: true, firstSeenAt: true },
  });
  return rows.filter((row) => isAmendedTitle(row.title ?? ""));
}

/** 묶는 키. 접수가 끝난 공고에 남은 옛 키는 지금 규칙으로 바꿔 견준다. 이름이나 기관이 비면 묶지 않는다. */
function keyOf(row: NoticeStamp): string {
  const stored = (row.dedupKey ?? "").trim();
  const key = amendedKeysOf({ title: row.title ?? "", dedupKey: stored })?.now ?? stored;
  const agencyAt = key.lastIndexOf("|") + 1;
  return agencyAt > 1 && agencyAt < key.length && key[agencyAt] !== "#" ? key : "";
}

async function detailsOf(q: Query, ids: string[]): Promise<Map<string, Detail>> {
  const rows = await q.findAnnouncements<{ id: string; raw: unknown; sourceId: string | null }>({
    where: { id: { in: ids } },
    select: { id: true, raw: true, sourceId: true },
  });
  return new Map(rows.map((row) => {
    const name = (row.raw as { excInsttNm?: unknown } | null)?.excInsttNm;
    return [row.id, { operator: typeof name === "string" ? name.replace(/\s+/g, "") : "", sourceId: row.sourceId ?? "" }];
  }));
}

const daysAfter = (a: NoticeStamp, b: NoticeStamp) => (a.firstSeenAt.getTime() - b.firstSeenAt.getTime()) / DAY_MS;

/** 원래 번호가 뒤인가 — 머리가 같고 숫자로 끝날 때만 안다(PBLN_…120411). */
function hasLaterNumber(a = "", b = ""): boolean {
  const [x, y] = [a, b].map((id) => /^(\D*)0*(\d+)$/.exec(id));
  if (!x || !y || x[1] !== y[1]) return false;
  return x[2].length === y[2].length ? x[2] > y[2] : x[2].length > y[2].length;
}

/** 같은 곳에서 나온 고친 공고 둘 가운데 a 가 새것인가. 함께 모은 것(하루 안)은 원래 번호로 가리고, 모르면 아니라고 한다. */
function isNewer(a: NoticeStamp, b: NoticeStamp, details: Map<string, Detail>): boolean {
  const gap = daysAfter(a, b);
  if (Math.abs(gap) > 1) return gap > 0;
  return hasLaterNumber(details.get(a.id)?.sourceId, details.get(b.id)?.sourceId);
}

/**
 * 한 묶음에서 빠질 공고 → 그것을 갈음한 공고.
 * 같은 출처·같은 운영 기관끼리만 갈음한다. 전국 사업은 여러 기관이 같은 이름으로 저마다 모집한다(시니어인턴십, 기업마당 120411·119555).
 * 한쪽만 운영 기관을 알면 같은 공고인지 알 수 없어 둘 다 둔다.
 */
function replacedIn({ amended, open }: Group, details: Map<string, Detail>): [string, NoticeStamp][] {
  const operatorOf = (row: NoticeStamp) => details.get(row.id)?.operator ?? "";
  const placeOf = (row: NoticeStamp) => `${row.source}|${operatorOf(row)}`;
  const latest = new Map<string, NoticeStamp>();
  for (const one of amended) {
    const best = latest.get(placeOf(one));
    if (!best || isNewer(one, best, details)) latest.set(placeOf(one), one);
  }

  const amendedIds = new Set(amended.map((one) => one.id));
  const replaced: [string, NoticeStamp][] = [];
  const kept: NoticeStamp[] = [];
  for (const row of open) {
    const newer = latest.get(placeOf(row));
    const isAmended = amendedIds.has(row.id);
    // 고친 공고가 원래 공고보다 먼저 모였더라도 하루 안이면 갈음한 것이다(목록은 새 글부터 읽는다). 원래 공고가 더 뒤에 나왔으면 새 회차일 수 있다.
    const isReplaced = newer !== undefined && newer.id !== row.id && (isAmended ? isNewer(newer, row, details) : daysAfter(newer, row) >= -1);
    if (isReplaced) replaced.push([row.id, newer]);
    else if (!isAmended) kept.push(row);
  }

  // 다른 곳에 남은 옛 공고의 사본도 옛 마감 날짜를 담고 있다. 다른 기관의 공고일 여지가 조금이라도 있으면 둔다.
  const [original] = replaced.filter(([id]) => !amendedIds.has(id) && details.get(id)?.operator).map(([, newer]) => newer);
  const amendedSources = new Set(amended.map((one) => one.source));
  if (!original || !kept.every((row) => !operatorOf(row) && !amendedSources.has(row.source))) return replaced;
  return [...replaced, ...kept.filter((row) => daysAfter(row, original) <= COPY_DAYS).map((row): [string, NoticeStamp] => [row.id, original])];
}

/** 고친 공고가 갈음한 옛 공고를 빼고, 남은 고친 공고에 무엇을 갈음했는지 적는다. */
export async function dropReplaced<T extends NoticeStamp>(q: Query, rows: T[], amended: readonly NoticeStamp[]): Promise<(T & { replaces?: string[] })[]> {
  const groups = new Map<string, Group>();
  for (const one of amended) {
    const key = keyOf(one);
    if (!key) continue;
    const group = groups.get(key) ?? { amended: [], open: [] };
    group.amended.push(one);
    groups.set(key, group);
  }
  for (const row of rows) groups.get(keyOf(row))?.open.push(row);
  const paired = [...groups.values()].filter((group) => group.open.some((row) => group.amended.some((one) => one.id !== row.id)));
  if (paired.length === 0) return rows;

  const details = await detailsOf(q, [...new Set(paired.flatMap((group) => [...group.amended, ...group.open]).map((row) => row.id))]);
  const newerOf = new Map(paired.flatMap((group) => replacedIn(group, details)));
  const replaces = new Map<string, string[]>();
  for (const row of rows) {
    const newer = newerOf.get(row.id);
    if (newer) replaces.set(newer.id, [...(replaces.get(newer.id) ?? []), row.id]);
  }
  return rows.filter((row) => !newerOf.has(row.id)).map((row) => (replaces.has(row.id) ? { ...row, replaces: replaces.get(row.id) } : row));
}
