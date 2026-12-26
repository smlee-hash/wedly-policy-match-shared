import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { buttonsWith, findAll, mountTree, propOf, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { ctxOf, fakeSaver, journeyView, outcomeView, readOf, viewRow } from "../case.fixture";
import type { CaseCtx, LastSave } from "../types";
import { AppliedLine } from "./AppliedLine";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const RECEIPT = { id: "f1", name: "접수증.pdf" };
const applied = { stage: "applied" as const, appliedAt: new Date("2026-12-20T10:00:00+09:00"), appliedRef: "f1" };
const savedBy = (action: "apply" | "link-outcome" | "review"): LastSave =>
  ({ body: { action }, stage: 4, from: "form", eventId: "e1", version: 2, draft: null }) as LastSave;
const lineOf = (row: Parameters<typeof viewRow>[0], over: Partial<CaseCtx> = {}) =>
  ctxOf({ read: readOf(journeyView(viewRow(row))), ...over });
const mount = (ctx: CaseCtx) => mountTree(createElement(AppliedLine, { ctx }));
const rootBox = (tree: HostNode): HostNode => findAll(tree, (node) => node.props.tabIndex === -1)[0];

describe("「신청함」 줄", () => {
  it("b1-11 「신청함」과 신청한 날, 결과를 남길 곳, 접수증과 접수 번호를 보인다", () => {
    const root = mount(lineOf({ ...applied, outcome: outcomeView({ appliedAt: "2026-12-19", files: [RECEIPT], receiptNo: "2026-1" }) }));
    const text = textOf(root.tree);
    expect(text).toContain("신청함");
    expect(text).toContain("12/19(토)");
    expect(text).toContain("결과 통보를 받으면 아래에 남깁니다.");
    expect(text).toContain("접수증 접수증.pdf · 접수 번호 2026-1");
  });

  it("b1-11 성과 줄에 날이 없으면 신청한 때의 한국 날짜를 쓰고, 있는 근거만 잇는다", () => {
    const root = mount(lineOf({ ...applied, outcome: outcomeView({ appliedAt: null, files: [], receiptNo: "2026-1" }) }));
    const text = textOf(root.tree);
    expect(text).toContain("12/20(일)");
    expect(text).toContain("접수 번호 2026-1");
    expect(text).not.toContain("접수증 ");
  });

  it("b1-14 근거가 하나도 안 보이면 근거 줄을 그리지 않는다", () => {
    const root = mount(lineOf({ ...applied, outcome: outcomeView({ files: undefined, receiptNo: undefined }) }));
    expect(textOf(root.tree)).not.toContain("접수");
    expect(textOf(root.tree)).toContain("신청함");
  });

  it("신청하지 않은 건과 읽는 중에는 아무것도 그리지 않는다", () => {
    expect(textOf(mount(lineOf({ stage: "decided", appliedAt: null, outcome: outcomeView() })).tree)).toBe("");
    expect(textOf(mount(ctxOf({ read: readOf(null) })).tree)).toBe("");
  });

  it.each(["apply", "link-outcome"] as const)("b1-14 방금 %s 저장이면 「되돌리기」가 있고 누르면 되돌린다", async (action) => {
    let undone = 0;
    const root = mount(lineOf(applied, { saver: fakeSaver({ last: savedBy(action), undo: () => void (undone += 1) }) }));
    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    expect(undone).toBe(1);
  });

  it("다른 저장 뒤에는 「되돌리기」가 없다", () => {
    const root = mount(lineOf(applied, { saver: fakeSaver({ last: savedBy("review") }) }));
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(0);
  });

  it("b1-14 방금 신청을 저장하면 이 줄로 초점을 한 번만 옮긴다", async () => {
    const ctx = lineOf(applied);
    const root = mount(ctx);
    let focused = 0;
    (propOf(rootBox(root.tree), "ref") as { current: unknown }).current = { focus: () => void (focused += 1) };
    const saved = { ...ctx, saver: fakeSaver({ last: savedBy("apply") }) };
    root.update(createElement(AppliedLine, { ctx: saved }));
    await root.settle();
    root.update(createElement(AppliedLine, { ctx: { ...saved, saver: fakeSaver({ last: savedBy("apply") }) } }));
    await root.settle();
    expect(focused).toBe(1);
  });
});
