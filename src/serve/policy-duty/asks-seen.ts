// 저장하려는 줄에 화면이 보여 주지 않은 받을 것이 있는지 가린다.
import { parseRequiredDocs } from "../../engine/required-docs";
import { commonAskKey } from "./today-types";
import type { DutyAsk } from "./types";

/** 「2024」, 「25년」, 「24~25년」처럼 적은 해. 「30일」이나 「ISO 14001」은 해가 아니다. */
const YEAR = /(?<!\d)(?:(?:19|20)\d{2}|\d{2}(?=(?:\s*[~∼·,/-]\s*(?:20)?\d{2})*\s*년))(?!\d)/g;
/** 이름에 적힌 해(끝 두 자리)와 규격 번호(「ISO 9001」의 9001). 「25년 재무제표」는 해가 없는 것이나 다른 해의 것으로, 「ISO 14001 인증서」는 다른 규격의 것으로 대신하지 못한다. */
export const marksIn = (name: string): string[] => [
  ...(name.match(YEAR) ?? []).map((year) => year.slice(-2)),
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
