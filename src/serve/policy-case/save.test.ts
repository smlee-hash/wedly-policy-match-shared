import { afterEach, describe, expect, it, vi } from "vitest";
import { handleKnowhowGet, handleKnowhowPost, type KnowhowDeps, type KnowhowViewer } from "./handler";
import {
  caseRecord,
  CUSTOMER,
  failureLabelOf,
  fakeDb,
  fakeDeps,
  ILLUA,
  MANAGER,
  MEMBER,
  NOW,
  OTHER,
  tipRecord,
  unmetRecords,
  type FakeTables,
} from "./knowhow.fixture";

afterEach(() => vi.restoreAllMocks());

type Reply = {
  status: number;
  body: { success: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } };
  audit?: unknown;
};

function setup(tables: Partial<FakeTables> = {}, over: Partial<KnowhowDeps> = {}) {
  const fake = fakeDb(tables);
  const deps = fakeDeps(fake.db, over);
  const post = (body: unknown, viewer: KnowhowViewer = MANAGER) => handleKnowhowPost(body, viewer, deps) as Promise<Reply>;
  const tip = (id: string) => fake.state.tips.find((t) => t.id === id)!;
  const row = (id: string) => fake.state.cases.find((c) => c.id === id)!;
  return { ...fake, deps, post, tip, row };
}

const visible = (tips: FakeTables["tips"]) => tips.filter((t) => !t.retiredAt && t.status !== "proposed").length;
const flag = (version = 1) => ({ action: "flag", tipId: "t", version });
const manage = (action: string, kind: string, id: string, version: number, more: object = {}) => ({ action, kind, id, version, ...more });

describe("7. 「이 요령 안 맞아요」", () => {
  it("누르면 확인 중이 되고 지금 문장으로 제안이 생긴다. 두 번째 사람은 옛 판 번호여도 받는다", async () => {
    const { post, tip } = setup({ tips: [tipRecord({ id: "t", text: "지금 문장" })] });
    const first = await post(flag(), MEMBER);
    expect(first.body.data).toMatchObject({ tip: { id: "t", status: "recheck", flaggedByMe: true, version: 2 } });
    expect(tip("t")).toMatchObject({ status: "recheck", nextText: "지금 문장", proposedAt: NOW, flaggedAt: NOW, version: 2 });

    const second = await post(flag(), OTHER);
    expect(second.status).toBe(200);
    expect((tip("t").flags as { key: string }[]).map((f) => f.key)).toEqual(["erp:10", "erp:11"]);

    const again = await post(flag(), MEMBER);
    expect(again.status).toBe(200);
    expect(tip("t").flags).toHaveLength(2);
    expect(tip("t").version).toBe(3);
  });

  it("확인됨 줄은 판 번호가 다르면 409", async () => {
    const { post, tip } = setup({ tips: [tipRecord({ id: "t", version: 3 })] });
    const reply = await post(flag(2), MEMBER);
    expect(reply.status).toBe(409);
    expect(reply.body.error?.code).toBe("CONFLICT");
    expect(tip("t").status).toBe("ok");
  });

  it("문장이 바뀐 뒤의 옛 화면에서는, 이미 확인 중이어도 409", async () => {
    const { post, tip } = setup({ tips: [tipRecord({ id: "t", text: "옛 문장", nextText: "새 문장" })] });
    expect((await post(manage("apply", "tip", "t", 1))).status).toBe(200);
    expect((await post(flag(2), OTHER)).status).toBe(200);
    const stale = await post(flag(1), MEMBER);
    expect(stale.status).toBe(409);
    expect(tip("t").flags).toHaveLength(1);
  });

  it("보이지 않는 줄은 404", async () => {
    const { post } = setup({ tips: [tipRecord({ id: "t", status: "proposed" })] });
    expect((await post(flag(), MEMBER)).status).toBe(404);
  });

  it("저장이 겹치면 다시 읽어 세 번까지 해 보고 409", async () => {
    const { db, post } = setup({ tips: [tipRecord({ id: "t" })] });
    const update = vi.fn().mockResolvedValue({ count: 0 });
    db.consultingPolicyTip.updateMany = update;
    expect((await post(flag(), MEMBER)).status).toBe(409);
    expect(update).toHaveBeenCalledTimes(3);

    update.mockClear();
    update.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    expect((await post(flag(), MEMBER)).status).toBe(200);
    expect(update).toHaveBeenCalledTimes(3);
  });

  it("남의 것은 뺄 수 없고, 마지막 사람이 빼면 제안도 없어진다", async () => {
    const { post, tip } = setup({ tips: [tipRecord({ id: "t" })] });
    await post(flag(), MEMBER);
    const stranger = await post({ action: "unflag", tipId: "t" }, OTHER);
    expect(stranger.status).toBe(409);
    expect(tip("t").flags).toHaveLength(1);

    const mine = await post({ action: "unflag", tipId: "t" }, MEMBER);
    expect(mine.body.data).toMatchObject({ tip: { status: "ok", flaggedByMe: false } });
    expect(tip("t")).toMatchObject({ status: "ok", flags: [], nextText: null, proposedAt: null, flaggedAt: null });
  });

  it("둘 중 하나만 빼면 확인 중이 남고, 작업기가 낸 제안 문장은 지우지 않는다", async () => {
    const { post, tip } = setup({ tips: [tipRecord({ id: "t", nextText: "작업기 문장", proposedAt: new Date("2026-12-01T00:00:00Z") })] });
    await post(flag(), MEMBER);
    await post(flag(), OTHER);
    await post({ action: "unflag", tipId: "t" }, MEMBER);
    expect(tip("t")).toMatchObject({ status: "recheck", nextText: "작업기 문장" });
    await post({ action: "unflag", tipId: "t" }, OTHER);
    expect(tip("t")).toMatchObject({ status: "ok", nextText: "작업기 문장" });
  });

  it.each(["apply", "drop"])("관리자가 %s 로 정한 뒤에는 되돌릴 수 없다", async (action) => {
    const { post, tip } = setup({ tips: [tipRecord({ id: "t" })] });
    await post(flag(), MEMBER);
    expect((await post(manage(action, "tip", "t", 2))).status).toBe(200);
    expect(tip("t")).toMatchObject({ status: "ok", flags: [] });
    expect((await post({ action: "unflag", tipId: "t" }, MEMBER)).status).toBe(409);
  });
});

describe("7. 반영·버림·되돌리기", () => {
  const five = ["a", "b", "c", "d", "e"].map((id) => tipRecord({ id }));
  const proposed = (id: string) => tipRecord({ id, status: "proposed", text: `새 요령 ${id}` });

  it("새 요령을 반영하면 확인됨이 되고 확인자와 감사 기록이 남는다", async () => {
    const { post, tip } = setup({ tips: [proposed("n")] });
    const reply = await post(manage("apply", "tip", "n", 1, { text: "  고친   문장 " }));
    expect(reply).toMatchObject({ status: 200, body: { success: true, data: { kind: "tip", id: "n", version: 2 } } });
    expect(reply.audit).toEqual({ action: "apply", target: "tip", id: "n", bucketKey: "p1" });
    expect(tip("n")).toMatchObject({ text: "고친 문장", status: "ok", confirmedById: "erp:1", confirmedByName: "관리자A", confirmedAt: NOW });
  });

  it("여섯째 줄은 409", async () => {
    const { post, state } = setup({ tips: [...structuredClone(five), proposed("n")] });
    const reply = await post(manage("apply", "tip", "n", 1));
    expect(reply.status).toBe(409);
    expect(reply.body.error?.message).toBe(
      "요령이 다섯 줄로 찼습니다. 바꿀 요령에서 「이 요령 안 맞아요」를 누르고 문장을 고쳐 반영해 주세요.",
    );
    expect(visible(state.tips)).toBe(5);
    expect(reply.audit).toBeUndefined();
  });

  it("다섯 줄이어도 있는 줄을 고치는 것은 된다", async () => {
    const tips = structuredClone(five);
    tips[0].nextText = "바꿀 문장";
    const { post, tip } = setup({ tips });
    expect((await post(manage("apply", "tip", "a", 1))).status).toBe(200);
    expect(tip("a").text).toBe("바꿀 문장");
  });

  it("둘이 같은 때 눌러도 여섯 줄이 되지 않는다", async () => {
    const { post, state, calls } = setup({ tips: [...structuredClone(five.slice(0, 4)), proposed("n"), proposed("m")] });
    const replies = await Promise.all([post(manage("apply", "tip", "n", 1)), post(manage("apply", "tip", "m", 1))]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(visible(state.tips)).toBe(5);
    expect(calls).toContain("$transaction:Serializable");
  });

  it("DB 가 거래 충돌(P2034)을 내면 409", async () => {
    const { db, post } = setup({ tips: [proposed("n")] });
    db.$transaction = () => Promise.reject(Object.assign(new Error("write conflict"), { code: "P2034" }));
    const reply = await post(manage("apply", "tip", "n", 1));
    expect(reply.status).toBe(409);
    expect(reply.body.error?.code).toBe("CONFLICT");
  });

  it.each([
    ["010-9999-8888 로 전화한다", "전화번호"],
    ["가나다식품 자료부터 받는다", "상호나 사람 이름"],
    ["3,000만원부터 본다", "금액"],
  ])("반영 전에 가림 검사: %s", async (text, label) => {
    const namesOf = vi.fn(async () => ["(주)가나다식품"]);
    const { post, tip } = setup({ tips: [proposed("n")], cases: [caseRecord({ id: "c1" })] }, { namesOf });
    const reply = await post(manage("apply", "tip", "n", 1, { text }));
    expect(reply.status).toBe(400);
    expect(reply.body.error?.code).toBe("PRIVATE_TEXT");
    expect(reply.body.error?.message).toContain(`요령 문장에 ${label}`);
    expect(reply.body.error?.message).toContain("빼고 다시 눌러 주세요.");
    expect(JSON.stringify(reply.body)).not.toMatch(/9999|가나다|3,000/);
    expect(namesOf).toHaveBeenCalledWith(["b:c1"]);
    expect(tip("n").status).toBe("proposed");
  });

  it.each([
    [{ text: "" }, "비어 있습니다"],
    [{ text: "가".repeat(81) }, "80자"],
    [{ text: 3 }, "다시"],
  ])("문장 입력 검사 %#", async (more, message) => {
    const { post } = setup({ tips: [proposed("n")] });
    const reply = await post(manage("apply", "tip", "n", 1, more));
    expect(reply.status).toBe(400);
    expect(reply.body.error?.message).toContain(message);
  });

  it("새 요령 제안을 버리면 내리고, 고칠 제안을 버리면 지금 문장이 확인됨으로 남는다", async () => {
    const flags = [{ key: "erp:10", name: "담당자", at: "2026-12-01T00:00:00.000Z" }];
    const { post, tip } = setup({
      tips: [proposed("n"), tipRecord({ id: "t", status: "recheck", text: "지금", nextText: "바꿀", flags, flaggedAt: NOW })],
    });
    await post(manage("drop", "tip", "n", 1));
    await post(manage("drop", "tip", "t", 1));
    expect(tip("n")).toMatchObject({ retiredAt: NOW, confirmedById: "erp:1" });
    expect(tip("t")).toMatchObject({ status: "ok", text: "지금", nextText: null, flags: [], confirmedAt: NOW });
  });

  it("되돌리기는 누른 본인만, 그 뒤로 안 바뀌었을 때만", async () => {
    const flags = [{ key: "erp:10", name: "담당자", at: "2026-12-01T00:00:00.000Z" }];
    const before = tipRecord({ id: "t", status: "recheck", text: "지금", nextText: "바꿀", flags, flaggedAt: NOW, proposedAt: NOW });
    const { post, tip } = setup({ tips: [structuredClone(before)] });
    await post(manage("apply", "tip", "t", 1));

    const other = await post(manage("undo", "tip", "t", 2), { ...MANAGER, key: "erp:2" });
    expect(other.status).toBe(409);
    expect(other.body.error?.message).toBe("그사이 다른 사람이 고쳤습니다. 새로 고친 뒤 다시 봐 주세요.");
    expect((await post(manage("undo", "tip", "t", 1))).status).toBe(409);

    const reply = await post(manage("undo", "tip", "t", 2));
    expect(reply).toMatchObject({ status: 200, audit: { action: "undo", target: "tip", id: "t" } });
    expect(tip("t")).toMatchObject({
      text: "지금",
      status: "recheck",
      nextText: "바꿀",
      flags,
      flaggedAt: NOW,
      confirmedByName: "관리자A",
      confirmedAt: before.confirmedAt,
      version: 3,
    });
    expect((await post(manage("undo", "tip", "t", 3))).status).toBe(409);
  });

  it("누가 「안 맞아요」를 누른 뒤에는 되돌릴 수 없다", async () => {
    const { post, tip } = setup({ tips: [proposed("n")] });
    await post(manage("apply", "tip", "n", 1));
    await post({ action: "flag", tipId: "n", version: 2 }, MEMBER);
    expect((await post(manage("undo", "tip", "n", 3))).status).toBe(409);
    expect(tip("n").status).toBe("recheck");
  });

  it("이미 정해진 제안을 다시 누르면 409", async () => {
    const { post } = setup({ tips: [tipRecord({ id: "t" })] });
    expect((await post(manage("apply", "tip", "t", 1))).status).toBe(409);
    expect((await post(manage("drop", "tip", "t", 1))).status).toBe(409);
  });

  it.each(["apply", "drop", "undo"])("관리자가 아니면 %s 는 403 이고 아무것도 읽지 않는다", async (action) => {
    const { post, calls } = setup({ tips: [proposed("n")] });
    for (const viewer of [MEMBER, ILLUA]) {
      const reply = await post(manage(action, "tip", "n", 1), viewer);
      expect(reply.status).toBe(403);
      expect(reply.body.error?.code).toBe("FORBIDDEN");
    }
    expect((await post(manage(action, "tip", "없는 줄", 1), MEMBER)).status).toBe(403);
    expect(calls).toEqual([]);
  });
});

describe("7. 사례 제안", () => {
  const waiting = () =>
    caseRecord({
      id: "c1",
      shareStatus: "draft",
      shared: null,
      confirmedById: null,
      confirmedByName: "",
      confirmedAt: null,
      reviewedAt: new Date("2026-12-20T00:00:00Z"),
      draft: { blocker: "작업기 막힘", solution: "작업기 풀이" },
      draftedAt: new Date("2026-12-20T01:00:00Z"),
      sourceChangedAt: new Date("2026-12-21T00:00:00Z"),
    });

  it("반영하면 모두에게 보이고, 고쳐 냈으면 editedAt 이 남는다", async () => {
    const { post, row, deps } = setup({ cases: [waiting()] });
    const reply = await post(manage("apply", "case", "c1", 1, { solution: "고친 풀이" }));
    expect(reply).toMatchObject({ status: 200, audit: { action: "apply", target: "case", id: "c1", bucketKey: "p1" } });
    expect(row("c1")).toMatchObject({
      shared: { blocker: "작업기 막힘", solution: "고친 풀이" },
      shareStatus: "shared",
      confirmedByName: "관리자A",
      confirmedAt: NOW,
      editedAt: NOW,
      sourceChangedAt: null,
      version: 2,
    });
    const seen = await handleKnowhowGet(new URLSearchParams({ bucket: "p1" }), MEMBER, deps);
    expect(seen.body).toMatchObject({ data: { cases: [{ id: "c1", solution: "고친 풀이" }] } });
  });

  it("그대로 내면 editedAt 을 적지 않는다", async () => {
    const { post, row } = setup({ cases: [waiting()] });
    await post(manage("apply", "case", "c1", 1));
    expect(row("c1").editedAt).toBeNull();
  });

  it("빈 칸·가릴 글은 저장하지 않는다", async () => {
    const { post, row } = setup({ cases: [waiting()] });
    const empty = await post(manage("apply", "case", "c1", 1, { blocker: " " }));
    expect(empty.body.error?.message).toContain("「막힌 점」");
    const phone = await post(manage("apply", "case", "c1", 1, { solution: "010-1234-5678 로 연락" }));
    expect(phone.body.error).toEqual({ code: "PRIVATE_TEXT", message: "푼 방법에 전화번호가 있습니다. 빼고 다시 눌러 주세요." });
    expect(row("c1").shareStatus).toBe("draft");
  });

  it("버리면 dropped 가 되고, 되돌리면 앞 값으로 돌아온다", async () => {
    const before = waiting();
    const { post, row } = setup({ cases: [structuredClone(before)] });
    expect((await post(manage("drop", "case", "c1", 1))).status).toBe(200);
    expect(row("c1")).toMatchObject({ shareStatus: "dropped", sourceChangedAt: null, confirmedById: "erp:1" });
    expect((await post(manage("undo", "case", "c1", 2))).status).toBe(200);
    expect(row("c1")).toMatchObject({
      shareStatus: "draft",
      shared: {},
      sourceChangedAt: before.sourceChangedAt,
      confirmedById: null,
      confirmedByName: "",
      confirmedAt: null,
      version: 3,
    });
  });

  it("제안이 아닌 줄·판 번호가 다른 줄은 409", async () => {
    const { post } = setup({ cases: [caseRecord({ id: "done" }), waiting()] });
    expect((await post(manage("apply", "case", "done", 1))).status).toBe(409);
    expect((await post(manage("apply", "case", "c1", 9))).status).toBe(409);
    expect((await post(manage("apply", "case", "none", 1))).status).toBe(404);
  });

  it("저장이 던지면 500 이고 원래 오류 글은 나가지 않는다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, post } = setup({ cases: [waiting()] });
    db.consultingPolicyCase.updateMany = () => Promise.reject(new Error("비밀 b:c1"));
    const reply = await post(manage("drop", "case", "c1", 1));
    expect(reply.status).toBe(500);
    expect(JSON.stringify(reply.body)).not.toContain("비밀");
    expect(log.mock.calls).toEqual([["[정책 노하우] 저장 실패", "Error"]]);
  });
});

describe("8. 쓰임 기록", () => {
  const seen = { action: "seen", bucket: "p1" };

  it("한 사람·같은 것은 하루(한국 날짜) 한 줄", async () => {
    let now = new Date("2026-12-25T14:59:00Z");
    const { post, state } = setup({}, { now: () => now });
    await post(seen, MEMBER);
    await post(seen, MEMBER);
    await post(seen, OTHER);
    expect(state.uses).toHaveLength(2);
    now = new Date("2026-12-25T15:00:00Z");
    const reply = await post(seen, MEMBER);
    expect(reply.body).toEqual({ success: true, data: { recorded: true } });
    expect(state.uses.map((u) => u.dayKey)).toEqual(["2026-12-25", "2026-12-25", "2026-12-26"]);
    expect(state.uses[0]).toEqual({
      kind: "seen",
      app: "erp",
      viewerKey: "erp:10",
      viewerName: "담당자",
      bucketKey: "p1",
      customerKey: "",
      caseId: "",
      tipId: "",
      stage: "",
      dayKey: "2026-12-25",
    });
  });

  it("고객이 있으면 권한을 먼저 본다", async () => {
    const { post, calls, state } = setup();
    const denied = await post({ ...seen, customer: "b:2222222222" }, MEMBER);
    expect(denied.status).toBe(404);
    expect(calls).toEqual([]);
    await post({ ...seen, customer: CUSTOMER.customerKey, stage: "applied" }, MEMBER);
    expect(state.uses[0]).toMatchObject({ customerKey: CUSTOMER.customerKey, stage: "applied" });
  });

  it("「가져오기」는 실제로 보이는 글만 남긴다", async () => {
    const { post, state } = setup({
      cases: [caseRecord({ id: "c1" }), caseRecord({ id: "c2", hiddenAt: NOW }), caseRecord({ id: "c3", shareStatus: "draft" })],
      tips: [tipRecord({ id: "t1" }), tipRecord({ id: "t2", status: "proposed" }), tipRecord({ id: "t3", bucketKey: "p2" })],
    });
    const taken = (more: object) => post({ action: "taken", bucket: "p1", ...more }, MEMBER);
    expect((await taken({ caseId: "c1" })).status).toBe(200);
    expect((await taken({ tipId: "t1" })).status).toBe(200);
    for (const bad of [{ caseId: "c2" }, { caseId: "c3" }, { caseId: "none" }, { tipId: "t2" }, { tipId: "t3" }]) {
      expect((await taken(bad)).status).toBe(404);
    }
    expect((await taken({})).status).toBe(400);
    expect(state.uses).toHaveLength(2);
  });

  it.each(["seen", "opened", "help", "taken"])("%s 저장이 실패해도 200 이고 recorded:false", async (action) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, post } = setup({ cases: [caseRecord({ id: "c1" })] });
    db.consultingKnowhowUse.createMany = () => Promise.reject(new Error("b:1111111111"));
    const reply = await post({ action, bucket: "p1", caseId: "c1" }, MEMBER);
    expect(reply).toMatchObject({ status: 200, body: { success: true, data: { recorded: false } } });
    expect(log.mock.calls).toEqual([["[정책 노하우] 쓰임 기록 실패", "Error"]]);
  });

  it.each([
    null,
    "seen",
    {},
    { action: "erase" },
    { action: "seen" },
    { action: "seen", bucket: "p1", customer: "아무개" },
    { action: "opened", bucket: "p1", caseId: "가나다식품 010" },
    { action: "flag", tipId: "t" },
    { action: "flag", version: 1 },
    { action: "unflag" },
    { action: "apply", id: "t", version: 1 },
    { action: "apply", kind: "tip", id: "t" },
  ])("틀린 요청은 400 %o", async (body) => {
    const { post, calls } = setup();
    const reply = await post(body);
    expect(reply.status).toBe(400);
    expect(reply.body.error?.code).toBe("VALIDATION");
    expect(calls).toEqual([]);
  });
});

describe("9. 판정 점검 — 받아들임 · 넘김 · 되돌리기", () => {
  const fitSetup = (tables: Partial<FakeTables> = {}) => setup({ cases: unmetRecords(5), ...tables }, { failureLabelOf });
  const fit = (action: string, version: unknown, more: object = {}) => ({
    action,
    kind: "fit",
    id: "missing",
    bucket: "p1",
    version,
    ...more,
  });
  const OTHER_MANAGER: KnowhowViewer = { ...MANAGER, key: "erp:2", name: "관리자B" };
  const storedFit = (over: Partial<FakeTables["fits"][number]> = {}): FakeTables["fits"][number] => ({
    id: "old",
    bucketKey: "p1",
    ruleKey: "missing",
    status: "open",
    evidence: {},
    decidedById: null,
    decidedByName: "",
    decidedAt: null,
    version: 3,
    ...over,
  });
  const shown = async (deps: KnowhowDeps) => {
    const reply = await handleKnowhowGet(new URLSearchParams({ bucket: "p1" }), MANAGER, deps);
    const { data } = reply.body as { data: { proposals: { kind: string; count?: number; version: number }[] } };
    return data.proposals.filter((one) => one.kind === "fit");
  };
  const added = (n: number, from: number) =>
    unmetRecords(n).map((row, i) => ({ ...row, id: `add-${from + i}`, customerKey: `b:add-${from + i}` }));

  it.each(["apply", "drop", "undo"])("관리자가 아니면 %s 는 403 이고 아무것도 읽지 않는다", async (action) => {
    const { post, calls, state } = fitSetup();
    for (const viewer of [MEMBER, ILLUA]) {
      expect((await post(fit(action, 0), viewer)).status).toBe(403);
      expect((await post(fit(action, -1, { id: "" }), viewer)).status).toBe(403);
    }
    expect(calls).toEqual([]);
    expect(state.fits).toEqual([]);
  });

  it("받아들이면 새 줄을 만들고 정할 때 본 것과 되돌리기 재료를 적는다 — 화면이 보낸 숫자는 읽지 않는다", async () => {
    const { post, state } = fitSetup();
    const reply = await post(fit("apply", 0, { count: 99, total: 99 }));
    expect(reply.status).toBe(200);
    expect(reply.body.data).toEqual({ kind: "fit", id: "missing", version: 1 });
    expect(reply.audit).toEqual({ action: "apply", target: "fit", id: "fit-1", bucketKey: "p1" });
    expect(state.fits).toEqual([
      {
        id: "fit-1",
        bucketKey: "p1",
        ruleKey: "missing",
        status: "accepted",
        evidence: {
          rule: "missing",
          total: 5,
          count: 5,
          details: [{ label: "매출 조건", count: 3 }],
          unknown: 2,
          item: "",
          undo: {
            by: "erp:1",
            at: NOW.toISOString(),
            version: 1,
            prev: { status: "open", evidence: {}, decidedById: null, decidedByName: "", decidedAt: null },
          },
        },
        decidedById: "erp:1",
        decidedByName: "관리자A",
        decidedAt: NOW,
        version: 1,
      },
    ]);
  });

  it("넘기면 dismissed", async () => {
    const { post, state } = fitSetup();
    expect((await post(fit("drop", 0))).audit).toMatchObject({ action: "drop", target: "fit" });
    expect(state.fits[0].status).toBe("dismissed");
  });

  it("둘이 같은 때 누르면 하나만 받고 다른 하나는 409", async () => {
    const { post, state, calls } = fitSetup();
    const replies = await Promise.all([post(fit("apply", 0)), post(fit("drop", 0), OTHER_MANAGER)]);
    expect(calls.filter((call) => call === "fit.create")).toHaveLength(2);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect(state.fits).toHaveLength(1);
  });

  it("새 줄 저장이 다른 까닭으로 실패하면 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { post, db } = fitSetup();
    db.consultingPolicyFitCheck!.create = () => Promise.reject(new Error("끊김"));
    expect((await post(fit("apply", 0))).status).toBe(500);
  });

  it("줄이 없으면 판 번호 0 만, 있으면 같은 판 번호만 받는다", async () => {
    expect((await fitSetup().post(fit("apply", 1))).status).toBe(409);
    const { post, state } = fitSetup({ fits: [storedFit()] });
    expect((await post(fit("apply", 0))).status).toBe(409);
    expect((await post(fit("apply", 2))).status).toBe(409);
    const reply = await post(fit("apply", 3));
    expect(reply.body.data).toEqual({ kind: "fit", id: "missing", version: 4 });
    expect(reply.audit).toMatchObject({ id: "old" });
    expect(state.fits[0]).toMatchObject({ status: "accepted", version: 4 });
  });

  it("저장하는 사이 줄이 바뀌면 409", async () => {
    const { post, db } = fitSetup({ fits: [storedFit()] });
    db.consultingPolicyFitCheck!.updateMany = async () => ({ count: 0 });
    expect((await post(fit("apply", 3))).status).toBe(409);
  });

  it("저장된 줄은 한 번만 읽는다 — 두 번 읽으면 그 사이 바뀐 줄의 판 번호로 앞 내용을 덮는다", async () => {
    const { post, db, calls, state } = fitSetup({ fits: [storedFit()] });
    // 처음 읽은 바로 뒤에 다른 사람이 정했다.
    const read = db.consultingPolicyFitCheck!.findFirst;
    db.consultingPolicyFitCheck!.findFirst = async (args) => {
      const row = structuredClone(await read(args));
      Object.assign(state.fits[0], { status: "open", decidedByName: "관리자B", version: 4 });
      return row;
    };
    expect((await post(fit("apply", 4))).status).toBe(409);
    expect((await post(fit("apply", 3))).status).toBe(409);
    expect(calls.filter((call) => call === "fit.findMany")).toEqual([]);
    expect(state.fits[0]).toMatchObject({ status: "open", evidence: {}, version: 4 });
  });

  it("그사이 근거가 사라졌으면 409 이고 아무것도 적지 않는다", async () => {
    const { post, state } = fitSetup({ cases: unmetRecords(4) });
    expect((await post(fit("apply", 0))).status).toBe(409);
    expect((await fitSetup().post(fit("drop", 0, { id: "heavy:field:cert" }))).status).toBe(409);
    expect(state.fits).toEqual([]);
  });

  it("숫자를 못 보는 관리자에게는 나오지 않은 제안이라 409", async () => {
    const { post, state } = fitSetup();
    expect((await post(fit("apply", 0), { ...MANAGER, showCounts: false })).status).toBe(409);
    expect(state.fits).toEqual([]);
  });

  it("되돌리기는 누른 본인만, 판 번호가 맞을 때만 — 되돌리면 다시 나온다", async () => {
    const { post, state, deps } = fitSetup();
    await post(fit("apply", 0));
    expect((await post(fit("undo", 1), OTHER_MANAGER)).status).toBe(409);
    expect((await post(fit("undo", 0))).status).toBe(409);
    expect(await shown(deps)).toEqual([]);

    const reply = await post(fit("undo", 1));
    expect(reply.body.data).toEqual({ kind: "fit", id: "missing", version: 2 });
    expect(reply.audit).toEqual({ action: "undo", target: "fit", id: "fit-1", bucketKey: "p1" });
    expect(state.fits[0]).toMatchObject({ status: "open", evidence: {}, decidedById: null, decidedByName: "", decidedAt: null });
    expect((await post(fit("undo", 2))).status).toBe(409);

    expect(await shown(deps)).toMatchObject([{ version: 2 }]);
    expect((await post(fit("drop", 2))).body.data).toMatchObject({ version: 3 });
  });

  it("되돌리면 앞서 정한 것으로 돌아간다", async () => {
    const before = storedFit({
      status: "accepted",
      evidence: { rule: "missing", total: 1, count: 0 },
      decidedById: "erp:2",
      decidedByName: "관리자B",
      decidedAt: new Date("2026-12-01T00:00:00Z"),
    });
    const { post, state } = fitSetup({ fits: [before] });
    await post(fit("drop", 3));
    expect(state.fits[0]).toMatchObject({ status: "dismissed", decidedById: "erp:1" });
    await post(fit("undo", 4));
    expect(state.fits[0]).toEqual({ ...before, version: 5 });
  });

  it("받아들인 뒤 4건 늘면 안 나오고 5건 늘면 다시 나온다", async () => {
    const { post, deps, state } = fitSetup();
    await post(fit("apply", 0));
    state.cases.push(...added(4, 0));
    expect(await shown(deps)).toEqual([]);
    expect((await post(fit("apply", 1))).status).toBe(409);
    state.cases.push(...added(1, 4));
    expect(await shown(deps)).toMatchObject([{ count: 10, version: 1 }]);
    expect((await post(fit("drop", 1))).body.data).toMatchObject({ version: 2 });
  });

  it.each([
    "x",
    null,
    [],
    {},
    { undo: "x" },
    { undo: { by: "erp:1", version: 1 } },
    { undo: { by: "erp:1", version: 1, prev: {} } },
  ])("저장된 모양이 엉뚱하면 던지지 않고, 되돌릴 것도 다시 낼 것도 없다 %o", async (evidence) => {
    const { post, deps } = fitSetup({ fits: [storedFit({ status: "accepted", evidence, version: 1 })] });
    expect((await post(fit("undo", 1))).status).toBe(409);
    expect((await post(fit("apply", 1))).status).toBe(409);
    expect(await shown(deps)).toEqual([]);
  });

  it("되돌릴 줄이 없으면 404", async () => {
    expect((await fitSetup().post(fit("undo", 0))).status).toBe(404);
  });

  it.each([
    { id: "" },
    { id: 1 },
    { id: undefined },
    { bucket: "" },
    { bucket: "x".repeat(301) },
    { bucket: undefined },
    { version: -1 },
    { version: 1.5 },
    { version: "0" },
    { version: undefined },
  ])("몸통이 틀리면 400 이고 아무것도 읽지 않는다 %o", async (wrong) => {
    const { post, calls } = fitSetup();
    for (const action of ["apply", "undo"]) {
      const reply = await post({ ...fit(action, 0), ...wrong });
      expect(reply.status).toBe(400);
      expect(reply.body.error?.code).toBe("VALIDATION");
    }
    expect(calls).toEqual([]);
  });

  it("이름 함수나 저장 표가 없는 앱은 400", async () => {
    expect((await setup({ cases: unmetRecords(5) }).post(fit("apply", 0))).status).toBe(400);
    const { post, db } = fitSetup();
    delete db.consultingPolicyFitCheck;
    expect((await post(fit("apply", 0))).status).toBe(400);
  });

  it("감사 기록의 id 는 저장된 줄의 id 다 — 열쇠에 든 한국어가 실리지 않는다", async () => {
    const cases = Array.from({ length: 5 }, (_, i) => caseRecord({ id: `h${i}`, checkKeys: ["check:수출 실적"] }));
    const { post } = fitSetup({ cases });
    const reply = await post(fit("apply", 0, { id: "heavy:check:수출 실적" }));
    expect(reply.body.data).toEqual({ kind: "fit", id: "heavy:check:수출 실적", version: 1 });
    expect(reply.audit).toEqual({ action: "apply", target: "fit", id: "fit-1", bucketKey: "p1" });
    expect(JSON.stringify(reply.audit)).not.toMatch(/[가-힣]|b:/);
  });

  it("요령 · 사례의 판 번호 규칙은 그대로 1 이상", async () => {
    const { post, calls } = fitSetup();
    for (const kind of ["tip", "case"]) expect((await post(manage("apply", kind, "t", 0))).status).toBe(400);
    expect(calls).toEqual([]);
  });
});
