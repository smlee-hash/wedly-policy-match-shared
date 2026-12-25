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
// 띄어 쓴 「원인 · 원본 · 원칙 · 원래 · 원서 · 원료 · 원장」의 원은 돈이 아니다. 붙여 쓴 원은 돈이다(「3만원인」).
const MONEY: readonly RegExp[] = [
  /\d[\d,.]*\s*(?:십|백|천)?\s*(?:만\s*원|억)/,
  /\d[\d,.]*\s*(?:백|천)\s*만(?!\s*(?:명|건|개))/,
  /\d[\d,.]*(?:\s*(?:십|백|천))?(?:원(?!칙)|\s+원(?![인본칙래서료장]))/,
  /\d[\d,.]*\s*조(?:원|\s+원(?![인본칙래서료장]))/,
  /[일이삼사오육칠팔구십백천수몇]+\s*(?:만|억|조)(?:원(?!칙)|\s+원(?![인본칙래서료장하]))/,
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
