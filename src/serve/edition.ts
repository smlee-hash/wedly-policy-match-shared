// 공고의 「새해 판」과 「작년 판」을 짝짓고 달라진 점을 낸다 — 순수 함수만. 읽기는 앱이 한다.
// ★틀린 대조표는 없는 것보다 나쁘다. 애매하면 짝짓지 않고, 덜 정리된 공고의 조건은 비교하지 않는다.
import { canonicalRegion, readStoredStructure, UNREADABLE_STRUCTURE_NOTE } from "../engine/match-engine";
import { plainCheckText } from "../engine/plain-check";
import { sigunguSido } from "../engine/sigungu";
import { AI_READ_STATE_NOTE_PREFIXES, conditionLabelOf, OTHER_CONDITION_LABEL, type AnnouncementStructure } from "../engine/structure-types";
import { hasStoredSummary } from "./announcement-detail";
import { kstDateKey } from "./policy-deadline/kst";

export type EditionChange = "same" | "changed" | "added" | "removed";
export interface EditionRow { label: string; before: string; after: string; change: EditionChange }
export interface EditionCounterpart { id: string; title: string; agency: string; url: string; year: number; applyPeriodText: string }
export interface EditionInfo {
  role: "current" | "outdated"; // current = 이 공고가 새 판, outdated = 이 공고가 작년 판
  year: number;                 // 이 공고의 연도
  counterpart: EditionCounterpart;
  rows: EditionRow[];           // before = 작년 판, after = 올해 판 — 두 역할이 같다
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
/** 「2027년도」·「’27년」과 「년」 없이 쓴 「2027」까지 — 연도가 열쇠에 남으면 해가 바뀐 짝을 못 찾는다. */
const TITLE_YEAR = new RegExp(`20\\d\\d\\s*년도?|['’‘\`]\\d\\d\\s*년도?|(?<!\\d)${YEAR}(?!\\d)`, "g");
/** 「6차 산업」「1차 협력사」는 회차가 아니라 이름이다. */
const ROUND =
  /제?\s*\d+\s*차(?!원|\s*(?:산업|협력|벤더|밴더))|\d(?:\s*\/\s*4)?\s*분기|상반기|하반기|\d{1,2}\s*월[분호]?|\d+\s*기(?=\s|$)|\d+\s*회/g;
/** 「(추가)」「[재공고]」처럼 상태만 적은 괄호 — 「(재창업)」「(재해자금)」은 이름이라 남긴다. */
const STATE_TAG = /[([<](?:[\s\d,/~.차호]|추가|연장|변경|수정|상시|수시|재|공고문?|공지|게시|모집|공모|접수|신청)+[)\]>]/g;
// 빈칸을 없앤 뒤에 지운다 — 「지원 계획」과 「지원계획」이 다른 열쇠가 되지 않게.
// 「긴급·통합·추가·연장·변경」은 사업 이름에도 쓰여 홀로 있으면 지우지 않는다(긴급경영안정자금 ≠ 경영안정자금).
const COMMON_WORDS =
  /(?:추가|연장|변경|수정|통합|시행|상시|수시|정기|재)?(?:공고문?|모집|공모|안내|접수|신청)(?:기간)?(?:연장|변경)?|(?:참여|지원|참가|수혜|대상)기업(?:등(?=모집))?|(?:사업|지원|추진)계획|시행|개최|추진|계획|알림/g;
/** 가운뎃점 「ㆍ」은 NFKC 를 거치면 글자(아래아)로 분류돼 따로 뺀다. */
const NOT_LETTER = /[^\p{L}\p{N}]|\u119E/gu;
const KEY_MIN = 6;
/** 「CES」처럼 영문 이름은 짧아도 이름이다(「AI」 두 글자는 흔해서 아니다). */
const LATIN_NAME = /[a-z]{3,}/;

export function editionKeyOf(title: string): string {
  const key = headOf(title)
    .replace(DATE, DATE_MARK)
    .replace(DATE_GROUP, " ")
    .replace(TITLE_YEAR, " ")
    .replace(ROUND, " ")
    .replace(STATE_TAG, " ")
    .replace(NOT_LETTER, "")
    .replace(COMMON_WORDS, "")
    .replace(/사업$/, "")
    .toLowerCase();
  return [...key].length < KEY_MIN && !LATIN_NAME.test(key) ? "" : key;
}

/** 맨 앞 대괄호가 **지역 이름**일 때만 — 「[재공고]」 같은 꼬리표로 남남인 기관의 공고가 붙지 않게. */
function regionTagOf(title: string): string {
  const tag = (/^\s*\[([^[\]]{2,6})\]/.exec(headOf(title))?.[1] ?? "").replace(/\s/g, "");
  return canonicalRegion(tag) || sigunguSido(tag) ? tag : "";
}

/** 「(재)인천테크노파크」와 「인천테크노파크」는 같은 기관이다. */
const agencyKeyOf = (agency: string): string =>
  agency.normalize("NFKC").replace(/\((?:재|주|사|유)\)|재단법인|사단법인|주식회사/g, "").replace(/[^\p{L}\p{N}]/gu, "");

/** 수집원이 같아도 기관이 다르면 짝이 아니다 — 기업마당에는 강남구와 송파구의 같은 이름 공고가 함께 있다. */
function matchOf(target: EditionTitleRow, row: EditionTitleRow): EditionMatch | null {
  const sameSource = row.source === target.source;
  const mine = agencyKeyOf(target.agency);
  const theirs = agencyKeyOf(row.agency);
  if (mine === theirs && (mine || sameSource)) return sameSource ? "source" : "agency";
  const region = regionTagOf(target.title);
  return region && region === regionTagOf(row.title) ? "region" : null;
}

const matchRank = (match: EditionMatch): number => (match === "region" ? 1 : 0);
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
      matchRank(a.matchedBy) - matchRank(b.matchedBy) ||
      statusRank(a.row.structureStatus) - statusRank(b.row.structureStatus) ||
      Number(b.matchedBy === "source") - Number(a.matchedBy === "source") ||
      b.row.firstSeenAt.getTime() - a.row.firstSeenAt.getTime() ||
      a.row.id.localeCompare(b.row.id),
  );
  const [best] = found;
  if (!best) return null;
  // 지역만 같은 후보의 기관이 여럿이면 어느 쪽이 작년 판인지 알 수 없다.
  if (best.matchedBy === "region" && new Set(found.map((f) => agencyKeyOf(f.row.agency))).size > 1) return null;
  return best;
}

/** 띄어쓰기·문장부호만 다른 글은 같은 글이다. */
const normText = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(/\s+/g, "")
    // 부호와 범위는 뜻이 바뀐다 — 「+0.5%p」와 「-0.5%p」, 「1~2억원」과 「12억원」은 다른 글이다.
    .replace(/(?<=[\d%]\p{L}{0,3}\.?)[~∼〜–—-](?=[\d(])/gu, "~")
    .replace(/[−–—](?=\d)/g, "-")
    .replace(/[^\p{L}\p{N}%.~+-]|\u119E|(?<!\d)\.|\.(?!\d)|[+-](?!\d)|~(?![\d(])/gu, "");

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

/** 묶음(key)을 모르는 글 — 「사람 확인」 조건은 어느 묶음에서 옮겨 왔는지 적혀 있지 않다. */
const ANY_KEY = "*";
/** 묶음으로 거르지 못하면 더 닮아야 잇는다. */
const ANY_KEY_THRESHOLD = 0.6;
const isKeyless = (a: Piece, b: Piece): boolean => a.keys.has(ANY_KEY) || b.keys.has(ANY_KEY);
const sharesKey = (a: Piece, b: Piece): boolean => [...a.keys].some((key) => b.keys.has(key));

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

/** 어느 조건인지 모르는 줄의 이름 — 모르는 것을 아는 것처럼 적지 않는다. */
const PLAIN_CONDITION_LABEL = "신청 조건";

/** 조건 줄의 이름 — 「업력」처럼 무엇이 바뀌었는지 보이게. 올해 글이 어느 조건인지 모르면 작년 것을 따른다. */
function conditionLabel(after: Piece | undefined, before: Piece | undefined): string {
  for (const piece of [after, before]) {
    const known = [...(piece?.keys ?? [])].map(conditionLabelOf).filter((name) => name !== OTHER_CONDITION_LABEL);
    // 상한·하한은 뗀다 — 「업력 3~7년」은 두 칸에서 함께 뽑힌다.
    const names = [...new Set(known.map((name) => name.replace(/ [상하]한$/, "")))];
    if (names.length > 0) return names.length > 2 ? PLAIN_CONDITION_LABEL : names.join("·");
  }
  return PLAIN_CONDITION_LABEL;
}

type LabelOf = (after: Piece | undefined, before: Piece | undefined) => string;

/** 같은 글끼리 먼저 잇고, 남은 것은 같은 묶음(key) 안에서 가장 닮은 것끼리 잇는다. */
function diffPieces(labelOf: LabelOf, prev: Piece[], next: Piece[], threshold: number): EditionRow[] {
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
      if (used.has(before)) continue;
      const keyless = isKeyless(after, before);
      if (!keyless && !sharesKey(after, before)) continue;
      const score = dice(before.norm, after.norm);
      if (score >= (keyless ? ANY_KEY_THRESHOLD : threshold)) close.push({ before, after, score });
    }
  }
  close.sort((a, b) => b.score - a.score);
  for (const { before, after } of close) {
    if (!pairs.has(after) && !used.has(before)) link(after, before);
  }
  const rows = next.map((after): EditionRow => {
    const before = pairs.get(after);
    const label = labelOf(after, before);
    if (!before) return { label, before: "", after: after.text, change: "added" };
    return { label, before: before.text, after: after.text, change: before.norm === after.norm ? "same" : "changed" };
  });
  for (const before of prev) {
    if (!used.has(before)) rows.push({ label: labelOf(undefined, before), before: before.text, after: "", change: "removed" });
  }
  return rows;
}

function readyStructure(side: EditionSide): AnnouncementStructure | null {
  if (!hasStoredSummary(side)) return null;
  // 정리 끝이라 적혀 있어도 조건 칸이 깨졌으면 비교하지 않는다 — 작년 조건이 전부 「올해 없음」으로 보인다.
  const raw = side.structure as { conditions?: unknown } | null | undefined;
  return Array.isArray(raw?.conditions) ? readStoredStructure(raw) : null;
}

/** 사람 확인 칸에는 조건 원문과 「첨부를 다 읽지 못함」 같은 읽기 상태가 섞여 있다. */
const isReadNote = (text: string): boolean =>
  text === UNREADABLE_STRUCTURE_NOTE || AI_READ_STATE_NOTE_PREFIXES.some((prefix) => text.trim().startsWith(prefix));

// 기계로 못 바꾼 조건은 해마다 칸을 옮겨 다닌다 — 빼고 비교하면 그대로 있는 조건이 「올해 공고에 없음」으로 보인다.
function conditionPieces(s: AnnouncementStructure): Piece[] {
  // 비교 방식이 어긋난 조건은 두 칸에 함께 적힌다 — 묶음을 아는 쪽만 쓴다.
  const known = new Set(s.conditions.map((c) => normText(c.rawText)));
  const loose = s.humanCheck.filter((text) => !isReadNote(text) && !known.has(normText(text)));
  return piecesOf([
    ...s.conditions.map((c) => ({ text: c.rawText, key: c.key as string })),
    // 옛 저장 안내 글은 보일 때 새 글로 — 작년 판(옛 글)과 올해 판(새 글)이 달라진 것으로 보이지도 않는다.
    ...loose.map((text) => ({ text: plainCheckText(text), key: ANY_KEY })),
  ]);
}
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
  rows.push(...diffPieces(conditionLabel, conditionPieces(before), conditionPieces(after), 0.5));
  rows.push(...diffPieces(() => "필요 서류", documentPieces(before), documentPieces(after), 0.6));
  return { rows, conditionsReady: true };
}
