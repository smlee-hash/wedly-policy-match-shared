import { describe, expect, it } from "vitest";
import { toCaseRow, type KnowhowCaseRecord, type KnowhowFitRecord } from "./db";
import { FIT_MIN, FIT_REJECT_GROUP, fitFindings, fitProposals, type FitFinding } from "./fit-check";
import { caseRecord } from "./knowhow.fixture";
import type { CaseRow } from "./types";

const GROUPS = new Map([
  ["sales", FIT_REJECT_GROUP],
  ["requirement", FIT_REJECT_GROUP],
  ["age", FIT_REJECT_GROUP],
  ["score", "심사 점수"],
  ["budget", "예산이 먼저 끝남"],
  ["docs", "서류"],
]);
const LABELS = new Map([
  ["sales", "매출 조건"],
  ["age", "업력 조건"],
]);
const groupOf = (category: string) => GROUPS.get(category) ?? null;
const labelOf = (category: string) => LABELS.get(category) ?? null;
const find = (rows: CaseRow[]) => fitFindings(rows, groupOf, labelOf);

let serial = 0;
const rows = (n: number, over: Partial<KnowhowCaseRecord> = {}): CaseRow[] =>
  Array.from({ length: n }, () => toCaseRow(caseRecord({ id: `r${(serial += 1)}`, ...over })));
const rejected = (n: number, rejectKind: string, over: Partial<KnowhowCaseRecord> = {}) =>
  rows(n, { result: "rejected", rejectKind, ...over });
const passed = (n: number, ...checkKeys: string[]) => rows(n, { result: "approved", checkKeys });

describe("조건이 빠졌을 수 있음", () => {
  it("요건 탈락이 4건이면 없고 5건이면 있다", () => {
    expect(FIT_MIN).toBe(5);
    expect(find([...rejected(4, "sales"), ...passed(3)])).toEqual([]);
    expect(find([...rejected(3, "sales"), ...rejected(2, "requirement"), ...passed(3)])).toEqual([
      {
        ruleKey: "missing",
        rule: "missing",
        total: 8,
        count: 5,
        details: [{ label: "매출 조건", count: 3 }],
        unknown: 2,
        item: "",
      },
    ]);
  });

  it("「높음」이 아닌 줄은 세지 않는다", () => {
    expect(find([...rejected(4, "sales"), ...rejected(3, "sales", { tier: "mid" })])).toEqual([]);
    expect(find([...rejected(5, "sales"), ...rows(3, { tier: "mid" })])[0]).toMatchObject({ total: 5, count: 5 });
  });

  it("예산 · 점수 · 서류 · 모르는 이유의 탈락은 건수에 넣지 않는다", () => {
    const others = ["score", "budget", "docs", "", "other"].flatMap((kind) => rejected(1, kind));
    expect(find([...rejected(4, "sales"), ...others])).toEqual([]);
    expect(find([...rejected(5, "sales"), ...others])[0]).toMatchObject({ total: 10, count: 5 });
  });

  it("가린 줄 · 포기 · 신청 안 함 · 결과 없는 줄은 세지 않는다", () => {
    const skipped = [
      ...rejected(1, "sales", { hiddenAt: new Date("2026-12-01T00:00:00Z") }),
      ...rows(1, { result: "dropped", rejectKind: "sales" }),
      ...rows(1, { result: "excluded", rejectKind: "sales" }),
      ...rows(1, { result: null, rejectKind: "sales" }),
    ];
    expect(find([...rejected(4, "sales"), ...skipped])).toEqual([]);
    expect(find([...rejected(5, "sales"), ...skipped])[0]).toMatchObject({ total: 5, count: 5 });
  });

  it("자세한 이유는 많은 것부터, 같으면 이름 차례", () => {
    const found = find([...rejected(2, "sales"), ...rejected(2, "age"), ...rejected(1, "requirement")]);
    expect(found[0]).toMatchObject({
      details: [
        { label: "매출 조건", count: 2 },
        { label: "업력 조건", count: 2 },
      ],
      unknown: 1,
    });
    expect(find([...rejected(2, "sales"), ...rejected(3, "age")])[0].details.map((one) => one.label)).toEqual([
      "업력 조건",
      "매출 조건",
    ]);
  });
});

describe("너무 무겁게 볼 수 있음", () => {
  it("5건이 모두 선정이면 있다", () => {
    expect(find(passed(5, "field:revenue"))).toEqual([
      { ruleKey: "heavy:field:revenue", rule: "heavy", total: 5, count: 5, details: [], unknown: 0, item: "전년도 매출" },
    ]);
    expect(find(passed(4, "field:revenue"))).toEqual([]);
  });

  it("하나라도 탈락이면 없다 — 대부분 선정은 아니다", () => {
    expect(find([...passed(9, "field:revenue"), ...rejected(1, "score", { checkKeys: ["field:revenue"] })])).toEqual([]);
  });

  it("포기 · 신청 안 함 · 가린 줄은 건수에도 탈락에도 넣지 않는다", () => {
    const skipped = [
      ...rows(1, { result: "dropped", checkKeys: ["field:revenue"] }),
      ...rows(1, { result: "excluded", checkKeys: ["field:revenue"] }),
      ...rejected(1, "score", { checkKeys: ["field:revenue"], hiddenAt: new Date("2026-12-01T00:00:00Z") }),
    ];
    expect(find([...passed(4, "field:revenue"), ...skipped])).toEqual([]);
    expect(find([...passed(5, "field:revenue"), ...skipped])[0]).toMatchObject({ total: 5, count: 5 });
  });

  it("「높음」이 아닌 줄도 센다", () => {
    expect(find(rows(5, { tier: "mid", checkKeys: ["field:loan"] }))[0]).toMatchObject({ item: "기존 대출", count: 5 });
  });

  it("한 줄에 같은 열쇠가 두 번 있어도 한 번만 센다", () => {
    expect(find([...passed(3, "field:cert"), ...passed(1, "field:cert", "field:cert")])).toEqual([]);
    expect(find([...passed(4, "field:cert"), ...passed(1, "field:cert", "field:cert")])[0]).toMatchObject({ total: 5 });
  });

  it.each([
    ["field:industry", "주업종"],
    ["field:address", "사업장 소재지"],
    ["field:companyScale", "기업 규모"],
    ["field:companyForm", "법인·개인 구분"],
    ["field:bizno", "사업자번호"],
    ["field:foundedDate", "개업일"],
    ["field:revenue", "전년도 매출"],
    ["field:employees", "직원 수"],
    ["field:cert", "보유 인증"],
    ["field:patent", "보유 특허"],
    ["field:taxArrears", "세금 체납"],
    ["field:creditScore", "신용점수"],
    ["field:loan", "기존 대출"],
    ["check:수출 실적: 최근 1년", "수출 실적: 최근 1년"],
    ["obstacle:체납 정리", "체납 정리"],
  ])("이름표 %s → %s", (key, item) => {
    expect(find(passed(5, key))[0]).toMatchObject({ ruleKey: `heavy:${key}`, item });
  });

  it("모르는 칸 · 뒤가 빈 열쇠 · 모르는 갈래는 내지 않는다", () => {
    for (const key of ["field:ceoAge", "field:constructor", "field:", "check:", "obstacle:", "ref:참고", "아무 말"]) {
      expect(find(passed(5, key))).toEqual([]);
    }
  });

  it("missing 이 먼저, heavy 는 건수 많은 것부터, 같으면 열쇠 차례", () => {
    const found = find([
      ...passed(5, "field:revenue"),
      ...passed(5, "field:cert"),
      ...passed(6, "field:loan"),
      ...rejected(5, "sales"),
    ]);
    expect(found.map((one) => one.ruleKey)).toEqual(["missing", "heavy:field:loan", "heavy:field:cert", "heavy:field:revenue"]);
  });
});

describe("이미 정한 제안", () => {
  const finding = (count: number): FitFinding => ({
    ruleKey: "missing",
    rule: "missing",
    total: count,
    count,
    details: [],
    unknown: count,
    item: "",
  });
  const stored = (over: Partial<KnowhowFitRecord> = {}): KnowhowFitRecord => ({
    id: "f1",
    bucketKey: "p1",
    ruleKey: "missing",
    status: "accepted",
    evidence: { count: 5 },
    decidedById: "erp:1",
    decidedByName: "관리자A",
    decidedAt: new Date("2026-12-01T00:00:00Z"),
    version: 3,
    ...over,
  });

  it("저장된 줄이 없으면 판 번호 0 으로 낸다", () => {
    expect(fitProposals([finding(5)], [])).toEqual([
      { id: "missing", kind: "fit", rule: "missing", total: 5, count: 5, details: [], unknown: 5, item: "", version: 0 },
    ]);
  });

  it.each(["accepted", "dismissed"])("%s 는 4건 늘면 숨기고 5건 늘면 다시 낸다", (status) => {
    expect(fitProposals([finding(5)], [stored({ status })])).toEqual([]);
    expect(fitProposals([finding(9)], [stored({ status })])).toEqual([]);
    expect(fitProposals([finding(10)], [stored({ status })])).toMatchObject([{ id: "missing", count: 10, version: 3 }]);
  });

  it("되돌린 줄(open)은 낸다", () => {
    expect(fitProposals([finding(5)], [stored({ status: "open", evidence: {} })])).toMatchObject([{ version: 3 }]);
  });

  it("정할 때 건수를 못 읽으면 0 으로 보지 않고 내지 않는다", () => {
    for (const evidence of [{}, null, "x", [], { count: "5" }, { count: null }]) {
      expect(fitProposals([finding(30)], [stored({ evidence })])).toEqual([]);
    }
  });

  it("다른 열쇠의 저장 줄은 상관없다", () => {
    expect(fitProposals([finding(5)], [stored({ ruleKey: "heavy:field:cert" })])).toMatchObject([{ version: 0 }]);
  });
});
