import { describe, expect, it, vi } from "vitest";

import { CLOCK, isDayOff, TODAY } from "./every-state.fixture";
import type { DutyCompany, LoadContext } from "./load-context";
import { materialReader, notJudged, type MaterialReadDb } from "./read-materials";

type Record_ = Awaited<ReturnType<MaterialReadDb["customerPolicyMatrix"]["findMany"]>>[number];

const company = (key: string, ...aliases: string[]): DutyCompany =>
  ({ key, name: key, keys: [key, ...aliases], row: {}, loaded: {}, signal: null }) as unknown as DutyCompany;
const context = (...companies: DutyCompany[]): LoadContext => ({ companies, now: CLOCK.now, today: TODAY, isDayOff });

const policy = (policyKey: string, closesOn: string | null) => ({ policyKey, title: policyKey, closesOn });
const needed = (over: Record<string, unknown> = {}) => ({
  key: "c1|revenue",
  customerKey: "c1",
  factKey: "revenue",
  label: "작년 매출",
  ask: "작년 매출이 얼마인가요?",
  doc: "부가가치세과세표준증명",
  reason: "missing",
  policies: [policy("ann:b1", "2026-12-28"), policy("canon:7", null)],
  earliestClosesOn: "2026-12-28",
  scope: "company",
  askedOn: null,
  ...over,
});
const matrix = (over: Partial<Record_> = {}): Record_ => ({
  customerKey: "c1",
  // 서울 날짜로는 12월 22일이다.
  computedAt: new Date("2026-12-21T16:00:00.000Z"),
  materials: [needed()],
  ...over,
});

function dbOf(rows: Record_[]) {
  const findMany = vi.fn<MaterialReadDb["customerPolicyMatrix"]["findMany"]>(async ({ where }) =>
    rows.filter((row) => where.customerKey.in.includes(row.customerKey)),
  );
  return { db: { customerPolicyMatrix: { findMany } }, findMany };
}
const readOne = async (...rows: Record_[]) => (await materialReader(dbOf(rows).db)(context(company("c1", "old1")))).get("c1");

describe("받을 자료 읽기", () => {
  it("판정표의 자료를 할 일이 아는 모양으로 바꾼다 — 공고 열쇠는 단계 줄의 열쇠로, 상품 열쇠는 그대로", async () => {
    expect(await readOne(matrix())).toEqual({
      state: "ready",
      judgedOn: "2026-12-22",
      rows: [
        {
          factKey: "revenue",
          label: "작년 매출",
          doc: "부가가치세과세표준증명",
          ask: "작년 매출이 얼마인가요?",
          reason: "missing",
          first: true,
          noneOk: false,
          bucketKeys: ["b1", "canon:7"],
          closesOn: "2026-12-28",
        },
      ],
    });
  });

  it("먼저 받을 것인지와 「아니오」로 끝나는 물음인지를 옮긴다 — 값이 없는 옛 저장값은 먼저 받을 것으로 읽는다", async () => {
    const materials = [needed({ first: false, noneOk: true }), needed({ factKey: "staff" })];
    expect(await readOne(matrix({ materials }))).toMatchObject({
      rows: [
        { factKey: "revenue", first: false, noneOk: true },
        { factKey: "staff", first: true, noneOk: false },
      ],
    });
  });

  it("판정표에 적힌 「처음 생긴 날」을 옮긴다 — 적히지 않은 옛 저장값은 비워 둔다", async () => {
    const fact = await readOne(matrix({ materials: [needed({ since: "2026-12-10" }), needed({ factKey: "staff" })] }));
    expect(fact?.state === "ready" && fact.rows.map((row) => row.since)).toEqual(["2026-12-10", undefined]);
  });

  it("덧붙일 말 · 까닭 · 맞는 답과 안 되는 답은 적힌 것만 옮긴다", async () => {
    const told = { more: "작년 신고서를 보시면 됩니다.", why: "매출 조건", good: "10억 원 이하라고 함", bad: "10억 원이 넘는다고 함" };
    const fact = await readOne(matrix({ materials: [needed(told), needed({ factKey: "staff", more: null, why: "", good: null })] }));
    const [full, bare] = fact?.state === "ready" ? fact.rows : [];
    expect(full).toMatchObject(told);
    expect([bare?.more, bare?.why, bare?.good, bare?.bad]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it.each([
    ["칸이 비어 있음", [matrix({ materials: null })]],
    ["판정표 줄이 없음", []],
  ])("%s — 「받을 자료 없음」이 아니라 「판정 전」이다", async (_name, rows) => {
    expect(await readOne(...rows)).toEqual({ state: "not-judged" });
  });

  it("빈 목록은 받을 자료가 없는 것이다", async () => {
    expect(await readOne(matrix({ materials: [] }))).toEqual({ state: "ready", rows: [], judgedOn: "2026-12-22" });
  });

  it("접수가 끝난 정책은 빼고 마감을 다시 정한다 — 오늘 마감은 남긴다", async () => {
    const policies = [policy("ann:b0", "2026-12-22"), policy("ann:b9", null), policy("ann:b2", "2026-12-30"), policy("ann:b1", TODAY)];
    const fact = await readOne(matrix({ materials: [needed({ policies, earliestClosesOn: "2026-12-22" })] }));
    expect(fact).toMatchObject({ rows: [{ bucketKeys: ["b9", "b2", "b1"], closesOn: TODAY }] });
  });

  it("남은 정책이 없으면 그 자료도 묻지 않는다", async () => {
    const closed = needed({ policies: [policy("ann:b0", "2026-12-22")] });
    expect(await readOne(matrix({ materials: [closed, needed({ factKey: "staff" })] }))).toMatchObject({ rows: [{ factKey: "staff" }] });
  });

  it("모두 상시면 마감이 없다", async () => {
    expect(await readOne(matrix({ materials: [needed({ policies: [policy("ann:b1", null)] })] }))).toMatchObject({ rows: [{ closesOn: null }] });
  });

  it("본 열쇠의 판정표를 먼저 보고, 없으면 옛 열쇠의 것을 본다", async () => {
    const old = matrix({ customerKey: "old1", materials: [] });
    expect(await readOne(old, matrix())).toMatchObject({ rows: [{ factKey: "revenue" }] });
    expect(await readOne(old)).toMatchObject({ state: "ready", rows: [] });
  });

  it.each([
    ["목록이 아님", { rows: [] }],
    ["정책 목록이 없음", [needed({ policies: undefined })]],
    ["마감이 글자가 아님", [needed({ policies: [{ policyKey: "ann:b1", closesOn: 3 }] })]],
    ["처음 생긴 날이 날짜가 아님", [needed({ since: "어제" })]],
    ["까닭이 모르는 값", [needed({ reason: "later" })]],
    ["물을 말이 없음", [needed({ ask: undefined })]],
    ["먼저 받을 것인지가 참거짓이 아님", [needed({ first: "false" })]],
    ["「아니오」로 끝나는 물음인지가 참거짓이 아님", [needed({ noneOk: null })]],
    ["안 되는 답이 글자가 아님", [needed({ bad: 3 })]],
  ])("%s — 그 고객만 못 읽음이고 다른 고객은 읽는다", async (_name, materials) => {
    const read = materialReader(dbOf([matrix({ materials }), matrix({ customerKey: "c2" })]).db);
    const facts = await read(context(company("c1"), company("c2")));
    expect(facts.has("c1")).toBe(false);
    expect(facts.get("c2")).toMatchObject({ state: "ready" });
  });

  it("고객마다 묻지 않고 한 번에 읽는다", async () => {
    const { db, findMany } = dbOf([]);
    await materialReader(db)(context(company("c1", "old1"), company("c2")));
    await materialReader(db)(context());
    expect(findMany.mock.calls).toEqual([
      [{ where: { customerKey: { in: ["c1", "old1", "c2"] } }, select: { customerKey: true, computedAt: true, materials: true } }],
    ]);
  });

  it("판정표가 없는 앱은 모두 판정 전이다", async () => {
    expect(await notJudged(context(company("c1"), company("c2")))).toEqual(
      new Map([
        ["c1", { state: "not-judged" }],
        ["c2", { state: "not-judged" }],
      ]),
    );
  });
});
