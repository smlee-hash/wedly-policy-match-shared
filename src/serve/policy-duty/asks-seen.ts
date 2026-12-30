// 저장하려는 줄에 화면이 보여 주지 않은 받을 것이 있는지 가린다.
import { parseRequiredDocs } from "../../engine/required-docs";
import { commonAskKey } from "./today-types";
import type { DutyAsk } from "./types";

/** 아직 받지 않은 것 가운데 화면(`seen`)에 없던 것이 있는가. */
export function hasUnseen(asks: readonly Pick<DutyAsk, "factKey" | "doc" | "paper" | "got">[], seen: readonly string[]): boolean {
  const known = new Set(seen);
  // 공통 서류로 부탁하던 것은 받은 뒤에 판정 자료의 이름이나 그 서류에서 확인할 말로 다시 나올 수 있다.
  const isSeenPaper = (doc: string): boolean => {
    const papers = parseRequiredDocs(doc);
    return papers.length > 0 && papers.every(({ keys }) => keys.some((key) => known.has(commonAskKey(key))));
  };
  return asks.some(({ factKey, doc, paper = "", got }) => !got && !known.has(factKey) && !isSeenPaper(doc || paper));
}
