import { describe, expect, it } from "vitest";
import { nearbyFileName } from "./attachment-nearby-name";
import { harvestBoardAttachments } from "./detail-fill";
import { parseHtml } from "./html";

const BASE = "https://www.example.go.kr/";
const namesOf = (html: string) => harvestBoardAttachments(html, BASE).map((a) => [a.name, a.kind]);
const nearby = (html: string) => nearbyFileName(parseHtml(html).querySelector("a")!);

/** 이름 자리는 2026-12-24 실사이트에서 옮겼다. 이 규칙 전에는 모두 `download.do` 로 저장됐다. */
describe("단추 글자뿐인 첨부의 이름을 옆 글자에서 찾는다", () => {
  it("중소벤처기업부 — 이름은 위 칸, 단추는 아래 칸이다", () => {
    const item = (name: string, id: string) => `<li>
      <div class="info"><span class="name">${name}  <em>[1.14 MB]</em></span></div>
      <div class="link"><a href="/common/board/Download.do?bcIdx=1&amp;streFileNm=${id}">내려받기</a></div></li>`;
    const html = `<ul>${item("2027년도_창업지원사업_통합공고(제2026-693호,_2026.12.24.).pdf", "a.pdf")}${item("통합공고_주요_내용.xlsx", "b.xlsx")}</ul>`;
    expect(namesOf(html)).toEqual([
      ["2027년도_창업지원사업_통합공고(제2026-693호,_2026.12.24.).pdf", "pdf"],
      ["통합공고_주요_내용.xlsx", "etc"],
    ]);
  });

  it("중소기업중앙회 — 이름 뒤에 크기가 붙어 있다", () => {
    const html = `<ul><li><em><img src="/c.svg" alt="첨부파일" /> 붙임1. 2026년 하반기 신규 인증기업 공고문.hwp(244.1 KB)</em>
      <a href="/download.do?orgalFle=ebb6"><img src="/d.svg" alt="다운로드" />다운로드</a></li></ul>`;
    expect(namesOf(html)).toEqual([["붙임1. 2026년 하반기 신규 인증기업 공고문.hwp", "hwp"]]);
  });

  it("남양주 — 이름과 형식·크기가 한 덩어리다", () => {
    const html = `<div class="attach_item"><span class="text"> 프로그램-참여-안내.jpg
      (jpg, 659.6KB)</span><a href="./downloadBbsFile.do?atchmnflNo=1">다운로드</a></div>`;
    expect(namesOf(html).map(([n]) => n)).toEqual(["프로그램-참여-안내.jpg"]);
  });

  it("링크 글자가 이미 이름이면 옆을 보지 않는다", () => {
    const html = `<li><span>다른 파일.pdf</span><a href="/download.do?no=1">공고문.hwpx</a></li>`;
    expect(namesOf(html)).toEqual([["공고문.hwpx", "hwpx"]]);
  });
});

describe("틀린 이름은 붙이지 않는다", () => {
  it("가까운 상자에 파일 이름이 둘이면 포기한다", () => {
    expect(nearby(`<li><span>가.pdf</span><span>나.pdf</span><a href="/download.do">다운로드</a></li>`)).toBe("");
  });

  it("같은 이름이 두 번 적혀 있으면 그 이름이다", () => {
    expect(nearby(`<li><b>가.pdf</b><i>가.pdf</i><a href="/download.do">다운로드</a></li>`)).toBe("가.pdf");
  });

  it("세 겹보다 먼 글자는 보지 않는다", () => {
    expect(nearby(`<div>먼 파일.pdf<ul><li><p><a href="/download.do">다운로드</a></p></li></ul></div>`)).toBe("");
  });

  it("확장자를 중간에서 자르지 않고, 파일 이름이 아닌 글은 넘긴다", () => {
    expect(nearby(`<li><span>신청서.docx</span><a href="/download.do">다운로드</a></li>`)).toBe("신청서.docx");
    expect(nearby(`<li><span>파일을 받으세요</span><a href="/download.do">다운로드</a></li>`)).toBe("");
  });
});
