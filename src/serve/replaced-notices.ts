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
type Details = Map<string, Detail>;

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

async function detailsOf(q: Query, ids: string[]): Promise<Details> {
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

/**
 * 한곳에서 나온 공고들의 앞뒤. 원래 번호가 모두 같은 머리에 숫자로 끝나면(PBLN_…120411, …/pbanc/100) 번호 차례다.
 * 그렇지 않으면 처음 본 때로 가리되, 함께 모은 것(하루 안)은 앞뒤를 모른다 — 목록은 새 글부터 읽는다.
 */
function ordersOf(rows: NoticeStamp[], details: Details) {
  const ids = rows.map((row) => /^(.*?)(\d+)$/.exec(details.get(row.id)?.sourceId ?? ""));
  const numbers = new Map(ids.every((id) => id && id[1] === ids[0]?.[1]) ? rows.map((row, i) => [row.id, BigInt(ids[i]![2])]) : []);
  const numberOf = (row: NoticeStamp) => numbers.get(row.id) ?? BigInt(row.firstSeenAt.getTime());
  return {
    latestOf: (some: NoticeStamp[]) => some.reduce((best, one) => (numberOf(one) > numberOf(best) ? one : best)),
    isLater: (a: NoticeStamp, b: NoticeStamp) => (numbers.size > 0 ? numberOf(a) > numberOf(b) : daysAfter(a, b) > 1),
  };
}

/**
 * 한 묶음에서 빠질 공고 → 그것을 갈음한 공고.
 * 같은 출처·같은 운영 기관끼리만 갈음한다. 전국 사업은 여러 기관이 같은 이름으로 저마다 모집한다(시니어인턴십, 기업마당 120411·119555).
 * 한쪽만 운영 기관을 알면 같은 공고인지 알 수 없어 둘 다 둔다.
 */
function replacedIn({ amended, open }: Group, details: Details): [string, NoticeStamp][] {
  const operatorOf = (row: NoticeStamp) => details.get(row.id)?.operator ?? "";
  const placeOf = (row: NoticeStamp) => `${row.source}|${operatorOf(row)}`;
  const amendedIds = new Set(amended.map((one) => one.id));
  const replaced: [string, NoticeStamp][] = [];
  const kept: NoticeStamp[] = [];
  const originals: NoticeStamp[] = []; // 원래 공고를 갈음한 고친 공고
  for (const place of new Set(open.map(placeOf))) {
    const [changed, here] = [amended, open].map((rows) => rows.filter((row) => placeOf(row) === place));
    if (changed.length === 0) {
      kept.push(...here);
      continue;
    }
    const { latestOf, isLater } = ordersOf([...changed, ...here], details);
    const newest = latestOf(changed);
    for (const row of here) {
      if (row.id === newest.id) continue;
      const isAmended = amendedIds.has(row.id);
      // 고친 공고끼리는 뒤의 것이 확실할 때만, 원래 공고는 고친 공고보다 뒤에 나온 것이 확실하지 않으면 갈음됐다고 본다.
      const isReplaced = isAmended ? isLater(newest, row) : !isLater(row, newest);
      if (isReplaced) replaced.push([row.id, newest]);
      if (isReplaced && !isAmended) originals.push(newest);
      if (!isReplaced && !isAmended) kept.push(row);
    }
  }

  // 다른 곳에 남은 옛 공고의 사본도 옛 마감 날짜를 담고 있다. 묶음에 나온 운영 기관이 하나뿐일 때만 그 사본으로 본다.
  const operators = new Set([...amended, ...open].map(operatorOf).filter(Boolean));
  const original = originals.find((one) => operatorOf(one));
  const amendedSources = new Set(amended.map((one) => one.source));
  if (!original || operators.size !== 1 || !kept.every((row) => !operatorOf(row) && !amendedSources.has(row.source))) return replaced;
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
