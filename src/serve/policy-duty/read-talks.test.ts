// 카카오톡 고객 발화일 조회 — 달력상 불가능한 날짜(예: 2026-02-31)는 쿼리 전에 걸러낸다.
import { describe, expect, it, vi } from "vitest";
import { customerTalks, type TalksDb } from "./read-talks";

describe("customerTalks", () => {
  it("유효한 날짜(방:YYYY-MM-DD)만 DB에 넘기고 달력에 없는 날짜는 걸러낸다", async () => {
    const seen: unknown[][] = [];
    const queryRaw = vi.fn(async (q: TemplateStringsArray, ...values: unknown[]) => {
      seen.push([q, ...values]);
      return [{ sourceId: "r1:2026-02-28" }];
    });
    const db: TalksDb = { $queryRaw: queryRaw as TalksDb["$queryRaw"] };
    const result = await customerTalks(db, ["r1:2026-02-28", "r1:2026-02-31", "r1:2026-13-01", "not-a-day"]);
    expect([...result]).toEqual(["r1:2026-02-28"]);
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(seen[0]![1]).toEqual(["r1:2026-02-28"]);
  });

  it("유효한 날짜가 하나도 없으면 DB를 부르지 않는다", async () => {
    const queryRaw = vi.fn(async () => []);
    const db: TalksDb = { $queryRaw: queryRaw as TalksDb["$queryRaw"] };
    expect([...(await customerTalks(db, ["r1:2026-02-31"]))]).toEqual([]);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
