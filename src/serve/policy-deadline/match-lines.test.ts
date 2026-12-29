import { describe, expect, it, vi } from "vitest";

import { GENERIC_TO_CHECK, PRE_STRUCTURE_TO_CHECK } from "../../funding/funding-map";
import { deadlineReadSource, type DeadlineBriefDb, type DeadlineDb, type DeadlineNoticeDb } from "./db";
import { matchLineOf, readMatchLines, type MatchLineDb } from "./match-lines";
import { mergeTierConfig, PLACE_LABELS } from "./tier";
import type { ReadMatchKey } from "./types";

const CONFIG = mergeTierConfig(null);
const [GENERIC] = [...GENERIC_TO_CHECK];

const match = (over: Partial<ReadMatchKey> = {}): ReadMatchKey => ({
  customerKey: "b:1",
  bucketKey: "B7",
  verdict: "fit",
  toCheck: [],
  fitLabels: ["업력", "지역"],
  amountMaxWon: null,
  ...over,
});

const dbOf = (rows: { customerKey: string; lines: string }[]) => {
  const query = vi.fn<(sql: string, ...values: unknown[]) => Promise<typeof rows>>(async () => rows);
  return { db: { $queryRawUnsafe: query } as Partial<MatchLineDb> as MatchLineDb, query };
};

describe("고객마다 걸린 정책 줄", () => {
  it("저장된 단계를 그대로 쓰고, 맞은 조건은 수만 남긴다", () => {
    expect(matchLineOf(match({ tier: "high", amountMaxWon: 300_000_000 }), CONFIG)).toEqual({
      customerKey: "b:1",
      bucketKey: "B7",
      tier: "high",
      unstructured: false,
      amountMaxWon: 300_000_000,
      fitCount: 2,
      placeUnknown: false,
    });
  });

  it.each([
    ["뭉뚱그린 확인만 남음", { verdict: "unverified", toCheck: [GENERIC] }, true],
    ["확인할 것이 비어 있음", { verdict: "unverified", toCheck: [] }, true],
    ["조건 정리 전 표시가 섞임", { verdict: "unverified", toCheck: ["연매출 입력", PRE_STRUCTURE_TO_CHECK] }, true],
    ["확인할 것이 또렷함", { verdict: "unverified", toCheck: ["연매출 입력"] }, false],
    ["맞는 판정", { verdict: "fit", toCheck: [] }, false],
  ] as const)("조건 정리 전 — %s", (_name, { verdict, toCheck }, unstructured) => {
    expect(matchLineOf(match({ verdict, toCheck: [...toCheck] as string[] }), CONFIG).unstructured).toBe(unstructured);
  });

  it("소재지를 몰라 못 가린 줄을 알린다", () => {
    expect(matchLineOf(match({ toCheck: ["업종 입력", PLACE_LABELS[0]!] }), CONFIG).placeUnknown).toBe(true);
  });

  it("고객 하나에 줄 하나로 묶어 읽고, 고객·정책·금액·단계를 그대로 푼다", async () => {
    const { db, query } = dbOf([
      { customerKey: "b:1", lines: JSON.stringify([["B7", "high", false, 300_000_000, 2, true], ["B9", "low", true, null, 0, false]]) },
      { customerKey: "b:2", lines: JSON.stringify([["B7", "mid", false, null, 1, false]]) },
    ]);
    expect(await readMatchLines(db, { customerKeys: ["b:1", "b:2"] }, CONFIG)).toEqual([
      { customerKey: "b:1", bucketKey: "B7", tier: "high", unstructured: false, amountMaxWon: 300_000_000, fitCount: 2, placeUnknown: true },
      { customerKey: "b:1", bucketKey: "B9", tier: "low", unstructured: true, amountMaxWon: null, fitCount: 0, placeUnknown: false },
      { customerKey: "b:2", bucketKey: "B7", tier: "mid", unstructured: false, amountMaxWon: null, fitCount: 1, placeUnknown: false },
    ]);
    // 규칙이 쓰는 낱말은 값으로 넘긴다 — 질의에 따로 적으면 규칙과 어긋난다.
    const [, ...values] = query.mock.calls[0]!;
    expect(values).toEqual([["b:1", "b:2"], null, [...GENERIC_TO_CHECK], PRE_STRUCTURE_TO_CHECK, [...PLACE_LABELS]]);
  });

  it("단계가 비어 있는 옛 줄은 함께 온 판정으로 단계를 계산한다", async () => {
    const old = { verdict: "unverified" as const, fitLabels: ["업력"], toCheck: ["연매출 입력", "업종 입력"] };
    const { db } = dbOf([{ customerKey: "b:1", lines: JSON.stringify([["B7", old, false, null, 1, false]]) }]);
    const [line] = await readMatchLines(db, { customerKeys: ["b:1"] }, CONFIG);
    expect(line).toEqual(matchLineOf(match(old), CONFIG));
  });

  it("고객이나 정책을 비워 주면 DB 를 부르지 않는다", async () => {
    const { db, query } = dbOf([]);
    expect(await readMatchLines(db, { customerKeys: [] }, CONFIG)).toEqual([]);
    expect(await readMatchLines(db, { customerKeys: ["b:1"], bucketKeys: [] }, CONFIG)).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it("앱이 원본 질의 통로를 주면 이 읽기를 꽂고, 없으면 꽂지 않는다", async () => {
    const { db, query } = dbOf([]);
    const brief = db as Partial<DeadlineBriefDb & DeadlineNoticeDb> as DeadlineBriefDb & DeadlineNoticeDb;
    const plain = {} as Partial<DeadlineDb> as DeadlineDb;
    await deadlineReadSource(plain, { brief }).matchLines?.({ customerKeys: ["b:1"], bucketKeys: ["B7"] }, CONFIG);
    expect(query.mock.calls[0]!.slice(1, 3)).toEqual([["b:1"], ["B7"]]);
    expect(deadlineReadSource(plain)).not.toHaveProperty("matchLines");
  });
});
