import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

import { createElement } from "react";
import type { JourneyViewRow } from "../../../serve/policy-journey/read";
import type { WorkCase } from "../../../serve/policy-work/types";
import { buttonsWith, find, findAll, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import { dayWithWeek } from "../../policy-work/work-format";
import { ctxOf, fakeSaver, journeyView, outcomeView, readOf, slotOf, viewRow } from "../case.fixture";
import type { SlotAction } from "../journey-api";
import type { CaseRead, LastSave, Saver } from "../types";
import { ResultLine } from "./ResultLine";

const won: Partial<WorkCase> = { stage: 6, place: "won", result: "approved" };
const lost: Partial<WorkCase> = { stage: 6, place: "lost", result: "rejected" };
const dropped: Partial<WorkCase> = { stage: 6, place: "lost", result: "dropped" };
const declined: Partial<WorkCase> = { stage: 6, place: "declined", result: null };

const AGAIN = "다시 신청하려면 아래에서 「다시 도전」을 누릅니다.";
const WON_NOTE = "보증서 발급일과 입금일은 나중에 「고객사 상세」에서 적습니다.";
const DECLINED_NOTE = "신청하지 않고 끝난 건입니다. 고객 마음이 바뀌면 아래에서 「다시 열기」를 누릅니다.";

function mount(item: Partial<WorkCase>, row: JourneyViewRow | null, saver: Partial<Saver> = {}, status?: CaseRead["status"]) {
  const ctx = ctxOf({ slot: slotOf(item), read: readOf(row ? journeyView(row) : null, status), saver: fakeSaver(saver) });
  return mountTree(createElement(ResultLine, { ctx }));
}

const toneOf = (root: ReturnType<typeof mount>): unknown => find(root.tree, (node) => node.props["data-tag"] !== undefined)?.props["data-tag"];

const lastSave = (body: SlotAction): LastSave => ({
  body,
  back: { action: "undo", eventId: "e1" },
  stage: 5,
  attempt: 1,
  from: "form",
  leaves: true,
  eventId: "e1",
  version: 2,
  draft: null,
});

describe("b2-06 끝난 결과 한 줄", () => {
  it("선정: 선정한 날 · 접수증을 뺀 첨부 · 보증서 안내", () => {
    const row = viewRow({
      appliedRef: "r1",
      outcome: outcomeView({ selectedAt: "2026-12-20", files: [{ id: "r1", name: "접수증_예시.pdf" }, { id: "a1", name: "승인서_예시.pdf" }] }),
    });
    const root = mount(won, row);
    expect(textOf(root.tree)).toBe(`선정${dayWithWeek("2026-12-20")}첨부 승인서_예시.pdf · ${WON_NOTE}`);
    expect(toneOf(root)).toBe("green");
  });

  it("선정: 붙은 파일이 접수증뿐이면 안내만 남는다", () => {
    const row = viewRow({ appliedRef: "r1", outcome: outcomeView({ selectedAt: "2026-12-20", files: [{ id: "r1", name: "접수증_예시.pdf" }] }) });
    expect(textOf(mount(won, row).tree)).toBe(`선정${dayWithWeek("2026-12-20")}${WON_NOTE}`);
  });

  it("선정: 보증이면 보증한 날, 아직 없으면 선정한 날", () => {
    const row = viewRow({ outcome: outcomeView({ kind: "guarantee", selectedAt: "2026-12-20", guaranteedAt: "2026-12-22" }) });
    expect(textOf(mount(won, row).tree)).toBe(`선정${dayWithWeek("2026-12-22")}${WON_NOTE}`);
    const only = viewRow({ outcome: outcomeView({ kind: "guarantee", selectedAt: "2026-12-20", guaranteedAt: null }) });
    expect(textOf(mount(won, only).tree)).toBe(`선정${dayWithWeek("2026-12-20")}${WON_NOTE}`);
  });

  it("탈락: 탈락한 날 · 이유 · 다시 도전 안내", () => {
    const row = viewRow({ outcome: outcomeView({ failedAt: "2026-12-19", failure: { category: "credit", said: "점수가 낮다고 함. 다시 보면 된다." } }) });
    const root = mount(lost, row);
    expect(textOf(root.tree)).toBe(`탈락${dayWithWeek("2026-12-19")}신용점수 · 점수가 낮다고 함. · ${AGAIN}`);
    expect(toneOf(root)).toBe("red");
  });

  it("포기는 탈락과 따로 「포기」로 보이고 적은 이유를 보인다", () => {
    const row = viewRow({ outcome: outcomeView({ failedAt: "2026-12-19", failure: { category: "gaveup", said: "자격이 안 됨" } }) });
    const root = mount(dropped, row);
    expect(textOf(root.tree)).toBe(`포기${dayWithWeek("2026-12-19")}자격이 안 됨 · ${AGAIN}`);
    expect(toneOf(root)).toBe("yellow");
  });

  it("이유를 안 적은 포기는 이유 자리를 비운다", () => {
    const row = viewRow({ closedNote: "포기 (신청한 뒤 그만둠)", outcome: outcomeView({ failedAt: "2026-12-19", failure: { category: "gaveup", said: "" } }) });
    expect(textOf(mount(dropped, row).tree)).toBe(`포기${dayWithWeek("2026-12-19")}${AGAIN}`);
  });

  it("성과 줄이 없으면 닫힌 때의 한국 날짜와 닫은 글을 쓴다(통신으로 받으면 시각은 글자다)", () => {
    const row: JourneyViewRow = JSON.parse(JSON.stringify(viewRow({ closedAt: new Date("2026-12-18T16:00:00.000Z"), closedNote: "서류가 모자람" })));
    expect(textOf(mount(lost, row).tree)).toBe(`탈락${dayWithWeek("2026-12-19")}서류가 모자람 · ${AGAIN}`);
  });

  it("신청 안 함: 노랑 표와 안내, 이유", () => {
    const root = mount(declined, viewRow({ stage: "decided", decision: "exclude", decisionReason: "고객이 원하지 않음" }));
    expect(textOf(root.tree)).toBe(`신청 안 함${DECLINED_NOTE} · 고객이 원하지 않음`);
    expect(toneOf(root)).toBe("yellow");
  });

  it("옛 「신청 전 포기」로 끝난 신청 안 함은 닫은 글이 이유다", () => {
    const row = viewRow({ stage: "closed", result: "dropped", decisionReason: "하겠다고 함", closedNote: "자격이 안 됨" });
    expect(textOf(mount(declined, row).tree)).toBe(`신청 안 함${DECLINED_NOTE} · 자격이 안 됨`);
  });

  it("줄을 아직 못 읽었으면 표만 그리고, 읽기에 실패해도 사라지지 않는다", () => {
    expect(textOf(mount(won, null).tree)).toBe("선정");
    expect(textOf(mount(declined, null, {}, "error").tree)).toBe("신청 안 함");
    expect(textOf(mount(dropped, null, {}, "error").tree)).toBe("포기");
  });

  it("결과가 없는 끝난 건은 그리지 않는다", () => {
    expect(textOf(mount({ stage: 6, place: "unknown", result: null }, null).tree)).toBe("");
  });
});

describe("b2-06 「되돌리기」", () => {
  it.each<[string, SlotAction]>([
    ["결과", { action: "result", result: "dropped", on: "2026-12-20", reason: null, uploadIds: [] }],
    ["신청 안 함", { action: "decide", decision: "exclude", dismissReason: "자격이 안 됨" }],
    ["결과까지 난 신청 잇기", { action: "link-outcome", outcomeId: "o1" }],
  ])("방금 저장한 것이 %s 이면 있다", async (_name, body) => {
    const undo = vi.fn();
    const root = mount(dropped, viewRow(), { last: lastSave(body), undo });
    const button = buttonsWith(root.tree, "되돌리기")[0];
    expect(button?.props["aria-label"]).toBe("포기 되돌리기");
    await root.click(button);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it.each<[string, SlotAction]>([
    ["다시 도전", { action: "retry", reason: "다시 해 봄" }],
    ["돌아보기", { action: "review", blockerKinds: [], blockerNote: "", solvedNote: "", tip: "", reviewVersion: null }],
  ])("방금 저장한 것이 %s 이면 없다", (_name, body) => {
    const root = mount(won, viewRow(), { last: lastSave(body) });
    expect(buttonsWith(root.tree, "되돌리기")).toEqual([]);
  });

  it("저장한 것이 없으면 없다", () => {
    expect(buttonsWith(mount(won, viewRow()).tree, "되돌리기")).toEqual([]);
  });
});

describe("b2-06 초점", () => {
  const result: SlotAction = { action: "result", result: "dropped", on: "2026-12-20", reason: null, uploadIds: [] };

  async function focusesAfter(body: SlotAction): Promise<number> {
    const ctx = ctxOf({ slot: slotOf(dropped), read: readOf(journeyView(viewRow())) });
    const root = mountTree(createElement(ResultLine, { ctx }));
    let focused = 0;
    const box = findAll(root.tree, (node) => node.props.tabIndex === -1)[0];
    (propOf(box, "ref") as { current: unknown }).current = { focus: () => void (focused += 1) };
    for (let drawn = 0; drawn < 2; drawn++) {
      root.update(createElement(ResultLine, { ctx: { ...ctx, saver: fakeSaver({ last: lastSave(body) }) } }));
      await root.settle();
    }
    return focused;
  }

  it("결과를 저장하면 누른 단추가 사라지므로 이 줄로 초점을 한 번만 옮긴다", async () => {
    expect(await focusesAfter(result)).toBe(1);
  });

  it("다시 도전을 저장한 뒤에는 초점을 옮기지 않는다", async () => {
    expect(await focusesAfter({ action: "retry", reason: "다시 해 봄" })).toBe(0);
  });

  it.each<[string, SlotAction]>([
    ["결과", result],
    ["신청 안 함", { action: "decide", decision: "exclude", dismissReason: "자격이 안 됨" }],
  ])("%s 되돌리기는 저장기에 맡긴다", async (_name, body) => {
    const undo = vi.fn();
    const ctx = ctxOf({ slot: slotOf(dropped), read: readOf(journeyView(viewRow())), saver: fakeSaver({ last: lastSave(body), undo }) });
    const root = mountTree(createElement(ResultLine, { ctx }));
    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    expect(undo).toHaveBeenCalledExactlyOnceWith();
  });
});
