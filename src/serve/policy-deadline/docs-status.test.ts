import { describe, expect, it } from "vitest";
import type { DocStatus } from "../../engine/required-docs";
import { docsSummaryOf, mergeDocMarks, trackDocs, UNLISTED_DOC } from "./docs-status";
import type { StoredDocMark } from "./types";

const isDayOff = (dateKey: string): boolean => [0, 6].includes(new Date(`${dateKey}T00:00:00Z`).getUTCDay());

const doc = (docKey: string, state: DocStatus["state"], when = ""): DocStatus => ({ docKey, label: docKey, state, when, note: "" });

const mark = (over: Partial<StoredDocMark>): StoredDocMark => ({
  customerKey: "b:1",
  ownerName: "",
  bucketKey: "k1",
  docKey: "bizReg",
  state: "asked",
  updatedBy: "u1",
  updatedAt: new Date("2026-03-02T00:00:00Z"),
  ...over,
});

describe("trackDocs — 서류마다 준비됐는지", () => {
  it("가진 서류는 표시가 없어도 준비된 것이고, 나머지는 표시해야 준비된 것이다", () => {
    const items = trackDocs({
      items: [doc("a", "have"), doc("b", "check"), doc("c", "need"), doc("d", "write")],
      marks: new Map([["c", "ready"]]),
      from: "announcement",
    });
    expect(items.map((i) => [i.docKey, i.mark, i.done])).toEqual([
      ["a", null, true],
      ["b", null, false],
      ["c", "ready", true],
      ["d", null, false],
    ]);
  });

  it("요청함은 아직 준비 전이고, 해당 없음은 끝난 것으로 본다", () => {
    const items = trackDocs({ items: [doc("a", "need"), doc("b", "need")], marks: new Map([["a", "asked"], ["b", "skip"]]), from: "announcement" });
    expect(items.map((i) => i.done)).toEqual([false, true]);
  });

  it("안내 줄과 선정 뒤 내는 서류는 준비할 것으로 세지 않는다", () => {
    const items = trackDocs({ items: [doc("a", "notice"), doc("b", "need", "선정 뒤 제출"), doc("c", "need", "해당할 때만")], marks: new Map(), from: "announcement" });
    expect(items.map((i) => i.counted)).toEqual([false, false, true]);
  });

  it("셀 서류가 없으면 공고 원문에서 서류를 확인하는 일 하나를 넣는다", () => {
    const items = trackDocs({ items: [doc("a", "notice")], marks: new Map(), from: "announcement" });
    expect(items.map((i) => i.docKey)).toEqual([UNLISTED_DOC.docKey, "a"]);
    expect(items[0]).toMatchObject({ counted: true, done: false, state: "check" });
    expect(trackDocs({ items: [], marks: new Map([[UNLISTED_DOC.docKey, "ready"]]), from: "announcement" })[0].done).toBe(true);
  });

  it("낼 서류가 없다고 적힌 공고에는 아무것도 넣지 않는다", () => {
    expect(trackDocs({ items: [], marks: new Map(), from: "none-needed" })).toEqual([]);
  });
});

describe("docsSummaryOf — 남은 서류 수와 상태", () => {
  const items = trackDocs({ items: [doc("a", "have"), doc("b", "need"), doc("c", "notice")], marks: new Map(), from: "announcement" });

  it("세는 서류만 센다", () => {
    expect(docsSummaryOf({ items, due: "2026-03-20", today: "2026-03-02", isDayOff })).toEqual({ due: "2026-03-20", pace: "ok", total: 2, done: 1, left: 1 });
  });

  it("서류 마감이 지났는데 남았으면 지남", () => {
    expect(docsSummaryOf({ items, due: "2026-02-27", today: "2026-03-02", isDayOff }).pace).toBe("late");
  });

  it("낼 서류가 없으면 준비 끝", () => {
    expect(docsSummaryOf({ items: [], due: "2026-02-27", today: "2026-03-02", isDayOff })).toMatchObject({ pace: "ready", total: 0, left: 0 });
  });
});

describe("mergeDocMarks — 저장한 표시를 지금 업체에 맞추기", () => {
  const company = { customerKey: "b:1", aliases: ["p:01012345678"], companyName: "주식회사 가나다" };

  it("옛 열쇠의 줄을 본 열쇠로 모으고 서류마다 최신 하나만 남긴다", () => {
    const rows = [
      mark({ customerKey: "p:01012345678", ownerName: "가나다", state: "ready", updatedAt: new Date("2026-03-03T00:00:00Z") }),
      mark({ state: "asked" }),
      mark({ docKey: "vat", state: "asked" }),
    ];
    const merged = mergeDocMarks([company], rows);
    expect(merged.map((m) => [m.customerKey, m.docKey, m.state])).toEqual([
      ["b:1", "bizReg", "ready"],
      ["b:1", "vat", "asked"],
    ]);
  });

  it("전화번호 열쇠의 줄이 다른 상호 것이면 버린다", () => {
    expect(mergeDocMarks([company], [mark({ customerKey: "p:01012345678", ownerName: "라마바" })])).toEqual([]);
  });

  it("되돌린 표시는 옛 표시를 덮고 빠진다", () => {
    const rows = [mark({ state: "ready" }), mark({ customerKey: "p:01012345678", ownerName: "가나다", state: "none", updatedAt: new Date("2026-03-04T00:00:00Z") })];
    expect(mergeDocMarks([company], rows)).toEqual([]);
  });

  it("같은 전화번호를 쓰는 두 업체는 상호로 갈라진다", () => {
    const other = { customerKey: "b:2", aliases: ["p:01012345678"], companyName: "라마바" };
    const merged = mergeDocMarks([company, other], [mark({ customerKey: "p:01012345678", ownerName: "라마바", state: "skip" })]);
    expect(merged.map((m) => m.customerKey)).toEqual(["b:2"]);
  });

  it("전화번호를 같이 쓰는 본점과 지점은 상호가 서로를 품어도 갈라진다", () => {
    const branch = { customerKey: "b:2", aliases: ["p:01012345678"], companyName: "가나다 부산지점" };
    const merged = mergeDocMarks([company, branch], [mark({ customerKey: "p:01012345678", ownerName: "가나다", state: "skip" })]);
    expect(merged.map((m) => m.customerKey)).toEqual(["b:1"]);
  });
});
