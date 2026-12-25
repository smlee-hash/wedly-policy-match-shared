import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadOpenAnnouncements, resetOpenAnnouncementsCache } from "./open-announcements";

const findMany = vi.fn();
const q = { findAnnouncements: (...a: unknown[]) => findMany(...a) } as never;

describe("추천용 공고 조회", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetOpenAnnouncementsCache();
    findMany.mockResolvedValue([{ id: "a1" }]);
  });

  it("status 낡음을 믿지 않는다 — 마감 시각이 지난 공고를 where 로 직접 거른다(적대 리뷰 중요1)", async () => {
    const now = new Date("2026-08-29T09:00:00Z");
    await loadOpenAnnouncements(q, now);
    const arg = findMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(arg.where.status).toBe("open");
    expect(arg.where.OR).toEqual([{ applyEnd: null }, { applyEnd: { gt: now } }]);
  });

  it("60초 안 재호출은 캐시를 쓴다 — 조회 1회, 지나면 다시 조회", async () => {
    const t0 = new Date("2026-08-29T09:00:00Z");
    const rows1 = await loadOpenAnnouncements(q, t0);
    const rows2 = await loadOpenAnnouncements(q, new Date(t0.getTime() + 59_000));
    expect(rows2).toEqual(rows1); // 마감 재필터로 매번 새 배열 — 내용만 같으면 캐시 적중
    expect(findMany).toHaveBeenCalledTimes(2); // 한 번 = 열린 공고 + 고쳐 다시 올린 공고
    await loadOpenAnnouncements(q, new Date(t0.getTime() + 61_000));
    expect(findMany).toHaveBeenCalledTimes(4);
  });

  it("캐시 창 안에서 마감을 넘긴 공고는 반환 직전에 걸러진다(코덱스 중간7)", async () => {
    const t0 = new Date("2026-08-29T09:00:00Z");
    findMany.mockResolvedValue([
      { id: "soon", applyEnd: new Date("2026-08-29T09:00:30Z") },
      { id: "later", applyEnd: new Date("2026-09-10T00:00:00Z") },
      { id: "always", applyEnd: null },
    ]);
    const first = await loadOpenAnnouncements(q, t0);
    expect(first.map((r: { id: string }) => r.id)).toEqual(["soon", "later", "always"]);
    const second = await loadOpenAnnouncements(q, new Date("2026-08-29T09:00:45Z"));
    expect(findMany).toHaveBeenCalledTimes(2); // 캐시 사용
    expect(second.map((r: { id: string }) => r.id)).toEqual(["later", "always"]); // soon 은 마감
  });

  it("지도용 칸을 함께 읽되 본문(요약·대상 원문)은 안 읽는다 — 1만 행 Text 열은 메모리를 먹는다", async () => {
    await loadOpenAnnouncements(q, new Date("2026-09-03T01:00:00Z"));
    const arg = findMany.mock.calls[0][0] as { select: Record<string, boolean> };
    for (const k of ["source", "applyPeriodText", "fundingGroup", "amountText", "amountMaxWon", "rateText", "rateMin", "firstSeenAt"]) {
      expect(arg.select[k]).toBe(true);
    }
    expect(arg.select.summary).toBeUndefined();
    expect(arg.select.targetText).toBeUndefined();
  });

  it("갈래 칸이 빈 옛 행은 제목·기관으로 그 자리에서 채운다 — 못 붙이면 빈 값 그대로", async () => {
    findMany.mockResolvedValue([
      { id: "old", title: "2026년 소상공인 정책자금 융자 공고", agency: "중소벤처기업진흥공단", wedlyCategory: "", fundingGroup: "", applyEnd: null },
      { id: "kept", title: "무엇이든", agency: "", wedlyCategory: "", fundingGroup: "invest", applyEnd: null },
      { id: "none", title: "우수기업 현판 수여식 안내", agency: "한국산업단지공단", wedlyCategory: "", fundingGroup: "", applyEnd: null },
    ]);
    const rows = await loadOpenAnnouncements(q, new Date("2026-09-03T01:00:00Z"));
    const group = (id: string) => rows.find((r: { id: string }) => r.id === id)!.fundingGroup;
    expect(group("old")).toBe("policy");
    expect(group("kept")).toBe("invest");   // 이미 있는 값은 안 건드린다
    expect(group("none")).toBe("");         // 못 붙이면 지어내지 않는다(지도가 「미분류」로 싣는다)
  });

  describe("고친 공고가 나오면 옛 공고는 뺀다", () => {
    const NOW = new Date("2026-12-25T00:00:00Z");
    const seen = (day: number) => new Date(Date.UTC(2026, 10, day));
    const notice = (id: string, title: string, day: number, over: Record<string, unknown> = {}) =>
      ({ id, title, dedupKey: "사업|기관", source: "bizinfo", firstSeenAt: seen(day), applyEnd: null, fundingGroup: "policy", ...over });
    const by = (excInsttNm: string) => ({ raw: { excInsttNm } });
    /** 첫 조회는 열린 공고, 둘째는 이름에 고친 표시가 있는 공고(닫힌 것 포함), 셋째는 갈음할 짝의 운영 기관과 원래 번호. */
    const load = async (open: Record<string, unknown>[], amended = open.filter((r) => String(r.title).includes("수정"))) => {
      findMany.mockReset();
      findMany.mockImplementation(async (arg: { where: Record<string, unknown>; select: Record<string, boolean> }) =>
        arg.select.raw ? [...open, ...amended] : arg.where.status ? open : amended);
      return (await loadOpenAnnouncements(q, NOW)).map((r: { id: string; replaces?: string[] }) => [r.id, r.replaces ?? []]);
    };

    it("가장 새 공고 하나만 남기고, 무엇을 갈음했는지 적는다", async () => {
      expect(await load([notice("old", "모집 공고", 1), notice("new", "모집 수정 공고", 10), notice("etc", "모집 공고", 1, { dedupKey: "다른|기관" })]))
        .toEqual([["new", ["old"]], ["etc", []]]);
      const second = findMany.mock.calls[1][0] as { where: Record<string, unknown> };
      expect(JSON.stringify(second.where)).toContain("수정");
      expect(second.where.status).toBeUndefined(); // 닫힌 것도 본다
      expect(second.where.firstSeenAt).toEqual({ gte: seen(0) }); // 갈음할 수 있는 것만 — 가장 옛 열린 공고의 하루 전부터
    });

    it("열린 공고가 없으면 고친 공고를 찾지 않는다", async () => {
      expect(await load([])).toEqual([]);
      expect(findMany).toHaveBeenCalledTimes(1);
    });

    it("접수가 끝난 고친 공고는 규칙이 바뀌기 전의 키로 남아 있다 — 이름에서 표시를 빼고 견준다", async () => {
      const ended = notice("new", "사업 수정 공고", 10, { dedupKey: "사업수정공고|기관" });
      expect(await load([notice("old", "사업 공고", 1, { dedupKey: "사업공고|기관" })], [ended])).toEqual([]);
    });

    it("같은 날 함께 모은 공고는 표시가 있는 쪽이 새 공고다 — 목록은 새 글부터 읽어 먼저 들어온다", async () => {
      const early = notice("new", "모집 수정 공고", 1);
      const late = notice("old", "모집 공고", 1, { firstSeenAt: new Date(seen(1).getTime() + 60_000) });
      expect(await load([early, late])).toEqual([["new", ["old"]]]);
    });

    it("고친 공고의 접수가 끝났으면 옛 공고도 되살리지 않는다", async () => {
      const ended = notice("new", "모집 수정 공고", 10, { applyEnd: new Date("2026-12-20T00:00:00Z") });
      expect(await load([notice("old", "모집 공고", 1)], [ended])).toEqual([]);
    });

    it("고친 공고보다 하루 넘게 뒤에 나온 공고는 새 회차일 수 있어 남긴다", async () => {
      expect(await load([notice("new", "모집 수정 공고", 1), notice("next", "모집 공고", 20)])).toEqual([["new", []], ["next", []]]);
    });

    it("두 번 고쳤으면 같은 곳에서 나온 것은 뒤의 것만, 다른 곳의 사본은 함께 남긴다", async () => {
      expect(await load([
        notice("old", "모집 공고", 1), notice("first", "모집 수정 공고", 5), notice("second", "모집 수정 공고", 9),
        notice("copy", "모집 수정 공고", 9, { source: "kstartup" }),
      ])).toEqual([["second", ["old", "first"]], ["copy", []]]);
    });

    it("하루 안에 함께 모은 고친 공고 둘은 원래 번호가 큰 쪽이 새 공고다 — 번호로 못 가리면 둘 다 둔다", async () => {
      const pair = (first: string, second: string) =>
        load([notice("second", "모집 수정 공고", 5, { sourceId: second }), notice("first", "모집 수정 공고", 5, { sourceId: first })]);
      expect(await pair("PBLN_000000000120099", "PBLN_000000000120411")).toEqual([["second", ["first"]]]);
      resetOpenAnnouncementsCache();
      expect(await pair("99", "100")).toEqual([["second", ["first"]]]);
      resetOpenAnnouncementsCache();
      expect(await pair("a1f", "b2c")).toEqual([["second", []], ["first", []]]);
    });

    it("원래 번호로 가릴 수 있으면 모은 때와 상관없이 번호를 따른다 — 읽어 온 차례가 달라도 결과는 같다", async () => {
      const at = (hours: number) => new Date(seen(5).getTime() + hours * 3_600_000);
      const url = (n: number) => `https://www.sbiz24.kr/#/pbanc/${n}`;
      const [a, b, c] = [30, 20, 10].map((n, i) => notice("abc"[i], "모집 수정 공고", 5, { sourceId: url(n), firstSeenAt: at(i * 20) }));
      for (const amended of [[a, b, c], [c, b, a], [b, a, c]]) {
        resetOpenAnnouncementsCache();
        expect(await load([a, b, c], amended)).toEqual([["a", ["b", "c"]]]);
      }
    });

    it("번호로 못 가리면 가장 늦게 나온 것을 기준으로 하루 넘게 앞선 것만 뺀다 — 읽어 온 차례가 달라도 같다", async () => {
      const at = (hours: number) => new Date(seen(5).getTime() + hours * 3_600_000);
      const [a, b, c] = [0, 18, 30].map((hours, i) => notice("abc"[i], "모집 수정 공고", 5, { firstSeenAt: at(hours) }));
      for (const amended of [[a, b, c], [b, a, c], [c, b, a]]) {
        resetOpenAnnouncementsCache();
        expect(await load([a, b, c], amended)).toEqual([["b", []], ["c", ["a"]]]);
      }
    });

    it("원래 번호가 고친 공고보다 뒤인 공고는 함께 모았더라도 새 회차일 수 있어 남긴다", async () => {
      expect(await load([notice("new", "모집 수정 공고", 5, { sourceId: "PBLN_10" }), notice("next", "모집 공고", 5, { sourceId: "PBLN_11" })]))
        .toEqual([["new", []], ["next", []]]);
    });

    it("운영 기관이 다르면 이름이 같아도 다른 공고다 — 전국 사업을 여러 기관이 따로 모집한다", async () => {
      expect(await load([notice("old", "모집 공고", 1, by("한국문화산업협회")), notice("new", "모집 수정 공고", 10, by("한국노인인력개발원"))]))
        .toEqual([["old", []], ["new", []]]);
      resetOpenAnnouncementsCache();
      expect(await load([notice("old", "모집 공고", 1, by("울산 경제일자리진흥원")), notice("new", "모집 수정 공고", 10, by("울산경제일자리진흥원"))]))
        .toEqual([["new", ["old"]]]);
    });

    it("운영 기관을 한쪽만 알면 같은 공고인지 알 수 없어 빼지 않는다", async () => {
      expect(await load([notice("old", "모집 공고", 1, by("한국문화산업협회")), notice("new", "모집 수정 공고", 10, { source: "sbiz24" })]))
        .toEqual([["old", []], ["new", []]]);
      resetOpenAnnouncementsCache();
      expect(await load([notice("old", "모집 공고", 1, { source: "sbiz24" }), notice("new", "모집 수정 공고", 10, by("한국노인인력개발원"))]))
        .toEqual([["old", []], ["new", []]]);
    });

    it("옛 공고가 빠지면 다른 곳에 남은 그 사본도 함께 뺀다 — 다른 기관의 옛 공고가 남아 있으면 그쪽 사본일 수 있어 둔다", async () => {
      const copy = notice("copy", "모집 공고", 12, { source: "sbiz24" });
      const group = [notice("old", "모집 공고", 1, by("한국노인인력개발원")), notice("new", "모집 수정 공고", 10, by("한국노인인력개발원")), copy];
      expect(await load(group)).toEqual([["new", ["old", "copy"]]]);
      resetOpenAnnouncementsCache();
      expect(await load([...group, notice("other", "모집 공고", 1, by("한국문화산업협회"))]))
        .toEqual([["new", ["old"]], ["copy", []], ["other", []]]);
    });

    it("고친 공고에 다른 기관의 것이 섞여 있으면 다른 곳의 공고는 누구의 사본인지 알 수 없어 둔다 — 접수가 끝난 고친 공고도 본다", async () => {
      const [ulsan, culture] = ["울산경제일자리진흥원", "한국문화산업협회"].map(by);
      const old = notice("old", "모집 공고", 1, ulsan);
      const [newA, newB] = [notice("newA", "모집 수정 공고", 10, ulsan), notice("newB", "모집 수정 공고", 12, culture)];
      const copy = notice("copy", "모집 공고", 15, { source: "smes24" });
      expect(await load([old, copy], [newA, newB])).toEqual([["copy", []]]);
      resetOpenAnnouncementsCache();
      expect(await load([old, copy, newB], [newA, newB])).toEqual([["copy", []], ["newB", []]]);
      resetOpenAnnouncementsCache();
      expect(await load([old, notice("oldB", "모집 공고", 1, culture), newA, newB, copy]))
        .toEqual([["newA", ["old"]], ["newB", ["oldB"]], ["copy", []]]);
    });

    it("고친 공고보다 한 달 넘게 뒤에 다른 곳에 나온 같은 이름의 공고는 새 회차일 수 있어 둔다", async () => {
      expect(await load([
        notice("old", "모집 공고", 1, by("한국노인인력개발원")), notice("new", "모집 수정 공고", 10, by("한국노인인력개발원")),
        notice("copy", "모집 공고", 41, { source: "sbiz24" }),
      ])).toEqual([["new", ["old"]], ["copy", []]]);
    });

    it("묶는 키에 이름이나 기관이 비면 아무것도 빼지 않는다", async () => {
      const pair = (dedupKey: string) => load([notice("a", "모집 공고", 1, { dedupKey }), notice("b", "모집 수정 공고", 9, { dedupKey })]);
      expect(await pair(" ")).toEqual([["a", []], ["b", []]]);
      resetOpenAnnouncementsCache();
      expect(await pair("모집공고|")).toEqual([["a", []], ["b", []]]);
      resetOpenAnnouncementsCache();
      expect(await pair("|기관")).toEqual([["a", []], ["b", []]]);
    });
  });
});
