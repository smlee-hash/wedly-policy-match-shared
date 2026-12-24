import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHtml } from "../html";
import { fetchBoardAll, pagingParamsOf } from "../engine";
import { cbtpConfig, cbtpHasNoAttachment, isCbtpDropTitle, parseCbtpList, parseCbtpRaw } from "./cbtp";
import { readBoardDetail } from "../detail-fill";
import { safeAttachmentUrl } from "../../attachment-text";

/**
 * ★손으로 쓴 HTML 대신 **실사이트 고정본**으로 잰다.
 * 창원 사고: 지어낸 HTML 로 시험하면 선택자 오타가 그대로 통과한다.
 * 고정본: 2026-12-24 실측 사업공고 1·2쪽(`/bbs/list.do?key=2608180019&pageIndex=1·2`) — 11월 말 새 홈페이지.
 */
const read = (name: string) => readFileSync(join(__dirname, "../__fixtures__", name), "utf-8");
const listHtml = read("cbtp-list.html");
const listP2Html = read("cbtp-list-p2.html");
const NOW = Date.parse("2026-12-24T00:00:00Z");
const rows = parseCbtpList(listHtml, 1, NOW);
const rowsP2 = parseCbtpList(listP2Html, 2, NOW);
const combined = parseCbtpList(listHtml + listP2Html, 1, NOW);
const VIEW = "https://www.cbtp.or.kr/bbs/view.do?key=2608180019&pstSn=";

describe("충북테크노파크 사업공고 목록 읽기 — 실사이트 고정본", () => {
  it("1쪽 고정본에서 10건(붙박이 5 + 일반 5)을 읽고 첫 행이 맞다", () => {
    expect(rows).toHaveLength(10);
    expect(rows[0]).toEqual({
      title: "충북 K-방산 델타클럽 회원사 추가 모집 공고",
      detailUrl: `${VIEW}2612220001`,
      dateText: "2026-12-22 ~ 2027-01-14",
      category: "충북테크노파크",
      agency: "충북테크노파크",
    });
    expect(rows[5]).toMatchObject({
      title: "「2027년 이차전지 기술시장 경쟁력 강화 지원」 사업의 기술개발지원 수혜기업 모집공고",
      detailUrl: `${VIEW}2612160006`,
      dateText: "2026-12-21 ~ 2027-01-15",
      category: "(재)충북테크노파크 차세대에너지센터",
    });
  });

  it("★상세 주소는 key·pstSn 뿐이다 — 쪽 번호를 넣으면 같은 글이 쪽마다 다른 줄이 된다", () => {
    expect(
      [...rows, ...rowsP2].every((r) =>
        /^https:\/\/www\.cbtp\.or\.kr\/bbs\/view\.do\?key=2608180019&pstSn=\d+$/.test(r.detailUrl),
      ),
    ).toBe(true);
  });

  it("접수기간은 시작 ~ 끝 두 날짜다", () => {
    for (const row of [...rows, ...rowsP2]) {
      expect(row.dateText).toMatch(/^20\d{2}-\d{2}-\d{2} ~ 20\d{2}-\d{2}-\d{2}$/);
    }
  });

  it("날짜는 마지막 칸에서만 집는다 — 제목에 날짜가 있어도 접수기간이 바뀌지 않는다", () => {
    const html = listHtml.replace("충북 K-방산 델타클럽 회원사 추가 모집 공고", "추가 모집 공고(2025-01-02 ~ 2025-02-03)");
    expect(html).not.toBe(listHtml);
    expect(parseCbtpList(html, 1, NOW)[0].dateText).toBe("2026-12-22 ~ 2027-01-14");
  });

  it("1쪽+2쪽을 합쳐 파싱해도 상세 열쇠 중복이 없고 20건이다", () => {
    const urls = combined.map((r) => r.detailUrl);
    expect(new Set(urls).size).toBe(urls.length);
    expect(combined).toHaveLength(20);
    expect(rowsP2).toHaveLength(10);
  });

  it("2쪽 첫 행이 1쪽과 다르다 — 첨부 없는 글도 똑같이 읽는다", () => {
    expect(rowsP2[0]).toMatchObject({
      title: "지역중소기업 밀집지역 생태계 공동회복 지원과제 수요기업 모집 수정공고",
      detailUrl: `${VIEW}2610131340`,
      dateText: "2026-10-06 ~ 2026-10-28",
    });
  });
});

describe("거르개 — 버릴 것만 지정한다", () => {
  const TITLE = "충북 K-방산 델타클럽 회원사 추가 모집 공고";

  it("DROP 거르개가 심은 제목을 실제로 버린다", () => {
    const dropped = parseCbtpList(listHtml.replace(TITLE, "2026년 평가위원 모집"), 1, NOW);
    expect(dropped.some((r) => r.title.includes("평가위원"))).toBe(false);
    expect(dropped).toHaveLength(9);
    expect(isCbtpDropTitle("2026년 평가위원 모집")).toBe(true);
    expect(isCbtpDropTitle("입찰 공고")).toBe(true);
    expect(isCbtpDropTitle("만족도 설문조사 안내")).toBe(true);
    expect(isCbtpDropTitle("합격자 발표")).toBe(true);
    expect(isCbtpDropTitle("직원 채용 공고")).toBe(true);
  });

  it("「채용」을 통째로 버리지 않는다 — 채용 지원사업이 죽으면 안 된다", () => {
    expect(isCbtpDropTitle("충북 중소기업 채용 지원사업 모집 공고")).toBe(false);
    expect(
      parseCbtpList(
        listHtml.replace(TITLE, "2026년 방위산업 중소기업 신규직원 채용 지원사업 참여기업 모집공고"),
        1,
        NOW,
      ).some((r) => r.title.includes("채용 지원사업")),
    ).toBe(true);
  });
});

describe("붙박이 공지 — 1년 넘은 것은 담지 않는다", () => {
  it("「중요 공지」 핀이 있는 줄이 1년을 넘으면 아예 안 담는다", () => {
    const old = parseCbtpList(listHtml, 1, Date.parse("2030-01-01T00:00:00Z"));
    expect(old).toHaveLength(5);
    expect(old.some((r) => r.detailUrl === `${VIEW}2612220001`)).toBe(false);
    expect(old.some((r) => r.detailUrl === `${VIEW}2612160006`)).toBe(true);
  });

  it("거르개 전 원본은 붙박이까지 10줄 그대로다 — 서식 변경 판정은 이걸로 한다", () => {
    expect(parseCbtpRaw(listHtml)).toHaveLength(10);
    expect(cbtpConfig.validationParse).toBe(parseCbtpRaw);
  });
});

describe("충북테크노파크 설정", () => {
  it("쪽넘김은 GET pageIndex", () => {
    expect(cbtpConfig.list.url(1)).toBe("https://www.cbtp.or.kr/bbs/list.do?key=2608180019&pageIndex=1");
    expect(cbtpConfig.list.url(2)).toBe("https://www.cbtp.or.kr/bbs/list.do?key=2608180019&pageIndex=2");
    expect(pagingParamsOf(cbtpConfig)).toEqual(["pageIndex"]);
    expect(cbtpConfig.list.maxPages).toBe(15);
  });

  it("지역은 충북이고 새 홈페이지는 UTF-8 이다", () => {
    expect(cbtpConfig.region).toBe("충북");
    expect(cbtpConfig.id).toBe("cbtp");
    expect(cbtpConfig.agency).toBe("충북테크노파크");
    expect(cbtpConfig.label).toBe("충북테크노파크");
    expect(cbtpConfig.charset).toBe("utf-8");
  });

  it("서식 변경 감지가 살아 있다 — 1은 검사를 끈 것과 같다", () => {
    expect(cbtpConfig.expectMinRows).toBe(5);
  });
});

/**
 * ★판정기를 망가뜨려 본다 — 안 하면 위 시험들이 「그냥 통과하는 글」일 뿐이다.
 */
describe("망가뜨려 보기", () => {
  function fetchDeps(html: string) {
    return {
      fetchText: vi.fn(async () => html),
      prevOpenCount: 0,
      askModel: vi.fn(async () => "{}"),
      onAllFailed: vi.fn(),
    };
  }

  it("행 선택자가 한 글자 틀리면 0행이고, 엔진은 짐작으로 읽지 않고 실패로 알린다", async () => {
    const broken = listHtml.replaceAll("table-st1", "table-st1-x");
    expect(parseCbtpList(broken, 1, NOW)).toHaveLength(0);
    const deps = fetchDeps(broken);
    await expect(fetchBoardAll(cbtpConfig, deps)).rejects.toThrow();
    expect(deps.onAllFailed).toHaveBeenCalledTimes(1);
  });

  it("제목 칸(td.tit)이 바뀌면 한 줄도 못 읽는다", () => {
    expect(parseCbtpList(listHtml.replaceAll('class="tit txt-lf"', 'class="tit-x txt-lf"'), 1, NOW)).toHaveLength(0);
  });

  it("글 번호가 사라지면 한 줄도 안 담는다(제목만 저장하지 않는다)", () => {
    expect(parseCbtpList(listHtml.replaceAll("pstSn=", "pstSm="), 1, NOW)).toHaveLength(0);
  });

  it("접수기간 칸이 비면 날짜를 비운다(오늘 날짜를 지어내지 않는다)", () => {
    const parsed = parseCbtpList(listHtml.replaceAll(/20\d{2}-\d{2}-\d{2}/g, ""), 1, NOW);
    expect(parsed.length).toBeGreaterThan(0);
    expect(parsed.every((r) => r.dateText === "")).toBe(true);
  });
});

/**
 * 상세 읽기 — 실사이트 고정본 둘(2026-12-24, 담당자 이름·전화·메일은 가렸다).
 * 첨부 있는 글 pstSn=2612220001, 첨부 없는 글 pstSn=2610131340.
 */
describe("충북테크노파크 상세 — 첨부가 있으면 첨부, 없으면 본문", () => {
  const withAttach = read("cbtp-detail.html");
  const noAttach = read("cbtp-detail-noattach.html");

  function stubHtml(html: string) {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })));
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("첨부 3건을 이름·주소 그대로 거두고 본문 그림은 첨부로 세지 않는다", async () => {
    stubHtml(withAttach);
    const r = await readBoardDetail(cbtpConfig, `${VIEW}2612220001`);
    if (r.kind !== "ok" || !("list" in r.attachments)) throw new Error("상세를 읽지 못했다");
    const base = "https://www.cbtp.or.kr/atch/download.do?key=2608180019&pstSn=2612220001&encrptNm=";
    expect(r.attachments.list).toEqual([
      { name: "[공고문] 충북 K-방산 델타클럽 회원사 추가 모집 공고.pdf", url: `${base}b56d5f73ba1e4a39b7d4628d20c10a5c`, kind: "pdf" },
      { name: "[붙임1] 충북 K-방산 델타클럽 가입신청서.hwp", url: `${base}d0cdc74d60d741bbad302fdff75540f1`, kind: "hwp" },
      { name: "[붙임2] 개인정보 수집·이용·제공 동의서.hwp", url: `${base}a325f503a3e9432197543fede7abdc8b`, kind: "hwp" },
    ]);
    for (const a of r.attachments.list) expect(safeAttachmentUrl(a.url)).not.toBeNull();
    expect(r.text).toBe("");
  });

  it("★첨부가 있으면 본문에 글자가 있어도 비워 둔다 — 채우면 첨부 공고문 읽기를 건너뛴다", async () => {
    const html = withAttach.replace('<div class="editor-text">', '<div class="editor-text"><p>공고문 그림의 글자판입니다</p>');
    expect(html).not.toBe(withAttach);
    stubHtml(html);
    expect(await readBoardDetail(cbtpConfig, `${VIEW}2612220001`)).toMatchObject({ kind: "ok", text: "" });
  });

  it("첨부 없는 글은 실패가 아니라 첨부 0건이고, 본문에서 자격조건을 읽는다", async () => {
    expect(parseHtml(noAttach).querySelectorAll(cbtpConfig.attachmentsScopeSelector!)).toHaveLength(0);
    expect(cbtpHasNoAttachment(noAttach)).toBe(true);
    stubHtml(noAttach);
    const r = await readBoardDetail(cbtpConfig, `${VIEW}2610131340`);
    expect(r).toMatchObject({ kind: "ok", attachments: { list: [] } });
    const text = r.kind === "ok" ? r.text : "";
    expect(text).toContain("신청제외대상");
    expect(text).toContain("국세 및 지방세 체납 기업 또는 대표자");
    // 담당자 칸(이름·전화·메일)은 본문 상자 밖이라 저장하지 않는다.
    expect(text).not.toContain("담당자메일");
  });

  it("★첨부 상자 이름이 바뀌면(링크는 남음) 실패로 남긴다 — 첨부가 조용히 사라지지 않게", async () => {
    const renamed = withAttach.replaceAll('class="attr-st1"', 'class="attr-st2"');
    expect(cbtpHasNoAttachment(renamed)).toBe(false);
    stubHtml(renamed);
    expect(await readBoardDetail(cbtpConfig, `${VIEW}2612220001`)).toEqual({
      kind: "fail",
      reason: "첨부 영역 선택자 미적중",
    });
  });

  it("본문 상자가 없거나 이름이 바뀐 화면은 「첨부 없음」으로 보지 않는다(서식 변경·점검 화면)", () => {
    expect(cbtpHasNoAttachment(noAttach.replaceAll('class="bbs-body"', 'class="bbs-body-x"'))).toBe(false);
    expect(cbtpHasNoAttachment(noAttach.replaceAll('class="editor-text"', 'class="editor-x"'))).toBe(false);
    expect(cbtpHasNoAttachment("<html><body>서비스 점검 중입니다</body></html>")).toBe(false);
    expect(cbtpHasNoAttachment("")).toBe(false);
  });
});
