// 저장하려는 줄에 화면이 보여 주지 않은 받을 것이 있는지 가린다.
import { parseRequiredDocs } from "../../engine/required-docs";
import { commonAskKey } from "./today-types";
import type { DutyAsk } from "./types";

/** 숫자에 바로 붙어 해가 아니라 수나 날을 뜻하는 말. */
const COUNTERS = "개월|시간|페이지|세대|가구|회차|주차|일차|일자|단계|등급|[일월시분초명개건부장매권쪽종층평호번차회주세인대원]";
/** 두 자리나 네 자리 숫자가 이어진 묶음 — 앞의 「FY」나 작은따옴표, 뒤의 「년」이나 세는 말까지 함께 본다. 「2025.01.20」의 01 · 20 은 날이라 묶지 않는다. */
const NUMBERS = new RegExp(
  "(FY\\s*|['‘’])?(?<!\\d)(?:(?<!\\d\\.)|(?=(?:19|20)\\d{2}(?!\\d)))" +
    "((?:19|20)?\\d{2}(?:\\s*[~∼·,/-]\\s*['‘’]?(?:19|20)?\\d{2})*)(?!\\d)" +
    `(\\s*(?:년|귀속|회계|기(?![가-힣]))|[%㎡만억천]|(?:${COUNTERS})(?:간|까지|부터|이내|이상|이하|미만|초과)?(?![가-힣]))?`,
  "gi",
);

/** 이름에 적힌 해의 끝 두 자리. 「2024」, 「25년」, 「25귀속」, 「FY25」, 「24-25 재무제표」는 해이고 「30일」, 「12/25」, 「ISO 14001」은 아니다. */
const yearsIn = (name: string): string[] =>
  [...name.matchAll(NUMBERS)].flatMap(([, before = "", group, after = ""]) => {
    const parts = group.match(/\d+/g) ?? [];
    const recent = parts.every((part) => part.length === 4 || /^(?:1[89]|2\d)$/.test(part));
    // 「'24~'25」는 해이고, 날짜를 따옴표로 묶은 「'12/25 확인서'」는 아니다.
    const quoted = /^['‘’]/.test(before) && (parts.length === 1 || recent || /['‘’]/.test(group));
    if (/^\s*(?:년|귀속|회계|기)/.test(after) || (!after && (quoted || /^FY/i.test(before)))) return parts.map((part) => part.slice(-2));
    const full = parts.filter((part) => part.length === 4);
    // 세는 말이 없는 두 자리 숫자는 둘 넘게 이어지고 모두 요즘 해일 때만 해로 읽는다. 빗금으로 이은 것은 날짜일 수 있다.
    return (!after && recent && parts.length > 1 && (full.length > 0 || !group.includes("/")) ? parts : full).map((part) => part.slice(-2));
  });
/** 이름에 적힌 해(끝 두 자리)와 규격 번호(「ISO 9001」의 9001). 「25년 재무제표」는 해가 없는 것이나 다른 해의 것으로, 「ISO 14001 인증서」는 다른 규격의 것으로 대신하지 못한다. */
export const marksIn = (name: string): string[] => [
  ...yearsIn(name),
  ...(name.match(/(?<!\d)\d{4,5}(?!\d)/g) ?? []).filter((mark) => !/^(?:19|20)\d{2}$/.test(mark)),
];

/** 아직 받지 않은 것 가운데 화면(`seen`)에 없던 것이 있는가. */
export function hasUnseen(asks: readonly Pick<DutyAsk, "factKey" | "doc" | "paper" | "got">[], seen: readonly string[]): boolean {
  const known = new Set(seen);
  // 공통 서류로 부탁하던 것은 받은 뒤에 판정 자료의 이름이나 그 서류에서 확인할 말로 다시 나올 수 있다.
  // 공통 서류는 해나 규격을 정하지 않으므로 그것이 적힌 서류는 새로 부탁받은 것이다.
  const isSeenPaper = (doc: string): boolean => {
    if (marksIn(doc).length > 0) return false;
    const papers = parseRequiredDocs(doc);
    return papers.length > 0 && papers.every(({ keys }) => keys.some((key) => known.has(commonAskKey(key))));
  };
  return asks.some(({ factKey, doc, paper = "", got }) => !got && !known.has(factKey) && !isSeenPaper(doc || paper));
}
