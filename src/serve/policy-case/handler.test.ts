import { afterEach, describe, expect, it, vi } from "vitest";
import { CASE_POPULATION_KEY, CASE_SYNC_KEY } from "./cache";
import { handleKnowhowGet, handleKnowhowPost, type KnowhowDeps, type KnowhowViewer } from "./handler";
import {
  CUSTOMER,
  caseRecord,
  failureLabelOf,
  fakeDb,
  fakeDeps,
  ILLUA,
  MANAGER,
  MEMBER,
  NOW,
  tipRecord,
  unmetRecords,
  type FakeTables,
} from "./knowhow.fixture";

afterEach(() => vi.restoreAllMocks());

const query = (values: Record<string, string>) => new URLSearchParams(values);
type Answer = { success: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } };

async function get(tables: Partial<FakeTables>, params: Record<string, string>, viewer: KnowhowViewer = MEMBER) {
  const fake = fakeDb(tables);
  const reply = await handleKnowhowGet(query(params), viewer, fakeDeps(fake.db));
  return { ...fake, status: reply.status, body: reply.body as Answer };
}

const reviewed = (id: string, over: Parameters<typeof caseRecord>[0] | object = {}) =>
  caseRecord({ id, reviewedAt: new Date("2026-12-01T00:00:00Z"), ...over });

describe("1. 남의 고객은 열리지 않는다", () => {
  it("권한이 없거나 없는 고객은 같은 404 이고 DB 를 한 번도 읽지 않는다", async () => {
    const answer = await get({ cases: [caseRecord({ id: "c1" })] }, { customer: "b:2222222222", bucket: "p1" });
    expect(answer.status).toBe(404);
    expect(answer.body.error).toEqual({ code: "NOT_FOUND", message: "고객사를 찾을 수 없습니다." });
    expect(answer.calls).toEqual([]);
  });

  it("같은 전화번호·다른 상호의 단계 줄은 쓰지 않는다", async () => {
    const phone = { customerKey: "p:01011112222", ownerName: "시험상사", companyName: "시험상사", keys: ["p:01011112222"] };
    const rows = [
      ...["a", "b"].map((id) => reviewed(id, { blockerKinds: ["eligibility"] })),
      ...["c", "d"].map((id) => reviewed(id, { blockerKinds: ["agency"] })),
    ];
    const journey = (ownerName: string, stage: string) => ({ customerKey: phone.customerKey, ownerName, bucketKey: "p1", stage });
    const fake = fakeDb({ cases: rows, journeys: [journey("남의회사", "applied"), journey("시험상사", "found")] });
    const reply = await handleKnowhowGet(
      query({ customer: phone.customerKey, bucket: "p1" }),
      MEMBER,
      fakeDeps(fake.db, { customerOf: async () => phone }),
    );
    const warnings = (reply.body as { data: { warnings: { kind: string }[] } }).data.warnings;
    expect(warnings.map((w) => w.kind)).toEqual(["eligibility"]);
  });

  it("건 기준 답은 비슷한 사례·경고·갱신 때를 낸다", async () => {
    const answer = await get(
      {
        cases: [reviewed("a", { bands: { industry: "제조", revenue: "10~30억" } })],
        companies: [{ customerKey: CUSTOMER.customerKey, companyName: "시험상사", profile: { industry: "제조업", lastYearRevenueKrw: 2_000_000_000 } }],
        cache: [
          { key: CASE_SYNC_KEY, value: { at: "2026-12-25T00:00:00.000Z" } },
          {
            key: CASE_POPULATION_KEY,
            value: { at: "2026-12-25T00:00:00.000Z", companies: Array.from({ length: 3 }, () => ({ industry: "제조", revenue: "10~30억" })) },
          },
        ],
      },
      { customer: CUSTOMER.customerKey, bucket: "p1" },
    );
    expect(answer.status).toBe(200);
    expect(answer.body.data).toMatchObject({
      level: "same",
      updatedAt: "2026-12-25T00:00:00.000Z",
      cases: [{ id: "a", same: ["업종", "매출 구간"], bands: { industry: "제조", revenue: "10~30억" } }],
    });
  });
});

describe("2·3. 밖으로 나가지 않는 것", () => {
  const MARK = {
    key: "b:9999999999",
    owner: "표식상호QQ",
    consultant: "표식담당KK",
    phone: "010-9999-8888",
    money: "7,777만원",
    quote: "표식인용VV",
    raw: "표식원문RR",
    other: "표식기타ZZ",
  };
  const planted: Partial<FakeTables> = {
    cases: [
      reviewed("a", {
        customerKey: MARK.key,
        ownerName: MARK.owner,
        bands: { industry: "제조", memo: MARK.other },
        checkKeys: [MARK.quote],
        blockerKinds: ["docs", MARK.other],
        rejectKind: MARK.other,
        result: "rejected",
        draft: { blocker: { text: MARK.raw, quote: MARK.quote, source: MARK.consultant }, solution: MARK.money },
        confirmedById: MARK.other,
        undoState: { by: MARK.consultant, prev: MARK.phone },
      }),
      reviewed("b", { customerKey: MARK.key, ownerName: MARK.owner, shareStatus: "none", shared: { blocker: MARK.raw, solution: MARK.money } }),
      reviewed("c"),
    ],
    tips: [
      tipRecord({
        id: "t1",
        status: "recheck",
        nextText: MARK.raw,
        flags: [{ key: "erp:99", name: MARK.consultant, at: "2026-12-01T00:00:00.000Z" }],
        confirmedById: MARK.other,
        undoState: { by: MARK.phone },
      }),
      tipRecord({ id: "t2", status: "proposed", text: MARK.quote }),
      tipRecord({ id: "t3" }),
    ],
    reviews: [{ customerKey: MARK.key, ownerName: MARK.owner, bucketKey: "p1", attempt: 1, blockerNote: MARK.raw, solvedNote: MARK.phone }],
    companies: [{ customerKey: CUSTOMER.customerKey, companyName: MARK.owner, profile: { industry: "제조업", ceo: MARK.consultant, phone: MARK.phone } }],
    matches: [
      {
        customerKey: CUSTOMER.customerKey,
        bucketKey: "p1",
        checkItems: [{ label: "a", what: "a", group: "company", rank: 1, where: "w", evidence: MARK.quote, current: MARK.money }],
      },
    ],
  };

  const marksIn = (body: unknown) => Object.values(MARK).filter((mark) => JSON.stringify(body).includes(mark));

  it.each([
    ["담당자", MEMBER],
    ["컨설턴트 앱", ILLUA],
  ])("%s 답에는 열쇠·상호·담당자·전화·금액·인용·원문이 없다", async (_name, viewer) => {
    const policy = await get(planted, { bucket: "p1" }, viewer);
    const work = await get(planted, { customer: CUSTOMER.customerKey, bucket: "p1" }, viewer);
    const fake = fakeDb(planted);
    const flag = await handleKnowhowPost({ action: "flag", tipId: "t3", version: 1 }, viewer, fakeDeps(fake.db));
    const unflag = await handleKnowhowPost({ action: "unflag", tipId: "t3" }, viewer, fakeDeps(fake.db));
    for (const reply of [policy, work, flag, unflag]) {
      expect(reply.status).toBe(200);
      expect(marksIn(reply.body)).toEqual([]);
    }
    expect(JSON.stringify(policy.body)).toContain("서류가 늦었다");
  });

  it("관리자가 아니면 proposals 칸 이름 자체가 없고, 관리자에게는 원문이 함께 온다", async () => {
    const member = await get(planted, { bucket: "p1" }, MEMBER);
    expect(JSON.stringify(member.body)).not.toContain('"proposals"');
    expect(member.calls).not.toContain("review.findMany");

    const manager = await get(planted, { bucket: "p1" }, MANAGER);
    const proposals = manager.body.data?.proposals as { id: string; kind: string; raw?: { blocker: string } }[];
    expect(proposals.map((p) => [p.kind, p.id])).toEqual([
      ["tip", "t1"],
      ["tip", "t2"],
      ["case", "b"],
    ]);
    expect(proposals[2].raw).toEqual({ blocker: MARK.raw, solution: MARK.phone });
  });

  it("사례 제안의 범주도 가림을 거친다", async () => {
    const manager = await get(
      { cases: [reviewed("b", { shareStatus: "none", bands: { industry: "제조", region: "서울" } })] },
      { bucket: "p1" },
      MANAGER,
    );
    expect(manager.body.data?.proposals).toMatchObject([{ kind: "case", bands: {} }]);
  });
});

describe("정책 기준 답의 다른 정책 사례", () => {
  const other = reviewed("n", { bucketKey: "p2", policyTitle: "정책 둘" });

  it("같은 분야·기관의 것만 찾고, 다른 정책의 숫자는 이 정책에 섞지 않는다", async () => {
    const far = reviewed("f", { bucketKey: "p3", agency: "기관 둘" });
    const answer = await get(
      { cases: [other, far], buckets: [{ bucketKey: "p1", category: "정책자금", agency: "기관 하나" }] },
      { bucket: "p1" },
    );
    const data = answer.body.data as { others: { id: string; policyTitle: string; same: string[] }[] };
    expect(answer.body.data).toMatchObject({ total: 0, counts: null, blockers: null, head: { checkedAt: null } });
    expect(data.others.map((view) => [view.id, view.policyTitle, view.same])).toEqual([["n", "정책 둘", ["분야", "기관"]]]);
  });

  it("둘 가운데 하나만 같으면 「같은 점: 분야 · 기관」이라고 말하지 않게 찾지 않는다", async () => {
    const otherAgency = reviewed("a", { bucketKey: "p3", agency: "기관 둘" });
    const otherField = reviewed("b", { bucketKey: "p4", category: "인증제도" });
    const answer = await get(
      { cases: [otherAgency, otherField], buckets: [{ bucketKey: "p1", category: "정책자금", agency: "기관 하나" }] },
      { bucket: "p1" },
    );
    expect(answer.body.data).toMatchObject({ others: [], othersMore: 0 });
  });

  it.each([
    ["분야", { category: "" }],
    ["기관", { agency: "" }],
  ])("%s가 빈 글이면 빈 글끼리 같다고 하지 않는다", async (_name, blank) => {
    const answer = await get(
      { cases: [reviewed("n", { bucketKey: "p2", ...blank })], buckets: [{ bucketKey: "p1", category: "정책자금", agency: "기관 하나", ...blank }] },
      { bucket: "p1" },
    );
    expect(answer.body.data).toMatchObject({ others: [], othersMore: 0 });
  });

  it("분야를 모르거나 이 정책의 사례가 있으면 찾지 않는다", async () => {
    const unknown = await get({ cases: [other] }, { bucket: "p1" });
    expect(unknown.body.data).toMatchObject({ others: [], othersMore: 0 });
    const own = await get({ cases: [other, reviewed("own")] }, { bucket: "p1" });
    expect(own.body.data).toMatchObject({ total: 1, others: [] });
    expect(own.calls.filter((call) => call === "case.findMany")).toHaveLength(1);
  });
});

describe("4. 숫자를 볼 수 없는 사람에게는 서버가 뺀다", () => {
  const cases = [
    ...["a", "b", "c"].map((id) => reviewed(id, { blockerKinds: ["docs"], result: "rejected", rejectKind: "score" })),
    reviewed("d", { customerKey: "b:a", attempt: 2, result: "approved" }),
    reviewed("e", { blockerKinds: ["docs"], result: "rejected" }),
  ];
  const tables: Partial<FakeTables> = {
    cases,
    tips: [tipRecord({ id: "t", nextText: "바꿀 문장", sourceCaseIds: ["a"] })],
    journeys: [{ customerKey: CUSTOMER.customerKey, ownerName: "", bucketKey: "p1", stage: "decided" }],
  };

  it("정책 기준", async () => {
    const full = await get(tables, { bucket: "p1" });
    expect(full.body.data).toMatchObject({ counts: { closed: 5 }, rejectUnknown: 1, retryWins: 1, head: { cases: 5 } });

    const hidden = await get(tables, { bucket: "p1" }, ILLUA);
    const data = hidden.body.data as { blockers: object[]; total: number; head: object };
    expect(hidden.body.data).toMatchObject({ counts: null, rejectKinds: [], rejectUnknown: 0, retryWins: 0 });
    expect(data.head).toMatchObject({ cases: null });
    expect(data.blockers).toHaveLength(1);
    expect(data.blockers[0]).not.toHaveProperty("count");
    expect(data.total).toBe(5);
  });

  it("건 기준", async () => {
    const full = await get(tables, { customer: CUSTOMER.customerKey, bucket: "p1" });
    expect(full.body.data).toMatchObject({
      warnings: [{ kind: "docs", count: 4, of: 5 }],
      warningsByStage: { guided: [], applied: [{ kind: "docs", count: 4, of: 5 }] },
    });

    const hidden = await get(tables, { customer: CUSTOMER.customerKey, bucket: "p1" }, ILLUA);
    const warnings = hidden.body.data?.warnings as object[];
    expect(hidden.body.data?.counts).toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toHaveProperty("count");
    expect(warnings[0]).not.toHaveProperty("of");
    const byStage = hidden.body.data?.warningsByStage as Record<string, object[]>;
    expect(Object.keys(byStage)).toEqual(["found", "guided", "decided", "applied", "closed"]);
    expect(byStage.applied).toHaveLength(1);
    expect(JSON.stringify(byStage)).not.toMatch(/"count"|"of"/);
  });

  it("관리자라도 숫자를 볼 수 없으면 제안의 근거 건수를 뺀다", async () => {
    const answer = await get(tables, { bucket: "p1" }, { ...MANAGER, showCounts: false });
    expect((answer.body.data?.proposals as object[])[0]).not.toHaveProperty("basis");
  });
});

describe("5. 탈락 묶음", () => {
  const rejected = (id: string, rejectKind: string) => reviewed(id, { result: "rejected", rejectKind });

  it("묶음으로 세고, 포기는 빼고, 이유 없는 탈락은 따로 센다", async () => {
    const answer = await get(
      {
        cases: [
          rejected("a", "requirement"),
          rejected("b", "sales"),
          rejected("c", "score"),
          rejected("d", "priority"),
          rejected("e", ""),
          reviewed("f", { result: "dropped", rejectKind: "gaveup" }),
        ],
      },
      { bucket: "p1" },
    );
    const data = answer.body.data as { rejectKinds: { label: string; count: number }[]; rejectUnknown: number; counts: { rejected: number } };
    expect(data.rejectKinds).toEqual([
      { label: "심사 점수", count: 2 },
      { label: "요건이 안 맞음", count: 2 },
    ]);
    expect(data.rejectUnknown).toBe(1);
    expect(data.rejectKinds.reduce((sum, k) => sum + k.count, 0) + data.rejectUnknown).toBe(data.counts.rejected);
  });

  it("끝난 건이 3건 미만이면 숫자를 내지 않는다", async () => {
    const answer = await get({ cases: [rejected("a", "score"), rejected("b", "score")] }, { bucket: "p1" });
    expect(answer.body.data).toMatchObject({ counts: null, rejectKinds: [], rejectUnknown: 0, retryWins: 0, head: { cases: null } });
  });
});

describe("6. 읽기 실패는 빈 목록이 아니다", () => {
  it.each([{ bucket: "p1" }, { customer: CUSTOMER.customerKey, bucket: "p1" }] as Record<string, string>[])(
    "DB 가 던지면 500 이고 원래 오류 글은 나가지 않는다 %#",
    async (params) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const fake = fakeDb();
      fake.db.consultingPolicyCase.findMany = () => Promise.reject(new TypeError("비밀 연결 문자열 b:1111111111"));
      const reply = await handleKnowhowGet(query(params), MEMBER, fakeDeps(fake.db));
      expect(reply).toEqual({
        status: 500,
        body: { success: false, error: { code: "INTERNAL", message: "노하우를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요." } },
      });
      expect(log.mock.calls).toEqual([["[정책 노하우] 읽기 실패", "TypeError"]]);
    },
  );

  it.each([
    {},
    { bucket: "" },
    { bucket: "x".repeat(301) },
    { bucket: "p1", customer: "" },
    { bucket: "p1", customer: "B:1" },
    { bucket: "p1", customer: "b:가 나" },
    { bucket: "p1", offset: "-1" },
    { bucket: "p1", limit: "0" },
    { bucket: "p1", limit: "51" },
    { bucket: "p1", limit: "abc" },
  ] as Record<string, string>[])("입력이 틀리면 400 이고 DB 를 읽지 않는다 %o", async (params) => {
    const answer = await get({}, params);
    expect(answer.status).toBe(400);
    expect(answer.body.error?.code).toBe("VALIDATION");
    expect(answer.calls).toEqual([]);
  });

  it("쪽 나눔", async () => {
    const answer = await get({ cases: ["a", "b", "c"].map((id) => reviewed(id)) }, { bucket: "p1", offset: "1", limit: "1" });
    expect(answer.body.data).toMatchObject({ total: 3, cases: [{ id: "b" }] });
  });

  it("머리의 확인 날·이름은 요령과 사례 가운데 늦은 것", async () => {
    const answer = await get(
      {
        cases: [reviewed("a")],
        tips: [tipRecord({ id: "t", confirmedAt: new Date("2026-12-20T20:00:00Z"), confirmedByName: "강사B" })],
      },
      { bucket: "p1" },
    );
    expect(answer.body.data?.head).toMatchObject({ checkedAt: "2026-12-21", checkedByName: "강사B" });
  });
});

describe("8. 판정 점검 제안", () => {
  async function view(tables: Partial<FakeTables>, viewer: KnowhowViewer = MANAGER, over: Partial<KnowhowDeps> = { failureLabelOf }) {
    const fake = fakeDb(tables);
    const reply = await handleKnowhowGet(query({ bucket: "p1" }), viewer, fakeDeps(fake.db, over));
    const data = (reply.body as Answer).data!;
    return { ...fake, data, proposals: data.proposals as { kind: string; id: string }[] | undefined };
  }
  const missing = {
    id: "missing",
    kind: "fit",
    rule: "missing",
    total: 5,
    count: 5,
    details: [{ label: "매출 조건", count: 3 }],
    unknown: 2,
    item: "",
    version: 0,
  };

  it("요령 · 사례 제안이 없어도 나온다", async () => {
    const answer = await view({ cases: unmetRecords(5) });
    expect(answer.proposals).toEqual([missing]);
    expect(answer.calls).not.toContain("review.findMany");
  });

  it("차례는 요령 → 사례 → 판정 점검", async () => {
    const answer = await view({
      cases: [...unmetRecords(5), reviewed("new", { shareStatus: "none" })],
      tips: [tipRecord({ id: "t", status: "proposed" })],
    });
    expect(answer.proposals?.map((one) => one.kind)).toEqual(["tip", "case", "fit"]);
  });

  it("근거가 모자라면 저장 줄을 읽지 않는다", async () => {
    const answer = await view({ cases: unmetRecords(4) });
    expect(answer.proposals).toEqual([]);
    expect(answer.calls).not.toContain("fit.findMany");
  });

  it("정한 제안은 숨기고, 다른 정책의 저장 줄은 보지 않는다", async () => {
    const fit = (bucketKey: string) => ({
      id: "f",
      bucketKey,
      ruleKey: "missing",
      status: "dismissed",
      evidence: { count: 5 },
      decidedById: "erp:1",
      decidedByName: "관리자A",
      decidedAt: NOW,
      version: 1,
    });
    expect((await view({ cases: unmetRecords(5), fits: [fit("p1")] })).proposals).toEqual([]);
    expect((await view({ cases: unmetRecords(5), fits: [fit("p2")] })).proposals).toEqual([missing]);
  });

  it("다른 정책의 끝난 건은 세지 않는다", async () => {
    const others = unmetRecords(5, { bucketKey: "p2" }).map((row) => ({ ...row, id: `o-${row.id}` }));
    const answer = await view({
      cases: [...unmetRecords(4, { shareStatus: "none" }), ...others],
      buckets: [{ bucketKey: "p1", category: "정책자금", agency: "기관 하나" }],
    });
    expect(answer.proposals).toEqual([]);
  });

  it("관리자가 아니면 칸 자체가 없고 저장 표를 읽지 않는다", async () => {
    const answer = await view({ cases: unmetRecords(5) }, MEMBER);
    expect(answer.data).not.toHaveProperty("proposals");
    expect(answer.calls).not.toContain("fit.findMany");
  });

  it("숫자를 못 보는 관리자에게는 판정 점검만 없다", async () => {
    const answer = await view(
      { cases: unmetRecords(5), tips: [tipRecord({ id: "t", status: "proposed" })] },
      { ...MANAGER, showCounts: false },
    );
    expect(answer.proposals?.map((one) => one.kind)).toEqual(["tip"]);
  });

  it("이름 함수가 없는 앱에는 없다", async () => {
    const answer = await view({ cases: unmetRecords(5) }, MANAGER, {});
    expect(answer.proposals).toEqual([]);
    expect(answer.calls).not.toContain("fit.findMany");
  });

  it("저장 표가 없는 앱에는 없다", async () => {
    const fake = fakeDb({ cases: unmetRecords(5) });
    delete fake.db.consultingPolicyFitCheck;
    const reply = await handleKnowhowGet(query({ bucket: "p1" }), MANAGER, fakeDeps(fake.db, { failureLabelOf }));
    expect(reply.status).toBe(200);
    expect((reply.body as Answer).data?.proposals).toEqual([]);
  });

  it("제안에는 고객 열쇠 · 상호가 없다", async () => {
    const cases = unmetRecords(5, { ownerName: "표식상호QQ", checkKeys: ["field:cert"] });
    const answer = await view({ cases });
    expect(JSON.stringify(answer.proposals)).not.toMatch(/b:unmet|표식상호QQ/);
  });
});
