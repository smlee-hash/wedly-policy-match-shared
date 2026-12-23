// 2026-09-03 상한 올림: 감시 장치 실측 상한 밖 40건(사장님 누락 0 지시)
import { parseHtml } from "../html";
import type { BoardConfig, BoardFetchInit, BoardRow, PolicyAttachmentRequest } from "../types";
import { attachmentCollector, cleanAttachmentName } from "./attachment-collect";

/**
 * `.tag_dday` 원문(`D - 34` / `D - DAY`)을 수집 시점(KST)+N일의 YYYY-MM-DD 로 바꾼다.
 * D-DAY(및 D - 0) = 오늘. 못 읽으면 "".
 */
export function ddayToYmd(tag: string, now: Date = new Date()): string {
  const compact = tag.replace(/\s+/g, " ").trim();
  let days: number | null = null;
  if (/^D\s*-\s*DAY$/i.test(compact)) days = 0;
  else {
    const m = compact.match(/^D\s*-\s*(\d+)$/i);
    if (m) days = Number(m[1]);
  }
  if (days == null || !Number.isFinite(days)) return "";
  const kst = new Date(now.getTime() + 9 * 3_600_000);
  const out = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + days));
  const y = out.getUTCFullYear();
  const mo = String(out.getUTCMonth() + 1).padStart(2, "0");
  const d = String(out.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

/** 소진공 목록 — sbiz24 SPA 링크를 원문 주소로 두고 D-day 를 날짜로 환산한다. */
export function parseSemasList(html: string, cfg: BoardConfig, now: Date = new Date()): BoardRow[] {
  const root = parseHtml(html);
  const out: BoardRow[] = [];
  for (const a of root.querySelectorAll('a[href*="sbiz24.kr"]')) {
    const href = (a.getAttribute("href") ?? "").trim();
    if (!href.includes("/#/pbanc/")) continue;
    const title = (a.querySelector(".cut_text1")?.text ?? "").trim();
    if (!title) continue;
    // 카드의 .date 에 정확한 「시작 ~ 종료」가 있다(적대 리뷰가 고정본에서 발견) — D-day 환산은 그게 없을 때만.
    const exact = (a.querySelector(".date")?.text ?? "").trim();
    const tag = (a.querySelector(".tag_dday")?.text ?? "").trim();
    // 목록 요약(.cut_text2, 지원대상 포함)이 상세 본문과 거의 같다(실측 12건 모두 42자 안 차이) —
    // 자격조건 원문으로 실어 보내 공고마다 상세를 다시 열지 않는다.
    const summary = (a.querySelector(".cut_text2")?.text ?? "").replace(/\s+/g, " ").trim();
    out.push({
      title,
      detailUrl: href,
      dateText: /20\d{2}-\d{2}-\d{2}/.test(exact) ? exact : ddayToYmd(tag, now),
      category: "",
      agency: cfg.agency,
      targetText: summary,
    });
  }
  return out;
}

const SBIZ = "https://www.sbiz24.kr";
const BODY_ID = "sbiz24-body";
/** 공고문 미리보기 묶음을 먼저 읽는다 — 한 공고에서 읽는 첨부 수에 상한이 있어 공고문이 앞에 와야 한다. */
const FILE_GROUPS = ["pbancdocView", "pbancdoc"] as const;

type SbizFile = { fileId?: string; fileNm?: string; fileSz?: number; delYn?: boolean };
type FetchText = (url: string, init?: BoardFetchInit) => Promise<string>;

/** `https://www.sbiz24.kr/#/pbanc/872` → `872`. 다른 모양이면 빈 글(요청하지 않는다). */
function pbancNoOf(detailUrl: string): string {
  return detailUrl.match(/^https:\/\/www\.sbiz24\.kr\/#\/pbanc\/(\d+)(?:$|[/?#])/)?.[1] ?? "";
}

/** 화면이 보내는 것과 같은 머리글. `X-Page-Url` 이 없으면 서버가 500 을 준다(2026-12-24 실측). */
function sbizHeaders(no: string): Record<string, string> {
  return {
    Accept: "application/json",
    "Content-Type": "application/json",
    "X-Page-Url": encodeURIComponent(`${SBIZ}/#/pbanc/${no}`),
  };
}

/**
 * 소상공인24 상세를 화면과 같은 JSON 통로로 읽어 본문 상자로 돌려준다.
 * 없는 공고는 200 에 `default: null` 로 온다 — 빈 글을 돌려 실패로 남긴다.
 */
export async function fetchSemasDetail(detailUrl: string, fetchText: FetchText): Promise<string> {
  const no = pbancNoOf(detailUrl);
  if (!no) return "";
  const text = await fetchText(`${SBIZ}/api/pbanc/${no}`, { method: "GET", headers: sbizHeaders(no) });
  const d = (JSON.parse(text) as { data?: { default?: { pbancNm?: string; pbancDtlCn?: string } | null } }).data?.default;
  if (!d?.pbancNm?.trim()) return "";
  // 해석기의 글자 읽기는 `<br>` 을 버려 앞뒤 낱말이 붙는다 — 줄바꿈으로 바꿔 둔다.
  const box = parseHtml(`<div>${(d.pbancDtlCn ?? "").replace(/<br\s*\/?>/gi, "\n")}</div>`);
  box.querySelectorAll("script,style,noscript,iframe,form,object,embed").forEach((el) => el.remove());
  return `<div id="${BODY_ID}">${box.querySelector("div")?.innerHTML ?? ""}</div>`;
}

/**
 * 첨부 목록은 `POST /api/cmmn/file` + `Origin-Method: GET` 으로 온다(2026-12-24 실측, 익명 200).
 * 내려받기 `/api/cmmn/file/{fileId}` 는 머리글·쿠키 없이 열리고 번호도 바뀌지 않아 주소를 그대로 저장한다.
 */
export async function semasDetailAttachments(detailUrl: string, fetchText: FetchText): Promise<PolicyAttachmentRequest[]> {
  const no = pbancNoOf(detailUrl);
  if (!no) throw new Error("소상공인24 공고 번호를 읽지 못함");
  const { list, add } = attachmentCollector();
  // 같은 공고문을 두 묶음에 다시 올린 공고가 있다 — 번호는 달라도 이름·크기가 같으면 한 번만 담는다.
  const seen = new Set<string>();
  for (const group of FILE_GROUPS) {
    const text = await fetchText(`${SBIZ}/api/cmmn/file`, {
      method: "POST",
      headers: { ...sbizHeaders(no), "Origin-Method": "GET" },
      body: JSON.stringify({ search: { groupId: `${group}-${no}`, tmprStrgYn: "N", delYn: false } }),
    });
    const files = (JSON.parse(text) as { data?: { default?: { list?: SbizFile[] } } })
      .data?.default?.list;
    if (!Array.isArray(files)) throw new Error("소상공인24 첨부 목록 응답의 모양이 바뀜");
    for (const f of files) {
      const key = f.fileNm ? `${f.fileNm} ${f.fileSz}` : (f.fileId ?? "");
      if (f.delYn || !f.fileId || seen.has(key)) continue;
      seen.add(key);
      add(cleanAttachmentName(f.fileNm ?? ""), `${SBIZ}/api/cmmn/file/${encodeURIComponent(f.fileId)}`);
    }
  }
  return list;
}

export const semasConfig: BoardConfig = {
  id: "semas",
  label: "소상공인시장진흥공단",
  agency: "소상공인시장진흥공단",
  region: "",
  baseUrl: "https://www.semas.or.kr/",
  allowedHosts: ["www.sbiz24.kr"],
  charset: "utf-8",
  list: {
    url: (p) => `https://www.semas.or.kr/web/board/webBoardList.kmdc?bCd=2001&pNm=BOA0101&page=${p}`,
    // 2026-09-02 30쪽 탐침: 상한 밖 살아 있는 2026년 지원사업 40건(사회보험료·희망리턴·정책자금)
    maxPages: 45,
    rowSelector: 'a[href*="sbiz24.kr"]',
    fields: {
      title: { selector: ".cut_text1" },
      detailUrl: { attr: "href" },
      date: { selector: ".tag_dday" },
    },
  },
  customParse: (html) => parseSemasList(html, semasConfig),
  /**
   * 상세(sbiz24)는 스크립트 화면이라 화면이 부르는 JSON 통로로 읽는다(2026-12-24 실측).
   * 그전에는 첨부 목록을 못 읽어, 열린 공고 58건 전부(희망리턴패키지·정책자금 포함)가 첨부 0개로 저장됐다.
   * 자격조건 글은 목록 요약이 이미 채우므로, 첨부는 앱의 「첨부 목록 다시 읽기」가 가져온다.
   */
  detailContentSelector: `#${BODY_ID}`,
  detailFetch: fetchSemasDetail,
  detailAttachmentsAsync: ({ detailUrl, fetchText }) => semasDetailAttachments(detailUrl, fetchText),
  expectMinRows: 5,
};
