import { parseHtml } from "../html";
import type { BoardConfig, BoardRow } from "../types";

/**
 * 충북테크노파크 사업공고(알림마당 > 사업공고, `key=2608180019`).
 *
 * 왜 연결했나(2026-09-03 실측): 목록 1쪽이 대체인력·AI 융합·장비멘토·IP투자연계·
 * 오픈랩 공유오피스처럼 기업이 신청하는 지원사업이다. 접수기간을 시작·끝 둘 다 준다.
 *
 * ★2026-11 말 홈페이지가 통째로 바뀌었다(2026-12-24 실측). 옛 주소 `/index.php?control=bbs&board_id=saup_notice`
 *   는 사라졌고, 글 번호·글자표(euc-kr → UTF-8)·쪽넘김(`offset` → `pageIndex`)이 모두 달라졌다.
 *
 * 구조: `table.table-st1 tbody tr` 여섯 칸 — 번호|상태|제목|파일|주관기관명|접수기간.
 * 붙박이는 번호 칸에 숫자 대신 `svg.pin` 과 「중요 공지」 글자가 있다.
 * 제목 `td.tit a` 의 href 는 `/bbs/view.do?key=…&pstSn=…&pageIndex=1&pageSize=10`.
 * **key·pstSn 만** 써서 상세 주소를 조립한다 — `pageIndex` 가 sourceId 에 섞이면 같은 글이
 * 쪽마다 다른 줄로 저장된다. 한 쪽 10건 · 전체 158쪽.
 * 목록은 **접수기간**(마지막 td, `YYYY-MM-DD ~ YYYY-MM-DD`).
 *
 * 상세 실측: 첨부 있는 글은 `ul.attr-st1` 에 공고문이 있고 본문은 공고 그림이거나 그 그림의 글자판이다.
 * 첨부 없는 글은 `ul.attr-st1` 자체가 없고 공고 전문이 본문(`div.editor-text`)에 글자로 있다.
 */
const BASE = "https://www.cbtp.or.kr";
const KEY = "2608180019";
const ROW = "table.table-st1 tbody tr";
const PST = /[?&]pstSn=(\d+)/;
const YMD = /(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})/g;

/**
 * 지원사업이 아닌 글. **버릴 것만** 지정한다.
 * 실측 1·2쪽 DROP 후보는 없다. 입찰·설문·평가위원·합격자·채용 공고만 좁게.
 * ★`채용` 을 통째로 버리면 안 된다 — 고용보조금은 제목에 「채용」을 쓴다(bizbc.ts 주석).
 */
const DROP = /입찰|설문|평가위원|합격자/;
const DROP_STAFF = /(?:신규|경력|직원)\s*채용\s*(?:공고|안내)|채용\s*공고/;

/** 시험이 제목 글자만으로 거르개를 잴 수 있게 내보낸다. */
export function isCbtpDropTitle(title: string): boolean {
  return DROP.test(title) || DROP_STAFF.test(title);
}

/**
 * 붙박이 공지 중 **1년 넘게 붙어 있는 것은 버린다**(koreaexim.ts 방식).
 * 날짜를 비우면 처음 본 날부터 90일간 「모집중」이 되어, 오래된 안내문이 되살아난다.
 */
const PINNED_MAX_AGE_MS = 365 * 24 * 3600_000;

function ymdList(raw: string): string[] {
  return [...raw.matchAll(YMD)].map(
    (m) => `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`,
  );
}

export function parseCbtpList(
  html: string,
  _page = 1,
  now = Date.now(),
  validationOnly = false,
): BoardRow[] {
  const out: BoardRow[] = [];
  const seen = new Set<string>();
  for (const tr of parseHtml(html).querySelectorAll(ROW)) {
    const a = tr.querySelector("td.tit a");
    const id = (a?.getAttribute("href") ?? "").match(PST)?.[1] ?? "";
    if (!id || seen.has(id)) continue;
    const title = (a?.text ?? "").replace(/\s+/g, " ").trim();
    if (!title || (!validationOnly && isCbtpDropTitle(title))) continue;
    const tds = tr.querySelectorAll("td");
    /**
     * 접수기간은 **마지막 td 칸을 직접** 집는다.
     * ⚠️ 행 전체 글자(`tr.text`)에서 찾으면 안 된다 — 제목에 든 날짜가 먼저 걸린다.
     */
    const days = ymdList(tds[tds.length - 1]?.text ?? "");
    const dateText =
      days.length >= 2 ? `${days[0]} ~ ${days[1]}` : days.length === 1 ? `${days[0]} ~` : "";
    const pinned = tr.querySelector("td svg.pin") !== null;
    const ageFrom = days[0];
    if (
      !validationOnly &&
      pinned &&
      ageFrom &&
      now - Date.parse(`${ageFrom}T00:00:00Z`) > PINNED_MAX_AGE_MS
    ) {
      continue;
    }
    seen.add(id);
    out.push({
      title,
      detailUrl: `${BASE}/bbs/view.do?key=${KEY}&pstSn=${id}`,
      dateText,
      category: (tds[4]?.text ?? "").replace(/\s+/g, " ").trim(),
      agency: "충북테크노파크",
    });
  }
  return out;
}

/** 거르개 전 원본 줄 — 담을 공고가 없는 쪽을 서식 변경과 구별하는 검증에만 쓴다. */
export function parseCbtpRaw(html: string, page = 1): BoardRow[] {
  return parseCbtpList(html, page, Date.now(), true);
}

/** 공고 첨부 주소. 본문 그림은 `/sys/atch/download.do` 라 여기 안 걸린다. */
const ATTACH_HREF = /^(?:https?:\/\/www\.cbtp\.or\.kr)?\/atch\/download\.do/;

/**
 * 첨부 상자(`ul.attr-st1`)가 없는 상세가 **첨부 없는 정상 글**인가.
 *
 * 실측(2026-12-24): 첨부 없는 글(pstSn=2610131340·2610131295·2611190002)은 상자를 아예 안 그린다.
 * ★본문 상자(`div.bbs-body` 안 `div.editor-text`)가 있고 **그 안에 첨부 주소 링크가 하나도 없을 때만** 참이다.
 *  상자 이름만 바뀌었으면 링크가 남아 거짓이 되고, 실패로 남아 다음에 다시 읽는다.
 */
export function cbtpHasNoAttachment(pageHtml: string): boolean {
  const body = parseHtml(pageHtml).querySelector("div.bbs-view-st1 div.bbs-body");
  if (!body?.querySelector("div.editor-text")) return false;
  return !body.querySelectorAll("a").some((a) => ATTACH_HREF.test((a.getAttribute("href") ?? "").trim()));
}

export const cbtpConfig: BoardConfig = {
  id: "cbtp",
  label: "충북테크노파크",
  agency: "충북테크노파크",
  region: "충북",
  baseUrl: `${BASE}/`,
  charset: "utf-8",
  list: {
    url: (p) => `${BASE}/bbs/list.do?key=${KEY}&pageIndex=${p}`,
    /** 한 쪽이 15건에서 10건으로 줄어 예전과 같은 150건을 보려면 15쪽이다. */
    maxPages: 15,
    rowSelector: ROW,
    fields: {
      title: { selector: "td.tit a" },
      detailUrl: { selector: "td.tit a", attr: "href" },
      date: { selector: "td:last-child" },
    },
  },
  customParse: (html, page) => parseCbtpList(html, page),
  validationParse: parseCbtpRaw,
  /**
   * 짐작 읽기는 끈다. 목록 링크에 `pageSize=10` 이 붙어 있어 짐작으로 읽으면 같은 글이
   * 다른 주소로 한 번 더 저장된다. 서식이 바뀌면 실패로 알리는 편이 낫다.
   */
  skipHeuristic: true,
  /**
   * 본문은 **첨부가 없는 글에서만** 읽는다 — 공고 전문이 본문에만 있다.
   * 첨부가 있는 글까지 본문을 채우면 뒷단계의 「첨부에서 본문 뽑기」가 `targetText === ""`
   * 조건에서 그 공고를 건너뛰어 공고문 PDF 의 자격조건을 영영 못 읽는다.
   */
  detailContentSelector: "div.bbs-body:not(:has(ul.attr-st1)) div.editor-text",
  attachmentsScopeSelector: "div.bbs-view-st1 ul.attr-st1",
  /** 상자가 사라지면 서식 변경이다. 첨부 없는 글은 아래 판정으로 가려낸다. */
  attachmentsScopeRequired: true,
  attachmentsScopeAbsentOk: cbtpHasNoAttachment,
  /** 거르개 전 원본(validationParse) 10줄의 절반. */
  expectMinRows: 5,
};
