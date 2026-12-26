import { describe, expect, it } from "vitest";
import { caseForPolicy, caseForWork, type CaseReadInput } from "./read";
import type { CaseBands, CaseRow, FailureGroupOf, WorkContext } from "./types";

function row(over: Partial<CaseRow> & { id: string }): CaseRow {
  return {
    customerKey: `b:${over.id}`,
    ownerName: "",
    bucketKey: "p1",
    attempt: 1,
    policyTitle: "정책 하나",
    category: "자금",
    agency: "기관 하나",
    result: "approved",
    closedAt: new Date("2026-11-17T03:00:00Z"),
    bands: {},
    tier: "high",
    checkKeys: [],
    blockerKinds: [],
    reviewedAt: null,
    rejectKind: "",
    shared: { blocker: "서류가 늦었다", solution: "미리 받아 두었다" },
    confirmedByName: "관리자A",
    confirmedAt: new Date("2026-12-01T00:00:00Z"),
    hiddenAt: null,
    ...over,
  };
}

const groupOf: FailureGroupOf = (category) =>
  category === "requirement" || category === "revenue" ? "요건이 안 맞음" : null;

function input(rows: CaseRow[], over: Partial<CaseReadInput> = {}): CaseReadInput {
  return {
    rows,
    population: [],
    failureGroupOf: groupOf,
    hasSeedCards: false,
    updatedAt: new Date("2026-12-20T01:00:00Z"),
    ...over,
  };
}

const CTX: WorkContext = {
  isOwn: (row) => row.customerKey === "b:me" && row.ownerName === "",
  bucketKey: "p1",
  category: "자금",
  agency: "기관 하나",
  stage: "applied",
  bands: { industry: "제조", region: "경기" },
  checkKeys: ["risk:tax"],
};

const PAGE = { offset: 0, limit: 10 };
const ids = (views: { id: string }[]) => views.map((v) => v.id);

describe("새지 않는지 — 두 답에 가릴 칸이 없다", () => {
  const hiddenBands: CaseBands = { industry: "제조", region: "경기" };
  const secretRow = (id: string, over: Partial<CaseRow> = {}) => {
    const base = row({
      id,
      customerKey: `b:SECRET-KEY-${id}`,
      ownerName: "SECRET-OWNER",
      tier: "SECRET-TIER",
      checkKeys: ["risk:tax", "SECRET-CHECK"],
      bands: Object.assign({ ...hiddenBands }, { amount: "SECRET-BAND" }),
      blockerKinds: ["docs", "SECRET-KIND"],
      reviewedAt: new Date("2026-11-18T00:00:00Z"),
      shared: Object.assign(
        { blocker: "서류가 늦었다", solution: "미리 받아 두었다" },
        { quote: "SECRET-QUOTE", raw: "SECRET-SHARED-RAW" },
      ),
      ...over,
    });
    return Object.assign(base, {
      quote: "SECRET-ROW-QUOTE",
      raw: "SECRET-RAW",
      amount: "SECRET-AMOUNT",
      phone: "SECRET-PHONE",
      managerName: "SECRET-MANAGER",
    });
  };
  const rows = [
    secretRow("c1"),
    secretRow("c2", { result: "rejected", rejectKind: "revenue", checkKeys: [] }),
    secretRow("c3", { result: "rejected", rejectKind: "SECRET-REJECT" }),
    secretRow("near", { bucketKey: "p2" }),
  ];
  const forbidden = [
    "SECRET",
    "customerKey",
    "ownerName",
    "closedAt",
    "checkKeys",
    '"raw"',
    '"quote"',
    '"amount"',
    "bucketKey",
    "rejectKind\"",
    "2026-11-17",
    "2026-11-18",
  ];
  const population = rows.map((r) => ({ customerKey: r.customerKey, ownerName: r.ownerName, bands: r.bands }));

  it("건 기준 답", () => {
    const same = caseForWork(input(rows, { population }), CTX);
    const near = caseForWork(input(rows, { population }), { ...CTX, bucketKey: "p9" });
    expect(same.cases.length).toBeGreaterThan(0);
    expect(same.warnings.length).toBeGreaterThan(0);
    expect(near.level).toBe("near");
    for (const answer of [same, near]) {
      const json = JSON.stringify(answer);
      for (const word of forbidden) expect(json).not.toContain(word);
    }
  });

  it("정책 기준 답", () => {
    const answer = caseForPolicy(input(rows, { population }), "p1", PAGE);
    expect(answer.total).toBe(3);
    expect(answer.blockers?.[0]?.solutions.length).toBe(3);
    const json = JSON.stringify(answer);
    for (const word of forbidden) expect(json).not.toContain(word);
  });

  it("확인 안 된 글 · 숨긴 글 · 다시 연 건의 글은 어떤 답에도 없다", () => {
    const draft = Object.assign(row({ id: "draft", shared: null, blockerKinds: ["docs"], reviewedAt: new Date() }), {
      draft: { blocker: "DRAFT-TEXT", solution: "DRAFT-TEXT" },
    });
    const text = { blocker: "GONE-TEXT", solution: "GONE-TEXT" };
    const gone = [
      draft,
      row({ id: "hidden", shared: text, hiddenAt: new Date(), blockerKinds: ["docs"], reviewedAt: new Date() }),
      row({ id: "reopened", shared: text, result: null, blockerKinds: ["docs"], reviewedAt: new Date() }),
      row({ id: "a", blockerKinds: ["docs"], reviewedAt: new Date() }),
      row({ id: "b", blockerKinds: ["docs"], reviewedAt: new Date() }),
    ];
    const work = caseForWork(input(gone), CTX);
    const policy = caseForPolicy(input(gone), "p1", PAGE);
    for (const json of [JSON.stringify(work), JSON.stringify(policy)]) {
      expect(json).not.toContain("DRAFT-TEXT");
      expect(json).not.toContain("GONE-TEXT");
      expect(json).not.toContain('"hidden"');
      expect(json).not.toContain('"reopened"');
      expect(json).not.toContain('"draft"');
    }
    expect(ids(policy.cases)).toEqual(["a", "b"]);
    // 확인 안 된 글의 분류는 숫자에는 든다.
    expect(policy.blockers?.[0]?.count).toBe(3);
  });
});

describe("caseForWork — 작업판의 비슷한 사례", () => {
  const similar = (id: string, over: Partial<CaseRow> = {}) => row({ id, checkKeys: ["risk:tax"], ...over });

  it("비슷한 사례를 먼저 담고 남은 자리를 같은 정책의 다른 사례로 채운다", () => {
    const got = caseForWork(
      input([similar("s1"), row({ id: "o1" }), row({ id: "o2" }), row({ id: "o3" }), row({ id: "n", bucketKey: "p2" })]),
      CTX,
    );
    expect(got.level).toBe("same");
    expect(ids(got.cases)).toEqual(["s1"]);
    expect(ids(got.others)).toEqual(["o1", "o2"]);
    expect(got.more).toBe(1);
    expect(got.cases[0]).not.toHaveProperty("policyTitle");
  });

  it("비슷한 사례가 자리를 다 채우면 다른 사례는 없고 나머지는 「더」로 센다", () => {
    const got = caseForWork(
      input([similar("s1"), similar("s2"), similar("s3"), similar("s4"), row({ id: "o1" })]),
      CTX,
    );
    expect(ids(got.cases)).toEqual(["s1", "s2", "s3"]);
    expect(got.others).toEqual([]);
    expect(got.more).toBe(2);
  });

  it("같은 정책의 다른 사례만 있어도 「같은 정책」이다", () => {
    const got = caseForWork(input([row({ id: "o1" })]), CTX, 1);
    expect(got.level).toBe("same");
    expect(got.cases).toEqual([]);
    expect(ids(got.others)).toEqual(["o1"]);
    expect(got.more).toBe(0);
  });

  it("이 정책에 글이 없으면 같은 분야 · 기관의 다른 정책 사례를 이름표와 함께 낸다", () => {
    const near = ["n1", "n2", "n3", "n4"].map((id) => row({ id, bucketKey: "p2", policyTitle: "정책 둘" }));
    const got = caseForWork(input(near, { hasSeedCards: true }), CTX);
    expect(got.level).toBe("near");
    expect(got.cases).toEqual([]);
    expect(ids(got.others)).toEqual(["n1", "n2", "n3"]);
    expect(got.others[0]?.policyTitle).toBe("정책 둘");
    expect(got.more).toBe(1);
  });

  it("사례가 하나도 없으면 자료실 카드가 있는지에 따라 답한다", () => {
    expect(caseForWork(input([], { hasSeedCards: true }), CTX).level).toBe("seed");
    expect(caseForWork(input([], { updatedAt: null }), CTX)).toEqual({
      level: "empty",
      counts: null,
      warnings: [],
      warningsByStage: { found: [], guided: [], decided: [], applied: [], closed: [] },
      cases: [],
      others: [],
      more: 0,
      updatedAt: null,
    });
    expect(caseForWork(input([row({ id: "self", customerKey: "b:me" })]), CTX).level).toBe("empty");
  });

  it("숫자와 경고는 같은 정책 줄로만 세고 글 사례가 없어도 낸다", () => {
    const quiet = (id: string, over: Partial<CaseRow> = {}) =>
      row({ id, shared: null, blockerKinds: ["docs"], reviewedAt: new Date(), ...over });
    const two = [quiet("a"), quiet("b"), quiet("x", { bucketKey: "p2" })];
    expect(caseForWork(input(two), CTX)).toMatchObject({ level: "empty", counts: null, warnings: [] });
    const got = caseForWork(input([...two, quiet("c")]), CTX);
    expect(got.level).toBe("empty");
    expect(got.counts).toMatchObject({ closed: 3, approved: 3, reviewed: 3 });
    expect(got.warnings).toEqual([
      { kind: "docs", label: "서류가 늦거나 모자람", count: 3, of: 3, solution: "", caseId: null },
    ]);
    expect(got.updatedAt).toBe("2026-12-20T01:00:00.000Z");
  });

  it("사례의 범주는 3곳 기준을 지난 것만 보이고 「같은 점」도 그 안에서 고른다", () => {
    const bands: CaseBands = { industry: "제조", region: "경기" };
    const population: CaseReadInput["population"] = [
      { customerKey: "b:1", ownerName: "", bands },
      { customerKey: "b:2", ownerName: "", bands },
      { customerKey: "b:3", ownerName: "", bands: { industry: "제조", region: "서울" } },
    ];
    const rows = [row({ id: "s", bands })];
    const two = caseForWork(input(rows, { population }), CTX);
    // 지역을 가리면 같은 범주가 하나뿐이라 「비슷한 사례」 자리에 두지 않는다.
    expect(two.cases).toEqual([]);
    expect(two.others[0]?.bands).toEqual({ industry: "제조" });
    expect(two.others[0]?.same).toEqual(["업종"]);
    const three = caseForWork(
      input(rows, { population: [...population, { customerKey: "b:4", ownerName: "", bands }] }),
      CTX,
    );
    expect(three.cases[0]?.bands).toEqual(bands);
    expect(three.cases[0]?.same).toEqual(["업종", "지역"]);
  });
});

describe("가린 범주는 자리와 차례로도 새지 않는다", () => {
  const jeju: WorkContext = { ...CTX, bands: { industry: "제조", region: "제주" }, checkKeys: [] };
  const company = (n: number, bands: CaseBands) => ({ customerKey: `b:${n}`, ownerName: "", bands });
  const seoul: CaseBands = { industry: "제조", region: "서울" };
  const jejuBands: CaseBands = { industry: "제조", region: "제주" };

  it("지역이 가려진 사례는 지역이 같아도 「비슷한 사례」가 아니다", () => {
    const population = [company(1, seoul), company(2, seoul), company(3, jejuBands)];
    const got = caseForWork(
      input(
        [
          row({ id: "s", bands: jejuBands, closedAt: new Date("2026-01-15T00:00:00Z") }),
          row({ id: "o", bands: seoul, closedAt: new Date("2026-12-15T00:00:00Z") }),
        ],
        { population },
      ),
      jeju,
    );
    expect(got.cases).toEqual([]);
    expect(ids(got.others)).toEqual(["o", "s"]);
    expect(got.others.map((view) => view.bands)).toEqual([{ industry: "제조" }, { industry: "제조" }]);
  });

  it("모두 가려지면 최근 순이다 — 다른 정책 사례도 같다", () => {
    const old = row({ id: "old", bands: jejuBands, closedAt: new Date("2026-01-15T00:00:00Z") });
    const recent = row({ id: "recent", closedAt: new Date("2026-12-15T00:00:00Z") });
    expect(ids(caseForWork(input([old, recent]), jeju).others)).toEqual(["recent", "old"]);
    const other = [old, recent].map((r) => ({ ...r, bucketKey: "p2" }));
    const near = caseForWork(input(other), jeju);
    expect(near.level).toBe("near");
    expect(ids(near.others)).toEqual(["recent", "old"]);
  });
});

describe("caseForPolicy — 정책 탭의 노하우", () => {
  const dated = (id: string, day: string, over: Partial<CaseRow> = {}) =>
    row({ id, closedAt: new Date(`${day}T00:00:00Z`), ...over });

  it("이 정책의 글 사례만 최근 순으로 쪽을 나눈다", () => {
    const rows = [
      dated("b", "2026-05-01"),
      dated("c", "2026-09-01"),
      dated("a", "2026-05-01"),
      dated("x", "2026-12-01", { bucketKey: "p2" }),
      dated("q", "2026-12-01", { shared: null }),
    ];
    expect(ids(caseForPolicy(input(rows), "p1", PAGE).cases)).toEqual(["c", "a", "b"]);
    const second = caseForPolicy(input(rows), "p1", { offset: 1, limit: 1 });
    expect(ids(second.cases)).toEqual(["a"]);
    expect(second.total).toBe(3);
    expect(second.cases[0]?.same).toEqual([]);
  });

  it("막 확인한 사례가 오래전에 끝났어도 맨 앞이다", () => {
    const rows = [
      dated("late", "2026-11-01"),
      dated("fresh", "2026-02-01", { confirmedAt: new Date("2026-12-24T00:00:00Z") }),
    ];
    expect(ids(caseForPolicy(input(rows), "p1", PAGE).cases)).toEqual(["fresh", "late"]);
  });

  it("이 정책의 글 사례가 없을 때만 다른 정책 사례를 정책 이름과 함께 낸다", () => {
    const near = ["n1", "n2", "n3", "n4"].map((id) => row({ id, bucketKey: "p2", policyTitle: "정책 둘" }));
    const got = caseForPolicy(input([row({ id: "quiet", shared: null }), ...near]), "p1", PAGE);
    expect(got).toMatchObject({ total: 0, cases: [], othersMore: 1 });
    expect(ids(got.others)).toEqual(["n1", "n2", "n3"]);
    // 다른 정책 줄은 분야와 기관이 둘 다 같은 것만 넘어온다(handler.ts nearRows).
    expect(got.others.map((item) => item.same)).toEqual(Array(3).fill(["분야", "기관"]));
    expect(got.others[0]?.policyTitle).toBe("정책 둘");
    expect(got.confirmed).toBeNull();

    const own = caseForPolicy(input([row({ id: "own" }), ...near]), "p1", PAGE);
    expect(own).toMatchObject({ total: 1, others: [], othersMore: 0 });
  });

  it("쪽 크기는 1~50 으로 자르고 음수 시작은 0 이다", () => {
    const rows = Array.from({ length: 60 }, (_, i) => row({ id: `c${String(i).padStart(2, "0")}` }));
    expect(caseForPolicy(input(rows), "p1", { offset: -5, limit: 500 }).cases).toHaveLength(50);
    expect(caseForPolicy(input(rows), "p1", { offset: -5, limit: 0 }).cases).toHaveLength(1);
    expect(ids(caseForPolicy(input(rows), "p1", { offset: -5, limit: 1 }).cases)).toEqual(["c00"]);
    expect(caseForPolicy(input(rows), "p1", { offset: Number.NaN, limit: Number.NaN }).cases).toHaveLength(1);
  });

  it("마지막으로 글을 확인한 사람과 한국 날짜를 낸다", () => {
    const rows = [
      row({ id: "a", confirmedByName: "관리자A", confirmedAt: new Date("2026-12-01T00:00:00Z") }),
      row({ id: "b", confirmedByName: "강사B", confirmedAt: new Date("2026-12-03T15:30:00Z") }),
      row({ id: "c", shared: null, confirmedByName: "관리자C", confirmedAt: new Date("2026-12-09T00:00:00Z") }),
    ];
    expect(caseForPolicy(input(rows), "p1", PAGE).confirmed).toEqual({ name: "강사B", at: "2026-12-04" });
    expect(caseForPolicy(input([]), "p1", PAGE).confirmed).toBeNull();
  });

  it("끝난 건이 3건 미만이면 숫자 · 탈락 이유 · 다시 도전 수를 내지 않는다", () => {
    const rows = [
      row({ id: "a", customerKey: "b:1", result: "rejected", rejectKind: "revenue" }),
      row({ id: "b", customerKey: "b:1", result: "approved", attempt: 2 }),
    ];
    expect(caseForPolicy(input(rows), "p1", PAGE)).toMatchObject({
      counts: null,
      blockers: null,
      rejectKinds: [],
      rejectUnknown: 0,
      retryWins: 0,
      total: 2,
    });
  });

  it("끝난 건이 3건이면 묶은 탈락 이유와 다시 도전 수를 낸다", () => {
    const rows = [
      row({ id: "a", customerKey: "b:1", result: "rejected", rejectKind: "revenue" }),
      row({ id: "b", customerKey: "b:1", result: "approved", attempt: 2 }),
      row({ id: "c", result: "rejected" }),
    ];
    const got = caseForPolicy(input(rows), "p1", PAGE);
    expect(got.counts).toMatchObject({ closed: 3, approved: 1, rejected: 2 });
    expect(got.rejectKinds).toEqual([{ label: "요건이 안 맞음", count: 1 }]);
    expect(got.rejectUnknown).toBe(1);
    expect(got.retryWins).toBe(1);
    expect(got.updatedAt).toBe("2026-12-20T01:00:00.000Z");
  });

  it("사례의 범주는 가림 기준을 거친다", () => {
    const rows = [row({ id: "a", bands: { industry: "제조" } })];
    expect(caseForPolicy(input(rows), "p1", PAGE).cases[0]?.bands).toEqual({});
  });
});
