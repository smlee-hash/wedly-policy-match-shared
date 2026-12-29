/**
 * 공고 요약(view=brief)의 응답 모양 — 화면이 서버 코드 없이 가져다 쓴다(NO.1061).
 * 공고를 다시 검색하지 않고 바로 안내·신청할 수 있게 핵심 내용·조건·필요한 자료·원문을 한 번에 담는다.
 */
import type { ActionPlanView } from "../../engine/action-plan";
import type { RequiredDoc } from "../../engine/required-docs";
import type { PolicyAttachment } from "../../engine/types";
import type { DocsSummary, TrackedDoc } from "./docs-status";

/**
 * 필요한 자료를 어디서 읽었나.
 * announcement=이 공고 정리본, gov24=보조금24 구비서류, sibling=같은 사업의 다른 공고,
 * none-needed=따로 낼 서류 없음(보조금24 표기), basic=공고에 목록이 없어 기본 서류로 대신함(공고에 적힌 것이 아님).
 */
export type BriefDocsFrom = "announcement" | "gov24" | "sibling" | "none-needed" | "basic";

export type BriefDoc = Pick<RequiredDoc, "label" | "by" | "when">;

export interface PolicyBrief {
  bucketKey: string;
  title: string;
  agency: string;
  category: string;
  /** 공고 원문 주소. */
  url: string;
  /** 마감 — KST 날짜(YYYY-MM-DD). null = 상시. */
  applyEnd: string | null;
  dDay: number | null;
  /** 서류 준비 마감 — 공고 마감 14일 전(쉬는 날이면 앞 영업일). 상시는 null. */
  docsDue: string | null;
  /** 기업 부담 — 자부담이 있는 현금 지원일 때 공고에 적힌 그 문장. 그 밖이거나 문장이 없으면 "". */
  burden: string;
  /** 접수 기간 원문(「2026.12.01 ~ 예산 소진 시」). 아래 글은 모르면 모두 "" — 화면은 빈 줄을 그리지 않는다. */
  applyPeriod: string;
  benefit: string;
  amount: string;
  purpose: string;
  target: string;
  scaleItems: string[];
  conditions: { label: string; text: string }[];
  /** 사람이 확인할 조건 원문. */
  humanCheck: string[];
  applyMethod: string;
  contact: string;
  /** 접수 사이트 — 공고 원문과 같으면 "". */
  receiptUrl: string;
  attachments: PolicyAttachment[];
  docs: BriefDoc[];
  docsFrom: BriefDocsFrom;
  supportType: string;
}

export interface BriefDocCounts {
  have: number;
  check: number;
  need: number;
  /** 해당할 때만 내는 서류 중 없는 것. */
  needIf: number;
  write: number;
}

/** 업체 자료를 볼 수 있나 — ok, 사업자번호가 없어 못 찾음, 이 앱이 첨부를 읽지 않음. */
export type BriefFilesState = "ok" | "no-bizno" | "off";

/** 업체 표에 붙일 한 줄 — files 가 "ok" 가 아니면 수를 믿을 수 없다(화면은 수 대신 까닭을 적는다). */
export interface BriefCompanyRow {
  customerKey: string;
  files: BriefFilesState;
  counts: BriefDocCounts;
  /** 고객에게 받을 자료 이름(조건 없는 것만). */
  need: string[];
  /** 서류 준비 요약. */
  ready: DocsSummary;
}

/** 업체 하나의 자료 목록. */
export interface BriefCompanyDocs {
  customerKey: string;
  companyName: string;
  files: BriefFilesState;
  items: TrackedDoc[];
  unknownFiles: number;
  ready: DocsSummary;
}

/** 공고 하나 — 업체를 고르면 company, 안 고르면 보는 범위의 해당 업체 전부(companies). */
export interface PolicyBriefView {
  brief: PolicyBrief;
  companies: BriefCompanyRow[];
  company: BriefCompanyDocs | null;
  /** 고른 업체의 실행 계획 — 업체를 안 골랐거나 이 앱이 실행 계획을 쓰지 않으면 null. */
  plan: ActionPlanView | null;
}
