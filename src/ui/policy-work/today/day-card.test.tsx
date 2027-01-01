// 할 일 카드와 「다 끝남」 칸 — 무엇이 어떤 차례로 보이고, 모르는 값은 어떻게 비우며, 일이 바뀌면 본문이 새로 서는지.
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

import { CUSTOMER_STAGES } from "../../../serve/policy-duty/today-types";
import { buttonsWith, mountTree, textOf } from "../../policy-deadline/test-kit";
import type { TalkNote } from "../kit/kit-types";
import { DayCard } from "./DayCard";
import { DayEnd } from "./DayEnd";
import type { DayCover, DayHead } from "./day-types";

const TODAY = "2026-12-28";
const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const headerOf = (html: string) => html.slice(html.indexOf("<header"), html.indexOf("</header>"));

const TALKS: TalkNote[] = [
  { id: "2", day: TODAY, how: "phone", text: "전화를 걸었지만 받지 않았습니다.", missed: true },
  { id: "1", day: "2026-12-24", how: "phone", text: "정책을 안내했습니다." },
];
const HEAD: DayHead = {
  id: "s1",
  kind: "talk",
  name: "예시디자인",
  field: "디자인 회사",
  people: 9,
  phone: null,
  title: "약속한 전화 하기",
  why: "월요일 통화에서 오늘 오후 2시에 다시 통화하기로 했습니다.",
  pill: { text: "오후 2시 약속", tone: "now" },
  stage: "guide",
  talks: TALKS,
  talksState: "ready",
  promise: "오늘 오후 2시에 다시 통화",
};
const draw = (over: Partial<DayHead> = {}, road?: boolean) =>
  renderToStaticMarkup(
    <DayCard head={{ ...HEAD, ...over }} today={TODAY} road={road} policies={<p>정책 자리</p>}>
      <p>일의 본문</p>
    </DayCard>,
  );

/** 본문이 스스로 쥔 값이 있는 일. 누를 때마다 표시한 수가 는다. */
function Tally() {
  const [count, setCount] = useState(0);
  return (
    <button type="button" onClick={() => setCount(count + 1)}>
      {`표시 ${count}개`}
    </button>
  );
}

describe("할 일 카드", () => {
  it("대표님이 직접 하실 일이 있으면 언제 무엇을 하는지 본문 아래에 모두 보이고, 없으면 자리도 없다", () => {
    const acts = [
      { key: "sign", when: "신청하기 전", name: "개인정보 동의서에 서명하기" },
      { key: "visit", when: "신청한 뒤", name: "은행에 직접 가서 약정하기" },
    ];
    const html = draw({ owner: { policy: "청년 창업 자금", acts } });
    expect(plain(html)).toContain(
      "대표님이 직접 하실 일 2가지 청년 창업 자금 · 담당자가 대신할 수 없는 일이라 미리 말씀드립니다. 신청하기 전 개인정보 동의서에 서명하기 신청한 뒤 은행에 직접 가서 약정하기",
    );
    expect(html.indexOf("일의 본문")).toBeLessThan(html.indexOf("대표님이 직접 하실 일"));
    expect(draw({ owner: { policy: "청년 창업 자금", acts: [] } })).toBe(draw());
  });

  it("머리에는 큰 종류 그림, 고객 이름과 업종·직원 수, 큰 제목, 꼬리표, 까닭이 차례로 보인다 (card-07, card-08, card-09, card-10, card-12, card-14)", () => {
    const header = headerOf(draw());
    expect(plain(header)).toBe("예시디자인 디자인 회사, 직원 9명 약속한 전화 하기 오후 2시 약속 월요일 통화에서 오늘 오후 2시에 다시 통화하기로 했습니다.");
    expect(header).toContain("size-10");
    expect(header).toContain("text-title-1-semibold");
    expect(header).toContain("sm:pl-[52px]");
  });
  it("담당 배정과 기업상태표 인터뷰 단계에서는 직원 수를 적지 않는다 (card-10, card-11)", () => {
    expect((["assigned", "interview"] as const).map((stage) => plain(headerOf(draw({ stage }))).includes("직원"))).toEqual([false, false]);
    expect(plain(headerOf(draw({ stage: "feedback" })))).toContain("디자인 회사, 직원 9명");
  });
  it("업종이나 직원 수를 모르면 그 글만 빠진다 (card-09)", () => {
    expect(plain(headerOf(draw({ field: null, people: null })))).toMatch(/^예시디자인 약속한 전화 하기/);
    expect(plain(headerOf(draw({ field: null })))).toMatch(/^예시디자인 직원 9명 약속한 전화 하기/);
    expect(plain(headerOf(draw({ people: null })))).toMatch(/^예시디자인 디자인 회사 약속한 전화 하기/);
  });
  it("꼬리표 색은 급한 정도를 따르고, 꼬리표가 없으면 그리지 않는다 (card-13)", () => {
    const colorOf = (tone: "now" | "late" | "soon" | "plain" | "new") => /<span class="([^"]*)">꼬리<\/span>/.exec(draw({ pill: { text: "꼬리", tone } }))?.[1] ?? "";
    expect(colorOf("now")).toContain("bg-status-blue-background");
    expect(colorOf("late")).toContain("bg-status-rose-background");
    expect(colorOf("soon")).toContain("bg-status-yellow-background");
    expect(colorOf("plain")).toContain("bg-background-tertiary-default");
    expect(colorOf("new")).toContain("bg-status-blue-background");
    expect(headerOf(draw({ pill: null }))).not.toContain("whitespace-nowrap");
  });
  it("고객 단계 길은 서버의 단계 이름을 차례 번호로 바꿔 지금 자리를 보인다 (card-15, card-32)", () => {
    expect(CUSTOMER_STAGES.map((stage) => /\d\/7단계/.exec(plain(draw({ stage })))?.[0])).toEqual(["1/7단계", "2/7단계", "3/7단계", "4/7단계", "5/7단계", "6/7단계", "7/7단계"]);
    expect(plain(draw())).toContain("정책 안내 4/7단계");
  });
  it("여덟 단계 지도를 본문이 그리는 일과 단계를 모르는 고객에게는 일곱 단계 길이 없다 (card-16)", () => {
    expect(draw({}, true)).not.toContain("고객이 지금 있는 단계");
    expect(draw({ stage: null })).not.toContain("고객이 지금 있는 단계");
  });
  it("고객 단계, 정책 자리, 지난번 이야기, 본문, 나눈 이야기 전체가 이 차례로 놓인다 (card-06, card-17, card-20, card-23)", () => {
    const html = draw();
    expect(html.startsWith('<div id="job"')).toBe(true);
    expect(html.match(/id="job"/g)).toHaveLength(1);
    expect(html.match(/aria-label="지금 할 일"/g)).toHaveLength(1);
    const at = ["고객이 지금 있는 단계", "정책 자리", "지난번 이야기", "일의 본문", "</article>", "지금까지 나눈 이야기"].map((piece) => html.indexOf(piece));
    expect(Math.min(...at)).toBeGreaterThan(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it("지난번 이야기는 받은 날짜로 적고 받지 않은 전화는 건너뛴다 (card-36, card-37)", () => {
    expect(plain(draw())).toContain("지난번 이야기 12월 24일 전화 정책을 안내했습니다. 고객과 한 약속 오늘 오후 2시에 다시 통화");
  });
  it("이야기가 한 건 이하면 나눈 이야기 전체 상자가 없다 (card-23, card-38)", () => {
    expect(draw({ talks: [TALKS[1]] })).not.toContain("지금까지 나눈 이야기");
    const none = draw({ talks: [] });
    expect(none).not.toContain("지금까지 나눈 이야기");
    expect(plain(none)).toContain("아직 나눈 이야기가 없습니다. 이번이 첫 연락입니다.");
  });
  it("이야기를 읽는 중이면 읽는 중이라고 하고 첫 연락이라고 하지 않는다 (card-38, card-39)", () => {
    const text = plain(draw({ talksState: "loading", talks: [] }));
    expect(text).toContain("지난번 이야기 불러오는 중입니다. 고객과 한 약속 오늘 오후 2시에 다시 통화");
    expect(text).not.toContain("아직 나눈 이야기가 없습니다");
    expect(text).not.toContain("첫 연락");
  });
  it("이야기를 읽지 못했으면 읽지 못했다고 하고 이야기가 없다고 하지 않는다 (card-38)", () => {
    const text = plain(draw({ talksState: "failed", talks: [] }));
    expect(text).toContain("지난번 이야기 연락 기록을 읽지 못했습니다. 화면을 새로 고쳐 주세요.");
    expect(text).not.toContain("아직 나눈 이야기가 없습니다");
    expect(text).not.toContain("불러오는 중");
  });
  it("어느 고객인지 모르는 약속은 첫 연락이라고도, 못 읽었다고도 하지 않는다", () => {
    const text = plain(draw({ talksState: "nobody", talks: [] }));
    expect(text).toContain("지난번 이야기 어느 고객인지 정하면 나눈 이야기가 여기에 나옵니다. 고객과 한 약속 오늘 오후 2시에 다시 통화");
    expect(text).not.toContain("첫 연락");
    expect(text).not.toContain("읽지 못했습니다");
  });
  it("다른 일로 바꾸면 앞 일 본문에서 표시한 것이 남지 않는다 (card-18)", async () => {
    const card = (id: string) => (
      <DayCard head={{ ...HEAD, id }} today={TODAY} policies={null}>
        <Tally />
      </DayCard>
    );
    const root = mountTree(card("s1"));
    await root.click(buttonsWith(root.tree, "표시 0개")[0]);
    root.update(card("s1"));
    expect(textOf(root.tree)).toContain("표시 1개");
    root.update(card("s2"));
    expect(textOf(root.tree)).toContain("표시 0개");
  });
});

describe("다 끝남", () => {
  const COVER: DayCover = { all: 15, quiet: 0, today: 9, dated: 12, checking: 3 };

  it("체크 그림과 제목, 남은 고객 수, 가득 찬 막대를 보인다 (card-29, card-30, card-31)", () => {
    const html = renderToStaticMarkup(<DayEnd cover={COVER} again={null} />);
    expect(html.startsWith('<div id="job"')).toBe(true);
    expect(html).toContain('aria-label="오늘 할 일 끝"');
    expect(html).toContain("<svg");
    expect(plain(html)).toBe("오늘 할 일을 모두 끝냈습니다 내 고객 15곳 가운데 12곳은 다음 날짜를 정했습니다. 3곳은 AI가 맞는 정책을 확인하고 있습니다.");
    expect(html).toContain("translate:0% 0");
  });
  it("AI가 확인 중인 고객이 없으면 시안처럼 0곳이라고 적는다 (card-30)", () => {
    expect(plain(renderToStaticMarkup(<DayEnd cover={{ ...COVER, checking: 0 }} again={null} />))).toContain("0곳은 AI가 맞는 정책을 확인하고 있습니다.");
  });
  const ended = (quiet: number, again: { day: string; more: boolean } | null) => plain(renderToStaticMarkup(<DayEnd cover={{ ...COVER, quiet }} again={again} />));
  const LAST = "3곳은 AI가 맞는 정책을 확인하고 있습니다.";

  it("연락 끊긴 고객이 있으면 다시 전화할 날을 덧붙인다", () => {
    expect(ended(2, { day: "2026-12-29", more: false })).toContain(`${LAST} 연락 끊긴 고객 2곳에는 12월 29일에 다시 전화합니다.`);
  });
  it("다시 전화할 날이 여럿이면 첫날부터라고 적는다", () => {
    expect(ended(3, { day: "2027-01-04", more: true })).toContain(`${LAST} 연락 끊긴 고객 3곳에는 1월 4일부터 다시 전화합니다.`);
  });
  it("다시 전화할 날을 모르면 다음 근무일이라고 적는다", () => {
    expect(ended(1, null)).toContain(`${LAST} 연락 끊긴 고객 1곳에는 다음 근무일에 다시 전화합니다.`);
  });
  it("연락 끊긴 고객이 없으면 그 문장이 없다", () => {
    expect(ended(0, { day: "2026-12-29", more: false }).endsWith(LAST)).toBe(true);
  });
});
