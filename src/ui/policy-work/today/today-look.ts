// 「오늘 할 일」의 이름과 색 — 종류마다 하나의 색을 위 칸 · 목록 · 가운데 카드가 함께 쓴다.
import type { TodayKind } from "./today-plan";

/** 늦은 일과 정리할 기록은 종류가 아니지만 같은 자리에 그려져 색과 그림을 함께 가진다. */
export type TodayTone = TodayKind | "late" | "rec";

export const TONE_NAME: Record<TodayTone, string> = {
  call: "전화할 곳",
  docs: "서류 받을 곳",
  apply: "신청할 곳",
  result: "결과 확인할 곳",
  recv: "지원금 입금 확인",
  fee: "성공보수 받을 곳",
  late: "늦은 일",
  rec: "정리할 기록",
};

/** 목록 묶음의 이름과 하기 좋은 때. 신청만 왜 먼저인지 까닭을 붙인다. */
export const SECTION_TEXT: Record<TodayKind, { today: string; late: string; at: string; why?: string }> = {
  apply: { today: "오늘 신청할 곳", late: "신청할 날이 지난 곳", at: "오전 10시 전", why: "마감이 가까워서 전화보다 먼저 해요" },
  call: { today: "오늘 전화할 곳", late: "전화할 날이 지난 곳", at: "오전 10~12시" },
  docs: { today: "오늘 서류 받을 곳", late: "서류 받을 날이 지난 곳", at: "오후 1시" },
  result: { today: "오늘 결과 확인할 곳", late: "결과 볼 날이 지난 곳", at: "오후 2시" },
  recv: { today: "오늘 입금 확인할 곳", late: "입금 볼 날이 지난 곳", at: "오후 2시" },
  fee: { today: "오늘 성공보수 받을 곳", late: "성공보수 받을 날이 지난 곳", at: "오후 3시" },
};
export const RIGHT_NOW = "지금 바로";

export interface ToneLook {
  /** 채운 아이콘 타일. */
  tile: string;
  /** 진행 줄. */
  bar: string;
  /** 고른 줄의 바탕. */
  row: string;
  /** 가운데 카드 머리의 바탕. */
  head: string;
  /** 종류 색 글자. */
  ink: string;
  /** 휴대폰의 위 칸 숫자. 거기서는 그림을 숨기고 숫자에 종류 색을 준다. */
  count: string;
  /** 가운데 카드의 테두리. */
  edge: string;
  /** 위 칸을 올려 보거나 골랐을 때. */
  cell: string;
  pressed: string;
}

export const TONE_LOOK: Record<TodayTone, ToneLook> = {
  call: {
    tile: "bg-wedly-accent text-white",
    bar: "bg-wedly-accent",
    row: "bg-wedly-bg-blue/55",
    head: "bg-wedly-bg-blue/55",
    ink: "text-wedly-accent-ink",
    count: "max-[861px]:text-wedly-accent-ink",
    edge: "border-wedly-bd-blue",
    cell: "hover:border-wedly-accent",
    pressed: "border-wedly-accent ring-2 ring-wedly-accent",
  },
  docs: {
    tile: "bg-wedly-orange text-white",
    bar: "bg-wedly-orange",
    row: "bg-wedly-bg-yellow/55",
    head: "bg-wedly-bg-yellow/55",
    ink: "text-wedly-t1",
    count: "max-[861px]:text-wedly-orange",
    edge: "border-wedly-orange",
    cell: "hover:border-wedly-orange",
    pressed: "border-wedly-orange ring-2 ring-wedly-orange",
  },
  apply: {
    tile: "bg-wedly-purple text-white",
    bar: "bg-wedly-purple",
    row: "bg-wedly-bg-purple/55",
    head: "bg-wedly-bg-purple/55",
    ink: "text-wedly-purple-ink",
    count: "max-[861px]:text-wedly-purple-ink",
    edge: "border-wedly-purple",
    cell: "hover:border-wedly-purple",
    pressed: "border-wedly-purple ring-2 ring-wedly-purple",
  },
  result: {
    tile: "bg-wedly-teal text-white",
    bar: "bg-wedly-teal",
    row: "bg-wedly-bg-teal/55",
    head: "bg-wedly-bg-teal/55",
    ink: "text-wedly-teal-ink",
    count: "max-[861px]:text-wedly-teal-ink",
    edge: "border-wedly-teal",
    cell: "hover:border-wedly-teal",
    pressed: "border-wedly-teal ring-2 ring-wedly-teal",
  },
  recv: {
    tile: "bg-wedly-green text-white",
    bar: "bg-wedly-green",
    row: "bg-wedly-bg-green/55",
    head: "bg-wedly-bg-green/55",
    ink: "text-wedly-green-ink",
    count: "max-[861px]:text-wedly-green-ink",
    edge: "border-wedly-bd-green",
    cell: "hover:border-wedly-green",
    pressed: "border-wedly-green ring-2 ring-wedly-green",
  },
  fee: {
    tile: "bg-wedly-navy text-white",
    bar: "bg-wedly-navy",
    row: "bg-wedly-bg-sidebar/55",
    head: "bg-wedly-bg-sidebar/55",
    ink: "text-wedly-navy",
    count: "max-[861px]:text-wedly-navy",
    edge: "border-wedly-navy",
    cell: "hover:border-wedly-navy",
    pressed: "border-wedly-navy ring-2 ring-wedly-navy",
  },
  late: {
    tile: "bg-wedly-red text-white",
    bar: "bg-wedly-red",
    row: "bg-wedly-bg-red",
    head: "bg-wedly-bg-red",
    ink: "text-wedly-red-ink",
    count: "max-[861px]:text-wedly-red-ink",
    edge: "border-wedly-bd-red",
    cell: "hover:border-wedly-red",
    pressed: "border-wedly-red ring-2 ring-wedly-red",
  },
  rec: {
    tile: "bg-wedly-t2 text-white",
    bar: "bg-wedly-t2",
    row: "bg-wedly-bg-gray/55",
    head: "bg-wedly-bg-gray/55",
    ink: "text-wedly-t2",
    count: "max-[861px]:text-wedly-t2",
    edge: "border-wedly-bd",
    cell: "hover:border-wedly-t2",
    pressed: "border-wedly-t2 ring-2 ring-wedly-t2",
  },
};

/** 착수부터 성공보수까지 고객이 지나는 자리. */
export const STEP_NAMES = ["연락", "계약", "서류", "신청", "결과", "입금", "성공보수"] as const;
const KIND_STEP: Readonly<Record<string, number>> = {
  docs: 3,
  basics: 3,
  proof: 3,
  apply: 4,
  review: 5,
  contract: 6,
  received: 6,
  invoice: 7,
  paid: 7,
};
/** 할 일이 선 자리. 전화는 고객과 이야기하는 첫 자리이고, 정책 건에 걸렸으면 그 건이 간 만큼이다. */
export function stepOf(kind: string, stage: number | null): number {
  if (Object.hasOwn(KIND_STEP, kind)) return KIND_STEP[kind];
  if (stage === null || stage <= 3) return 1;
  return stage === 4 ? 4 : stage === 5 ? 5 : 7;
}
