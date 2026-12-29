/**
 * 업체 × 정책마다 필요한 서류를 업체 첨부·담당자 표시와 맞춘다(NO.1061).
 * 공고 요약·오늘 안내·서류 준비 보기가 같은 결과를 쓰도록 여기 한 곳에서 센다.
 */
import { docStillValid, matchCompanyDocs, type HeldFile, type RequiredDoc } from "../../engine/required-docs";
import type { IsDayOff } from "./business-days";
import type { BriefCompanyDocs, BriefDocsFrom, BriefFilesState } from "./brief-types";
import { isRealBizno } from "./company-files";
import { docsDueOf } from "./docs-due";
import { docsSummaryOf, trackDocs } from "./docs-status";
import { kstDateKey } from "./kst";
import type { CommonMarks, DocMark, ReadSource, StoredDocMark } from "./types";

export interface RequiredDocs {
  docs: RequiredDoc[];
  from: BriefDocsFrom;
}

export interface DocsTarget {
  company: { customerKey: string; companyName: string };
  bucketKey: string;
  /** 공고 마감 — KST 날짜(YYYY-MM-DD). 상시는 null. */
  applyEnd: string | null;
  required: RequiredDocs;
}

const biznoOf = (customerKey: string): string => {
  const bizno = customerKey.startsWith("b:") ? customerKey.slice(2) : "";
  return isRealBizno(bizno) ? bizno : "";
};

const targetId = (customerKey: string, bucketKey: string): string => JSON.stringify([customerKey, bucketKey]);

function marksByTarget(rows: readonly StoredDocMark[]): Map<string, Map<string, DocMark>> {
  const byTarget = new Map<string, Map<string, DocMark>>();
  for (const row of rows) {
    if (row.state === "none") continue;
    const id = targetId(row.customerKey, row.bucketKey);
    const marks = byTarget.get(id) ?? new Map<string, DocMark>();
    byTarget.set(id, marks.set(row.docKey, row.state));
  }
  return byTarget;
}

/** 미리 받아 둔 공통 서류는 이 정책에서도 받은 것이다. 낼 수 있는 기간이 지난 증명서만 이 정책에서 다시 받는다. */
function withCommon(own: ReadonlyMap<string, DocMark> | undefined, common: ReadonlyMap<string, string> | undefined, ymd: string): Map<string, DocMark> {
  const marks = new Map(own);
  for (const [docKey, gotOn] of common ?? []) {
    if (marks.get(docKey) !== "skip" && docStillValid(docKey, gotOn.replaceAll("-", ""), ymd)) marks.set(docKey, "ready");
  }
  return marks;
}

/** targets 와 같은 순서로 돌려준다. 첨부 자리가 없거나 사업자번호가 없으면 files 에 까닭을 남긴다. */
export async function companyDocsOf(targets: readonly DocsTarget[], src: ReadSource, now: Date, isDayOff: IsDayOff): Promise<BriefCompanyDocs[]> {
  if (targets.length === 0) return [];
  const companies = [...new Map(targets.map((t) => [t.company.customerKey, t.company])).values()];
  const [files, marks, common] = await Promise.all([
    src.companyFiles?.(companies.map((c) => biznoOf(c.customerKey)).filter(Boolean)) ?? new Map<string, HeldFile[]>(),
    src.docMarks?.(companies, [...new Set(targets.map((t) => t.bucketKey))]) ?? [],
    src.commonMarks?.(companies) ?? (new Map() as CommonMarks),
  ]);
  const marked = marksByTarget(marks);
  const today = kstDateKey(now);
  const ymd = today.replaceAll("-", "");
  return targets.map(({ company, bucketKey, applyEnd, required }) => {
    const bizno = biznoOf(company.customerKey);
    const state: BriefFilesState = !src.companyFiles ? "off" : bizno ? "ok" : "no-bizno";
    const found = matchCompanyDocs(required.docs, files.get(bizno) ?? [], { name: company.companyName, bizno }, ymd);
    const own = marked.get(targetId(company.customerKey, bucketKey));
    const items = trackDocs({ items: found.items, marks: withCommon(own, common.get(company.customerKey), ymd), from: required.from });
    return {
      customerKey: company.customerKey,
      companyName: company.companyName,
      files: state,
      items,
      unknownFiles: found.unknownFiles,
      ready: docsSummaryOf({ items, due: docsDueOf(applyEnd, isDayOff), today, isDayOff }),
    };
  });
}
