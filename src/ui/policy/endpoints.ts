/**
 * 지원정책 매칭 화면이 **앱마다 다르게 받는 것**을 한자리에 모은 계약.
 *
 * 이 폴더의 부품 안에는 「어느 앱인지」를 묻는 코드가 한 줄도 없다. 통로 주소·앱에만 있는
 * 기능·화면에 끼워 넣을 조각은 전부 여기 정의한 세 묶음으로 **받는다**:
 *   · `PolicyMatchEndpoints` — 부를 통로 주소. **없는 주소는 그 단추·칸 자체를 안 그린다.**
 *   · `PolicyMatchSlots`     — 앱만 아는 조각을 끼워 넣는 자리(랩의 판정 피드백·수집원 신고).
 *   · `PolicyMatchFeatures`  — 앱이 대신 해 주는 일(엑셀 저장·오류 문구 읽기·여백).
 *
 * ★왜 「없으면 안 그린다」인가: 랩(`wedly-policy-lab`)엔 고객 표도, 상담 자료실도, 수집기도
 *  없다. 그런데 화면에 「기존 고객 검색」·「자료실에 질문 저장」·「지금 새로 받아오기」가 보이면
 *  외부 전문가에게 **있지도 않은 사내 기능**을 약속하는 셈이 된다. 그래서 주소를 안 넘기면
 *  그 자리는 존재 자체가 없다(그리지도, 부르지도 않는다).
 *
 * ★쓰는 쪽 주의: `endpoints` 는 **모듈 상수 하나**로 넘겨라(예: `ERP_POLICY_MATCH_ENDPOINTS`).
 *  화면이 상세 조회를 다시 걸지 말지는 「고른 공고가 바뀌었나」만 보고 정하고, 지도 심부름꾼은
 *  첫 그리기 때 주소를 한 번 붙잡는다 — 그리는 자리에서 객체를 새로 만들면 그 주소를 나중에
 *  바꿔도 반영되지 않는다(앱이 도중에 주소를 바꿀 일은 없다는 전제).
 */
import type { ReactNode } from "react";
import type { BusinessProfile } from "../../engine/match-engine";
import type { DirectoryStatus } from "../../funding/source-directory";
import type { VerdictResult } from "../../ai/verdict";
import type { DocumentPrefillResult } from "../../documents/types";
import type { SourceHealth } from "../../serve/source-health";
import type { DiagnoseItem } from "./PolicyMatchScreen";

/** `POST {endpoints.documentPrefill}` 응답 — 서류를 읽은 결과 또는 실패 사유. */
export type DocumentPrefillResponse =
  | { success: true; data: DocumentPrefillResult }
  | { success: false; error: { code: string; message: string } };

export type PolicyMatchEndpoints = {
  fundingMap: string;            // POST
  announcements: string;         // GET ?q&status&page | ?dedupKey
  announcement: (id: string, opts?: { noAi?: boolean }) => string; // GET
  diagnose: string;              // POST
  sources?: string;              // GET — 없으면 「수집원 현황」 판 미표시(랩·컨설턴트 앱은 안 넘긴다, ERP는 관리자에게만)
  verdict?: string;              // POST — 없으면 「AI 판정」 단추 미표시
  breakthrough?: string;         // POST — 없으면 「돌파구」 미표시
  askInstructor?: string;        // POST — 없으면 「자료실에 질문 저장」 미표시
  sync?: string;                 // POST — 없으면 「지금 새로 받아오기」 미표시
  prefill?: string;              // GET ?query= — 없으면 고객 검색 칸 미표시
  /**
   * POST multipart — 필드 `files`(여러 개) + 고객을 불러온 상태면 `customerKey`.
   * 응답은 `DocumentPrefillResponse`. 없으면 서류 올리기 칸 미표시.
   */
  documentPrefill?: string;
  /**
   * 판정 피드백(「이 판정이 맞나요?」) — GET(읽기)·POST(보내기)·DELETE(되돌리기).
   * ERP 3칸 화면에서만 쓰며, 안 넘기면 판정 피드백 구역을 그리지 않는다.
   */
  verdictFeedback?: string;
};

/**
 * 화면(사업자 정보 입력 카드)에서 온 프로필이라는 표시 — 2026-09-23 사용자 결정.
 * 서버는 이 표시가 있을 때만 화면 값으로 이번 진단을 돌리고(저장된 고객 정보는 바꾸지 않는다),
 * 표시가 없는 자동 호출은 저장된 고객 정보로 진단한다.
 */
export const SCREEN_PROFILE_SOURCE = "screen" as const;

/** ERP 의 현재 절대경로 그대로 — ERP 껍데기가 이 상수를 넘긴다. */
export const ERP_POLICY_MATCH_ENDPOINTS: PolicyMatchEndpoints = {
  fundingMap: "/api/policy-match/funding-map",
  announcements: "/api/policy-match/announcements",
  announcement: (id, o) => `/api/policy-match/announcements/${encodeURIComponent(id)}${o?.noAi ? "?noAi=1" : ""}`,
  diagnose: "/api/policy-match/diagnose",
  sources: "/api/policy-match/sources",
  verdict: "/api/policy-match/verdict",
  breakthrough: "/api/policy-match/breakthrough",
  askInstructor: "/api/policy-match/ask-instructor",
  sync: "/api/policy-match/sync",
  prefill: "/api/policy-match/prefill",
  documentPrefill: "/api/policy-match/document-prefill",
  verdictFeedback: "/api/policy-match/verdict-feedback",
};

export type VerdictFeedbackContext = {
  announcementId: string;
  title: string;
  item: DiagnoseItem | null;              // 규칙 판정(등급·검사 수) — 지도 카드는 못 찾으면 null
  aiVerdict: VerdictResult | null;        // AI 판정(있을 때)
  profile: BusinessProfile | null;
  /**
   * 어느 자리에서 눌렀나 — `"card"`(목록 카드) · `"detail"`(상세 머리) · `"map"`(자금 조달 지도 카드).
   *
   * ★`"map"` 은 2026-09-07 P4 에서 더했다: 진단 결과의 **기본 보기가 지도**인데 지도 카드에는
   *  피드백 단추가 아예 없어(목록 모드에만 있었다) 랩의 핵심 기능이 「목록·상세」 탭 뒤에 숨어
   *  있었다(승인 시안 `2026-09-04-policy-lab-preview.html` 297·344~393줄은 지도 카드마다 단추를 둔다).
   */
  place: "card" | "detail" | "map";
};

export type PolicyMatchSlots = {
  /**
   * 판정 피드백 단추(랩만) — **세 자리**에 같은 조각이 들어간다: 목록 카드 아래(`place:"card"`)·
   * 상세 머리(`"detail"`)·**자금 조달 지도의 공고 카드 바닥**(`"map"` — 기본 보기가 지도다).
   * 없으면 세 자리 모두 아무것도 안 그린다.
   */
  verdictFeedback?: (ctx: VerdictFeedbackContext) => ReactNode;
  /** 수집원 현황 상단 오른쪽 단추 자리(랩: 「빠진 수집원 신고」). */
  sourcesActions?: ReactNode;
  /** 수집원 현황 위 요약 카드 자리(랩: StatCard 4개). */
  sourcesHeader?: (summary: SourcesSummary) => ReactNode;
};

/** ERP 3칸 화면이 알림(채우기·판정 피드백·되돌리기)을 앱 알림 시스템에 넘길 때의 모양. */
export type PolicyMatchToast = {
  tone: "success" | "info" | "error";
  message: string;
  undo?: { label: string; onClick: () => void };
};

export type PolicyMatchFeatures = {
  /** 엑셀 내려받기 — 없으면 단추 미표시. ERP 는 downloadSheet 를 넘긴다. */
  exportSources?: (rows: DirectoryRow[], fileName: string) => Promise<void>;
  /** 응답 오류를 사람 말로 — 기본은 ERP 규약(errMsg). 일루아 DetailPanel 사본과의 차이 11줄이 이 한 축이다. */
  parseError?: (res: Response, body: unknown) => string;
  /** ERP 화면 오른쪽 아래 잠금 단추 여백(`pr-14`). 기본 "" */
  sourcesTrailingPaddingClass?: string;
  /**
   * 상세를 열면 서버가 AI 구조화를 시작하는 앱(ERP)이면 true(기본). 저장된 구조만 주는 앱(랩)은
   * false — 「읽는 중」 폴링·안내를 하지 않되 AI 판정 단추는 endpoints.verdict 로 따로 결정한다.
   */
  serverStructurizes?: boolean;
  /**
   * 서류 올리기 안내 방식. `"attach"`(기본, ERP·컨설턴트 앱)는 「고객을 불러온 상태면 올린 서류를 그 고객
   * 자료에 붙여 둡니다」, `"lab"`(랩)은 「서류를 저장하지 않아요. 사진·스캔본은 글자 있는 PDF로 올려 주세요」
   * 안내와 사진 형식 카드의 「글자 있는 PDF로」 표시. `endpoints.documentPrefill` 이 있을 때만 쓴다.
   */
  documentPrefillMode?: "attach" | "lab";
  /**
   * 출처(수집원) 이름표·「같은 공고 N건(수집원별)」을 보일지 — 수집원 자료는 관리자만 본다
   * (2026-10-07 사장님 결정). 기본 false. ERP 는 관리자에게만 true, 랩·컨설턴트 앱은 넘기지 않는다.
   */
  showSourceNames?: boolean;
  /**
   * 입력한 회사 정보를 새로 고침 복원용으로 sessionStorage 에 둘 때 쓰는 **사용자 구분값**(로그인한 사용자 id).
   * 같은 탭에서 로그아웃 뒤 다른 사람이 들어와도 앞사람의 고객 정보가 되살아나지 않게 사용자마다 칸을 나눈다
   * (2026-10-07 독립 리뷰 P1). 안 넘기면 저장·복원을 아예 하지 않는다.
   */
  profileStorageScope?: string;
  /**
   * ERP 전용 한 화면 3칸 배치(업체 조건 · 맞는 정책 · 2탭 상세 「판정」「공고」 + 판정 피드백).
   * 기본 false — 넘기지 않으면 일루아·정책 랩의 기존 2단계 화면이 글자 하나 바뀌지 않고 그대로 동작한다.
   */
  erpThreePane?: boolean;
  /**
   * ERP 3칸 화면의 알림(칸 채우기·판정 피드백·되돌리기)을 앱의 토스트에 이어 줄 때 넘긴다.
   * 안 넘기면 화면 안의 인라인 알림 띠로 보여 준다.
   */
  onToast?: (toast: PolicyMatchToast) => void;
};

/**
 * 수집원 현황 표 한 줄 — `GET {endpoints.sources}` 응답의 `data.entries[]` 모양 그대로.
 * 판정 통로 코어(`serve/sources-summary`)가 만드는 값과 **같은 모양**이어야 한다.
 */
export interface DirectoryRow {
  id?: string;
  label: string;
  url: string;
  status: DirectoryStatus;
  note: string;
  count: number;
  lastSaved: number | null;
  lastError: string | null;
  /** 쪽수 상한에 걸렸는지. note 에 넣지 않는다 — note 가 있으면 회차 건수가 가려진다. null 은 모름. */
  hitCap?: boolean | null;
  /** 며칠째 멈췄는지·새 글이 없는지. 서버가 안 주는 앱도 있다. */
  health?: SourceHealth;
}

/**
 * 수집원 현황 머리 요약 — `GET {endpoints.sources}` 응답의 `data.summary` 모양 그대로.
 * 여섯 상태의 개수 + 마지막 회차 시각 + 마지막 꼬리(본문·첨부 채움) 시각.
 */
export interface SourcesSummary {
  connected: number;
  waiting: number;
  candidate: number;
  blocked: number;
  error: number;
  excluded: number;
  lastRanAt: string | null;
  /** 꼬리(본문·첨부 채움)는 회차와 따로 10분 틱마다 돈다 — 회차 시각으로는 그 진행이 안 보인다. */
  lastTailAt: string | null;
  stopped?: number;
  quiet?: number;
  /** 기계가 글을 못 읽어 사람이 원문을 봐야 하는 열린 공고 수. 목록은 앱이 엑셀 둘째 시트로 붙인다 — 안 붙이는 앱은 넘기지 않는다. */
  manualCheck?: number;
}
