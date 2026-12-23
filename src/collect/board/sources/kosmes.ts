import { parseHtml } from "../html";
import type { BoardConfig, BoardRow, PolicyAttachmentRequest } from "../types";
import { attachmentCollector, cleanAttachmentName } from "./attachment-collect";

/**
 * 중소벤처기업진흥공단 알림광장 > 공지/알림 > 공지사항 (탭1: 중소벤처기업진흥공단).
 *
 * 왜 연결했나(2026-09-03 실측): 지원사업 모집공고(AI 활용 포상·CBAM MRV·산업안전구축·
 * 정책자금 융자·챌린지진단·수출지원기반활용 등)가 여기 탭1에 올라온다.
 *
 * 구조:
 * · 목록 화면 GET `/nsh/SH/NTS/SHNTS001M0.do` 는 뼈대(정적 `<tr>` 5개뿐)다.
 *   실제 행은 **POST** `/sh/nts/notice_list.json` 응답 `ds_infoList[]`.
 * · 본문 `nowPage={쪽}&pageCount=10&rowCount=10&param=proc%3DList&bKind=popluar&activatedTab=01`
 *   ※ `popluar` 는 사이트 철자 그대로 — `popular` 로 고치면 거절된다.
 * · 한 쪽 10건 · 전체 약 4쪽(pageInfo.maxPage=4, rowMax=40).
 * · 제목 `TITL_NM` · 열쇠 `SLNO` · 등록일 `REG_DTM`(YYYY-MM-DD).
 *   `VALI_DT` 는 게시 유효기간 종료일이 같이 오지만 신청마감일과 같은지는 본문 대조를 못 해
 *   마감으로 쓰지 않는다 — **등록일만** 「등록일 ~」 개시형.
 * · 상세 GET `/nsh/SH/NTS/SHNTS001F0.do?seqNo={SLNO}` 는 뼈대뿐이다. 내용은 같은 JSON 통로를
 *   `param=proc=View&seqNo={SLNO}` 로 다시 부른 `ds_infoMap` 에 있다(2026-12-24 실측 — 아래 `kosmesDetailHtml`).
 * · 탭2(유관기관, activatedTab=02)는 안 본다. 지원사업 모집은 탭1에 있다.
 *
 * 브라우저 User-Agent 없이 같은 POST 를 보내면 200 이지만
 * `{"pageInfo":{"resultCd":"999","resultMsg":"시스템 오류가 발생하였습니다."}}` 로 거절된다.
 * 엔진이 이미 UA 를 붙인다.
 */
const BASE = "https://www.kosmes.or.kr";
const LIST_API = `${BASE}/sh/nts/notice_list.json`;
const VIEW = `${BASE}/nsh/SH/NTS/SHNTS001F0.do`;
/** 화면 함수 `lfn_fileDown` 이 부르는 내려받기 통로. */
const FILE_DOWN = `${BASE}/fileDown2.do`;
const FORM_HEADERS = { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" };
const PER_PAGE = 10;

type KosmesRow = {
  SLNO?: string | number;
  TITL_NM?: string;
  REG_DTM?: string;
  VALI_DT?: string;
  BADGE_CD?: string;
  CATG_CD?: string;
};

/**
 * 지원사업이 아닌 글. **버릴 것만** 지정한다.
 * ★`채용` 을 통째로 버리면 안 된다(적대 리뷰 중요) — 고용보조금은 제목에 「채용」을 쓴다.
 *   기관이 사람을 뽑는 글(`직원 채용`·`채용 공고`)만 좁게 버린다.
 *
 * 실측 DROP: 「종합청렴도 … 제3자 제공사항 알림」·「정책자금 기준금리」·
 * 「우대금리 … 유예기간 안내」·「수행기관 선정 결과 공지」.
 */
const DROP =
  /선정\s*결과|선정결과|기준금리|청렴도|제3자\s*제공|유예기간\s*안내|입찰|설문|평가위원|합격자|(?:신규|경력|직원)\s*채용\s*(?:공고|안내)|채용\s*공고/;

/** 시험이 제목 글자만으로 거르개를 잴 수 있게 내보낸다. */
export function isKosmesDropTitle(title: string): boolean {
  return DROP.test(title);
}

/** 붙박이 공지 중 **1년 넘게 붙어 있는 것은 버린다**(한국수출입은행과 같은 이유). */
const PINNED_MAX_AGE_MS = 365 * 24 * 3600_000;

/** "2026-09-01" → "2026-09-01". 값이 없거나 날짜가 아니면 빈 문자열. */
function ymd(raw: string | undefined): string {
  const m = (raw ?? "").match(/(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : "";
}

export function parseKosmesList(jsonText: string, _page = 1, now = Date.now()): BoardRow[] {
  let raw: KosmesRow[] = [];
  try {
    const d = JSON.parse(jsonText) as { ds_infoList?: KosmesRow[] };
    if (Array.isArray(d?.ds_infoList)) raw = d.ds_infoList;
  } catch {
    return [];
  }
  const out: BoardRow[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const slno = String(r.SLNO ?? "").trim();
    const title = (r.TITL_NM ?? "").replace(/\s+/g, " ").trim();
    if (!slno || !title || seen.has(slno)) continue;
    if (isKosmesDropTitle(title)) continue;
    const d = ymd(r.REG_DTM);
    /**
     * ★붙박이(BADGE_CD=중요)는 **등록일을 개시일로 넘기지 않는다.**
     * 실측 1쪽 맨 위 「새정부 출범 … 중진공의 성과」는 등록일이 3월인데 목록 1번째에 항상 있다.
     * 저장 쪽 `openStartExpired` 의 예외 `PINNED_NOTICE` 는 제목이 「[공지]」로 **시작**해야만
     * 걸려, 이 제목은 안 걸린다 → 등록일을 넘기면 저장 즉시 마감된다.
     * 날짜를 비우면 `undatedStale`(처음 본 날 기준)로 넘어가 붙어 있는 동안 모집중으로 남는다.
     *
     * 1년 넘게 붙어 있는 붙박이는 아예 안 담는다 — 날짜를 비우면 처음 본 날부터 90일간 되살아난다.
     */
    const pinned = (r.BADGE_CD ?? "").trim() === "중요";
    if (pinned && d && now - Date.parse(`${d}T00:00:00Z`) > PINNED_MAX_AGE_MS) continue;
    seen.add(slno);
    out.push({
      title,
      // nowPage 는 쪽 번호라 넣으면 같은 글이 쪽마다 다른 sourceId 가 된다.
      detailUrl: `${VIEW}?seqNo=${encodeURIComponent(slno)}`,
      dateText: pinned || !d ? "" : `${d} ~`,
      category: (r.CATG_CD ?? "").replace(/\s+/g, " ").trim(),
    });
  }
  return out;
}

/** 상세 응답의 `ds_infoMap` 에서 쓰는 칸. 담당자 이메일·아이디 칸도 오지만 읽지 않는다. */
type KosmesDetail = { TITL_NM?: string; TTU_TXT?: string } & Partial<
  Record<`OD${1 | 2 | 3}_FL_${"NM" | "MSK_TXT"}`, string>
>;

const BODY_ID = "kosmes-body";
const FILE_SLOTS = [1, 2, 3] as const;

/** 저장 주소의 글 번호. 숫자가 아니면 빈 글(요청하지 않는다). */
function seqNoOf(detailUrl: string): string {
  try {
    return new URL(detailUrl).searchParams.get("seqNo")?.match(/^\d+$/)?.[0] ?? "";
  } catch {
    return "";
  }
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * 상세 JSON 을 본문 상자 + 첨부 목록 HTML 로 옮긴다. 첨부 이름은 속성에만 둔다 — 본문 글자에 섞이지 않게.
 * 없는 글 번호는 `ds_infoMap: {}`, 거절은 `ds_infoMap` 없이 온다. 둘 다 빈 글을 돌려 「상세 조달 실패」로 남긴다.
 */
export function kosmesDetailHtml(jsonText: string): string {
  let d: KosmesDetail | undefined;
  try {
    d = (JSON.parse(jsonText) as { ds_infoMap?: KosmesDetail }).ds_infoMap;
  } catch {
    return "";
  }
  if (!d?.TITL_NM?.trim()) return "";
  // 해석기의 글자 읽기는 `<br>` 을 버려 앞뒤 낱말이 붙는다 — 줄바꿈으로 바꿔 둔다.
  const box = parseHtml(`<div>${(d.TTU_TXT ?? "").replace(/<br\s*\/?>/gi, "\n")}</div>`);
  box.querySelectorAll("script,style,noscript,iframe,form,object,embed").forEach((el) => el.remove());
  const files = FILE_SLOTS.map((n) => {
    const name = (d[`OD${n}_FL_NM`] ?? "").trim();
    const key = (d[`OD${n}_FL_MSK_TXT`] ?? "").trim();
    return name && key ? `<li data-name="${attr(name)}" data-key="${attr(key)}"></li>` : "";
  }).join("");
  return `<div id="${BODY_ID}">${box.querySelector("div")?.innerHTML ?? ""}</div><ul id="kosmes-files">${files}</ul>`;
}

/** 첨부는 POST 로만 받는다. 이름(`Rname`)까지 같이 보내야 원래 파일 이름으로 내려온다. */
export function kosmesDetailAttachments(html: string): PolicyAttachmentRequest[] {
  const { list, add } = attachmentCollector();
  for (const li of parseHtml(html).querySelectorAll("#kosmes-files li")) {
    const name = li.getAttribute("data-name") ?? "";
    const body = new URLSearchParams({ name: li.getAttribute("data-key") ?? "", Rname: name, path: "upload" });
    add(cleanAttachmentName(name), FILE_DOWN, { body: body.toString() });
  }
  return list;
}

export const kosmesConfig: BoardConfig = {
  id: "kosmes",
  label: "중소벤처기업진흥공단 공지",
  agency: "중소벤처기업진흥공단",
  region: "전국",
  baseUrl: `${BASE}/`,
  charset: "utf-8",
  list: {
    // POST 라 주소는 쪽과 무관하게 같다 — 쪽 번호는 init 의 본문이 나른다.
    url: () => LIST_API,
    maxPages: 4,
    init: (p) => ({
      method: "POST",
      headers: FORM_HEADERS,
      body: `nowPage=${p}&pageCount=${PER_PAGE}&rowCount=${PER_PAGE}&param=${encodeURIComponent("proc=List")}&bKind=popluar&activatedTab=01`,
    }),
    // JSON 이라 선택자 갈래는 안 쓴다. customParse 가 없을 때만 보는 값이라 빈 자리를 채워 둔다.
    rowSelector: "",
    fields: { title: {}, detailUrl: {}, date: {} },
  },
  customParse: parseKosmesList,
  /**
   * 화면이 부르는 것과 같은 JSON 통로로 본문·첨부를 읽는다(2026-12-24 실측, 익명 200).
   * 그전에는 본문 칸을 몰라 비워 두어, 열린 공고 11건 전부(2027년 정책자금 융자계획 공고 포함)가 내용 0자였다.
   * 융자계획 공고의 본문은 148자 표지문이고 조건은 첨부 HWPX 에 있다 — 그래서 본문은 첨부가 없을 때만 싣는다.
   * `VALI_DT` 는 게시 유효기간이라 마감일로 쓰지 않는다.
   */
  detailContentSelector: `#${BODY_ID}`,
  detailContentOnlyWithoutAttachments: true,
  detailFetch: async (detailUrl, fetchText) => {
    const seqNo = seqNoOf(detailUrl);
    if (!seqNo) return "";
    const body = new URLSearchParams({ nowPage: "1", param: `proc=View&seqNo=${seqNo}` }).toString();
    return kosmesDetailHtml(await fetchText(LIST_API, { method: "POST", headers: FORM_HEADERS, body }));
  },
  detailAttachments: ({ pageHtml }) => kosmesDetailAttachments(pageHtml),
  // 한 쪽 10건을 요청한다. 절반 아래로 떨어지면 응답 서식이 바뀐 것으로 본다.
  expectMinRows: 5,
};
