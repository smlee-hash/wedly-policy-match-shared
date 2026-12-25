import { describe, expect, it } from "vitest";
import { loadWorkContext, parseCaseText, parseDraft, readFlags, readTipUndo, toCaseRow } from "./db";
import { CUSTOMER, caseRecord, fakeDb, fakeDeps } from "./knowhow.fixture";

describe("사례 줄 읽기", () => {
  it("확인된(shared) 글만 싣고 모르는 값은 버린다", () => {
    const record = caseRecord({
      id: "c1",
      shareStatus: "draft",
      result: "이상한 값",
      bands: { industry: "제조", secret: "x" },
      checkKeys: ["a", 1],
    });
    const row = toCaseRow(record);
    expect(row.shared).toBeNull();
    expect(row.result).toBeNull();
    expect(row.bands).toEqual({ industry: "제조" });
    expect(row.checkKeys).toEqual(["a"]);
  });

  it("저장한 글·누른 사람·되돌리기 값을 믿지 않고 읽는다", () => {
    expect(parseCaseText({ blocker: "가", solution: 3 })).toEqual({ blocker: "가", solution: "" });
    expect(parseCaseText({})).toBeNull();
    expect(parseDraft({ blocker: { text: "막힘", quote: "인용" }, solution: "풀이" })).toEqual({ blocker: "막힘", solution: "풀이" });
    expect(readFlags([{ key: "erp:1", name: "가", at: "2026-12-01T00:00:00.000Z" }, { name: "x" }, 1])).toHaveLength(1);
    expect(readTipUndo({})).toBeNull();
    expect(readTipUndo({ by: "erp:1", version: 2, prev: { text: 1 } })).toBeNull();
  });
});

describe("건 기준 문맥", () => {
  const journey = (stage: string, over: Record<string, string> = {}) => ({
    customerKey: CUSTOMER.customerKey,
    ownerName: "",
    bucketKey: "p1",
    stage,
    ...over,
  });
  const context = (tables: Parameters<typeof fakeDb>[0], customer = CUSTOMER) => {
    const { db } = fakeDb(tables);
    return loadWorkContext(fakeDeps(db), customer, "p1", []);
  };

  it.each([
    ["found", "guided"],
    ["guided", "decided"],
    ["decided", "applied"],
    ["applied", "closed"],
    ["closed", "closed"],
  ])("저장 단계 %s 는 지금 할 차례 %s", async (stored, todo) => {
    expect((await context({ journeys: [journey(stored)] })).stage).toBe(todo);
  });

  it("줄이 없으면 found · 범주 없음 · 확인할 것 없음", async () => {
    expect(await context({})).toMatchObject({ stage: "found", bands: {}, checkKeys: [], category: "", agency: "" });
  });

  it("프로필과 확인할 것을 범주·열쇠로 바꾼다", async () => {
    const result = await context({
      buckets: [{ bucketKey: "p1", category: "정책자금", agency: "기관 하나" }],
      companies: [{ customerKey: CUSTOMER.customerKey, companyName: "시험상사", profile: { industry: "제조업", employeeCount: 3, region: 5 } }],
      matches: [
        {
          customerKey: CUSTOMER.customerKey,
          bucketKey: "p1",
          checkItems: [{ label: "체납", what: "체납", group: "company", rank: 1, where: "홈택스" }, { what: "x" }],
        },
      ],
    });
    expect(result).toMatchObject({
      category: "정책자금",
      agency: "기관 하나",
      bands: { industry: "제조", employees: "1~4명" },
      checkKeys: ["check:체납"],
    });
  });

  it.each([
    ["2023-12-26", "3~7년"],
    ["2023-12-27", "1~3년"],
  ])("업력은 지금(deps.now)까지로 잰다: %s → %s", async (foundedDate, age) => {
    const companies = [{ customerKey: CUSTOMER.customerKey, companyName: "시험상사", profile: { foundedDate } }];
    expect((await context({ companies })).bands).toEqual({ age });
  });

  it("전화번호 열쇠의 회사 줄은 상호가 다르면 쓰지 않고, 줄이 둘이면 지금 열쇠가 먼저다", async () => {
    const phone = { customerKey: "p:01011112222", ownerName: "시험상사", companyName: "시험상사", keys: ["p:01011112222"] };
    const stranger = await context(
      {
        companies: [{ customerKey: "p:01011112222", companyName: "남의회사", profile: { industry: "제조업" } }],
        matches: [{ customerKey: "p:01011112222", bucketKey: "p1", checkItems: [{ label: "a", what: "a", group: "company", rank: 1, where: "w" }] }],
      },
      phone,
    );
    expect(stranger).toMatchObject({ bands: {}, checkKeys: [] });

    const both = await context(
      { journeys: [journey("applied", { customerKey: "b:old" }), journey("found")] },
      { ...CUSTOMER, keys: [CUSTOMER.customerKey, "b:old"] },
    );
    expect(both.stage).toBe("guided");
  });

  it("바뀌기 전 열쇠의 줄도 이 고객 것이다 — 전화번호 열쇠는 상호까지 맞아야 한다", async () => {
    const { isOwn } = await context({}, { ...CUSTOMER, keys: [CUSTOMER.customerKey, "b:old", "p:01011112222"] });
    const own = (customerKey: string, ownerName = "") => isOwn({ customerKey, ownerName });
    expect([own(CUSTOMER.customerKey), own("b:old"), own("p:01011112222", "시험상사")]).toEqual([true, true, true]);
    expect([own("b:other"), own("p:01011112222", "남의회사"), own("p:01099998888", "시험상사")]).toEqual([false, false, false]);
  });
});
