// src/serve/policy-library/pick.ts
// 「이 정책 자료 열기」가 자료실에서 어떤 카드를 여는지 정한다 — ERP 와 컨설턴트 앱이 같이 쓰는 순수 계산이다.
//
// 차례는 하나다: 사람이 이어 둔 카드 → 사업 이름 전체가 제목·장·꼬리표에 든 카드 → 없으면 같은 분야.
// 이름의 일부만 맞는 카드는 세지 않는다. 「그 정책 자료」라며 다른 사업의 절차를 보이는 쪽이 더 나쁘다.
import { WEDLY_CATEGORIES } from "../../engine/wedly-category";
import { LIBRARY_DOMAINS, lettersOnly, sectionTitle } from "./catalog";

export type LibraryCard = { id: string; title: string; section: string; tags: readonly string[] };

/** 정책으로 자료를 열 때 서버가 함께 주는 값. `policy` 는 `cardIds` 만, `domain` 은 그 분야 자료를 보인다. */
export type PolicyLibrary = {
  title: string;
  scope: "policy" | "domain";
  domain: string | null;
  cardIds: string[];
};

const YEAR = /(?:20\d{2}|['’‘]\d{2})\s*(?:년도|년)?/g;
/** 몇 번째 모집인지 — 해마다·차수마다 바뀌고 사업은 그대로다. 낱말이 통째로 이것일 때만 뺀다(「2차전지」는 이름이다). */
const ROUND_WORD = /^(?:제?\d+차|상반기|하반기|상하반기)$/;

/** 괄호는 낱말을 가르는 자리다 — `사업(수정)` 은 「사업」「수정」 두 낱말이다. */
const BRACKETS = /[()（）[\]【】<>〈〉《》「」『』〔〕]/g;
/** 맨 앞의 괄호 꼬리표 하나. */
const LEADING_TAG = /^\s*[([（【<〈〔]([^()[\]（）【】<>〈〉〔〕]*)[)\]）】>〉〕]/;
const REGION =
  /^(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청|충북|충남|전라|전북|전남|경상|경북|경남|제주|수도권|비수도권|전국)(?:특별자치시|특별자치도|특별시|광역시|남도|북도|도|시)?$/;
/** 시·군·구 — `수원시` `양평군` `중구`. */
const LOCAL = /^(?:[가-힣]{2,3}[시군구]|[중동서남북]구)$/;
const ORGANIZATION =
  /^(?:[가-힣]{2,}[부청]|[가-힣a-z]+(?:진흥원|연구원|평가원|정보원|기술원|개발원|공단|공사|재단|협회|진흥회|상공회의소|테크노파크|센터)|중진공|소진공|신보|기보|창진원|콘진원|코트라|kotra)$/;

/**
 * 공고 제목에 붙는 말. 낱말 끝에 붙어 있어도(`변경공고`·`시행계획공고`) 뗀다.
 * 「시행계획」은 따로 적지 않는다 — 「시행」+「계획」과 겹치면 긴 제목에서 되짚기가 끝없이 늘어난다.
 * 「통합」은 뒤에 공고 말이 붙어 있을 때만 뗀다(「통합모집공고」). 「통합공고」를 한 낱말로 또 적으면 같은 까닭으로 느려진다.
 */
const NOTICE_TAIL =
  /(?:통합(?=모집|공고|공모)|공고문|재공고|공고|모집|공모|안내|시행|계획|참여기업|참가기업|수요기업|선정|추가|수정|변경|연장|접수|신청)+$/;

/** 이것들만으로 된 이름(「지원사업」「운전자금」)은 어느 사업인지 말해 주지 않아 다른 사업 카드를 모두 잡는다. 「중소기업」은 「중소」+「기업」이라 따로 적지 않는다. */
const GENERAL_ONLY =
  /^(?:소상공인|중소|우수|기업|지원|사업|자금|운전|시설|특례|보증|창업|융자|대출|정책|산업|특별|일반|프로그램|및)+$/;

/**
 * 여러 기관이 저마다 쓰는 자금·지원금 이름. 카드가 어느 기관 것인지 말해 주지 않으므로 이 이름만으로는 카드를 고르지 않는다.
 * 앞에 그 사업만의 말이 붙으면(「일반경영안정자금」「수출바우처」「예비창업패키지」) 이름으로 본다.
 */
const SHARED_NAME =
  /^(?:(?:소상공인|중소|기업|우수)*(?:경영안정|육성)자금|바우처|창업패키지|(?:고용)?(?:지원금|보조금|장려금))(?:지원|사업|프로그램)*$/;

/** 이보다 짧으면 사업 이름으로 보지 않는다 — 두세 글자는 아무 카드에나 든다. */
const MIN_LETTERS = 4;

/** 분야 이름은 사업 이름이 아니다. 이 이름으로 찾으면 그 분야 카드가 모두 「그 정책 자료」가 된다. */
const FIELD_NAMES: ReadonlySet<string> = new Set(
  [...WEDLY_CATEGORIES, ...LIBRARY_DOMAINS.map((d) => d.label)].map(lettersOnly),
);

function isTagWord(word: string): boolean {
  return (
    REGION.test(word) ||
    LOCAL.test(word) ||
    ORGANIZATION.test(word) ||
    ROUND_WORD.test(word) ||
    word.replace(NOTICE_TAIL, "") === ""
  );
}

/** 앞 괄호는 지역·기관 이름(또는 공고 말)일 때만 뗀다 — 「(예비)창업패키지」의 「예비」는 이름이다. */
function splitLeadingTags(title: string): { tags: string; name: string } {
  let rest = title;
  for (let tag = LEADING_TAG.exec(rest); tag; tag = LEADING_TAG.exec(rest)) {
    if (!tag[1].split(/[\s·ㆍ・,/]+/).map(lettersOnly).filter(Boolean).every(isTagWord)) break;
    rest = rest.slice(tag[0].length);
  }
  return { tags: title.slice(0, title.length - rest.length), name: rest };
}

const LONG_PROVINCE: Readonly<Record<string, string>> = { 충청북: "충북", 충청남: "충남", 전라북: "전북", 전라남: "전남", 경상북: "경북", 경상남: "경남" };

/** 글에 낱말로 적힌 시·도. 전국·수도권과 어느 쪽인지 모르는 「경상」「전라」「충청」은 세지 않는다. */
function provincesIn(text: string): string[] {
  return text
    .split(/[^\p{L}\p{N}]+/u)
    .map(lettersOnly)
    .filter((word) => REGION.test(word) && !/^(?:전국|수도권|비수도권|(?:충청|전라|경상)도?)$/.test(word))
    .map((word) => LONG_PROVINCE[word.slice(0, 3)] ?? word.slice(0, 2));
}

/** 끝에서부터 공고 말을 뗀다. 「통합」은 뒤의 공고 말을 뗀 때만 함께 뗀다. */
function dropNoticeTail(words: string[]): void {
  let dropped = false;
  while (words.length > 0) {
    const last = words[words.length - 1];
    const rest = last.replace(NOTICE_TAIL, "");
    if (rest === "" || ROUND_WORD.test(rest) || (dropped && rest === "통합")) {
      words.pop();
      dropped = true;
      continue;
    }
    words[words.length - 1] = rest;
    return;
  }
}

/** 제목을 앞 꼬리표와 이름으로 가른다. 해를 빼고, 띄어 쓴 「제 2 차」는 한 낱말로 붙인 뒤에 본다(「2 차전지」의 「차전지」는 그대로 둔다). */
function splitTitle(title: string): { tags: string; name: string } {
  return splitLeadingTags(title.replace(YEAR, " ").replace(/제\s+(?=\d)/g, "제").replace(/(\d)\s+차(?![가-힣])/g, "$1차"));
}

/** 제목에서 해·차수·꼬리표·공고 말을 걷어낸 글자. */
function coreLetters(title: string): string {
  const words = splitTitle(title)
    .name.replace(BRACKETS, " ")
    .split(/\s+/)
    .map(lettersOnly)
    .filter((word) => word !== "" && !ROUND_WORD.test(word));
  dropNoticeTail(words);
  return words.join("");
}

/** 분야 이름이거나 사업 이름에 흔히 쓰는 말만으로 된 이름인가. `lettersOnly` 로 정리한 이름을 넣는다. */
export const isGeneralName = (name: string): boolean => FIELD_NAMES.has(name) || GENERAL_ONLY.test(name);

/** 공고 제목에서 사업 이름만 남긴 글자. 사업 이름이라 부를 것이 안 남으면 null. */
export function policyNameLetters(title: string): string | null {
  const name = coreLetters(title);
  if (Array.from(name).length < MIN_LETTERS || isGeneralName(name) || SHARED_NAME.test(name)) return null;
  return name;
}

const DOMAIN_OF_NAME: ReadonlyMap<string, string> = new Map(
  LIBRARY_DOMAINS.map((d) => [lettersOnly(d.label), d.key]),
);

/** 제목이 자료실 분야 이름이면(「S-OJT 모집 공고」) 그 분야. 아니면 null. */
export function domainOfPolicyTitle(title: string): string | null {
  return DOMAIN_OF_NAME.get(coreLetters(title)) ?? null;
}

/** 글에 이름이 낱말 첫머리부터 들어 있나. 이름의 띄어쓰기는 글마다 달라 따지지 않는다. */
function hasName(text: string, name: string): boolean {
  const words = text
    .replace(YEAR, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .map(lettersOnly);
  const letters = words.join("");
  let start = 0;
  return words.some((word) => {
    const at = start;
    start += word.length;
    return letters.startsWith(name, at);
  });
}

/** 이 정책의 카드 번호 — 이어 둔 것 먼저, 그다음 사업 이름 전체가 든 것. 없으면 빈 목록. */
export function pickPolicyCards(
  cards: readonly LibraryCard[],
  policyTitle: string,
  linkedIds: readonly string[],
): string[] {
  const shown = new Set(cards.map((card) => card.id));
  const name = policyNameLetters(policyTitle);
  const provinces = new Set(provincesIn(splitTitle(policyTitle).tags));
  const named = cards.filter((card) => {
    const texts = [card.title, sectionTitle(card.section), ...card.tags];
    if (name === null || !texts.some((text) => hasName(text, name))) return false;
    // 이름이 같아도 다른 시·도의 사업이면 자격과 절차가 다르다. 시·도를 안 적은 카드는 남긴다.
    const written = provinces.size > 0 ? texts.flatMap(provincesIn) : [];
    return written.length === 0 || written.some((province) => provinces.has(province));
  });
  return [...new Set([...linkedIds.filter((id) => shown.has(id)), ...named.map((card) => card.id)])];
}

const DOMAIN_OF_CATEGORY: Readonly<Record<string, string>> = {
  정책자금: "policy-fund",
  채무조정: "policy-fund",
  인증제도: "cert",
  "고용·인력": "hr",
  "R&D·기술": "patent",
  무상지원금: "voucher",
  수출: "voucher",
};

/** 정책 분야에 맞는 자료실 분야. 맞는 곳이 없으면 null — 아무 분야나 고르지 않는다. */
export function domainOfPolicyCategory(category: string): string | null {
  return Object.hasOwn(DOMAIN_OF_CATEGORY, category) ? DOMAIN_OF_CATEGORY[category] : null;
}

const CATEGORY_OF_KIND: Readonly<Record<string, string>> = {
  loan: "정책자금",
  guarantee: "정책자금",
  card: "정책자금",
  grant: "무상지원금",
  cert: "인증제도",
};

/** 상품 표에는 분야가 없고 종류만 있다. 종류를 못 읽으면 빈칸 — 짐작하지 않는다. */
export function productCategory(content: unknown): string {
  const kind = content && typeof content === "object" ? (content as { kind?: unknown }).kind : null;
  return typeof kind === "string" && Object.hasOwn(CATEGORY_OF_KIND, kind) ? CATEGORY_OF_KIND[kind] : "";
}
