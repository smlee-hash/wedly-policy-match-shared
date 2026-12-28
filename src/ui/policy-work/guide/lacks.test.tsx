import { isValidElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GuideLack, GuidePaper } from "./guide-types";
import { badAnswer, finishWhy, firstPaper, lineName, markedCount, openPaper, orderLacks, pickAnswer, showLater } from "./lack-state";
import { LackFoot, LackRow, Lacks } from "./Lacks";

const ASK = { id: "dup", kind: "ask", short: "다른 지원금", name: "같은 일로 다른 지원금을 받지 않았나요?", why: "한 가지 일에 지원금을 두 번 받을 수 없습니다.", ask: { q: "같은 일로 다른 지원금을 받으신 적이 있나요?", more: null, good: "없다고 함", bad: "받았다고 함" } } satisfies GuideLack;
const TAX_PAPER: GuidePaper = { from: "홈택스", how: ["대표님이 홈택스에 들어갑니다.", "「납세증명서」를 고릅니다.", "PDF 파일로 저장해 보냅니다."], look: ["회사 이름", "유효기간"] };
const TAX = { id: "tax", kind: "paper", short: "세금 증명", name: "국세 완납증명", why: "홈택스에서 받습니다.", paper: TAX_PAPER } satisfies GuideLack;
const BIZ = { id: "biz", kind: "paper", short: "사업자등록증", name: "사업자등록증", why: "대표님께 받습니다.", paper: { from: "대표님", how: ["사업자등록증을 찾습니다.", "카톡으로 보냅니다."], look: ["사업자등록번호"] } } satisfies GuideLack;
const ITEMS: GuideLack[] = [TAX, ASK, BIZ];
const ALL = { dup: "없다고 함", tax: "받음", biz: "받음" };

type Props = ComponentProps<typeof Lacks>;
const draw = (over: Partial<Props> = {}) => renderToStaticMarkup(<Lacks items={ITEMS} title="더 있어야 하는 것 3가지" {...over} />);
const mark = (over: Partial<Props> = {}) => draw({ onValue: () => {}, onFinish: () => {}, label: "신청하기", ...over });
const row = (over: Partial<ComponentProps<typeof LackRow>> = {}) => renderToStaticMarkup(<LackRow item={TAX} n={1} open={false} onOpen={() => {}} {...over} />);
const text = (html: string) => html.replace(/<[^>]+>/g, "");
const count = (html: string, part: string) => html.split(part).length - 1;
const chipClass = (html: string, label: string) => new RegExp(`<span class="([^"]*)">${label}</span>`).exec(html)?.[1];

type Clickable = { onClick?: () => void; children?: ReactNode };
function clickables(node: ReactNode): Clickable[] {
  if (Array.isArray(node)) return node.flatMap(clickables);
  if (!isValidElement<Clickable>(node)) return [];
  return [...(node.props.onClick ? [node.props] : []), ...clickables(node.props.children)];
}
const press = (node: ReactNode, label: string) => clickables(node).find((p) => p.children === label)?.onClick?.();

describe("모자란 것 목록", () => {
  it("lacks-01 제목 앞에 번호가 있으면 적는다", () => {
    expect(text(draw({ n: 2 }))).toContain("2.더 있어야 하는 것 3가지");
    expect(text(draw())).not.toContain(".더 있어야");
  });
  it("lacks-02 표시한 수는 표시할 수 있을 때만 보인다", () => {
    expect(text(mark())).toContain("0/3");
    expect(text(mark({ value: { tax: "받음" } }))).toContain("1/3");
    expect(text(draw())).not.toContain("/3");
    expect(markedCount(ITEMS, { tax: "받음", gone: "받음" })).toBe(1);
  });
  it("lacks-03 안 된 줄은 번호, 된 줄은 끝남 표시다", () => {
    const html = mark({ value: { dup: "없다고 함" } });
    expect(count(html, 'role="img" aria-label="끝남"')).toBe(1);
    expect([...html.matchAll(/bg-accent-500 text-caption-1-semibold tabular-nums text-text-white">(\d+)</g)].map((m) => m[1])).toEqual(["2", "3"]);
  });
  it("lacks-04 표시할 수 있는 목록의 물어볼 것은 질문 문장이 이름이다", () => {
    expect(lineName(ASK, true)).toBe(ASK.ask.q);
    expect(text(mark())).toContain(ASK.ask.q);
    expect(text(mark())).not.toContain(ASK.name);
  });
  it("lacks-05 읽기 전용과 서류 줄은 조건·서류 이름을 쓴다", () => {
    expect([lineName(ASK, false), lineName(TAX, true), lineName(TAX, false)]).toEqual([ASK.name, TAX.name, TAX.name]);
    expect(text(draw())).toContain(ASK.name);
    expect(text(draw())).not.toContain(ASK.ask.q);
  });
  it("lacks-06 물어볼 것은 보라, 받을 서류는 회색 꼬리표다", () => {
    const html = draw();
    expect(chipClass(html, "물어볼 것")).toContain("text-status-purple-text");
    expect(chipClass(html, "받을 서류")).toContain("bg-background-tertiary-default");
    expect(count(text(html), "받을 서류")).toBe(2);
  });
  it("lacks-07 줄마다 까닭을 적고, 받는 곳을 모르면 확인이 필요하다고 한다", () => {
    for (const x of ITEMS) expect(text(draw())).toContain(x.why);
    expect(text(draw())).not.toContain("받는 곳 확인 필요");
    expect(text(draw({ items: [{ ...TAX, why: null, paper: null }] }))).toContain("받는 곳 확인 필요");
    expect(text(draw({ items: [{ ...TAX, paper: { ...TAX_PAPER, from: null } }] }))).toContain("받는 곳 확인 필요");
    expect(text(draw({ items: [{ ...ASK, why: null }] }))).toContain("자료에 없음");
  });
  it("lacks-07 받는 곳은 까닭이 없어도 적고, 까닭과 같은 말이면 한 번만 적는다", () => {
    const line = (over: Partial<GuideLack & { kind: "paper" }>) => text(row({ item: { ...TAX, ...over } }));
    expect(line({ why: null })).toContain("홈택스에서 받습니다.");
    expect(line({ why: null })).not.toContain("자료에 없음");
    expect(line({ why: null, paper: BIZ.paper })).toContain("대표님께 받습니다.");
    expect(line({ why: "밀린 세금이 없는지 봅니다." })).toContain("밀린 세금이 없는지 봅니다. 홈택스에서 받습니다.");
    expect(count(line({}), "홈택스에서 받습니다.")).toBe(1);
  });
  it("lacks-08 답 단추 둘은 누르면 고르고 다시 누르면 푼다", () => {
    const calls: (string | null)[] = [];
    const node = (value?: string) => LackRow({ item: ASK, n: 1, open: false, onOpen: () => {}, value, onValue: (v) => calls.push(v) });
    press(node(), ASK.ask.good);
    press(node(ASK.ask.good), ASK.ask.good);
    press(node(ASK.ask.good), ASK.ask.bad);
    expect(calls).toEqual([ASK.ask.good, null, ASK.ask.bad]);
    expect([pickAnswer(undefined, "가"), pickAnswer("가", "가")]).toEqual(["가", null]);
    const html = row({ item: ASK, value: ASK.ask.good, onValue: () => {} });
    expect(count(html, 'aria-pressed="true"')).toBe(1);
    expect(count(html, 'aria-pressed="false"')).toBe(1);
  });
  it("lacks-08 안 되는 답이 없는 물음은 단추가 하나고 누르면 끝난 줄로 센다", () => {
    const land = { ...ASK, id: "land", ask: { q: "어느 나라에 수출하고 싶으신가요?", more: null, good: "나라를 정함", bad: null } } satisfies GuideLack;
    expect(count(row({ item: land, onValue: () => {} }), "aria-pressed=")).toBe(1);
    const calls: (string | null)[] = [];
    press(LackRow({ item: land, n: 1, open: false, onOpen: () => {}, onValue: (v) => calls.push(v) }), "나라를 정함");
    expect(calls).toEqual(["나라를 정함"]);
    const done = mark({ items: [land], value: { land: "나라를 정함" } });
    expect(text(done)).toContain("1/1");
    expect(count(done, 'aria-label="끝남"')).toBe(1);
    expect(done).not.toContain('disabled=""');
    expect(done).not.toContain("text-status-rose-text");
  });
  it("lacks-09 받았어요는 누르면 끝남, 다시 누르면 풀린다", () => {
    const calls: (string | null)[] = [];
    const node = (value?: string) => LackRow({ item: TAX, n: 1, open: false, onOpen: () => {}, value, onValue: (v) => calls.push(v) });
    press(node(), "받았어요");
    press(node("받음"), "받았어요");
    expect(calls).toEqual(["받음", null]);
    const got = row({ value: "받음", onValue: () => {} });
    expect(got).toContain('aria-pressed="true"');
    expect(got).toContain('aria-label="끝남"');
  });
  it("lacks-10 읽기 전용에는 표시하는 단추가 없고 받는 방법만 본다", () => {
    const html = draw({ onFinish: () => {}, label: "신청하기" });
    expect(html).not.toContain("aria-pressed");
    for (const word of [ASK.ask.good, ASK.ask.bad, "받았어요", "신청하기"]) expect(text(html)).not.toContain(word);
    expect(text(html)).toContain("받는 방법 보기");
  });
  it("lacks-11 받는 방법은 한 번에 하나만 열고 단추 글이 바뀐다", () => {
    const html = draw();
    expect(count(html, "받는 방법 닫기")).toBe(1);
    expect(count(html, "받는 방법 보기")).toBe(1);
    expect(row({ open: true })).toContain('aria-expanded="true"');
    let opened = 0;
    press(LackRow({ item: TAX, n: 1, open: false, onOpen: () => (opened += 1) }), "받는 방법 보기");
    expect(opened).toBe(1);
  });
  it("lacks-12 처음에는 첫 서류의 방법이 열려 있다", () => {
    const t = text(draw());
    expect(t).toContain(TAX_PAPER.how[0]);
    expect(t).not.toContain("사업자등록증을 찾습니다.");
    expect(firstPaper(orderLacks(ITEMS), {})).toBe("tax");
    expect(firstPaper(orderLacks(ITEMS), { tax: "받음" })).toBe("biz");
  });
  it("lacks-13 서류를 받으면 아직 안 받은 다음 서류를 연다", () => {
    const lines = orderLacks(ITEMS);
    const start = { pick: null, got: null };
    expect(openPaper(lines, {}, start)).toBe("tax");
    expect(openPaper(lines, { tax: "받음" }, { pick: "tax", got: "tax" })).toBe("biz");
    expect(openPaper(lines, { biz: "받음" }, { pick: "biz", got: "biz" })).toBe("tax");
    expect(openPaper(lines, { tax: "받음", biz: "받음" }, { pick: "biz", got: "biz" })).toBe("");
    // 모두 닫아 둔 것도 고른 것이다.
    expect(openPaper(lines, {}, { pick: "", got: null })).toBe("");
  });
  it("lacks-13 저장이 끝나기 전이거나 실패했으면 보던 서류를 닫지 않는다", () => {
    expect(openPaper(orderLacks(ITEMS), {}, { pick: "biz", got: "biz" })).toBe("biz");
  });
  it("lacks-09 저장하는 동안에는 표시하고 끝내는 단추를 모두 잠근다", () => {
    const base = { laterDay: "2026-12-30", onLater: () => {} };
    const labels = (html: string) => [...html.matchAll(/<button(?=[^>]* disabled="")[^>]*>(.*?)<\/button>/g)].map((m) => text(m[1]));
    expect(labels(mark({ ...base, busy: true }))).toEqual([ASK.ask.good, ASK.ask.bad, "받았어요", "받았어요", "저장하는 중", "못 받은 것은 12월 30일에 확인하기"]);
    expect(labels(mark({ value: { dup: ASK.ask.bad }, busy: true }))).toContain("이 정책 끝내기");
    expect(labels(mark({ value: ALL }))).toEqual([]);
  });
  it("lacks-14 받는 차례를 번호와 연결선으로 보이고, 없으면 없다고 한다", () => {
    const html = row({ open: true });
    expect(text(html)).toContain(TAX_PAPER.how.map((t, i) => `${i + 1}${t}`).join(""));
    expect(count(html, "top-7 w-0.5")).toBe(2);
    expect(text(row({ item: { ...TAX, paper: { ...TAX_PAPER, how: [] } }, open: true }))).toContain("받는 방법은 아직 자료에 없음");
  });
  it("lacks-15 서류 그림에 이름과 볼 글자를 파랗게 보이고, 글자가 없으면 그림을 만들지 않는다", () => {
    const html = row({ open: true });
    expect(html).toContain('aria-label="국세 완납증명에서 볼 곳: 회사 이름, 유효기간"');
    expect(html).toContain('text-accent-600">회사 이름</span>');
    expect(html).toContain("sm:grid-cols-[minmax(0,1fr)_252px]");
    const none = row({ item: { ...TAX, paper: { ...TAX_PAPER, look: [] } }, open: true });
    expect(none).not.toContain("<figure");
    expect(text(none)).toContain("맞는 서류인지 볼 글자는 아직 자료에 없음");
  });
  it("lacks-16 그림 아래에 맞는 서류를 가리는 말이 있다", () => {
    expect(text(row({ open: true }))).toContain("파란 글자가 모두 보이면 맞는 서류입니다.");
  });
  it("lacks-17 안 되는 답을 고르면 빨간 글로 알린다", () => {
    const warn = "「받았다고 함」이면 이 정책은 신청할 수 없습니다. 다음 정책을 준비하세요.";
    const html = mark({ value: { dup: ASK.ask.bad } });
    expect(text(html)).toContain(warn);
    expect(html).toContain("text-status-rose-text");
    expect(text(mark({ value: { dup: ASK.ask.good } }))).not.toContain(warn);
    expect([badAnswer(ITEMS, { dup: ASK.ask.bad }), badAnswer(ITEMS, { dup: ASK.ask.good })]).toEqual([ASK.ask.bad, undefined]);
  });
  it("lacks-18 안 되는 답이면 끝내기 단추를 바꾸고 그 답을 까닭으로 넘긴다", () => {
    const t = text(mark({ value: { dup: ASK.ask.bad } }));
    expect(t).toContain("이 정책 끝내기");
    expect(t).not.toContain("신청하기");
    const calls: unknown[] = [];
    press(LackFoot({ bad: ASK.ask.bad, label: "신청하기", later: null, onFinish: (bad) => calls.push(bad) }), "이 정책 끝내기");
    expect(calls).toEqual([ASK.ask.bad]);
  });
  it("lacks-19 다 받기 전에는 잠그고 까닭을 적으며 잠근 까닭이 먼저다", () => {
    const wait = "모두 받으면 「신청하기」가 바로 이어집니다.";
    expect(mark()).toContain('disabled=""');
    expect(text(mark())).toContain(wait);
    const locked = text(mark({ lock: "카톡을 먼저 보내세요." }));
    expect(locked).toContain("카톡을 먼저 보내세요.");
    expect(locked).not.toContain(wait);
    expect(mark({ value: ALL })).not.toContain('disabled=""');
    expect([finishWhy("잠금", 3, 3), finishWhy(undefined, 2, 3), finishWhy(undefined, 3, 3)]).toEqual(["잠금", wait, undefined]);
  });
  it("lacks-20 못 받은 것은 정한 날에 확인하는 단추를 보인다", () => {
    const later = "못 받은 것은 12월 30일에 확인하기";
    const base = { laterDay: "2026-12-30", onLater: () => {} };
    expect(text(mark(base))).toContain(later);
    for (const over of [{ lock: "잠금" }, { value: ALL }, { laterDay: null }, { onLater: undefined }]) expect(text(mark({ ...base, ...over }))).not.toContain("못 받은 것은");
    expect([showLater(undefined, 1, 3, "2026-12-30"), showLater(undefined, 1, 3, undefined)]).toEqual([true, false]);
    let pressed = 0;
    const foot = LackFoot({ label: "신청하기", later: "2026-12-30", onFinish: () => {}, onLater: () => (pressed += 1) });
    clickables(foot).at(-1)?.onClick?.();
    expect(pressed).toBe(1);
  });
  it("lacks-21 물어볼 것이 먼저, 서류는 받은 차례다", () => {
    expect(orderLacks(ITEMS).map((x) => x.id)).toEqual(["dup", "tax", "biz"]);
    const t = text(draw());
    expect(t.indexOf(ASK.name)).toBeLessThan(t.indexOf(TAX.name));
    expect(t.indexOf(TAX.name)).toBeLessThan(t.indexOf(BIZ.name));
  });
  it("lacks-22 서류에는 받는 곳, 받는 차례, 볼 글자가 있고 모르면 모른다고 한다", () => {
    const t = text(row({ open: true }));
    for (const part of ["홈택스에서 받습니다.", ...TAX_PAPER.how, ...TAX_PAPER.look]) expect(t).toContain(part);
    const none = text(row({ item: { ...TAX, why: null, paper: null }, open: true }));
    for (const part of ["받는 곳 확인 필요", "받는 방법은 아직 자료에 없음", "맞는 서류인지 볼 글자는 아직 자료에 없음"]) expect(none).toContain(part);
  });
  it("lacks-23 서류 줄은 짧은 이름이 아니라 서류 이름을 쓴다", () => {
    expect(TAX.short).not.toBe(TAX.name);
    expect(text(mark())).toContain(TAX.name);
    expect(text(mark())).not.toContain(TAX.short);
  });
  it("rules-25 모르는 조건에는 물을 질문과 좋은 답·안 되는 답이 있다", () => {
    const t = text(row({ item: ASK, onValue: () => {} }));
    for (const part of [ASK.ask.q, ASK.ask.good, ASK.ask.bad]) expect(t).toContain(part);
  });
  it("lacks-01 모자란 것이 없으면 빈 목록이라고 적는다", () => {
    expect(text(draw({ items: [] }))).toContain("더 물어보거나 받을 것이 자료에 없습니다. 조건 목록에서 확인하세요.");
  });
});

describe("받는 곳을 모르는 서류", () => {
  const due = "신청 마감 1월 5일(화)까지 필요합니다.";
  it("lacks-07 까닭과 기한을 꼭 적고, 까닭이 없으면 자료에 없다고 한다", () => {
    const given = text(draw({ items: [{ ...TAX, why: "밀린 세금이 없는지 봅니다.", paper: { ...TAX_PAPER, from: null } }], due }));
    for (const word of ["밀린 세금이 없는지 봅니다.", due, "받는 곳 확인 필요"]) expect(given).toContain(word);
    expect(text(draw({ items: [{ ...TAX, why: null, paper: null }], due }))).toContain("쓰는 까닭은 아직 자료에 없음");
  });
  it("lacks-22 안내가 없는 서류도 이름 · 까닭 · 기한이 보이고, 받는 곳을 아는 줄과 물어볼 것에는 기한을 적지 않는다", () => {
    const bare = text(row({ item: { ...TAX, why: null, paper: null }, due }));
    for (const word of [TAX.name, "쓰는 까닭은 아직 자료에 없음", due]) expect(bare).toContain(word);
    expect(text(draw({ due }))).not.toContain(due);
  });
});
