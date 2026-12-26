/**
 * 모두에게 보일 글에 남의 정보가 섞였는지 본다(NO.1092). 걸린 글자는 돌려주지 않고 갈래만 알린다.
 * 넓게 잡는다 — 잘못 막으면 고쳐 쓰면 되지만 새어 나간 것은 되돌릴 수 없다.
 */
import { normalizeOwnerName } from "../policy-deadline/owner-name";

export type PrivateKind = "name" | "phone" | "email" | "number" | "money";

const PHONE = /(?<!\d)(?:01[016789]|02|0[3-6][1-5]|070|080|050\d?)[\s.\-)]*\d{3,4}[\s.-]*\d{4}(?!\d)/g;
const EMAIL = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** 사업자번호 꼴, 6자리 이상 잇단 숫자, 쉼표를 넣은 6자리 이상 숫자. */
const NUMBER = /(?<!\d)\d{3}\s*-\s*\d{2}\s*-\s*\d{5}(?!\d)|\d{6,}|\d{1,3}(?:,\d{3}){2,}|\d{3},\d{3}/;
/** 띄어 쓴 「원인 · 원본 · 원천징수 · 원문 · 원가명세서」의 원은 돈이 아니다. 붙여 쓴 원은 돈이다(「3만원인」). */
const WON = "(?:원(?!칙)|\\s+원(?![인본칙래서료장천문격]|자재|산지|가(?!량)))";
/** 「300만 명」처럼 돈이 아닌 단위. 「5,000만 건물 · 개인 · 명의 · 부족 · 회사」는 단위가 아니다. */
const COUNT =
  "여?\\s*(?:명(?![의목])|건(?![강물])|개(?!인)|큼|곳|시간|부(?![가동족채터])|회(?![사수])|번(?!다)|평(?![가균])|점(?!포)|가구|세대|제곱)";
const HANGUL_DIGIT = "일이삼사오육칠팔구십백천수몇";
const MONEY: readonly RegExp[] = [
  /\d[\d,.]*\s*(?:십|백|천)?\s*(?:만\s*원|억)/,
  // 「원」을 빼고 적은 금액: 5,000만 · 5천
  new RegExp(`\\d[\\d,.]*(?:\\s*[십백천]?\\s*만|천(?!\\s*만))(?!${COUNT})`),
  new RegExp(`\\d[\\d,.]*(?:\\s*[십백천])?${WON}`),
  new RegExp(`\\d[\\d,.]*\\s*조${WON}`),
  new RegExp(`[${HANGUL_DIGIT}]+\\s*(?:만|억|조)${WON.replace("[인", "[하인")}`),
  // 글자로 적고 「원」을 뺀 금액: 오억 · 수천만. 「이 억울한」 「추천만」은 돈이 아니다.
  new RegExp(`[${HANGUL_DIGIT}]\\s*억(?![울지제양측새누])`),
  new RegExp(`(?:(?<![가-힣])|[${HANGUL_DIGIT}])[십백천]\\s*만(?!${COUNT}|에|다행)`),
  /[₩￦]\s*\d/,
];

function hasName(text: string, names: readonly string[]): boolean {
  const flat = normalizeOwnerName(text);
  return names.some((name) => {
    const wanted = normalizeOwnerName(name);
    return wanted.length >= 2 && flat.includes(wanted);
  });
}

export function findPrivate(text: string, names: readonly string[]): { kind: PrivateKind }[] {
  const plain = text.normalize("NFKC");
  // 전화 · 메일로 잡은 글자는 긴 번호로 다시 세지 않는다.
  const rest = plain.replace(EMAIL, " ").replace(PHONE, " ");
  const found: [PrivateKind, boolean][] = [
    ["name", hasName(plain, names)],
    ["phone", plain.replace(EMAIL, " ").search(PHONE) >= 0],
    ["email", plain.search(EMAIL) >= 0],
    ["number", NUMBER.test(rest)],
    ["money", MONEY.some((pattern) => pattern.test(rest))],
  ];
  return found.flatMap(([kind, hit]) => (hit ? [{ kind }] : []));
}
