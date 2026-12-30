/**
 * 정책별 고객사·연락 예정(미리 대조 결과 읽기) — 읽기 계산·통로·화면이 함께 쓰는 모양.
 * 판정은 업체별 매칭 화면과 같은 공용 `buildFundingMap` 으로 하고, 맞음·확인 필요만 남긴다(제외는 안 남김).
 * 대조를 **실행**하는 쪽(배치·슬랙 알림)의 모양은 앱 한 곳에만 있어 여기에 옮기지 않는다.
 */
import type { StoredActionPlan } from "../../engine/action-plan";
import type { HeldFile } from "../../engine/required-docs";
import type { SupportType } from "../../engine/support-type";
import type { CheckItem, DeadlineTier, TierConfig } from "./tier";

export type { SupportType } from "../../engine/support-type";
export type { CheckItem, DeadlineTier } from "./tier";

/** 저장하는 판정 — 제외(excluded)는 저장하지 않는다. */
export type DeadlineVerdict = "fit" | "unverified";

/**
 * 같은 사업(dedupKey 같음) 공고 묶음 한 줄.
 * 열쇠 = dedupKey 앞뒤 공백 뺀 값(비면 `a:<공고 id>`) — 공용 `groupAnnouncements` 가 묶는 열쇠와 같다.
 */
export interface DeadlineBucket {
  bucketKey: string;
  /** 표시 줄 = 마감이 가장 가까운 자격 줄(같으면 id 순). 제목·기관·분류·주소는 이 줄 것. */
  repAnnouncementId: string;
  /** 묶음의 열린 공고 id 전부(진행 여부를 PolicyTrack.announcementId 로 맞출 때 쓴다). */
  announcementIds: string[];
  title: string;
  agency: string;
  /** 공고 분야 분류(wedlyCategory) — 「정책자금」·「무상지원금」·그 밖은 분류 이름. */
  category: string;
  url: string;
  /** 자격 줄 마감의 최솟값. null = 상시. */
  applyEnd: Date | null;
  /** 공고 핵심 내용 한 줄 — 정리된 혜택 한 줄, 없으면 지원 목적. 칸이 없는 옛 표·요약 전이면 없음·빈 글. */
  summary?: string;
  /** 지원 금액 한 줄(`bucketAmountTextOf` — 자금 지도 「얼마」 칸과 같은 규칙). 칸이 없는 옛 표·금액을 모르면 없음·빈 글(2026-11-23). */
  amountText?: string;
  /** 지원 형태 저장 값 그대로(`bucketSupportTypeOf`). 칸이 없는 옛 표·모르면 없음·빈 글(NO.1061). */
  supportType?: string;
}

/** 업체 하나 × 묶음 하나의 판정. */
export interface DeadlineJudgement {
  bucketKey: string;
  /** 공용 판정이 그 묶음 대표로 고른 공고 id. */
  repAnnouncementId: string;
  verdict: DeadlineVerdict;
  /** 맞은 조건 — 판정 줄 `fit` 중 verdict 가 pass 인 이름표. */
  fitLabels: string[];
  /** 확인할 조건 — 판정 줄 `toCheck` 다음 `obstacles`. */
  toCheck: string[];
  /** 채울 칸 — 업체 빈 칸 중 이 공고 판정이 「<칸> 미입력」으로 못 가린 것. */
  gaps: string[];
  /**
   * 대조 때 저장한 맞을 확률 — 단계·점수·근거·확인 항목·지원 금액(원). 칸이 없는 옛 줄(대조 전)은 읽을 때 계산한다.
   * amountMaxWon 의 null = 금액을 모름.
   */
  tier?: DeadlineTier;
  tierScore?: number;
  tierReason?: string;
  checkItems?: CheckItem[];
  amountMaxWon?: number | null;
}

/** 진행 기록 한 줄(PolicyDeadlineProgress). */
export interface StoredProgress {
  customerKey: string;
  bucketKey: string;
  trackId: string;
  byUserId: string | null;
  byName: string;
  via: "web" | "slack" | "track";
  createdAt: Date;
}

/** 「해당 없음」으로 고를 수 있는 사유 — 되돌리기는 사유 null 이다. */
export const DISMISS_REASONS = ["고객이 따로 신청함", "고객이 원하지 않음", "자격이 안 됨", "다른 정책으로 진행", "기타"] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];

/** 옛 이름(NO.1092). 저장된 글은 고치지 않고, 열려 있던 옛 화면이 보내면 새 이름으로 저장한다. */
const RENAMED_REASONS: ReadonlyMap<string, DismissReason> = new Map([["이미 신청함", "고객이 따로 신청함"]]);

/** 옛 이름과 새 이름을 모두 받아 지금 이름으로 돌려준다. 저장할 때도 셀 때도 이 함수로 읽는다. 고를 수 없는 사유면 null. */
export function dismissReasonOf(value: unknown): DismissReason | null {
  if (typeof value !== "string") return null;
  return RENAMED_REASONS.get(value) ?? DISMISS_REASONS.find((reason) => reason === value) ?? null;
}

/** 해당 없음 기록 한 줄(PolicyDeadlineDismiss). */
export interface StoredDismissal {
  customerKey: string;
  bucketKey: string;
  reason: string;
  byUserId: string | null;
  byName: string;
  createdAt: Date;
}

/** 해당 없음으로 남긴 사유·사람·때 — at 은 ISO 시각. */
export interface DismissInfo {
  reason: string;
  byName: string;
  at: string;
}

/** 대조 한 번의 결과 — JsonCache `policy-deadline:last` 에 남고 화면의 「마지막 대조」로 보인다. */
export interface RunSummary {
  kind: "full" | "dirty";
  startedAt: string;
  finishedAt: string;
  /** 판정한 업체 수. */
  companies: number;
  /** 판정에 쓴 묶음 수. */
  buckets: number;
  /** 새로 쓰거나 바뀐 판정 줄 수 · 지운 판정 줄 수. */
  upserts: number;
  deletes: number;
  /** 실패한 업체 수 + 판정 못 한 묶음 수. */
  errors: number;
  /** 할 일이 없어 건너뛴 까닭(대기열 비었음 등). */
  skipped?: string;
  /** 이어받은 전체 대조가 앞 회차 결과를 그대로 둔 업체 수(이어받지 않았으면 없음). */
  kept?: number;
}

/** 마감 거르기 — 날짜 마감이 오늘부터 n일 안(D-0 ~ D-n). 「all」은 날짜 마감 전부. 상시는 어느 거르기에서나 따로 보인다. */
export type DaysFilter = 7 | 14 | 30 | "all";
export type ScopeFilter = "mine" | "all";
/** 정렬 — 맞을 확률 순(기본) · 마감 순. */
export type SortOrder = "tier" | "deadline";

/** 「정책별 업체」 탭 기본 마감 거르기. 「정책별 고객사」 탭은 화면이 14 를 넘긴다. */
export const LIST_DEFAULT_DAYS: DaysFilter = 30;
/** 「연락 예정 업체」 기본 마감 거르기. */
export const CONTACTS_DEFAULT_DAYS: DaysFilter = 14;
/**
 * 「연락 예정 업체」 기본에 「조건 정리 전」 판정 줄을 넣을지 — 대표님 확인 2번(추천: 넣지 않음, 화면의 「조건 모르는 공고 포함」을 켜야 보임).
 * 기본 목록과 요약 숫자가 모두 이 값 하나를 따른다. 답이 달라지면 이 값만 바꾼다.
 */
export const CONTACTS_INCLUDE_UNSTRUCTURED_DEFAULT = false;
/** 엑셀 한 번에 담는 최대 줄 수 — 넘으면 앞에서부터 이만큼만 싣고 truncated 를 켠다. */
export const EXPORT_MAX_ROWS = 50_000;
/** 엑셀 줄을 묶음 몇 개씩 나눠 읽을지 — 한 번에 전부 읽으면 수만 줄이 서버 메모리에 한꺼번에 올라온다. */
export const EXPORT_BUCKET_CHUNK = 100;

/** 읽기에 쓰는 업체 칸. */
export interface ReadCompany {
  customerKey: string;
  companyName: string;
  consultant: string;
  consultantNames: string[];
  readConsultantIds: string[];
  statusText: string;
  profileGaps: string[];
  /** 대표 전화(숫자만). 모르면 null. */
  phone?: string | null;
}

/** 판정 줄 + 업체 열쇠. */
export type ReadMatch = DeadlineJudgement & { customerKey: string };

/** 판정 줄의 거르기 칸만 — 요약 숫자는 업체·묶음·판정·확인할 조건·맞은 조건·저장된 단계만 있으면 세고, 고객사마다 읽는 자료(`loadGuideCompanies`)는 지원 금액까지 쓴다. */
export type ReadMatchKey = Pick<ReadMatch, "customerKey" | "bucketKey" | "verdict" | "toCheck" | "fitLabels" | "tier" | "amountMaxWon">;

/** 고객에게 걸린 정책 한 줄 — 화면이 쓰는 값만(`match-lines`). */
export interface MatchLine {
  customerKey: string;
  bucketKey: string;
  tier: DeadlineTier;
  /** 「조건 정리 전」 줄. */
  unstructured: boolean;
  amountMaxWon: number | null;
  /** 맞은 조건 수. */
  fitCount: number;
  /** 소재지를 몰라 못 가렸다. */
  placeUnknown: boolean;
}

/** 줄을 고르는 데 쓰는 값만(`rank-lines`). */
export interface RankLine {
  customerKey: string;
  bucketKey: string;
  /** 「판단 전」 줄. */
  unjudged: boolean;
  /** 「조건 정리 전」 줄. */
  unstructured: boolean;
  tier: DeadlineTier;
  tierScore: number;
  /** 확인 항목 수 — 참고(ref)는 뺀다. */
  checkCount: number;
}

/** 서류 준비 표시 — 고객에게 요청함 / 준비됨 / 이 업체에는 필요 없음. */
export type DocMark = "asked" | "ready" | "skip";

/** 업체 × 정책 × 서류의 준비 표시 한 줄(PolicyGuideDoc). 표시를 지우면 줄은 남고 state 가 none 이 된다. */
export interface StoredDocMark {
  customerKey: string;
  /** 전화번호 열쇠(p:) 줄의 주인 상호(`owner-name`). 그 밖에는 빈 글자. */
  ownerName: string;
  bucketKey: string;
  /** 서류 이름표(`DocStatus.docKey`). */
  docKey: string;
  state: DocMark | "none";
  updatedBy: string;
  updatedAt: Date;
}

/** 공고 요약(view=brief)이 읽는 공고 칸. attachments·raw·structure 는 Prisma Json — 모양은 읽을 때 확인한다. */
export interface BriefAnnouncementRow {
  id: string;
  summary: string;
  targetText: string;
  applyPeriodText: string;
  amountText: string;
  attachments: unknown;
  raw: unknown;
  structure: unknown;
  structureStatus: string;
}

/** 업체 열쇠 → 서류 종류 → 받은 날(YYYY-MM-DD). */
export type CommonMarks = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** 표를 읽는 자리 — 시험은 메모리 가짜, 앱은 `deadlineReadSource(db)`. customerKeys 가 null 이면 업체로 거르지 않는다. */
export interface ReadSource {
  /** 업체 줄. readerId 를 주면 readConsultantIds 에 그 id 가 든 업체만, customerKeys 를 주면 그 업체만(둘 다 주면 둘 다 맞는 것). */
  companies(filter: { readerId?: string; customerKeys?: string[] }): Promise<ReadCompany[]>;
  /** 묶음 줄 전부, 또는 bucketKeys 의 묶음만. */
  buckets(bucketKeys?: string[]): Promise<DeadlineBucket[]>;
  /** (묶음, 판정, 단계, 조건 정리 전)별 판정 줄 수. tier 의 null·없음 = 단계 칸이 빈 옛 줄. */
  matchCounts(
    customerKeys: string[] | null,
  ): Promise<{ bucketKey: string; verdict: DeadlineVerdict; count: number; tier?: DeadlineTier | null; unstructured?: boolean }[]>;
  /** 판정 줄이 하나라도 있는 묶음 열쇠(중복 없음). 색인만 읽어 요약의 공고 수를 센다(NO.762). 자리가 없으면 matchCounts 로 센다. */
  matchBucketKeys?(customerKeys: string[] | null): Promise<string[]>;
  /** 판정 줄 — bucketKeys 를 주면 그 묶음 것만. */
  matches(filter: { customerKeys: string[] | null; bucketKeys?: string[] }): Promise<ReadMatch[]>;
  /** 판정 줄의 거르기 칸만 — 요약 숫자와 고객사마다 읽는 자료용. bucketKeys 를 주면 그 묶음 것만. */
  matchKeys(filter: { customerKeys: string[] | null; bucketKeys?: string[] }): Promise<ReadMatchKey[]>;
  /** 고객마다 걸린 정책 줄을 모아 읽기. 자리가 없으면 `matchKeys` 로 같은 값을 만든다. */
  matchLines?(filter: { customerKeys: string[]; bucketKeys?: string[] }, config: TierConfig): Promise<MatchLine[]>;
  /** 줄을 고르는 칸만 — 연락 예정·요약용. `matchesAt` 과 함께 꽂는다. 자리가 없으면 `matches`·`matchKeys` 로 읽는다. */
  rankLines?(filter: { customerKeys: string[] | null; bucketKeys: string[] }, config: TierConfig): Promise<RankLine[]>;
  /** 준 (업체, 묶음) 짝의 판정 줄 전 칸 — `rankLines` 로 고른 줄만 읽는다. */
  matchesAt?(pairs: readonly { customerKey: string; bucketKey: string }[]): Promise<ReadMatch[]>;
  /** 진행 줄 — bucketKeys 를 주면 그 묶음 것만. */
  progress(filter: { customerKeys: string[] | null; bucketKeys?: string[] }): Promise<StoredProgress[]>;
  /** 해당 없음 줄 — bucketKeys 를 주면 그 묶음 것만. 자리가 없으면 해당 없음 줄이 없는 것으로 읽는다. */
  dismissals?(filter: { customerKeys: string[] | null; bucketKeys?: string[] }): Promise<StoredDismissal[]>;
  /** 맞을 확률 설정 원본(SystemConfig JSON 등) — `mergeTierConfig` 로 합친다. 자리가 없으면 기본 설정. */
  tierConfig?(): Promise<unknown>;
  /** 공고 줄 — 공고 요약용(NO.1061). 자리가 없으면 묶음 칸만으로 요약한다. */
  announcements?(ids: string[]): Promise<BriefAnnouncementRow[]>;
  /** 준 번호 가운데 now 에 접수 중인 공고의 번호. 자리가 없으면 닫힌 공고를 가리지 않는다. */
  openNoticeIds?(ids: string[], now: Date): Promise<string[]>;
  /** 사업자번호마다 업체가 낸 첨부 — 공고 요약용(NO.1061). 자리가 없으면 업체 자료를 세지 않는다. */
  companyFiles?(biznos: string[]): Promise<Map<string, HeldFile[]>>;
  /** 준 업체의 서류 준비 표시 — customerKey 는 물어본 본 열쇠, 업체×정책×서류마다 최신 한 줄. 자리가 없으면 표시가 없는 것으로 읽는다. */
  docMarks?(companies: readonly { customerKey: string; companyName: string }[], bucketKeys?: string[]): Promise<StoredDocMark[]>;
  /**
   * 업체마다 담당자가 「받았어요」로 표시한 공통 서류와 받은 날(YYYY-MM-DD). 어느 정책에서 받았든 한 번만 부탁한다.
   * 자리가 없으면 표시가 없는 것으로 읽는다.
   * 이 자리를 꽂는 앱은 두 가지를 지킨다.
   * ① 정책 서류를 「요청함」이나 표시 없음으로 저장하면(`writeDocMarks`) 여기서 주는 표시도 함께 지운다. 지우지 않으면 화면이 바로 「준비됨」으로 되돌아간다.
   * ② 할 일을 저장할 때는 그 할 일을 연 뒤에 받은 표시를 빼고 줄을 다시 만들어 판을 맞춘다. 맞추지 않으면 서류를 받을 때마다 저장이 막힌다.
   */
  commonMarks?(companies: readonly { customerKey: string; companyName: string }[]): Promise<CommonMarks>;
  /**
   * 업체 × 정책의 실행 계획 — 앱 통로가 보는 사람의 권한을 확인한 뒤 끼운다. 상담 자료를 볼 수 없는 사람이면 "hidden".
   * 자리가 없으면 이 앱은 실행 계획을 쓰지 않는다.
   */
  actionPlan?(company: { customerKey: string; companyName: string }, bucketKey: string): Promise<StoredActionPlan | "hidden" | null>;
  lastRun(): Promise<RunSummary | null>;
}

/** 진행한 사람·때 — 「진행 중」 표시에 쓴다. at 은 ISO 시각. */
export interface ProgressInfo {
  trackId: string;
  byName: string;
  via: StoredProgress["via"];
  at: string;
}

/** 공고 묶음 한 줄의 표시 칸. applyEnd 는 KST 날짜(YYYY-MM-DD), 상시는 null. */
export interface BucketMeta {
  bucketKey: string;
  repAnnouncementId: string;
  title: string;
  agency: string;
  /** 공고 분야 분류 그대로(정책자금·무상지원금·그 밖은 분류 이름, 빈 글자 = 분류 없음). */
  category: string;
  url: string;
  applyEnd: string | null;
  dDay: number | null;
  /** 지원 형태 — 무상지원금만 값(칸이 없는 옛 줄은 unknown), 그 밖 분야는 null. */
  supportType: SupportType | null;
}

/** 맞을 확률 — 저장한 값(없는 옛 줄은 읽을 때 계산한 값)과 거기서 나온 화면 칸. */
export interface TierView {
  tier: DeadlineTier;
  tierScore: number;
  tierReason: string;
  checkItems: CheckItem[];
  /** 확인 항목 수 — 참고(ref)는 뺀다. */
  checkCount: number;
  /** 다음 할 일 한 줄. */
  nextAction: string;
  /** 공고 조건을 아직 정리하지 못한 줄. */
  unstructured: boolean;
}

/** 단계별 곳 수 — 조건 정리 전(unstructured)은 높음·보통·낮음에 세지 않고 따로 센다. dismissed = 해당 없음으로 남긴 곳. */
export interface TierCounts {
  high: number;
  mid: number;
  low: number;
  unstructured: number;
  dismissed: number;
}

export interface AnnouncementListRow extends BucketMeta {
  /** 범위 안 업체 중 맞음 · 확인 필요 곳 수. */
  fit: number;
  unverified: number;
  /** 단계별 곳 수(조건 정리 전은 뺀다) · 조건 정리 전 곳 수 · 가장 높은 단계(셀 곳이 없으면 null). 해당 없음 줄도 센다. */
  tiers: { high: number; mid: number; low: number };
  unstructured: number;
  bestTier: DeadlineTier | null;
  /** 공고 핵심 내용 한 줄 — 요약 전이면 빈 글. */
  summary: string;
  /** 지원 금액 한 줄 — 분야 딱지 옆에 싣는다. 금액을 모르면 빈 글, 칸이 없는 옛 응답이면 없음(2026-11-23 대표 요청). */
  amountText?: string;
}

export interface AnnouncementListView {
  lastRun: RunSummary | null;
  /** 범위 안 업체 수(「계약 업체 N곳」). */
  companyCount: number;
  /** 표의 묶음 수 전부(「모집 중 공고 M건」) — 거르기와 상관없다. */
  bucketCount: number;
  /** 표의 묶음 분류 이름 — 빈 것 빼고 겹친 것 빼고 글자 순. */
  categories: string[];
  /** 마감 거르기 안 날짜 마감 묶음 — 마감 가까운 순(같으면 bucketKey 순). */
  dated: AnnouncementListRow[];
  /** 상시 묶음 전부 — bucketKey 순. */
  always: AnnouncementListRow[];
}

export interface CompanyMatchRow extends TierView {
  customerKey: string;
  companyName: string;
  /** 대표 전화(숫자만) — 목록에서 바로 전화한다. */
  phone?: string | null;
  consultant: string;
  consultantNames: string[];
  statusText: string;
  verdict: DeadlineVerdict;
  fitLabels: string[];
  toCheck: string[];
  gaps: string[];
  progress: ProgressInfo | null;
  /** 지원 금액 최댓값(원). null = 금액을 모름. */
  amountMaxWon: number | null;
  /** 해당 없음으로 남겼으면 사유·사람·때. */
  dismissed: DismissInfo | null;
}

export interface BucketCompaniesView {
  bucket: BucketMeta;
  /** 맞음 · 확인 필요 업체 — 각각 업체명 글자 순(같으면 customerKey 순). 해당 없음 줄도 든다. */
  fit: CompanyMatchRow[];
  unverified: CompanyMatchRow[];
  /** 모든 줄 — 맞을 확률 순(높음 → 보통 → 낮음 → 조건 정리 전 → 해당 없음). */
  rows: CompanyMatchRow[];
  tierCounts: TierCounts;
}

export interface ContactKind {
  category: string;
  count: number;
  /** 그 분야 공고 중 가장 가까운 D-n. */
  nearestDDay: number;
  /** 그 분야의 가장 좋은 줄(업체 줄의 best 와 같은 셈) — 종류로 거를 때 화면이 이 줄로 보이고 줄 세운다. */
  best: ContactBest;
  /** 무상지원금만 — 단계별로 지원 형태가 더 좋아지는 줄(높은 단계부터, `supportPicksOf`). best 한 줄과 같으면 싣지 않는다. */
  supportPicks?: ContactBest[];
  /** 단계별 공고 수와 그중 가장 가까운 D-n — 화면이 고른 단계만 셀 때 쓴다(펼치면 보이는 수와 같게). 0건인 단계는 싣지 않는다. */
  byTier?: Partial<Record<DeadlineTier | "unstructured", { count: number; nearestDDay: number }>>;
}

/**
 * 업체의 가장 좋은 공고 줄 — 공고 칸 + 맞을 확률 칸. checkItems 는 참고를 뺀 가장 중요한 항목 하나뿐이다(없으면 빈 목록 — 화면 한 줄에만 쓴다).
 * checkCount·nextAction 은 전부로 센 값이다. 항목 전부는 업체 보기(CompanyAnnouncementRow)에 있다.
 */
export interface ContactBest extends TierView {
  bucketKey: string;
  title: string;
  category: string;
  url: string;
  applyEnd: string;
  dDay: number;
  amountMaxWon: number | null;
  /** 지원 형태 — BucketMeta.supportType 과 같은 값. */
  supportType: SupportType | null;
}

export interface ContactCompanyRow {
  customerKey: string;
  companyName: string;
  /** 대표 전화(숫자만) — 목록에서 바로 전화한다. */
  phone?: string | null;
  consultant: string;
  consultantNames: string[];
  statusText: string;
  /** 남은 공고 중 가장 가까운 마감(YYYY-MM-DD)과 D-n. */
  nearestApplyEnd: string;
  nearestDDay: number;
  /** 분야별 공고 수 — 정책자금, 무상지원금, 그 밖은 분류 이름 글자 순(빈 분류는 맨 끝). 0인 분야는 넣지 않는다. */
  kinds: ContactKind[];
  announcementCount: number;
  /** 그중 진행한 공고 수(includeProgress 가 꺼져 있으면 늘 0). */
  progressCount: number;
  /** 남은 공고 중 가장 높은 단계 — 높음·보통·낮음이 하나도 없으면(조건 정리 전뿐) 낮음. */
  bestTier: DeadlineTier;
  /** 남은 공고의 단계별 수 — 조건 정리 전은 따로 센다. */
  tiers: { high: number; mid: number; low: number; unstructured: number };
  /** 가장 좋은 줄 — 단계 → 확인 수 → 마감 순으로 먼저인 공고. */
  best: ContactBest;
}

export interface ContactsView {
  /** 가장 가까운 마감 순(같으면 업체명 글자 순, 그다음 customerKey 순). */
  companies: ContactCompanyRow[];
}

export interface CompanyAnnouncementRow extends BucketMeta, TierView {
  verdict: DeadlineVerdict;
  fitLabels: string[];
  toCheck: string[];
  gaps: string[];
  progress: ProgressInfo | null;
  /** 지원 금액 최댓값(원). null = 금액을 모름. */
  amountMaxWon: number | null;
  /** 해당 없음으로 남겼으면 사유·사람·때. */
  dismissed: DismissInfo | null;
}

export interface CompanyAnnouncementsView {
  company: ReadCompany;
  /** 정렬 순서대로(맞을 확률 순 · 마감 순) — 마감 순이면 마감 가까운 순(같으면 bucketKey 순). 해당 없음 줄은 빠진다. */
  announcements: CompanyAnnouncementRow[];
  /** 그 업체의 해당 없음 줄 — 마감 거르기 안 날짜 마감만, 마감 가까운 순. */
  dismissed: CompanyAnnouncementRow[];
}

export interface SummaryView {
  /** 범위 안 업체 중 마감 D-0~D-7 묶음에 맞음·확인 필요 판정이 하나라도 있는 업체 수(진행 여부·조건 정리 여부와 상관없이). */
  within7Companies: number;
  /** 「연락 예정 업체」 기본 거르기(CONTACTS_DEFAULT_DAYS·CONTACTS_INCLUDE_UNSTRUCTURED_DEFAULT·진행 빼기)의 업체 수. */
  contacts: number;
  /**
   * 「정책별 고객사」 마감 고르기별 공고 수 — readAnnouncementList(scope, { days, hideEmpty: true }).dated.length 와 늘 같다.
   * 범위 안 업체에 맞음·확인 필요 판정이 하나라도 있는 날짜 마감 묶음 중 inDays(dDay, 7|14|30|"all") 인 것. 상시·지난 마감·판정 0인 묶음은 세지 않는다.
   */
  buckets: { d7: number; d14: number; d30: number; all: number };
  /**
   * 「연락 예정 업체」 기본 거르기 업체 줄을 분야별로 센 업체 수 — 화면의 contactRowsFor(companies, 정책자금|무상지원금|그 밖의 분야).length 와 늘 같다.
   * 한 업체가 여러 분야면 각 분야에 센다(합이 contacts 보다 클 수 있다). other = 정책자금·무상지원금이 아닌 분류(빈 분류 포함)가 하나라도 있는 업체.
   */
  contactKinds: { policyFund: number; freeGrant: number; other: number };
  /**
   * 「오늘 할 일」 — 마감 D-0~D-7 · 해당 없음 아님 · 조건 정리 전 아님인 줄로 센 업체 수.
   * contactNow = 진행 전 높음 줄이 있는 업체 · checkFirst = 진행 전 보통 줄이 있고 contactNow 에 들지 않은 업체 · inProgress = 진행 줄이 있는 업체.
   */
  today: { contactNow: number; checkFirst: number; inProgress: number };
}

export interface ExportRow {
  applyEnd: string | null;
  dDay: number | null;
  title: string;
  agency: string;
  category: string;
  url: string;
  companyName: string;
  consultant: string;
  statusText: string;
  verdict: DeadlineVerdict;
  fitLabels: string[];
  toCheck: string[];
  gaps: string[];
  inProgress: boolean;
  tier: DeadlineTier;
  tierReason: string;
  nextAction: string;
  unstructured: boolean;
  /** 해당 없음으로 남긴 사유 — 해당 없음이 아니면 빈 글. */
  dismissedReason: string;
  /** 지원 형태 — 무상지원금 밖 분야는 null. */
  supportType: SupportType | null;
}

export interface ExportView {
  rows: ExportRow[];
  /** 거르기에 맞는 줄 수 전부(잘리기 전). */
  total: number;
  truncated: boolean;
}

/** 「업무 현황에 추가」 결과 — POST 응답 data 와 같은 모양. */
export interface ProgressResult {
  /** 이번에 진행 줄을 새로 남겼나(false = 이미 누가 진행함). */
  created: boolean;
  /** 이번에 정책 진행을 새로 만들었나(false = 같은 이름·공고의 정책이 이미 있어 그것에 이었거나 이미 진행함). */
  trackCreated: boolean;
  trackId: string;
  policyName: string;
  companyName: string;
  /** 할 일 이름(늘 「신청 마감」). */
  todo: string;
  /** 할 일 기한 = 공고 마감 KST 날짜(YYYY-MM-DD), 상시면 "". */
  due: string;
  progress: { byName: string; via: StoredProgress["via"]; at: string };
}
