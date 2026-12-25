// 시험 전용 자료 — 내보내는 곳에 없다. 고객 · 직원 이름과 금액은 지어낸 것만 쓴다.
import type { KnowhowForPolicy, KnowhowForWork, ShownWarning } from "../../serve/policy-case/answer";
import type { FitProposal } from "../../serve/policy-case/fit-check";
import type { CaseProposal, TipProposal, TipView } from "../../serve/policy-case/tips";
import type { CaseView, WorkStage } from "../../serve/policy-case/types";

export const ENDPOINT = "/api/knowhow";
export const CUSTOMER = "b:0000000001";
export const BUCKET = "bk-1";
export const LINKS = {
  cases: "/policy-track?tab=policy&bucket=bk-1",
  doc: "/consulting-wiki?policy=bk-1",
  companies: "/policy-track?tab=company",
  noReview: "/policy-track?tab=policy&bucket=bk-1&filter=no-review",
};

export const caseView = (id: string, over: Partial<CaseView> = {}): CaseView => ({
  id,
  result: "approved",
  period: "2026년 3분기",
  same: ["업종", "매출 구간"],
  bands: { industry: "제조" },
  blockerKinds: ["docs"],
  blocker: `${id} 막힌 글`,
  solution: `${id} 푼 글`,
  confirmedAt: "2026-12-23T00:00:00.000Z",
  ...over,
});

export const warning = (label: string, count: number, solution: string): ShownWarning => ({
  kind: "docs",
  label,
  count,
  of: 12,
  solution,
  caseId: "w",
});

export const stages = (over: Partial<Record<WorkStage, ShownWarning[]>> = {}): Record<WorkStage, ShownWarning[]> => ({
  found: [],
  guided: [],
  decided: [],
  applied: [],
  closed: [],
  ...over,
});

export const workData = (over: Partial<KnowhowForWork> = {}): KnowhowForWork => ({
  level: "same",
  counts: null,
  warnings: [],
  warningsByStage: stages(),
  cases: [],
  others: [],
  more: 0,
  updatedAt: null,
  ...over,
});

export const tip = (id: string, over: Partial<TipView> = {}): TipView => ({
  id,
  text: `${id} 요령 문장`,
  status: "ok",
  flaggedByMe: false,
  version: 1,
  ...over,
});

export const tipProposal = (id: string, over: Partial<TipProposal> = {}): TipProposal => ({
  id,
  kind: "tip",
  tipId: id,
  now: "지금 요령 문장",
  next: "바꿀 요령 문장",
  basis: { cases: 3, flags: 1 },
  version: 2,
  ...over,
});

export const caseProposal = (id: string, over: Partial<CaseProposal> = {}): CaseProposal => ({
  id,
  kind: "case",
  result: "approved",
  bands: { industry: "음식·숙박" },
  raw: { blocker: "원문 막힌 글.", solution: "원문 푼 글." },
  blocker: "제안 막힌 글",
  solution: "제안 푼 글",
  isShared: false,
  version: 4,
  ...over,
});

export const fitProposal = (over: Partial<FitProposal> = {}): FitProposal => ({
  id: "missing",
  kind: "fit",
  rule: "missing",
  total: 7,
  count: 5,
  details: [{ label: "매출 조건", count: 3 }],
  unknown: 2,
  item: "",
  version: 0,
  ...over,
});

export const policyData = (over: Partial<KnowhowForPolicy> = {}): KnowhowForPolicy => ({
  counts: { closed: 12, approved: 7, rejected: 3, dropped: 1, excluded: 1, reviewed: 12 },
  blockers: [],
  rejectKinds: [
    { label: "요건이 안 맞음", count: 2 },
    { label: "예산이 먼저 끝남", count: 1 },
  ],
  rejectUnknown: 0,
  retryWins: 0,
  cases: [],
  total: 0,
  others: [],
  othersMore: 0,
  confirmed: null,
  updatedAt: "2026-12-21T15:30:00.000Z",
  tips: [],
  head: { cases: 12, updatedAt: "2026-12-21T15:30:00.000Z", checkedAt: "2026-12-23", checkedByName: "홍길동" },
  ...over,
});

/** 숫자를 볼 수 없는 사람의 답 — 숫자 칸이 없고 제안 칸도 없다. */
export const plainPolicyData = (over: Partial<KnowhowForPolicy> = {}): KnowhowForPolicy =>
  policyData({
    counts: null,
    rejectKinds: [],
    head: { cases: null, updatedAt: "2026-12-21T15:30:00.000Z", checkedAt: "2026-12-23", checkedByName: "홍길동" },
    ...over,
  });
