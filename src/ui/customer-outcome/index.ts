/**
 * `ui/customer-outcome` — 고객사 성과·환불 판단 화면(NO.722 를 ERP·하이브가 같이 쓰게 옮김 — NO.919).
 *
 *  · 화면 한 장: `CustomerOutcomesScreen`. 앱은 이것 하나만 쓴다.
 *  · 직원 화면(기본): `endpoints` 세 개와 `access`("admin" 저장까지 · "view" 보기만).
 *  · 파트너 화면(`partnerView`): 통로 주소는 `read` 하나, 저장·요율 설정·영업담당 거르기와 내부 메모 칸을 그리지 않는다.
 *    ★화면에서 안 그리는 것은 모양일 뿐이다 — 내부 메모는 **자료를 주는 서버가 비워서** 보낸다.
 */
export { default as CustomerOutcomesScreen } from "./CustomerOutcomesScreen";
export type { CustomerOutcomesScreenProps } from "./CustomerOutcomesScreen";
export type { CustomerOutcomeEndpoints } from "./endpoints";
