// 서류 목록을 「고객이 줄 것」 · 「내가 만들 것」으로 나누고 세는 판정. 안내 줄과 선정 뒤 내는 서류는 넣지 않는다.
import { UNLISTED_DOC, type TrackedDoc } from "../../../serve/policy-deadline/docs-status";

export interface DocGroup {
  title: string;
  /** 이 묶음에서 다 된 서류를 부르는 말. */
  word: "받음" | "준비됨" | "확인함";
  items: TrackedDoc[];
  done: number;
}

export interface DocBoard {
  groups: DocGroup[];
  total: number;
  left: number;
  /** 공고에서 서류 이름을 찾지 못해 목록을 모른다. */
  unlisted: boolean;
}

const SIDES = [
  { title: "고객이 줄 것", word: "받음", writes: false },
  { title: "내가 만들 것", word: "준비됨", writes: true },
] as const;

/** 목록을 모르는 공고의 한 줄. 컨설턴트에게 공고를 읽으라고 하지 않는다. */
const ASK_LABEL = "필요한 서류를 기관에 확인";

/** 표시하거나 되돌릴 수 있는 서류. 자료에서 스스로 찾은 것은 되돌릴 표시가 없다. */
export const canMark = (item: Pick<TrackedDoc, "state" | "mark">): boolean => item.state !== "have" || item.mark !== null;

const doneIn = (items: readonly TrackedDoc[]): number => items.filter((item) => item.done).length;

export function docBoard(items: readonly TrackedDoc[]): DocBoard {
  const counted = items.filter((item) => item.counted);
  const unlisted = counted.length === 1 && counted[0]?.docKey === UNLISTED_DOC.docKey;
  if (unlisted) {
    const done = doneIn(counted);
    const ask = { title: "먼저 확인할 것", word: "확인함", items: counted.map((item) => ({ ...item, label: ASK_LABEL })), done } as const;
    return { groups: [ask], total: 1, left: 1 - done, unlisted };
  }
  const groups = SIDES.map(({ title, word, writes }) => {
    const own = counted.filter((item) => (item.state === "write") === writes);
    return { title, word, items: own, done: doneIn(own) };
  }).filter((group) => group.items.length > 0);
  return {
    groups,
    total: counted.length,
    left: counted.length - doneIn(counted),
    unlisted,
  };
}

/** 제목 아래 한 줄. */
export function boardText({ total, left, unlisted }: DocBoard): string {
  if (unlisted && left > 0) return "이 공고에서 필요한 서류 이름을 아직 찾지 못했습니다. 기관에 확인한 뒤 신청하고 아래에 남깁니다.";
  if (unlisted) return "필요한 서류를 기관에 확인했습니다. 서류를 갖춰 신청하고 아래에 남깁니다.";
  if (total === 0) return "따로 챙길 서류가 없습니다. 기관에 신청하고 아래에 남깁니다.";
  if (left > 0) return `서류 ${left}개가 남았습니다. 다 모이면 기관에 신청하고 아래에 남깁니다.`;
  return `서류 ${total}개가 다 모였습니다. 기관에 신청하고 아래에 남깁니다.`;
}

/** 아직 못 받은 것을 위에 둔 차례. */
export const firstOrder = (items: readonly TrackedDoc[]): string[] => [...items].sort((a, b) => Number(a.done) - Number(b.done)).map((item) => item.docKey);

/** 처음 정한 차례대로. 그 뒤에 생긴 서류는 끝에 온다. */
export function inOrder(items: readonly TrackedDoc[], order: readonly string[]): TrackedDoc[] {
  const at = (item: TrackedDoc) => {
    const index = order.indexOf(item.docKey);
    return index < 0 ? order.length : index;
  };
  return [...items].sort((a, b) => at(a) - at(b));
}
