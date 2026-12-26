import { describe, expect, it } from "vitest";
import { boardText, docBoard, firstOrder, inOrder } from "./doc-groups";
import { doc, tracked } from "./docs.fixture";

const labels = (items: readonly { label: string }[]) => items.map((item) => item.label);
const shape = (items: ReturnType<typeof tracked>) => docBoard(items).groups.map((group) => [group.title, group.word, group.done, group.items.length]);

describe("docBoard", () => {
  it("함께 쓰는 서류는 「내가 만들 것」, 나머지는 「고객이 줄 것」이다", () => {
    const items = tracked([doc("a", "사업자등록증명", "have"), doc("b", "재무제표", "check"), doc("c", "급여 대장", "need"), doc("d", "신청서", "write")]);
    expect(docBoard(items).groups.map((group) => [group.title, labels(group.items)])).toEqual([
      ["고객이 줄 것", ["사업자등록증명", "재무제표", "급여 대장"]],
      ["내가 만들 것", ["신청서"]],
    ]);
  });

  it("가진 것 · 준비됨 · 필요 없음을 받은 수로 세고 아직 표시가 없거나 요청만 한 것은 세지 않는다", () => {
    const items = tracked(
      [doc("a", "가", "have"), doc("b", "나"), doc("c", "다"), doc("d", "라"), doc("e", "마"), doc("f", "바", "write")],
      { b: "ready", c: "skip", d: "asked" },
    );
    expect(shape(items)).toEqual([
      ["고객이 줄 것", "받음", 3, 5],
      ["내가 만들 것", "준비됨", 0, 1],
    ]);
    expect(docBoard(items)).toMatchObject({ total: 6, left: 3 });
  });

  it("안내 줄과 선정 뒤 내는 서류는 목록에도 셈에도 넣지 않는다", () => {
    const items = tracked([doc("a", "사업자등록증명"), doc("b", "공고에서 확인할 것", "notice"), doc("c", "보험 가입 증명", "need", "선정 뒤 제출")]);
    expect(labels(docBoard(items).groups.flatMap((group) => group.items))).toEqual(["사업자등록증명"]);
    expect(docBoard(items)).toMatchObject({ total: 1, left: 1, unlisted: false });
  });

  it("서류가 없는 묶음은 통째로 없다", () => {
    expect(shape(tracked([doc("d", "신청서", "write")]))).toEqual([["내가 만들 것", "준비됨", 0, 1]]);
    expect(shape(tracked([doc("a", "가")]))).toEqual([["고객이 줄 것", "받음", 0, 1]]);
  });

  it("공고에서 서류 이름을 못 찾은 줄 하나만 있으면 목록을 모르는 것이다", () => {
    const items = tracked([doc("n", "공고에서 확인할 것", "notice")]);
    expect(docBoard(items).unlisted).toBe(true);
    expect(docBoard(items).groups.map((group) => [group.title, group.word, labels(group.items)])).toEqual([
      ["먼저 확인할 것", "확인함", ["필요한 서류를 기관에 확인"]],
    ]);
  });
});

describe("boardText", () => {
  const text = (items: ReturnType<typeof tracked>) => boardText(docBoard(items));

  it("남은 수를 말한다", () => {
    expect(text(tracked([doc("a", "가"), doc("b", "나"), doc("c", "다")], { a: "ready" }))).toBe("서류 2개가 남았습니다. 다 모이면 기관에 신청하고 아래에 남깁니다.");
  });

  it("다 모였으면 전체 수를 말한다", () => {
    expect(text(tracked([doc("a", "가", "have"), doc("b", "나")], { b: "ready" }))).toBe("서류 2개가 다 모였습니다. 기관에 신청하고 아래에 남깁니다.");
  });

  it("챙길 서류가 없으면 그렇게 말한다", () => {
    expect(boardText(docBoard([]))).toBe("따로 챙길 서류가 없습니다. 기관에 신청하고 아래에 남깁니다.");
  });

  it("목록을 모르면 수를 지어내지 않는다", () => {
    expect(text(tracked([]))).toBe("이 공고에서 필요한 서류 이름을 아직 찾지 못했습니다. 기관에 확인한 뒤 신청하고 아래에 남깁니다.");
    expect(text(tracked([], { source: "ready" }))).toBe("필요한 서류를 기관에 확인했습니다. 서류를 갖춰 신청하고 아래에 남깁니다.");
  });
});

describe("줄 차례", () => {
  it("아직 못 받은 것이 위이고 같은 처지끼리는 원래 차례다", () => {
    const items = tracked([doc("a", "가", "have"), doc("b", "나"), doc("c", "다"), doc("d", "라")], { c: "ready" });
    expect(firstOrder(items)).toEqual(["b", "d", "a", "c"]);
  });

  it("한 번 정한 차례는 받았다고 바뀌어도 그대로다", () => {
    const first = tracked([doc("a", "가"), doc("b", "나")]);
    const later = tracked([doc("a", "가"), doc("b", "나")], { a: "ready" });
    expect(labels(inOrder(later, firstOrder(first)))).toEqual(["가", "나"]);
  });

  it("새로 생긴 서류는 끝에 붙고 없어진 서류는 빠진다", () => {
    const order = firstOrder(tracked([doc("a", "가"), doc("b", "나")]));
    const later = tracked([doc("new", "새 서류"), doc("b", "나")]);
    expect(labels(inOrder(later, order))).toEqual(["나", "새 서류"]);
  });
});
