// 모자란 것 목록의 셈과 고르기. 표시한 값은 밖에서 들고 있고(id → 고른 답, 서류는 "받음") 여기서는 읽기만 한다.
import type { Day, GuideLack } from "./guide-types";

export const GOT = "받음";
export type Marks = Record<string, string>;

/** 물어볼 것이 앞, 받을 서류가 뒤. 그 안은 받은 차례 그대로. */
export const orderLacks = (items: GuideLack[]): GuideLack[] => [...items].sort((a, b) => Number(a.kind === "paper") - Number(b.kind === "paper"));

export const markedCount = (items: GuideLack[], marks: Marks): number => items.filter((x) => marks[x.id]).length;

/** 고른 답 가운데 신청할 수 없게 되는 답. */
export const badAnswer = (items: GuideLack[], marks: Marks): string | undefined => items.flatMap((x) => (x.kind === "ask" && x.ask.bad && marks[x.id] === x.ask.bad ? [x.ask.bad] : []))[0];

/** 받는 방법을 열어 둘 서류는 아직 안 받은 첫 서류다. 없으면 빈 글. */
export const firstPaper = (items: GuideLack[], marks: Marks): string => items.find((x) => x.kind === "paper" && !marks[x.id])?.id ?? "";

/** 받는 방법을 연 자리. `pick` 은 고른 서류(모두 닫으면 빈 글)이고 고르기 전이면 null, `got` 은 방금 「받았어요」를 누른 서류다. */
export interface OpenPick {
  pick: string | null;
  got: string | null;
}

/** 「받았어요」가 저장된 뒤에만 다음 서류를 연다. 저장이 안 되면 보던 서류가 그대로 열려 있다. */
export const openPaper = (items: GuideLack[], marks: Marks, { pick, got }: OpenPick): string => (pick === null || (got !== null && marks[got]) ? firstPaper(items, marks) : pick);

/** 같은 답을 다시 누르면 푼다. */
export const pickAnswer = (current: string | undefined, pressed: string): string | null => (current === pressed ? null : pressed);

export const lineName = (item: GuideLack, markable: boolean): string => (markable && item.kind === "ask" ? item.ask.q : item.name);

export const finishWhy = (lock: string | undefined, count: number, total: number): string | undefined => lock ?? (count < total ? "모두 받으면 「신청하기」가 바로 이어집니다." : undefined);

export const showLater = (lock: string | undefined, count: number, total: number, laterDay: Day | null | undefined): boolean => !lock && count < total && Boolean(laterDay);
