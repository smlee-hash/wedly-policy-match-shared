// 고쳐 다시 올린 공고(수정·정정·변경·연장 공고)가 있으면 옛 공고를 뺀다.
// 옛 공고를 함께 두면 같은 사업이 옛 마감 날짜·옛 조건으로 판정된다(2026-12-25 — 관제실에 두 줄로 나왔다).
import { isAmendedTitle } from "../engine/types";
import type { ServeQuery } from "./types";

export type NoticeStamp = { id: string; title: string; dedupKey: string; source: string; firstSeenAt: Date };

const DAY_MS = 86_400_000;

/** 이름에 고친 표시가 있는 공고 전부. 접수가 끝난 것도 넣는다 — 빼면 마감일이 없는 옛 공고가 되살아난다. */
export async function listAmendedNotices(q: Pick<ServeQuery, "findAnnouncements">): Promise<NoticeStamp[]> {
  const rows = await q.findAnnouncements<NoticeStamp>({
    where: { OR: ["수정", "정정", "변경", "연장"].map((word) => ({ title: { contains: word } })) },
    select: { id: true, title: true, dedupKey: true, source: true, firstSeenAt: true },
  });
  return rows.filter((row) => isAmendedTitle(row.title ?? ""));
}

const keyOf = (row: Pick<NoticeStamp, "dedupKey">) => (row.dedupKey ?? "").trim();
const daysAfter = (a: NoticeStamp, b: NoticeStamp) => (a.firstSeenAt.getTime() - b.firstSeenAt.getTime()) / DAY_MS;

/**
 * newer 가 row 를 갈음하는가.
 * - 표시 없는 공고: 고친 공고가 먼저 나왔더라도 하루 안이면 갈음한 것이다(목록은 새 글부터 읽는다). 더 뒤에 나온 것은 새 회차일 수 있다.
 * - 고친 공고끼리: 같은 곳에서 하루 넘게 뒤에 나온 것만. 다른 곳의 것은 같은 공고의 사본이다.
 */
function replaces(newer: NoticeStamp, row: NoticeStamp): boolean {
  if (newer.id === row.id) return false;
  if (!isAmendedTitle(row.title)) return daysAfter(newer, row) >= -1;
  return newer.source === row.source && daysAfter(newer, row) > 1;
}

/** 공고를 실제로 운영하는 기관. 기업마당만 소관부처와 따로 준다 — 모르면 빈 값. */
async function operatorsOf(q: Pick<ServeQuery, "findAnnouncements">, ids: string[]): Promise<Map<string, string>> {
  const rows = await q.findAnnouncements<{ id: string; raw: unknown }>({ where: { id: { in: ids } }, select: { id: true, raw: true } });
  return new Map(rows.map((row) => {
    const name = (row.raw as { excInsttNm?: unknown } | null)?.excInsttNm;
    return [row.id, typeof name === "string" ? name.replace(/\s+/g, "") : ""];
  }));
}

/**
 * 고친 공고가 갈음한 옛 공고를 빼고, 남은 고친 공고에 무엇을 갈음했는지 적는다.
 * 운영 기관이 서로 다르면 이름이 같아도 갈음이 아니다 — 전국 사업을 여러 기관이 저마다 모집한다(시니어인턴십, 기업마당 120411·119555).
 */
export async function dropReplaced<T extends NoticeStamp>(
  q: Pick<ServeQuery, "findAnnouncements">,
  rows: T[],
  amended: readonly NoticeStamp[],
): Promise<(T & { replaces?: string[] })[]> {
  const byKey = new Map<string, NoticeStamp[]>();
  for (const one of amended) {
    const key = keyOf(one);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), one]);
  }
  const pairs = rows.flatMap((row) => (byKey.get(keyOf(row)) ?? []).filter((one) => replaces(one, row)).map((one) => ({ newer: one.id, old: row.id })));
  if (pairs.length === 0) return rows;
  const operators = await operatorsOf(q, [...new Set(pairs.flatMap((pair) => [pair.newer, pair.old]))]);
  const replaced = new Map<string, string[]>();
  const gone = new Set<string>();
  for (const pair of pairs) {
    const [mine, theirs] = [operators.get(pair.newer), operators.get(pair.old)];
    if (mine && theirs && mine !== theirs) continue;
    gone.add(pair.old);
    replaced.set(pair.newer, [...(replaced.get(pair.newer) ?? []), pair.old]);
  }
  return rows.filter((row) => !gone.has(row.id)).map((row) => (replaced.has(row.id) ? { ...row, replaces: replaced.get(row.id) } : row));
}
