import { describe, expect, it, vi } from "vitest";
import {
  BROWSE_PAGE_SIZE,
  clampPage,
  escapeLike,
  listBrowseGroups,
  listGroupMembers,
} from "./browse-groups";

describe("escapeLike — LIKE 특수문자 이스케이프", () => {
  it("%·_·\\ 를 이스케이프한다", () => {
    expect(escapeLike("100%_지원\\")).toBe("100\\%\\_지원\\\\");
  });
  it("보통 글자는 그대로", () => {
    expect(escapeLike("창업 지원")).toBe("창업 지원");
  });
});

describe("clampPage — 쪽 번호 보정", () => {
  it("1 미만·숫자 아님은 1", () => {
    expect(clampPage(0)).toBe(1);
    expect(clampPage(NaN)).toBe(1);
  });
  it("정상 값은 그대로", () => {
    expect(clampPage(3)).toBe(3);
  });
});

/* ── SQL 문장을 글자로 잡아 두는 가짜 창구 ───────────────────────────────
 * 값은 `$1`·`$2` 로, 조각(`sql`/`raw`/`join`)은 그 자리에 펴서 그린다.
 * ★이 시험이 지키는 것: 옮기면서 문장이 한 글자라도 달라지면 목록의 대표 선택·쪽 경계가
 *  달라진다. 「옮기기 + 주입」이라는 약속을 이 파일이 실제로 지키는지 잰다. */
type Frag = { __sql: true; text: string; values: unknown[] };
const isFrag = (v: unknown): v is Frag =>
  !!v && typeof v === "object" && (v as Frag).__sql === true;

/** 값 자리 표식 — 조각을 다 펴고 나서 앞에서부터 `$1`·`$2` 로 번호를 매긴다(Prisma 와 같은 순서). */
const SLOT = "\u0000";

function render(frag: Frag): { text: string; values: unknown[] } {
  let i = 0;
  return { text: frag.text.replaceAll(SLOT, () => `$${++i}`), values: frag.values };
}

function fakeDb() {
  const captured: Array<{ text: string; values: unknown[] }> = [];
  const sql = (strings: TemplateStringsArray, ...values: unknown[]): Frag => {
    let text = "";
    const out: unknown[] = [];
    strings.forEach((s, i) => {
      text += s;
      if (i >= values.length) return;
      const v = values[i];
      if (isFrag(v)) {
        text += v.text;
        out.push(...v.values);
      } else {
        out.push(v);
        text += SLOT;
      }
    });
    return { __sql: true, text, values: out };
  };
  const raw = (s: string): Frag => ({ __sql: true, text: s, values: [] });
  const join = (parts: unknown[], sep: string): Frag => ({
    __sql: true,
    text: parts.map((p) => (isFrag(p) ? p.text : String(p))).join(sep),
    values: parts.flatMap((p) => (isFrag(p) ? p.values : [p])),
  });
  const findMany = vi.fn(async (_args: unknown) => [] as unknown[]);
  const db = {
    sql,
    raw,
    join,
    queryRaw: vi.fn(async (frag: unknown) => {
      captured.push(render(frag as Frag));
      return captured.length === 2 ? ([{ n: 7 }] as never) : ([] as never);
    }),
    findAnnouncements: findMany,
  } as never;
  return { db, captured, findMany };
}

/**
 * 목록 문장 원문. ERP·컨설턴트 앱이 모두 이 코어를 쓴다.
 * ★묶음 키에 `COLLATE "C"` 가 붙는다(2026-10-02) — 운영 DB 기본 정렬 규칙(en_US.utf8)으로 한글 키
 *  12,546줄을 정렬하면 한 번에 10.7초가 걸려(두 번 정렬) 첫 화면 목록이 23초였다. "C" 로는 43ms.
 *  묶음 키는 「같은 값끼리 모으는」 데만 쓰고 화면 순서(마감일·수집 시각·id)에는 들어가지 않으므로 결과는 같다.
 */
const EXPECTED_LIST_SQL = `
      WITH filtered AS (
        SELECT id, source, title, agency, category, region, summary,
               "targetText", "applyStart", "applyEnd", "applyPeriodText", url, status,
               "dedupKey", "firstSeenAt", "lastSeenAt",
               COALESCE(NULLIF("dedupKey", ''), id) COLLATE "C" AS grp
        FROM "PolicyAnnouncement"
        WHERE "status" = $1
      ),
      reps AS (
        SELECT DISTINCT ON (grp) *
        FROM filtered
        ORDER BY grp, "applyEnd" ASC NULLS LAST, "lastSeenAt" DESC, id ASC
      ),
      counts AS (
        SELECT grp, COUNT(*)::int AS "groupCount",
               (ARRAY_AGG(id ORDER BY "applyEnd" ASC NULLS LAST, "lastSeenAt" DESC, id ASC))[1:50] AS "groupIds"
        FROM filtered
        GROUP BY grp
      )
      SELECT r.id, r.source, r.title, r.agency, r.category, r.region, r.summary,
             r."targetText", r."applyStart", r."applyEnd", r."applyPeriodText", r.url, r.status,
             r."dedupKey", r."firstSeenAt", c."groupCount", c."groupIds"
      FROM reps r JOIN counts c USING (grp)
      ORDER BY "applyEnd" ASC NULLS LAST, "lastSeenAt" DESC, id ASC
      LIMIT $2 OFFSET $3
    `;

const EXPECTED_TOTAL_SQL = `
      SELECT COUNT(*)::int AS n FROM (
        SELECT DISTINCT COALESCE(NULLIF("dedupKey", ''), id) COLLATE "C"
        FROM "PolicyAnnouncement"
        WHERE "status" = $1
      ) g
    `;

const P = { q: "", category: "", region: "", status: "open", page: 1 };

describe("listBrowseGroups — 문장이 고정한 글자 그대로인가", () => {
  it("목록 문장·묶음 수 문장이 고정한 문장과 글자 단위로 같다(ERP 원문 + 묶음 키 COLLATE \"C\")", async () => {
    const { db, captured } = fakeDb();
    await listBrowseGroups(db, P);
    expect(captured).toHaveLength(2);
    expect(captured[0].text).toBe(EXPECTED_LIST_SQL);
    expect(captured[1].text).toBe(EXPECTED_TOTAL_SQL);
  });

  it("쪽 크기·건너뛰기는 값으로 나간다 — 2쪽이면 50 건너뛴다", async () => {
    const { db, captured } = fakeDb();
    await listBrowseGroups(db, { ...P, page: 2 });
    expect(captured[0].values).toEqual(["open", BROWSE_PAGE_SIZE, 50]);
  });

  it("status 가 all 이면 조건이 TRUE 하나 — 조건 값이 안 나간다", async () => {
    const { db, captured } = fakeDb();
    await listBrowseGroups(db, { ...P, status: "all" });
    expect(captured[0].text).toContain("WHERE TRUE");
    expect(captured[0].values).toEqual([BROWSE_PAGE_SIZE, 0]);
  });

  it("검색어는 ILIKE 넷을 OR 로 묶고 LIKE 특수문자를 막는다", async () => {
    const { db, captured } = fakeDb();
    await listBrowseGroups(db, { ...P, q: "100%", category: "창업", region: "서울" });
    expect(captured[0].text).toContain(
      `("title" ILIKE $4 OR "agency" ILIKE $5 OR "summary" ILIKE $6 OR "targetText" ILIKE $7)`,
    );
    expect(captured[0].values.slice(0, 4)).toEqual(["open", "%창업%", "%서울%", "%100\\%%"]);
  });

  it("모집중이 아니면 정렬이 lastSeenAt 부터다 — 마감 정렬을 안 쓴다", async () => {
    const { db, captured } = fakeDb();
    await listBrowseGroups(db, { ...P, status: "closed" });
    expect(captured[0].text).toContain(`ORDER BY grp, "lastSeenAt" DESC, id ASC`);
    expect(captured[0].text).not.toContain("applyEnd\" ASC NULLS LAST");
  });

  it("묶음 수는 두 번째 문장의 첫 줄 n 을 쓴다", async () => {
    const { db } = fakeDb();
    const r = await listBrowseGroups(db, P);
    expect(r.total).toBe(7);
  });
});

describe("listGroupMembers — 펼침", () => {
  it("빈 열쇠는 조회 없이 빈 배열", async () => {
    const { db, findMany } = fakeDb();
    expect(await listGroupMembers(db, "   ", P)).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("목록과 같은 필터 + 같은 정렬 + 상한 100", async () => {
    const { db, findMany } = fakeDb();
    await listGroupMembers(db, "k1", { ...P, q: "창업", category: "경영", region: "서울" });
    const arg = findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
      orderBy: unknown;
      take: number;
    };
    expect(arg.where.dedupKey).toBe("k1");
    expect(arg.where.status).toBe("open");
    expect(arg.where.category).toEqual({ contains: "경영" });
    expect(arg.where.region).toEqual({ contains: "서울" });
    expect(arg.where.OR).toEqual([
      { title: { contains: "창업", mode: "insensitive" } },
      { agency: { contains: "창업", mode: "insensitive" } },
      { summary: { contains: "창업", mode: "insensitive" } },
      { targetText: { contains: "창업", mode: "insensitive" } },
    ]);
    expect(arg.orderBy).toEqual([
      { applyEnd: { sort: "asc", nulls: "last" } },
      { lastSeenAt: "desc" },
      { id: "asc" },
    ]);
    expect(arg.take).toBe(100);
  });

  it("새출발기금 행의 applyEnd 가 비어 있으면 조회 결과에 공식 마감(2026-12-31)을 보강한다", async () => {
    const { db, findMany } = fakeDb();
    findMany.mockResolvedValueOnce([
      {
        id: "nsf-1",
        source: "bojo24",
        title: "소상공인·자영업자 새출발기금 채무조정 프로그램",
        agency: "한국자산관리공사",
        category: "금융",
        region: "전국",
        summary: "",
        targetText: "",
        applyStart: null,
        applyEnd: null,
        applyPeriodText: "2022.10.04~2026.12.31",
        url: "https://example.test",
        status: "open",
        dedupKey: "k-nsf",
        firstSeenAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ]);
    const rows = await listGroupMembers(db, "k-nsf", P);
    expect(rows[0]?.applyEnd?.toISOString()).toBe("2026-12-31T14:59:59.000Z");
    expect(rows[0]?.applyStart?.toISOString()).toBe("2022-10-03T15:00:00.000Z");
  });
});
