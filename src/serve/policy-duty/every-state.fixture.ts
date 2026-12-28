/**
 * 할 일 규칙 시험 자료(NO.1092) — 기본 고객 사실 하나에 바꿀 부분만 덮어 만든다.
 * `everyState` 는 고객이 서 있을 수 있는 상태를 곱해 모두 만든다.
 * 달력: 오늘은 수요일 2026-12-23, 쉬는 날은 주말 · 12/25 · 1/1.
 */
import { isWeekend } from "../policy-deadline/business-days";
import type {
  CustomerFacts,
  DutyClock,
  DutyCustomer,
  JourneyFact,
  MarkFact,
  MaterialFact,
  OutcomeFact,
  PromiseFact,
} from "./facts";

export const TODAY = "2026-12-23";
const HOLIDAYS = ["2026-12-25", "2027-01-01"];
export const isDayOff = (key: string): boolean => isWeekend(key) || HOLIDAYS.includes(key);
export const CLOCK: DutyClock = { now: new Date(`${TODAY}T01:00:00.000Z`), today: TODAY, isDayOff };

export type Over = Partial<Omit<CustomerFacts, "customer">> & { customer?: Partial<DutyCustomer> };

export function customerFacts(over: Over = {}): CustomerFacts {
  const { customer, ...parts } = over;
  return {
    customer: {
      key: "c1",
      name: "가나상사",
      version: 0,
      ownerName: "김담당",
      ownerHasAccount: true,
      needsBizCert: false,
      external: null,
      finished: false,
      finishedOn: null,
      startedOn: "2026-12-01",
      contractOn: null,
      assignedAt: new Date("2026-12-01T01:00:00.000Z"),
      ...customer,
    },
    contacts: { firstOn: null, lastOn: null },
    promises: [],
    callDocs: [],
    policyDocs: [],
    materials: { state: "ready", rows: [], judgedOn: "2026-12-01" },
    journeys: [],
    outcomes: [],
    claims: [],
    proofs: [],
    contract: { hasBasis: true },
    plans: [],
    calls: [],
    turn: { on: null, nextOpenOn: null },
    alarm: { days: null, on: null },
    marks: [],
    doneToday: [],
    ...parts,
  };
}

export const journey = (over: Partial<JourneyFact> = {}): JourneyFact => ({
  id: "j1",
  bucketKey: "b1",
  title: "청년 창업 자금",
  attempt: 1,
  version: 1,
  applyEnd: null,
  fit: "can-apply",
  gone: false,
  guideDue: null,
  followUpOn: null,
  wait: null,
  firstSeenOn: "2026-12-01",
  closedOn: null,
  linkHint: null,
  newFileOn: null,
  stage: "found",
  decision: null,
  result: null,
  guidedAt: null,
  decidedAt: null,
  retriedAt: null,
  appliedAt: null,
  reviewed: false,
  ...over,
});

export const outcome = (over: Partial<OutcomeFact> = {}): OutcomeFact => ({
  id: "o1",
  name: "성장 자금",
  kind: "fund",
  stage: "applied",
  appliedOn: "2026-12-01",
  selectedOn: null,
  guaranteedOn: null,
  receivedOn: null,
  failedOn: null,
  bucketKey: null,
  attempt: null,
  needsClaim: false,
  claimsVersion: 0,
  changedOn: "2026-12-01",
  version: 1,
  ...over,
});

export const promise = (over: Partial<PromiseFact> = {}): PromiseFact => ({
  id: "p1",
  kind: "contact",
  what: "다시 연락",
  madeOn: "2026-12-14",
  dueOn: "2026-12-18",
  dueTime: "",
  fromOn: null,
  state: "open",
  version: 1,
  ...over,
});

export const material = (over: Partial<MaterialFact> = {}): MaterialFact => ({
  factKey: "flag:taxDelinquent",
  label: "세금 체납 여부",
  doc: "납세증명서",
  reason: "missing",
  first: true,
  noneOk: false,
  bucketKeys: ["b1"],
  closesOn: null,
  ask: "밀린 세금이 있으신가요?",
  ...over,
});

export const mark = (over: Partial<MarkFact> & Pick<MarkFact, "key">): MarkFact => ({
  state: "done",
  until: null,
  on: TODAY,
  version: 1,
  missed: false,
  at: CLOCK.now.getTime(),
  ...over,
});

const at = (day: string) => new Date(`${day}T01:00:00.000Z`);
const guided = { guidedAt: at("2026-12-03") };
const decided = { ...guided, decidedAt: at("2026-12-07") };
const applied = { ...decided, decision: "go", appliedAt: at("2026-12-09") };

const OWNERS: Partial<DutyCustomer>[] = [
  {},
  { ownerName: null, ownerHasAccount: false },
  { ownerName: "박담당", ownerHasAccount: false },
  { ownerName: "외부 컨설턴트", ownerHasAccount: false, external: { reviewerName: "이확인" } },
  { ownerName: "외부 컨설턴트", ownerHasAccount: false, external: { reviewerName: null } },
];
const CONTACTS: CustomerFacts["contacts"][] = [
  { firstOn: null, lastOn: null },
  { firstOn: "2026-12-02", lastOn: "2026-12-18" },
];
const FINISHED: Partial<DutyCustomer>[] = [{}, { finished: true, finishedOn: "2026-12-10" }];
const MATERIALS: CustomerFacts["materials"][] = [
  { state: "not-judged" },
  { state: "ready", rows: [], judgedOn: "2026-12-01" },
  { state: "ready", rows: [material()], judgedOn: "2026-12-01" },
  { state: "ready", rows: [material({ factKey: "doc:plan", label: "사업 계획서", doc: "사업 계획서" })], judgedOn: "2026-12-01" },
];

/** 단계 줄이 서 있을 수 있는 자리. 차례를 보는 자리는 `turn` 도 함께 바꾼다. */
const STAGES: Pick<CustomerFacts, "journeys" | "turn">[] = [
  [],
  [journey({ guideDue: { on: "2026-12-24", at: null } })],
  [journey({ stage: "guided", ...guided })],
  [journey({ stage: "decided", decision: "hold", ...decided })],
  [journey({ stage: "decided", decision: "go", ...decided })],
  [journey({ stage: "guided", ...guided, followUpOn: "2026-12-24", wait: { kind: "missed", on: "2026-12-22", why: "" } })],
  [journey({ stage: "decided", decision: "go", ...decided, followUpOn: "2026-12-24", wait: { kind: "stuck", on: "2026-12-21", why: "서류를 기다리는 중" } })],
  [journey({ stage: "decided", decision: "exclude", ...decided })],
  [journey({ stage: "applied", ...applied })],
  [journey({ stage: "closed", result: "rejected", closedOn: "2026-12-15", ...applied })],
  [journey({ stage: "closed", result: "approved", closedOn: "2026-12-15", ...applied })],
  [journey({ stage: "archived" })],
  [journey({ gone: true })],
  [journey({ applyEnd: "2026-12-22" })],
  [journey()],
  [journey({ fit: "reading", guideDue: { on: "2026-12-24", at: null } })],
  [journey({ fit: "not-fit", guideDue: { on: "2026-12-24", at: null } })],
].map((journeys) => ({ journeys, turn: { on: null, nextOpenOn: null } }));
STAGES.push({ journeys: [journey()], turn: { on: "2026-12-28", nextOpenOn: null } });
// 전에 다른 정책을 안내한 고객에게 새 정책의 차례가 온 상태.
STAGES.push({
  journeys: [
    journey({ guideDue: { on: "2026-12-24", at: "2026-12-24T01:00:00.000Z" } }),
    journey({ id: "j2", bucketKey: "b2", title: "시설 자금", stage: "guided", ...guided }),
  ],
  turn: { on: null, nextOpenOn: null },
});

const linked = { bucketKey: "b1", attempt: 1 };
const OUTCOMES: OutcomeFact[][] = [
  [],
  [outcome(linked)],
  [outcome({ ...linked, stage: "selected", selectedOn: "2026-12-14" })],
  [outcome({ ...linked, stage: "guaranteed", guaranteedOn: "2026-12-16" })],
  [outcome({ ...linked, stage: "received", receivedOn: "2026-12-18" })],
  [outcome({ ...linked, stage: "failed", failedOn: "2026-12-18" })],
  [outcome({ ...linked, stage: "selected" })],
  [outcome({ ...linked, kind: "cert", stage: "selected", selectedOn: "2026-12-14", noMoney: true })],
  [outcome({ ...linked, stage: "received", receivedOn: "2026-12-18", needsClaim: true })],
  [outcome()],
];

const calledDoc = (name: string, got: boolean) => ({ key: `docs:${name}`, name, calledOn: "2026-12-18", got });
/** 통화에서 읽은 서류 — 없음 · 안 받음 · 받음이 섞임 · 모두 받음. 조합 수를 늘리지 않게 돌아가며 싣는다. */
const CALL_DOCS: CustomerFacts["callDocs"][] = [
  [],
  [calledDoc("등본", false)],
  [calledDoc("등본", false), calledDoc("초본", true)],
  [calledDoc("초본", true)],
];

export function everyState(): CustomerFacts[] {
  const all: CustomerFacts[] = [];
  for (const owner of OWNERS)
    for (const contacts of CONTACTS)
      for (const finished of FINISHED)
        for (const materials of MATERIALS)
          for (const stage of STAGES)
            for (const outcomes of OUTCOMES)
              for (const hasBasis of [true, false]) {
                const customer = { ...owner, ...finished, key: `s${all.length}` };
                const callDocs = CALL_DOCS[all.length % CALL_DOCS.length]!;
                all.push(customerFacts({ customer, contacts, materials, callDocs, ...stage, outcomes, contract: { hasBasis } }));
              }
  return all;
}
