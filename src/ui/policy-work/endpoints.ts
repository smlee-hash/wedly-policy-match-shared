// 「컨설팅 진행 관리」 한 화면이 부르는 주소 — 앱이 모듈 상수 하나로 넘긴다. 없는 주소의 탭 · 단추는 그리지도 부르지도 않는다.
import type { KpiEndpoints } from "../consulting-kpi/endpoints";

export interface WorkEndpoints {
  /** 한 묶음 읽기: `GET {work}` → `WorkData`. */
  work: string;
  /** 정책 단계 저장. 없으면 저장 단추를 그리지 않는다. */
  journey?: string;
  /** 고객 단위 할 일 저장 · 미루기. 없으면 「미루기」와 적는 칸을 그리지 않는다. */
  duty?: string;
  /** 안 맞는 정책 · 고객사의 이름과 까닭. 없으면 「안 맞는 …」 줄을 그리지 않는다. */
  noFits?: string;
  /** 「강사 질문함」의 답을 기다리는 질문: `GET {questions}?scope=`. 앱이 `questions` 를 넘기지 않으면 화면이 읽고 서랍까지 그린다. */
  questions?: string;
  /** 「성과」 탭. 없으면 그 탭을 그리지 않는다. */
  kpi?: KpiEndpoints;
  /** 정책 사례 · 노하우. 없으면 「비슷한 사례」 · 「이 정책 노하우」를 그리지도 부르지도 않는다. */
  knowhow?: string;
  /** 처음 맡은 사람의 성과. 없으면 「성과」 탭에 그 구역이 없다. */
  newcomer?: string;
}
