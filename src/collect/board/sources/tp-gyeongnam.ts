import { parseHtml } from "../html";
import type { BoardConfig, BoardRow, PolicyAttachmentRequest } from "../types";
import { attachmentCollector, cleanAttachmentName } from "./attachment-collect";

/**
 * 경남테크노파크 사업공고.
 *
 * ★2026-12 초부터 목록 쪽(`/biz/apply?pageIndex=N`)의 HTML 에 공고가 없다 — 화면이 열린 뒤 브라우저가
 *   `/biz/applyN/list` 를 따로 불러 표를 채운다(2026-12-24 실측). 그래서 그 JSON 을 바로 읽는다.
 *
 * 응답: `{ bizNotiList: [...], pagination: { currentPageNo, lastPageNo, totalRecordCount } }`, 한 쪽 10건.
 * 상세 주소(`/biz/applyInfo/<번호>`)는 예전과 같아 저장된 공고와 열쇠가 그대로 이어진다.
 */
const BASE = "https://www.gntp.or.kr";
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function field(row: Record<string, unknown>, key: string): string {
  const v = row[key];
  return typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim() : "";
}

function ymdOf(row: Record<string, unknown>, key: string): string {
  const v = field(row, key).slice(0, 10);
  return YMD.test(v) ? v : "";
}

/** 목록 JSON 을 행으로. 형식이 다르면 빈 배열이고, 엔진이 「행 0개」로 실패를 알린다. */
export function parseGyeongnamList(json: string, cfg: BoardConfig): BoardRow[] {
  let list: unknown;
  try {
    list = (JSON.parse(json) as { bizNotiList?: unknown } | null)?.bizNotiList;
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: BoardRow[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const seq = field(row, "BUSINESS_NOTI_SEQ");
    const title = field(row, "BUSINESS_NOTI_NM");
    if (!title || !/^\d+$/.test(seq)) continue;
    const start = ymdOf(row, "BUSINESS_REPT_START");
    const end = ymdOf(row, "BUSINESS_REPT_END");
    out.push({
      title,
      detailUrl: `${BASE}/biz/applyInfo/${seq}`,
      // 시작일만 있으면 「시작 ~」로 남긴다. 날짜 하나만 적으면 마감일로 읽힌다.
      dateText: start ? `${start} ~ ${end}`.trim() : end,
      category: "",
      // 담당 부서(BUSINESS_MANAGER_DEPT)는 기관명이 아니라 본부 이름이라 검색을 깨뜨린다 — 기관명 고정.
      agency: cfg.agency,
    });
  }
  return out;
}

const DOWNLOAD = /location\.href\s*=\s*'(\/dextnj\/streamDownload\?[^']+)'/;

/**
 * 상세 첨부. 주소가 `<a href>` 가 아니라 「다운로드」 단추의 onclick 에만 있어 공용 수확기가 못 잡는다.
 * 같은 줄의 「내용보기」(`popupEncSynap`)는 미리보기라 담지 않는다. 이름 앞의 「1. 」은 화면 순번이다.
 */
export function gyeongnamDetailAttachments(pageHtml: string): PolicyAttachmentRequest[] {
  const c = attachmentCollector();
  for (const tr of parseHtml(pageHtml).querySelectorAll("table.de-biz-table tr")) {
    const name = cleanAttachmentName(tr.querySelector("td[colspan]")?.text ?? "").replace(/^\d+\.\s*/, "");
    for (const button of tr.querySelectorAll("button.btn-download")) {
      const path = (button.getAttribute("onclick") ?? "").match(DOWNLOAD)?.[1];
      if (path) c.add(name, `${BASE}${path}`);
    }
  }
  return c.list;
}

export const tpGyeongnamConfig: BoardConfig = {
  id: "tp-gyeongnam",
  label: "경남테크노파크",
  agency: "경남테크노파크",
  region: "경남",
  baseUrl: `${BASE}/`,
  charset: "utf-8",
  list: {
    url: (p) => `${BASE}/biz/applyN/list?pageIndex=${p}&register=all&searchOption=bizNotiNm`,
    maxPages: 10,
    // 목록은 customParse 가 JSON 으로 읽는다. 선택자는 예전 HTML 목록의 「결과 없음」 판정에만 쓰인다.
    rowSelector: "#gridData tr.table-contents",
    fields: {
      title: { selector: "a.color-fix" },
      detailUrl: { selector: "a.color-fix", attr: "onclick" },
      date: {},
    },
  },
  customParse: (json) => parseGyeongnamList(json, tpGyeongnamConfig),
  // 안내문만 있는 detail-contents 밖 「사업정보 표(de-biz-table)」에 지원내용·문의처가 있다(적대 리뷰).
  detailContentSelector: "div.detail-contents, table.de-biz-table",
  detailAttachments: ({ pageHtml }) => gyeongnamDetailAttachments(pageHtml),
  expectMinRows: 5,
};
