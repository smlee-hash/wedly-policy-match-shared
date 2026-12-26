// 읽기 훅 둘과 보내기 — 상태 가르기, 늦게 온 앞 답, 뒤에 이어 붙이기.
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordUse, sendKnowhow, usePolicyKnowhow, useWorkKnowhow } from "./use-knowhow";
import { BUCKET, CUSTOMER, ENDPOINT, caseView, policyData, workData } from "./test-data";
import { jsonResponse, mountTree, textOf, type Root } from "../policy-deadline/test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

afterEach(() => vi.unstubAllGlobals());

type Work = ReturnType<typeof useWorkKnowhow>;
type Policy = ReturnType<typeof usePolicyKnowhow>;
let work: Work;
let policy: Policy;
const seenFrames: string[] = [];

function WorkProbe({ customerKey }: { customerKey: string }) {
  work = useWorkKnowhow({ endpoint: ENDPOINT, customerKey, bucketKey: BUCKET });
  const state = work.state;
  const shown = state.status === "ready" ? `${state.status}:${state.data.cases.map((c) => c.id).join(",")}` : state.status;
  seenFrames.push(`${customerKey} ${shown}`);
  return <p>{shown}</p>;
}

function PolicyProbe({ bucketKey }: { bucketKey: string }) {
  policy = usePolicyKnowhow({ endpoint: ENDPOINT, bucketKey });
  const state = policy.state;
  return <p>{state.status === "ready" ? `${state.data.cases.map((c) => c.id).join(",")}|${policy.moreBusy}${policy.moreFailed ? "|실패" : ""}` : state.status}</p>;
}

const workAnswer = (...ids: string[]) => jsonResponse({ success: true, data: workData({ cases: ids.map((id) => caseView(id)) }) });
const show = (root: Root) => textOf(root.tree);

function server(handle: (url: URL) => Response | Promise<Response>) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      return handle(new URL(url, "http://localhost"));
    }),
  );
  return urls;
}

describe("useWorkKnowhow", () => {
  it("customer · bucket 으로 읽는다", async () => {
    const urls = server(() => workAnswer("a"));
    const root = mountTree(<WorkProbe customerKey={CUSTOMER} />);
    expect(show(root)).toBe("loading");
    await root.settle();
    expect(show(root)).toBe("ready:a");
    expect(urls).toEqual(["/api/knowhow?customer=b%3A0000000001&bucket=bk-1"]);
  });
  it.each([
    [403, "denied"],
    [404, "denied"],
    [500, "error"],
    [400, "error"],
  ])("%s 는 %s", async (status, expected) => {
    server(() => jsonResponse({ success: false, error: { code: "X", message: "x" } }, status));
    const root = mountTree(<WorkProbe customerKey={CUSTOMER} />);
    await root.settle();
    expect(show(root)).toBe(expected);
  });
  it.each([
    ["통신 끊김", () => Promise.reject(new Error("끊김"))],
    ["JSON 이 아님", () => new Response("<html>", { status: 200 })],
    ["success 없음", () => jsonResponse({ data: workData() })],
    ["모양이 다름", () => jsonResponse({ success: true, data: { cases: [] } })],
    ["모르는 level", () => jsonResponse({ success: true, data: { ...workData(), level: "other" } })],
    ["단계 하나가 빠진 막히는 곳", () => jsonResponse({ success: true, data: { ...workData(), warningsByStage: { found: [], guided: [], decided: [], applied: [] } } })],
    ["막히는 곳이 목록이 아님", () => jsonResponse({ success: true, data: { ...workData(), warningsByStage: { ...workData().warningsByStage, closed: null } } })],
  ])("%s 는 error", async (_name, handle) => {
    server(handle);
    const root = mountTree(<WorkProbe customerKey={CUSTOMER} />);
    await root.settle();
    expect(show(root)).toBe("error");
  });
  it("고객이 바뀐 첫 그림은 loading 이고 앞 사례가 없다", async () => {
    server((url) => workAnswer(url.searchParams.get("customer") === CUSTOMER ? "앞" : "뒤"));
    const root = mountTree(<WorkProbe customerKey={CUSTOMER} />);
    await root.settle();
    seenFrames.length = 0;
    root.update(<WorkProbe customerKey="b:0000000002" />);
    expect(show(root)).toBe("loading");
    await root.settle();
    expect(show(root)).toBe("ready:뒤");
    expect(seenFrames.filter((f) => f.includes("앞"))).toEqual([]);
    root.update(<WorkProbe customerKey={CUSTOMER} />);
    expect(show(root)).toBe("loading");
  });
  it("늦게 온 앞 답은 버린다", async () => {
    let releaseFirst: () => void = () => {};
    server((url) => {
      if (url.searchParams.get("customer") !== CUSTOMER) return workAnswer("뒤");
      return new Promise<Response>((resolve) => {
        releaseFirst = () => resolve(workAnswer("앞"));
      });
    });
    const root = mountTree(<WorkProbe customerKey={CUSTOMER} />);
    await root.settle();
    root.update(<WorkProbe customerKey="b:0000000002" />);
    await root.settle();
    releaseFirst();
    await root.settle();
    expect(show(root)).toBe("ready:뒤");
  });
  it("reload — 앞 내용을 둔 채 다시 읽고, 실패하면 앞 내용을 둔다", async () => {
    let next: () => Response = () => workAnswer("a");
    server(() => next());
    const root = mountTree(<WorkProbe customerKey={CUSTOMER} />);
    await root.settle();
    next = () => workAnswer("b");
    work.reload();
    root.step();
    expect(show(root)).toBe("ready:a");
    await root.settle();
    expect(show(root)).toBe("ready:b");
    next = () => jsonResponse({}, 500);
    work.reload();
    await root.settle();
    expect(show(root)).toBe("ready:b");
    next = () => jsonResponse({}, 403);
    work.reload();
    await root.settle();
    expect(show(root)).toBe("denied");
  });
  it("error 에서 reload 하면 loading 부터", async () => {
    let next: () => Response = () => jsonResponse({}, 500);
    server(() => next());
    const root = mountTree(<WorkProbe customerKey={CUSTOMER} />);
    await root.settle();
    next = () => workAnswer("a");
    work.reload();
    root.step();
    expect(show(root)).toBe("loading");
    await root.settle();
    expect(show(root)).toBe("ready:a");
  });
});

/** 서버 흉내 — 정책 사례 `ids` 를 offset · limit 로 잘라 준다. */
function paged(ids: () => string[]) {
  return server((url) => {
    const offset = Number(url.searchParams.get("offset"));
    const limit = Number(url.searchParams.get("limit"));
    const all = ids();
    return jsonResponse({
      success: true,
      data: policyData({ total: all.length, cases: all.slice(offset, offset + limit).map((id) => caseView(id)) }),
    });
  });
}
const names = (count: number) => Array.from({ length: count }, (_, i) => `c${i}`);
const shownIds = (root: Root) => show(root).split("|")[0].split(",");

describe("usePolicyKnowhow", () => {
  it("20건씩 읽고 more 는 뒤에 이어 붙이되 id 가 겹치면 하나만", async () => {
    let ids = names(45);
    const urls = paged(() => ids);
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    expect(urls).toEqual(["/api/knowhow?bucket=bk-1&offset=0&limit=20"]);
    expect(shownIds(root)).toHaveLength(20);
    ids = ["new", ...names(45)];
    policy.more();
    root.step();
    expect(show(root)).toMatch(/\|true$/);
    await root.settle();
    expect(urls[1]).toBe("/api/knowhow?bucket=bk-1&offset=20&limit=20");
    expect(shownIds(root)).toEqual(names(39));
    expect(show(root)).toMatch(/\|false$/);
  });
  it("more 를 두 번 불러도 한 번만 읽는다", async () => {
    const urls = paged(() => names(45));
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    policy.more();
    policy.more();
    await root.settle();
    expect(urls).toHaveLength(2);
    expect(shownIds(root)).toHaveLength(40);
  });
  it("more 가 실패하면 보이던 것은 두고 실패를 알린다 — 다시 누르면 지운다", async () => {
    let down = false;
    server((url) => {
      if (down) return jsonResponse({ success: false, error: { message: "x" } }, 500);
      const offset = Number(url.searchParams.get("offset"));
      return jsonResponse({ success: true, data: policyData({ total: 21, cases: names(21).slice(offset, offset + 20).map((id) => caseView(id)) }) });
    });
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    down = true;
    policy.more();
    await root.settle();
    expect(shownIds(root)).toEqual(names(20));
    expect(show(root)).toMatch(/\|false\|실패$/);
    down = false;
    policy.more();
    root.step();
    expect(show(root)).toMatch(/\|true$/);
    await root.settle();
    expect(shownIds(root)).toEqual(names(21));
    expect(show(root)).toMatch(/\|false$/);
  });
  it("새 사례가 앞에 끼어 더 읽어도 늘지 않으면 처음부터 다시 읽는다", async () => {
    let ids = names(21);
    paged(() => ids);
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    ids = ["new", ...names(20)];
    policy.more();
    await root.settle();
    expect(shownIds(root)).toEqual(["new", ...names(19)]);
    policy.more();
    await root.settle();
    expect(shownIds(root)).toEqual(["new", ...names(20)]);
  });
  it("reload 는 지금 보이는 만큼 다시 읽는다 — 한 번에 50까지", async () => {
    const urls = paged(() => names(75));
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    for (let i = 0; i < 2; i++) {
      policy.more();
      await root.settle();
    }
    expect(shownIds(root)).toHaveLength(60);
    urls.length = 0;
    policy.reload();
    await root.settle();
    expect(urls).toEqual(["/api/knowhow?bucket=bk-1&offset=0&limit=50", "/api/knowhow?bucket=bk-1&offset=50&limit=10"]);
    expect(shownIds(root)).toEqual(names(60));
  });
  it("정책이 바뀐 첫 그림은 loading, 앞 정책의 늦은 more 는 버린다", async () => {
    let release: () => void = () => {};
    server((url) => {
      const bucket = url.searchParams.get("bucket");
      const offset = url.searchParams.get("offset");
      const data = (id: string) => jsonResponse({ success: true, data: policyData({ total: 30, cases: [caseView(id)] }) });
      if (bucket === BUCKET && offset !== "0") {
        return new Promise<Response>((resolve) => {
          release = () => resolve(data("늦은"));
        });
      }
      return data(bucket === BUCKET ? "앞" : "뒤");
    });
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    policy.more();
    root.update(<PolicyProbe bucketKey="bk-2" />);
    expect(show(root)).toBe("loading");
    await root.settle();
    release();
    await root.settle();
    expect(show(root)).toBe("뒤|false");
  });
  it.each([
    ["counts 가 없음", { counts: undefined }],
    ["counts 가 목록", { counts: [] }],
    ["othersMore 가 없음", { othersMore: undefined }],
    ["proposals 가 null", { proposals: null }],
  ])("%s 는 error", async (_name, patch) => {
    server(() => jsonResponse({ success: true, data: { ...policyData(), ...patch } }));
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    expect(show(root)).toBe("error");
  });
});

/** `hold` 가 고른 답을 붙잡아 두었다가 `release` 할 때 준다. */
function heldServer(hold: (url: URL, nth: number) => boolean, answer: (url: URL) => Response) {
  const waiting: (() => void)[] = [];
  let nth = 0;
  const urls = server((url) => {
    nth += 1;
    if (!hold(url, nth)) return answer(url);
    return new Promise<Response>((resolve) => waiting.push(() => resolve(answer(url))));
  });
  return { urls, release: () => waiting.splice(0).forEach((go) => go()) };
}
const pageOf = (all: string[], url: URL, over: Partial<ReturnType<typeof policyData>> = {}) => {
  const offset = Number(url.searchParams.get("offset"));
  const limit = Number(url.searchParams.get("limit"));
  return jsonResponse({
    success: true,
    data: policyData({ total: all.length, cases: all.slice(offset, offset + limit).map((id) => caseView(id)), ...over }),
  });
};
const isMore = (url: URL) => url.searchParams.get("offset") !== "0";

describe("usePolicyKnowhow — 겹친 읽기", () => {
  it("다른 정책에 갔다 돌아온 뒤 온 앞 차례의 more 는 붙이지 않는다", async () => {
    let first = true;
    const held = heldServer(
      (url) => isMore(url) && first && !(first = false),
      (url) => pageOf(names(45), url),
    );
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    policy.more();
    policy.reload();
    root.update(<PolicyProbe bucketKey="bk-2" />);
    await root.settle();
    root.update(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    expect(show(root)).toMatch(/\|false$/);
    const before = held.urls.length;
    held.release();
    await root.settle();
    expect(shownIds(root)).toEqual(names(20));
    expect(show(root)).toMatch(/\|false$/);
    expect(held.urls).toHaveLength(before);
    // 새 차례의 「더 보기」는 앞 차례에 막히지 않고 빠짐없이 잇는다.
    policy.more();
    await root.settle();
    expect(shownIds(root)).toEqual(names(40));
  });
  it.each([
    ["빈 답", (url: URL) => pageOf([], url)],
    ["오류", () => jsonResponse({ success: false, error: { message: "x" } }, 500)],
  ])("떠난 정책의 more 가 %s 이어도 지금 정책을 다시 읽거나 실패라고 하지 않는다", async (_name, late) => {
    const held = heldServer(isMore, (url) => (isMore(url) ? late(url) : pageOf(names(45), url)));
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    policy.more();
    root.update(<PolicyProbe bucketKey="bk-2" />);
    await root.settle();
    const before = held.urls.length;
    held.release();
    await root.settle();
    expect(held.urls).toHaveLength(before);
    expect(show(root)).toMatch(/\|false$/);
  });
  it("더 읽는 중에 다시 읽으라 하면 끝난 뒤 이은 만큼 다시 읽는다 — 옛 머리 정보가 남지 않는다", async () => {
    let total = 45;
    const held = heldServer(isMore, (url) => pageOf(names(45), url, { total }));
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    policy.more();
    policy.reload();
    await root.settle();
    expect(held.urls).toHaveLength(2);
    held.release();
    total = 46;
    await root.settle();
    expect(held.urls[2]).toBe("/api/knowhow?bucket=bk-1&offset=0&limit=40");
    expect(held.urls).toHaveLength(3);
    expect(shownIds(root)).toEqual(names(40));
    expect(policy.state.status === "ready" ? policy.state.data.total : policy.state.status).toBe(46);
    expect(show(root)).toMatch(/\|false$/);
  });
  it("더 읽기가 실패해도 미뤄 둔 다시 읽기는 한다", async () => {
    let down = true;
    const held = heldServer(isMore, (url) => (isMore(url) && down ? jsonResponse({}, 500) : pageOf(names(45), url)));
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    policy.more();
    policy.reload();
    held.release();
    await root.settle();
    down = false;
    expect(held.urls.map((url) => new URL(url, "http://localhost").searchParams.get("offset"))).toEqual(["0", "20", "0"]);
    expect(shownIds(root)).toEqual(names(20));
    expect(show(root)).toMatch(/\|false\|실패$/);
  });
  it("다시 읽는 중에는 더 읽지 않고 단추를 잠근다", async () => {
    const held = heldServer((_url, nth) => nth === 2, (url) => pageOf(names(45), url));
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    policy.reload();
    policy.more();
    await root.settle();
    expect(held.urls).toHaveLength(2);
    expect(show(root)).toMatch(/\|true$/);
    held.release();
    await root.settle();
    expect(shownIds(root)).toEqual(names(20));
    expect(show(root)).toMatch(/\|false$/);
    policy.more();
    await root.settle();
    expect(shownIds(root)).toEqual(names(40));
  });
  it("떠난 정책이나 사라진 화면의 늦은 reload 는 아무것도 읽지 않는다", async () => {
    const urls = paged(() => names(45));
    const root = mountTree(<PolicyProbe bucketKey={BUCKET} />);
    await root.settle();
    const old = policy.reload;
    root.update(<PolicyProbe bucketKey="bk-2" />);
    await root.settle();
    old();
    await root.settle();
    expect(urls).toHaveLength(2);
    const last = policy.reload;
    root.unmount();
    last();
    expect(urls).toHaveLength(2);
  });
});

describe("보내기", () => {
  it("recordUse — 칸 이름은 서버가 받는 그대로, 실패해도 던지지 않는다", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        sent.push([url, init.method, JSON.parse(String(init.body))]);
        throw new Error("끊김");
      }),
    );
    expect(recordUse(ENDPOINT, { kind: "seen", bucketKey: BUCKET, customerKey: CUSTOMER, stage: "applied" })).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([[ENDPOINT, "POST", { action: "seen", bucket: BUCKET, customer: CUSTOMER, stage: "applied" }]]);
  });
  it("sendKnowhow — 400 · 409 는 서버 말, 그 밖은 다시 눌러 달라", async () => {
    let next: () => Response | Promise<Response> = () => jsonResponse({ success: true, data: { version: 2 } });
    server(() => next());
    await expect(sendKnowhow(ENDPOINT, { action: "drop" })).resolves.toEqual({ ok: true, data: { version: 2 } });
    for (const status of [400, 409]) {
      next = () => jsonResponse({ success: false, error: { code: "X", message: "서버 말" } }, status);
      await expect(sendKnowhow(ENDPOINT, {})).resolves.toEqual({ ok: false, message: "서버 말", conflict: status === 409 });
    }
    const retry = { ok: false, message: "저장하지 못했습니다. 다시 눌러 주세요.", conflict: false };
    next = () => jsonResponse({ success: false, error: { code: "X", message: "내부" } }, 500);
    await expect(sendKnowhow(ENDPOINT, {})).resolves.toEqual(retry);
    next = () => Promise.reject(new Error("끊김"));
    await expect(sendKnowhow(ENDPOINT, {})).resolves.toEqual(retry);
  });
});
