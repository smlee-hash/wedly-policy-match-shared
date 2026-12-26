// 조각들이 함께 쓰는 읽기 · 저장 · 되돌리기 · 파란 단추. 서버는 흉내 낸다.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

import type { JourneyView } from "../../serve/policy-journey/read";
import { jsonResponse, mountTree } from "../policy-deadline/test-kit";
import type { SlotProps, WorkMain, WorkSaved, WorkToast } from "../policy-work/screen-types";
import { LATEST } from "../policy-work/work-drafts";
import { journeyView, slotOf, URLS, viewRow } from "./case.fixture";
import type { SlotAction } from "./journey-api";
import type { CaseCtx } from "./types";
import { draftKeyOf, returnKeyOf, useCase, useMain, useReturned, useStageDraft } from "./use-case";

afterEach(() => vi.unstubAllGlobals());

const GO: SlotAction = { action: "reopen" };
const DONE = { text: "「신청」 저장했어요", leaves: true };
const NO: SlotAction = { action: "dismiss-suggestion", key: "outcome:o1" };
const CLOSED = { text: "「확인 물음」 닫았어요", from: "band" as const };
const ok = (data: unknown) => jsonResponse({ success: true, data });
const refused = (status: number, message: string) => jsonResponse({ success: false, error: { code: "X", message } }, status);

/** 읽기는 `view`, 저장은 `answers` 를 차례로 준다. */
function server(view: () => Response | Promise<Response>, answers: (Response | Promise<Response>)[] = []) {
  const reads: string[] = [];
  const saves: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") {
      reads.push(String(url));
      return view();
    }
    saves.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return answers.shift() ?? ok({ version: 2, eventIds: ["e1"] });
  });
  return { reads, saves };
}

const blank = () => "";
const rowAt = (version: number): JourneyView => journeyView(viewRow({ version }));

async function open(over: Partial<SlotProps> = {}, item: Partial<SlotProps["item"]> = {}) {
  const saved: WorkSaved[] = [];
  const notices: WorkToast[] = [];
  const reloaded = vi.fn(async () => {});
  let slot = slotOf({ version: 1, ...item }, { onSaved: (one) => saved.push(one), onNotice: (one) => notices.push(one), onReload: reloaded, ...over });
  let ctx!: CaseCtx;
  const Probe = ({ slot: now }: { slot: SlotProps }) => {
    ctx = useCase(now, URLS);
    return null;
  };
  const root = mountTree(<Probe slot={slot} />);
  await root.settle();
  return {
    root,
    saved,
    notices,
    reloaded,
    slot,
    now: () => ctx,
    /** 목록이 새 판을 가져왔다. */
    listAt: async (version: number, attempt = slot.item.attempt) => {
      slot = { ...slot, item: { ...slot.item, version, attempt } };
      root.update(<Probe slot={slot} />);
      await root.settle();
    },
  };
}

describe("한 건 읽기", () => {
  it("띠 · 인용 줄 · 단계가 한꺼번에 그려져도 한 번만 읽는다", async () => {
    const { reads } = server(() => ok(rowAt(1)));
    const slot = slotOf();
    const Probe = () => {
      useCase(slot, URLS);
      return null;
    };
    const root = mountTree([<Probe key="1" />, <Probe key="2" />, <Probe key="3" />]);
    await root.settle();
    expect(reads).toHaveLength(1);
  });

  it.each([403, 404])("볼 수 없는 고객사(%i)는 못 읽은 것과 가른다", async (status) => {
    server(() => refused(status, "없음"));
    const { now } = await open();
    expect(now().read).toMatchObject({ status: "denied", view: null, row: null });
  });

  it("처음부터 못 읽으면 못 읽었다고 하고, 다시 불러오면 채워진다", async () => {
    let up = false;
    const { reads } = server(() => (up ? ok(rowAt(1)) : refused(500, "잠시 뒤")));
    const { root, now } = await open();
    expect(now().read).toMatchObject({ status: "error", view: null, behind: false });
    up = true;
    await root.act(() => now().read.reload());
    expect(now().read.status).toBe("ready");
    expect(now().read.row?.version).toBe(1);
    expect(reads).toHaveLength(2);
  });

  it("다시 읽다 실패하면 보이던 내용을 둔다. 권한이 거둬졌으면 거둔다", async () => {
    let next: () => Response = () => ok(rowAt(1));
    server(() => next());
    const { root, now, listAt } = await open();
    next = () => refused(500, "잠시 뒤");
    expect(now().read.behind).toBe(false);
    await listAt(2);
    expect(now().read.row?.version).toBe(1);
    // 보이는 것이 옛 내용임을 알려야 다시 불러오는 단추를 보인다.
    expect(now().read.behind).toBe(true);
    next = () => ok(rowAt(2));
    await root.act(() => now().read.reload());
    expect(now().read).toMatchObject({ behind: false, row: { version: 2 } });
    next = () => refused(403, "없음");
    await listAt(3);
    expect(now().read).toMatchObject({ status: "denied", view: null, behind: false });
  });
});

describe("읽는 중에 저장", () => {
  it("저장 전에 떠난 읽기가 늦게 와도 저장한 뒤의 내용을 보인다", async () => {
    const answers: ((response: Response) => void)[] = [];
    const { reads } = server(() => new Promise<Response>((resolve) => answers.push(resolve)));
    const { root, now, listAt } = await open();
    await root.act(() => now().saver.save(GO, DONE));
    await listAt(2);
    await root.act(() => answers[0]?.(ok(rowAt(1))));
    await root.act(() => answers[1]?.(ok(rowAt(2))));
    expect(now().read.row?.version).toBe(2);
    expect(now().saver.left).toBe(false);
    expect(reads).toHaveLength(2);
  });

  it("새로 읽어도 목록보다 옛 판이면 되풀이해 읽지 않는다", async () => {
    const { reads } = server(() => ok(rowAt(1)));
    const { now } = await open({}, { version: 3 });
    expect(now().read.row?.version).toBe(1);
    expect(reads).toHaveLength(2);
  });
});

describe("저장", () => {
  it("이 건과 판 번호를 함께 보내고, 적던 글을 비우고, 고객사 이름이 든 알림을 띄운다", async () => {
    const { saves } = server(() => ok(rowAt(1)));
    const { root, now, slot, saved } = await open();
    const draftKey = draftKeyOf(slot.item, 4);
    slot.drafts.set(draftKey, { receiptNo: "A-1" });
    await root.act(() => now().saver.save(GO, { ...DONE, draftKey }));
    expect(saves).toEqual([{ customerKey: "c1", bucketKey: "b1", version: 1, action: "reopen" }]);
    expect(slot.drafts.get(draftKey)).toBeUndefined();
    expect(saved.map(({ text, undone }) => ({ text, undone }))).toEqual([{ text: "한빛테크 「신청」 저장했어요", undone: undefined }]);
    expect(saved[0]?.undo).toBeTypeOf("function");
  });

  it("저장하는 동안 또 눌러도 한 번만 보낸다", async () => {
    let answer!: (response: Response) => void;
    const { saves } = server(() => ok(rowAt(1)), [new Promise<Response>((done) => (answer = done))]);
    const { root, now } = await open();
    const first = now().saver.save(GO, DONE);
    const second = now().saver.save(GO, DONE);
    await root.settle();
    expect(now().saver.busy).toBe(true);
    answer(ok({ version: 2, eventIds: ["e1"] }));
    await root.settle();
    expect([await first, await second]).toEqual([true, false]);
    expect(saves).toHaveLength(1);
    expect(now().saver.busy).toBe(false);
  });

  it("목록이 아직 옛 판이어도 이어서 누른 저장은 받은 판 번호로 간다", async () => {
    const { saves } = server(() => ok(rowAt(2)), [ok({ version: 2, eventIds: ["e1"] }), ok({ version: 3, eventIds: ["e2"] })]);
    const { root, now } = await open();
    await root.act(() => now().saver.save(GO, DONE));
    await root.act(() => now().saver.save(GO, DONE));
    expect(saves.map((one) => one.version)).toEqual([1, 2]);
  });

  it("파일을 먼저 올려야 하는 저장이 올리다 실패하면 저장을 보내지 않는다", async () => {
    const { saves } = server(() => ok(rowAt(1)));
    const { root, now, saved } = await open();
    await root.act(() => now().saver.save(() => Promise.reject(new Error("끊김")), DONE));
    expect(saves).toEqual([]);
    expect(saved).toEqual([]);
    expect(now().saver.problem).toMatchObject({ text: "저장하지 못했습니다. 적은 내용은 그대로 있습니다.", from: "form", stale: false });
  });

  it("다른 사람이 먼저 저장했으면 다시 저장 대신 지금 내용을 보게 하고, 적던 글은 둔다", async () => {
    const { reads } = server(() => ok(rowAt(1)), [refused(409, "다른 사람이 먼저 저장했습니다.")]);
    const { root, now, slot, reloaded } = await open();
    const draftKey = draftKeyOf(slot.item, 4);
    slot.drafts.set(draftKey, "적던 글");
    await root.act(() => now().saver.save(GO, { ...DONE, draftKey, from: "band" }));
    expect(now().saver.problem).toEqual({ text: "다른 사람이 먼저 저장했습니다.", from: "band", stale: true, again: null });
    const before = reads.length;
    await root.act(() => now().saver.showNow());
    expect(now().saver.problem).toBe(null);
    expect(reads.length).toBe(before + 1);
    expect(reloaded).toHaveBeenCalledTimes(1);
    expect(slot.drafts.get(draftKey)).toBe("적던 글");
  });

  it("그 밖의 실패는 같은 것을 다시 저장한다", async () => {
    const { saves } = server(() => ok(rowAt(1)), [refused(500, "잠시 뒤에 다시 해 주세요."), ok({ version: 2, eventIds: ["e1"] })]);
    const { root, now } = await open();
    await root.act(() => now().saver.save(GO, DONE));
    expect(now().saver.problem?.text).toBe("잠시 뒤에 다시 해 주세요.");
    await root.act(() => now().saver.problem?.again?.());
    expect(saves).toHaveLength(2);
    expect(saves[1]).toEqual(saves[0]);
    expect(now().saver.problem).toBe(null);
  });

  it("끝난 줄로 바뀌는 저장은 목록과 이 건의 줄이 모두 새 판이 될 때까지 기다린다", async () => {
    let version = 1;
    server(() => ok(rowAt(version)));
    const { root, now, listAt } = await open();
    await root.act(() => now().saver.save(GO, DONE));
    expect(now().saver.left).toBe(true);
    await listAt(2);
    expect(now().saver.left).toBe(true);
    version = 2;
    await root.act(() => now().read.reload());
    expect(now().saver.left).toBe(false);
  });
});

describe("되돌리기", () => {
  async function savedOnce(answers: (Response | Promise<Response>)[] = []) {
    const sent = server(() => ok(rowAt(2)), [ok({ version: 2, eventIds: ["e1", "e2"] }), ...answers]);
    const page = await open();
    const draftKey = draftKeyOf(page.slot.item, 4);
    page.slot.drafts.set(draftKey, "적던 글");
    await page.root.act(() => page.now().saver.save(GO, { ...DONE, draftKey }));
    page.slot.drafts.set(LATEST, `case:${page.slot.item.id}`);
    await page.listAt(2);
    return { ...sent, ...page, draftKey };
  }

  it("저장한 판 번호와 첫 기록으로 보내고, 적던 글을 되살리고, 또 되돌리는 단추는 주지 않는다", async () => {
    const { root, now, saves, saved, slot, draftKey } = await savedOnce([ok({ version: 3, eventIds: ["e3"] })]);
    expect(now().saver.last).toMatchObject({ eventId: "e1", version: 2, stage: 4, from: "form" });
    await root.act(() => now().saver.undo());
    expect(saves[1]).toEqual({ customerKey: "c1", bucketKey: "b1", version: 2, action: "undo", eventId: "e1" });
    expect(slot.drafts.get(draftKey)).toBe("적던 글");
    expect(saved[1]).toEqual({ text: "한빛테크 되돌렸어요. 기록에는 「되돌림」으로 남습니다", undone: true });
    expect(now().saver.last).toBe(null);
  });

  it("그 뒤에 새로 적은 글은 덮지 않는다", async () => {
    const { root, now, slot, draftKey } = await savedOnce([ok({ version: 3 })]);
    slot.drafts.set(draftKey, "새로 적은 글");
    await root.act(() => now().saver.undo());
    expect(slot.drafts.get(draftKey)).toBe("새로 적은 글");
  });

  it("다른 건에서 더 나중에 저장했거나 이 건이 또 바뀌었으면 「되돌리기」가 없다", async () => {
    const { now, slot, listAt } = await savedOnce();
    slot.drafts.set(LATEST, "case:다른 건");
    await listAt(2);
    expect(now().saver.last).toBe(null);
    slot.drafts.set(LATEST, `top:${slot.item.id}`);
    await listAt(2);
    expect(now().saver.last).toMatchObject({ eventId: "e1" });
    await listAt(3);
    expect(now().saver.last).toBe(null);
  });

  it("못 되돌리면 저장한 자리에서 알리고 「되돌리기」를 남긴다", async () => {
    const { root, now } = await savedOnce([refused(500, "잠시 뒤에 다시 해 주세요.")]);
    await root.act(() => now().saver.undo());
    expect(now().saver.problem).toMatchObject({ text: "잠시 뒤에 다시 해 주세요.", from: "form", stale: false });
    expect(now().saver.last).toMatchObject({ eventId: "e1" });
  });

  it("다른 건으로 옮긴 뒤 알림에서 되돌리다 실패하면 알림으로 알린다", async () => {
    const { root, saved, notices } = await savedOnce([refused(409, "그 뒤에 바뀐 내용이 있어 되돌릴 수 없습니다.")]);
    root.unmount();
    saved[0]?.undo?.();
    await vi.waitFor(() => expect(notices).toEqual([{ text: "한빛테크 그 뒤에 바뀐 내용이 있어 되돌릴 수 없습니다.", tone: "error" }]));
  });

  it("되돌리면 그 단계의 적는 칸에 한 번만 초점을 준다", async () => {
    const { root, now, slot } = await savedOnce([ok({ version: 3, eventIds: ["e3"] })]);
    const focus = vi.fn();
    let place: { focus: () => void } | null = null;
    const Probe = () => {
      useReturned(slot, () => place);
      return null;
    };
    const form = mountTree(<Probe />);
    await form.settle();
    expect(slot.drafts.get(returnKeyOf(slot.item, 4))).toBeUndefined();
    await root.act(() => now().saver.undo());
    expect(slot.drafts.get(returnKeyOf(slot.item, 4))).toBe(true);
    // 받을 칸이 아직 없으면 생길 때까지 기다린다.
    form.update(<Probe />);
    await form.settle();
    expect(slot.drafts.get(returnKeyOf(slot.item, 4))).toBe(true);
    place = { focus };
    form.update(<Probe />);
    form.update(<Probe />);
    await form.settle();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("다시 도전을 되돌리면 저장한 도전의 단계에 초점 표시를 남긴다", async () => {
    server(() => ok(rowAt(2)), [ok({ version: 2, eventIds: ["e1"] }), ok({ version: 3, eventIds: ["e2"] })]);
    const { root, now, slot, listAt } = await open({ stage: 6 });
    await root.act(() => now().saver.save({ action: "retry", reason: "다시 해 봄" }, { ...DONE, leaves: true }));
    slot.drafts.set(LATEST, `case:${slot.item.id}`);
    await listAt(2, slot.item.attempt + 1);
    await root.act(() => now().saver.undo());
    expect(slot.drafts.get(returnKeyOf(slot.item, 6))).toBe(true);
    expect(slot.drafts.get(returnKeyOf({ ...slot.item, attempt: slot.item.attempt + 1 }, 6))).toBeUndefined();
  });

  it("되돌릴 권한이 없으면 「되돌리기」가 없다", async () => {
    let view = rowAt(2);
    server(() => ok(view), [ok({ version: 2, eventIds: ["e1"] })]);
    const { root, now, slot, listAt } = await open();
    await root.act(() => now().saver.save({ action: "apply", uploadId: null, receiptNo: "A-1", appliedOn: "2026-12-24", kind: null }, DONE));
    slot.drafts.set(LATEST, `case:${slot.item.id}`);
    await listAt(2);
    expect(now().saver.last).toMatchObject({ eventId: "e1" });
    // 신청 · 결과는 성과까지 되돌리므로 성과를 적을 수 있어야 한다.
    view = journeyView(viewRow({ version: 2 }), { savesOutcome: false });
    await root.act(() => now().read.reload());
    expect(now().saver.last).toBe(null);
    view = journeyView(viewRow({ version: 2 }), { saves: false, savesOutcome: true });
    await root.act(() => now().read.reload());
    expect(now().saver.last).toBe(null);
  });

  it("기록에서 되돌린 저장도 되돌린 것으로 알리고 「되돌리기」를 남기지 않는다", async () => {
    server(() => ok(rowAt(1)), [ok({ version: 2, eventIds: ["e9"] })]);
    const { root, now, saved, slot, listAt } = await open();
    await root.act(() => now().saver.save({ action: "undo", eventId: "e5" }, { text: "「되돌리기」 저장했어요" }));
    slot.drafts.set(LATEST, `case:${slot.item.id}`);
    await listAt(2);
    expect(saved).toEqual([{ text: "한빛테크 「되돌리기」 저장했어요", undone: true }]);
    expect(now().saver.last).toBe(null);
  });
});

// 서버는 물음 닫기 · 기록 붙이기에 판을 올리지도, 단계 기록을 남기지도 않는다(`steps/side.ts`).
describe("이 단계를 끝내지 않는 저장", () => {
  const same = (version = 1) => ok({ version, eventIds: [] });

  it("물음을 닫으면 단계를 끝낸 것으로 알리지 않고, 같은 열쇠로 되살린다", async () => {
    const { saves } = server(() => ok(rowAt(1)), [same(), same()]);
    const { root, now, slot, saved, notices, reloaded } = await open();
    await root.act(() => now().saver.save(NO, CLOSED));
    expect(saved).toEqual([]);
    expect(notices).toEqual([{ text: "한빛테크 「확인 물음」 닫았어요", undo: expect.any(Function) }]);
    expect(reloaded).toHaveBeenCalledTimes(1);
    expect(slot.drafts.get(LATEST)).toBe(`top:${slot.item.id}`);
    expect(now().saver.last).toMatchObject({ body: NO, eventId: null });

    await root.act(() => now().saver.undo());
    expect(saves[1]).toEqual({ customerKey: "c1", bucketKey: "b1", version: 1, action: "dismiss-suggestion", key: "outcome:o1", off: true });
    // 기록에 남지 않는 되돌리기라 「되돌림」으로 남는다고 말하지 않는다.
    expect(notices[1]).toEqual({ text: "한빛테크 되돌렸어요" });
    expect(saved).toEqual([]);
    expect(now().saver.last).toBe(null);
  });

  it("1~3단계의 띠는 화면 틀이 새 판을 읽을 때까지 저장을 잠그므로 틀에 알린다", async () => {
    server(() => ok(rowAt(1)), [same()]);
    const { root, now, saved, notices } = await open({ stage: 3 });
    await root.act(() => now().saver.save(NO, CLOSED));
    expect(notices).toEqual([]);
    expect(saved).toEqual([{ text: "한빛테크 「확인 물음」 닫았어요", undo: expect.any(Function) }]);
  });

  it("신청 기록을 잇기만 한 저장도 파란 단추를 「다음 고객」으로 바꾸지 않는다", async () => {
    server(() => ok(rowAt(2)), [ok({ version: 2, eventIds: ["e1"] })]);
    const { root, now, saved, notices, listAt } = await open();
    await root.act(() => now().saver.save({ action: "link-outcome", outcomeId: "o1" }, { text: "「신청 기록 이음」 저장했어요" }));
    await listAt(2);
    expect(saved).toEqual([]);
    expect(notices.map((one) => one.text)).toEqual(["한빛테크 「신청 기록 이음」 저장했어요"]);
    expect(now().saver.last).toMatchObject({ eventId: "e1" });
  });

  it("기록을 붙여도 앞 저장의 「되돌리기」가 그대로 남는다", async () => {
    server(() => ok(rowAt(2)), [ok({ version: 2, eventIds: ["e1"] }), same(2)]);
    const { root, now, slot, saved, notices, reloaded, listAt } = await open();
    await root.act(() => now().saver.save(GO, DONE));
    slot.drafts.set(LATEST, `case:${slot.item.id}`);
    await listAt(2);
    await root.act(() => now().saver.save({ action: "link", sourceKind: "tiro", sourceId: "s1" }, { text: "붙였어요", from: "band" }));
    expect(saved).toHaveLength(1);
    expect(notices).toEqual([{ text: "한빛테크 붙였어요" }]);
    expect(reloaded).toHaveBeenCalledTimes(1);
    expect(slot.drafts.get(LATEST)).toBe(`case:${slot.item.id}`);
    expect(now().saver.last).toMatchObject({ body: GO, eventId: "e1" });
  });

  it("목록보다 새 판을 이미 읽었으면 그 판으로 보낸다", async () => {
    const { saves } = server(() => ok(rowAt(4)), [same(4)]);
    const { root, now } = await open();
    await root.act(() => now().saver.save(NO, CLOSED));
    expect(saves[0]?.version).toBe(4);
    expect(now().saver.last).toMatchObject({ body: NO, version: 4 });
  });
});

describe("저장한 다음 할 일", () => {
  it("성공했을 때만 하고, 「다시 저장」으로 성공해도 한다", async () => {
    server(() => ok(rowAt(1)), [refused(500, "잠시 뒤"), ok({ version: 2, eventIds: ["e1"] })]);
    const { root, now } = await open();
    const then = vi.fn();
    await root.act(() => now().saver.save(GO, { ...DONE, then }));
    expect(then).not.toHaveBeenCalled();
    await root.act(() => now().saver.problem?.again?.());
    expect(then).toHaveBeenCalledTimes(1);
  });

  it("되돌리기도 성공했을 때만 한다", async () => {
    server(() => ok(rowAt(2)), [ok({ version: 2, eventIds: ["e1"] }), refused(500, "잠시 뒤"), ok({ version: 3 })]);
    const { root, now, slot, listAt } = await open();
    await root.act(() => now().saver.save(GO, DONE));
    slot.drafts.set(LATEST, `case:${slot.item.id}`);
    await listAt(2);
    const then = vi.fn();
    await root.act(() => now().saver.undo(then));
    expect(then).not.toHaveBeenCalled();
    await root.act(() => now().saver.problem?.again?.());
    expect(then).toHaveBeenCalledTimes(1);
  });

  it("저장하는 사이 다른 건으로 옮겼으면 실패를 고객사 이름과 함께 알림으로 알린다", async () => {
    let answer!: (response: Response) => void;
    server(() => ok(rowAt(1)), [new Promise<Response>((done) => (answer = done))]);
    const { root, now, notices } = await open();
    const saving = now().saver.save(GO, DONE);
    root.unmount();
    answer(refused(500, "잠시 뒤에 다시 해 주세요."));
    expect(await saving).toBe(false);
    expect(notices).toEqual([{ text: "한빛테크 잠시 뒤에 다시 해 주세요.", tone: "error" }]);
  });
});

describe("적던 글", () => {
  it("도전마다 따로 둔다", () => {
    const { item } = slotOf();
    expect(draftKeyOf(item, 4)).toBe(`slot:${item.id}:1:4`);
    expect(draftKeyOf({ ...item, attempt: 2 }, 4)).not.toBe(draftKeyOf(item, 4));
  });

  it("고치면 옛 값을 다시 보내는 「다시 저장」을 거둔다. 겹친 저장의 안내는 둔다", async () => {
    server(() => ok(rowAt(1)), [refused(500, "잠시 뒤"), refused(409, "다른 사람이 먼저")]);
    const slot = slotOf({ version: 1 });
    let now!: { ctx: CaseCtx; draft: string; change: (next: string) => void };
    const Probe = () => {
      const ctx = useCase(slot, URLS);
      const [draft, change] = useStageDraft(ctx, 4, blank);
      now = { ctx, draft, change };
      return null;
    };
    const root = mountTree(<Probe />);
    await root.settle();
    await root.act(() => now.ctx.saver.save(GO, DONE));
    expect(now.ctx.saver.problem?.again).toBeTypeOf("function");
    await root.act(() => now.change("고친 글"));
    expect(now.draft).toBe("고친 글");
    expect(now.ctx.saver.problem).toBe(null);
    await root.act(() => now.ctx.saver.save(GO, DONE));
    await root.act(() => now.change("또 고친 글"));
    expect(now.ctx.saver.problem?.stale).toBe(true);
  });
});

describe("맨 아래 파란 단추", () => {
  type Up = (WorkMain & { onMissed?: () => void }) | null;
  function button(first: WorkMain | null) {
    const ups: Up[] = [];
    const onMain = (up: WorkMain | null) => void ups.push(up);
    const missed: string[] = [];
    const Probe = ({ main }: { main: WorkMain | null }) => {
      missed.push(useMain(onMain, main));
      return null;
    };
    const root = mountTree(<Probe main={first} />);
    return { root, ups, up: () => ups.at(-1) ?? null, missed: () => missed.at(-1), show: (main: WorkMain | null) => root.update(<Probe main={main} />) };
  }
  const main = (over: Partial<WorkMain> = {}): WorkMain => ({ label: "저장", on: false, why: "날을 골라 주세요.", busy: false, run: () => {}, ...over });

  it("값이 그대로면 다시 올리지 않고, 누르면 지금 그려진 것을 저장한다", () => {
    const [old, fresh] = [vi.fn(), vi.fn()];
    const { ups, up, show } = button(main({ on: true, why: "", run: old }));
    show(main({ on: true, why: "", run: fresh }));
    expect(ups).toHaveLength(1);
    up()?.run();
    expect(old).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it("빠진 칸이 있는 채로 눌러야 표시하고, 까닭이 바뀌면 거둔다", async () => {
    const { root, up, missed, show } = button(main());
    expect(missed()).toBe("");
    await root.act(() => up()?.onMissed?.());
    expect(missed()).toBe("날을 골라 주세요.");
    show(main({ why: "이유를 골라 주세요." }));
    expect(missed()).toBe("");
    await root.settle();
    // 다시 같은 까닭이 돼도 누르기 전에는 표시하지 않는다.
    show(main());
    await root.settle();
    expect(missed()).toBe("");
  });

  it("단계가 단추를 거두거나 화면에서 사라지면 내린다", () => {
    const page = button(main());
    page.show(null);
    expect(page.up()).toBe(null);
    page.show(main());
    expect(page.up()?.label).toBe("저장");
    page.root.unmount();
    expect(page.up()).toBe(null);
  });
});
