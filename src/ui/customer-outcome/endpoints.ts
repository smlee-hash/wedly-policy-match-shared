/**
 * 고객사 성과·환불 판단 화면이 **앱마다 다르게 받는 통로 주소** — `ui/policy-deadline/endpoints.ts` 와 같은 규칙이다.
 * 이 폴더에는 주소도, 「어느 앱인지」를 묻는 코드도 두지 않는다.
 *   · `read`     — GET. 고객·성과 자료 한 벌. 필수.
 *   · `terms`    — PUT. 고객별 계약 조건(귀책·청구·환불·확정 포함) 저장.
 *   · `feeRates` — PUT. 성공보수 기본 요율 저장.
 * 보기 전용 파트너 화면(`partnerView`)은 `read` 하나만 받는다 — 저장 주소를 아예 갖지 않는다.
 *
 * ★쓰는 쪽 주의: `endpoints` 는 **모듈 상수 하나**로 넘겨라 — 그리는 자리에서 객체를 새로 만들면 화면이 매번 다시 읽는다.
 */
export type CustomerOutcomeEndpoints = {
  read: string;
  terms: string;
  feeRates: string;
};
