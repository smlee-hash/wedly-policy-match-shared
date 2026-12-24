// 공고 글을 「한눈에 읽는 줄」로 나누는 순수 계산(NO.1061) — 글을 지어내거나 빼지 않는다. 같은 글이 되풀이될 때만 하나로 합친다.

/** 한 줄 — 라벨(있으면)·본문·작은 덧말. */
export interface RichLine {
  label: string;
  text: string;
  note: string;
}
/** 강조할 낱말(금액·비율·날짜·인원)과 나머지. */
export interface RichToken {
  text: string;
  strong: boolean;
}
export interface ConditionGroups {
  /** 통화에서 물어야 알 수 있는 것 */
  ask: RichLine[];
  /** 신청할 수 있는 곳 */
  who: RichLine[];
  /** 공고 글에서 신청 자격을 못 찾았는가 — 원문을 보라는 한 줄로 대신한다. */
  unread: boolean;
}

const BULLET = /^\s*(?:[□■○●◯◦▪▫▶▷►※ㅇ•∙·*]|[-–—](?=\s)|[①-⑳]|\(?\d{1,2}[.)](?=\s*\D))\s*/u;
const INLINE_BULLET = /\s+(?=[□■○●◯▪▶※•①-⑳]\s*\S)/u;
const LABEL_COLON = /^([^:：()[\]]{1,28}?)\s*[:：]\s+([\s\S]+)$/u;
const LABEL_TIGHT = /^([가-힣A-Za-z·\s]{2,12})[:：](?!\/\/)([\s\S]+)$/u;
const LABEL_PAREN = /^[([【〔]\s*([가-힣A-Za-z0-9·\s]{2,14})\s*[)\]】〕]\s*([\s\S]{4,})$/u;
const SUPPORT_END = /(?:지원|제공|지급|할인|면제|감면|보증|융자|대출|보조|우대|교육|컨설팅|연계|발급|부여|설치|구축|개발|제작|홍보|참가|상담|멘토링|자문)(?:\s*등)?$/u;
const NOTE_MIN = 12;
const AMOUNT = String.raw`(?:\d[\d,.]*\s?(?:조|억|만)\s?)*\d[\d,.]*\s?(?:조|억|천만|백만|만|천)?`;
const UNIT = "원|%|퍼센트|명|인|개사|개소|개국|개월|개|곳|년|월|일|주|시간|회|건|점|㎡|배|세|km|kW";
const FIGURE = new RegExp(
  String.raw`(?:최대|최소|연|월|총|약)?\s?${AMOUNT}(?:\s?(?:~|∼|-|–)\s?${AMOUNT})?\s?(?:${UNIT})(?:\s?(?:이상|이하|미만|초과|이내|내외|까지|이전|이후))?`,
  "gu",
);

const squash = (text: string): string => text.replace(/[ \t\u00a0]+/g, " ").trim();
/** 같은 글인지 견줄 때 쓰는 꼴 — 띄어쓰기·문장 부호를 뺀다. */
export const sameKey = (text: string): string => text.normalize("NFKC").replace(/[\s.,·:;'"“”‘’「」()[\]\-–—~∼※□○●■]/gu, "");

/** 괄호 밖에서만 자른다. */
function splitOutside(text: string, at: (ch: string, index: number) => boolean): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if ("([「『〔【".includes(ch)) depth += 1;
    else if (")]」』〕】".includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && at(ch, i)) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(text.slice(from));
  return parts.map(squash).filter(Boolean);
}

/** 「…다. 다음 문장」을 문장마다 — 숫자 사이의 점과 괄호 안은 자르지 않는다. */
function sentences(text: string): string[] {
  const cuts = splitOutside(text, (ch, i) => ch === "." && /[다요음함임됨)]/u.test(text[i - 1] ?? "") && /\s/u.test(text[i + 1] ?? ""));
  return cuts.map((cut) => cut.replace(/\.$/u, ""));
}

/** 「A 지원, B 제공, C 할인」처럼 지원 내용이 이어질 때만 나눈다 — 짧은 낱말 나열은 그대로 둔다. */
function supportList(text: string): string[] {
  const parts = splitOutside(text, (ch, i) => ch === "," && !(/\d/u.test(text[i - 1] ?? "") && /\d/u.test(text[i + 1] ?? "")));
  const offers = parts.filter((part) => SUPPORT_END.test(part.replace(/\s*\([^)]*\)$/u, ""))).length;
  return parts.length > 1 && parts.every((part) => part.length >= 6) && offers * 2 > parts.length ? parts : [text];
}

/** 끝 괄호와 「 — 」 뒤는 덧말로 내린다 — 본문이 너무 짧아지면 그대로 둔다. */
function takeNote(text: string): { text: string; note: string } {
  const dash = text.search(/\s[—–]\s/u);
  if (dash >= 4) return { text: squash(text.slice(0, dash)), note: squash(text.slice(dash + 3)) };
  const paren = /^([\s\S]{6,}?)\s*\(([^()]*)\)$/u.exec(text);
  if (paren && paren[2]!.trim().length >= NOTE_MIN) return { text: squash(paren[1]!), note: squash(paren[2]!) };
  return { text, note: "" };
}

function takeLabel(text: string): { label: string; text: string } {
  const hit = LABEL_PAREN.exec(text) ?? LABEL_COLON.exec(text) ?? LABEL_TIGHT.exec(text);
  if (!hit) return { label: "", text };
  return { label: squash(hit[1]!), text: squash(hit[2]!) };
}

/** 글 한 덩이 → 줄 목록. 빈 글은 빈 목록. */
export function richLines(raw: string): RichLine[] {
  const blocks = raw
    .split(/\|\||\r?\n/u)
    .flatMap((block) => block.split(INLINE_BULLET))
    .flatMap((block) => splitOutside(block, (ch) => ch === ";"))
    .map((block) => squash(block.replace(BULLET, "")))
    .filter(Boolean);
  const lines: RichLine[] = [];
  for (const sentence of blocks.flatMap(sentences)) {
    const { label, text } = takeLabel(sentence);
    supportList(text).forEach((piece, index) => {
      lines.push({ label: index === 0 ? label : "", ...takeNote(piece.replace(/[.,]$/u, "")) });
    });
  }
  return lines.filter((line) => line.text !== "");
}

/** 금액·비율·날짜·인원을 굵게 — 글자는 하나도 바꾸지 않는다. */
export function figureTokens(text: string): RichToken[] {
  const tokens: RichToken[] = [];
  let from = 0;
  for (const hit of text.matchAll(FIGURE)) {
    const lead = hit[0].length - hit[0].trimStart().length;
    const at = hit.index + lead;
    if (at > from) tokens.push({ text: text.slice(from, at), strong: false });
    tokens.push({ text: hit[0].slice(lead), strong: true });
    from = hit.index + hit[0].length;
  }
  if (from < text.length) tokens.push({ text: text.slice(from), strong: false });
  return tokens;
}

const lineKey = (line: RichLine): string => sameKey(line.text + line.note);
const HEAD_ONLY = /^[([【〔]\s*([^)\]】〕]{2,14}?)\s*[)\]】〕]$/u;
const UNREAD = /(?:본문|공고)에서 못 찾음/u;

/** 「[선정기준]」처럼 머리만 있는 줄은 다음 줄의 이름으로 넘긴다. */
function carryHeads(lines: readonly RichLine[]): RichLine[] {
  const out: RichLine[] = [];
  let head = "";
  for (const line of lines) {
    const only = !line.label && !line.note ? HEAD_ONLY.exec(line.text) : null;
    if (only) {
      head = squash(only[1]!);
      continue;
    }
    out.push(head && !line.label ? { ...line, label: head } : line);
    head = "";
  }
  return out;
}

const digits = (key: string): string => (key.match(/\d+/g) ?? []).sort().join(",");
const limits = (key: string): string => (key.match(/제외|불가|않|없|미만|초과|이하|이상/g) ?? []).sort().join(",");
/** 긴 글이 짧은 글을 이미 말하는가 — 숫자나 「제외·이상·이하…」가 다르면 비슷해도 다른 글이다. */
function covers(long: string, short: string): boolean {
  if (long.includes(short)) return true;
  if (short.length < 14 || digits(long) !== digits(short) || limits(long) !== limits(short)) return false;
  let hit = 0;
  for (let i = 0; i < short.length - 1; i += 1) if (long.includes(short.slice(i, i + 2))) hit += 1;
  return hit / (short.length - 1) >= 0.85;
}

/** 되풀이된 줄을 뺀다 — 다른 줄 안에 통째로 들어 있으면 긴 쪽만 남긴다. 라벨은 남는 쪽에 물려준다. */
export function mergeLines(lines: readonly RichLine[], seen: readonly RichLine[] = []): RichLine[] {
  const kept: RichLine[] = [];
  const before = seen.map(lineKey);
  for (const line of lines) {
    const key = lineKey(line);
    if (key === "" || before.some((k) => covers(k, key))) continue;
    const at = kept.findIndex((k) => covers(lineKey(k), key) || covers(key, lineKey(k)));
    if (at < 0) kept.push(line);
    else {
      const old = kept[at]!;
      const long = key.length > lineKey(old).length ? line : old;
      kept[at] = { ...long, label: long.label || old.label || line.label };
    }
  }
  return kept;
}

/** 지원 대상·조건·확인할 것을 한 목록으로 — 물어야 하는 줄이 먼저이고, 같은 글이 두 묶음에 나오지 않는다. */
export function conditionGroups(brief: { target: string; conditions: readonly { label: string; text: string }[]; humanCheck: readonly string[] }): ConditionGroups {
  const checks = brief.humanCheck.flatMap(richLines);
  const ask = mergeLines(carryHeads(checks.filter((line) => !UNREAD.test(line.label + line.text + line.note))));
  const who = [
    ...richLines(brief.target),
    ...brief.conditions.flatMap(({ label, text }) => richLines(text).map((line, index) => ({ ...line, label: line.label || (index === 0 ? label : "") }))),
  ];
  return { ask, who: mergeLines(carryHeads(who), ask), unread: checks.some((line) => UNREAD.test(line.label + line.text + line.note)) };
}

/** 문의처 「기관/전화||기관/전화…」 → 기관마다 한 줄. */
export function contactLines(raw: string): { name: string; phone: string }[] {
  const rows = raw.split(/\|\||\r?\n/u).map(squash).filter(Boolean);
  return rows.map((row) => {
    const hit = /^(.*?)[\s/,:]*((?:\(?0\d{1,2}\)?[-.\s)]?\d{3,4}[-.\s]?\d{4}|1\d{3}[-.\s]?\d{4}|1\d{2,3})(?:[\s,~/]+\d[\d\-~,\s]*)?)$/u.exec(row);
    return hit ? { name: squash(hit[1]!.replace(/[/,:]$/u, "")), phone: squash(hit[2]!) } : { name: row.replace(/\/$/u, ""), phone: "" };
  });
}

/** 전화 걸 번호 — 「055-211-5274~6」처럼 여러 번호를 줄여 적은 글에서는 첫 번호만. */
export const dialOf = (phone: string): string =>
  (/^(?:\(?0\d{1,2}\)?[-.\s)]*\d{3,4}[-.\s]?\d{4}|1\d{3}[-.\s]?\d{4}|1\d{2,3})/u.exec(phone.trim())?.[0] ?? "").replace(/\D/g, "");
