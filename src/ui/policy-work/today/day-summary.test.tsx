// 「오늘 할 일」 맨 위 요약 — 남은 일, 끝낸 막대, 내 고객 네 칸, 할 일 종류 여섯 칸.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  RiCheckLine,
  RiFolderReceivedLine,
  RiPhoneLine,
  RiQuestionAnswerLine,
  RiSendPlaneLine,
  RiUserUnfollowLine,
  RiWallet3Line,
} from "@remixicon/react";
import { ProgressBar } from "@wedly/ui-shared/design/progress";
import { byTag, find, findAll, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import { DaySummary, type DaySummaryProps } from "./DaySummary";

const PROPS: DaySummaryProps = {
  left: 3,
  done: 2,
  cover: { all: 14, quiet: 2, today: 3, dated: 8, checking: 1 },
  counts: { quiet: 1, meet: 2, talk: 3, docs: 4, apply: 5, money: 6 },
  kind: null,
  onKind: () => {},
};
// 서버 그리기가 글 사이에 넣는 빈 주석은 지운다.
const html = (over: Partial<DaySummaryProps> = {}) => renderToStaticMarkup(<DaySummary {...PROPS} {...over} />).replaceAll("<!-- -->", "");
/** 누르고 속성을 읽을 때 쓴다. 진행 막대는 풀지 않고 받은 값 그대로 둔다. */
const mount = (over: Partial<DaySummaryProps> = {}) => mountTree(<DaySummary {...PROPS} {...over} />, { opaque: [ProgressBar] });
const plain = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const buttons = (markup: string): string[] => markup.match(/<button.*?<\/button>/g) ?? [];
const classOf = (node: { props: Record<string, unknown> } | undefined): string[] => String(node?.props.className ?? "").split(" ");

describe("요약 칸의 모양", () => {
  it("「오늘 전체」 칸에 제목, 진행 막대, 내 고객 네 칸, 할 일 종류가 이 차례로 있다 (summary-01)", () => {
    const markup = html();
    expect(markup).toContain('<section aria-label="오늘 전체"');
    const at = ["<h2", 'role="progressbar"', "<dl", 'aria-label="할 일 종류"'].map((mark) => markup.indexOf(mark));
    expect(at.every((one) => one >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("제목은 남은 일 수를 강조색으로 적고, 받은 값이 바뀌면 함께 바뀌며, 끝내면 되는 까닭을 적는다 (summary-02, summary-03)", () => {
    expect(html()).toContain('<span class="text-accent-600">3건</span>');
    expect(html({ left: 2 })).toContain('<span class="text-accent-600">2건</span>');
    expect(plain(html())).toContain("오늘 할 일 3건 이 일만 끝내면 오늘 챙길 고객을 모두 챙깁니다.");
  });

  it("끝낸 일 막대는 끝낸 수와 전체를 적고 길이가 그 비율이다 (summary-04)", () => {
    const markup = html();
    expect(markup).toContain('aria-label="오늘 끝낸 일"');
    expect(markup).toContain('aria-valuenow="2"');
    expect(markup).toContain('aria-valuemax="5"');
    expect(markup).toContain('aria-valuetext="2/5건"');
    expect(markup).toContain("translate:-60% 0");
    expect(plain(markup)).toContain("끝낸 일 2/5건");
  });

  it("남은 일도 끝낸 일도 없으면 0/0건과 빈 막대를 그린다 (summary-05)", () => {
    const markup = html({ left: 0, done: 0 });
    expect(markup).toContain('aria-valuetext="0/0건"');
    expect(markup).toContain('aria-valuemax="1"');
    expect(markup).toContain("translate:-100% 0");
  });

  it("내 고객 수와 네 묶음의 수를 이름과 함께 보인다 (summary-06, summary-07, summary-08, summary-09, summary-10, summary-11)", () => {
    const text = plain(html());
    expect(text).toContain("내 고객 14곳 모든 고객이 이 넷 가운데 하나에 꼭 들어갑니다.");
    expect(text).toContain("연락 끊긴 고객 2 곳 오늘 할 일이 있는 고객 3 곳 다음 날짜를 정한 고객 8 곳 AI가 정책을 확인하는 고객 1 곳");
  });

  it("칸마다 윗줄에 구분선이 있고 거꾸로 쌓아 큰 숫자가 위, 이름이 아래다 (summary-15)", () => {
    const cells = byTag(mount().tree, "dl")[0].kids.filter((kid) => typeof kid !== "string");
    expect(cells).toHaveLength(4);
    for (const cell of cells) {
      expect(classOf(cell)).toEqual(expect.arrayContaining(["flex", "flex-col-reverse", "border-t", "border-separator-border"]));
      expect(cell.kids.map((kid) => (typeof kid === "string" ? kid : kid.tag))).toEqual(["dt", "dd"]);
      expect(classOf(find(cell, (node) => node.tag === "dd"))).toContain("text-title-2-semibold");
    }
  });

  it("0은 흐리게, 연락 끊긴 고객만 경고색으로, 나머지는 본문색으로 적는다 (summary-12, summary-13, summary-14)", () => {
    const colors = (cover: DaySummaryProps["cover"]) =>
      byTag(mount({ cover }).tree, "dd").map((dd) => classOf(dd).filter((one) => /^text-(text|status)-/.test(one)));
    expect(colors({ all: 8, quiet: 2, today: 2, dated: 2, checking: 2 })).toEqual([["text-status-rose-text"], ["text-text-primary"], ["text-text-primary"], ["text-text-primary"]]);
    expect(colors({ all: 0, quiet: 0, today: 0, dated: 0, checking: 0 })).toEqual(Array(4).fill(["text-text-tertiary"]));
  });

  it("네 칸은 좁으면 두 칸씩, sm부터 한 줄이고, 큰 화면에서는 제목과 5대 6으로 나란하다 (summary-16, summary-17)", () => {
    const tree = mount().tree;
    expect(classOf(byTag(tree, "dl")[0])).toEqual(expect.arrayContaining(["grid", "grid-cols-2", "sm:grid-cols-4"]));
    const sheet = find(tree, (node) => classOf(node).includes("lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"));
    expect(sheet?.kids.map((kid) => (typeof kid === "string" ? kid : kid.tag))).toEqual(["div", "div"]);
  });
});

describe("할 일 종류", () => {
  it("여섯 칸이 정해진 차례로 저마다의 색 그림, 이름, 남은 수를 보인다 (summary-18, summary-19, summary-20, summary-21, summary-22, summary-23, summary-24)", () => {
    const want = [
      { text: "연락 끊긴 고객 1", icon: RiUserUnfollowLine, color: "rose" },
      { text: "인터뷰·피드백 2", icon: RiQuestionAnswerLine, color: "purple" },
      { text: "고객 연락 3", icon: RiPhoneLine, color: "blue" },
      { text: "서류 받기 4", icon: RiFolderReceivedLine, color: "orange" },
      { text: "정책 신청 5", icon: RiSendPlaneLine, color: "cyan" },
      { text: "심사·입금 6", icon: RiWallet3Line, color: "lime" },
    ];
    const got = buttons(html());
    expect(got.map(plain)).toEqual(want.map((one) => one.text));
    want.forEach((one, i) => {
      expect(got[i]).toContain(`bg-status-${one.color}-background text-status-${one.color}-text`);
      expect(got[i]).toContain(renderToStaticMarkup(<one.icon className="size-[18px]" />));
    });
  });

  it("0건인 종류는 회색 체크와 흐린 0이고 눌리지 않는다 (summary-25)", () => {
    const counts = { ...PROPS.counts, docs: 0 };
    const got = buttons(html({ counts }));
    expect(got).toHaveLength(6);
    expect(got[3]).toContain('disabled=""');
    expect(got[3]).toContain("bg-background-tertiary-default text-text-secondary");
    expect(got[3]).toContain(renderToStaticMarkup(<RiCheckLine className="size-[18px]" />));
    expect(got[3]).not.toContain(renderToStaticMarkup(<RiFolderReceivedLine className="size-[18px]" />));
    expect(got[3]).not.toContain("status-orange");
    expect(got[3]).toMatch(/text-text-tertiary">0<\/span>/);
    expect(got[2]).not.toContain('disabled=""');
  });

  it("누를 때마다 그 종류를 알리고, 고른 칸을 다시 눌러도 같은 종류를 알린다 (summary-26)", async () => {
    const onKind = vi.fn();
    const root = mount({ onKind, kind: "talk" });
    const all = byTag(root.tree, "button");
    await root.click(all[3]);
    await root.click(all[2]);
    expect(onKind.mock.calls).toEqual([["docs"], ["talk"]]);
  });

  it("고른 칸만 눌림 상태이고 강조색 테두리와 바탕이다 (summary-27)", () => {
    const all = byTag(mount({ kind: "talk" }).tree, "button");
    expect(all.map((one) => propOf(one, "aria-pressed"))).toEqual([false, false, true, false, false, false]);
    expect(classOf(all[2])).toEqual(expect.arrayContaining(["border-accent-500", "bg-pill-tab-blue-selected-background"]));
    expect(all.filter((one) => classOf(one).includes("border-accent-500"))).toHaveLength(1);
    expect(byTag(mount().tree, "button").map((one) => propOf(one, "aria-pressed"))).toEqual(Array(6).fill(false));
  });

  it("좁은 화면에서는 옆으로 미는 한 줄이고, 넓어지면 3칸과 6칸 격자다 (summary-28)", () => {
    const tree = mount().tree;
    const group = findAll(tree, (node) => node.props.role === "group")[0];
    expect(classOf(group)).toEqual(expect.arrayContaining(["flex", "snap-x", "overflow-x-auto", "sm:grid", "sm:grid-cols-3", "xl:grid-cols-6"]));
    for (const one of byTag(tree, "button")) expect(classOf(one)).toEqual(expect.arrayContaining(["snap-start", "shrink-0", "max-sm:min-w-[168px]", "min-h-14"]));
    expect(textOf(group)).toContain("연락 끊긴 고객");
  });
});
