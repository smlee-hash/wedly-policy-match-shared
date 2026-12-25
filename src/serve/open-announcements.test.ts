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
    /** 첫 조회는 열린 공고, 둘째는 이름에 고친 표시가 있는 공고 전부(닫힌 것 포함), 셋째는 갈음할 짝의 운영 기관. */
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
      ])).toEqual([["second", ["old", "first"]], ["copy", ["old"]]]);
    });

    it("운영 기관이 다르면 이름이 같아도 다른 공고다 — 전국 사업을 여러 기관이 따로 모집한다", async () => {
      const by = (excInsttNm: string) => ({ raw: { excInsttNm } });
      expect(await load([notice("old", "모집 공고", 1, by("한국문화산업협회")), notice("new", "모집 수정 공고", 10, by("한국노인인력개발원"))]))
        .toEqual([["old", []], ["new", []]]);
      resetOpenAnnouncementsCache();
      expect(await load([notice("old", "모집 공고", 1, by("울산 경제일자리진흥원")), notice("new", "모집 수정 공고", 10, by("울산경제일자리진흥원"))]))
        .toEqual([["new", ["old"]]]);
    });

    it("묶는 키가 비면 아무것도 빼지 않는다", async () => {
      expect(await load([notice("a", "모집 공고", 1, { dedupKey: "" }), notice("b", "모집 수정 공고", 9, { dedupKey: " " })]))
        .toEqual([["a", []], ["b", []]]);
    });
  });
});
