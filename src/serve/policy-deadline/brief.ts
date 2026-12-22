/**
 * 공고 요약(view=brief) — 공고 하나의 핵심 내용·조건·필요한 자료·원문과, 업체마다 이미 가진 자료·받을 자료(NO.1061).
 *
 * 새로 저장하지 않는다. 공고 정리본·출처 원 응답·업체 첨부를 펼칠 때 읽어 맞춘다. 모르는 칸은 빈 글로 두고 지어내지 않는다 —
 * 공고에 서류 목록이 없어 기본 서류로 대신한 때는 `docsFrom: "basic"` 으로 밝힌다.
 */
import { basicDocs, docCounts, dropHtmlTags, matchCompanyDocs, parseRequiredDocs, saysNoDocs, shownWhen, type HeldFile, type RequiredDoc } from "../../engine/required-docs";
import { AI_READ_STATE_NOTE_PREFIXES, conditionLabelOf, type AnnouncementStructure } from "../../engine/structure-types";
import { hasStoredSummary, pickRaw, readAttachments, stripTags } from "../announcement-detail";
import type { BriefCompanyDocs, BriefCompanyRow, BriefDocsFrom, BriefFilesState, PolicyBrief, PolicyBriefView } from "./brief-types";
import { isRealBizno } from "./company-files";
import { kstDateKey } from "./kst";
import { bucketMetaOf } from "./read";
import { readScope, scopeAllows, type DeadlineScope } from "./scope";
import type { BriefAnnouncementRow, DeadlineBucket, ReadCompany, ReadSource } from "./types";

/** 묶음에 공고가 많아도 이만큼만 읽는다(대표 먼저). */
const MAX_ANNOUNCEMENTS = 10;

/** 출처마다 이름이 다른 원 응답 칸 — 앞에서부터 처음 채워진 것을 쓴다. */
const RAW = {
  benefit: ["지원내용"],
  purpose: ["서비스목적", "서비스목적요약"],
  target: ["지원대상"],
  period: ["신청기한"],
  applyMethod: ["reqstMthPapersCn", "신청방법"],
  contact: ["refrncNm", "문의처", "전화문의", "prch_cnpl_no"],
  receipt: ["온라인신청사이트URL", "rceptEngnHmpgUrl", "applyUrl", "biz_gdnc_url"],
  documents: ["구비서류"],
} as const;

/** 창업지원(K-Startup)은 신청 방법이 칸마다 나뉘어 온다. */
const KSTARTUP_APPLY = [
  ["온라인", "aply_mthd_onli_rcpt_istc"],
  ["이메일", "aply_mthd_eml_rcpt_istc"],
  ["방문", "aply_mthd_vst_rcpt_istc"],
  ["우편", "aply_mthd_pssr_rcpt_istc"],
] as const;

/** 줄은 살리고 꾸밈(HTML)만 걷는다 — 보조금24 글은 줄마다 항목이 나뉘어 있다. */
const cleanLines = (value: string): string =>
  dropHtmlTags(value.replace(/<br\s*\/?>/gi, "\n")).replace(/</g, "&lt;").split(/\r?\n/).map(stripTags).filter(Boolean).join("\n");

const rawText = (row: BriefAnnouncementRow | undefined, keys: readonly string[]): string => (row ? pickRaw(row.raw, keys, cleanLines) : "");

const firstOf = (...values: (string | null | undefined)[]): string => values.map((v) => v?.trim() ?? "").find(Boolean) ?? "";

// 칸 전체가 주소면 그대로(물음표 뒤 한글도 주소다), 글 속 주소면 한글·괄호 앞까지만.
const URL_ONLY = /^(?:https?:\/\/|www\.)[^\s/?#가-힣()]+(?:[/?#][^\s|,;"'<>]*)?$/i;
const URL_IN_TEXT = /(?:https?:\/\/|www\.)[^\s|,;"'<>()（）[\]」』가-힣]+/i;

/** 글에서 처음 나오는 http(s) 주소. 「www.」로 시작하면 https 를 붙인다. 없으면 "". */
function webUrlOf(value: string): string {
  const text = value.trim();
  const found = (URL_ONLY.test(text) ? text : (URL_IN_TEXT.exec(text)?.[0] ?? "")).replace(/[.:·]+$/, "");
  return /^www\./i.test(found) ? `https://${found}` : found;
}

function applyMethodOf(row: BriefAnnouncementRow | undefined): string {
  const parts = KSTARTUP_APPLY.flatMap(([label, key]) => {
    const value = rawText(row, [key]);
    return value ? [`${label}: ${value}`] : [];
  });
  return rawText(row, RAW.applyMethod) || parts.join("\n");
}

function contactOf(row: BriefAnnouncementRow | undefined): string {
  return rawText(row, RAW.contact) || [rawText(row, ["managerName"]), rawText(row, ["managerTel"])].filter(Boolean).join(" ");
}

/** 정리가 끝난 공고의 정리본. 정리 전이면 null. */
function structureOf(row: BriefAnnouncementRow | undefined): Partial<AnnouncementStructure> | null {
  if (!row || !hasStoredSummary(row) || !row.structure || typeof row.structure !== "object" || Array.isArray(row.structure)) return null;
  return row.structure as Partial<AnnouncementStructure>;
}

const textsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean) : [];

/** 한 공고에 적힌 서류 — 정리본, 없으면 보조금24 구비서류. 적힌 것이 없으면 null(모름), 낼 것이 없다고 적혔으면 none-needed. */
function writtenDocs(row: BriefAnnouncementRow): { docs: RequiredDoc[]; from: "announcement" | "gov24" | "none-needed" } | null {
  const listed = textsOf(structureOf(row)?.documents);
  const gov24 = rawText(row, RAW.documents);
  const sources = [[listed, "announcement"], [gov24 ? [gov24] : [], "gov24"]] as const;
  for (const [lines, from] of sources) {
    const docs = parseRequiredDocs(lines.filter((line) => !saysNoDocs(line)));
    if (docs.length) return { docs, from };
  }
  return [...listed, gov24].some((line) => line && saysNoDocs(line)) ? { docs: [], from: "none-needed" } : null;
}

/** 필요한 자료 — 대표 공고 → 같은 사업의 다른 공고 → 기본 서류. */
function requiredDocsOf(rows: readonly BriefAnnouncementRow[], bucket: DeadlineBucket): { docs: RequiredDoc[]; from: BriefDocsFrom } {
  for (const row of rows) {
    const found = writtenDocs(row);
    if (!found) continue;
    if (row.id === bucket.repAnnouncementId) return found;
    // 다른 공고가 「낼 서류 없음」이어도 이 공고까지 없다고 단정하지 않는다.
    if (found.docs.length) return { docs: found.docs, from: "sibling" };
  }
  return { docs: basicDocs(bucket.category), from: "basic" };
}

function conditionsOf(structure: Partial<AnnouncementStructure> | null): PolicyBrief["conditions"] {
  const seen = new Set<string>();
  return (Array.isArray(structure?.conditions) ? structure.conditions : []).flatMap((c) => {
    const text = typeof c?.rawText === "string" ? c.rawText.trim() : "";
    if (!text || seen.has(text)) return [];
    seen.add(text);
    return [{ label: conditionLabelOf(c.key), text }];
  });
}

function briefOf(bucket: DeadlineBucket, rows: readonly BriefAnnouncementRow[], docs: { docs: RequiredDoc[]; from: BriefDocsFrom }, now: Date, attachmentRoute: boolean): PolicyBrief {
  const meta = bucketMetaOf(bucket, now);
  const rep = rows.find((r) => r.id === bucket.repAnnouncementId);
  const structure = structureOf(rep) ?? rows.map(structureOf).find((s) => s !== null) ?? null;
  const summary = structure?.aiSummary;
  const receiptUrl = webUrlOf(rawText(rep, RAW.receipt));
  return {
    bucketKey: bucket.bucketKey,
    title: bucket.title,
    agency: bucket.agency,
    category: bucket.category,
    url: bucket.url,
    applyEnd: meta.applyEnd,
    dDay: meta.dDay,
    applyPeriod: firstOf(rep?.applyPeriodText, rawText(rep, RAW.period)),
    benefit: firstOf(structure?.benefitSummary, rawText(rep, RAW.benefit), bucket.summary, rep?.summary),
    amount: firstOf(bucket.amountText, structure?.supportAmountText, rep?.amountText),
    purpose: firstOf(summary?.purpose, rawText(rep, RAW.purpose)),
    target: firstOf(summary?.target, rawText(rep, RAW.target), rep?.targetText),
    scaleItems: textsOf(summary?.scaleItems),
    conditions: conditionsOf(structure),
    humanCheck: textsOf(structure?.humanCheck).filter((line) => !AI_READ_STATE_NOTE_PREFIXES.some((head) => line.startsWith(head))),
    applyMethod: applyMethodOf(rep),
    contact: contactOf(rep),
    receiptUrl: receiptUrl === bucket.url ? "" : receiptUrl,
    // 전용 통로로만 받는 첨부는 통로가 없는 앱에서 공고 원문으로 보낸다(눌러도 안 열리는 단추를 만들지 않는다).
    attachments: rep ? readAttachments(rep.attachments, rep.id, attachmentRoute ? undefined : () => bucket.url) : [],
    docs: docs.docs.map((doc) => ({ label: doc.label, by: doc.by, when: shownWhen(doc) })),
    docsFrom: docs.from,
    supportType: meta.supportType ?? "",
  };
}

const biznoOf = (company: ReadCompany): string => {
  const bizno = company.customerKey.startsWith("b:") ? company.customerKey.slice(2) : "";
  return isRealBizno(bizno) ? bizno : "";
};

/** 업체마다 자료 맞추기 — 첨부 자리가 없거나 사업자번호가 없으면 「받을 자료」를 세지 않고 까닭을 남긴다. */
async function companyDocs(companies: readonly ReadCompany[], docs: readonly RequiredDoc[], now: Date, src: ReadSource): Promise<BriefCompanyDocs[]> {
  const files = src.companyFiles ? await src.companyFiles(companies.map(biznoOf).filter(Boolean)) : new Map<string, HeldFile[]>();
  const today = kstDateKey(now).replaceAll("-", "");
  return companies.map((company) => {
    const bizno = biznoOf(company);
    const state: BriefFilesState = !src.companyFiles ? "off" : bizno ? "ok" : "no-bizno";
    const found = matchCompanyDocs(docs, files.get(bizno) ?? [], { name: company.companyName, bizno }, today);
    return { customerKey: company.customerKey, companyName: company.companyName, files: state, ...found };
  });
}

function rowOf(docs: BriefCompanyDocs): BriefCompanyRow {
  return {
    customerKey: docs.customerKey,
    files: docs.files,
    counts: docCounts(docs),
    need: docs.items.filter((item) => item.state === "need" && !item.when).map((item) => item.label),
  };
}

/**
 * 공고 하나의 요약. 업체(customerKey)를 주면 그 업체의 자료 목록을, 안 주면 보는 범위의 해당 업체마다 한 줄을 함께 싣는다.
 * 없는 묶음이거나 범위 밖 업체면 null(통로가 404) — 첨부에는 신분증 같은 개인정보가 있어 범위를 먼저 가린다.
 */
export async function readPolicyBrief(
  scope: DeadlineScope,
  q: { bucketKey: string; customerKey?: string },
  now: Date,
  src: ReadSource,
  opts: { attachmentRoute?: boolean } = {},
): Promise<PolicyBriefView | null> {
  let companies: ReadCompany[];
  let keys: string[] | null;
  if (q.customerKey !== undefined) {
    companies = (await src.companies({ customerKeys: [q.customerKey] })).filter((c) => scopeAllows(scope, c));
    if (companies.length === 0) return null;
    keys = [q.customerKey];
  } else ({ companies, keys } = await readScope(scope, src));

  const [bucket] = await src.buckets([q.bucketKey]);
  if (!bucket) return null;
  const ids = [...new Set([bucket.repAnnouncementId, ...bucket.announcementIds])].slice(0, MAX_ANNOUNCEMENTS);
  const [found, matches] = await Promise.all([
    src.announcements?.(ids) ?? [],
    q.customerKey === undefined && companies.length ? src.matches({ customerKeys: keys, bucketKeys: [q.bucketKey] }) : [],
  ]);
  // DB 는 순서를 지키지 않는다 — 대표 먼저로 다시 놓는다.
  const rows = ids.flatMap((id) => found.filter((row) => row.id === id));
  const docs = requiredDocsOf(rows, bucket);
  const brief = briefOf(bucket, rows, docs, now, opts.attachmentRoute === true);

  if (q.customerKey !== undefined) {
    const [company] = await companyDocs(companies, docs.docs, now, src);
    return { brief, companies: [], company: company ?? null };
  }
  const matched = new Set(matches.map((m) => m.customerKey));
  const listed = await companyDocs(companies.filter((c) => matched.has(c.customerKey)), docs.docs, now, src);
  return { brief, companies: listed.map(rowOf), company: null };
}
