import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isJsonListPageWithinRange, isProvenEmptyBoardPage } from "./page-end";
import { ansanConfig } from "./sources/ansan";
import { gtpConfig } from "./sources/gtp";
import { gwsinboConfig } from "./sources/gwsinbo";
import { irisConfig } from "./sources/iris";
import { kosmesConfig } from "./sources/kosmes";
import { kotraConfig } from "./sources/kotra";
import { seoultpConfig } from "./sources/seoultp";
import { smartfactoryConfig } from "./sources/smartfactory";
import { tpGyeongnamConfig } from "./sources/tp-gyeongnam";
import type { BoardConfig } from "./types";

const fields = {
  title: { selector: "td.subject a" },
  detailUrl: { selector: "td.subject a", attr: "href" },
  date: { selector: "td.date" },
};

function board(rowSelector: string, extra: Partial<BoardConfig> = {}): BoardConfig {
  return {
    id: "tp-x",
    label: "X테크노파크",
    agency: "X테크노파크",
    region: "부산",
    baseUrl: "https://x.kr/b/",
    list: {
      url: (p) => `https://x.kr/b/list?p=${p}`,
      maxPages: 99,
      rowSelector,
      fields,
    },
    expectMinRows: 3,
    ...extra,
  };
}

const KOTRA_EMPTY = `<div class="card"><div class="card-inner"><div class="card-body">조회된 데이터가 없습니다.</div></div></div>
<input type="hidden" id="limtTotCnt" value="91"><div class="pagination">1</div>`;
const IRIS_EMPTY = `<ul class="dbody"><li><div class="form-row" style="text-align:center;"><div class="group"><span class="title">데이터가 존재하지 않습니다.</span></div></div></li></ul>`;
const ANSAN_EMPTY = `<table class="p-table simple"><tbody><tr><td colspan="5">등록된 게시글이 존재하지 않습니다.</td></tr></tbody></table>`;
const GWSINBO_EMPTY = `<table class="basic_board"><thead><tr><th>제목</th></tr></thead><tbody></tbody></table><div class="no_list_size"><p>등록된 게시글이 없습니다.</p></div>`;
const SEOULTP_EMPTY = `<table class="board-list"><tbody><tr><td colspan="5">조회결과가 존재하지 않습니다.</td></tr></tbody></table>`;
const GYEONGNAM_EMPTY = `<table><tbody id="gridData"><tr class="table-contents"><td>해당되는 결과가 존재하지 않습니다.</td></tr></tbody></table>`;

const KOSMES_END = {
  pageInfo: {
    rowMax: 44, pageCount: 10, startPage: 1, startRowNum: 51, scopeRow: 50,
    endRowNum: 61, rowCount: 10, endPage: 5, maxPage: 5, nowPage: 6,
  },
  ds_infoList: [],
};

const SF_PAGE = {
  blockPage: "10", pageBasic: "1", startNumber: "60", showPage: "10",
  totalPageCount: "6", endNumber: "51", currentPage: "7", totalCount: "51",
};

const SMARTFACTORY_END = {
  paginationInfo: SF_PAGE,
  pbancList: [],
  key: "list",
  modelAndView: {
    model: { pbancList: [], paginationInfo: SF_PAGE, key: "list" },
    modelMap: { pbancList: [], paginationInfo: SF_PAGE, key: "list" },
  },
};

describe("isProvenEmptyBoardPage — 목록 상자", () => {
  it("암호 없는 로그인 폼과 본문 오류도 빈 목록으로 완료하지 않는다", () => {
    for (const shell of [
      '<form action="/login"><input name="email"></form>',
      '<p>Access denied</p>',
      '<title>500 Internal Server Error</title>',
    ]) expect(isProvenEmptyBoardPage(shell + KOTRA_EMPTY, kotraConfig, 3)).toBe(false);
  });

  it("로그인·접근 제한 응답은 정상 목록처럼 생긴 빈 상자가 있어도 끝이 아니다", () => {
    expect(isProvenEmptyBoardPage(`<form action="/login"><input type="password"><button>로그인</button></form>${KOTRA_EMPTY}`, kotraConfig)).toBe(false);
    expect(isProvenEmptyBoardPage(`<html><title>Access denied</title><h1>접근이 제한되었습니다.</h1>${KOTRA_EMPTY}</html>`, kotraConfig)).toBe(false);
    expect(isProvenEmptyBoardPage(`<form action="/search"><input name="keyword"><button>검색</button></form>${KOTRA_EMPTY}`, kotraConfig)).toBe(true);
  });

  it("검색 폼·로그인 링크·script/style·일반 제목은 빈 목록 끝을 뒤집지 않는다", () => {
    expect(isProvenEmptyBoardPage(`<a href="/web/contents/webLogin.do"><span>로그인</span></a>${KOTRA_EMPTY}`, kotraConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(`<p>로그인</p>${KOTRA_EMPTY}`, kotraConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(`<script>window.msg="Access denied";</script>${KOTRA_EMPTY}`, kotraConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(`<style>.x::before{content:"500 Internal Server Error"}</style>${KOTRA_EMPTY}`, kotraConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(`<title>새소식</title>${KOTRA_EMPTY}`, kotraConfig)).toBe(true);
  });
  it("관측된 8곳 빈 표식을 선택자 상자 안에서만 인정한다", () => {
    expect(isProvenEmptyBoardPage(KOTRA_EMPTY, kotraConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(IRIS_EMPTY, irisConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(ANSAN_EMPTY, ansanConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(GWSINBO_EMPTY, gwsinboConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(GWSINBO_EMPTY.replace("<tbody></tbody>", "<tbody>\r\n\t\t\t</tbody>"), gwsinboConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(SEOULTP_EMPTY, seoultpConfig)).toBe(true);
    expect(isProvenEmptyBoardPage(GYEONGNAM_EMPTY, tpGyeongnamConfig)).toBe(true);
  });

  it("경남TP 목록 JSON 은 마지막 쪽 다음의 빈 응답만 끝으로 본다", () => {
    const read = (name: string) => readFileSync(join(__dirname, "__fixtures__", name), "utf-8");
    const end = read("gntp-list-end.json");
    expect(isProvenEmptyBoardPage(end, tpGyeongnamConfig, 5)).toBe(true);
    expect(isProvenEmptyBoardPage(read("gntp-list.json"), tpGyeongnamConfig, 1)).toBe(false);
    // 아직 남은 쪽(3/4쪽)이 비어 오면 끝이 아니라 이상 응답이다.
    expect(isProvenEmptyBoardPage(end.replace(/"currentPageNo":\s*5/, '"currentPageNo":3'), tpGyeongnamConfig, 3)).toBe(false);
  });

  it("상자가 없으면 같은 문구도 빈 목록이 아니다", () => {
    const footer = `<footer>데이터가 존재하지 않습니다.</footer>`;
    expect(isProvenEmptyBoardPage(footer, irisConfig)).toBe(false);
    expect(isProvenEmptyBoardPage(`<p>해당되는 결과가 존재하지 않습니다.</p>`, tpGyeongnamConfig)).toBe(false);
    expect(isProvenEmptyBoardPage(`<html><form>로그인</form><p>조회된 데이터가 없습니다.</p></html>`, kotraConfig)).toBe(false);
  });

  it("채워진 목록 옆 바닥글 빈 문구를 끝으로 보지 않는다", () => {
    const irisPopulated = `<ul class="dbody"><li><strong class="title"><a href="" onclick="f_bsnsAncmBtinSituListForm_view('023757','ancmIng')">공고</a></strong></li></ul><footer>데이터가 존재하지 않습니다.</footer>`;
    expect(isProvenEmptyBoardPage(irisPopulated, irisConfig)).toBe(false);
    const gyeongnamPopulated = `<table><tbody id="gridData"><tr class="table-contents"><td><a class="color-fix" onclick="goPage('S', null, '/biz/applyInfo/1')">공고</a></td></tr></tbody></table><footer>해당되는 결과가 존재하지 않습니다.</footer>`;
    expect(isProvenEmptyBoardPage(gyeongnamPopulated, tpGyeongnamConfig)).toBe(false);
  });

  it("경기TP 마감 10줄은 빈 목록이 아니다", () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      `<tr><td class="subject"><a href="#none" onclick="fn_goView('${172000 + i}'); return false;" title="2026 지원사업 공고 ${i + 1}번">2026 지원사업 공고 ${i + 1}번</a></td><td class="last">마감</td></tr>`,
    ).join("");
    expect(isProvenEmptyBoardPage(`<table class="t01"><tbody>${rows}</tbody></table>`, gtpConfig)).toBe(false);
  });

  it("빈 본문·오류 HTML·임의 낱말은 끝이 아니다", () => {
    const generic = board("tbody tr");
    expect(isProvenEmptyBoardPage("", generic)).toBe(false);
    expect(isProvenEmptyBoardPage("<div>없음</div>", generic)).toBe(false);
    expect(isProvenEmptyBoardPage("<html><body>오류</body></html>", generic)).toBe(false);
    expect(isProvenEmptyBoardPage("<html><p>검색 결과가 없습니다. 접근이 제한되었습니다.</p></html>", generic)).toBe(false);
  });

  it("강원신보의 표 바깥 안내는 비어 있는 표 바로 다음에 있어야 한다", () => {
    expect(isProvenEmptyBoardPage(GWSINBO_EMPTY.replace("<tbody></tbody>", '<tbody><tr><td><a href="/view?id=1">공고</a></td></tr></tbody>'), gwsinboConfig)).toBe(false);
    expect(isProvenEmptyBoardPage(GWSINBO_EMPTY.replace('<div class="no_list_size">', '<footer><div class="no_list_size">') + '</footer>', gwsinboConfig)).toBe(false);
  });
});

describe("isProvenEmptyBoardPage — 출처 JSON 스키마", () => {
  it("중진공 행 위치와 페이지 구간이 모순되면 빈 결과를 수집 끝으로 쓰지 않는다", () => {
    for (const change of [{ scopeRow: 999 }, { endRowNum: 0 }, { startPage: 999 }]) {
      expect(isProvenEmptyBoardPage(JSON.stringify({ ...KOSMES_END, pageInfo: { ...KOSMES_END.pageInfo, ...change } }), kosmesConfig, 6)).toBe(false);
    }
  });
  it("스마트공장 필수 복사본과 구간 메타가 빠지거나 어긋나면 끝이 아니다", () => {
    expect(isProvenEmptyBoardPage(JSON.stringify({ paginationInfo: SF_PAGE, pbancList: [], key: "list" }), smartfactoryConfig, 7)).toBe(false);
    for (const change of [{ pageBasic: "999" }, { endNumber: "0" }, { blockPage: "0" }]) {
      const page = { ...SF_PAGE, ...change };
      const copy = { paginationInfo: page, pbancList: [], key: "list" };
      expect(isProvenEmptyBoardPage(JSON.stringify({ ...copy, modelAndView: { model: copy, modelMap: copy } }), smartfactoryConfig, 7)).toBe(false);
    }
  });
  it("다른 출처나 요청하지 않은 쪽의 응답을 수집 끝으로 쓰지 않는다", () => {
    expect(isProvenEmptyBoardPage(JSON.stringify(KOSMES_END), smartfactoryConfig, 6)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify(KOSMES_END), kosmesConfig, 1)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify(SMARTFACTORY_END), smartfactoryConfig, 2)).toBe(false);
  });

  it("오류 표식이나 정수가 아닌 쪽 번호가 있으면 끝으로 쓰지 않는다", () => {
    expect(isProvenEmptyBoardPage(JSON.stringify({ ...SMARTFACTORY_END, error: "unavailable" }), smartfactoryConfig, 7)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({ ...KOSMES_END,
      pageInfo: { ...KOSMES_END.pageInfo, nowPage: 6.5 },
    }), kosmesConfig, 6)).toBe(false);
  });

  it("중진공·스마트공장 관측 빈 응답만 끝으로 본다", () => {
    expect(isProvenEmptyBoardPage(JSON.stringify(KOSMES_END), kosmesConfig, 6)).toBe(true);
    expect(isProvenEmptyBoardPage(JSON.stringify(SMARTFACTORY_END), smartfactoryConfig, 7)).toBe(true);
  });

  it("행이 있거나 오류·메타가 어긋나면 끝이 아니다", () => {
    expect(isProvenEmptyBoardPage(JSON.stringify({
      ...KOSMES_END,
      ds_infoList: [{ SLNO: "1", TITL_NM: "공고" }],
    }), kosmesConfig, 6)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({
      pageInfo: { resultCd: "999", resultMsg: "시스템 오류가 발생하였습니다." },
    }), kosmesConfig, 6)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({ ds_infoList: [] }), kosmesConfig, 6)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({
      ...KOSMES_END,
      pageInfo: { ...KOSMES_END.pageInfo, nowPage: 5 },
    }), kosmesConfig, 6)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({
      ...KOSMES_END,
      pageInfo: { ...KOSMES_END.pageInfo, maxPage: 3 },
    }), kosmesConfig, 6)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({
      paginationInfo: SF_PAGE,
      pbancList: [{ pbancId: "2026-N-0182", pbancSn: 1, dtlPbancNm: "공고" }],
      key: "list",
    }), smartfactoryConfig, 7)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({
      paginationInfo: { ...SF_PAGE, currentPage: "6" },
      pbancList: [],
      key: "list",
    }), smartfactoryConfig, 7)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({
      paginationInfo: SF_PAGE,
      pbancList: [],
      key: "list",
      modelAndView: { model: { pbancList: [{ pbancId: "x" }], paginationInfo: SF_PAGE, key: "list" } },
    }), smartfactoryConfig, 7)).toBe(false);
    expect(isProvenEmptyBoardPage(JSON.stringify({ items: [] }), kosmesConfig, 6)).toBe(false);
    expect(isProvenEmptyBoardPage("[]", smartfactoryConfig, 7)).toBe(false);
  });
});

describe("isProvenEmptyBoardPage — 조사 변형·일반 JSON 끝", () => {
  const generic = board("tbody tr");
  const mnd = board("table.board-table tbody tr");
  const mndEmpty = (msg: string) =>
    `<table class="board-table"><tbody><tr><td colspan="5">${msg}</td></tr></tbody></table>`;
  const icsinboEnd = '{"brdList":[],"pagingInfoVO":{"currentPageNo":49,"totalPageCount":48},"siteVo":null,"menuInfo":{}}';
  const seseEnd = '{"noticeList":[],"resultCode":"0","paginationInfo":{"currentPageNo":421,"totalPageCount":420},"resultList":[],"resultMsg":"리스트 출력"}';
  const keitPage = '{"paginationInfo":{"currentPageNo":79,"totalPageCount":83},"list":[{"ancmId":"000065","ancmTl":"지정공모","ancmDe":"1998-05-25"}]}';

  it("국방부형 게시물이(가) 없습니다 빈 표를 끝으로 본다", () => {
    expect(isProvenEmptyBoardPage(mndEmpty("게시물이(가) 없습니다."), mnd, 9)).toBe(true);
    expect(isProvenEmptyBoardPage(mndEmpty("게시물(이) 없습니다."), mnd, 9)).toBe(true);
    expect(isProvenEmptyBoardPage(mndEmpty("게시물(가) 없습니다."), mnd, 9)).toBe(true);
    expect(isProvenEmptyBoardPage(mndEmpty("게시물이 없습니다."), mnd, 9)).toBe(true);
    expect(isProvenEmptyBoardPage(
      `<table class="board-table"><tbody><tr><td colspan="5">게시물이(가) 없습니다.</td></tr><tr><td><a href="/v/1">공고</a></td></tr></tbody></table>`,
      mnd,
      9,
    )).toBe(false);
  });

  it("인천신보형 pagingInfoVO 가 전체 쪽을 넘고 목록이 비면 끝이다", () => {
    expect(isProvenEmptyBoardPage(icsinboEnd, generic, 49)).toBe(true);
    expect(isProvenEmptyBoardPage(icsinboEnd, generic, 48)).toBe(false);
    expect(isProvenEmptyBoardPage(
      '{"brdList":[{"id":1}],"pagingInfoVO":{"currentPageNo":49,"totalPageCount":48},"siteVo":null,"menuInfo":{}}',
      generic,
      49,
    )).toBe(false);
  });

  it("사회적기업진흥원형 resultCode 0 과 빈 목록을 끝으로 본다", () => {
    expect(isProvenEmptyBoardPage(seseEnd, generic, 421)).toBe(true);
    expect(isProvenEmptyBoardPage(seseEnd.replace('"0"', '"-1"'), generic, 421)).toBe(false);
  });

  it("산업기술평가원형 범위 안 JSON 은 끝이 아니고 진행 범위다", () => {
    expect(isProvenEmptyBoardPage(keitPage, generic, 79)).toBe(false);
    expect(isJsonListPageWithinRange(keitPage, 79)).toBe(true);
    expect(isJsonListPageWithinRange(keitPage, 80)).toBe(false);
    expect(isJsonListPageWithinRange(
      '{"paginationInfo":{"currentPageNo":79,"totalPageCount":83},"list":[]}',
      79,
    )).toBe(false);
  });

  it("쪽 메타 없는 JSON 배열은 끝도 범위도 아니다", () => {
    expect(isProvenEmptyBoardPage("[]", generic, 2)).toBe(false);
    expect(isProvenEmptyBoardPage('{"list":[]}', generic, 2)).toBe(false);
    expect(isJsonListPageWithinRange("[]", 2)).toBe(false);
    expect(isJsonListPageWithinRange('{"list":[]}', 2)).toBe(false);
  });
});
