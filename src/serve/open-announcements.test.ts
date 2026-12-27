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
    /** 기업마당 공고. 번호가 클수록 새 공고다. */
    const notice = (id: string, title: string, no: number, over: Record<string, unknown> = {}) => ({
      id, title, dedupKey: "사업|기관", source: "bizinfo", sourceId: `PBLN_${String(no).padStart(15, "0")}`, raw: { excInsttNm: "가나진흥원" },
      firstSeenAt: seen(5), applyEnd: null, fundingGroup: "policy", ...over,
    });
    const by = (excInsttNm: string) => ({ raw: { excInsttNm } });
    /** 첫 조회는 열린 공고, 둘째는 이름에 고친 표시가 있는 공고(닫힌 것 포함), 셋째는 갈음할 짝의 운영 기관과 원래 번호. */
    const load = async (open: Record<string, unknown>[], amended = open.filter((r) => String(r.title).includes("수정"))) => {
      resetOpenAnnouncementsCache();
      findMany.mockReset();
      findMany.mockImplementation(async (arg: { where: Record<string, unknown>; select: Record<string, boolean> }) =>
        arg.select.raw ? [...open, ...amended] : arg.where.status ? open : amended);
      return (await loadOpenAnnouncements(q, NOW)).map((r: { id: string }) => r.id);
    };

    it("가장 새 공고 하나만 남긴다", async () => {
      expect(await load([
        notice("old", "모집 공고", 1), notice("first", "모집 수정 공고", 5), notice("second", "모집 수정 공고", 9),
        notice("etc", "모집 공고", 1, { dedupKey: "다른|기관" }),
      ])).toEqual(["second", "etc"]);
      const second = findMany.mock.calls[1][0] as { where: Record<string, unknown> };
      expect(JSON.stringify(second.where)).toContain("수정");
      expect(second.where.status).toBeUndefined(); // 닫힌 것도 본다
    });

    it("열린 공고가 없으면 고친 공고를 찾지 않는다", async () => {
      expect(await load([])).toEqual([]);
      expect(findMany).toHaveBeenCalledTimes(1);
    });

    it("접수가 끝난 고친 공고도 본다 — 규칙이 바뀌기 전의 키로 남아 있으면 이름에서 표시를 빼고 견준다", async () => {
      const ended = notice("new", "사업 수정 공고", 10, { dedupKey: "사업수정공고|기관" });
      expect(await load([notice("old", "사업 공고", 1, { dedupKey: "사업공고|기관" })], [ended])).toEqual([]);
    });

    it("앞뒤는 번호로만 가린다 — 모은 때와 읽어 온 차례는 상관없다", async () => {
      const [a, b, c] = [30, 9, 10].map((no, i) => notice("abc"[i], "모집 수정 공고", no, { firstSeenAt: seen(1 + i) }));
      for (const amended of [[a, b, c], [c, b, a], [b, a, c]]) expect(await load([a, b, c], amended)).toEqual(["a"]);
      expect(await load([notice("new", "모집 수정 공고", 10), notice("next", "모집 공고", 11)])).toEqual(["new", "next"]);
    });

    it("번호가 없거나 번호의 꼴이 다르면 앞뒤를 알 수 없어 둘 다 둔다", async () => {
      for (const sourceId of ["", "a1f", "https://example.kr/view?no=3", null]) {
        expect(await load([notice("old", "모집 공고", 1, { sourceId }), notice("new", "모집 수정 공고", 10)])).toEqual(["old", "new"]);
      }
    });

    it("운영 기관이 다르면 이름이 같아도 다른 공고다 — 전국 사업을 여러 기관이 따로 모집한다", async () => {
      expect(await load([notice("old", "모집 공고", 1, by("한국문화산업협회")), notice("new", "모집 수정 공고", 10, by("한국노인인력개발원"))]))
        .toEqual(["old", "new"]);
      expect(await load([notice("old", "모집 공고", 1, by("울산 경제일자리진흥원")), notice("new", "모집 수정 공고", 10, by("울산경제일자리진흥원"))]))
        .toEqual(["new"]);
    });

    it.each([
      ["ccei", "https://ccei.creativekorea.or.kr/service/business_view.do?seq="],
      ["smes24", "https://portal.smes.go.kr/home/req/pbanc/"],
    ])("운영 기관을 알려 주지 않는 곳의 공고는 빼지 않는다 — %s 는 여러 지역·기관의 공고를 한 이름으로 싣는다", async (source, url) => {
      const at = (no: number) => ({ source, sourceId: `${url}${no}`, raw: { title: "모집" } });
      const [old, changed] = [notice("old", "모집 공고", 0, at(100)), notice("new", "모집 수정 공고", 0, at(120))];
      expect(await load([old, changed])).toEqual(["old", "new"]);
      expect(await load([old], [changed])).toEqual(["old"]);
      // 기업마당에서 같은 이름의 짝이 빠져도 다른 곳의 공고는 누구의 것인지 몰라 둔다.
      expect(await load([notice("biz", "모집 공고", 1), notice("bizNew", "모집 수정 공고", 9), old])).toEqual(["bizNew", "old"]);
    });

    it.each(["notice", "event"])("바뀐 것만 알리는 글(%s)로는 옛 공고를 빼지 않는다 — 신청할 공고가 하나도 남지 않는다", async (programType) => {
      const rows = (structureStatus: string) =>
        [notice("old", "모집 공고", 1), notice("new", "모집 수정 공고", 9, { structureStatus, structure: { programType } })];
      expect(await load(rows("done"))).toEqual(["old", "new"]);
      expect(await load(rows("needs_review"))).toEqual(["old", "new"]);
      // 아직 읽지 않은 공고에 남은 값은 믿지 않는다.
      expect(await load(rows("pending"))).toEqual(["new"]);
      expect(await load([notice("old", "모집 공고", 1), notice("new", "모집 수정 공고", 9, { structureStatus: "done", structure: { programType: "support" } })])).toEqual(["new"]);
    });

    it("바뀐 것만 알리는 글도 자기 접수가 끝났으면 옛 공고를 뺀다 — 두면 지난 마감이 신청할 수 있는 공고로 되살아난다", async () => {
      const ended = notice("new", "모집 변경 공고", 9, { structureStatus: "done", structure: { programType: "notice" } });
      expect(await load([notice("old", "모집 공고", 1)], [ended])).toEqual([]);
      // 번호가 앞선 글이면 그 뒤에 올라온 공고는 그대로 둔다.
      expect(await load([notice("next", "모집 공고", 10)], [ended])).toEqual(["next"]);
    });

    it("묶는 키에 이름이나 기관이 비면 아무것도 빼지 않는다", async () => {
      for (const dedupKey of [" ", "모집공고|", "|기관"]) {
        expect(await load([notice("a", "모집 공고", 1, { dedupKey }), notice("b", "모집 수정 공고", 9, { dedupKey })])).toEqual(["a", "b"]);
      }
    });
  });
});
