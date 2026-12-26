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

const headOf = (name: string): string => Array.from(name).slice(0, 2).join("");

export function knownCustomers(rows: readonly CustomerNameRow[]): KnownCustomers {
  const names = new Set<string>();
  const lengths = new Map<string, Set<number>>();
  const numbers = new Set<string>();
  for (const row of rows) {
    const name = lettersOnly(normalizeOwnerName(row.companyName.normalize("NFC")));
    if (Array.from(name).length >= 2 && !PLACEHOLDER.test(name) && !isGeneralName(name)) {
      const head = headOf(name);
      names.add(name);
      lengths.set(head, (lengths.get(head) ?? new Set()).add(name.length));
    }
    for (const key of row.keys) {
      const digits = key.replace(/\D/g, "");
      if (digits.length >= 9) numbers.add(digits);
    }
  }
  return { names, lengths: new Map([...lengths].map(([head, list]) => [head, [...list]])), numbers };
}

/** 회사 표시(㈜ · 주식회사 …)를 한 글자로 바꿔, 이름 앞뒤에 붙었는지 볼 수 있게 한다. */
const CORP = "\ue000";
const CORP_MARK = /㈜|㈔|[(（]\s*(?:주|유|사|재)\s*[)）]|주식회사|유한책임회사|유한회사|농업회사법인|영농조합법인/g;
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;

/** 특수 덩어리(JSON)의 줄바꿈 · 글자 번호 표시를 푼다. 풀지 않으면 그 뒤 이름의 첫 글자를 놓친다. */
const unescape = (text: string): string =>
  text
    .replace(/\\u([0-9a-fA-F]{4})/g, (_all, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[nrtbf"/\\]/g, " ");

const readable = (text: string): string => unescape(text).normalize("NFC").replace(INVISIBLE, "");

interface Word {
  text: string;
  /** 앞 · 뒤에 회사 표시가 붙었나. */
  corpBefore: boolean;
  corpAfter: boolean;
}

function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  let corp = false;
  for (const [part] of text.toLowerCase().replace(CORP_MARK, CORP).matchAll(/[\p{L}\p{N}]+|\ue000/gu)) {
    if (part === CORP) {
      if (words.length > 0) words[words.length - 1].corpAfter = true;
      corp = true;
      continue;
    }
    words.push({ text: part, corpBefore: corp, corpAfter: false });
    corp = false;
  }
  return words;
}

/** 세 글자 이름 뒤에 붙어도 이름으로 보는 말. 이 밖의 글자가 이어지면 다른 낱말이다(「누리솔루션」). */
const TAIL = /^(?:은|는|이|가|을|를|의|에|에서|에게|와|과|도|만|로|으로|부터|까지|처럼|보다|이나|나|라|이라|입니다|이며|인데|측|사|대표|대표님|사장|사장님|님|건|사례|담당자?)$/;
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
      if (word.corpBefore || (words[last].corpAfter && rest === "")) return true;
      const next = rest === "" ? (words[last + 1]?.text ?? "") : rest;
      if (PERSON_TAIL.test(next)) return true;
      // 두 글자와 영문 세 글자는 흔한 말 · 약자와 섞여 회사 표시나 「대표」가 있을 때만 이름으로 본다.
      return length === 3 && !latin && (rest === "" || TAIL.test(rest));
    }),
  );
}

const MOBILE = /(?<!\d)(?:\+?82[\s.\-)]*)?0?1[016789][\s.\-)]*\d{3,4}[\s.-]*\d{4}(?!\d)/;
const BIZ_NUMBER = /(?<!\d)\d{3}\s?-\s?\d{2}\s?-\s?\d{5}(?!\d)/;
/** 주민번호 · 법인등록번호. */
const ID_NUMBER = /(?<!\d)\d{6}\s?-\s?\d{7}(?!\d)/;
/** 전화번호 · 사업자번호일 수 있는 숫자 묶음 — 우리 고객 번호와 견준다. */
const NUMBER_RUN = /(?<!\d)\d(?:[\s.\-)]{0,2}\d){8,12}(?!\d)/g;
const EMAIL = /[\w.%+-]+@([\w-]+(?:\.[\w-]+)+)/g;
const PUBLIC_HOST = /\.(?:go|or|re)\.kr$/i;

function hasCustomerNumber(text: string, numbers: ReadonlySet<string>): boolean {
  if (MOBILE.test(text) || BIZ_NUMBER.test(text) || ID_NUMBER.test(text)) return true;
  return [...text.matchAll(NUMBER_RUN)].some(([run]) => numbers.has(run.replace(/\D/g, "")));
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
