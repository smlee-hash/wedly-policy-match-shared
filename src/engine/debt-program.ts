/**
 * 새출발기금·채무조정 공고 판정·분류·공식 마감 규칙(NO.781).
 *
 * AI 정리 결과가 사람 확인 문장으로만 남긴 조건(사업 영위 기간·부실/부실우려차주 갈래·제외 업종)을
 * 기계 대조 조건으로 보태고, 같은 성격의 채무조정 신청 공고와 채무조정 **이후** 재기·보증 공고
 * (채무조정완료자 보증·햇살론119·새출발기금 협업 재기지원 등)를 구분한다.
 *
 * 순환 의존을 피하려고 match-engine·region-augment 를 부르지 않는다 — 위 층이 이 파일을 부른다.
 */
import type { ConditionCheck, StructuredCondition } from "./structure-types";
import { parseApplyPeriod } from "./types";

/** 새출발기금 공식 신청 마감일 — 연장 공지 시 이 상수 한 곳만 갱신한다. */
export const NEW_START_FUND_DEADLINE_YMD = "2026-12-31";
export const NEW_START_FUND_PERIOD_FALLBACK = `~ ${NEW_START_FUND_DEADLINE_YMD.replaceAll("-", ".")}`;
/** 새출발기금 사업 영위 기간(2020.04 ~ 2025.06). */
export const NEW_START_FUND_OPERATING_WINDOW: readonly [string, string] = ["2020-04-01", "2025-06-30"];
/** 보조금24 새출발기금 공식 서비스 ID. */
export const NEW_START_FUND_BOJO24_SOURCE_ID = "B01000300013";

/** 부실차주·부실우려차주 연체 일수 기준. */
export const INSOLVENT_MIN_DAYS = 90;
export const CONCERN_MIN_DAYS = 10;

/** 화면(목록 단계 딱지·조건 대조 근거)에 표시할 새출발기금 지원 갈래. */
export const DEBT_TRACK_INSOLVENT = "부실차주 · 원금 감면";
export const DEBT_TRACK_CONCERN = "부실우려차주 · 금리 조정";

/** 새출발기금 제외 업종 4종 — 라벨과 업종 매칭 패턴. */
export const NEW_START_FUND_EXCLUDED_INDUSTRIES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  {
    label: "부동산 임대업",
    pattern: /부동산\s*(?:임대|매매|공급|개발|분양)|(?:주거용|비주거용|주택|상가|건물|토지)\s*임대업|부동산업(?!\s*중개)/,
  },
  {
    label: "법무·회계·세무 등 전문직",
    pattern: /법무(?:사|서비스|법인|업)?|변호사|변리사|공증인|회계(?:사|법인|업|서비스)?|세무(?:사|법인|업|서비스)?|감정\s*평가(?:사|업)|관세사|법률\s*(?:서비스|자문|사무소)/,
  },
  {
    label: "금융업",
    pattern: /금융업|금융\s*및\s*보험|은행업?|저축\s*은행|보험업?|증권(?:업|사|\s*중개)?|자산\s*운용|투자\s*(?:자문|신탁|금융)|대부업|신용\s*협동\s*조합|여신\s*(?:전문|금융)|카드사|캐피탈/,
  },
  {
    label: "사행성 업종",
    pattern: /사행성|도박|카지노|복권|경마|경륜|경정|성인\s*오락|유흥\s*주점|단란\s*주점|무도장|무도\s*유흥|안마\s*시술소|증기탕/,
  },
];

export const NEW_START_FUND_EXCLUDED_LABELS: readonly string[] = NEW_START_FUND_EXCLUDED_INDUSTRIES.map((x) => x.label);

/** AI 정리 스키마에서 빼고 규칙으로만 보태는 채무조정 조건 키. */
export const DEBT_CONDITION_KEYS = ["businessPeriodOverlap", "debtDelinquency", "excludedIndustry"] as const;

export type DebtProgram = { kind: "new-start-fund" } | { kind: "debt-restructuring" };

/** 채무조정 신청 공고가 아닌 후속·연계·보증·융자·상담·교육 공고. */
const POST_RESTRUCTURING_OR_OTHER =
  /완료자|완료\s*기업|성실\s*상환|미연체|협업|연계|재기\s*지원|재창업|재도전|컨설팅|상담|교육|설명회|보증(?!\s*(?:재단|기금))|융자|대출|특례|지원\s*사업|사업\s*정리|졸업|약정\s*체결/;
const NEW_START_FUND_TITLE = /새출발\s*기금/;
const DEBT_RESTRUCTURING_TITLE = /채무\s*조정|채무\s*감면/;

export interface DebtProgramHint {
  title?: string;
  agency?: string;
  source?: string;
  sourceId?: string;
}

/**
 * 채무조정 **신청** 공고인지 가린다.
 *  · 새출발기금 채무조정 프로그램 → `new-start-fund`
 *  · 신보·지역신보 특별채무조정 캠페인 등 → `debt-restructuring`
 *  · 채무조정 완료자 보증·햇살론119·새출발기금 협업 재기지원 등 후속·연계 사업 → `null`
 */
export function debtProgramOf(hint: DebtProgramHint): DebtProgram | null {
  if (hint.source === "bojo24" && hint.sourceId === NEW_START_FUND_BOJO24_SOURCE_ID) {
    return { kind: "new-start-fund" };
  }
  const title = (hint.title ?? "").trim();
  if (!title || POST_RESTRUCTURING_OR_OTHER.test(title)) return null;
  if (NEW_START_FUND_TITLE.test(title)) return { kind: "new-start-fund" };
  if (DEBT_RESTRUCTURING_TITLE.test(title)) return { kind: "debt-restructuring" };
  return null;
}

/** YYYY-MM-DD → 한국시간 그날 23:59:59 (UTC 14:59:59). */
export function kstEndOfYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + (14 * 3_600_000 + 59 * 60_000 + 59_000));
}

/** 새출발기금 공식 신청 마감 시각(KST 23:59:59). */
export function newStartFundDeadline(): Date {
  return kstEndOfYmd(NEW_START_FUND_DEADLINE_YMD);
}

/**
 * 새출발기금 공고의 마감일 보완.
 *  1) 이미 applyEnd 가 있으면(연장 공지 등) 그대로 지킨다.
 *  2) applyPeriodText 에서 날짜가 읽히면(예: "2022.10.04~2026.12.31") 그 날짜를 쓴다.
 *  3) 둘 다 비었으면 공식 신청 마감일 상수(NEW_START_FUND_DEADLINE_YMD)를 채운다.
 */
export function resolveNewStartFundPeriod(input: {
  applyStart: Date | null;
  applyEnd: Date | null;
  applyPeriodText: string;
}): { applyStart: Date | null; applyEnd: Date; applyPeriodText: string } {
  if (input.applyEnd && Number.isFinite(input.applyEnd.getTime())) {
    return { applyStart: input.applyStart, applyEnd: input.applyEnd, applyPeriodText: input.applyPeriodText };
  }
  const periodText = (input.applyPeriodText ?? "").trim();
  const parsed = parseApplyPeriod(periodText);
  if (parsed.end) {
    return {
      applyStart: input.applyStart ?? parsed.start,
      applyEnd: parsed.end,
      applyPeriodText: periodText || NEW_START_FUND_PERIOD_FALLBACK,
    };
  }
  return {
    applyStart: input.applyStart ?? parsed.start,
    applyEnd: newStartFundDeadline(),
    applyPeriodText: periodText || NEW_START_FUND_PERIOD_FALLBACK,
  };
}

/** 이미 저장된 열린 공고 행에 채무조정 분류·갈래·공식 마감일을 보완한다(채무조정 외 행은 그대로 반환). */
export function enrichDebtAnnouncementRow<
  T extends {
    title?: string;
    agency?: string;
    source?: string;
    sourceId?: string;
    wedlyCategory?: string;
    fundingGroup?: string;
    applyStart: Date | null;
    applyEnd: Date | null;
    applyPeriodText: string;
  },
>(row: T): T {
  const prog = debtProgramOf(row);
  if (!prog) return row;
  const period = prog.kind === "new-start-fund" ? resolveNewStartFundPeriod(row) : null;
  const nextCategory = "채무조정";
  const nextGroup = !row.fundingGroup || row.fundingGroup === "grant" ? "urgent" : row.fundingGroup;
  if (
    row.wedlyCategory === nextCategory &&
    row.fundingGroup === nextGroup &&
    (!period || (row.applyEnd != null && row.applyStart === period.applyStart && row.applyPeriodText === period.applyPeriodText))
  ) {
    return row;
  }
  return {
    ...row,
    wedlyCategory: nextCategory,
    fundingGroup: nextGroup,
    ...(period ? period : {}),
  };
}

/** 채무조정 공고에 보탤 기계 대조 조건 목록. 같은 키가 이미 있으면 보태지 않는다. */
export function debtProgramConditions(
  hint: DebtProgramHint,
  existing: readonly StructuredCondition[],
): StructuredCondition[] {
  const prog = debtProgramOf(hint);
  if (!prog) return [];
  const has = (key: string) => existing.some((c) => c.key === key);
  const out: StructuredCondition[] = [];
  if (prog.kind === "new-start-fund") {
    if (!has("businessPeriodOverlap")) {
      out.push({
        key: "businessPeriodOverlap",
        op: "in",
        value: [...NEW_START_FUND_OPERATING_WINDOW],
        rawText: "사업 영위 기간 2020.04~2025.06 (휴·폐업 포함, 폐업 법인 제외)",
        machineReadable: true,
      });
    }
    if (!has("debtDelinquency")) {
      out.push({
        key: "debtDelinquency",
        op: "in",
        value: ["새출발기금"],
        rawText: "부실차주(연체 90일 이상 · 원금 감면) 또는 부실우려차주(연체 10~89일·폐업/6개월 이상 휴업·세금 체납 · 금리 조정)",
        machineReadable: true,
      });
    }
    if (!has("excludedIndustry")) {
      out.push({
        key: "excludedIndustry",
        op: "in",
        value: [...NEW_START_FUND_EXCLUDED_LABELS],
        rawText: "제외 업종(부동산 임대업·법무·회계·세무 등 전문직·금융업·사행성 업종) 미해당",
        machineReadable: true,
      });
    }
    return out;
  }
  if (!has("debtDelinquency")) {
    out.push({
      key: "debtDelinquency",
      op: "in",
      value: ["채무조정"],
      rawText: "대출 연체 또는 채무조정 대상 여부 확인",
      machineReadable: true,
    });
  }
  return out;
}

const NSF_COVERED_HUMAN_CHECK =
  /새출발\s*기금|2020\s*[.년]\s*0?4\s*월?\s*[~∼-]\s*2025\s*[.년]\s*0?6|부실\s*(?:우려)?\s*차주|협약\s*금융\s*(?:회사|기관)|부동산\s*임대.*(?:제외|제한)|제외\s*업종/;

/** 새출발기금 보태기 조건으로 이미 기계 대조하는 원문 문장인가. */
export function isNewStartFundCoveredText(text: string): boolean {
  const s = (text ?? "").trim();
  if (!s) return false;
  return NSF_COVERED_HUMAN_CHECK.test(s);
}

/** 새출발기금에서 이미 기계 대조로 옮긴 사람 확인 문장을 걸러 낸다(그 밖의 문장은 유지). */
export function filterDebtCoveredHumanChecks(
  humanChecks: readonly string[],
  program: DebtProgram | null,
): string[] {
  if (program?.kind !== "new-start-fund") return [...humanChecks];
  return humanChecks.filter((h) => !isNewStartFundCoveredText(h));
}

/** 채무·연체 판정에 필요한 프로필 최소 모양(match-engine.BusinessProfile 의 부분 집합). */
export interface DebtProfileInput {
  industry?: string;
  foundedDate?: string;
  closedDate?: string;
  closedOrLongSuspended?: boolean;
  taxDelinquent?: boolean;
  loanDelinquentDays?: number;
  delinquentLenders?: string[];
}

/** YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD / YYYY-MM → 달력 유효한 YYYY-MM-DD. 아니면 null. */
export function parseCalendarYmd(raw: string | undefined, edge: "start" | "end" = "start"): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  const full = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(s);
  if (full) {
    const y = Number(full[1]);
    const mo = Number(full[2]);
    const d = Number(full[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const ym = /^(\d{4})[-./](\d{1,2})$/.exec(s);
  if (ym) {
    const y = Number(ym[1]);
    const mo = Number(ym[2]);
    if (mo < 1 || mo > 12) return null;
    const d = edge === "end" ? new Date(Date.UTC(y, mo, 0)).getUTCDate() : 1;
    return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  return null;
}

/** 업종 문자열이 새출발기금 제외 업종 4종에 해당하는지. 해당하면 갈래 이름, 아니면 null. */
export function matchedExcludedIndustry(industry: string | undefined): string | null {
  const text = (industry ?? "").trim();
  if (!text) return null;
  for (const item of NEW_START_FUND_EXCLUDED_INDUSTRIES) {
    if (item.pattern.test(text)) return item.label;
  }
  return null;
}

function lenderNoteSuffix(lenders: readonly string[] | undefined): string {
  if (!lenders || lenders.length === 0) return "";
  const shown = lenders.slice(0, 3).join("·");
  const extra = lenders.length > 3 ? ` 외 ${lenders.length - 3}곳` : "";
  return ` · 연체 금융사: ${shown}${extra}`;
}

/** 사업 영위 기간(2020.04~2025.06 · 휴·폐업 포함 · 폐업 법인 제외) 대조. */
export function checkBusinessPeriodOverlap(
  c: StructuredCondition,
  p: DebtProfileInput,
  corporation: boolean | null,
): ConditionCheck {
  const range = Array.isArray(c.value) ? c.value : [];
  const startYmd = parseCalendarYmd(range[0], "start") ?? NEW_START_FUND_OPERATING_WINDOW[0];
  const endYmd = parseCalendarYmd(range[1], "end") ?? NEW_START_FUND_OPERATING_WINDOW[1];

  const hasClosedDate = Boolean(p.closedDate?.trim());
  const closedYmd = hasClosedDate ? parseCalendarYmd(p.closedDate, "end") : null;
  if (hasClosedDate && !closedYmd) {
    return { condition: c, verdict: "unknown", note: "폐업일 형식 확인 필요" };
  }
  if (closedYmd && corporation === true) {
    return { condition: c, verdict: "fail", note: "폐업 법인은 대상 제외" };
  }

  if (!p.foundedDate?.trim()) {
    return { condition: c, verdict: "unknown", note: "설립일 미입력" };
  }
  const foundedYmd = parseCalendarYmd(p.foundedDate, "start");
  if (!foundedYmd) {
    return { condition: c, verdict: "unknown", note: "설립일 형식 확인 필요" };
  }
  if (foundedYmd > endYmd) {
    return {
      condition: c,
      verdict: "fail",
      note: `2025년 6월 이후 개업(개업일 ${foundedYmd} — 대상 기간 ${startYmd.slice(0, 7).replace("-", ".")}~${endYmd.slice(0, 7).replace("-", ".")} 밖)`,
    };
  }
  if (closedYmd) {
    if (closedYmd < foundedYmd) {
      return { condition: c, verdict: "unknown", note: "폐업일이 개업일보다 빠름 — 날짜 확인 필요" };
    }
    if (closedYmd < startYmd) {
      return {
        condition: c,
        verdict: "fail",
        note: `2020년 4월 이전 폐업(폐업일 ${closedYmd} — 대상 기간 ${startYmd.slice(0, 7).replace("-", ".")}~${endYmd.slice(0, 7).replace("-", ".")} 밖)`,
      };
    }
    if (corporation === null) {
      return { condition: c, verdict: "unknown", note: "법인·개인 구분 확인 필요 — 폐업 법인은 제외" };
    }
    return {
      condition: c,
      verdict: "pass",
      note: `개업 ${foundedYmd} · 폐업 ${closedYmd} (${startYmd.slice(0, 7).replace("-", ".")}~${endYmd.slice(0, 7).replace("-", ".")} 중 영업 확인)`,
    };
  }
  if (p.closedOrLongSuspended === true) {
    if (corporation === true) {
      return { condition: c, verdict: "unknown", note: "폐업·휴업 법인 여부 확인 — 폐업 법인은 제외" };
    }
    if (foundedYmd < startYmd) {
      return { condition: c, verdict: "unknown", note: "폐업일 미입력 — 2020년 4월 이후 영업 여부 확인" };
    }
    if (corporation === null) {
      return { condition: c, verdict: "unknown", note: "법인·개인 구분 확인 필요 — 폐업 법인은 제외" };
    }
    return {
      condition: c,
      verdict: "pass",
      note: `개업 ${foundedYmd} · 휴·폐업 (${startYmd.slice(0, 7).replace("-", ".")}~${endYmd.slice(0, 7).replace("-", ".")} 중 영업 확인)`,
    };
  }
  return {
    condition: c,
    verdict: "pass",
    note: `개업 ${foundedYmd} (${startYmd.slice(0, 7).replace("-", ".")}~${endYmd.slice(0, 7).replace("-", ".")} 중 영업 확인)`,
  };
}

/** 채무·연체 요건 대조 — 새출발기금 2갈래 판정 및 일반 채무조정 공고 연체 여부 판정. */
export function checkDebtDelinquency(c: StructuredCondition, p: DebtProfileInput): ConditionCheck {
  const mode = Array.isArray(c.value) && c.value.includes("새출발기금") ? "new-start-fund" : "debt-restructuring";
  const days = typeof p.loanDelinquentDays === "number" && Number.isFinite(p.loanDelinquentDays) && p.loanDelinquentDays >= 0
    ? p.loanDelinquentDays
    : null;
  const closedOrSuspended = p.closedOrLongSuspended === true || Boolean(p.closedDate?.trim());
  const taxDelinquent = p.taxDelinquent === true;
  const lenderPart = lenderNoteSuffix(p.delinquentLenders);

  if (mode === "new-start-fund") {
    if (days !== null && days >= INSOLVENT_MIN_DAYS) {
      return {
        condition: c,
        verdict: "pass",
        note: `${DEBT_TRACK_INSOLVENT} (대출 연체 ${days}일${lenderPart})`,
      };
    }
    const concernReasons: string[] = [];
    if (days !== null && days >= CONCERN_MIN_DAYS) concernReasons.push(`대출 연체 ${days}일`);
    if (closedOrSuspended) concernReasons.push("폐업·6개월 이상 휴업");
    if (taxDelinquent) concernReasons.push("세금 체납");
    if (concernReasons.length > 0) {
      return {
        condition: c,
        verdict: "pass",
        note: `${DEBT_TRACK_CONCERN} (${concernReasons.join(" · ")}${lenderPart})`,
      };
    }
    if (days !== null && days > 0 && days < CONCERN_MIN_DAYS) {
      if (p.closedOrLongSuspended === false && p.taxDelinquent === false) {
        return {
          condition: c,
          verdict: "fail",
          note: `대출 연체 ${days}일(10일 미만)·폐업/체납 없음 — 새출발기금 연체 요건 미충족`,
        };
      }
      return {
        condition: c,
        verdict: "unknown",
        note: `대출 연체 ${days}일(10일 미만) — 폐업·6개월 이상 휴업·세금 체납 여부를 확인하세요`,
      };
    }
    if (days === 0) {
      return {
        condition: c,
        verdict: "fail",
        note: "대출 연체 없음(0일) — 채무조정 대상 아님",
      };
    }
    if (p.delinquentLenders && p.delinquentLenders.length > 0) {
      return {
        condition: c,
        verdict: "unknown",
        note: `대출 연체 일수 미입력(${lenderPart.replace(/^ · /, "")}) — 부실차주(90일 이상)·부실우려차주(10~89일) 갈래 판정을 위해 기업상태표에서 연체 일수를 확인하세요`,
      };
    }
    return {
      condition: c,
      verdict: "unknown",
      note: "대출 연체 일수 미입력 — 기업상태표에서 대출 연체 일수(없으면 0일)와 폐업·6개월 이상 휴업 여부를 확인하세요",
    };
  }

  // 일반 채무조정 신청 공고(예: 신용보증재단 특별채무조정 캠페인)
  if (days !== null && days > 0) {
    return { condition: c, verdict: "pass", note: `대출 연체 ${days}일${lenderPart} — 채무조정 대상 확인` };
  }
  const reasons: string[] = [];
  if (closedOrSuspended) reasons.push("폐업·6개월 이상 휴업");
  if (taxDelinquent) reasons.push("세금 체납");
  if (reasons.length > 0) {
    return { condition: c, verdict: "pass", note: `${reasons.join(" · ")} — 채무조정 대상 확인` };
  }
  if (days === 0) {
    return { condition: c, verdict: "fail", note: "대출 연체 없음(0일) — 채무조정 대상 아님" };
  }
  return {
    condition: c,
    verdict: "unknown",
    note: "대출 연체 일수 미입력 — 기업상태표에서 대출 연체 일수(없으면 0일)와 폐업·6개월 이상 휴업 여부를 확인하세요",
  };
}

/** 제외 업종 대조 — 해당하면 불가, 다른 업종이면 통과, 업종 미입력이면 확인 필요. */
export function checkExcludedIndustry(c: StructuredCondition, p: DebtProfileInput): ConditionCheck {
  const mine = (p.industry ?? "").trim();
  if (!mine) {
    return {
      condition: c,
      verdict: "unknown",
      note: "업종 미입력 — 제외 업종(부동산 임대업·전문직·금융업·사행성 업종) 해당 여부 확인",
    };
  }
  const hit = matchedExcludedIndustry(mine);
  if (hit) {
    return { condition: c, verdict: "fail", note: `제외 업종 해당(${hit})` };
  }
  return { condition: c, verdict: "pass", note: `제외 업종 미해당(${mine})` };
}

/** 조건 대조 메모에서 새출발기금 갈래 이름표(부실차주/부실우려차주)를 꺼낸다. 없으면 null. */
export function debtTrackLabelOf(note: string | undefined): string | null {
  const t = (note ?? "").trim();
  if (t.startsWith(DEBT_TRACK_INSOLVENT)) return DEBT_TRACK_INSOLVENT;
  if (t.startsWith(DEBT_TRACK_CONCERN)) return DEBT_TRACK_CONCERN;
  return null;
}
