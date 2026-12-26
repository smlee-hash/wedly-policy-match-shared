// src/serve/policy-library/body.ts
// 자료 카드 본문을 화면에 그릴 조각으로 나눈다. 표기 규칙은 ERP 자료실(rich-text-parse · body-blocks)을 따른다.
//
// 본문은 누구나 고치는 긴 글이다. 되짚는 정규식을 쓰지 않고, 무엇이 와도 던지지 않는다.
// 이 화면에 낼 수 없는 것(그림 주소 · 도구 원문 · 확인 대기 내용)은 어떤 조각에도 넣지 않는다.

export type BodyPiece =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] }
  | { type: "note"; text: string }
  | { type: "gap"; text: string };

const PENDING_TAG = "확인-대기";
const PENDING_GAP = "아직 확인하고 있는 내용이 한 곳 있어 뺐습니다.";
const TOOL_GAP = "눌러 보는 도구는 이 화면에 나오지 않습니다.";
const UNREADABLE_GAP = "이 화면에서 읽을 수 없는 내용이 한 곳 있습니다.";

const gap = (text: string): BodyPiece => ({ type: "gap", text });

// ───────────── 한 줄 표식 ─────────────

const BR = /<br\s*\/?>/gi;
const WIKI_LINK = /\[\[([^[\]]+)\]\]/g;
const INLINE_CODE = /(?<!`)`([^`]+)`(?!`)/g;
const ADDRESS = /^<?(?:https?:\/\/|mailto:|tel:|[/#.])/i;
/** 이보다 긴 괄호 속은 주소로 보지 않는다 — 겹친 괄호를 되풀이해 훑지 않으려는 선이기도 하다. */
const LINK_LIMIT = 2000;

/** 여는 괄호 자리 → 짝이 되는 닫는 괄호 자리. */
function bracketPairs(line: string): ReadonlyMap<number, number> {
  const pairs = new Map<number, number>();
  const square: number[] = [];
  const round: number[] = [];
  for (let at = 0; at < line.length; at++) {
    const char = line[at];
    if (char === "[") square.push(at);
    else if (char === "(") round.push(at);
    else if (char === "]" || char === ")") {
      const open = (char === "]" ? square : round).pop();
      if (open !== undefined) pairs.set(open, at);
    }
  }
  return pairs;
}

/** `[글](주소)`(image 면 `![설명](주소)`)에서 글만 남긴다. 괄호는 짝을 세어, 주소 속 괄호 뒤가 새지 않게 한다. */
function dropAddresses(line: string, image: boolean): string {
  if (!line.includes("](")) return line;
  const head = image ? "![" : "[";
  const pairs = bracketPairs(line);
  let out = "";
  let done = 0;
  for (let at = line.indexOf(head); at >= 0; at = line.indexOf(head, Math.max(at + 1, done))) {
    const open = at + head.length - 1;
    const close = pairs.get(open);
    if (close === undefined || line[close + 1] !== "(") continue;
    let end = pairs.get(close + 1);
    if (image) {
      // 닫는 괄호가 빠진 그림도 주소는 버린다.
      if (end === undefined) {
        end = close + 1;
        while (end + 1 < line.length && !/\s/.test(line[end + 1])) end++;
      }
    } else {
      if (end === undefined || end - close > LINK_LIMIT) continue;
      // 빈칸 뒤에 따옴표 없는 말이 있으면 주소가 아니라 괄호로 덧붙인 설명이다.
      const inside = line.slice(close + 2, end).trim();
      const address = inside.split(/\s/, 1)[0];
      const rest = inside.slice(address.length).trimStart();
      if (rest !== "" && !/^["']/.test(rest)) continue;
      // 「[필수](재직증명서)」처럼 주소가 아닌 말이면 글이므로 그대로 둔다.
      if (!ADDRESS.test(address)) continue;
    }
    out += line.slice(done, at) + line.slice(open + 1, close);
    done = end + 1;
  }
  return out + line.slice(done);
}

const shownName = (_link: string, inside: string): string => {
  const cut = inside.indexOf("|");
  if (cut < 0) return inside;
  return inside.slice(cut + 1).trim() || inside.slice(0, cut).replace(/\\$/, "");
};

const plainLine = (line: string): string =>
  dropAddresses(dropAddresses(line, true).replace(WIKI_LINK, shownName), false)
    .replace(INLINE_CODE, "$1")
    .replace(/\*\*/g, "");

/** 한 줄 안의 표식을 걷는다. */
export function plainText(text: string): string {
  return text.replace(BR, "\n").split("\n").map(plainLine).join("\n").trim();
}

/** 글이 남을 때만 조각 하나. */
function wordPiece(type: "heading" | "text", value: unknown): BodyPiece[] {
  const text = typeof value === "string" ? plainText(value) : "";
  return text ? [{ type, text }] : [];
}

/** 줄 전체가 그림 하나면 그 설명, 아니면 null. */
function imageAlt(line: string): string | null {
  if (!line.startsWith("![") || !line.endsWith(")")) return null;
  const pairs = bracketPairs(line);
  const close = pairs.get(1);
  if (close === undefined || line[close + 1] !== "(" || pairs.get(close + 1) !== line.length - 1) return null;
  return line.slice(2, close);
}

function imageGap(alt: string): BodyPiece {
  const name = plainText(alt);
  return gap(name ? `그림 「${name}」은 이 화면에 나오지 않습니다.` : "그림이 있는 자리입니다. 이 화면에는 나오지 않습니다.");
}

// ───────────── 울타리 덩어리 ─────────────

interface Fence {
  mark: string;
  tag: string;
  /** 인용(`>`) 안에서 열렸나 — 닫는 줄의 `>` 를 떼고 본다. */
  quoted: boolean;
  /** 여는 줄에서 닫기까지 했으면 그 뒤에 이어진 글, 아니면 null. */
  after: string | null;
}

/** 인용이나 목록 표식 뒤에서 열려도 울타리다. */
const FENCE = /^((?:[\s>]|[-*+•]\s|\d+[.)]\s)*)(`{3,}|~{3,})/;

/** `{` 로 연 내용이 끝난 다음 자리. 글자열 안의 괄호는 세지 않는다. 안 끝났으면 -1. */
function endOfFields(text: string): number {
  let depth = 0;
  let quoted = false;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quoted) {
      if (char === "\\") at++;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return at + 1;
  }
  return -1;
}

/**
 * 확인 대기를 연 줄에서 닫기까지 했으면 그 뒤에 이어진 글(줄의 끝부분 그대로), 아니면 null.
 * 내용 안에도 백틱이 들 수 있어, 줄 끝이 백틱이라는 것만으로는 닫혔다고 보지 않는다. 닫힌 줄로 잘못 보면 다음 줄이 샌다.
 */
function afterPending(rest: string, mark: string): string | null {
  const text = rest.trim();
  if (!text.startsWith("{")) return text.endsWith(mark) ? "" : null;
  const end = endOfFields(text);
  if (end < 0) return null;
  const tail = text.slice(end).trimStart();
  let run = 0;
  while (tail[run] === mark[0]) run++;
  if (run < mark.length) return null;
  return tail.slice(run);
}

/** `at` 바로 앞에 붙은 울타리 표식(백틱이나 물결 셋 이상). 없으면 빈 글. */
function markBefore(text: string, at: number): string {
  let end = at;
  while (end > 0 && /\s/.test(text[end - 1])) end--;
  const char = text[end - 1];
  if (char !== "`" && char !== "~") return "";
  let start = end - 1;
  while (start > 0 && text[start - 1] === char) start--;
  return end - start < 3 ? "" : text.slice(start, end);
}

/**
 * 확인 대기는 줄 가운데 · 인용 · 목록 표식 뒤에 열려 있어도 잡는다. 놓치면 안의 글이 샌다.
 * 닫은 뒤에 또 나오면 그 줄의 뒤 글은 버리고, 그것이 안 닫혔으면 다음 줄까지 이어지는 울타리로 본다.
 */
function pendingFence(line: string): Fence | null {
  const text = line.normalize("NFC").trimEnd();
  let closed: Fence | null = null;
  let from = 0;
  for (let at = text.indexOf(PENDING_TAG); at >= 0; at = text.indexOf(PENDING_TAG, from)) {
    from = at + 1;
    if (closed) closed.after = "";
    const mark = markBefore(text, at);
    if (mark === "") continue;
    const after = afterPending(text.slice(at + PENDING_TAG.length), mark);
    const quoted: boolean = closed ? closed.quoted : text.slice(0, at).includes(">");
    if (after === null) return { mark, tag: PENDING_TAG, quoted, after };
    closed ??= { mark, tag: PENDING_TAG, quoted, after };
    from = text.length - after.length;
  }
  return closed;
}

function openFence(line: string): Fence | null {
  const pending = pendingFence(line);
  if (pending) return pending;
  const found = FENCE.exec(line);
  if (!found) return null;
  const mark = found[2];
  const tag = line.slice(found[0].length).trim().normalize("NFC");
  // 백틱 뒤에 또 백틱이 있으면 울타리가 아니라 한 줄 코드다.
  if (mark.startsWith("`") && tag.includes("`")) return null;
  return { mark, tag, quoted: found[1].includes(">"), after: null };
}

const unquoted = (line: string, fence: Fence): string => (fence.quoted ? line.replace(/^[\s>]+/, "") : line);

function closesFence(line: string, fence: Fence): boolean {
  const text = unquoted(line, fence).trim();
  return text.length >= fence.mark.length && text === fence.mark[0].repeat(text.length);
}

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isFilled = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isOptional = (value: unknown): boolean => value === undefined || typeof value === "string";

function parseFields(source: string): Fields | null {
  try {
    const value: unknown = JSON.parse(source);
    return isFields(value) ? value : null;
  } catch {
    return null;
  }
}

/** 비지 않은 목록의 모든 칸이 읽힐 때만 결과를 낸다. */
function readEach<T>(value: unknown, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const out = value.map(read);
  return out.every((item): item is T => item !== null) ? out : null;
}

function flowPieces(fields: Fields): BodyPiece[] | null {
  const rows = readEach(fields.줄, (row) =>
    readEach(row, (box) => {
      if (!isFields(box) || !isFilled(box.이름) || !isOptional(box.곳)) return null;
      const place = plainText(String(box.곳 ?? ""));
      return place ? `${plainText(box.이름)}(${place})` : plainText(box.이름);
    }),
  );
  if (!rows || !isOptional(fields.설명)) return null;
  return [...rows.flatMap((row) => wordPiece("text", row.join(" → "))), ...wordPiece("text", fields.설명)];
}

function relationPieces(fields: Fields): BodyPiece[] | null {
  const items = readEach(fields.줄, (line) =>
    isFields(line) && isFilled(line.보내는곳) && isFilled(line.무엇) && isFilled(line.받는곳)
      ? `${plainText(line.보내는곳)} → ${plainText(line.받는곳)}: ${plainText(line.무엇)}`
      : null,
  );
  if (!items || !isOptional(fields.설명)) return null;
  return [{ type: "list", ordered: false, items }, ...wordPiece("text", fields.설명)];
}

function pickerPieces(fields: Fields): BodyPiece[] | null {
  const items = readEach(fields.항목, (item) =>
    isFields(item) && isFilled(item.이름) && isFilled(item.내용) ? `${plainText(item.이름)}: ${plainText(item.내용)}` : null,
  );
  return items && [{ type: "list", ordered: false, items }];
}

const DIAGRAMS = new Map([
  ["그림-흐름", flowPieces],
  ["그림-관계", relationPieces],
  ["도구-골라보기", pickerPieces],
]);

function fencePieces(tag: string, inner: string): BodyPiece[] {
  if (tag === PENDING_TAG) return [gap(PENDING_GAP)];
  if (tag === "") return wordPiece("text", inner);
  const fields = parseFields(inner);
  if (tag === "도구-판정" || tag === "도구-계산") return [...wordPiece("heading", fields?.제목), gap(TOOL_GAP)];
  const read = DIAGRAMS.get(tag);
  const body = read && fields && isOptional(fields.제목) ? read(fields) : null;
  return body ? [...wordPiece("heading", fields?.제목), ...body] : [gap(UNREADABLE_GAP)];
}

/** 여는 줄 뒤에서 처음 글이 적힌 줄. */
function firstInside(lines: readonly string[], from: number, fence: Fence): string {
  let next = from + 1;
  while (next < lines.length && unquoted(lines[next], fence).trim() === "") next++;
  return next < lines.length ? unquoted(lines[next], fence).trimStart() : "";
}

/** 설명만 적고 닫은 듯해도(「```확인-대기 참고 ```」) 바로 뒤에 `{` 내용이 이어지면 아직 닫히지 않은 것이다. */
const goesOn = (lines: readonly string[], from: number, fence: Fence): boolean =>
  fence.after === "" && firstInside(lines, from, fence).startsWith("{");

/** 꼬리표만 따로 적은 줄 — 앞에 붙은 인용·목록 표식은 건너뛴다. */
const startsPending = (line: string): boolean => line.normalize("NFC").replace(/^[^\p{L}]+/u, "").startsWith(PENDING_TAG);

/** `from` 줄에서 울타리가 열리면 그 조각들과 마지막 줄 자리. */
function readFence(lines: readonly string[], from: number): { pieces: BodyPiece[]; end: number } | null {
  const fence = openFence(lines[from]);
  if (!fence) return null;
  if (fence.after !== null && !goesOn(lines, from, fence))
    return { pieces: [...fencePieces(fence.tag, ""), ...wordPiece("text", fence.after)], end: from };
  // 꼬리표를 여는 줄 다음 줄에 적은 덩어리도 확인 대기다.
  const tag = fence.tag || (startsPending(firstInside(lines, from, fence)) ? PENDING_TAG : "");
  /** 여는 줄만 버리고 다음 줄부터 보통 글로 읽는다. */
  const skip = { pieces: [], end: from };
  let end = from + 1;
  while (end < lines.length && !closesFence(lines[end], fence)) {
    // 꼬리표 없는 울타리는 안의 글을 그대로 내므로, 확인 대기를 삼키게 두지 않는다.
    if (!tag && pendingFence(lines[end])) return skip;
    end++;
  }
  if (!tag && end === lines.length) return skip;
  const inner = lines.slice(from + 1, end).map((line) => unquoted(line, fence));
  // 더 긴 울타리가 감싼 안쪽 울타리도 꼬리표를 다음 줄에 적을 수 있다. 어디서 끝나는지 믿을 수 없어 덩어리째 가린다.
  return { pieces: fencePieces(!tag && inner.some(startsPending) ? PENDING_TAG : tag, inner.join("\n")), end };
}

// ───────────── 표 ─────────────

const SEPARATOR_CELL = /^\s*:?-{2,}:?\s*$/;

function isSeparator(line: string | undefined): boolean {
  const text = line?.trim() ?? "";
  if (!text.startsWith("|")) return false;
  return text.slice(1, text.endsWith("|") ? -1 : undefined).split("|").every((cell) => SEPARATOR_CELL.test(cell));
}

/** 한 줄을 칸으로 가른다. `\|` 와 `[[가리킬 곳|보일 글]]` 안의 세로줄은 글자고, 링크 주소는 세로줄이 들 수 있어 먼저 버린다. */
function cellsOf(line: string): string[] {
  const linked = dropAddresses(line, true).replace(WIKI_LINK, (link) => link.replace(/\\?\|/g, "\\|"));
  const text = dropAddresses(linked, false).trim();
  const cells: string[] = [];
  let cell = "";
  for (let at = 1; at < text.length; at++) {
    if (text[at] === "\\" && text[at + 1] === "|") {
      cell += "|";
      at++;
    } else if (text[at] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else cell += text[at];
  }
  if (cell) cells.push(cell.trim());
  return cells;
}

/** 칸 수를 머리에 맞춘다. 넘친 칸은 버리지 않고 마지막 칸에 잇는다. */
const fit = (cells: string[], width: number): string[] =>
  cells.length > width
    ? [...cells.slice(0, width - 1), cells.slice(width - 1).join(" | ")]
    : [...cells, ...Array<string>(width - cells.length).fill("")];

/** `from` 줄이 표의 머리면 그 표와 마지막 줄 자리. */
function readTable(lines: readonly string[], from: number): { pieces: BodyPiece[]; end: number } | null {
  if (!lines[from].trim().startsWith("|") || !isSeparator(lines[from + 1])) return null;
  const head = cellsOf(lines[from]);
  if (head.length === 0) return null;
  const rows: string[][] = [];
  let next = from + 2;
  while (next < lines.length && lines[next].trim().startsWith("|") && !isSeparator(lines[next])) {
    // 다음 줄이 구분선이면 이 줄은 다음 표의 머리다. 확인 대기가 붙은 줄은 삼키지 않는다.
    if (isSeparator(lines[next + 1]) || pendingFence(lines[next])) break;
    rows.push(fit(cellsOf(lines[next]).map(plainText), head.length));
    next++;
  }
  const table: BodyPiece = { type: "table", head: head.map(plainText), rows };
  const filled = [table.head, ...rows].some((row) => row.some(Boolean));
  return { pieces: filled ? [table] : [], end: next - 1 };
}

// ───────────── 본문 ─────────────

const QUOTE = /^(?:>\s+|>$)+/;
const NOTE_MARK = /^(?:⚠|‼|❗|💡|📌|📍|✅|※)(?:\uFE0E|\uFE0F)*/u;
const HASHES = /^#{1,6}(?:\s+|$)/;
const BULLET = /^(?:- \[[ xX]\]|[-*•·☐])(?:\s+|$)/;
/** 동그라미 숫자는 뒤에 빈칸이 있어야 표식이다 — 「②임금체불·③산재다발은」은 문장이다. */
const NUMBER = /^(?:\d{1,2}[.)]|[①-⑳])(?:\s+|$)/;
const INDENTED = /^(?:\t|\s{2,})/;

function headingOf(line: string): string | null {
  const hashes = HASHES.exec(line);
  if (hashes) return line.slice(hashes[0].length);
  return line.length > 4 && line.startsWith("**") && line.indexOf("**", 2) === line.length - 2 ? line : null;
}

function listMarker(line: string): { ordered: boolean; rest: string } | null {
  const bullet = BULLET.exec(line);
  const found = bullet ?? NUMBER.exec(line);
  return found && { ordered: !bullet, rest: line.slice(found[0].length) };
}

export function splitBody(body: string): BodyPiece[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const out: BodyPiece[] = [];
  /** 지금 모으는 덩어리와 그 줄들(목록이면 항목들). */
  let kind: "text" | "note" | "list" | null = null;
  let ordered = false;
  let buffer: string[] = [];

  /** 덩어리가 커도 인자 수 한도에 걸리지 않게 하나씩 넣는다. */
  const add = (pieces: readonly BodyPiece[]) => {
    for (const piece of pieces) out.push(piece);
  };
  const flush = () => {
    const texts = buffer.map(plainText).filter(Boolean);
    buffer = [];
    if (!kind || texts.length === 0) return;
    add([kind === "list" ? { type: "list", ordered, items: texts } : { type: kind, text: texts.join("\n") }]);
  };
  const close = () => {
    flush();
    kind = null;
  };

  for (let at = 0; at < lines.length; at++) {
    const fence = readFence(lines, at);
    if (fence) {
      close();
      add(fence.pieces);
      at = fence.end;
      continue;
    }
    const line = lines[at];
    const trimmed = line.trim();
    if (!trimmed) {
      close();
      continue;
    }
    const table = readTable(lines, at);
    const marker = listMarker(trimmed);
    const quoted = QUOTE.test(trimmed);
    // 항목 아래 들여 쓴 줄은 ※ 로 시작해도 그 항목의 글이다.
    if (kind === "list" && !marker && !quoted && !table && INDENTED.test(line) && imageAlt(trimmed) === null) {
      buffer[buffer.length - 1] += ` ${trimmed}`;
      continue;
    }
    if (kind !== "note" && (quoted || NOTE_MARK.test(trimmed))) {
      flush();
      kind = "note";
    }
    const content = kind === "note" ? trimmed.replace(QUOTE, "").replace(NOTE_MARK, "").trim() : trimmed;

    // 그림과 표는 상자 안에 있어도 따로 낸다. 상자는 빈 줄까지 이어진다.
    const alt = imageAlt(content);
    if (alt !== null || table) {
      flush();
      if (table) {
        add(table.pieces);
        at = table.end;
      } else if (alt !== null) add([imageGap(alt)]);
      if (kind !== "note") kind = null;
      continue;
    }
    if (kind === "note") {
      buffer.push(content);
      continue;
    }
    const heading = headingOf(trimmed);
    if (heading !== null) {
      close();
      add(wordPiece("heading", heading));
      continue;
    }
    const next = marker ? "list" : "text";
    if (kind !== next || (marker && marker.ordered !== ordered)) {
      flush();
      kind = next;
      ordered = marker?.ordered ?? false;
    }
    buffer.push(marker ? marker.rest : trimmed);
  }
  flush();
  return out;
}
