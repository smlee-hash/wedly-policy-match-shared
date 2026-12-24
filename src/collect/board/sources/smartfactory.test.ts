import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fetchSmartfactoryDetail, parseSmartfactoryList, smartfactoryConfig, smartfactoryDetailAttachments } from "./smartfactory";
import type { BoardFetchInit } from "../types";

const list = readFileSync(join(__dirname, "../__fixtures__/w4-sf-list.json"), "utf-8");
const dtl = readFileSync(join(__dirname, "../__fixtures__/w4-sf-dtl.json"), "utf-8");

describe("smartfactory — JSON 목록 파싱", () => {
  it("pbancList 에서 행을 뽑고 접수기간의 시각을 지운다(함정4)", () => {
    const rows = parseSmartfactoryList(list);
    expect(rows.length).toBe(10);
    const r = rows.find((x) => x.title.includes("HD현대사이트솔루션"));
    expect(r?.detailUrl).toBe("https://www.smart-factory.kr/usr/bg/ba/ma/bsnsPbancDtl?pbancId=2026-N-0182&pbancSn=2");
    expect(r?.dateText).toBe("2026-08-28 ~ 2026-09-18");
    expect(r?.dateText).not.toContain(":");
  });
  it("HTML 이 오면(장애) 빈 배열", () => {
    expect(parseSmartfactoryList("<html><body>점검중</body></html>")).toEqual([]);
  });
});

describe("smartfactory — detailFetch 훅", () => {
  it("상세 API 를 POST 로 부르고 pbancCn 본문을 돌려준다", async () => {
    const calls: Array<{ url: string; init?: { method: string; body: string } }> = [];
    const html = await fetchSmartfactoryDetail(
      "https://www.smart-factory.kr/usr/bg/ba/ma/bsnsPbancDtl?pbancId=2026-N-0182&pbancSn=2",
      async (url, init) => { calls.push({ url, init: init as never }); return dtl; },
    );
    expect(calls[0].url).toBe("https://www.smart-factory.kr/usr/bg/ba/ma/bsnsPbanc/selectBsnsPbancDtlPage.do");
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.body).toContain('"pbancId":"2026-N-0182"');
    expect(html).toContain("중소벤처기업부 공고");
    expect(html.length).toBeGreaterThan(500);
  });
  it("pbancId 가 없으면 빈 문자열(요청 안 함)", async () => {
    const html = await fetchSmartfactoryDetail("https://www.smart-factory.kr/usr/bg/ba/ma/bsnsPbancDtl", async () => dtl);
    expect(html).toBe("");
  });
});

describe("smartfactory — 첨부(NO.1075)", () => {
  const files = readFileSync(join(__dirname, "../__fixtures__/smartfactory-files.json"), "utf-8");
  const DETAIL = "https://www.smart-factory.kr/usr/bg/ba/ma/bsnsPbancDtl?pbancId=2026-N-0182&pbancSn=2";

  it("상세가 알려 준 묶음 번호로 목록을 불러 내려받기 주소를 만든다", async () => {
    const calls: Array<{ url: string; init?: BoardFetchInit }> = [];
    const html = await fetchSmartfactoryDetail(DETAIL, async () => dtl);
    const list = await smartfactoryDetailAttachments(html, async (url, init) => { calls.push({ url, init }); return files; });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://www.smart-factory.kr/files/selectTmpltAtchList.do");
    expect(JSON.parse(calls[0].init?.body ?? "{}").atchFileId).toBe("PT11oX000771709");
    expect(list.map((a) => a.kind)).toEqual(["hwpx", "hwpx", "hwpx", "pdf"]);
    expect(list[3].name).toBe("중기부_공고_제2026_677호_2027년_제조기반기업_공정자동화_구축_지원사업_수정_공고.pdf");
    // 번호는 이미 주소용으로 바뀐 값이다 — 한 번 더 바꾸면(%252F) 서버가 못 읽는다.
    expect(list.every((a) => a.url.startsWith("https://www.smart-factory.kr/file/imageFileDownload.do?atchFileId="))).toBe(true);
    expect(list.some((a) => a.url.includes("%25"))).toBe(false);
  });

  it("묶음 번호가 비면 첨부 없음(요청 안 함), 번호 칸이 사라지거나 목록 모양이 바뀌면 던진다", async () => {
    const info = (v: object) => JSON.stringify({ modelAndView: { model: { pbancInfo: { pbancCn: "<p>본문</p>", ...v } } } });
    let asked = 0;
    const count = async () => { asked += 1; return files; };
    const empty = await fetchSmartfactoryDetail(DETAIL, async () => info({ atchFileId: null }));
    expect(await smartfactoryDetailAttachments(empty, count)).toEqual([]);
    const gone = await fetchSmartfactoryDetail(DETAIL, async () => info({}));
    await expect(smartfactoryDetailAttachments(gone, count)).rejects.toThrow("묶음 번호 칸이 없음");
    expect(asked).toBe(0);
    const ok = await fetchSmartfactoryDetail(DETAIL, async () => dtl);
    await expect(smartfactoryDetailAttachments(ok, async () => "{}")).rejects.toThrow("모양이 바뀜");
  });

  it("지운 파일은 담지 않는다", async () => {
    const one = JSON.parse(files);
    one.modelAndView.model.fileList[0].delYn = "Y";
    const html = await fetchSmartfactoryDetail(DETAIL, async () => dtl);
    expect(await smartfactoryDetailAttachments(html, async () => JSON.stringify(one))).toHaveLength(3);
  });
});

describe("smartfactory — config", () => {
  it("목록은 POST init 으로 페이지를 넘긴다", () => {
    const init = smartfactoryConfig.list.init?.(3);
    expect(init?.method).toBe("POST");
    expect(init?.body).toContain('"currentPage":3');
    expect(smartfactoryConfig.detailFetch).toBe(fetchSmartfactoryDetail);
  });
  it("전체가 아니라 접수중(ING)만 7쪽까지 — 최신 30건 밖의 열린 공고 누락 방지(적대 리뷰)", () => {
    const init = smartfactoryConfig.list.init?.(1);
    expect(init?.body).toContain('"rcptStts":"ING"');
    expect(smartfactoryConfig.list.maxPages).toBe(7);
  });
});

describe("smartfactory — 분야 칸(독립 검사 4차: 사업·컨소시엄 이름이 분야 알약에 들어가던 문제)", () => {
  it("사업 분류명을 category 로 싣지 않는다(제목에 이미 들어 있다)", () => {
    const rows = parseSmartfactoryList(list);
    expect(rows.every((r) => !r.category)).toBe(true);
    expect(rows.some((r) => r.title.includes("HD현대사이트솔루션"))).toBe(true);
  });
});
