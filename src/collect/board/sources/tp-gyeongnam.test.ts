import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { safeAttachmentUrl } from "../../attachment-text";
import { fetchBoardAll, pagingParamsOf } from "../engine";
import { gyeongnamDetailAttachments, parseGyeongnamList, tpGyeongnamConfig } from "./tp-gyeongnam";

/** 고정본: 2026-12-24 실측 `/biz/applyN/list` 1쪽(10건)·5쪽(끝 다음, 0건)과 상세 3874(담당자 정보는 가렸다). */
const read = (name: string) => readFileSync(join(__dirname, "../__fixtures__", name), "utf-8");
const list = read("gntp-list.json");
const listEnd = read("gntp-list-end.json");
const detail = read("gntp-detail.html");
const parse = (json: string) => parseGyeongnamList(json, tpGyeongnamConfig);

/** 고정본 첫 줄의 칸만 바꾼 목록. */
function withFirst(patch: Record<string, unknown>): string {
  const data = JSON.parse(list) as { bizNotiList: Record<string, unknown>[] };
  data.bizNotiList[0] = { ...data.bizNotiList[0], ...patch };
  return JSON.stringify(data);
}

describe("tp-gyeongnam 경남테크노파크 — 목록 파싱", () => {
  it("1쪽 10건을 읽고 첫 행이 맞다 — 상세 주소는 예전과 같은 꼴이다", () => {
    const rows = parse(list);
    expect(rows).toHaveLength(10);
    expect(rows[0]).toEqual({
      title: "2027년 우주항공산업분야 전략기업 육성 지원사업 R&D 품목발굴 수요조사 공고",
      detailUrl: "https://www.gntp.or.kr/biz/applyInfo/3874",
      dateText: "2026-12-22 ~ 2027-01-22",
      category: "",
      agency: "경남테크노파크",
    });
    expect(new Set(rows.map((r) => r.detailUrl)).size).toBe(10);
    expect(rows.every((r) => /^\d{4}-\d{2}-\d{2} ~ \d{4}-\d{2}-\d{2}$/.test(r.dateText ?? ""))).toBe(true);
  });

  it("담당 부서를 기관명으로 쓰지 않는다", () => {
    expect(new Set(parse(list).map((r) => r.agency))).toEqual(new Set(["경남테크노파크"]));
  });

  it("★시작일만 있으면 마감일로 읽히지 않게 「시작 ~」로 남긴다", () => {
    expect(parse(withFirst({ BUSINESS_REPT_END: null }))[0].dateText).toBe("2026-12-22 ~");
    expect(parse(withFirst({ BUSINESS_REPT_START: null }))[0].dateText).toBe("2027-01-22");
    expect(parse(withFirst({ BUSINESS_REPT_START: "", BUSINESS_REPT_END: "예산 소진 시" }))[0].dateText).toBe("");
  });

  it("글 번호가 글자로 와도 읽고, 번호나 제목이 없으면 그 줄만 버린다", () => {
    expect(parse(withFirst({ BUSINESS_NOTI_SEQ: "3874" }))[0].detailUrl).toBe("https://www.gntp.or.kr/biz/applyInfo/3874");
    expect(parse(withFirst({ BUSINESS_NOTI_SEQ: null }))).toHaveLength(9);
    expect(parse(withFirst({ BUSINESS_NOTI_SEQ: "../x" }))).toHaveLength(9);
    expect(parse(withFirst({ BUSINESS_NOTI_NM: " " }))).toHaveLength(9);
  });

  it("끝 다음 쪽·JSON 이 아닌 응답·칸 이름이 바뀐 응답은 0건이다(지어내지 않는다)", () => {
    expect(parse(listEnd)).toEqual([]);
    expect(parse("<html><body>점검 중</body></html>")).toEqual([]);
    expect(parse("null")).toEqual([]);
    expect(parse("")).toEqual([]);
    expect(parse(list.replace("bizNotiList", "bizNotiRows"))).toEqual([]);
  });
});

describe("tp-gyeongnam 엔진 수집", () => {
  function deps(pages: (url: string) => string) {
    return {
      fetchText: vi.fn(async (url: string) => pages(url)),
      prevOpenCount: 0,
      askModel: vi.fn(async () => "{}"),
      onAllFailed: vi.fn(),
    };
  }

  it("목록 주소는 JSON 응답이고 쪽 번호만 바뀐다", () => {
    expect(tpGyeongnamConfig.list.url(2)).toBe(
      "https://www.gntp.or.kr/biz/applyN/list?pageIndex=2&register=all&searchOption=bizNotiNm",
    );
    expect(pagingParamsOf(tpGyeongnamConfig)).toEqual(["pageIndex"]);
  });

  it("예전 HTML 목록처럼 공고가 안 든 응답이면 실패로 알린다", async () => {
    const d = deps(() => `<html><table><tbody id="gridData"></tbody></table></html>`);
    await expect(fetchBoardAll(tpGyeongnamConfig, d)).rejects.toThrow();
    expect(d.onAllFailed).toHaveBeenCalledTimes(1);
  });

  it("1쪽을 읽고 빈 쪽에서 멈춘다 — 10건이 저장되고 실패 알림은 없다", async () => {
    const d = deps((url) => (url.includes("pageIndex=1&") ? list : listEnd));
    const out = await fetchBoardAll(tpGyeongnamConfig, d);
    expect(JSON.stringify(out).match(/"sourceId"/g)).toHaveLength(10);
    expect(d.onAllFailed).not.toHaveBeenCalled();
  });
});

describe("tp-gyeongnam 상세 첨부 — 실사이트 고정본(3874)", () => {
  const url = (n: number) =>
    `https://www.gntp.or.kr/dextnj/streamDownload?uuid=4b7a4f61-fdae-11f1-8555-0242ac110002&fileSerialNo=${n}`;

  it("「다운로드」 단추에서 2건을 거두고 「내용보기」는 담지 않는다", () => {
    const files = gyeongnamDetailAttachments(detail);
    expect(files).toEqual([
      { name: "붙임1. 2027년 우주항공산업분야 전략기업 육성 지원사업 R&D 품목발굴 수요조사 공고.pdf", url: url(1), kind: "pdf" },
      { name: "붙임2. 2027년 우주항공산업분야 전략기업 육성 지원사업 수요조사서.hwpx", url: url(2), kind: "hwpx" },
    ]);
    for (const f of files) expect(safeAttachmentUrl(f.url)).toBe(f.url);
  });

  it("설정에 걸려 있고, 단추가 없는 상세는 0건이다", () => {
    expect(tpGyeongnamConfig.detailAttachments?.({
      html: "", pageHtml: detail, detailUrl: "https://www.gntp.or.kr/biz/applyInfo/3874", baseUrl: tpGyeongnamConfig.baseUrl,
    })).toHaveLength(2);
    expect(gyeongnamDetailAttachments(detail.replaceAll("btn-download", "btn-none"))).toEqual([]);
  });
});
