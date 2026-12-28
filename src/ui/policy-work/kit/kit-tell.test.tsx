// 함께 쓰는 부품의 동작 — 카톡 글 바꾸기, 복사, 「보냈어요」, 고르기.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("./design.stub")).segmented);
vi.mock("@wedly/ui-shared/design/radio", async () => (await import("./design.stub")).radio);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("./design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("./design.stub")).checkboxCard);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast }));

import { buttonsWith, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import { type CallWords, CheckList, Pick, Tell, type TellProps } from "./index";

const WORDS: CallWords = { say: ["안녕하세요, 대표님."], needs: [], end: null, talk: { after: "통화 감사해요.\n명단을 부탁드려요.", missed: "언제 통화가 편하세요?" } };
const writeText = vi.fn();
const tell = (over: Partial<TellProps> = {}) => mountTree(<Tell name="서울상사" phone="010-1234-5678" words={WORDS} n={1} {...over} />);

beforeEach(() => {
  writeText.mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("말과 글 한 벌", () => {
  it("통화한 뒤의 글이 먼저고, 번호가 전화 1·카톡 2로 이어진다", () => {
    const text = textOf(tell().tree);
    expect(text).toContain("1.전화로 이렇게 말하세요");
    expect(text).toContain("2.카카오톡으로 정리해서 보내세요");
    expect(text).toContain("명단을 부탁드려요.");
  });
  it("보이는 글을 그대로 복사하고 어디에 붙일지 알린다", async () => {
    const root = tell();
    await root.click(buttonsWith(root.tree, "카톡 글 복사하기")[0]);
    expect(writeText).toHaveBeenLastCalledWith(WORDS.talk.after);
    expect(toast.success).toHaveBeenCalledWith("카카오톡 글을 복사했습니다.", { description: "서울상사 대표님 카톡방에 붙여 넣으세요." });
    await root.click(buttonsWith(root.tree, "전화를 안 받을 때")[0]);
    await root.click(buttonsWith(root.tree, "카톡 글 복사하기")[0]);
    expect(writeText).toHaveBeenLastCalledWith(WORDS.talk.missed);
  });
  it("복사가 막히면 성공했다고 하지 않는다", async () => {
    writeText.mockRejectedValue(new Error("막힘"));
    const root = tell();
    await root.click(buttonsWith(root.tree, "카톡 글 복사하기")[0]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
  it("「보냈어요」는 켜고 끌 수 있고, 받을 곳이 없으면 나오지 않는다", async () => {
    const onSent = vi.fn();
    const off = tell({ onSent });
    expect(propOf(buttonsWith(off.tree, "보냈어요")[0], "aria-pressed")).toBe(false);
    await off.click(buttonsWith(off.tree, "보냈어요")[0]);
    const on = tell({ onSent, sent: true });
    await on.click(buttonsWith(on.tree, "보냈어요")[0]);
    expect(onSent.mock.calls).toEqual([[true], [false]]);
    expect(buttonsWith(tell().tree, "보냈어요")).toHaveLength(0);
  });
  it("안 받을 때 글을 보내면 끝내기 대신 다시 전화하기가 나온다", async () => {
    const run = vi.fn();
    const root = tell({ onSent: vi.fn(), miss: { when: "내일", run }, children: <p>끝내기 줄</p> });
    expect(textOf(root.tree)).toContain("끝내기 줄");
    await root.click(buttonsWith(root.tree, "전화를 안 받을 때")[0]);
    expect(textOf(root.tree)).not.toContain("끝내기 줄");
    await root.click(buttonsWith(root.tree, "보냈어요, 내일 다시 전화하기")[0]);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("안 받을 때 보낼 글이 없으면 끝내기 줄을 그대로 둔다", async () => {
    const root = tell({ words: { ...WORDS, talk: { after: "정리한 글", missed: null } }, miss: { when: "내일", run: vi.fn() }, children: <p>끝내기 줄</p> });
    await root.click(buttonsWith(root.tree, "전화를 안 받을 때")[0]);
    expect(textOf(root.tree)).toContain("지금은 보낼 글이 없습니다.");
    expect(textOf(root.tree)).toContain("끝내기 줄");
    expect(buttonsWith(root.tree, "보냈어요, 내일 다시 전화하기")).toHaveLength(0);
  });
  it("번호 칸에 숫자가 없으면 전화 단추 대신 까닭을 적는다", () => {
    expect(textOf(tell({ phone: "없음" }).tree)).toContain("고객사 정보에 전화번호가 없습니다.");
    expect(textOf(tell({ phone: null }).tree)).toContain("고객사 정보에 전화번호가 없습니다.");
    expect(textOf(tell().tree)).toContain("전화 걸기");
  });
  it("저장하는 동안 다시 전화하기를 두 번 누르지 못한다", async () => {
    const root = tell({ miss: { when: "내일", busy: true, run: vi.fn() } });
    await root.click(buttonsWith(root.tree, "전화를 안 받을 때")[0]);
    expect(propOf(buttonsWith(root.tree, "보냈어요, 내일 다시 전화하기")[0], "disabled")).toBe(true);
  });
  it("카톡만 보일 때는 전화 말이 없고 받은 번호를 그대로 쓴다", () => {
    const text = textOf(tell({ only: true, n: 3 }).tree);
    expect(text).not.toContain("전화로 이렇게 말하세요");
    expect(text).toContain("3.카카오톡으로 정리해서 보내세요");
  });
});

describe("고르기", () => {
  it("고른 것의 번호를 넘긴다", async () => {
    const onPick = vi.fn();
    const root = mountTree(<Pick choices={[{ id: "go", title: "신청하기로 함", desc: "서류를 부탁합니다." }]} at="" onPick={onPick} />);
    await root.click(buttonsWith(root.tree, /^신청하기로 함/)[0]);
    expect(onPick).toHaveBeenCalledWith("go");
  });
  it("표시를 켜고 끈 것을 바로 넘긴다", async () => {
    const onFlip = vi.fn();
    const root = mountTree(<CheckList title="받은 것" items={[{ id: "a", name: "명부" }, { id: "b", name: "실적" }]} on={["b"]} onFlip={onFlip} />);
    await root.click(buttonsWith(root.tree, "명부")[0]);
    await root.click(buttonsWith(root.tree, "실적")[0]);
    expect(onFlip.mock.calls).toEqual([["a", true], ["b", false]]);
  });
});
