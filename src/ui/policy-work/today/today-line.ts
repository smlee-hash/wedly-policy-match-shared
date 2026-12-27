// 할 일 줄에 새로 생긴 칸. 앞선 서버가 보낸 줄에는 없을 수 있다.
import type { DutyAsk, DutyLine } from "../../../serve/policy-work/duty";
import type { BlockReason } from "../work-api";

/** 받을 자료. `source` 는 그 서류를 받는 곳이고, 모르면 없다. */
export type TodayAsk = DutyAsk & { source?: string };

export type TodayLine = DutyLine & {
  /** 고객과 약속한 시각 「HH:MM」. */
  time?: string;
  /** 전화를 안 받은 횟수. */
  missedCount?: number;
  /** 혼자 풀 수 없어 팀장에게 물어본 일. */
  blocked?: { reason: BlockReason; memo?: string | null };
};
