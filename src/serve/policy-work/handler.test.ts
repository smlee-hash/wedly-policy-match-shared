// 「컨설팅 진행 관리」 읽기 통로(NO.1092) — 상태 번호와 사람에게 보이는 글.
import { afterEach, describe, expect, it, vi } from "vitest";
import { isWeekend } from "../policy-deadline/business-days";
import type { GuideSource } from "../policy-deadline/guide-types";
import { DeadlineReadError, type DeadlineScope } from "../policy-deadline/scope";
import { handleWorkGet } from "./handler";

const source = (companies: GuideSource["companies"] = async () => []): GuideSource => ({
  read: {
    companies: async () => [],
    buckets: async () => [],
    matchCounts: async () => [],
    matches: async () => [],
    matchKeys: async () => [],
    progress: async () => [],
    lastRun: async () => null,
  },
  companies,
  states: async () => [],
  stages: async () => [],
  days: async () => [],
  lastRounds: async () => [],
});

const get = (query: string, scopeOf: () => DeadlineScope = () => ({ kind: "all" }), guide: GuideSource = source()) =>
  handleWorkGet(new URLSearchParams(query), scopeOf, { now: new Date("2026-03-02T01:00:00Z"), isDayOff: isWeekend, src: { guide } });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("handleWorkGet", () => {
  it("읽으면 200 과 한 묶음을 낸다", async () => {
    const scopeOf = vi.fn((): DeadlineScope => ({ kind: "all" }));
    const res = await get("scope=mine", scopeOf);

    expect(scopeOf).toHaveBeenCalledWith("mine");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { today: "2026-03-02", companies: [], cases: [] } });
  });

  it("보기 범위 값이 틀리면 400 이다", async () => {
    const res = await get("scope=everyone");

    expect(res).toEqual({ status: 400, body: { success: false, error: { code: "BAD_REQUEST", message: "보기 범위가 올바르지 않습니다." } } });
  });

  it("only 가 있으면 그 고객만 읽고, 범위 확인은 똑같이 한다", async () => {
    const two = source(async () =>
      ["b:1", "b:2"].map((customerKey) => ({ customerKey, aliases: [], companyName: customerKey, owner: "", ownerHasAccount: false, region: "", industry: "" })),
    );
    const scopeOf = vi.fn((): DeadlineScope => ({ kind: "all" }));
    const res = await get("scope=all&only=b:2&only=b:9", scopeOf, two);

    expect(scopeOf).toHaveBeenCalledWith("all");
    expect(res.body).toMatchObject({ success: true, data: { companies: [{ customerKey: "b:2" }] } });
  });

  it("only 는 20개까지다 — 넘으면 읽지 않고 400 이다", async () => {
    const query = (count: number) => Array.from({ length: count }, (_, at) => `only=b:${at}`).join("&");
    const companies = vi.fn<GuideSource["companies"]>(async () => []);

    expect((await get(query(20), undefined, source(companies))).status).toBe(200);
    companies.mockClear();
    expect(await get(query(21), undefined, source(companies))).toEqual({
      status: 400,
      body: { success: false, error: { code: "BAD_REQUEST", message: "한 번에 다시 읽는 고객은 20곳까지입니다." } },
    });
    expect(companies).not.toHaveBeenCalled();
  });

  it("앱이 막으면 그 상태와 글을 그대로 낸다", async () => {
    const res = await get("", () => {
      throw new DeadlineReadError(403, "FORBIDDEN", "볼 수 있는 권한이 없습니다.");
    });

    expect(res).toEqual({ status: 403, body: { success: false, error: { code: "FORBIDDEN", message: "볼 수 있는 권한이 없습니다." } } });
  });

  it("그 밖의 실패는 500 이고, 기록에는 오류 이름만 남긴다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("", undefined, source(async () => Promise.reject(new RangeError("가나다식품 010-1234-5678"))));

    expect(res).toEqual({
      status: 500,
      body: { success: false, error: { code: "INTERNAL", message: "컨설팅 진행 관리를 읽지 못했습니다. 잠시 후 다시 시도해 주세요." } },
    });
    expect(log.mock.calls).toEqual([["[policy-work] 읽기 실패", "RangeError"]]);
  });
});
