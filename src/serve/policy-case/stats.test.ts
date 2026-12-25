import { describe, expect, it } from "vitest";
import {
  blockersOf,
  countsOf,
  MIN_CLOSED,
  MIN_REVIEWED,
  MIN_WARNING,
  publicCounts,
  rejectsOf,
  retryWinsOf,
  warningsByStageOf,
  warningsOf,
} from "./stats";
import type { CaseRow, FailureGroupOf } from "./types";

let seq = 0;
function row(over: Partial<CaseRow> = {}): CaseRow {
  seq += 1;
  const id = over.id ?? `r${seq}`;
  return {
    id,
    customerKey: `b:${id}`,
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
    shared: null,
    confirmedByName: "",
    confirmedAt: null,
    hiddenAt: null,
    ...over,
  };
}

const REVIEWED = new Date("2026-11-18T00:00:00Z");
const HIDDEN = new Date("2026-11-19T00:00:00Z");
const reviewed = (blockerKinds: string[], over: Partial<CaseRow> = {}) =>
  row({ reviewedAt: REVIEWED, blockerKinds, ...over });
const solved = (id: string, solution: string, day: string, blockerKinds = ["docs"]) =>
  reviewed(blockerKinds, {
    id,
    shared: { blocker: "막혔다", solution },
    confirmedAt: new Date(`${day}T00:00:00Z`),
  });

/** 시험용 묶음 함수. 실제 것은 성과 규칙 쪽의 failureGroupOf 다. */
const GROUPS: Record<string, string | null> = {
  requirement: "요건이 안 맞음",
  revenue: "요건이 안 맞음",
  credit: "요건이 안 맞음",
  debt: "요건이 안 맞음",
  years: "요건이 안 맞음",
  industry: "요건이 안 맞음",
  overlap: "요건이 안 맞음",
  score: "점수가 모자람",
  priority: "점수가 모자람",
  docs: "서류가 모자람",
  budget: "예산이 먼저 끝남",
  other: "기타",
  unknown: "기타",
  gaveup: null,
};
const groupOf: FailureGroupOf = (category) => GROUPS[category] ?? null;

describe("countsOf · publicCounts — 끝난 건 수", () => {
  const rows = [
    row({ result: "approved", reviewedAt: REVIEWED }),
    row({ result: "rejected" }),
    row({ result: "dropped" }),
    row({ result: "excluded", reviewedAt: REVIEWED }),
    row({ result: null, reviewedAt: REVIEWED }),
    row({ result: "approved", reviewedAt: REVIEWED, hiddenAt: HIDDEN }),
  ];

  it("「신청 안 함」은 끝난 건에서 빼고 따로 센다", () => {
    expect(countsOf(rows)).toEqual({ closed: 3, approved: 1, rejected: 1, dropped: 1, excluded: 1, reviewed: 1 });
  });

  it("끝난 건이 2건이면 숫자를 내지 않고 3건부터 낸다", () => {
    expect(MIN_CLOSED).toBe(3);
    const two = [row(), row({ result: "rejected" }), row({ result: "excluded" })];
    expect(publicCounts(two)).toBeNull();
    expect(publicCounts([...two, row({ result: "dropped" })])).toEqual({
      closed: 3,
      approved: 1,
      rejected: 1,
      dropped: 1,
      excluded: 1,
      reviewed: 0,
    });
  });
});

describe("blockersOf — 자주 막히는 곳", () => {
  it("돌아보기가 2건이면 내지 않고 3건부터 낸다", () => {
    expect(MIN_REVIEWED).toBe(3);
    const two = [reviewed(["docs"]), reviewed(["docs"]), row()];
    expect(blockersOf(two)).toBeNull();
    expect(blockersOf([...two, reviewed([])])).toEqual([
      { kind: "docs", label: "서류가 늦거나 모자람", count: 2, stages: ["applied"], solutions: [] },
    ]);
  });

  it("「신청 안 함」의 돌아보기는 세지 않는다 — 숫자 없이 막힌 점만 나가는 일이 없다", () => {
    const rows = [
      reviewed(["customer"], { result: "excluded" }),
      reviewed(["customer"], { result: "excluded" }),
      reviewed(["customer"], { result: "excluded" }),
      reviewed(["docs"]),
    ];
    expect(publicCounts(rows)).toBeNull();
    expect(blockersOf(rows)).toBeNull();
    expect(warningsOf(rows, "guided")).toEqual([]);
  });

  it("많은 차례, 같으면 분류 차례로 놓고 「기타」는 맨 뒤다", () => {
    const got = blockersOf([
      reviewed(["other", "budget", "docs"]),
      reviewed(["other", "budget", "eligibility"]),
      reviewed(["other", "docs"]),
      reviewed(["other"]),
    ]);
    expect(got?.map((b) => [b.kind, b.count])).toEqual([
      ["docs", 2],
      ["budget", 2],
      ["eligibility", 1],
      ["other", 4],
    ]);
  });

  it("한 줄의 같은 분류는 한 번만 세고 모르는 값 · 돌아보기 없는 줄 · 숨긴 줄은 세지 않는다", () => {
    const got = blockersOf([
      reviewed(["docs", "docs", "nope"]),
      reviewed([]),
      reviewed([]),
      row({ blockerKinds: ["docs"] }),
      reviewed(["docs"], { hiddenAt: HIDDEN }),
      reviewed(["docs"], { result: null }),
    ]);
    expect(got?.map((b) => [b.kind, b.count])).toEqual([["docs", 1]]);
  });

  it("푼 방법은 최근 확인 순으로 최대 3개이고 빈 글은 뺀다", () => {
    const got = blockersOf([
      solved("s1", "방법 하나", "2026-12-01"),
      solved("s2", "방법 둘", "2026-12-04"),
      solved("s3", "  ", "2026-12-09"),
      solved("s4", "방법 넷", "2026-12-03"),
      solved("s5", "방법 다섯", "2026-12-02"),
    ]);
    expect(got?.[0]?.solutions).toEqual([
      { caseId: "s2", text: "방법 둘" },
      { caseId: "s4", text: "방법 넷" },
      { caseId: "s5", text: "방법 다섯" },
    ]);
  });
});

describe("warningsByStageOf — 단계를 옮겨 볼 때", () => {
  it("다섯 단계 모두를 내고, 단계마다 그 단계의 것만 담는다", () => {
    const rows = [reviewed(["finance", "agency"]), reviewed(["finance", "agency"]), reviewed(["customer"])];
    const kinds = Object.entries(warningsByStageOf(rows)).map(([stage, views]) => [stage, views.map((w) => w.kind)]);
    expect(kinds).toEqual([
      ["found", ["finance"]],
      ["guided", []],
      ["decided", []],
      ["applied", ["finance", "agency"]],
      ["closed", ["agency"]],
    ]);
  });
});

describe("warningsOf — 지금 단계의 경고", () => {
  it("돌아보기 3건 이상이고 그 분류가 2건 이상일 때만 낸다", () => {
    expect(MIN_WARNING).toBe(2);
    expect(warningsOf([reviewed(["docs"]), reviewed(["docs"])], "applied")).toEqual([]);
    expect(warningsOf([reviewed(["docs"]), reviewed([]), reviewed([])], "applied")).toEqual([]);
    expect(warningsOf([reviewed(["docs"]), reviewed(["docs"]), reviewed([])], "applied")).toEqual([
      { kind: "docs", label: "서류가 늦거나 모자람", count: 2, of: 3, solution: "", caseId: null },
    ]);
  });

  it("지금 단계에 걸리는 분류만, 많은 차례로 최대 2개다", () => {
    const rows = [
      reviewed(["customer", "docs", "deadline", "budget", "other"]),
      reviewed(["customer", "docs", "deadline", "budget", "other"]),
      reviewed(["customer", "budget", "other"]),
    ];
    expect(warningsOf(rows, "applied").map((w) => w.kind)).toEqual(["budget", "docs"]);
    expect(warningsOf(rows, "guided").map((w) => w.kind)).toEqual(["customer"]);
    expect(warningsOf(rows, "found")).toEqual([]);
  });

  it("가장 최근에 확인된 「푼 방법」 하나를 붙인다", () => {
    const rows = [
      solved("old", "옛 방법", "2026-12-01"),
      solved("new", "새 방법", "2026-12-05"),
      reviewed(["docs"]),
    ];
    expect(warningsOf(rows, "applied")[0]).toMatchObject({ count: 3, of: 3, solution: "새 방법", caseId: "new" });
  });
});

describe("rejectsOf — 탈락 이유 다섯 묶음", () => {
  const rejected = (rejectKind: string, over: Partial<CaseRow> = {}) =>
    row({ result: "rejected", rejectKind, ...over });

  it("「요건이 안 맞음」과 「매출 조건」은 한 묶음이고 점수와 옛 우선도도 한 묶음이다", () => {
    const rows = [rejected("requirement"), rejected("revenue"), rejected("score"), rejected("priority")];
    expect(rejectsOf(rows, groupOf)).toEqual({
      kinds: [
        { label: "요건이 안 맞음", count: 2 },
        { label: "점수가 모자람", count: 2 },
      ],
      unknown: 0,
    });
  });

  it("사유 줄이 없는 탈락과 「포기」 값은 이유를 모르는 건으로 세고 합이 탈락 건수다", () => {
    const rows = [
      rejected(""),
      rejected("gaveup"),
      rejected("budget"),
      rejected("other"),
      rejected("unknown"),
      rejected("other"),
      rejected("docs"),
      rejected("budget", { hiddenAt: HIDDEN }),
      row({ result: "dropped", rejectKind: "gaveup" }),
      row({ result: "approved", rejectKind: "docs" }),
    ];
    const got = rejectsOf(rows, groupOf);
    expect(got.unknown).toBe(2);
    expect(got.kinds.map((k) => k.label)).toEqual(["서류가 모자람", "예산이 먼저 끝남", "기타"]);
    expect(got.kinds.at(-1)).toEqual({ label: "기타", count: 3 });
    expect(got.kinds.reduce((sum, k) => sum + k.count, 0) + got.unknown).toBe(countsOf(rows).rejected);
  });
});

describe("retryWinsOf — 다시 도전해 선정된 수", () => {
  const attempt = (key: string, n: number, result: CaseRow["result"], over: Partial<CaseRow> = {}) =>
    row({ customerKey: key, attempt: n, result, ...over });

  it("앞에서 탈락하고 뒤에서 선정된 건을 한 번만 센다", () => {
    expect(
      retryWinsOf([
        attempt("b:1", 3, "approved"),
        attempt("b:1", 1, "rejected"),
        attempt("b:1", 2, "rejected"),
        attempt("b:1", 4, "approved"),
        attempt("b:2", 1, "rejected"),
        attempt("b:2", 3, "approved"),
      ]),
    ).toBe(2);
  });

  it("차례가 거꾸로이거나 다른 업체 · 다른 정책이면 세지 않는다", () => {
    expect(
      retryWinsOf([
        attempt("b:1", 1, "approved"),
        attempt("b:1", 2, "rejected"),
        attempt("p:2", 1, "rejected", { ownerName: "가게 하나" }),
        attempt("p:2", 2, "approved", { ownerName: "가게 둘" }),
        attempt("b:3", 1, "rejected"),
        attempt("b:3", 2, "approved", { bucketKey: "p2" }),
        attempt("b:4", 1, "dropped"),
        attempt("b:4", 2, "approved"),
        attempt("b:5", 1, "rejected"),
        attempt("b:5", 2, "approved", { hiddenAt: HIDDEN }),
      ]),
    ).toBe(0);
  });
});
