// 조각들이 함께 쓰는 모양. 앱은 `JourneyUrls` 를 모듈 상수 하나로 넘긴다.
import type { JourneyView, JourneyViewRow } from "../../serve/policy-journey/read";
import type { DeadlineEndpoints } from "../policy-deadline/endpoints";
import type { SlotProps, WorkToast } from "../policy-work/screen-types";
import type { SlotAction } from "./journey-api";

export interface JourneyUrls {
  /** 정책 단계 읽기 · 저장. */
  journey: string;
  /** 파일 올리기. 올린 파일은 `<upload>/<번호>` 로 연다. */
  upload: string;
  /** 서류 목록 읽기 · 표시. `guide` 가 없으면 서류 목록을 그리지 않는다. */
  deadline: DeadlineEndpoints;
}

/** 조각이 화면 틀에서 받는 것. 알림 한 줄을 띄우는 함수는 없을 수 있다. */
export type JourneySlotProps = SlotProps & { onNotice?: (toast: WorkToast) => void };

/** 이 고객사의 정책 줄을 읽은 상태. 못 읽은 것과 권한 없음을 빈 목록으로 보이지 않는다. */
export interface CaseRead {
  status: "loading" | "error" | "denied" | "ready";
  view: JourneyView | null;
  /** 이 정책의 줄. 아직 아무도 보지 않은 정책이면 null. */
  row: JourneyViewRow | null;
  reload: () => void;
}

/** 저장을 누른 자리. 못 저장한 까닭은 누른 자리에만 보인다. */
export type SaveFrom = "form" | "band";

/** 저장할 때 함께 맡길 것. */
export interface SaveDone {
  /** 알림 글. 앞에 고객사 이름이 붙는다. 예: 「신청」 저장했어요 */
  text: string;
  /** 저장에 성공하면 비우고, 되돌리면 되살릴 보관함 열쇠. */
  draftKey?: string;
  /** 저장하면 적는 칸이 끝난 줄로 바뀐다. 새 내용이 올 때까지 적는 칸을 감춘다. */
  leaves?: boolean;
  /** 안 적으면 "form". */
  from?: SaveFrom;
}

/** 방금 저장해 아직 되돌릴 수 있는 것. */
export interface LastSave {
  body: SlotAction;
  /** 저장한 단계. */
  stage: number;
  from: SaveFrom;
  eventId: string;
  version: number;
  draft: { key: string; value: unknown } | null;
}

export interface SaveProblem {
  text: string;
  from: SaveFrom;
  /** 다른 사람이 먼저 저장했다 — 「지금 내용 보기」를 보인다. */
  stale: boolean;
  /** 같은 것을 다시 저장한다. 겹친 저장이면 null. */
  again: (() => void) | null;
}

export interface Saver {
  busy: boolean;
  problem: SaveProblem | null;
  /** 저장했고 새 내용을 기다리는 중. */
  left: boolean;
  /** 파일을 먼저 올려야 하면 함수로 넘긴다. 성공하면 true. */
  save: (action: SlotAction | (() => Promise<SlotAction>), done: SaveDone) => Promise<boolean>;
  /** 이 건에서 방금 저장한 것. 그 뒤에 무엇이든 바뀌었으면 null 이라 「되돌리기」를 그리지 않는다. */
  last: LastSave | null;
  undo: () => void;
  clearProblem: () => void;
  /** 적던 글을 둔 채 새 내용을 읽는다. */
  showNow: () => void;
}

export interface CaseCtx {
  slot: JourneySlotProps;
  urls: JourneyUrls;
  read: CaseRead;
  saver: Saver;
}

/** 단계의 적는 칸이 받는 것. 적던 글은 단계가 들고 있다. */
export interface BlockProps<Draft> {
  ctx: CaseCtx;
  draft: Draft;
  onChange: (next: Draft | ((now: Draft) => Draft)) => void;
}
