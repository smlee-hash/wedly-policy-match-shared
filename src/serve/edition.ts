// 공고의 「새해 판」과 「작년 판」을 짝짓고 달라진 점을 낸다 — 순수 함수만. 읽기는 앱이 한다.
// ★틀린 대조표는 없는 것보다 나쁘다. 애매하면 짝짓지 않고, 덜 정리된 공고의 조건은 비교하지 않는다.
import { canonicalRegion, readStoredStructure } from "../engine/match-engine";
import { sigunguSido } from "../engine/sigungu";
import type { AnnouncementStructure } from "../engine/structure-types";
import { hasStoredSummary } from "./announcement-detail";
import { kstDateKey } from "./policy-deadline/kst";

export type EditionChange = "same" | "changed" | "added" | "removed";
export interface EditionRow { label: string; before: string; after: string; change: EditionChange }
export interface EditionCounterpart { id: string; title: string; agency: string; url: string; year: number; applyPeriodText: string }
export interface EditionInfo {
  role: "current" | "outdated"; // current = 이 공고가 새 판, outdated = 이 공고가 작년 판
  year: number;                 // 이 공고의 연도
  counterpart: EditionCounterpart;
  rows: EditionRow[];           // outdated 면 빈 배열
  conditionsReady: boolean;     // 두 공고 모두 조건 정리가 끝났나
}
export interface EditionTitleRow { id: string; source: string; agency: string; title: string; structureStatus: string; firstSeenAt: Date }
export type EditionMatch = "source" | "agency" | "region";
export interface EditionSide { applyStart: Date | string | null; applyEnd: Date | string | null; applyPeriodText: string; targetText: string; amountText: string; rateText: string; benefitText: string; structure: unknown; structureStatus: string }

/** 제목은 앞 300자까지만 본다 — 비정상으로 긴 제목이 정규식 시간을 잡아먹지 않게. */
const TITLE_MAX = 300;
const headOf = (title: string): string => title.slice(0, TITLE_MAX).normalize("NFKC");

/** 물결표는 제목마다 다른 글자를 쓴다(NFKC 가 안 합치는 것까지). */
const TILDE = "~∼〜";
const YEAR = "20(?:2[4-9]|3\\d)";
/** 「2026년 12월」은 판의 연도가 아니라 날짜다. */
const YEAR_NYEON = new RegExp(`(${YEAR})\\s*년(?!\\s*\\d{1,2}\\s*월)`);
/** 「년」이 붙은 숫자는 위 규칙 몫이다 — 여기서 다시 잡으면 날짜로 뺀 것이 되살아난다. */
const YEAR_BARE = new RegExp(`(?<![\\d${TILDE}.])(${YEAR})(?![\\d.])(?!\\s*년)`);
const YEAR_SHORT = /['’‘`](2[4-9]|3\d)\s*년/;

export function editionYearOf(title: string): number | null {
  const head = headOf(title);
  const full = YEAR_NYEON.exec(head) ?? YEAR_BARE.exec(head);
  if (full) return Number(full[1]);
  const short = YEAR_SHORT.exec(head);
  return short ? 2000 + Number(short[1]) : null;
}

/** 날짜가 있던 자리 표시 — 괄호째 빼려면 날짜를 먼저 알아봐야 한다(사용자 영역 글자라 제목에 안 나온다). */
const DATE_MARK = "\uE000";
const DATE = new RegExp(
  `[${TILDE}]?\\s*20\\d\\d\\s*\\.\\s*\\d{1,2}\\s*\\.\\s*\\d{1,2}\\.?(?:\\s*\\([월화수목금토일]\\))?`,
  "g",
);
const DATE_GROUP = /\([^()\uE000]*\uE000[^()]*\)/g;
const TITLE_YEAR = /20\d\d\s*년도?|['’‘`]\d\d\s*년도?/g;
const ROUND = /제?\s*\d+\s*차(?!원)|\d(?:\s*\/\s*4)?\s*분기|상반기|하반기|\d{1,2}\s*월[분호]?|\d+\s*기(?=\s|$)|\d+\s*회/g;
// 긴 말이 앞에 와야 「추가모집」이 「추가」만 빠지고 남지 않는다.
const COMMON_WORDS =
  /재공고|수정공고|변경공고|추가모집|재모집|추가|수정|변경|연장|긴급|통합|공고문|공고|모집|공모|안내|시행|개최|참여기업|지원기업|참가기업|수혜기업|대상기업|신청|접수|사업계획|지원계획|추진계획|추진|계획|알림/g;
const KEY_MIN = 6;

export function editionKeyOf(title: string): string {
  const key = headOf(title)
    .replace(DATE, DATE_MARK)
    .replace(DATE_GROUP, " ")
    .replace(TITLE_YEAR, " ")
    .replace(ROUND, " ")
    .replace(COMMON_WORDS, " ")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();
  return [...key].length < KEY_MIN ? "" : key;
}

/** 맨 앞 대괄호가 **지역 이름**일 때만 — 「[재공고]」 같은 꼬리표로 남남인 기관의 공고가 붙지 않게. */
function regionTagOf(title: string): string {
  const tag = (/^\s*\[([^[\]]{2,6})\]/.exec(headOf(title))?.[1] ?? "").replace(/\s/g, "");
  return canonicalRegion(tag) || sigunguSido(tag) ? tag : "";
}

function matchOf(target: EditionTitleRow, row: EditionTitleRow): EditionMatch | null {
  if (row.source === target.source) return "source";
  const agency = target.agency.replace(/\s/g, "");
  if (agency && agency === row.agency.replace(/\s/g, "")) return "agency";
  const region = regionTagOf(target.title);
  return region && region === regionTagOf(row.title) ? "region" : null;
}

const statusRank = (status: string): number => (status === "done" ? 0 : status === "needs_review" ? 1 : 2);

export function pickPreviousEdition(
  target: EditionTitleRow,
  candidates: readonly EditionTitleRow[],
): { row: EditionTitleRow; matchedBy: EditionMatch } | null {
  const year = editionYearOf(target.title);
  const key = editionKeyOf(target.title);
  if (year === null || !key) return null;
  const found: Array<{ row: EditionTitleRow; matchedBy: EditionMatch }> = [];
  for (const row of candidates) {
    if (editionYearOf(row.title) !== year - 1 || editionKeyOf(row.title) !== key) continue;
    const matchedBy = matchOf(target, row);
    if (matchedBy) found.push({ row, matchedBy });
  }
  found.sort(
    (a, b) =>
      statusRank(a.row.structureStatus) - statusRank(b.row.structureStatus) ||
      Number(b.matchedBy === "source") - Number(a.matchedBy === "source") ||
      b.row.firstSeenAt.getTime() - a.row.firstSeenAt.getTime() ||
      a.row.id.localeCompare(b.row.id),
  );
  return found[0] ?? null;
}

/** 띄어쓰기·문장부호만 다른 글은 같은 글이다. */
const normText = (text: string): string => text.normalize("NFKC").replace(/[^\p{L}\p{N}%.]/gu, "");

function textRow(label: string, before: string, after: string): EditionRow | null {
  const a = normText(before);
  const b = normText(after);
  if (!a && !b) return null;
  const change: EditionChange = !a ? "added" : !b ? "removed" : a === b ? "same" : "changed";
  return { label, before: a ? before.trim() : "", after: b ? after.trim() : "", change };
}

function kstDate(value: Date | string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : kstDateKey(date).replaceAll("-", ".");
}

function periodOf(side: EditionSide): string {
  const written = side.applyPeriodText.trim();
  if (written) return written;
  const start = kstDate(side.applyStart);
  const end = kstDate(side.applyEnd);
  return start || end ? `${start} ~ ${end}`.trim() : "";
}

interface Piece { text: string; norm: string; keys: Set<string> }

/** 한 문장에서 조건 키가 여럿 뽑히면 원문이 겹친다 — 글 하나는 한 줄로 모은다. */
function piecesOf(items: ReadonlyArray<{ text: string; key: string }>): Piece[] {
  const byNorm = new Map<string, Piece>();
  for (const { text, key } of items) {
    const norm = normText(text);
    if (!norm) continue;
    const found = byNorm.get(norm);
    if (found) found.keys.add(key);
    else byNorm.set(norm, { text, norm, keys: new Set([key]) });
  }
  return [...byNorm.values()];
}

function bigramsOf(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (let i = 0; i < text.length - 1; i += 1) {
    const gram = text.slice(i, i + 2);
    out.set(gram, (out.get(gram) ?? 0) + 1);
  }
  return out;
}

function dice(a: string, b: string): number {
  const total = a.length - 1 + (b.length - 1);
  if (total <= 0) return 0;
  const other = bigramsOf(b);
  let overlap = 0;
  for (const [gram, count] of bigramsOf(a)) overlap += Math.min(count, other.get(gram) ?? 0);
  return (2 * overlap) / total;
}

/** 같은 글끼리 먼저 잇고, 남은 것은 같은 묶음(key) 안에서 가장 닮은 것끼리 잇는다. */
function diffPieces(label: string, prev: Piece[], next: Piece[], threshold: number): EditionRow[] {
  const pairs = new Map<Piece, Piece>();
  const used = new Set<Piece>();
  const link = (after: Piece, before: Piece) => {
    pairs.set(after, before);
    used.add(before);
  };
  const prevByNorm = new Map(prev.map((p) => [p.norm, p]));
  for (const after of next) {
    const before = prevByNorm.get(after.norm);
    if (before) link(after, before);
  }
  const close: Array<{ before: Piece; after: Piece; score: number }> = [];
  for (const after of next) {
    if (pairs.has(after)) continue;
    for (const before of prev) {
      if (used.has(before) || ![...after.keys].some((k) => before.keys.has(k))) continue;
      const score = dice(before.norm, after.norm);
      if (score >= threshold) close.push({ before, after, score });
    }
  }
  close.sort((a, b) => b.score - a.score);
  for (const { before, after } of close) {
    if (!pairs.has(after) && !used.has(before)) link(after, before);
  }
  const rows = next.map((after): EditionRow => {
    const before = pairs.get(after);
    if (!before) return { label, before: "", after: after.text, change: "added" };
    return { label, before: before.text, after: after.text, change: before.norm === after.norm ? "same" : "changed" };
  });
  for (const before of prev) {
    if (!used.has(before)) rows.push({ label, before: before.text, after: "", change: "removed" });
  }
  return rows;
}

function readyStructure(side: EditionSide): AnnouncementStructure | null {
  if (!hasStoredSummary(side)) return null;
  // 정리 끝이라 적혀 있어도 조건 칸이 깨졌으면 비교하지 않는다 — 작년 조건이 전부 「올해 없음」으로 보인다.
  const raw = side.structure as { conditions?: unknown } | null | undefined;
  return Array.isArray(raw?.conditions) ? readStoredStructure(raw) : null;
}

const conditionPieces = (s: AnnouncementStructure): Piece[] =>
  piecesOf(s.conditions.map((c) => ({ text: c.rawText, key: c.key })));
const documentPieces = (s: AnnouncementStructure): Piece[] =>
  piecesOf(s.documents.map((text) => ({ text, key: "" })));

export function compareEditions(prev: EditionSide, next: EditionSide): { rows: EditionRow[]; conditionsReady: boolean } {
  const rows = [
    textRow("접수 기간", periodOf(prev), periodOf(next)),
    textRow("지원 대상", prev.targetText, next.targetText),
    textRow("지원 내용", prev.benefitText, next.benefitText),
    textRow("한도", prev.amountText, next.amountText),
    textRow("금리", prev.rateText, next.rateText),
  ].filter((row): row is EditionRow => row !== null);
  const before = readyStructure(prev);
  const after = readyStructure(next);
  if (!before || !after) return { rows, conditionsReady: false };
  rows.push(...diffPieces("신청 조건", conditionPieces(before), conditionPieces(after), 0.5));
  rows.push(...diffPieces("준비 서류", documentPieces(before), documentPieces(after), 0.6));
  return { rows, conditionsReady: true };
}
