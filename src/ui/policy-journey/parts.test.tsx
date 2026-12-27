// 조각들이 함께 쓰는 모양 — 빠진 칸 표시, 파일 고르기, 저장 실패 줄, 권한 없음.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

import type { ReactNode } from "react";
import { buttonsWith, byTag, find, type HostNode, mountTree, propOf, textOf } from "../policy-deadline/test-kit";
import { ctxOf, fakeSaver, journeyView, readOf } from "./case.fixture";
import type { PickedFile } from "./journey-api";
import { DayField, FilePick, lackOf, Pills, ReadProblemLine, SaveProblemLine, Settling, TextField, UndoButton, ViewOnly } from "./parts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const draw = (node: ReactNode) => mountTree(node).tree;

const WHY = "신청한 날을 골라 주세요.";

describe("빠진 칸", () => {
  it("단추를 누르기 전에는 찾아갈 자리만, 누른 뒤에는 테두리까지 보인다", () => {
    expect([lackOf(true, ""), lackOf(true, WHY), lackOf(false, WHY)]).toEqual([true, WHY, false]);
  });

  it.each([
    ["글", (empty: boolean | string) => <TextField label="요령" value="" max={500} empty={empty} onChange={() => {}} />, "textarea"],
    ["날짜", (empty: boolean | string) => <DayField label="신청한 날" value="" max="2026-12-26" empty={empty} onChange={() => {}} />, "input"],
  ])("%s 칸", (_name, field, tag) => {
    const at = (empty: boolean | string) => {
      const box = byTag(draw(field(empty)), tag)[0];
      return [propOf(box, "data-empty"), propOf(box, "aria-invalid")];
    };
    expect(at(false)).toEqual([undefined, undefined]);
    expect(at(true)).toEqual([true, undefined]);
    expect(at(WHY)).toEqual([true, true]);
  });

  it("고르는 단추와 파일 단추는 누른 뒤에만 붉은 테두리다", () => {
    const red = (node: ReactNode) => byTag(draw(node), "button").map((one) => String(one.props.className).includes("border-wedly-red-ink"));
    const pills = (empty: boolean | string) => <Pills label="결과" options={[{ key: "a", name: "선정" }]} on={() => false} empty={empty} onPick={() => {}} />;
    const file = (empty: boolean | string) => <FilePick label="접수증" picked={null} upload="/api/upload" empty={empty} onPick={() => {}} />;
    expect([red(pills(true)), red(pills(WHY)), red(file(true)), red(file(WHY))]).toEqual([[false], [true], [false], [true]]);
  });
});

describe("화면 낭독기", () => {
  /** 그 칸이 가리키는 설명을 읽히는 차례대로. */
  const spokenAt = (node: ReactNode, pick: (n: HostNode) => boolean) => {
    const tree = draw(node);
    const ids = String(propOf(find(tree, pick), "aria-describedby") ?? "").split(" ").filter(Boolean);
    return ids.map((id) => textOf(find(tree, (n) => n.props.id === id)!));
  };
  const nothing = () => {};

  it.each<[string, (empty: boolean | string) => ReactNode, (n: HostNode) => boolean, string[]]>([
    ["글 칸", (empty) => <TextField label="접수 번호" hint="번호를 적어 주세요." value="" max={9} empty={empty} onChange={nothing} />, (n) => n.tag === "textarea", ["번호를 적어 주세요."]],
    ["날짜 칸", (empty) => <DayField label="신청한 날" value="" max="2026-12-26" empty={empty} onChange={nothing} />, (n) => n.tag === "input", []],
    ["고르는 단추 묶음", (empty) => <Pills label="결과" options={[{ key: "a", name: "선정" }]} on={() => false} empty={empty} onPick={nothing} />, (n) => n.props.role === "group", []],
    ["파일 단추", (empty) => <FilePick label="접수증" hint="100MB까지" picked={null} upload="/u" empty={empty} onPick={nothing} />, (n) => n.tag === "button", ["100MB까지"]],
  ])("%s 는 단추를 눌러 본 뒤에 빠진 까닭부터 읽힌다", (_name, field, pick, hints) => {
    expect(spokenAt(field(true), pick)).toEqual(hints);
    expect(spokenAt(field(WHY), pick)).toEqual([WHY, ...hints]);
  });
});

describe("파일 고르기", () => {
  const pick = async (size: number) => {
    const picked: PickedFile[] = [];
    const root = mountTree(<FilePick label="접수증" hint="사진도 됩니다." picked={null} upload="/api/upload" onPick={(one) => picked.push(one)} />);
    const file = { name: "접수증.pdf", size } as File;
    const target = { files: [file], value: "C:\\접수증.pdf" };
    await root.act(() => (byTag(root.tree, "input")[0]?.props.onChange as (event: unknown) => void)({ target }));
    return { root, picked, target, file };
  };

  it("고른 파일을 넘기고, 같은 파일을 다시 고를 수 있게 칸을 비운다", async () => {
    const { picked, target, file } = await pick(10);
    expect(picked).toEqual([{ name: "접수증.pdf", id: null, file }]);
    expect(target.value).toBe("");
  });

  it.each([
    [0, "빈 파일입니다. 다른 파일을 골라 주세요."],
    [100 * 1024 * 1024 + 1, "100MB가 넘는 파일은 올릴 수 없습니다."],
  ])("올릴 수 없는 파일(%i)은 넘기지 않고 까닭을 보인다", async (size, why) => {
    const { root, picked } = await pick(size);
    expect(picked).toEqual([]);
    expect(textOf(find(root.tree, (one) => one.props.role === "alert")!)).toBe(why);
    expect(textOf(root.tree)).not.toContain("사진도 됩니다.");
  });

  it("이미 올라간 파일만 열 수 있는 이름으로 보인다", () => {
    const link = (id: string | null) => byTag(draw(<FilePick label="접수증" picked={{ name: "가.pdf", id, file: null }} upload="/api/upload" onPick={() => {}} />), "a")[0];
    expect(propOf(link("u/1"), "href")).toBe("/api/upload/u%2F1");
    expect(link(null)).toBeUndefined();
  });
});

describe("저장하지 못한 줄", () => {
  const problem = { text: "까닭", from: "form" as const, stale: false, again: () => {} };

  it("누른 자리에만 보인다", () => {
    const saver = fakeSaver({ problem });
    expect(textOf(draw(<SaveProblemLine saver={saver} />))).toBe("까닭다시 저장");
    expect(textOf(draw(<SaveProblemLine saver={saver} from="band" />))).toBe("");
  });

  it("겹친 저장은 「지금 내용 보기」, 그 밖은 「다시 저장」", async () => {
    const [again, showNow] = [vi.fn(), vi.fn()];
    const failed = mountTree(<SaveProblemLine saver={fakeSaver({ problem: { ...problem, again }, showNow })} />);
    await failed.click(buttonsWith(failed.tree, "다시 저장")[0]);
    const stale = mountTree(<SaveProblemLine saver={fakeSaver({ problem: { ...problem, stale: true, again: null }, showNow })} />);
    await stale.click(buttonsWith(stale.tree, "지금 내용 보기")[0]);
    expect([again.mock.calls.length, showNow.mock.calls.length]).toEqual([1, 1]);
  });
});

describe("그 밖의 줄", () => {
  it("되돌릴 것이 없으면 「되돌리기」를 그리지 않는다", () => {
    expect(textOf(draw(<UndoButton saver={fakeSaver()} name="신청" />))).toBe("");
    const last = { body: { action: "reopen" as const }, stage: 4, attempt: 1, from: "form" as const, eventId: "e1", leaves: true, back: { action: "undo" as const, eventId: "e1" }, version: 2, draft: null };
    expect(propOf(byTag(draw(<UndoButton saver={fakeSaver({ last })} name="신청" />), "button")[0], "aria-label")).toBe("신청 되돌리기");
  });

  it("갈 목록이 없는 화면에서는 목록 단추를 그리지 않는다", () => {
    expect(buttonsWith(draw(<ViewOnly text="권한 없음" />), "내 고객사 목록 보기")).toEqual([]);
    expect(buttonsWith(draw(<ViewOnly text="권한 없음" onOpenList={() => {}} />), "내 고객사 목록 보기")).toHaveLength(1);
  });

  it("못 읽었을 때만 다시 불러오기를 권한다", async () => {
    const reload = vi.fn();
    expect(textOf(draw(<ReadProblemLine ctx={ctxOf()} />))).toBe("");
    // 앞서 읽은 것을 보이고 있어도, 다시 읽지 못했으면 옛 내용이라고 알린다.
    expect(textOf(draw(<ReadProblemLine ctx={ctxOf({ read: { ...readOf(journeyView()), behind: true } })} />))).toContain("불러오지 못했습니다");
    const root = mountTree(<ReadProblemLine ctx={ctxOf({ read: { ...readOf(null, "error"), reload } })} />);
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("새 내용이 5초 넘게 안 오면 다시 불러오는 단추를 보인다", () => {
    vi.useFakeTimers();
    const root = mountTree(<Settling ctx={ctxOf()} />);
    vi.advanceTimersByTime(4900);
    root.step();
    expect(byTag(root.tree, "button")).toEqual([]);
    vi.advanceTimersByTime(200);
    root.step();
    expect(buttonsWith(root.tree, "다시 불러오기")).toHaveLength(1);
  });
});
