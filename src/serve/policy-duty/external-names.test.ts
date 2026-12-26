import { describe, expect, it } from "vitest";

import { DEFAULT_EXTERNAL_CONSULTANTS, EXTERNAL_CONSULTANTS_KEY, externalNamesReader, parseExternalConsultants } from "./external-names";

describe("외부 컨설턴트 명단", () => {
  it("관리자가 정한 명단이 우선하고, 빈 명단도 그대로 따른다", () => {
    expect([...parseExternalConsultants({ names: [" 가나다 ", "", "가나다", 3] })]).toEqual(["가나다"]);
    expect(parseExternalConsultants({ names: [] }).size).toBe(0);
  });

  it("정한 적이 없거나 모양이 틀리면 기본 명단이다", () => {
    for (const bad of [undefined, null, "가나다", [], { names: "가나다" }]) {
      expect([...parseExternalConsultants(bad)]).toEqual([...DEFAULT_EXTERNAL_CONSULTANTS]);
    }
  });

  it("설정 한 줄만 읽고, 읽기 오류는 그대로 던진다", async () => {
    const asked: string[] = [];
    const read = externalNamesReader({
      jsonCache: {
        findUnique: async ({ where }) => {
          asked.push(where.key);
          return { value: { names: ["가나다"] } };
        },
      },
    });
    expect([...(await read())]).toEqual(["가나다"]);
    expect(asked).toEqual([EXTERNAL_CONSULTANTS_KEY]);
    const broken = externalNamesReader({ jsonCache: { findUnique: async () => Promise.reject(new Error("db")) } });
    await expect(broken()).rejects.toThrow("db");
  });
});
