// scripts/propagate/failure-report.mjs 의 타입 — `npm run typecheck` 가 시험 파일을 검사할 수 있게.
// (왜 `.d.mts` 를 따로 두는지는 watch-deploy.d.mts 머리주석과 같다 — 구현은 `.mjs` 한 곳뿐이다.)

export declare const APP_IDS: string[];
export declare const STAGES: string[];
export declare const LIMITS: { step: number; error: number; cause: number; subject: number };

/** ERP 알림 통로의 `report` 칸 — 이 여덟 칸 말고는 없다(모르는 칸이 하나만 있어도 ERP 가 400) */
export interface FailureReport {
  app: string;
  stage?: "prepare" | "push" | "artifact" | "deploy";
  step?: string;
  error?: string;
  cause?: string;
  commit?: string;
  subject?: string;
  appCommit?: string;
}

export interface ReportInputs {
  app?: string;
  /** 패키지 커밋 SHA(PKG_SHA) */
  pkgSha?: string;
  /** 패키지 커밋 제목(PKG_SUBJECT) */
  pkgSubject?: string;
  /** 패키지 커밋 본문(`git log -1 --format=%b`) — 제목이 합침 커밋일 때만 쓴다 */
  pkgBody?: string;
  /** 읽어 낸 meta.json — 개체가 아니면(null 포함) 「못 읽음」으로 본다 */
  meta?: unknown;
  /** 밀기 단계가 남긴 사유 글(PROPAGATE_ERROR_FILE 의 끝부분) */
  errText?: string;
  /** 봇이 민 앱 커밋(APP_COMMIT) — deploy 만 쓴다 */
  appCommit?: string;
}

/** 제어문자(C0·DEL·C1)→공백 → 공백 접기 → 양끝 다듬기. 글자가 아니면 빈 문자열 */
export declare function collapse(value: unknown): string;
/** collapse 한 뒤 `max` 자로 자른다 */
export declare function cleanText(value: unknown, max: number): string;
/** 합침 커밋의 제목(`Merge pull request #…`)인가 */
export declare function isMergeSubject(subject: unknown): boolean;
/** 합침 커밋 제목이면 본문 첫 비지 않은 줄로 바꾼다(없으면 원래 제목) */
export declare function pickSubject(subject: unknown, body: unknown): string;
/** report 칸을 만든다 — 순수 함수 */
export declare function buildReport(mode: "failed" | "deploy", inputs?: ReportInputs): FailureReport;
/** meta.json 을 읽는다. 없음·보통 파일 아님·너무 큼·JSON 아님·개체 아님이면 null */
export declare function readMeta(file: string): Record<string, unknown> | null;
/** 사유 파일의 끝 8KB. 없으면 빈 글 */
export declare function readErrFile(file: string): string;
