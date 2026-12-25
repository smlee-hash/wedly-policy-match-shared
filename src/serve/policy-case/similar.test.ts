import { describe, expect, it } from "vitest";
import { rankCases, toCaseView } from "./similar";
import type { CaseBands, CaseRow, WorkContext } from "./types";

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

const CTX: WorkContext = {
  isOwn: (row) => row.customerKey === "b:me" && row.ownerName === "",
  bucketKey: "p1",
  category: "자금",
  agency: "기관 하나",
  stage: "applied",
  bands: { industry: "제조", revenue: "10~30억", region: "경기" },
  checkKeys: ["blank:revenue", "risk:tax"],
};

const ids = (rows: CaseRow[]) => rows.map((r) => r.id);
/** 가릴 것이 없을 때의 순위. */
const rank = (rows: CaseRow[], ctx: WorkContext) => rankCases(rows, ctx, (r) => r.bands);

describe("rankCases — 비슷한 사례 고르기", () => {
  it("확인된 글이 있고 결과가 있고 숨기지 않은 줄만 고른다", () => {
    const got = rank(
      [
        row({ id: "ok" }),
        row({ id: "no-text", shared: null }),
        row({ id: "blank-text", shared: { blocker: " ", solution: "" } }),
        row({ id: "no-result", result: null }),
        row({ id: "hidden", hiddenAt: new Date("2026-12-02T00:00:00Z") }),
      ],
      CTX,
    );
    expect([...got.similar, ...got.sameBucket, ...got.near].map((r) => r.id)).toEqual(["ok"]);
  });

  it("지금 건 자신은 어느 도전이든 뺀다", () => {
    const got = rank(
      [
        row({ id: "self-1", customerKey: "b:me" }),
        row({ id: "self-2", customerKey: "b:me", attempt: 2 }),
        row({ id: "other-owner", customerKey: "b:me", ownerName: "다른 가게" }),
        row({ id: "other-policy", customerKey: "b:me", bucketKey: "p2" }),
      ],
      CTX,
    );
    expect(ids(got.sameBucket)).toEqual(["other-owner"]);
    expect(ids(got.near)).toEqual(["other-policy"]);
  });

  it("같은 확인할 것 1개 이상이거나 같은 범주 2개 이상이면 비슷한 사례다", () => {
    const got = rank(
      [
        row({ id: "key", checkKeys: ["risk:tax"] }),
        row({ id: "two-bands", bands: { industry: "제조", region: "경기" } }),
        row({ id: "one-band", bands: { industry: "제조", region: "서울" } }),
        row({ id: "nothing" }),
      ],
      CTX,
    );
    expect(ids(got.similar)).toEqual(["key", "two-bands"]);
    expect(ids(got.sameBucket)).toEqual(["one-band", "nothing"]);
    expect(got.near).toEqual([]);
  });

  it("다른 정책은 분야와 기관이 둘 다 같을 때만 「다른 정책 사례」다", () => {
    const got = rank(
      [
        row({ id: "near", bucketKey: "p2", checkKeys: ["risk:tax"], bands: CTX.bands }),
        row({ id: "other-category", bucketKey: "p3", category: "인증" }),
        row({ id: "other-agency", bucketKey: "p4", agency: "기관 둘" }),
      ],
      CTX,
    );
    expect(got.similar).toEqual([]);
    expect(got.sameBucket).toEqual([]);
    expect(ids(got.near)).toEqual(["near"]);
  });

  it("분야나 기관이 빈 글이면 같은 것으로 치지 않는다", () => {
    const blank = [row({ id: "a", bucketKey: "p2", category: "", agency: "" })];
    expect(rank(blank, { ...CTX, category: "", agency: "" }).near).toEqual([]);
    const noAgency = [row({ id: "b", bucketKey: "p2", agency: "" })];
    expect(rank(noAgency, { ...CTX, agency: "" }).near).toEqual([]);
  });

  it("같은 확인할 것 수 → 같은 범주 수 → 최근 끝난 순 → 번호 차례로 놓는다", () => {
    const got = rank(
      [
        row({ id: "e", checkKeys: ["risk:tax"], closedAt: new Date("2026-01-01T00:00:00Z") }),
        row({ id: "d", checkKeys: ["risk:tax"], closedAt: new Date("2026-06-01T00:00:00Z") }),
        row({ id: "c", checkKeys: ["risk:tax"], closedAt: new Date("2026-06-01T00:00:00Z") }),
        row({ id: "b", checkKeys: ["risk:tax"], bands: { industry: "제조" }, closedAt: new Date("2025-01-01T00:00:00Z") }),
        row({ id: "a", checkKeys: ["risk:tax", "blank:revenue"], closedAt: new Date("2024-01-01T00:00:00Z") }),
      ],
      CTX,
    );
    expect(ids(got.similar)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("범주는 받은 것(가린 것)으로만 견준다", () => {
    const rows = [
      row({ id: "old", bands: CTX.bands, closedAt: new Date("2026-01-15T00:00:00Z") }),
      row({ id: "recent", closedAt: new Date("2026-12-15T00:00:00Z") }),
    ];
    const got = rankCases(rows, CTX, () => ({}));
    expect(ids(got.similar)).toEqual([]);
    expect(ids(got.sameBucket)).toEqual(["recent", "old"]);
  });

  it("같은 열쇠가 두 번 적혀 있어도 1개로 센다", () => {
    const got = rank(
      [
        row({ id: "twice", checkKeys: ["risk:tax", "risk:tax"] }),
        row({ id: "two", checkKeys: ["risk:tax", "blank:revenue"] }),
      ],
      CTX,
    );
    expect(ids(got.similar)).toEqual(["two", "twice"]);
  });
});

describe("toCaseView — 밖으로 나가는 모양", () => {
  const source = row({
    id: "c1",
    bands: { industry: "제조", revenue: "10~30억", region: "경기" },
    blockerKinds: ["docs", "docs", "unknown-kind", "budget"],
    confirmedAt: new Date("2026-12-01T15:30:00Z"),
  });
  const masked: CaseBands = { industry: "제조", revenue: "10~30억" };

  it("정한 칸만 담는다", () => {
    expect(toCaseView(source, { bands: masked, ctxBands: CTX.bands, showTitle: false })).toStrictEqual({
      id: "c1",
      result: "approved",
      period: "2026년 4분기",
      same: ["업종", "매출 구간"],
      bands: { industry: "제조", revenue: "10~30억" },
      blockerKinds: ["docs", "budget"],
      blocker: "서류가 늦었다",
      solution: "미리 받아 두었다",
      confirmedAt: "2026-12-02",
    });
  });

  it("다른 정책 사례에만 정책 이름을 싣는다", () => {
    expect(toCaseView(source, { bands: masked, ctxBands: null, showTitle: true }).policyTitle).toBe("정책 하나");
    expect(toCaseView(source, { bands: masked, ctxBands: null, showTitle: false })).not.toHaveProperty("policyTitle");
  });

  it("「같은 점」은 가린 범주 안에서만 고른다", () => {
    expect(toCaseView(source, { bands: {}, ctxBands: CTX.bands, showTitle: false }).same).toEqual([]);
    expect(toCaseView(source, { bands: masked, ctxBands: null, showTitle: false }).same).toEqual([]);
  });

  it("분기는 한국 날짜로 정한다", () => {
    const view = (iso: string) =>
      toCaseView({ ...source, closedAt: new Date(iso) }, { bands: {}, ctxBands: null, showTitle: false }).period;
    expect(view("2026-09-30T14:59:00Z")).toBe("2026년 3분기");
    expect(view("2026-09-30T15:00:00Z")).toBe("2026년 4분기");
    expect(view("2026-12-31T15:00:00Z")).toBe("2027년 1분기");
  });

  it("날짜를 모르면 빈 글이다", () => {
    const view = toCaseView(
      { ...source, closedAt: null, confirmedAt: null, shared: null },
      { bands: {}, ctxBands: null, showTitle: false },
    );
    expect(view).toMatchObject({ period: "", confirmedAt: "", blocker: "", solution: "" });
  });

  it("결과가 없는 줄은 사례로 만들지 않는다", () => {
    expect(() => toCaseView({ ...source, result: null }, { bands: {}, ctxBands: null, showTitle: false })).toThrow(
      "결과가 없는 줄",
    );
  });
});
