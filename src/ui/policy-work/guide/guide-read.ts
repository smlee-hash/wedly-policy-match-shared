// 정책 길잡이와 성과 탭이 따로 읽고 저장하는 것. 앱은 주소만 넘긴다. 없는 주소는 부르지 않고, 그 자리는 「자료에 없음」이나 읽기 전용으로 보인다.
// 답은 모두 `{ success, data }` 다. 볼 수 없는 고객과 정책은 있는지도 알리지 않고 404 로 답한다.
import type { NeedAnswer, NeedDoc } from "../../../serve/policy-duty/today-types";
import type { WorkSide } from "../../../serve/policy-work/side";
import { ask, post } from "../work-api";
import type { GuideRule, GuideSource, PolicyRule, ScoreMonth, StepFacts } from "./guide-types";

export interface GuideEndpoints {
  /** 고객 한 곳의 정책 한 건: `POST {customerKey, bucketKey}` → `GuidePathRead`. */
  path?: string;
  /** 정책 한 건(고객과 상관없는 값): `POST {bucketKey}` → `GuidePolicyRead`. */
  policy?: string;
  /** 들은 답과 받은 서류 표시: `POST {customerKey, bucketKey, id, value}` → `GuideMarks`. `value` 가 null 이면 표시를 지운다. */
  mark?: string;
  /** 준비하거나 신청하는 할 일 만들기: `POST {customerKey, bucketKey}` → `{ dutyId }`. 이미 있으면 새로 만들지 않고 그 번호를 준다. */
  job?: string;
  /** 달마다 모은 성과: `POST {owner, side?}` → `ScoreMonth[]`. 볼 수 있는 사람의 것만 준다. `owner` 가 null 이면 볼 수 있는 모두고, 그때만 컨설턴트 소속(`side`)으로 좁힌다. */
  score?: string;
  /** 담당자가 적는 날: `POST {customerKey, bucketKey, field, value}` → `GuideMarks`. `field` 는 `GuideDayField`. */
  days?: string;
}

/** 표시한 것. 조건은 고른 답 글, 서류는 「받음」이다. 열쇠는 `NeedAnswer.key` 와 `NeedDoc.key`. */
export type GuideMarks = Record<string, string>;

export interface GuidePathRead {
  /** 읽은 문서. 조건이 가리키지 않는 문서도 넣는다. */
  sources: GuideSource[];
  /** 조건 모두. `id` 는 같은 조건의 `NeedAnswer.key` 와 같다. */
  rules: GuideRule[];
  /** 여덟 단계 글에 들어갈 값. 이름 · 서류 · 마감 · 돈의 종류는 화면이 목록에서 이미 받았다. */
  facts: Omit<StepFacts, "customerName" | "papers" | "close" | "group" | "allRead" | "docsWorkdays">;
  /** 아직 못 들은 답과 고객이 낼 서류 모두. 목록 묶음에는 이름만 오고 받는 법 · 까닭은 여기에만 있다. */
  answers: NeedAnswer[];
  docs: NeedDoc[];
  /** 공고의 조건을 다 읽었나. 아직 손대지 않은 정책은 목록에 이 값이 없어 여기서 받는다. 없으면 다 읽지 않은 것으로 본다. */
  allRead?: boolean;
  marks: GuideMarks;
}

export interface GuidePolicyRead {
  sources: GuideSource[];
  rules: PolicyRule[];
  /** 신청에 필요한 서류 이름 모두. */
  papers: string[];
}

export interface PathOf {
  customerKey: string;
  bucketKey: string;
}

export const readGuidePath = (url: string, { customerKey, bucketKey }: PathOf, signal?: AbortSignal): Promise<GuidePathRead> =>
  ask<GuidePathRead>(url, { customerKey, bucketKey }, signal);

export const readGuidePolicy = (url: string, bucketKey: string, signal?: AbortSignal): Promise<GuidePolicyRead> =>
  ask<GuidePolicyRead>(url, { bucketKey }, signal);

export const readScore = (url: string, owner: string | null, side: WorkSide, signal?: AbortSignal): Promise<ScoreMonth[]> =>
  ask<ScoreMonth[]>(url, { owner, ...(!owner && side !== "all" && { side }) }, signal);

export const saveGuideMark = (url: string, { customerKey, bucketKey }: PathOf, id: string, value: string | null): Promise<GuideMarks> =>
  post<GuideMarks>(url, { customerKey, bucketKey, id, value });

/** 심사 결과가 나오는 날 · 약정하러 갈 마지막 날 · 돈이 들어오기로 한 날 · 신청서를 다 쓴 날. */
export type GuideDayField = "result" | "promise" | "cash" | "wrote";

/** `value` 가 null 이면 적은 날을 지운다. */
export const saveGuideDay = (url: string, { customerKey, bucketKey }: PathOf, field: GuideDayField, value: string | null): Promise<GuideMarks> =>
  post<GuideMarks>(url, { customerKey, bucketKey, field, value });

export const makeGuideJob = (url: string, { customerKey, bucketKey }: PathOf): Promise<{ dutyId: string }> =>
  post<{ dutyId: string }>(url, { customerKey, bucketKey }, { fallback: "할 일을 만들지 못했습니다. 다시 눌러 주세요." });
