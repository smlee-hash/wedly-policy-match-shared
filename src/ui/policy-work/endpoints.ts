// 「컨설팅 진행 관리」 한 화면이 부르는 주소 — 앱이 모듈 상수 하나로 넘긴다. 없는 주소의 탭 · 단추는 그리지도 부르지도 않는다.
import type { KpiEndpoints } from "../consulting-kpi/endpoints";
import type { GuideEndpoints } from "./guide/guide-read";
import type { DayEndpoints } from "./today/day-read";

export interface WorkEndpoints {
  /** 한 묶음 읽기: `GET {work}` → `WorkData`. 처음 열 때는 `last=1` 을 붙인다 — 마지막 답을 쥐고 있는 서버만 그 답을 먼저 주고, 다른 서버는 평소처럼 읽어 준다. */
  work: string;
  /** 정책 단계 저장. 없으면 저장 단추를 그리지 않는다. */
  journey?: string;
  /** 고객 단위 할 일 저장 · 미루기. 없으면 「미루기」와 적는 칸을 그리지 않는다. */
  duty?: string;
  /** 입금 · 청구 할 일의 금액: `POST {dutyMoney} {id}` → `DutyMoney`. 없으면 금액 없이 묻는다. */
  dutyMoney?: string;
  /** 고객에게 전할 말: `POST {dutyScript} {id, amount?}`. 없으면 정해 둔 글을 보인다. */
  dutyScript?: string;
  /** 글 보내기: `GET` 켜졌는지, `POST {id, version, text, key}` 접수, `/cancel`, `/status`. 없으면 복사만 보인다. */
  dutySend?: string;
  /** AI가 확인한 신청 조건: `POST {dutyConds} {customerKey, bucketKey}`. 없으면 그 상자를 그리지 않는다. */
  dutyConds?: string;
  /** 담당에게 알리기(관리자만): `GET` 켜졌는지, `POST {id}` 알림. 없으면 그 단추를 그리지 않는다. */
  dutyNudge?: string;
  /** 고객마다 걸린 성공보수(관리자만): `GET` → `DutyStake`. 없으면 그 금액을 그리지 않는다. */
  dutyStake?: string;
  /** 「오늘 할 일」 카드가 따로 읽고 저장하는 것. 없는 주소의 자리는 읽기 전용이다. */
  day?: DayEndpoints;
  /** 안 맞는 정책 · 고객사의 이름과 까닭. 없으면 「안 맞는 …」 줄을 그리지 않는다. */
  noFits?: string;
  /** 「강사 질문함」의 답을 기다리는 질문: `GET {questions}?scope=`. 앱이 `questions` 를 넘기지 않으면 화면이 읽고 서랍까지 그린다. */
  questions?: string;
  /** 「성과」 탭. 없으면 그 탭을 그리지 않는다. */
  kpi?: KpiEndpoints;
  /** 정책 사례 · 노하우. 없으면 「비슷한 사례」 · 「이 정책 노하우」를 그리지도 부르지도 않는다. */
  knowhow?: string;
  /** 「이 정책 자료 열기」를 이 화면 안 서랍으로 여는 앱만 준다: `GET {library}?bucket=` → `PolicyLibraryView`. 자료실 화면이 따로 있는 앱은 `policyDocHref` 를 준다. */
  library?: string;
  /** 처음 맡은 사람의 성과. 없으면 「성과」 탭에 그 구역이 없다. */
  newcomer?: string;
  /** 네 탭(고객사 · 정책 · 달력 · 성과)과 정책 길잡이가 읽는 주소. */
  guide?: GuideEndpoints;
}
