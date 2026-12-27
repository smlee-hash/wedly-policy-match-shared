// src/serve/policy-library/private-marks.ts
// 자료 카드에 고객 흔적(상호 · 사람 이름 · 번호 · 메일)이 있는지 본다. 하나라도 있으면 그 카드는 열지 않는다.
//
// 가려서 보이지 않고 통째로 뺀다 — 이름만 가린 사례는 앞뒤 글로 누구인지 알 수 있다.
// 금액과 기관 대표 전화는 자료의 내용이라 세지 않는다.
import { normalizeOwnerName } from "../policy-deadline/owner-name";
import { lettersOnly } from "./catalog";
import { isGeneralName } from "./pick";

export interface CustomerNameRow {
  companyName: string;
  /** 고객 열쇠와 별칭(`p:` 전화번호 · `b:` 사업자번호)이나 번호 그대로. 숫자만 견준다. */
  keys: readonly string[];
}

export interface KnownCustomers {
  names: ReadonlySet<string>;
  /** 이름 앞 두 글자 → 그 글자로 시작하는 이름들의 길이. 글마다 모든 이름을 훑지 않고 이 길이로만 잘라 견준다. */
  lengths: ReadonlyMap<string, readonly number[]>;
  numbers: ReadonlySet<string>;
}

/** 상호 칸에 자리만 채운 말. */
const PLACEHOLDER =
  /^(?:고객사?|업체명?|상호명?|회사명?|기업명?|법인명?|사업자|개인사업자|개인|대표자?|미정|없음|미상|미확인|확인중|테스트\d*|시험\d*|샘플\d*|예시\d*|임시\d*)$/;

/** 회사 표시(㈜ · 주식회사 …). 고객 목록의 상호와 자료 글에서 같은 규칙으로 뗀다 — 한쪽만 떼면 같은 회사를 못 알아본다. */
const CORP_MARK =
  /㈜|㈔|[(（]\s*(?:주|유|사|재)\s*[)）]|주식회사|유한책임회사|유한회사|합자회사|합명회사|사단법인|재단법인|농업회사법인|어업회사법인|영농조합법인|영어조합법인|농업법인/g;
/** 상호 뒤 괄호에 적은 덧말 — 「한빛산업(본점)」. */
const SIDE_NOTE = /[(（[［][^()（）[\]［］]*[)）\]］]/g;

const headOf = (name: string): string => Array.from(name).slice(0, 2).join("");

/** ① · ⑴ · Ⅰ 같은 번호 글자. 이름에 붙여 읽지 않는다 — 글과 상호 양쪽에서 뗀다. */
const SIGN_NUMBER = /[\p{No}\p{Nl}]/gu;

/** 상호 칸의 글을 글에서 찾을 이름으로. 괄호 덧말을 뗀 이름과 떼지 않은 이름을 모두 찾는다. */
function namesOf(companyName: string): string[] {
  const bare = companyName.normalize("NFC").replace(CORP_MARK, " ").replace(SIGN_NUMBER, " ");
  return [bare.replace(SIDE_NOTE, " "), bare].map((name) => lettersOnly(normalizeOwnerName(name)));
}

export function knownCustomers(rows: readonly CustomerNameRow[]): KnownCustomers {
  const names = new Set<string>();
  const lengths = new Map<string, Set<number>>();
  const numbers = new Set<string>();
  for (const row of rows) {
    for (const name of namesOf(row.companyName)) {
      if (Array.from(name).length < 2 || PLACEHOLDER.test(name) || isGeneralName(name)) continue;
      const head = headOf(name);
      names.add(name);
      lengths.set(head, (lengths.get(head) ?? new Set()).add(name.length));
    }
    for (const key of row.keys) {
      const digits = key.replace(/\D/g, "");
      if (digits.length < 9) continue;
      numbers.add(digits);
      // 표에 숫자로 적으면 앞 0 이 빠지고, 나라 번호(82)를 붙일 때도 뺀다.
      if (/^0\d{9}/.test(digits)) numbers.add(digits.slice(1));
    }
  }
  return { names, lengths: new Map([...lengths].map(([head, list]) => [head, [...list]])), numbers };
}

/** 회사 표시를 한 글자로 바꿔, 이름 앞뒤에 붙었는지 볼 수 있게 한다. */
const CORP = "\ue000";
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;

/** 특수 덩어리(JSON)의 줄바꿈 · 글자 번호 표시를 푼다. 풀지 않으면 그 뒤 이름의 첫 글자를 놓친다. */
const unescape = (text: string): string =>
  text
    .replace(/\\+u([0-9a-fA-F]{4})/g, (_all, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\+[nr]/g, "\n")
    .replace(/\\+[tbf"/]/g, " ");

const DASH = /[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g;
/** 전각 숫자만 바꾼다. 글자를 통째로 풀면(NFKC) ① 이 1 이 되어 번호 앞뒤에 붙는다. */
const WIDE_DIGIT = /[\uff10-\uff19]/g;

const readable = (text: string): string =>
  unescape(text)
    .normalize("NFC")
    .replace(INVISIBLE, "")
    .replace(DASH, "-")
    .replace(WIDE_DIGIT, (digit) => String(digit.charCodeAt(0) - 0xff10));

interface Word {
  text: string;
  /** 앞 · 뒤에 회사 표시가 붙었나. */
  corpBefore: boolean;
  corpAfter: boolean;
}

/** 낱말 하나 · 회사 표시 · 끊는 부호. 한글 바로 앞의 숫자는 따로 가른다 — 「1한빛정밀공업」의 번호가 이름에 붙지 않게. */
const WORD = /\p{Nd}+(?=[가-힣])|[\p{L}\p{Nd}]+|\ue000|[\n.,:;/·!?|]/gu;

function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  let corp = false;
  /** 앞 낱말과 문장 부호 · 줄바꿈으로 끊겼나. 끊긴 너머의 회사 표시는 이 이름의 것이 아니다(「주식회사, 우리 법인」). */
  let cut = false;
  for (const [part] of text.toLowerCase().replace(CORP_MARK, CORP).matchAll(WORD)) {
    if (part === CORP) {
      if (words.length > 0 && !cut) words[words.length - 1].corpAfter = true;
      corp = true;
    } else if (/^[\p{L}\p{Nd}]/u.test(part)) {
      words.push({ text: part, corpBefore: corp, corpAfter: false });
      corp = false;
      cut = false;
    } else {
      corp = false;
      cut = true;
    }
  }
  return words;
}

/**
 * 이름 뒤에 붙어도 이름으로 보는 말 — 부르는 말 하나와 조사 셋까지(「누리솔측에서는」).
 * 이 밖의 글자가 이어지면 다른 낱말이다(「누리솔루션」).
 */
const TAIL =
  /^(?:측|사|대표님?|사장님?|이사님?|님|건|사례|담당자?|직원|고객)?(?:은|는|이|가|을|를|의|에게서|에게|에서|에|께서|께|한테서|한테|와|과|이랑|랑|하고|도|만|으로서|로서|으로써|로써|으로|로|부터|까지|처럼|보다|마다|이나|나|이라는|라는|이라고|라고|이라|라|입니다|이며|인데|이고){0,3}$/;
const PERSON_TAIL = /^(?:대표|사장|님)/;
const LATIN_ONLY = /^[a-z0-9]+$/;

function hasCustomerName(text: string, { names, lengths }: KnownCustomers): boolean {
  if (names.size === 0) return false;
  const words = wordsOf(text);
  const joined = words.map((word) => word.text).join("");
  /** 글자 자리 → 낱말 차례. 이름이 끝난 자리가 어느 낱말인지 찾는 데 쓴다. */
  const starts: number[] = [];
  let at = 0;
  for (const word of words) {
    starts.push(at);
    at += word.text.length;
  }
  return words.some((word, index) =>
    (lengths.get(headOf(joined.slice(starts[index], starts[index] + 4))) ?? []).some((size) => {
      const start = starts[index];
      const end = start + size;
      const name = joined.slice(start, end);
      if (!names.has(name)) return false;
      let last = index;
      while (last + 1 < words.length && starts[last + 1] < end) last++;
      const rest = joined.slice(end, starts[last] + words[last].text.length);
      const length = Array.from(name).length;
      const latin = LATIN_ONLY.test(name);
      if (length >= 4) return !latin || rest === "" || !/^[a-z0-9]/.test(rest);
      if ((word.corpBefore && TAIL.test(rest)) || (words[last].corpAfter && rest === "")) return true;
      const next = rest === "" ? (words[last + 1]?.text ?? "") : rest;
      if (PERSON_TAIL.test(next)) return true;
      // 두 글자와 영문 세 글자는 흔한 말 · 약자와 섞여 회사 표시나 「대표」가 있을 때만 이름으로 본다.
      return length === 3 && !latin && TAIL.test(rest);
    }),
  );
}

/** 휴대전화 꼴. 앞 0 은 나라 번호(82)를 붙였을 때만 빠질 수 있다 — 늘 빼 주면 금액 1000000000 이 걸린다. */
const MOBILE = /(?<!\d)(?:\+?82[\s.\-)]*(?:\(?0\)?\s*)?|0)1[016789][\s.\-)]*\d{3,4}[\s.-]*\d{4}(?!\d)/;
const BIZ_NUMBER = /(?<!\d)\d{3}\s?-\s?\d{2}\s?-\s?\d{5}(?!\d)/;
/** 주민번호 · 법인등록번호. */
const ID_NUMBER = /(?<!\d)\d{6}\s?-\s?\d{7}(?!\d)/;
/** 띄어쓰기 · 점 · 줄표로만 이어진 숫자들 — 이어 붙여 우리 고객 번호와 견준다. */
const NUMBER_CHAIN = /\d+(?:[\s.\-()]{1,3}\d+)*/g;
const NUMBER_MAX = 13;
const EMAIL = /[\w.%+-]+@([\w-]+(?:\.[\w-]+)+)/g;
const PUBLIC_HOST = /\.(?:go|or|re)\.kr$/i;

function hasCustomerNumber(text: string, numbers: ReadonlySet<string>): boolean {
  if (MOBILE.test(text) || BIZ_NUMBER.test(text) || ID_NUMBER.test(text)) return true;
  // 번호 둘이 나란히 있으면 한 줄로 이어지므로, 묶음마다 거기서 시작하는 번호를 모두 견준다.
  return [...text.matchAll(NUMBER_CHAIN)].some(([chain]) => {
    const parts = chain.match(/\d+/g) ?? [];
    return parts.some((_part, index) => {
      let digits = "";
      for (let at = index; at < parts.length; at++) {
        digits += parts[at];
        if (digits.length > NUMBER_MAX) return false;
        if (numbers.has(digits) || (digits.startsWith("82") && numbers.has(digits.slice(2)))) return true;
      }
      return false;
    });
  });
}

const hasPersonalEmail = (text: string): boolean => [...text.matchAll(EMAIL)].some(([, host]) => !PUBLIC_HOST.test(host));

/** 「김민수 대표」처럼 성씨로 시작하는 세 글자와 대표 · 사장. 업무에 쓰는 말은 뺀다. */
const PERSON =
  /(?<![가-힣])([김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주우구민류나진지엄채원천방공현함변염여추도소석선설마길][가-힣]{2})\s*(?:대표|사장)(?!자|[가-힣]*(?:번호|전화|메일))/g;
const NOT_PERSON = /^(?:고객사|신청자|신청인|신청사|주관사|주최사|수행사|참여사|공급사|공동의|소유자|전문가|조합원|이용자|사업자|사업체|선정자|지원자|원청사|하청사|하도급|도급사|채권자|채무자|주주의|이전의|이후의|현재의|새로운|여러명|전체의|각각의)$/;

const hasPersonName = (text: string): boolean => [...text.matchAll(PERSON)].some(([, name]) => !NOT_PERSON.test(name));

/** 글 가운데 하나라도 고객 흔적이 있으면 true. */
export function hasPrivateMark(texts: readonly string[], known: KnownCustomers): boolean {
  return texts.some((raw) => {
    if (raw === "") return false;
    const text = readable(raw);
    return (
      hasCustomerNumber(text, known.numbers) || hasPersonalEmail(text) || hasPersonName(text) || hasCustomerName(text, known)
    );
  });
}
