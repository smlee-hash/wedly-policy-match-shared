// 고쳐 다시 올린 공고(수정·정정·변경·연장 공고)가 있으면 옛 공고를 뺀다.
// 옛 공고를 함께 두면 같은 사업이 옛 마감 날짜·옛 조건으로 판정된다(2026-12-25 — 관제실에 두 줄로 나왔다).
// 잘못 빼면 열려 있는 기회가 말없이 사라진다. 같은 곳·같은 운영 기관의 공고이고 번호로 앞뒤를 알 때만 뺀다.
// 나머지(다른 곳의 사본, 운영 기관을 모르는 공고)는 그대로 두고, 한 줄로 묶어 고친 공고를 앞세운다.
import { amendedKeysOf, isAmendedTitle } from "../engine/types";
import { isChangeNotice } from "../engine/visible-checks";
import type { ServeQuery } from "./types";

type Query = Pick<ServeQuery, "findAnnouncements">;
export type NoticeStamp = { id: string; title: string; dedupKey: string; source: string };
type NoticeDetail = { id: string; title: string; raw: unknown; sourceId: string | null; structure: unknown; structureStatus: string };
/** 같은 곳의 공고끼리만 같은 값인 place 와, 그 안의 차례 no. */
type Spot = { place: string; no: bigint };

/** 이름에 고친 표시가 있는 공고. 접수가 끝난 것도 넣는다 — 빼면 마감일이 없는 옛 공고가 되살아난다. */
export async function listAmendedNotices(q: Query): Promise<NoticeStamp[]> {
  const rows = await q.findAnnouncements<NoticeStamp>({
    where: { OR: ["수정", "정정", "변경", "연장"].map((word) => ({ title: { contains: word } })) },
    select: { id: true, title: true, dedupKey: true, source: true },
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

/**
 * 실제로 모집하는 기관과 공고 번호(PBLN_…120411). 둘 중 하나라도 모르면 넣지 않는다.
 * 운영 기관은 기업마당만 따로 준다. 창조경제혁신센터·중소벤처24는 여러 지역·기관의 공고를 한 이름으로 싣고 누구 것인지 말해 주지 않는다.
 * 접수 중인(open) 바뀐 것만 알리는 글도 넣지 않는다. 신청을 받지 않는 글이라, 옛 공고를 빼면 신청할 공고가 하나도 남지 않는다.
 * 그 글의 접수가 끝났으면 넣는다. 사업이 끝났다는 뜻이라, 옛 공고를 두면 지난 마감이 신청할 수 있는 공고로 되살아난다.
 */
async function spotsOf(q: Query, rows: NoticeStamp[], open: ReadonlySet<string>): Promise<Map<string, Spot>> {
  const sources = new Map(rows.map((row) => [row.id, row.source]));
  const details = await q.findAnnouncements<NoticeDetail>({
    where: { id: { in: [...sources.keys()] } },
    select: { id: true, title: true, raw: true, sourceId: true, structure: true, structureStatus: true },
  });
  return new Map(details.flatMap(({ id, raw, sourceId, ...row }): [string, Spot][] => {
    if (open.has(id) && isChangeNotice(row)) return [];
    const name = (raw as { excInsttNm?: unknown } | null)?.excInsttNm;
    const operator = typeof name === "string" ? name.replace(/\s+/g, "") : "";
    const numbered = /^(.*?)(\d+)$/.exec(sourceId ?? "");
    return operator && numbered ? [[id, { place: [sources.get(id), operator, numbered[1]].join("|"), no: BigInt(numbered[2]) }]] : [];
  }));
}

/** 고친 공고가 갈음한 옛 공고를 뺀다. rows 는 접수 중인 공고 전부다. */
export async function dropReplaced<T extends NoticeStamp>(q: Query, rows: T[], amended: readonly NoticeStamp[]): Promise<T[]> {
  const changed = new Map<string, NoticeStamp[]>();
  for (const one of amended) {
    const key = keyOf(one);
    if (key) changed.set(key, [...(changed.get(key) ?? []), one]);
  }
  const paired = rows.filter((row) => changed.get(keyOf(row))?.some((one) => one.id !== row.id));
  if (paired.length === 0) return rows;

  const spots = await spotsOf(q, [...paired, ...new Set(paired.flatMap((row) => changed.get(keyOf(row)) ?? []))], new Set(rows.map((row) => row.id)));
  const isReplaced = (row: T) => {
    const own = spots.get(row.id);
    return own !== undefined && (changed.get(keyOf(row)) ?? []).some((one) => {
      const other = spots.get(one.id);
      return other?.place === own.place && other.no > own.no;
    });
  };
  const replaced = new Set(paired.filter(isReplaced));
  return rows.filter((row) => !replaced.has(row));
}
