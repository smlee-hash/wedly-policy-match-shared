// 저장하려는 줄에 화면이 보여 주지 않은 받을 것이 있는지 가린다.
import { parseRequiredDocs } from "../../engine/required-docs";
import { commonAskKey } from "./today-types";
import type { DutyAsk } from "./types";

/** 두 자리나 네 자리 숫자가 이어진 묶음과, 그것이 해라고 알려 주는 앞뒤의 표시. 마지막은 바로 뒤의 글자다. */
const NUMBERS = /(FY\s*|['‘’])?(?<!\d)((?:19|20)?\d{2}(?:\s*[~∼·,/-]\s*['‘’]?(?:19|20)?\d{2})*)(?!\d)(\s*(?:년|귀속|회계)|기(?![가-힣]))?(?=(.?))/gi;

/** 이름에 적힌 해의 끝 두 자리. 두 자리 숫자는 「25년」, 「25귀속」, 「FY25」, 「'25」, 「2024/25」처럼 표시가 있을 때만 해로 읽는다. 표시가 없는 「24-25」는 수나 번지, 날짜일 수 있다. */
const yearsIn = (name: string): string[] =>
  [...name.matchAll(NUMBERS)].flatMap(([, before = "", group, after, next]) => {
    const parts = group.match(/\d+/g) ?? [];
    const recent = parts.every((part) => part.length === 4 || /^(?:1[89]|2\d)$/.test(part));
    // 숫자에 말이 바로 붙은 「'30평형'」, 「2024-25호」는 수나 번호이고, 날짜를 따옴표로 묶은 「'12/25 확인서'」도 해가 아니다.
    const bare = !/[가-힣\w%㎡]/.test(next);
    const quoted = bare && /^['‘’]/.test(before) && (parts.length === 1 || recent || /['‘’]/.test(group));
    const spelled = bare && recent && parts[0]?.length === 4;
    return (after || /^FY/i.test(before) || quoted || spelled ? parts : parts.filter((part) => part.length === 4)).map((part) => part.slice(-2));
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
