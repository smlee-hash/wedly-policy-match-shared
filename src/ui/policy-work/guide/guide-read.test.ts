import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonResponse } from "../../policy-deadline/test-kit";
import { readScore } from "./guide-read";

afterEach(() => vi.unstubAllGlobals());

describe("readScore — 성과를 읽을 때 보내는 것", () => {
  it("소속은 담당을 고르지 않았고 「전체」가 아닐 때만 보낸다", async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => jsonResponse({ success: true, data: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await readScore("/api/score", null, "external");
    await readScore("/api/score", null, "wedly");
    await readScore("/api/score", null, "all");
    await readScore("/api/score", "김담당", "external");
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as unknown)).toEqual([
      { owner: null, side: "external" },
      { owner: null, side: "wedly" },
      { owner: null },
      { owner: "김담당" },
    ]);
  });
});
