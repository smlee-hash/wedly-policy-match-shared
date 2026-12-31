import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelLetter,
  followUpAt,
  KEPT_ANSWER_HEADER,
  nudgeOwner,
  readConds,
  readDutyMoney,
  readDutyScript,
  readJourney,
  readLastWork,
  readLetter,
  readPolicyLibrary,
  readWork,
  saveDuty,
  saveJourney,
  sendLetter,
  WorkRequestError,
} from "./work-api";

const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
afterEach(() => vi.unstubAllGlobals());

describe("통로 부르기", () => {
  it("볼 범위를 주소에 싣고 자료만 꺼낸다", async () => {
    const fetcher = vi.fn(async () => answer({ success: true, data: { today: "2026-12-24" } }));
    vi.stubGlobal("fetch", fetcher);
    await expect(readWork("/api/work", "mine")).resolves.toEqual({ today: "2026-12-24" });
    expect(fetcher).toHaveBeenCalledWith("/api/work?scope=mine", expect.objectContaining({ cache: "no-store" }));
  });
  it("고객 몇 곳만 읽을 때는 열쇠를 only 로 하나씩 싣는다", async () => {
    const fetcher = vi.fn(async () => answer({ success: true, data: {} }));
    vi.stubGlobal("fetch", fetcher);
    await readWork("/api/work", "all", undefined, ["b:1", "p:010 1"]);
    expect(fetcher).toHaveBeenCalledWith("/api/work?scope=all&only=b%3A1&only=p%3A010+1", expect.objectContaining({ cache: "no-store" }));
  });
  it.each([
    ["머리글이 없으면 뒤처진 고객이 없다", null, null],
    ["열쇠를 풀어 낸다", "b%3A1,p%3A010%201", ["b:1", "p:010 1"]],
    ["너무 많으면 many", "many", "many"],
    ["20개를 넘게 적혀 오면 many", Array.from({ length: 21 }, (_, at) => `b:${at}`).join(","), "many"],
    ["풀 수 없는 글이면 many — 모르면 보기만 한다", "%E0%A4%A", "many"],
  ])("마지막 답보다 나중에 바뀐 고객 — %s", async (_name, header, behind) => {
    const headers: Record<string, string> = { [KEPT_ANSWER_HEADER]: "1" };
    if (header !== null) headers["x-wedly-kept-behind"] = header;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: true, data: {} }), { headers })));
    await expect(readLastWork("/api/work", "all")).resolves.toEqual({ data: {}, kept: true, behind });
  });
  it("마지막 답부터 달라고 하면 주소에 싣고, 서버가 쥐고 있던 답인지 방금 읽은 답인지 함께 돌려준다", async () => {
    const kept = new Response(JSON.stringify({ success: true, data: { today: "2026-12-24" } }), { headers: { [KEPT_ANSWER_HEADER]: "1" } });
    const answers = [kept, answer({ success: true, data: { today: "2026-12-24" } })];
    const fetcher = vi.fn(async () => answers.shift()!);
    vi.stubGlobal("fetch", fetcher);
    await expect(readLastWork("/api/work", "all")).resolves.toEqual({ data: { today: "2026-12-24" }, kept: true, behind: null });
    await expect(readLastWork("/api/work", "all")).resolves.toEqual({ data: { today: "2026-12-24" }, kept: false, behind: null });
    expect(fetcher).toHaveBeenCalledWith("/api/work?scope=all&last=1", expect.objectContaining({ cache: "no-store" }));
  });
  it("지난 통화는 고객 열쇠를 주소에 싣고 읽는다", async () => {
    const fetcher = vi.fn(async () => answer({ success: true, data: { lastCalls: [] } }));
    vi.stubGlobal("fetch", fetcher);
    await expect(readJourney("/api/journey", "b:1 2")).resolves.toEqual({ lastCalls: [] });
    expect(fetcher).toHaveBeenCalledWith("/api/journey?customer=b%3A1+2", expect.objectContaining({ cache: "no-store" }));
  });
  it("정책 자료는 정책 열쇠를 주소에 싣고, 못 읽으면 서버의 까닭이나 정한 글로 알린다", async () => {
    const abort = new AbortController();
    const fetcher = vi.fn(async () => answer({ success: true, data: { total: 0 } }));
    vi.stubGlobal("fetch", fetcher);
    await expect(readPolicyLibrary("/api/library", "canon:a&b=1", abort.signal)).resolves.toEqual({ total: 0 });
    expect(fetcher).toHaveBeenCalledWith("/api/library?bucket=canon%3Aa%26b%3D1", expect.objectContaining({ cache: "no-store", signal: abort.signal }));

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: false, error: { code: "NOT_FOUND", message: "담당이 아닙니다." } }), { status: 404 })));
    await expect(readPolicyLibrary("/api/library", "b1")).rejects.toMatchObject({ status: 404, message: "담당이 아닙니다." });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 502 })));
    await expect(readPolicyLibrary("/api/library", "b1")).rejects.toMatchObject({ message: "정책 자료를 읽지 못했습니다. 잠시 후 다시 시도해 주세요." });
  });
  it.each([
    ["새로 읽기", readWork],
    ["마지막 답부터 읽기", readLastWork],
  ])("목록을 다시 읽은 뒤에는 그 전에 떠난 기록 읽기에 붙지 않는다 — %s", async (_name, read) => {
    const waiting: ((response: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.startsWith("/api/work") ? Promise.resolve(answer({ success: true, data: {} })) : new Promise<Response>((resolve) => waiting.push(resolve)))));
    const before = readJourney("/api/journey", "c1");
    await read("/api/work", "mine");
    const after = readJourney("/api/journey", "c1");
    expect(waiting).toHaveLength(2);
    waiting[1](answer({ success: true, data: { lastCalls: ["저장 뒤"] } }));
    waiting[0](answer({ success: true, data: { lastCalls: ["저장 전"] } }));
    await expect(before).resolves.toEqual({ lastCalls: ["저장 전"] });
    await expect(after).resolves.toEqual({ lastCalls: ["저장 뒤"] });
  });
  it("같은 고객사를 함께 읽으면 요청은 하나이고, 끝나거나 실패한 뒤에는 새로 읽는다", async () => {
    let done!: (response: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => (done = resolve)));
    vi.stubGlobal("fetch", fetcher);
    const first = readJourney("/api/journey", "c1");
    const second = readJourney("/api/journey", "c1");
    expect(fetcher).toHaveBeenCalledTimes(1);
    done(answer({ success: false }, 500));
    await expect(first).rejects.toMatchObject({ status: 500 });
    await expect(second).rejects.toMatchObject({ status: 500 });

    const third = readJourney("/api/journey", "c1");
    expect(fetcher).toHaveBeenCalledTimes(2);
    done(answer({ success: true, data: { lastCalls: [] } }));
    await expect(third).resolves.toEqual({ lastCalls: [] });
    const fourth = readJourney("/api/journey", "c1");
    expect(fetcher).toHaveBeenCalledTimes(3);
    done(answer({ success: true, data: { lastCalls: [] } }));
    await fourth;
  });
  it("한 곳이 그만 받아도 다른 곳은 답을 받고, 모두 그만두면 요청을 끊어 다음에는 새로 읽는다", async () => {
    let done!: (response: Response) => void;
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => new Promise<Response>((resolve) => (done = resolve)));
    vi.stubGlobal("fetch", fetcher);
    const quitter = new AbortController();
    const first = readJourney("/api/journey", "c2", quitter.signal);
    const second = readJourney("/api/journey", "c2", new AbortController().signal);
    quitter.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher.mock.calls[0]![1].signal!.aborted).toBe(false);
    done(answer({ success: true, data: { lastCalls: [] } }));
    await expect(second).resolves.toEqual({ lastCalls: [] });

    const alone = new AbortController();
    const third = readJourney("/api/journey", "c2", alone.signal);
    alone.abort();
    await expect(third).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher.mock.calls[1]![1].signal!.aborted).toBe(true);
    const fourth = readJourney("/api/journey", "c2");
    expect(fetcher).toHaveBeenCalledTimes(3);
    done(answer({ success: true, data: { lastCalls: [] } }));
    await fourth;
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
  it("번호를 본문에 실어 읽기만 하는 요청에는 저절로 보낸다는 머리말을 싣고, 사람이 누른 요청에는 싣지 않는다", async () => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer({ success: true, data: null }));
    vi.stubGlobal("fetch", fetcher);
    const marks = async (calls: Promise<unknown>[]) => {
      await Promise.all(calls);
      const sent = fetcher.mock.calls.map(([url, init]) => [url, init.method, new Headers(init.headers).get("x-wedly-auto")]);
      fetcher.mockClear();
      return sent;
    };
    expect(
      await marks([
        readDutyMoney("/api/money", "a"),
        readDutyScript("/api/script", "a", null),
        readConds("/api/conds", { customerKey: "b:1", bucketKey: "k:1" }),
        readLetter("/api/send", "s1"),
      ]),
    ).toEqual([
      ["/api/money", "POST", "1"],
      ["/api/script", "POST", "1"],
      ["/api/conds", "POST", "1"],
      ["/api/send/status", "POST", "1"],
    ]);
    expect(
      await marks([
        saveDuty("/api/duty", { id: "a", version: 3 }, { action: "save", values: {} }),
        sendLetter("/api/send", { id: "a", version: 3, text: "글", key: "k" }),
        cancelLetter("/api/send", "s1"),
        nudgeOwner("/api/nudge", "a"),
      ]),
    ).toEqual([
      ["/api/duty", "POST", null],
      ["/api/send", "POST", null],
      ["/api/send/cancel", "POST", null],
      ["/api/nudge", "POST", null],
    ]);
  });
  it("판 번호와 값을 함께 보낸다", async () => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer({ success: true, data: {} }));
    vi.stubGlobal("fetch", fetcher);
    await saveDuty("/api/duty", { id: "a", version: 3 }, { action: "save", values: { memo: "통화함" } });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1].body))).toEqual({ id: "a", version: 3, action: "save", values: { memo: "통화함" } });
  });
  it("서류 받기 줄은 화면에서 아직 못 받은 것의 열쇠만 함께 보내고, 다른 줄과 되돌리기에는 싣지 않는다", async () => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer({ success: true, data: {} }));
    vi.stubGlobal("fetch", fetcher);
    const ask = (factKey: string, got = false) => ({ factKey, label: "", doc: "", ask: "", policyCount: 1, got });
    // 받은 것으로 보인 서류는 화면이 부탁하지 않았다. 다시 못 받은 것이 되면 새로 생긴 것으로 알려야 한다.
    const line = { id: "a", version: 3, asks: [ask("region"), ask("doc:임대차계약서", true), ask("common:taxNat")] };
    await saveDuty("/api/duty", { ...line, kind: "basics" }, { action: "save", values: {} });
    await saveDuty("/api/duty", { ...line, kind: "docs" }, { action: "missed", values: {} });
    await saveDuty("/api/duty", { ...line, kind: "check_in" }, { action: "save", values: {} });
    await saveDuty("/api/duty", { ...line, kind: "basics" }, { action: "undo", values: {} });
    const seen = ["region", "common:taxNat"];
    expect(fetcher.mock.calls.map(([, init]) => (JSON.parse(String(init.body)) as { seen?: string[] }).seen)).toEqual([seen, seen, undefined, undefined]);
  });
  it("정책 한 건은 고객 · 정책 열쇠와 판 번호를 싣는다", async () => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer({ success: true, data: { version: 5, eventIds: ["e1"] } }));
    vi.stubGlobal("fetch", fetcher);
    const save = { action: "decide", decision: "hold", followUpAt: followUpAt("2026-12-28", "pm") } as const;
    await expect(saveJourney("/api/journey", { customerKey: "b:1", bucketKey: "k:1", version: 4 }, save)).resolves.toEqual({ version: 5, eventIds: ["e1"] });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1].body))).toEqual({ customerKey: "b:1", bucketKey: "k:1", version: 4, action: "decide", decision: "hold", followUpAt: "2026-12-28T13:00:00+09:00" });
  });
});
