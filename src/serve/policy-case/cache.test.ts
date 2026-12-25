import { describe, expect, it } from "vitest";
import { populationRows, readPopulation, readSyncedAt, writePopulation, writeSyncedAt } from "./cache";
import { companyCounter, maskBands } from "./mask";
import type { CaseBands } from "./types";

const AT = new Date("2026-12-25T07:00:00.000Z");
const saved = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("사례 시계가 적어 두는 값", () => {
  it("마지막으로 돈 때를 적고 그대로 읽는다", () => {
    expect(readSyncedAt(saved(writeSyncedAt(AT)))).toEqual(AT);
  });

  it.each([null, undefined, "2026-12-25", [], {}, { at: 1 }, { at: "모름" }])("꼴이 다른 때(%j)는 안 돈 것으로 본다", (value) => {
    expect(readSyncedAt(value)).toBeNull();
  });

  it("고객사 조건 묶음을 적고 그대로 읽는다", () => {
    const companies: CaseBands[] = [{ industry: "제조", region: "경기" }, {}];
    expect(readPopulation(saved(writePopulation({ at: AT, companies })))).toEqual({ at: AT, companies });
  });

  it("조건 여섯이 아닌 칸은 적지도 읽지도 않는다", () => {
    const dirty = { form: "법인", customerKey: "b:0000000000", companyName: "가상상회" } as const;
    expect(writePopulation({ at: AT, companies: [dirty] }).companies).toEqual([{ form: "법인" }]);
    expect(readPopulation({ at: AT.toISOString(), companies: [dirty] })?.companies).toEqual([{ form: "법인" }]);
  });

  it.each([null, [], {}, { at: AT.toISOString() }, { at: AT.toISOString(), companies: {} }, { companies: [] }])(
    "꼴이 다른 고객사 목록(%j)은 없는 것으로 본다",
    (value) => {
      expect(readPopulation(value)).toBeNull();
    },
  );

  it("고객사 목록이 없으면 조건을 모두 가린다", () => {
    expect(maskBands({ industry: "제조", form: "법인" }, companyCounter(populationRows(null)))).toEqual({});
  });

  it("조건이 같은 고객사도 한 곳씩 따로 센다", () => {
    const companies: CaseBands[] = [{ form: "법인" }, { form: "법인" }, { form: "법인" }];
    expect(maskBands({ form: "법인" }, companyCounter(populationRows({ at: AT, companies })))).toEqual({ form: "법인" });
  });
});
