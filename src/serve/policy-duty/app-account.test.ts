// 「앱 계정만 있는 담당」의 고객이 할 일에서 담당 몫으로 나오는지 — 고객사 읽기(guideSource)부터 할 일 만들기(dutyLoader)까지 잇는다.
import { describe, expect, it } from "vitest";

import { guideSource, type AppAccount, type GuideReadDb } from "../policy-deadline/guide-db";
import { loadGuideCompanies } from "../policy-deadline/guide-load";
import type { ReadSource } from "../policy-deadline/types";
import { CLOCK, customerFacts, isDayOff, promise, TODAY } from "./every-state.fixture";
import type { CustomerFacts, FactPart } from "./facts";
import { dutyLoader } from "./load";
import type { FactReaders, PartReader } from "./load-context";

const OWNER = "김담당";
const account = (approved = true): AppAccount => ({ name: OWNER, approved });

const read: ReadSource = {
  companies: async () => [],
  buckets: async () => [],
  matchCounts: async () => [],
  matches: async () => [],
  matchKeys: async () => [],
  progress: async () => [],
  lastRun: async () => null,
};

const dbOf = (readConsultantIds: string[]): GuideReadDb => ({
  consultingPromise: { findMany: async () => [] },
  policyDeadlineCompany: {
    findMany: async () => [
      { customerKey: "c1", aliases: [], companyName: "가나상사", consultantNames: [OWNER], readConsultantIds, profile: null, bizno: "1234567890", error: null },
    ],
  },
  policyGuideCompany: { findMany: async () => [] },
  policyGuideDay: { findMany: async () => [] },
});

/** 고객 사실만 시험 자료로 답한다. 누가 맡는지는 고객사 읽기가 정한다. */
function readersOf(facts: CustomerFacts): FactReaders {
  const answer =
    <P extends FactPart>(part: P): PartReader<P> =>
    async (ctx) =>
      new Map(ctx.companies.map((company) => [company.key, facts[part]!]));
  return {
    contacts: answer("contacts"),
    promises: answer("promises"),
    callDocs: answer("callDocs"),
    materials: answer("materials"),
    journeys: answer("journeys"),
    policyDocs: answer("policyDocs"),
    outcomes: answer("outcomes"),
    claims: answer("claims"),
    proofs: answer("proofs"),
    contract: answer("contract"),
    plans: answer("plans"),
    calls: answer("calls"),
    turn: answer("turn"),
    alarm: answer("alarm"),
    marks: answer("marks"),
    doneToday: answer("doneToday"),
  };
}

async function dutiesFor(
  appAccounts: AppAccount[],
  { erpIds = [] as string[], facts = customerFacts(), external = [] as string[] } = {},
) {
  const source = guideSource(dbOf(erpIds), {
    read,
    stages: async () => [],
    appAccounts: async () => appAccounts,
    today: () => TODAY,
  });
  const companies = await source.companies({});
  const loader = dutyLoader({
    source,
    signals: async () => [],
    readers: readersOf(facts),
    externalNames: async () => new Set(external),
    looseMarks: async () => [],
    storedMarks: async () => new Map(),
    dutySaves: async () => [],
    isDayOff,
    now: () => CLOCK.now,
  });
  const result = await loader.read({ companies, loaded: await loadGuideCompanies(companies, source) });
  const of = (kind: string) => result.duties.filter((duty) => duty.kind === kind);
  return { ...result, of };
}

const mine = { customerKey: "c1", ownerName: OWNER, ownerRole: "consultant" };
const toAdmin = { customerKey: "c1", ownerName: null, ownerRole: "admin", reason: "no_account" };

describe("앱 계정만 있는 담당의 할 일", () => {
  it("첫 연락이 그 담당 몫으로 나오고 「담당 정하기」는 없다", async () => {
    const { of, noOwner } = await dutiesFor([account()]);
    expect(of("first_contact")).toMatchObject([mine]);
    expect(of("owner")).toEqual([]);
    expect(noOwner).toEqual([]);
  });

  it("앱 계정이 승인 전이면 관리자에게 「담당 정하기」가 가고 첫 연락은 나오지 않는다", async () => {
    const { of, noOwner } = await dutiesFor([account(false)]);
    expect(of("owner")).toMatchObject([toAdmin]);
    expect(of("first_contact")).toEqual([]);
    expect(noOwner).toEqual(["c1"]);
  });

  it("두 앱에 모두 계정이 있어도 첫 연락은 한 줄이다", async () => {
    const { of } = await dutiesFor([account()], { erpIds: ["u1"] });
    expect(of("first_contact")).toMatchObject([mine]);
    expect(of("owner")).toEqual([]);
  });

  it("같은 이름의 앱 계정이 둘이면 자동으로 정하지 않고 관리자에게 보낸다", async () => {
    const { duties, of } = await dutiesFor([account(), account()]);
    expect(of("owner")).toMatchObject([toAdmin]);
    expect(duties.filter((duty) => duty.ownerName === OWNER)).toEqual([]);
  });

  it("날짜가 지난 연락 약속은 그 담당 몫이고 약속한 날짜 그대로다", async () => {
    const facts = customerFacts({
      contacts: { firstOn: "2026-12-14", lastOn: "2026-12-14" },
      promises: [promise({ madeOn: "2026-12-14", dueOn: "2026-12-18" })],
    });
    const { of } = await dutiesFor([account()], { facts });
    expect(of("promise")).toMatchObject([{ ...mine, dueOn: "2026-12-18" }]);
  });

  it("외부 컨설턴트 명단(externalNames)에 들어 있더라도 승인된 앱 계정이 있으면 본인 몫으로 열리고 no_reviewer 가 생기지 않는다", async () => {
    const { of, noOwner } = await dutiesFor([account()], { external: [OWNER] });
    expect(of("first_contact")).toMatchObject([mine]);
    expect(of("owner")).toEqual([]);
    expect(noOwner).toEqual([]);
  });
});
