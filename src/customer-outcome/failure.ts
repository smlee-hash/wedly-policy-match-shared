/**
 * 탈락 분류·묶음과 성과 저장의 오류 (NO.1092).
 *
 * DB·화면과 떨어진 순수 함수다. 화면도 이 파일을 쓴다.
 */

/** 성과 줄·탈락 사유 저장이 던지는 오류. 앱은 status·code 로 응답을 만든다. */
export class CustomerOutcomeError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "CustomerOutcomeError";
  }
}

/** 저장된 글자라 있던 값은 바꾸지 않는다. */
export const FAILURE_CATEGORIES = [
  { key: "revenue", label: "매출 조건" },
  { key: "credit", label: "신용점수" },
  { key: "debt", label: "기존 대출이 많음" },
  { key: "years", label: "업력" },
  { key: "industry", label: "안 되는 업종" },
  { key: "docs", label: "서류 부족" },
  { key: "budget", label: "예산이 끝남" },
  { key: "overlap", label: "다른 지원과 겹침" },
  { key: "score", label: "심사 점수" },
  { key: "unknown", label: "이유를 안 알려 줌" },
  { key: "priority", label: "정책우선도평가" },
  { key: "gaveup", label: "포기 (신청한 뒤 그만둠)" },
  { key: "other", label: "그 밖" },
  { key: "requirement", label: "요건이 안 맞음" },
] as const;

export type FailureCategory = (typeof FAILURE_CATEGORIES)[number]["key"];
export type FailureChannel = "phone" | "text" | "paper";
export type FailureFile = { uploadId: string; fileName: string };

export type FailureDto = {
  outcomeId: string;
  category: FailureCategory;
  said: string;
  channel: FailureChannel | null;
  files: FailureFile[];
  notifiedAt: string;
  recordedByName: string;
  whySentAt: string | null;
  replyText: string;
  replyFiles: FailureFile[];
  replyAt: string | null;
  againSentAt: string | null;
  version: number;
};

export const isFailureCategory = (value: string): value is FailureCategory => FAILURE_CATEGORIES.some((row) => row.key === value);
export const categoryLabel = (key: string): string => FAILURE_CATEGORIES.find((row) => row.key === key)?.label ?? "그 밖";

export const FAILURE_GROUPS = [
  { key: "requirement", label: "요건이 안 맞음" },
  { key: "score", label: "점수가 모자람" },
  { key: "docs", label: "서류가 모자람" },
  { key: "budget", label: "예산이 먼저 끝남" },
  { key: "other", label: "기타" },
] as const;

/** 포기는 떨어진 것이 아니라 묶음 밖에 따로 둔다. */
export type FailureGroup = (typeof FAILURE_GROUPS)[number]["key"] | "gaveup";

const GROUP_OF: Record<FailureCategory, FailureGroup> = {
  requirement: "requirement",
  revenue: "requirement",
  credit: "requirement",
  debt: "requirement",
  years: "requirement",
  industry: "requirement",
  overlap: "requirement",
  score: "score",
  priority: "score",
  docs: "docs",
  budget: "budget",
  other: "other",
  unknown: "other",
  gaveup: "gaveup",
};

export const failureGroupOf = (category: string): FailureGroup => (isFailureCategory(category) ? GROUP_OF[category] : "other");

/** 누른 단추에 적힌 이름 그대로. 이어 고른 자세한 이유는 그 이유의 이름으로 부른다. */
export const reasonName = (category: string): string => FAILURE_GROUPS.find((row) => row.key === category)?.label ?? categoryLabel(category);

/** 묶음을 고른 뒤 이어 고르는 값. `priority` 는 옛 기록을 읽을 때만 쓴다. */
const DETAILS: Record<FailureGroup, readonly FailureCategory[]> = {
  requirement: ["revenue", "credit", "debt", "years", "industry", "overlap"],
  score: [],
  docs: [],
  budget: [],
  other: ["unknown"],
  gaveup: [],
};

export const detailsOf = (group: FailureGroup): readonly FailureCategory[] => DETAILS[group];

export function requireReason(category: FailureCategory | undefined): FailureCategory {
  if (!category) throw new CustomerOutcomeError(400, "VALIDATION", "떨어진 이유를 골라 주세요.");
  return category;
}

/** 포기했거나 예산이 끝난 것은 따져 물을 것이 없다. */
export const canAppeal = (category: FailureCategory) => category !== "gaveup" && category !== "budget";

export const FAILURE_SUMMARY_LIMIT = 500;

/** 마침표 뒤에 빈칸이나 끝이 오는 곳까지가 한 문장이다(3.5% 같은 숫자는 자르지 않는다). */
function firstSentence(text: string): string {
  const line = text.trim().split(/\r?\n/)[0].trim();
  return /^.*?[.!?。！？](?=\s|$)/.exec(line)?.[0] ?? line;
}

/** 탈락 사유 한 줄 — 「분류 이름 · 기관이 한 말의 첫 문장」. */
export function failureSummary(category: string, said: string, nameOf = categoryLabel): string {
  const label = nameOf(category);
  const sentence = firstSentence(said);
  const line = sentence ? `${label} · ${sentence}` : label;
  if (line.length <= FAILURE_SUMMARY_LIMIT) return line;
  return `${line.slice(0, FAILURE_SUMMARY_LIMIT - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}
