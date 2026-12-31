/**
 * 「컨설팅 진행 관리」 한 화면이 받는 값(NO.1092) — 볼 범위 안의 고객사 · 정책 · 건 · 할 일 한 묶음.
 * 탭과 탭 숫자, 찾기, 캘린더가 모두 이 한 묶음을 나눠 본다. 탭마다 따로 읽으면 같은 건의 숫자가 서로 달라진다.
 */
import type { SupportType } from "../../engine/support-type";
import type { DutyResult, ReadFailure } from "./duty";
import { NO_TRAIL, type WorkPlace, type WorkTrail } from "./stage";

export interface WorkPolicy {
  bucketKey: string;
  title: string;
  agency: string | null;
  category: string;
  /** 무상지원금의 지원 형태(`supportTypeOf` 값). 다른 분야면 null. */
  supportType: SupportType | null;
  /** 신청 마감일(YYYY-MM-DD). 상시 접수면 null. */
  applyEnd: string | null;
  summary: string | null;
  amountText: string | null;
  url: string | null;
  /** 지금 접수 중인 목록에서 빠진 정책 — 진행하던 건이 있어 이름만 남긴다. */
  gone: boolean;
}

export interface WorkCompany {
  customerKey: string;
  /** 이 고객을 가리키던 다른 열쇠. 옛 링크로 들어온 고객을 찾는다. */
  aliases: string[];
  companyName: string;
  /** 담당 이름. 없으면 빈 글자. */
  owner: string;
  region: string | null;
  industry: string | null;
  /** 직원 수. 모르면 null 이고, 옛 답에는 없다. */
  employees?: number | null;
  phone: string | null;
  /** 마지막으로 연락한 날 · 다음에 연락하기로 한 날(YYYY-MM-DD). */
  lastContactOn: string | null;
  /** 그날이 전화한 날로 적힌 날인가. 채팅처럼 다른 연락이면 「통화」라고 쓰지 않는다. */
  lastContactCalled: boolean;
  nextContactOn: string | null;
  /** AI 가 이 고객에게 맞는 정책을 아직 다 확인하지 않았나. 그동안은 0건을 「없다」로 적지 않는다. */
  checking: boolean;
  version: number;
}

/** 맞는 정책인지 이미 정해졌나, 자료를 받아야 정해지나. 안 맞는 정책과 아직 읽는 중인 정책은 건으로 만들지 않는다. */
export type WorkFit = "can-apply" | "need-materials";

/** 진행하던 건은 AI가 다시 읽는 중이거나 안 맞는다고 바뀌어도 남는다. 그때는 맞는 척하지 않고 그대로 적는다. */
export type CaseFit = WorkFit | "reading" | "not-fit";

export interface WorkCase extends WorkPlace, WorkTrail {
  /** 고객 열쇠 | 정책 묶음 열쇠. */
  id: string;
  customerKey: string;
  bucketKey: string;
  /** 단계를 한 번도 저장하지 않은 건이면 null. */
  journeyId: string | null;
  attempt: number;
  fit: CaseFit;
  /** 「업무 현황」에 이미 올라 있는데 단계 줄은 없다 — 다른 화면에서 신청을 진행했을 수 있다. */
  elsewhere: boolean;
  /** 고객 답이 아니라 담당자가 다시 도전하기로 정한 건이면 그 까닭과 담당자. */
  retry: { why: string; by: string } | null;
  /** 「막혔어요」를 저장하고 아직 풀리지 않은 건. */
  stuck: boolean;
  /** 다시 연락하기로 한 날(YYYY-MM-DD). */
  followUpOn: string | null;
  version: number;
}

/** 아직 손대지 않은 「찾음」 건 — 수가 많아 줄 대신 `WorkData.policies` 의 번호로만 보낸다. */
export interface WaitingPolicies {
  ready: number[];
  materials: number[];
}

/** 안 맞는다고 정해진 정책의 수. 0 인 곳은 적지 않는다. 이름과 까닭은 펼칠 때 따로 읽는다(`no-fits.ts`). */
export interface NoFitCounts {
  /** 고객 열쇠 → 안 맞는 정책 수. */
  companies: Record<string, number>;
  /** 정책 묶음 열쇠 → 담당 이름 → 안 맞는 고객사 수. */
  policies: Record<string, Record<string, number>>;
}

/** 펼친 줄 하나. 까닭을 찾지 못했으면 null — 줄을 빼지 않고 못 찾았다고 적는다. */
export interface NoFitRow {
  customerKey: string;
  companyName: string;
  owner: string;
  bucketKey: string;
  title: string;
  why: string | null;
}

/** 「강사 질문함」의 답을 기다리는 질문 한 건. 작성자와 답은 담지 않는다. */
export interface WaitingQuestion {
  id: string;
  /** 고객사의 본 열쇠. */
  customerKey: string;
  companyName: string;
  /** 정책 질문만 있다. 업무 · 절차 단계 질문은 null. */
  bucketKey: string | null;
  policyTitle: string;
  text: string;
  /** 물은 사람이 직접 해 본 것. 답을 적는 칸을 연 앱만 보인다. 적지 않았으면 빈 글. */
  tried: string;
  askedAt: string;
}

export interface WaitingQuestions {
  /** 읽은 날(KST, YYYY-MM-DD). */
  today: string;
  /** 오래 기다린 것부터. */
  rows: WaitingQuestion[];
}

export interface WorkData {
  /** 읽은 때(ISO)와 그 날(KST, YYYY-MM-DD). */
  readAt: string;
  today: string;
  /** 내일부터 1년 안에서 평일인데 쉬는 날(공휴일). 「다음 근무일」을 화면도 서버와 같은 달력으로 센다. */
  daysOff: string[];
  policies: WorkPolicy[];
  companies: WorkCompany[];
  /** 단계를 저장한 적이 있거나 할 일이 걸린 건. */
  cases: WorkCase[];
  /** 고객 열쇠 → 손대지 않은 정책. */
  waiting: Record<string, WaitingPolicies>;
  /** 할 일을 읽지 못했으면 null — 화면은 「할 일 없음」이 아니라 읽지 못했다고 보인다. */
  duties: DutyResult | null;
  /** AI 가 아직 읽지 못한 정책. 컨설턴트에게 확인하라고 하지 않고 건수만 알린다. */
  reading: { bucketKey: string; title: string }[];
  noFits: NoFitCounts;
  failed: ReadFailure[];
}

export const caseId = (customerKey: string, bucketKey: string): string => `${customerKey}|${bucketKey}`;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 신청 마감이 빠른 것부터, 마감이 없는 것은 뒤, 같으면 묶음 열쇠 순.
 * 서버와 화면이 함께 쓴다 — 화면이 고객 한 곳을 끼워 넣은 뒤에도 같은 순서여야 `waiting` 의 번호가 맞는다.
 */
export const byApplyEnd = (a: WorkPolicy, b: WorkPolicy): number =>
  Number(a.applyEnd === null) - Number(b.applyEnd === null) ||
  compareText(a.applyEnd ?? "", b.applyEnd ?? "") ||
  compareText(a.bucketKey, b.bucketKey);

/** 손대지 않은 정책 번호를 건으로 펼친다 — 화면은 두 가지를 구별하지 않고 건 하나로만 다룬다. */
export function casesOf(data: Pick<WorkData, "cases" | "waiting" | "policies">): WorkCase[] {
  const seen = new Set(data.cases.map((c) => c.id));
  const all = [...data.cases];
  for (const [customerKey, waiting] of Object.entries(data.waiting)) {
    for (const fit of ["can-apply", "need-materials"] as const) {
      for (const at of fit === "can-apply" ? waiting.ready : waiting.materials) {
        const policy = data.policies[at];
        if (!policy) continue;
        const id = caseId(customerKey, policy.bucketKey);
        if (seen.has(id)) continue;
        all.push({
          id,
          customerKey,
          bucketKey: policy.bucketKey,
          journeyId: null,
          attempt: 1,
          stage: 1,
          place: "found",
          finished: false,
          ...NO_TRAIL,
          fit,
          elsewhere: false,
          retry: null,
          stuck: false,
          followUpOn: null,
          version: 0,
        });
      }
    }
  }
  return all;
}
