// 고용24(work24.go.kr) 고용정책 제도 어댑터 — 공식 목록 + 상세 화면의 스크립트 JSON.
// 로그인·열쇠 불필요. 하루 1회 · 요청 간격 700ms.
// 첨부 파일 주소는 robots.txt 가 막으므로 받지 않는다(이름만 글에 남긴다).
import { endOfKstDay, startOfKstDay } from "../board/engine";
import type { NormalizedAnnouncement } from "../types";

const ORIGIN = "https://www.work24.go.kr";
const LIST = `${ORIGIN}/cm/c/f/1100/selecPolicyList.do`;
const DETAIL = `${ORIGIN}/cm/c/f/1100/selecSystInfo.do`;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
export const FETCH_TIMEOUT_MS = 10_000;
const PAGE_SIZE = 24;
const MAX_PAGES = 60;
const MIN_PROGRAMS = 40;
const SUMMARY_MAX = 12_000;
const CONSECUTIVE_FAIL_ABORT = 10;
const BLOCK_PHRASE = "정상적인 접근 방식이 아닙니다";
// 끝난 번호는 목록으로 넘긴다(302). 404 류도 「그런 번호가 없다」는 정상 응답이다.
const GONE_STATUS = new Set([302, 303, 404, 410]);
const STOPPED = /신규\s*지원\s*(중단|종료)/;
const QUALIFY = /(지원|신청|가입|참여|지급|인증)\s*(대상|자격|요건|조건)|의무\s*대상|지원\s*제외|표준사업장 정의|^자격$/;
const LEAD_SECTIONS = ["개요", "지원내용"];
const ETC_SECTION = "그 밖의 안내";

// ── 글 정리 ──

// 본문에는 「<고용노동부 장관이 고시한 …>」처럼 태그가 아닌 꺾쇠가 있다 — 영문 태그 꼴만 지운다.
const HTML_TAG =
  /<!--[\s\S]*?-->|<\/?[a-z][a-z0-9]*(?:\s+[a-z_:][-\w:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>`=]+))?)*\s*\/?>/gi;
const LINE_END_TAG = /<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6])\s*>/gi;
const NAMED_ENTITIES: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", quot: '"', amp: "&" };

const decodeEntities = (v: string) =>
  v.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|(nbsp|lt|gt|quot|amp));/gi,
    (whole, dec?: string, hex?: string, name?: string) => {
      if (name) return NAMED_ENTITIES[name.toLowerCase()];
      const code = dec ? Number(dec) : parseInt(hex ?? "", 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    },
  );

const textOf = (v: unknown): string => (typeof v === "string" ? v : "");

/** 태그·엔티티를 풀고 빈칸을 정리한다. 줄바꿈은 살린다. */
const cleanText = (v: unknown): string =>
  decodeEntities(textOf(v).replace(LINE_END_TAG, "\n").replace(HTML_TAG, " "))
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const oneLine = (v: unknown): string => cleanText(v).replace(/\s+/g, " ");

const markupOf = (html: string) => html.replace(/<script\b[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, "");

/** class 에 `token` 이 있는 `<tag>` 들의 class 목록과 속. 같은 태그가 겹치지 않는 곳에만 쓴다. */
function elementsByClass(html: string, tag: string, token: string): { classes: string[]; inner: string }[] {
  const pattern = new RegExp(`<${tag}\\b[^>]*\\sclass="([^"]*)"[^>]*>([\\s\\S]*?)</${tag}>`, "g");
  return [...html.matchAll(pattern)]
    .map((m) => ({ classes: m[1].split(/\s+/), inner: m[2] }))
    .filter((el) => el.classes.includes(token));
}

const addUnique = (into: string[], values: readonly string[]) => {
  for (const v of values) if (!into.includes(v)) into.push(v);
};

// ── 목록 ──

export interface Work24Card {
  systClId: string;
  systId: string;
  title: string;
  summaryLine: string;
  audiences: string[]; // "기업"·"개인" 만
  fields: string[];
}

export interface Work24Program {
  systId: string;
  title: string;
  cardTitles: string[]; // 한 제도가 여러 이름의 카드로 나오기도 한다(청년성장프로젝트 등)
  summaryLine: string;
  audiences: string[];
  fields: string[];
}

const TOTAL = /<span\b[^>]*\sid="totCnt"[^>]*>\s*([\d,]+)\s*</;
// 화면에는 `fn_goPolicyIntro(\''+ sp[1] …` 같은 조립용 글도 있다 — 번호 꼴인 것만 카드다.
const CARD =
  /<a\b[^>]*\sonclick="fn_goPolicyIntro\(\s*'(SC\d{8})'\s*,\s*'(SI\d{8})'\s*\)[^"]*"[^>]*>([\s\S]*?)<\/a>/g;

export function parseWork24List(html: string): { total: number | null; cards: Work24Card[] } {
  const markup = markupOf(html);
  const total = TOTAL.exec(markup)?.[1];
  const cards = [...markup.matchAll(CARD)].map(([, systClId, systId, body]) => {
    const audiences: string[] = [];
    const fields: string[] = [];
    for (const label of elementsByClass(body, "span", "tbl_label")) {
      const text = oneLine(label.inner);
      if (!text) continue;
      if (label.classes.includes("skyblue")) addUnique(fields, [text]);
      else if (text === "기업" || text === "개인") addUnique(audiences, [text]);
    }
    return {
      systClId,
      systId,
      title: oneLine(/<strong\b[^>]*>([\s\S]*?)<\/strong>/.exec(body)?.[1]),
      summaryLine: oneLine(elementsByClass(body, "p", "b1_r")[0]?.inner),
      audiences,
      fields,
    };
  });
  return { total: total === undefined ? null : Number(total.replace(/,/g, "")), cards };
}

/** 카드는 (분류, 제도) 짝이라 같은 제도가 여러 번 나온다 — 제도 하나로 합친다. */
export function mergeWork24Cards(cards: readonly Work24Card[]): Work24Program[] {
  const byId = new Map<string, Work24Program>();
  for (const { systId, title, summaryLine, audiences, fields } of cards) {
    const program = byId.get(systId);
    if (!program) {
      byId.set(systId, {
        systId,
        title,
        cardTitles: title ? [title] : [],
        summaryLine,
        audiences: [...audiences],
        fields: [...fields],
      });
      continue;
    }
    if (!program.title) program.title = title;
    if (!program.summaryLine) program.summaryLine = summaryLine;
    if (title) addUnique(program.cardTitles, [title]);
    addUnique(program.audiences, audiences);
    addUnique(program.fields, fields);
  }
  return [...byId.values()];
}

// ── 상세 ──

export interface Work24Detail {
  title: string;
  policyInfo: Record<string, string>;
  sections: Record<string, string>; // 구역 이름 → 본문, 페이지 순서
  links: { section: string; name: string; url: string }[];
  attachmentNames: string[];
  updatedAt: string; // YYYY-MM-DD, 없으면 ""
}

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);

const INDEX_LIST = /var\s+indexList\s*=\s*JSON\.parse\(\s*`([^\\`]*(?:\\[\s\S][^\\`]*)*)`\s*\)/;
const INDEX_VAL_LIST = /var\s+indexValList\s*=\s*JSON\.parse\(\s*`([^\\`]*(?:\\[\s\S][^\\`]*)*)`\s*\)/;

// 브라우저가 백틱 글자를 읽듯 역슬래시를 한 번 푼다. 실제 화면에 `\u003C`·`\u003E` 가 있어 함께 풀어야 한다.
const unescapeTemplate = (v: string) =>
  v.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, esc: string) => {
    if (esc.length > 1) return String.fromCharCode(parseInt(esc.slice(1), 16));
    return esc === "n" ? "\n" : esc === "r" ? "\r" : esc === "t" ? "\t" : esc;
  });

function readScriptRows(html: string, pattern: RegExp): Row[] | null {
  const literal = pattern.exec(html)?.[1];
  if (literal === undefined) return null;
  try {
    const value: unknown = JSON.parse(unescapeTemplate(literal));
    return Array.isArray(value) ? value.filter(isRow) : null;
  } catch {
    return null;
  }
}

const bySortSn = (rows: Row[]) =>
  [...rows].sort((a, b) => (Number(a.sortSodSn) || 0) - (Number(b.sortSodSn) || 0));

const BARE_DOMAIN = /^(?:[a-z0-9-]+\.)+(?!(?:do|jsp|html?|php|aspx?)(?![a-z]))[a-z]{2,}(?=[:/?#]|$)/i;

/** 본문 링크를 전체 주소로. 못 만들면(javascript:·#·빈 값 포함) "". */
function fullUrl(raw: string): string {
  if (/\s/.test(raw)) return "";
  let url = "";
  if (/^https?:\/\//i.test(raw)) url = raw;
  else if (raw.startsWith("//")) url = `https:${raw}`;
  else if (raw.startsWith("/")) url = `${ORIGIN}${raw}`;
  else if (BARE_DOMAIN.test(raw)) url = `https://${raw}`;
  if (!url) return "";
  try {
    new URL(url);
    return url;
  } catch {
    return "";
  }
}

/** 표 값 정리 — 조건이 없다는 뜻의 값은 "". */
function infoValue(name: string, value: string): string {
  if (!/[0-9A-Za-z가-힣]/.test(value)) return "";
  if (name === "성별") return /^(?:제약\s*없음|제한\s*없음|무관)$/.test(value) ? "" : value;
  if (name !== "나이") return value;
  // 나이 제한이 없는 제도는 「만 세 이상 세 이하」로 온다.
  if (!/\d/.test(value)) return "";
  const range = /^만\s*(\d*)\s*세\s*이상\s*(\d*)\s*세\s*이하$/.exec(value);
  if (!range) return value;
  const [, min, max] = range;
  return `만 ${[min && `${min}세 이상`, max && `${max}세 이하`].filter(Boolean).join(" ")}`;
}

/** 상세 HTML → 추출. 스크립트 JSON 을 못 읽으면 null(개편 감지). */
export function parseWork24Detail(html: string): Work24Detail | null {
  const heads = readScriptRows(html, INDEX_LIST);
  const rows = readScriptRows(html, INDEX_VAL_LIST);
  if (!heads || !rows) return null;
  const markup = markupOf(html);

  // 첫 h2_sb 는 화면 이름(「고용정보 콘텐츠」), 둘째가 제도 이름, 그 뒤는 비밀번호 창 같은 공용 창 제목이다.
  const headings = elementsByClass(markup, "h2", "h2_sb")
    .slice(1)
    .map((el) => oneLine(el.inner))
    .filter((t) => t && !t.startsWith("고객센터"));
  const title = headings[0] ?? rows.map((r) => oneLine(r.synm)).find(Boolean) ?? "";

  const policyInfo: Record<string, string> = {};
  for (const table of elementsByClass(markup, "dl", "policy_info")) {
    for (const m of table.inner.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g)) {
      const name = oneLine(m[1]);
      const value = infoValue(name, oneLine(m[2]));
      if (name && value) policyInfo[name] = value;
    }
  }

  const nameById = new Map<string, string>(); // 넣은 순서 = 페이지 순서
  for (const head of bySortSn(heads)) {
    const id = textOf(head.systCnntId);
    if (id) nameById.set(id, oneLine(head.cnntCdnm) || ETC_SECTION);
  }
  const sorted = bySortSn(rows);
  const blocks = [...nameById].map(([id, section]) => ({
    section,
    rows: sorted.filter((r) => textOf(r.systCnntId) === id),
  }));
  blocks.push({ section: ETC_SECTION, rows: sorted.filter((r) => !nameById.has(textOf(r.systCnntId))) });

  const sections: Record<string, string> = {};
  const links: Work24Detail["links"] = [];
  const attachmentNames: string[] = [];
  for (const block of blocks) {
    const { section } = block;
    const lines: string[] = [];
    for (const row of block.rows) {
      if (row.iemCd === "ER91N") {
        const name = oneLine(row.systIemAdiCn1);
        const address = oneLine(row.iemVal);
        const url = fullUrl(address);
        if (url) links.push({ section, name, url });
        lines.push([name, url || address].filter(Boolean).join(": "));
      } else if (row.iemCd === "ER91I") {
        const file = oneLine(row.iemVal) || oneLine(row.orgnlFlnm);
        if (!file) continue;
        attachmentNames.push(file);
        lines.push(`첨부 양식: ${file}`);
      } else {
        // 모르는 종류도 글이 있으면 담는다.
        const text = cleanText(row.iemVal);
        const prefix = row.iemCd === "ER917" ? "질문: " : row.iemCd === "ER918" ? "답: " : "";
        if (text) lines.push(prefix + text);
      }
    }
    const body = lines.filter(Boolean).join("\n");
    if (body) sections[section] = sections[section] ? `${sections[section]}\n${body}` : body;
  }

  const updatedAt =
    rows
      .map((r) => /^\d{4}-\d{2}-\d{2}/.exec(textOf(r.lastUpdtDt))?.[0] ?? "")
      .sort()
      .pop() ?? "";

  return { title, policyInfo, sections, links, attachmentNames, updatedAt };
}

/** 「신청」 링크 가운데 https 의 .go.kr/.or.kr 첫 주소. 없으면 "". */
function pickApplyUrl(links: Work24Detail["links"]): string {
  const found = links.find((link) => {
    if (!/신청/.test(link.name) && !/신청/.test(link.section)) return false;
    const url = new URL(link.url);
    return url.protocol === "https:" && /\.(?:go|or)\.kr$/i.test(url.hostname);
  });
  return found?.url ?? "";
}

const PERIOD_RANGE = /^(\d{4})-(\d{2})-(\d{2})\s*~\s*(\d{4})-(\d{2})-(\d{2})$/;
const PERIOD_LINE = /신청\s*기간\s*[:：]\s*\d{4}\.\s*\d{1,2}\.\s*\d{1,2}/;

/** 신청 기간. 날짜는 표의 「신청시기」가 날짜 범위일 때만 — 본문의 날짜는 예시가 많다. */
function periodOf(period: string, sections: Record<string, string>) {
  const range = PERIOD_RANGE.exec(period)?.slice(1).map(Number);
  // 표는 「상시신청」인데 본문에 올해 공고의 신청기간이 따로 적힌 제도가 있다(S-OJT).
  const lines = Object.values(sections).flatMap((body) => body.split("\n").filter((l) => PERIOD_LINE.test(l)));
  return {
    applyStart: range ? startOfKstDay(range[0], range[1], range[2]) : null,
    applyEnd: range ? endOfKstDay(range[3], range[4], range[5]) : null,
    applyPeriodText: [period || "상시(제도)", ...lines].join(" / "),
  };
}

const sameName = (a: string, b: string) => a.replace(/\s/g, "") === b.replace(/\s/g, "");

const labelled = (label: string, value: string | undefined) => (value ? `${label}: ${value}` : "");
const sectionBlock = ([name, body]: [string, string]) => `[${name}]\n${body}`;

/** 목록·상세 → 공고. 신규 지원이 중단·종료된 제도는 null. */
export function toWork24Announcement(
  program: Work24Program,
  detail: Work24Detail,
): NormalizedAnnouncement | null {
  const info = detail.policyInfo;
  const period = info["신청시기"] ?? "";
  // 표의 신청시기만 본다 — 본문의 「중단」은 일부 유형만 끝난 제도일 수 있다.
  if (STOPPED.test(period)) return null;

  const who = ["기업", "개인"].filter((a) => program.audiences.includes(a));
  const sections = Object.entries(detail.sections);
  const qualify = sections.filter(([name]) => QUALIFY.test(name));
  const rest = sections.filter(([name]) => !QUALIFY.test(name));
  const contents = [
    ...LEAD_SECTIONS.flatMap((lead) => rest.filter(([name]) => name === lead)),
    ...rest.filter(([name]) => !LEAD_SECTIONS.includes(name)),
  ];

  const targetText = [
    who.length ? `신청하는 쪽: ${who.join("·")}` : "",
    labelled("나이", info["나이"]),
    labelled("성별", info["성별"]),
    labelled("기타", info["기타"]),
    ...qualify.map(sectionBlock),
  ]
    .filter(Boolean)
    .join("\n");
  const { cardTitles } = program;
  const severalNames = cardTitles.length > 1;
  const title = (severalNames && detail.title) || program.title || detail.title;
  const otherName = !severalNames && detail.title && !sameName(detail.title, title) ? detail.title : "";
  // AI 정리 단계는 summary·targetText 만 읽는다 — 자격은 targetText 에, 나머지는 여기에 빠짐없이.
  const summary = [
    program.summaryLine || info["개요"],
    labelled("세부 지원", severalNames ? cardTitles.join(" / ") : ""),
    labelled("상세 화면 이름", otherName),
    labelled("지원형태", info["지원형태"]),
    labelled("신청수단", info["신청수단"]),
    labelled("제출서류", info["제출서류"]),
    ...contents.map(sectionBlock),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, SUMMARY_MAX);

  const { systId, audiences, fields } = program;
  const { policyInfo, attachmentNames, updatedAt } = detail;
  return {
    source: "work24",
    sourceId: systId,
    title,
    agency: "고용노동부(고용24)",
    category: "인력",
    region: "",
    summary,
    targetText,
    ...periodOf(period, detail.sections),
    url: `${DETAIL}?systId=${systId}`,
    attachments: [],
    raw: {
      systId,
      applyUrl: pickApplyUrl(detail.links),
      applyMethod: info["신청수단"] ?? "",
      audiences,
      fields,
      policyInfo,
      sections: detail.sections,
      attachmentNames,
      updatedAt,
    },
  };
}

// ── 한 바퀴 ──

export type Work24Fetcher = (url: string) => Promise<{ status: number; text: string }>;

const realFetcher: Work24Fetcher = async (url) => {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    // 따라가면 끝난 번호가 200 목록 화면이 되어 「없는 번호」를 못 가린다.
    redirect: "manual",
  });
  return { status: res.status, text: await res.text() };
};

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** 차단 화면은 우회하지 않고 즉시 멈춘다. */
function assertNotBlocked(text: string, where: string): void {
  if (text.includes(BLOCK_PHRASE)) throw new Error(`고용24 차단 감지(${where}) — 회차 중단`);
}

export interface FetchWork24Options {
  fetcher?: Work24Fetcher; // 시험 주입용
  delayMs?: number; // 기본 700
  minPrograms?: number; // 기본 40, 시험 주입용
  /** 상세를 못 읽은 번호의 저장된 **열린** 행 — 앱 주입. */
  loadStored?: (ids: string[]) => Promise<NormalizedAnnouncement[]>;
}

/**
 * 수집 한 바퀴. 성공하면 고용24 의 전부다(저장 쪽이 안 실려 온 제도를 닫는다). 안전선:
 * - 목록: 읽은 카드 수가 전체 건수와 다르거나 제도 수가 `minPrograms` 미만이면 던진다
 * - 차단 화면은 즉시, 상세 읽기 실패가 연속 10번이면 던진다
 * - (실패 + 없는 번호)가 제도의 절반 이상이면 던진다 — 상세 주소 변경을 「전부 끝남」으로 읽지 않기 위해
 * - 그 아래의 실패는 저장된 열린 행을 되살린다
 */
export async function fetchWork24All(opts: FetchWork24Options = {}): Promise<NormalizedAnnouncement[]> {
  const fetcher = opts.fetcher ?? realFetcher;
  const delayMs = opts.delayMs ?? 700;
  const minPrograms = opts.minPrograms ?? MIN_PROGRAMS;

  let requested = false;
  const request = async (url: string) => {
    if (requested) await sleep(delayMs);
    requested = true;
    return fetcher(url);
  };

  const readList = async (page: number) => {
    let res: Awaited<ReturnType<Work24Fetcher>>;
    try {
      res = await request(`${LIST}?systClId=&currentPageNo=${page}&recordCountPerPage=${PAGE_SIZE}`);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      throw new Error(`고용24 목록 ${page}쪽 통신 실패(${reason}) — 회차 폐기`, { cause: e });
    }
    assertNotBlocked(res.text, `목록 ${page}쪽`);
    if (res.status !== 200) throw new Error(`고용24 목록 ${page}쪽 응답 ${res.status} — 회차 폐기`);
    return parseWork24List(res.text);
  };

  const first = await readList(1);
  if (first.total === null) throw new Error("고용24 목록에서 전체 건수를 못 읽음 — 회차 폐기");
  if (first.cards.length === 0) {
    throw new Error(`고용24 목록 1쪽 카드 0장(전체 ${first.total}장) — 회차 폐기`);
  }
  const pages = Math.ceil(first.total / PAGE_SIZE);
  if (pages > MAX_PAGES) {
    throw new Error(`고용24 목록이 ${first.total}장(${pages}쪽) — 값이 이상해 회차 폐기`);
  }
  const cards = [...first.cards];
  for (let page = 2; page <= pages; page++) cards.push(...(await readList(page)).cards);
  // 카드는 (분류, 제도) 짝마다 하나다 — 짝으로 세야 쪽을 넘기는 사이 순서가 밀려 겹친 카드가 드러난다.
  const uniqueCards = new Set(cards.map((c) => `${c.systClId}/${c.systId}`)).size;
  if (uniqueCards !== first.total) {
    throw new Error(`고용24 목록 ${first.total}장 중 ${uniqueCards}장만 읽음 — 회차 폐기`);
  }
  const programs = mergeWork24Cards(cards);
  if (programs.length < minPrograms) {
    throw new Error(`고용24 제도 ${programs.length}개 — 최소 ${minPrograms}개보다 적어 회차 폐기`);
  }

  const out: NormalizedAnnouncement[] = [];
  const failedIds: string[] = [];
  let gone = 0;
  let failStreak = 0;
  for (const program of programs) {
    const { systId } = program;
    const res = await request(`${DETAIL}?systId=${systId}`).catch(() => null);
    if (res) assertNotBlocked(res.text, systId);
    if (res && GONE_STATUS.has(res.status)) {
      gone++;
      failStreak = 0;
      continue;
    }
    const detail = res?.status === 200 ? parseWork24Detail(res.text) : null;
    // 본문이 통째로 비면 화면이 바뀐 것이다 — 빈 글로 저장분을 덮지 않는다.
    if (!detail || Object.keys(detail.sections).length === 0 || !(program.title || detail.title)) {
      failedIds.push(systId);
      failStreak++;
      if (failStreak >= CONSECUTIVE_FAIL_ABORT) {
        throw new Error(`고용24 상세를 연속 ${failStreak}건 못 읽음(마지막 ${systId}) — 회차 중단`);
      }
      continue;
    }
    failStreak = 0;
    const announcement = toWork24Announcement(program, detail);
    if (announcement) out.push(announcement);
  }

  if ((failedIds.length + gone) * 2 >= programs.length) {
    throw new Error(
      `고용24 제도 ${programs.length}개 중 읽기 실패 ${failedIds.length}개·없는 번호 ${gone}개 — 절반 이상이라 회차 폐기`,
    );
  }
  if (failedIds.length > 0) {
    console.warn(
      `[policy-match] 고용24 상세 ${failedIds.length}건 읽기 실패 — 저장된 행으로 대신(${failedIds.slice(0, 5).join(", ")})`,
    );
    if (opts.loadStored) out.push(...(await opts.loadStored(failedIds)));
  }
  return out;
}
