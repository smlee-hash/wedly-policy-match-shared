// 「컨설팅 진행 관리」 화면 셈 시험이 함께 쓰는 꾸민 자료 — 진짜 고객 · 사람 · 금액은 넣지 않는다.
import type { DutyLine, DutyResult } from "../../serve/policy-work/duty";
import type { JourneyPlace } from "../../serve/policy-journey/rules";
import type { WorkStage } from "../../serve/policy-work/stage";
import { caseId, type WorkCase, type WorkCompany, type WorkData, type WorkPolicy } from "../../serve/policy-work/types";
import type { WorkState } from "./work-state";

export const TODAY = "2026-12-24";

export const duty = (id: string, over: Partial<DutyLine> = {}): DutyLine => ({
  id,
  kind: "first_contact",
  group: "start",
  customerKey: "c1",
  companyName: "가나다식품",
  ownerName: "김담당",
  ownerRole: "consultant",
  bucketKey: null,
  policyTitle: null,
  journeyId: null,
  attempt: 1,
  reason: "",
  facts: {},
  dueOn: TODAY,
  dueAt: null,
  movedFrom: null,
  applyEnd: null,
  ref: null,
  markKey: id,
  asks: [],
  doneWhen: "call_linked",
  contact: null,
  fields: [],
  version: 1,
  ...over,
});

export const duties = (lines: DutyLine[] = [], over: Partial<DutyResult> = {}): DutyResult => ({
  duties: lines,
  doneToday: [],
  failed: [],
  noDuty: [],
  noOwner: [],
  notJudged: [],
  checking: [],
  ...over,
});

export const policy = (bucketKey: string, over: Partial<WorkPolicy> = {}): WorkPolicy => ({
  bucketKey,
  title: `정책 ${bucketKey}`,
  agency: null,
  category: "정책자금",
  supportType: null,
  applyEnd: null,
  summary: null,
  amountText: null,
  url: null,
  gone: false,
  ...over,
});

export const company = (customerKey: string, companyName: string, owner: string, over: Partial<WorkCompany> = {}): WorkCompany => ({
  customerKey,
  aliases: [],
  companyName,
  owner,
  region: null,
  industry: null,
  phone: null,
  lastContactOn: null,
  lastContactCalled: false,
  nextContactOn: null,
  checking: false,
  version: 1,
  ...over,
});

export const workCase = (
  customerKey: string,
  bucketKey: string,
  stage: WorkStage,
  place: JourneyPlace,
  over: Partial<WorkCase> = {},
): WorkCase => ({
  id: caseId(customerKey, bucketKey),
  customerKey,
  bucketKey,
  journeyId: null,
  attempt: 1,
  stage,
  place,
  finished: place === "declined" || place === "unknown",
  result: place === "won" ? "approved" : place === "lost" ? "rejected" : null,
  since: null,
  blanks: [],
  stoppedAt: place === "declined" ? 3 : null,
  fit: "can-apply",
  elsewhere: false,
  retry: null,
  stuck: false,
  followUpOn: null,
  version: 1,
  ...over,
});

export const work = (over: Partial<WorkData> = {}): WorkData => ({
  readAt: `${TODAY}T00:00:00.000Z`,
  today: TODAY,
  daysOff: ["2026-12-25", "2027-01-01"],
  policies: [],
  companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "이담당")],
  cases: [],
  waiting: {},
  duties: duties(),
  reading: [],
  noFits: { companies: {}, policies: {} },
  failed: [],
  ...over,
});

export const state = (over: Partial<WorkState> = {}): WorkState => ({
  tab: "today",
  owner: "",
  q: "",
  when: null,
  company: null,
  bucket: null,
  noReview: false,
  openCases: false,
  calendarKind: null,
  day: null,
  dutyId: null,
  policyKind: null,
  reach: "all",
  signal: null,
  quick: null,
  workType: null,
  closed: false,
  period: "30d",
  side: "all",
  ...over,
});
