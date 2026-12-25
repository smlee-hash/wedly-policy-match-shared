// 지원정책 매칭 — 출처별 어댑터가 공통으로 내놓는 「공고 한 건」.
// 어댑터는 이 모양만 책임지고, DB 저장은 services/policy-match/store 가 맡는다.
// API 출처 5종은 이 union 유지(타입 안전). 게시판 출처는 동적 id 라 source 필드는 string.
export type PolicySource = "bizinfo" | "bojo24" | "kstartup" | "msit" | "work24";

export interface NormalizedAnnouncement {
  source: string;
  sourceId: string;
  title: string;
  agency: string;
  category: string;
  region: string;
  summary: string;
  targetText: string; // 지원대상(자격조건) 원문 — 2단계 구조화의 입력. 절대 요약·가공하지 않는다
  applyStart: Date | null;
  applyEnd: Date | null;
  applyPeriodText: string;
  url: string;
  attachments: PolicyAttachment[];
  raw: unknown; // 원 응답 통째 — 원문 보존 원칙(설계 §3-1)
  rawIncomplete?: true; // 출처의 상세 칸을 못 받음 — 저장하는 쪽은 전에 저장한 raw 를 덮지 않는다
}

export const ATTACHMENT_KINDS = ["pdf", "hwp", "hwpx", "zip", "etc"] as const;
export type PolicyAttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export interface PolicyAttachment {
  name: string;
  url: string;
  kind: PolicyAttachmentKind;
}

function kindOfExt(ext: string): PolicyAttachmentKind | null {
  const e = ext.toLowerCase();
  if (e === "pdf") return "pdf";
  if (e === "hwpx") return "hwpx";
  if (e === "hwp") return "hwp";
  if (e === "zip") return "zip";
  return null;
}

/** 경로 마지막 조각의 확장자 → 없으면 물음표 뒤 값들(URL 디코딩) 중 확장자가 있는 첫 것. */
function kindByExtension(path: string): PolicyAttachmentKind | null {
  const [beforeQuery, afterQuery = ""] = (path.split("#")[0] || "").split("?", 2);
  const seg = beforeQuery.split("/").pop() || "";
  if (seg.includes(".")) {
    const k = kindOfExt(seg.split(".").pop() || "");
    if (k) return k;
  }
  for (const part of afterQuery.split("&")) {
    const rawVal = part.split("=").slice(1).join("=");
    if (!rawVal) continue;
    let val = rawVal;
    try { val = decodeURIComponent(rawVal); } catch { /* 깨진 인코딩은 원문 그대로 */ }
    const tail = val.split("/").pop() || "";
    if (!tail.includes(".")) continue;
    const k = kindOfExt(tail.split(".").pop() || "");
    if (k) return k;
  }
  return null;
}

/**
 * 파일명의 확장자로 형식을 정하고, 이름이 없거나 확장자가 없으면 주소를 본다.
 * 이름과 주소를 한 글자로 붙여 보면 안 된다 — 기업마당 주소는 늘 `fileDown.do` 로 끝나
 * 모든 첨부가 etc 로 떨어진다(2026-08-22 실측).
 */
export function attachmentKindOf(name: string, url = ""): PolicyAttachmentKind {
  return kindByExtension(name || "") ?? kindByExtension(url || "") ?? "etc";
}

const bareName = (s: string) =>
  s.replace(/\s+/g, "").replace(/[()\[\]〔〕『』「」·,.\-–—]/g, "").toLowerCase();

// 이미 나온 공고를 고쳐 다시 올렸다는 표시. 재공고·추가모집·N차는 새로 여는 기회라 넣지 않는다.
// 이름을 잘못 줄이면 다른 사업과 묶인다. 확실한 꼴만 보고, 놓친 것은 전처럼 두 줄로 남긴다.
const CHANGED = "(?:수정|정정|변경|연장)";
const APPLY_PERIOD = "(?:신청|접수|모집|공고)\\s*기[간한]\\s*";
/** 괄호로 따로 붙인 표시 — 「[수정공고]」「(2차 수정)」「(신청 기간 연장)」. 괄호 안에 다른 말이 있으면 사업 이름이다. */
const AMENDED_TAG = new RegExp(
  `[(\\[［（【〔「『<〈《]\\s*(?:\\d+\\s*차\\s*)?(${APPLY_PERIOD}|기[간한]\\s*)?(?:${CHANGED}[\\s,·/]*)+(재?\\s*공고)?\\s*[)\\]］）】〕」』>〉》]`,
  "g",
);
/**
 * 괄호 없이 「공고」 앞에 붙인 표시 — 「모집 수정 공고」「신청기간 연장 공고」.
 * 앞말이 공고 이름의 끝에 오는 말이거나 신청 기간일 때만 본다. 「지원 연장」「사업 연장」「만기 연장」은 사업의 내용일 수 있어 보지 않는다.
 * 신청 기간은 앞에 다른 말이 붙어 있으면 보지 않는다.
 */
const JOINING = "(?:참여|참가|수혜|희망|대상|수요)\\s*기업";
const AMENDED_MARK = new RegExp(
  `(?:(모집|계획|사업|지원|시행|분야|안내|공모|포상|신청|접수|\\d차|${JOINING})\\s*(?:(?:수정|정정|변경)[\\s,·/]*)+`
  + `|(모집|계획|공모|포상|신청|접수)\\s*연장\\s*|(모집)\\s*기[간한]\\s*(?:${CHANGED}[\\s,·/]*)+|(^|[^가-힣])(?!모집)${APPLY_PERIOD}(?:${CHANGED}[\\s,·/]*)+)(?=재?\\s*공고)`,
  "g",
);
/** 「사전 신청기간 연장 공고」는 신청 기간만 떼면 다른 공고인 「사전 공고」가 된다. 「예비」「재」도 같다. */
const EARLY_APPLY = new RegExp(`(?:사전|예비|(?:^|[^가-힣])재)\\s*${APPLY_PERIOD}`);

/**
 * 괄호로 붙인 말이 고친 표시인가 — 괄호 안에 「공고」나 신청 기간이 있거나, 맨 앞이거나, 「공고」「모집」 바로 뒤일 때만.
 * 「특례보증(기한연장)」「입주기업(연장) 모집」은 사업의 갈래다. 신청이라 적지 않은 「기한연장」은 「공고」 바로 뒤에서만 본다.
 */
function isNoticeTag(before: string, period = "", notice = ""): boolean {
  if (/공고문?$/.test(before)) return true;
  if (period) return !period.startsWith("기");
  return notice !== "" || /(?:모집|안내|공고\))$/.test(before) || before.replace(/[[［【(（][^\])］】）]*[\])］】）]/g, "").trim() === "";
}

/** 괄호 표시를 걷어낸 자리에 남길 말. before 는 앞의 표시를 이미 걷어낸 글이다. 뒤 표시를 가를 때 이름의 「공고」로 보이지 않게 괄호째 남긴다. */
function nounLeft(before: string, notice: string, after: string): string {
  // 뒤에 또 붙은 표시의 「공고」는 곧 걷어낼 말이라 이름으로 세지 않는다.
  const rest = `${before} ${after.replace(AMENDED_TAG, "")}`;
  if (notice.startsWith("재")) return /(?:^|[^가-힣])재\s*공고/.test(rest) ? "" : "(재공고)";
  // 「[수정공고] ○○ 모집」은 머리표라 통째로 빼고, 「○○ 지원사업(변경 공고)」는 그 「공고」가 이름의 끝이다.
  const endsName = after.replace(/[([（［].*?[)\]）］]/g, "").trim() === "" && !rest.includes("공고");
  return endsName ? "(공고)" : "";
}

/** 고친 표시를 걷어낸 원래 공고 이름(공백·기호 없음). 고친 공고가 아니면 null. */
function originalNameOf(title: string): string | null {
  let untagged = "";
  let from = 0;
  for (const found of title.matchAll(AMENDED_TAG)) {
    const [tag, period, notice] = found;
    const at = found.index ?? 0;
    untagged += title.slice(from, at);
    from = at + tag.length;
    const before = untagged.trimEnd();
    if (!isNoticeTag(before, period, notice)) untagged += tag;
    else if (notice) untagged += nounLeft(before, notice, title.slice(from));
  }
  untagged += title.slice(from);
  const name = bareName(EARLY_APPLY.test(untagged) ? untagged : untagged.replace(AMENDED_MARK, "$1$2$3$4"));
  return name && name !== bareName(title) ? name : null;
}

/** 원래 공고를 고쳐 다시 올린 공고인가. */
export function isAmendedTitle(title: string): boolean {
  return originalNameOf(title) !== null;
}

/** 출처가 달라도 같은 공고를 묶기 위한 키 — 제목+기관에서 공백·기호와 고친 표시를 걷어낸다. */
export function dedupKeyOf(a: { title: string; agency: string }): string {
  return `${originalNameOf(a.title) ?? bareName(a.title)}|${bareName(a.agency)}`;
}

/**
 * 고친 공고의 묶는 키 두 가지 — 지금 규칙(now)과, 고친 표시를 이름에 남기던 옛 규칙(former).
 * 접수가 끝난 공고는 다시 모으지 않아 옛 키로 남고, 앱의 단계·메모도 옛 키로 저장돼 있다. 고친 공고가 아니면 null.
 */
export function amendedKeysOf(row: { title: string; dedupKey: string }): { now: string; former: string } | null {
  const name = originalNameOf(row.title);
  if (name === null) return null;
  const formerName = bareName(row.title);
  const key = row.dedupKey.trim();
  const head = [formerName, name].find((one) => key.startsWith(`${one}|`));
  if (head === undefined) return null;
  const rest = key.slice(head.length);
  return { now: name + rest, former: formerName + rest };
}

/** 신청기간 원문("20260801 ~ 20260930"·"2022.10.04~2026.12.31" 등) → 한국시간 하루의 시작·끝. 상시·예산소진·존재하지 않는 날짜는 null. */
export function parseApplyPeriod(text: string): { start: Date | null; end: Date | null } {
  const m = text.match(
    /(\d{4})(?:([-./])(\d{2})\2(\d{2})|(\d{2})(\d{2}))\s*~\s*(\d{4})(?:([-./])(\d{2})\8(\d{2})|(\d{2})(\d{2}))/,
  );
  if (!m) return { start: null, end: null };
  const sMo = m[3] ?? m[5];
  const sDa = m[4] ?? m[6];
  const eMo = m[9] ?? m[11];
  const eDa = m[10] ?? m[12];
  return { start: kstDay(m[1], sMo, sDa, "start"), end: kstDay(m[7], eMo, eDa, "end") };
}

/** KST 00:00 = UTC 전날 15:00, KST 23:59:59 = UTC 같은 날 14:59:59. 달력에 없는 날짜는 null. */
function kstDay(y: string, mo: string, da: string, kind: "start" | "end"): Date | null {
  const Y = Number(y), M = Number(mo), D = Number(da);
  const utcMidnight = Date.UTC(Y, M - 1, D);
  const probe = new Date(utcMidnight);
  if (probe.getUTCFullYear() !== Y || probe.getUTCMonth() !== M - 1 || probe.getUTCDate() !== D) return null;
  if (kind === "start") return new Date(utcMidnight - 9 * 3_600_000);
  return new Date(utcMidnight + (14 * 3_600_000 + 59 * 60_000 + 59_000));
}

export const ALL_SOURCES_FAILED_MESSAGE = "출처 호출 실패 — 잠시 뒤 재시도";

export type SourceFetchOutcome = "ok" | "partial" | "all-failed";

export function sourceFetchOutcome(perSource: { error?: string }[]): SourceFetchOutcome {
  if (perSource.length === 0) return "all-failed";
  const failed = perSource.filter((s) => s.error).length;
  if (failed === 0) return "ok";
  if (failed === perSource.length) return "all-failed";
  return "partial";
}

/** 모든 출처가 실패하면 장부의 마지막 실행 시각을 이전 값으로 되돌려 다음 틱에 재시도되게 한다. */
export function ledgerLastRunAtAfterSync(
  previousLastRunAt: string | undefined,
  perSource: { error?: string }[],
  nowIso: string,
): string {
  return sourceFetchOutcome(perSource) === "all-failed" ? (previousLastRunAt ?? "") : nowIso;
}

export function syncUserMessage(perSource: { error?: string }[]): string {
  const o = sourceFetchOutcome(perSource);
  if (o === "all-failed") return ALL_SOURCES_FAILED_MESSAGE;
  if (o === "partial") return "새로 받아왔습니다 — 일부 출처 실패";
  return "새로 받아왔습니다";
}

const KST_OFFSET_MS = 9 * 3_600_000;

/** 저장된 신청기간 시각 → 한국 달력 날짜(YYYY.MM.DD). UTC 날짜를 그대로 찍으면 시작일이 하루 앞당겨진다. */
export function formatPolicyDate(value: Date | string | null | undefined): string {
  if (value == null || value === "") return "";
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(t)) return "";
  const ymd = new Date(t + KST_OFFSET_MS).toISOString().slice(0, 10);
  return `${ymd.slice(0, 4)}.${ymd.slice(5, 7)}.${ymd.slice(8, 10)}`;
}

/** 모집중은 마감 임박순, 마감·전체는 최근 수집순. */
export function announcementsOrderBy(status: string) {
  if (status === "open") {
    return [
      { applyEnd: { sort: "asc" as const, nulls: "last" as const } },
      { lastSeenAt: "desc" as const },
    ];
  }
  return [{ lastSeenAt: "desc" as const }];
}
