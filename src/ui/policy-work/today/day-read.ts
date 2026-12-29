// 「오늘 할 일」 카드가 따로 읽고 저장하는 것. 앱은 주소만 넘긴다. 없는 주소는 부르지 않고, 그 자리는 읽기 전용으로 보인다.
// 모두 POST 이고 답은 `{ success, data }` 다. 볼 수 없는 고객은 있는지도 알리지 않고 404 로 답한다.
import type { TalkNote } from "../kit/kit-types";
import { ask, post } from "../work-api";

export interface DayEndpoints {
  /** 인터뷰에서 답을 들었다는 표시: `POST {customerKey, key, heard}` → `{ heard }`. 답의 값과 기업상태표 칸은 바꾸지 않는다. */
  interviewMark?: string;
  /** 공통 서류를 받았다는 표시: `POST {customerKey, docKey, got}` → `{ got }`(받았다고 표시한 서류 종류 모두). 이 표시로 할 일의 줄이 바뀌어도 열어 둔 할 일은 저장되어야 한다(`ReadSource.commonMarks`). */
  commonMark?: string;
  /** AI 피드백 받기: `POST {customerKey, requestId}` → `FeedbackRead`. 같은 `requestId` 는 한 번만 시작한다. 읽을 통화가 없으면 409 와 까닭을 준다. */
  feedbackRun?: string;
  /** AI 피드백이 나왔는지: `POST {customerKey}` → `FeedbackRead`. 창을 닫아도 서버는 계속 읽는다. */
  feedbackRead?: string;
  /** 강사에게 질문 보내기: `POST {customerKey, requestId, questions}` → `{ asked }`. 기업상태표와 AI 피드백 주소는 서버가 함께 적는다. */
  coachAsk?: string;
  /** 의견에서 고른 할 일 넣기: `POST {customerKey, requestId, runId, ids}` → `{ added }`. 그사이 피드백이 새로 나왔으면 409 `FEEDBACK_CHANGED`. */
  feedbackPick?: string;
  /** 고객 한 곳과 나눈 이야기와 약속: `POST {customerKey}` → `TalkRead`. 카드를 열 때만 읽는다. */
  talks?: string;
}

export interface FeedbackRead {
  state: "none" | "running" | "ready" | "failed";
  /** 어느 피드백인가. 고른 할 일을 넣을 때 함께 보낸다. */
  runId: string | null;
  /** AI 가 적은 할 일. */
  items: string[];
  /** 못 만든 까닭. */
  failure: string | null;
}

/** `nobody` 는 어느 고객인지 아직 몰라 물을 수 없는 것이다. */
export type TalkState = TalkRead | "loading" | "failed" | "nobody";

export interface TalkRead {
  /** 최근 것이 앞이다. */
  talks: TalkNote[];
  /** 고객과 한 약속. 없으면 null. */
  promise: string | null;
}

/** 다 읽었는지 다시 묻는 간격. 서버와 정한 값보다 자주 묻지 않는다. */
export const FEEDBACK_WAIT_MS = 10_000;

/** 강사 질문의 한도. 서버도 같은 값으로 막는다. */
export const COACH_ASK_LIMITS = { count: 10, letters: 1_500 } as const;

/** 고른 의견이 옛 피드백의 것이다. 목록을 다시 읽어야 한다. */
export const FEEDBACK_CHANGED = "FEEDBACK_CHANGED";

export const saveInterviewMark = (url: string, customerKey: string, key: string, heard: boolean): Promise<{ heard: string[] }> =>
  post<{ heard: string[] }>(url, { customerKey, key, heard });

export const saveCommonMark = (url: string, customerKey: string, docKey: string, got: boolean): Promise<{ got: string[] }> =>
  post<{ got: string[] }>(url, { customerKey, docKey, got });

export const runFeedback = (url: string, customerKey: string, requestId: string): Promise<FeedbackRead> =>
  post<FeedbackRead>(url, { customerKey, requestId }, { fallback: "AI 피드백을 시작하지 못했습니다. 다시 눌러 주세요." });

export const readFeedback = (url: string, customerKey: string, signal?: AbortSignal): Promise<FeedbackRead> => ask<FeedbackRead>(url, { customerKey }, signal);

export const askCoach = (url: string, customerKey: string, requestId: string, questions: readonly string[]): Promise<{ asked: number }> =>
  post<{ asked: number }>(url, { customerKey, requestId, questions }, { fallback: "강사에게 질문을 보내지 못했습니다. 다시 눌러 주세요." });

export const pickFeedback = (
  url: string,
  { customerKey, requestId, runId, ids }: { customerKey: string; requestId: string; runId: string; ids: readonly string[] },
): Promise<{ added: number }> =>
  post<{ added: number }>(url, { customerKey, requestId, runId, ids }, { fallback: "할 일을 넣지 못했습니다. 다시 눌러 주세요." });

export const readTalks = (url: string, customerKey: string, signal?: AbortSignal): Promise<TalkRead> => ask<TalkRead>(url, { customerKey }, signal);
