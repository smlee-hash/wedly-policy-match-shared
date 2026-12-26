// src/serve/policy-library/read.ts
// 컨설턴트 앱의 「이 정책 자료 열기」 — 정책 하나의 자료실 카드를 읽기만 하게 돌려준다.
//
// 여는 것은 셋을 모두 지킨 카드뿐이다(대표님 결정 12/26).
//   1) 확인이 끝난 카드, 그중 바깥 앱에 여는 다섯 종류
//   2) 본인이 담당하는 고객에게 걸린 정책
//   3) 고객 흔적(상호 · 사람 이름 · 번호 · 메일)이 하나도 없는 카드
// 화면이 아니라 여기서 거른다. 응답에 실린 글은 화면에 안 보여도 받은 것이다.
import { companiesInScope, keysOf, ownKeysOf } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideSource } from "../policy-deadline/guide-types";
import type { DeadlineGetResult } from "../policy-deadline/handler";
import { isOwnRow } from "../policy-deadline/owner-name";
import { BadDeadlineQuery, scopeOf as requestedScopeOf, type RequestedScope } from "../policy-deadline/query";
import { DeadlineReadError, type DeadlineScope } from "../policy-deadline/scope";
import { splitBody, plainText, type BodyPiece } from "./body";
import { CLOSED_DOMAINS, CLOSED_SECTIONS, CLOSED_SOURCES, domainName, OPEN_KINDS, sectionTitle, sourceName, type OpenKind } from "./catalog";
import { domainOfPolicyCategory, domainOfPolicyTitle, pickPolicyCards, productCategory } from "./pick";
import { hasPrivateMark, knownCustomers } from "./private-marks";

const CHUNK = 200;
/** 한 번에 주는 카드 수. 넘으면 `total` 로 모두 몇 장인지 함께 알린다. */
export const LIBRARY_LIMIT = 100;
const CANON = "canon:";
export const LIBRARY_NOT_MINE = "담당하시는 고객사에 걸린 정책이 아니어서 자료를 열 수 없습니다.";

export interface LibraryCardRow {
  id: string;
  domain: string;
  kind: string;
  title: string;
  body: string;
  /** 조건 목록(Json). 글로 풀어 보이지 않고, 조건이 있다는 것만 알린다. */
  conditions: unknown;
  conditionNote: string;
  section: string;
  tags: string[];
  confidence: string;
  sourceType: string;
  sourceRef: string | null;
  sourceQuote: string | null;
  sourceUrl: string;
  taskRef: string | null;
  order: number;
  archivedAt: Date | null;
}

export interface LibraryCardWhere {
  archivedAt: null;
  taskRef: null;
  confidence: "confirmed";
  kind: { in: OpenKind[] };
  domain: { notIn: string[] };
  section: { notIn: string[] };
  sourceType: { notIn: string[] };
}

type Select<Row> = { [Field in keyof Row]: true };
interface NameRow {
  customerKey: string;
  aliases: string[];
  companyName: string;
}

/** 두 앱의 Prisma 가 그대로 들어맞는, 여기서 쓰는 만큼의 DB 모양. */
export interface PolicyLibraryDb {
  consultingCard: {
    findMany(args: { where: LibraryCardWhere; select: Select<LibraryCardRow>; orderBy: { createdAt: "asc" } }): Promise<LibraryCardRow[]>;
  };
  consultingPolicyCardLink: {
    findMany(args: { where: { bucketKey: string }; select: { cardId: true }; orderBy: { createdAt: "asc" } }): Promise<{ cardId: string }[]>;
  };
  policyCanon: {
    findUnique(args: { where: { key: string }; select: { name: true; content: true } }): Promise<{ name: string; content: unknown } | null>;
  };
  policyDeadlineCompany: {
    findMany(args: { select: Select<NameRow & { bizno: string }> }): Promise<(NameRow & { bizno: string })[]>;
  };
  consultingCustomerSignal: { findMany(args: { select: Select<NameRow> }): Promise<NameRow[]> };
}

export interface PolicyLibraryDeps {
  src: { guide: GuideSource };
  db: PolicyLibraryDb;
}

export interface PolicyLibraryCard {
  id: string;
  /** 「지원 자격」「신청 절차」 같은 종류 이름. */
  kindLabel: string;
  title: string;
  sectionTitle: string;
  /** 이 내용이 맞는 회사. 빈 글자면 회사를 가리지 않는다. */
  onlyFor: string;
  body: BodyPiece[];
  source: { name: string; ref: string; quote: string; url: string };
}

export interface PolicyLibraryView {
  title: string;
  /** policy = 이 정책만 다룬 자료, domain = 그런 자료가 없어 같은 분야 자료. */
  scope: "policy" | "domain";
  /** 분야 이름. 분야를 모르면 빈 글자. */
  domainName: string;
  /** 열 수 있는 카드가 모두 몇 장인지. `cards` 는 앞에서부터 `LIBRARY_LIMIT` 장까지다. */
  total: number;
  cards: PolicyLibraryCard[];
}

const fail = (status: number, code: string, message: string): DeadlineGetResult => ({
  status,
  body: { success: false, error: { code, message } },
});

async function inChunks<T>(keys: readonly string[], read: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < keys.length; i += CHUNK) rows.push(...(await read(keys.slice(i, i + CHUNK))));
  return rows;
}

const unique = (keys: readonly string[]): string[] => [...new Set(keys)];

interface FoundPolicy {
  title: string;
  category: string;
}

/**
 * 내 고객에게 걸린 정책이면 그 이름과 분야, 아니면 null.
 * 걸렸다는 것은 판정 · 진행 · 단계 줄 가운데 하나라도 내 고객 것이 있다는 뜻이다. 없는 정책과 남의 정책은 같은 답을 받는다.
 */
async function findMyPolicy(bucketKey: string, companies: readonly GuideCompanyRow[], deps: PolicyLibraryDeps): Promise<FoundPolicy | null> {
  const { guide } = deps.src;
  const own = unique(companies.flatMap(ownKeysOf));
  const all = unique(companies.flatMap(keysOf));
  const [stages, matches, progress] = await Promise.all([
    inChunks(all, (keys) => guide.stages(keys)),
    inChunks(own, (customerKeys) => guide.read.matchKeys({ customerKeys, bucketKeys: [bucketKey] })),
    inChunks(own, (customerKeys) => guide.read.progress({ customerKeys, bucketKeys: [bucketKey] })),
  ]);
  // 원천이 정책 번호로 덜 걸러 와도 남의 정책이 열리지 않게 여기서 한 번 더 본다.
  // 전화번호는 두 업체가 같이 쓸 수 있어, 그 번호를 쓰는 내 고객 가운데 상호까지 맞는 곳이 있어야 내 줄이다.
  const stage = stages.find(
    (row) => row.bucketKey === bucketKey && companies.some((company) => keysOf(company).includes(row.customerKey) && isOwnRow(row, company)),
  );
  const mine = new Set(own);
  const has = (row: { bucketKey: string; customerKey: string }) => row.bucketKey === bucketKey && mine.has(row.customerKey);
  if (!stage && !matches.some(has) && !progress.some(has)) return null;

  if (bucketKey.startsWith(CANON)) {
    const canon = await deps.db.policyCanon.findUnique({
      where: { key: bucketKey.slice(CANON.length) },
      select: { name: true, content: true },
    });
    if (canon) return { title: canon.name, category: productCategory(canon.content) };
  } else {
    const bucket = (await guide.read.buckets([bucketKey])).find((row) => row.bucketKey === bucketKey);
    if (bucket) return { title: bucket.title, category: bucket.category };
  }
  // 묶음에서 빠진 옛 공고는 내 고객의 단계 줄에 적힌 이름으로 찾는다.
  return stage && stage.title.trim() !== "" ? { title: stage.title, category: "" } : null;
}

const KIND_ORDER: ReadonlyMap<string, number> = new Map(OPEN_KINDS.map((kind, index) => [kind.key, index]));
const KIND_LABEL: ReadonlyMap<string, string> = new Map(OPEN_KINDS.map((kind) => [kind.key, kind.label]));

const OPEN_WHERE: LibraryCardWhere = {
  archivedAt: null,
  taskRef: null,
  confidence: "confirmed",
  kind: { in: OPEN_KINDS.map((kind) => kind.key) },
  domain: { notIn: [...CLOSED_DOMAINS] },
  section: { notIn: [...CLOSED_SECTIONS] },
  sourceType: { notIn: [...CLOSED_SOURCES] },
};

const includes = (list: readonly string[], value: string): boolean => list.includes(value);

/** DB 조건과 같은 규칙을 한 번 더 — 조건 줄이 바뀌어도 닫힌 카드가 그대로 나가지 않게 한다. */
const isOpen = (card: LibraryCardRow): boolean =>
  card.archivedAt === null &&
  card.taskRef === null &&
  card.confidence === "confirmed" &&
  KIND_LABEL.has(card.kind) &&
  !includes(CLOSED_DOMAINS, card.domain) &&
  !includes(CLOSED_SECTIONS, card.section) &&
  !includes(CLOSED_SOURCES, card.sourceType);

const CARD_SELECT: Select<LibraryCardRow> = {
  id: true,
  domain: true,
  kind: true,
  title: true,
  body: true,
  conditions: true,
  conditionNote: true,
  section: true,
  tags: true,
  confidence: true,
  sourceType: true,
  sourceRef: true,
  sourceQuote: true,
  sourceUrl: true,
  taskRef: true,
  order: true,
  archivedAt: true,
};
const NAME_SELECT: Select<NameRow> = { customerKey: true, aliases: true, companyName: true };

const ESCAPED = /(?:%[0-9a-f]{2})+/gi;
/** 옛 기관 사이트는 주소의 한글을 EUC-KR 로 적는다. */
const ADDRESS_LETTERS = [new TextDecoder("utf-8"), new TextDecoder("euc-kr")];

const unescaped = (text: string, letters: TextDecoder): string =>
  text.replace(ESCAPED, (part) => letters.decode(Uint8Array.from(part.slice(1).split("%"), (hex) => Number.parseInt(hex, 16))));

/** 글에 `%` 로 적힌 이름이 있으면 풀어 읽은 것까지. 주소를 다른 주소에 넣으면 두 번 감싸이므로 두 번 푼다. */
function readings(text: string): string[] {
  const once = [...new Set([text, ...ADDRESS_LETTERS.map((letters) => unescaped(text, letters))])];
  return once.length === 1 ? once : [...new Set([...once, ...once.flatMap((read) => ADDRESS_LETTERS.map((letters) => unescaped(read, letters)))])];
}

/** 화면이 걷지 않는 표식(홑 별표 · 밑줄 · 태그)까지 뗀 글. 표식이 끼어도 사람 눈에는 이름과 번호가 읽힌다. */
const bare = (text: string): string => text.replace(/<[^<>]*>/g, "").replace(/&nbsp;/gi, " ").replace(/[*_~`]/g, "");

function wordsOf(piece: BodyPiece): string[] {
  if (piece.type === "list") return piece.items;
  return piece.type === "table" ? [...piece.head, ...piece.rows.flat()] : [piece.text];
}

/** 응답에 나가는 글 가운데 카드에 적힌 것. 우리가 붙인 구분 값(`type`)과 이름표는 고객 이름으로 읽지 않는다. */
const shownWords = ({ title, sectionTitle, onlyFor, body, source }: PolicyLibraryCard): string[] =>
  [title, sectionTitle, onlyFor, ...body.flatMap(wordsOf), source.ref, source.quote, source.url];

/** 열 수 있는 카드와, 고객 흔적이 없는지 보는 자. 고객 이름을 못 읽으면 던진다 — 거르지 못한 카드를 내보내지 않는다. */
async function openCards(db: PolicyLibraryDb): Promise<{ cards: LibraryCardRow[]; isClean: (card: LibraryCardRow) => boolean }> {
  const [cards, companies, signals] = await Promise.all([
    db.consultingCard.findMany({ where: OPEN_WHERE, select: CARD_SELECT, orderBy: { createdAt: "asc" } }),
    db.policyDeadlineCompany.findMany({ select: { ...NAME_SELECT, bizno: true } }),
    db.consultingCustomerSignal.findMany({ select: NAME_SELECT }),
  ]);
  const known = knownCustomers([
    ...companies.map((row) => ({ companyName: row.companyName, keys: [row.customerKey, ...row.aliases, row.bizno] })),
    ...signals.map((row) => ({ companyName: row.companyName, keys: [row.customerKey, ...row.aliases] })),
  ]);
  // 적힌 글과 내보낼 글을 모두 본다. 적힌 글만 보면 표식이 낀 이름(「**김민수** 대표」)이 표식을 걷은 뒤에 드러난다.
  const isClean = (card: LibraryCardRow) => {
    const texts = [
      card.title,
      card.body,
      card.conditionNote,
      sectionTitle(card.section),
      card.sourceRef ?? "",
      card.sourceQuote ?? "",
      card.sourceUrl,
      ...card.tags,
      JSON.stringify(card.conditions ?? ""),
      ...shownWords(toView(card)),
    ].flatMap(readings);
    return !hasPrivateMark([...new Set([...texts, ...texts.map(bare)])], known);
  };
  return { cards: cards.filter(isOpen), isClean };
}

const hasConditions = (conditions: unknown): boolean =>
  Array.isArray(conditions) ? conditions.length > 0 : typeof conditions === "object" && conditions !== null && Object.keys(conditions).length > 0;

/** 조건이 있는데 설명이 없으면 그렇다고 적는다 — 비워 두면 모든 회사에 맞는 내용으로 읽힌다. */
const onlyForOf = (card: LibraryCardRow): string =>
  plainText(card.conditionNote) || (hasConditions(card.conditions) ? "조건에 맞는 회사에만 해당합니다." : "");

function toView(card: LibraryCardRow): PolicyLibraryCard {
  return {
    id: card.id,
    kindLabel: KIND_LABEL.get(card.kind) ?? "",
    title: plainText(card.title),
    sectionTitle: card.section === "" ? "" : plainText(sectionTitle(card.section)),
    onlyFor: onlyForOf(card),
    body: splitBody(card.body),
    source: {
      name: sourceName(card.sourceType),
      ref: plainText(card.sourceRef ?? ""),
      quote: plainText(card.sourceQuote ?? ""),
      url: /^https?:\/\//i.test(card.sourceUrl) ? card.sourceUrl : "",
    },
  };
}

const NOTHING: PolicyLibraryView = { title: "", scope: "policy", domainName: "", total: 0, cards: [] };

/** 정책 하나의 자료. 담당 고객이 0곳이면 빈 자료(카드를 읽지 않는다), 내 고객에게 걸린 정책이 아니면 null. */
export async function readPolicyLibrary(bucketKey: string, scope: DeadlineScope, deps: PolicyLibraryDeps): Promise<PolicyLibraryView | null> {
  const companies = await companiesInScope(scope, deps.src.guide);
  if (companies.length === 0) return NOTHING;
  const policy = await findMyPolicy(bucketKey, companies, deps);
  if (!policy) return null;

  const [{ cards, isClean }, links] = await Promise.all([
    openCards(deps.db),
    deps.db.consultingPolicyCardLink.findMany({ where: { bucketKey }, select: { cardId: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const picked = new Set(pickPolicyCards(cards, policy.title, links.map((link) => link.cardId)));
  const domain = domainOfPolicyTitle(policy.title) ?? domainOfPolicyCategory(policy.category);
  // 흔적은 고른 카드에서만 본다. 이 정책의 카드가 모두 빠지면 같은 분야 자료로 넘어간다.
  const own = cards.filter((card) => picked.has(card.id) && isClean(card));
  const chosen = own.length > 0 ? own : cards.filter((card) => card.domain === domain && isClean(card));
  const rank = (card: LibraryCardRow) => KIND_ORDER.get(card.kind) ?? KIND_ORDER.size;
  const ordered = chosen.sort((a, b) => rank(a) - rank(b) || a.order - b.order);
  return {
    title: policy.title,
    scope: own.length > 0 ? "policy" : "domain",
    domainName: domain === null ? "" : domainName(domain),
    total: ordered.length,
    cards: ordered.slice(0, LIBRARY_LIMIT).map(toView),
  };
}

function bucketOf(raw: string | null): string {
  const bucketKey = raw?.trim() ?? "";
  if (bucketKey === "" || bucketKey.length > 300) throw new BadDeadlineQuery("정책을 골라 주세요.");
  return bucketKey;
}

/** `GET ?bucket=<정책 번호>` */
export async function handlePolicyLibraryGet(
  params: URLSearchParams,
  scopeOf: (requested: RequestedScope) => DeadlineScope | Promise<DeadlineScope>,
  deps: PolicyLibraryDeps,
): Promise<DeadlineGetResult> {
  try {
    const bucketKey = bucketOf(params.get("bucket"));
    const scope = await scopeOf(requestedScopeOf(params.get("scope")));
    const view = await readPolicyLibrary(bucketKey, scope, deps);
    return view ? { status: 200, body: { success: true, data: view } } : fail(404, "NOT_FOUND", LIBRARY_NOT_MINE);
  } catch (error) {
    if (error instanceof BadDeadlineQuery) return fail(400, "BAD_REQUEST", error.message);
    if (error instanceof DeadlineReadError) return fail(error.status, error.code, error.message);
    console.error("[policy-library] 정책 자료 읽기 실패", error instanceof Error ? error.name : "unknown");
    return fail(500, "INTERNAL", "정책 자료를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}
