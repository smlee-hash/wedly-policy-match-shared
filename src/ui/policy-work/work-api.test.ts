import { afterEach, describe, expect, it, vi } from "vitest";
import { followUpAt, readJourney, readWork, saveDuty, saveJourney, WorkRequestError } from "./work-api";

const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
afterEach(() => vi.unstubAllGlobals());

describe("통로 부르기", () => {
  it("볼 범위를 주소에 싣고 자료만 꺼낸다", async () => {
    const fetcher = vi.fn(async () => answer({ success: true, data: { today: "2026-12-24" } }));
    vi.stubGlobal("fetch", fetcher);
    await expect(readWork("/api/work", "mine")).resolves.toEqual({ today: "2026-12-24" });
    expect(fetcher).toHaveBeenCalledWith("/api/work?scope=mine", expect.objectContaining({ cache: "no-store" }));
  });
  it("지난 통화는 고객 열쇠를 주소에 싣고 읽는다", async () => {
    const fetcher = vi.fn(async () => answer({ success: true, data: { lastCalls: [] } }));
    vi.stubGlobal("fetch", fetcher);
    await expect(readJourney("/api/journey", "b:1 2")).resolves.toEqual({ lastCalls: [] });
    expect(fetcher).toHaveBeenCalledWith("/api/journey?customer=b%3A1+2", expect.objectContaining({ cache: "no-store" }));
  });
  it("서버가 알려 준 까닭과 번호를 그대로 넘긴다", async () => {
    vi.stubGlobal("fetch", async () => answer({ success: false, error: { message: "다른 사람이 먼저 바꿨습니다" } }, 409));
    await expect(saveDuty("/api/duty", { id: "a", version: 3 }, { action: "delay", values: { date: "2026-12-28" } })).rejects.toMatchObject({ status: 409, message: "다른 사람이 먼저 바꿨습니다" });
  });
  it("연결이 끊기거나 답이 글이 아니어도 읽을 수 있는 말로 바꾼다", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Failed to fetch")));
    await expect(readWork("/api/work", "all")).rejects.toBeInstanceOf(WorkRequestError);
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
    await expect(readWork("/api/work", "all")).rejects.toMatchObject({ status: 502, message: expect.stringContaining("불러오지 못했습니다") });
  });
  it("판 번호와 값을 함께 보낸다", async () => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer({ success: true, data: {} }));
    vi.stubGlobal("fetch", fetcher);
    await saveDuty("/api/duty", { id: "a", version: 3 }, { action: "save", values: { memo: "통화함" } });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1].body))).toEqual({ id: "a", version: 3, action: "save", values: { memo: "통화함" } });
  });
  it("정책 한 건은 고객 · 정책 열쇠와 판 번호를 싣는다", async () => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer({ success: true, data: { version: 5, eventIds: ["e1"] } }));
    vi.stubGlobal("fetch", fetcher);
    const save = { action: "decide", decision: "hold", followUpAt: followUpAt("2026-12-28", "pm") } as const;
    await expect(saveJourney("/api/journey", { customerKey: "b:1", bucketKey: "k:1", version: 4 }, save)).resolves.toEqual({ version: 5, eventIds: ["e1"] });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1].body))).toEqual({ customerKey: "b:1", bucketKey: "k:1", version: 4, action: "decide", decision: "hold", followUpAt: "2026-12-28T13:00:00+09:00" });
  });
});
