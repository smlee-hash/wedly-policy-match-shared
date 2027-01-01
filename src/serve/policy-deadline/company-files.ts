/**
 * 업체가 이미 낸 자료(첨부 파일) 읽기 — 공고의 필요한 자료와 맞춰 볼 이름·갈래·날짜만 싣는다(NO.1061).
 *
 * 첨부는 고객 표 세 곳(정부지원금·경정청구·고용지원금)의 줄에 흩어져 있어 사업자번호로 함께 찾는다. 두 앱이 같은 DB 를 쓴다.
 * 누가 어느 업체를 볼 수 있는지는 부르는 쪽(`readPolicyBrief`)이 먼저 가린다 — 여기는 받은 번호만 찾는다.
 */
import type { HeldFile } from "../../engine/required-docs";

/** 두 앱의 Prisma 클라이언트가 그대로 맞는 모양. */
export interface CompanyFilesDb {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): PromiseLike<T>;
}

/** [표, 사업자번호 칸] — 칸마다 숫자만 남긴 값의 색인이 있다(ERP create-customer-360-lookup-indexes.sql). */
const TABLES = [
  ["PolicyFundEntry", "04사업자번호"],
  ["TaxAmendmentEntry", "15사업자번호"],
  ["LaborSubsidyEntry", "사업자번호"],
] as const;

/** 첨부 이름 정리가 파일마다 남긴 기록의 열쇠 머리(ERP attachment-auto-name). */
const NAME_META_PREFIX = "attachment-name:file:v1:";
/** 옛 파일의 종류만 읽어 둔 기록의 열쇠 머리(ERP file-kinds) — 이름은 바꾸지 않은 파일이다. */
const TYPE_META_PREFIX = "attachment-type:file:v1:";
/** 택스봇 원본 출처 캐시 열쇠 머리(ERP taxbot-source). */
const TAXBOT_SOURCE_PREFIX = "funding-customer-source:";
/** 고객 통합 파일함 캐시 열쇠 머리(ERP secstore). */
const SECSTORE_PREFIX = "secstore:";
const SYSTEM_SOURCE = /^subsidy-report-app$|modusign/;
const SYSTEM_UPLOAD = /\/api\/upload\/(?:report|modusign)-/;
const OUR_HOST = /(^|\.)(up\.railway\.app|wedly\.kr)$/;

/** 리포트 DB(`SubsidyReportEntry`)는 사업자번호 칸 이름이 행마다 셋 중 하나다. */
function subsidyReportSql(): string {
  const f15 = `regexp_replace(coalesce(data->>'15사업자번호', ''), '[^0-9]', '', 'g')`;
  const f04 = `regexp_replace(coalesce(data->>'04사업자번호', ''), '[^0-9]', '', 'g')`;
  const f0 = `regexp_replace(coalesce(data->>'사업자번호', ''), '[^0-9]', '', 'g')`;
  const bizno = `COALESCE(NULLIF(${f15}, ''), NULLIF(${f04}, ''), ${f0})`;
  return `SELECT ${bizno} AS "bizno", (
    SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(data) AS e
     WHERE e.key IN ('_files', '_hiddenFileUrls') OR (left(e.key, 1) <> '_' AND e.value::text LIKE '%url%')
  ) AS "slots" FROM "SubsidyReportEntry" WHERE (${f15} = ANY($1::text[]) OR ${f04} = ANY($1::text[]) OR ${f0} = ANY($1::text[])) AND coalesce(data->>'_deletedAt', '') = ''`;
}

/** ISO 날짜 글 → YYYYMMDD. */
function ymdOfIso(raw: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(raw));
  return m ? `${m[1]}${m[2]}${m[3]}` : "";
}

/** 택스봇 문서 본문에서 발급일·작성일(YYYYMMDD)을 뽑는다. */
function issuedYmdInText(raw: unknown): string {
  const body = text(raw);
  if (!body) return "";
  const m = /(?:발급일자?|작성일자?|신고일자?)\s*[:：]?\s*(20\d{2})[.\-년/\s]+(0?[1-9]|1[0-2])[.\-월/\s]+(0?[1-9]|[12]\d|3[01])/.exec(body);
  return m ? `${m[1]}${m[2].padStart(2, "0")}${m[3].padStart(2, "0")}` : "";
}

/** 택스봇 문서의 유효 기준일(docYmd)을 안전하게 정한다.
 * - 본문 발급일·명시 docYmd가 최우선
 * - 파일명에 8자리 날짜가 있으면 비워 matchCompanyDocs가 파일명 날짜를 쓰도록 보존(만료 서류 오판 차단)
 * - 파일명에 귀속연도(예: 2023_법인세신고서)만 있으면 그 해 말일(수집일 상한)을 써서 옛 연도가 유효로 둔갑하지 않게 방지
 * - 날짜/연도가 없는 실시간 수집 서류(사업자등록증명·고용산재신고서 등)는 수집일(collectedYmd)을 발급 기준일로 사용 */
function taxbotDocYmd(doc: Record<string, unknown>, name: string, collectedYmd: string): string {
  const explicit = ymdOfIso(doc.docYmd) || ymdOfIso(doc.issuedAt) || issuedYmdInText(doc.text);
  if (explicit) return explicit;
  const nfc = name.normalize("NFC");
  if (/(?<!\d)(?:20\d{6}|20\d{2}[.\-_]\d{2}[.\-_]\d{2})(?!\d)/.test(nfc)) return "";
  const yearMatches = [...nfc.matchAll(/(?<!\d)(20\d{2})(?!\d)/g)].map((m) => m[1]!);
  if (yearMatches.length > 0) {
    const latestYear = yearMatches.sort().at(-1)!;
    const yearEnd = `${latestYear}1231`;
    return collectedYmd && yearEnd > collectedYmd ? collectedYmd : yearEnd;
  }
  return collectedYmd;
}

/** `JsonCache` 택스봇 출처 값에서 `{ envelope }` 래핑을 벗기고 보유 서류를 뽑는다. 다른 회사로 판정된 문서는 뺀다. */
function taxbotFilesOfCache(rows: readonly { key: string; value: unknown }[]): Map<string, HeldFile[]> {
  const byBiz = new Map<string, Map<string, HeldFile>>();
  for (const row of rows) {
    if (!row.key.startsWith(TAXBOT_SOURCE_PREFIX) || !row.key.includes(":taxbot:")) continue;
    const raw = row.value;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    const val = rec.envelope && typeof rec.envelope === "object" && !Array.isArray(rec.envelope) ? (rec.envelope as Record<string, unknown>) : rec;
    const keyBizno = (row.key.slice(TAXBOT_SOURCE_PREFIX.length).split(":")[0] ?? "").replace(/\D/g, "");
    const valBizno = text(val.bizno).replace(/\D/g, "");
    // 캐시 키의 사업자번호와 본문 사업자번호가 서로 다르면 손상된 행이므로 건너뛴다.
    if (keyBizno && valBizno && keyBizno !== valBizno) continue;
    const bizno = valBizno || keyBizno;
    if (!isRealBizno(bizno)) continue;
    const docs = Array.isArray(val.documents) ? val.documents : [];
    const collectedYmd = ymdOfIso(val.collectedAt);
    let bucket = byBiz.get(bizno);
    if (!bucket) {
      bucket = new Map();
      byBiz.set(bizno, bucket);
    }
    for (const item of docs) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const doc = item as Record<string, unknown>;
      // 여러 사업자가 섞여 소속이 확인되지 않았거나 읽기에 실패한 문서는 보유 서류로 세지 않는다.
      if (doc.identityVerified === false) continue;
      const status = text(doc.status);
      if (status && status !== "read") continue;
      const name = text(doc.name);
      if (!name) continue;
      const id = text(doc.id) || name;
      const key = `${bizno}:${id}`;
      const existing = bucket.get(key);
      if (existing && (existing.uploadedYmd ?? "") >= collectedYmd) continue;
      const docYmd = taxbotDocYmd(doc, name, collectedYmd);
      bucket.set(key, {
        url: "",
        name,
        ...(docYmd ? { docYmd } : {}),
        ...(collectedYmd ? { uploadedYmd: collectedYmd } : {}),
        otherCompany: false,
        system: false,
        fromTaxbot: true,
      });
    }
  }
  return new Map([...byBiz].map(([bizno, files]) => [bizno, [...files.values()]]));
}

/** `JsonCache` 고객 통합 파일함(`secstore:<bizno>:files` 및 `secstore:<bizno>:<section>:files`)에서 파일 목록을 뽑는다. */
function secstoreFilesOfCache(rows: readonly { key: string; value: unknown }[]): Map<string, FoundFile[]> {
  const out = new Map<string, FoundFile[]>();
  for (const row of rows) {
    if (!row.key.startsWith(SECSTORE_PREFIX) || !row.key.endsWith(":files")) continue;
    const bizno = (row.key.split(":")[1] ?? "").replace(/\D/g, "");
    if (!isRealBizno(bizno)) continue;
    const list = listOf(row.value);
    const found: FoundFile[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const file = item as Record<string, unknown>;
      const url = openableFileUrl(text(file.url));
      const name = text(file.fileName) || text(file.name);
      if (!url || !name) continue;
      found.push({
        url,
        name,
        category: text(file.category),
        source: text(file._source),
        at: text(file.at) || text(file.uploadedAt),
      });
    }
    if (found.length) out.set(bizno, [...(out.get(bizno) ?? []), ...found]);
  }
  return out;
}

/**
 * 표 하나의 조회문 — 식을 색인과 글자 그대로 맞춰야 색인을 탄다. 줄 전체 대신 파일이 든 칸만 싣는다.
 * 휴지통에서 되살린 줄은 `_deletedAt` 이 빈 글로 남는다 — 지운 줄로 세지 않는다.
 */
function tableSql(table: string, field: string): string {
  const bizno = `regexp_replace(data->>'${field}', '[^0-9]', '', 'g')`;
  return `SELECT ${bizno} AS "bizno", (
    SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(data) AS e
     WHERE e.key IN ('_files', '_hiddenFileUrls') OR (left(e.key, 1) <> '_' AND e.value::text LIKE '%url%')
  ) AS "slots" FROM "${table}" WHERE ${bizno} = ANY($1::text[]) AND coalesce(data->>'_deletedAt', '') = ''`;
}

/** 칸 값 → 목록. 값은 배열이거나 배열을 적은 글이다. */
function listOf(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim().startsWith("[")) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * 열 수 있는 주소만 — 우리 앱의 파일 주소는 어느 앱에서 올렸든 지금 앱의 `/api/upload/<id>` 로 바꾼다
 * (세 앱이 파일 보관소를 함께 쓴다. 다른 앱 주소로 두면 그 앱에 다시 로그인해야 열린다). 열 수 없는 주소는 "".
 */
export function openableFileUrl(raw: string): string {
  const url = raw.trim();
  if (/^\/(?!\/)/.test(url)) return url;
  if (!/^https?:\/\//i.test(url)) return "";
  try {
    const parsed = new URL(url);
    return OUR_HOST.test(parsed.hostname) && /^\/api\/upload\/[^/]+$/.test(parsed.pathname) ? parsed.pathname : url;
  } catch {
    return "";
  }
}

const uploadIdOf = (url: string): string => /^\/api\/upload\/([^/?#]+)/.exec(url)?.[1] ?? "";

interface FoundFile {
  url: string;
  name: string;
  category: string;
  source: string;
  at: string;
}

/** 한 업체의 줄들 → 파일 목록과 숨김 주소 집합. 어느 줄에서든 숨긴 파일은 빼고, 같은 주소는 한 번만 싣는다. */
function filesOfRows(rows: readonly Record<string, unknown>[]): { files: FoundFile[]; hidden: Set<string> } {
  const hidden = new Set(rows.flatMap((slots) => listOf(slots._hiddenFileUrls).map((u) => openableFileUrl(text(u)))).filter(Boolean));
  const out = new Map<string, FoundFile>();
  for (const slots of rows) {
    for (const [slot, raw] of Object.entries(slots)) {
      if (slot === "_hiddenFileUrls") continue;
      for (const item of listOf(raw)) {
        if (!item || typeof item !== "object") continue;
        const file = item as Record<string, unknown>;
        const url = openableFileUrl(text(file.url));
        if (!url || hidden.has(url) || out.has(url)) continue;
        out.set(url, {
          url,
          name: text(file.fileName) || text(file.name),
          category: text(file.category) || (slot === "_files" ? "" : slot),
          source: text(file._source),
          at: text(file.at) || text(file.uploadedAt),
        });
      }
    }
  }
  return { files: [...out.values()], hidden };
}

const otherCompanyOf = (meta: Record<string, unknown> | undefined): boolean => Array.isArray(meta?.flags) && meta.flags.includes("other-company");

/** 종류만 읽은 기록의 종류. 「모름」·낮은 확신은 없는 것과 같다. */
function readTypeOf(read: Record<string, unknown> | undefined): string {
  const docType = text(read?.docType);
  return docType !== "모름" && read?.confidence !== "low" ? docType : "";
}

function heldFileOf(file: FoundFile, meta: Record<string, unknown> | undefined, read: Record<string, unknown> | undefined): HeldFile {
  const uploaded = /^(\d{4})-(\d{2})-(\d{2})/.exec(file.at);
  // 종류만 읽은 기록은 이름 정리에 종류가 없고 사람이 이름을 바꾸지 않았을 때만 쓴다.
  const typed = text(meta?.docType) || meta?.by === "manual" ? undefined : read;
  const docType = text(meta?.docType) || readTypeOf(typed);
  const docYmd = meta?.dateSource === "document" ? text(meta.ymd) : "";
  return {
    url: file.url,
    name: file.name,
    ...(file.category ? { category: file.category } : {}),
    ...(docType ? { docType } : {}),
    ...(docYmd ? { docYmd } : {}),
    ...(uploaded ? { uploadedYmd: `${uploaded[1]}${uploaded[2]}${uploaded[3]}` } : {}),
    otherCompany: otherCompanyOf(meta) || otherCompanyOf(typed),
    system: SYSTEM_SOURCE.test(file.source) || SYSTEM_UPLOAD.test(file.url),
  };
}

/** 숫자 10자리이고 같은 숫자 반복(0000000000 같은 자리 채움)이 아닌 사업자번호인가 — 자리 채움 번호로 묶으면 서로 다른 업체의 파일이 섞인다. */
export const isRealBizno = (v: string): boolean => /^\d{10}$/.test(v) && !/^(\d)\1{9}$/.test(v);

/** 사업자번호(숫자만)마다 가진 파일. 파일이 없는 업체는 열쇠가 없다. 번호가 없으면 DB 를 부르지 않는다. */
export async function readCompanyFiles(db: CompanyFilesDb, biznos: readonly string[]): Promise<Map<string, HeldFile[]>> {
  const wanted = [...new Set(biznos.filter(isRealBizno))];
  const out = new Map<string, HeldFile[]>();
  if (wanted.length === 0) return out;

  const [tableResults, reportRows, extraCacheRows] = await Promise.all([
    Promise.all(TABLES.map(([table, field]) => db.$queryRawUnsafe<{ bizno: string; slots: unknown }[]>(tableSql(table, field), wanted))),
    Promise.resolve()
      .then(() => db.$queryRawUnsafe<{ bizno: string; slots: unknown }[]>(subsidyReportSql(), wanted))
      .catch(() => [] as { bizno: string; slots: unknown }[]),
    Promise.resolve()
      .then(() =>
        db.$queryRawUnsafe<{ key: string; value: unknown }[]>(
          `SELECT "key", "value" FROM "JsonCache" WHERE "key" LIKE ANY($1::text[])`,
          wanted.flatMap((bizno) => [`${TAXBOT_SOURCE_PREFIX}${bizno}:taxbot:%`, `${SECSTORE_PREFIX}${bizno}:files`, `${SECSTORE_PREFIX}${bizno}:%:files`]),
        ),
      )
      .catch(() => [] as { key: string; value: unknown }[]),
  ]);
  const rowsOf = new Map<string, Record<string, unknown>[]>();
  for (const row of [...tableResults.flat(), ...reportRows]) {
    if (!row.slots || typeof row.slots !== "object") continue;
    rowsOf.set(row.bizno, [...(rowsOf.get(row.bizno) ?? []), row.slots as Record<string, unknown>]);
  }
  const secFiles = secstoreFilesOfCache(extraCacheRows);
  const found = new Map<string, FoundFile[]>();
  for (const bizno of wanted) {
    const { files: base, hidden } = filesOfRows(rowsOf.get(bizno) ?? []);
    const seenUrls = new Set(base.map((f) => f.url));
    const merged = [...base];
    for (const sf of secFiles.get(bizno) ?? []) {
      if (hidden.has(sf.url) || seenUrls.has(sf.url)) continue;
      seenUrls.add(sf.url);
      merged.push(sf);
    }
    if (merged.length) found.set(bizno, merged);
  }

  const ids = [...new Set([...found.values()].flat().map((f) => uploadIdOf(f.url)).filter(Boolean))];
  const metas = ids.length
    ? await db.$queryRawUnsafe<{ key: string; value: unknown }[]>(
        `SELECT "key", "value" FROM "JsonCache" WHERE "key" = ANY($1::text[])`,
        [NAME_META_PREFIX, TYPE_META_PREFIX].flatMap((prefix) => ids.map((id) => prefix + id)),
      )
    : [];
  const metaOf = new Map<string, Record<string, unknown>>();
  for (const m of metas) {
    if (m.value && typeof m.value === "object") metaOf.set(m.key, m.value as Record<string, unknown>);
  }
  const taxbotFiles = taxbotFilesOfCache(extraCacheRows);
  for (const bizno of wanted) {
    const uploaded = (found.get(bizno) ?? []).map((f) =>
      heldFileOf(f, metaOf.get(NAME_META_PREFIX + uploadIdOf(f.url)), metaOf.get(TYPE_META_PREFIX + uploadIdOf(f.url))),
    );
    const fromTaxbot = taxbotFiles.get(bizno) ?? [];
    const combined = [...uploaded, ...fromTaxbot];
    if (combined.length) out.set(bizno, combined);
  }
  return out;
}
