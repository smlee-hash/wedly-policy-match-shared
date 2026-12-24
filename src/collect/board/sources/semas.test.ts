import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ddayToYmd, fetchSemasDetail, parseSemasList, semasConfig, semasDetailAttachments } from "./semas";
import { parseHtml } from "../html";
import type { BoardFetchInit } from "../types";

const list = readFileSync(join(__dirname, "../__fixtures__/w3-semas-list.html"), "utf-8");
/** 2026-08-27 00:00 KST */
const NOW = new Date("2026-08-26T15:00:00.000Z");

describe("semas D-day 환산", () => {
  it("D - N 은 수집 시점(KST) + N 일의 YYYY-MM-DD 다", () => {
    expect(ddayToYmd("D - 34", NOW)).toBe("2026-09-30");
    expect(ddayToYmd("D - 0", NOW)).toBe("2026-08-27");
  });
  it("D - DAY 는 오늘(KST)이다", () => {
    expect(ddayToYmd("D - DAY", NOW)).toBe("2026-08-27");
    expect(ddayToYmd("D-DAY", NOW)).toBe("2026-08-27");
  });
  it("못 읽으면 빈 값이다", () => {
    expect(ddayToYmd("마감", NOW)).toBe("");
    expect(ddayToYmd("", NOW)).toBe("");
  });
});

describe("semas 소상공인시장진흥공단 — 목록 파싱", () => {
  it("sbiz24 pbanc 행을 뽑고 .date 의 정확한 기간을 우선 쓴다", () => {
    const rows = parseSemasList(list, semasConfig, NOW);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    const first = rows[0];
    expect(first.title).toContain("스마트상점 기술보급사업");
    expect(first.detailUrl).toBe("https://www.sbiz24.kr/#/pbanc/821");
    expect(first.dateText).toBe("2026-08-26 ~ 2026-09-30");
    // 상세가 스크립트 화면이라 목록 요약이 유일한 자격조건 원문 — 지원대상이 실려 있어야 한다
    expect(first.targetText ?? "").toContain("지원대상");
  });

  it("모든 행의 dateText 에 날짜가 있다(.date 우선, 없으면 D-day 환산)", () => {
    for (const r of parseSemasList(list, semasConfig, NOW)) {
      expect(r.dateText).toMatch(/20\d{2}-\d{2}-\d{2}/);
    }
  });
});

describe("semas — config", () => {
  it("목록 URL 은 page 매개변수로 쪽을 넘긴다", () => {
    expect(semasConfig.list.url(2)).toBe(
      "https://www.semas.or.kr/web/board/webBoardList.kmdc?bCd=2001&pNm=BOA0101&page=2",
    );
  });
  it("sbiz24 호스트를 허용하고 상세는 JSON 통로로 읽는다", () => {
    expect(semasConfig.allowedHosts).toEqual(["www.sbiz24.kr"]);
    expect(semasConfig.detailFetch).toBe(fetchSemasDetail);
    expect(semasConfig.detailContentSelector).toBe("#sbiz24-body");
  });
});

describe("semas — 소상공인24 상세·첨부(NO.1075)", () => {
  const fx = JSON.parse(readFileSync(join(__dirname, "../__fixtures__/semas-sbiz24-553.json"), "utf-8"));
  const URL_553 = "https://www.sbiz24.kr/#/pbanc/553";
  const PAGE = "https%3A%2F%2Fwww.sbiz24.kr%2F%23%2Fpbanc%2F553";
  type Call = { url: string; init?: BoardFetchInit };
  /** 첨부 묶음 이름에 맞는 고정본을 돌려주는 가짜 요청. */
  const fake = (over: { view?: unknown; doc?: unknown } = {}) => {
    const calls: Call[] = [];
    const fetchText = async (url: string, init?: BoardFetchInit) => {
      calls.push({ url, init });
      if (url.endsWith("/api/pbanc/553")) return JSON.stringify(fx.detail);
      const group = JSON.parse(init?.body ?? "{}").search.groupId as string;
      return JSON.stringify(group === "pbancdocView-553" ? (over.view ?? fx.view) : (over.doc ?? fx.doc));
    };
    return { calls, fetchText };
  };
  const filesOf = (list: unknown[]) => ({ result: true, data: { default: { list } } });

  it("본문을 읽을 때 화면 주소 머리글을 함께 보낸다(없으면 서버가 500)", async () => {
    const { calls, fetchText } = fake();
    const html = await fetchSemasDetail(URL_553, fetchText);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://www.sbiz24.kr/api/pbanc/553");
    expect(calls[0].init?.headers?.["X-Page-Url"]).toBe(PAGE);
    expect(parseHtml(html).querySelector("#sbiz24-body")?.text).toContain("수출지원사업");
  });

  it("없는 공고(default: null)와 다른 모양의 주소는 빈 글", async () => {
    expect(await fetchSemasDetail(URL_553, async () => JSON.stringify({ result: true, data: { default: null } }))).toBe("");
    const { calls, fetchText } = fake();
    expect(await fetchSemasDetail("https://www.sbiz24.kr/#/lcgPbanc/553", fetchText)).toBe("");
    expect(calls).toEqual([]);
  });

  it("공고문 묶음 → 첨부 묶음 차례로 읽어 내려받기 주소를 만든다", async () => {
    const { calls, fetchText } = fake();
    const list = await semasDetailAttachments(URL_553, fetchText);
    expect(calls.map((c) => [c.init?.method, c.init?.headers?.["Origin-Method"]])).toEqual([["POST", "GET"], ["POST", "GET"]]);
    expect(list).toEqual([
      {
        name: "2026년도_중소기업_수출지원사업_통합공고.pdf",
        url: "https://www.sbiz24.kr/api/cmmn/file/e112ee16-09cd-4ec6-bc12-d9439a47057e",
        kind: "pdf",
      },
      {
        name: "2026년도_중소기업_수출지원사업_통합공고.hwpx",
        url: "https://www.sbiz24.kr/api/cmmn/file/d820f498-8732-4383-a592-c70ca8201f04",
        kind: "hwpx",
      },
    ]);
  });

  it("두 묶음에 겹친 같은 파일은 한 번만, 지운 파일은 담지 않는다", async () => {
    const f = (fileId: string, fileNm: string, fileSz: number, delYn = false) => ({ fileId, fileNm, fileSz, delYn });
    const { fetchText } = fake({
      view: filesOf([f("a", "공고문.pdf", 100)]),
      doc: filesOf([f("b", "공고문.pdf", 100), f("c", "공고문.pdf", 200), f("d", "옛 공고문.hwp", 300, true)]),
    });
    const list = await semasDetailAttachments(URL_553, fetchText);
    expect(list.map((a) => a.url.split("/").pop())).toEqual(["a", "c"]);
  });

  it("첨부가 없는 공고는 빈 목록, 응답 모양이 바뀌면 던진다(「없음」으로 굳히지 않는다)", async () => {
    expect(await semasDetailAttachments(URL_553, fake({ view: filesOf([]), doc: filesOf([]) }).fetchText)).toEqual([]);
    await expect(semasDetailAttachments(URL_553, fake({ view: { result: false } }).fetchText)).rejects.toThrow("모양이 바뀜");
    await expect(semasDetailAttachments("https://www.sbiz24.kr/", fake().fetchText)).rejects.toThrow("공고 번호");
  });
});
