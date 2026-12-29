// 정책 한 건에 모자란 것과 준비 시작일. 달력: 오늘은 수요일 12/23, 쉬는 날은 주말 · 12/25 · 1/1.
import { describe, expect, it } from "vitest";
import { CLOCK, customerFacts, material, TODAY } from "./every-state.fixture";
import type { CustomerFacts } from "./facts";
import { lacksAny, needsOf, prepOf } from "./prep";

type Docs = NonNullable<CustomerFacts["policyDocs"]>[number]["docs"];
const facts = (docs: Docs, rows = [material()]) =>
  customerFacts({ policyDocs: [{ bucketKey: "b1", left: docs.filter((doc) => !doc.got).length, docs }], materials: { state: "ready", rows, judgedOn: TODAY } });

describe("모자란 것", () => {
  it("물을 말이 있으면 답이고, 없으면 서류다", () => {
    const rows = [material(), material({ factKey: "doc:ledger", label: "등록원부", doc: "자동차등록원부", ask: "" })];
    const { answers, docs } = needsOf("b1", facts([{ name: "재무제표", got: true }], rows));
    expect(answers.map(({ key, name }) => [key, name])).toEqual([["flag:taxDelinquent", "세금 체납 여부"]]);
    expect(docs.map(({ key, name, got }) => [key, name, got])).toEqual([
      ["doc:재무제표", "재무제표", true],
      ["doc:ledger", "자동차등록원부", false],
    ]);
  });

  it("서류 목록에 있는 서류는 판정 자료에서 또 더하지 않는다", () => {
    const rows = [material({ factKey: "doc:tax", doc: "납세 증명서", ask: "" })];
    expect(needsOf("b1", facts([{ name: "납세증명서", got: false }], rows)).docs.map(({ name }) => name)).toEqual(["납세증명서"]);
  });

  it("다른 정책 때문에 묻는 것은 넣지 않는다", () => {
    expect(needsOf("b2", facts([]))).toEqual({ answers: [], docs: [] });
  });

  it("받는 곳을 모르는 서류는 비워 둔다", () => {
    const [known, unknown] = needsOf("b1", facts([{ name: "가", got: false, source: "홈택스" }, { name: "처음 보는 서류", got: false }], [])).docs;
    expect([known!.source, unknown!.source]).toEqual(["홈택스", null]);
  });

  it.each([
    ["못 들은 답", [], [material()], true],
    ["못 받은 서류", [{ name: "재무제표", got: false }], [], true],
    ["모두 받음", [{ name: "재무제표", got: true }], [], false],
    ["받을 것이 없음", [], [], false],
  ])("%s", (_, docs, rows, lacks) => {
    expect(lacksAny(needsOf("b1", facts(docs, rows)))).toBe(lacks);
  });

  it("terms.heard 에 이미 들은 답과 판정 서류가 있으면 모자란 목록에서 뺀다", () => {
    const rows = [material(), material({ factKey: "doc:ledger", label: "등록원부", doc: "자동차등록원부", ask: "" })];
    const withHeard = {
      ...facts([{ name: "재무제표", got: true }], rows),
      terms: [
        {
          bucketKey: "b1",
          conds: 1,
          papers: 2,
          allRead: true,
          resultOn: null,
          reviewText: null,
          payText: null,
          heard: [
            { key: "flag:taxDelinquent", name: "세금 체납 여부", value: "체납 없음", ask: "", more: null, why: null, good: null, bad: null },
            { key: "doc:ledger", name: "등록원부", value: "받음", ask: "", more: null, why: null, good: null, bad: null },
          ],
        },
      ],
    };
    const needs = needsOf("b1", withHeard);
    expect(needs.answers).toEqual([]);
    expect(needs.docs.every((doc) => doc.got)).toBe(true);
    expect(lacksAny(needs)).toBe(false);
  });
});

describe("준비 시작일", () => {
  const doc = (got: boolean, workdays: number | null = null) => ({ got, workdays });

  it("접수 마감 14일 전까지 다 받도록 서류 받는 날을 뺀다 — 쉬는 날은 세지 않는다", () => {
    // 1/29(금)의 14일 앞은 1/15(금)이고, 거기서 근무일로 2일 앞은 1/13(수)이다.
    expect(prepOf("2027-01-29", [doc(false, 2), doc(false, 1), doc(true, 9)], CLOCK)).toEqual({
      on: "2027-01-13",
      prep: { startOn: "2027-01-13", docsWorkdays: 2, reviewWorkdays: 3, guessed: false, late: false },
    });
  });

  it("걸리는 날을 모르는 서류가 있으면 넉넉히 닷새로 세고 그렇다고 알린다", () => {
    expect(prepOf("2027-01-15", [doc(false, 2), doc(false)], CLOCK)!.prep).toMatchObject({ docsWorkdays: 5, guessed: true });
    expect(prepOf("2027-01-15", [doc(false, 9), doc(false)], CLOCK)!.prep).toMatchObject({ docsWorkdays: 9, guessed: true });
    expect(prepOf("2027-01-15", [], CLOCK)!.prep).toMatchObject({ docsWorkdays: 5, guessed: true });
  });

  it("당일 즉시 발급 서류(workdays: 0)는 0근무일로 센다", () => {
    expect(prepOf("2027-01-29", [doc(false, 0)], CLOCK)!.prep).toMatchObject({ startOn: "2027-01-15", docsWorkdays: 0, guessed: false });
  });

  it("모두 받았으면 검토하는 날만 센다", () => {
    expect(prepOf("2027-01-15", [doc(true, 9)], CLOCK)!.prep).toMatchObject({ startOn: "2027-01-12", docsWorkdays: 0, guessed: false });
  });

  it("셈한 날이 지났으면 오늘 시작하고 늦었다고 알린다", () => {
    const { on, prep } = prepOf("2026-12-28", [doc(false, 5)], CLOCK)!;
    expect(on < TODAY).toBe(true);
    expect(prep).toMatchObject({ startOn: TODAY, late: true });
  });

  it.each([[null], ["2026-12-22"]])("접수 마감이 %s 이면 셀 수 없다", (applyEnd) => {
    expect(prepOf(applyEnd, [doc(false, 2)], CLOCK)).toBeNull();
  });
});
