import { isValidElement, type ReactElement, type ReactNode } from "react";
import { RiAlarmWarningLine, RiBillLine, RiCheckLine, RiFileTextLine } from "@remixicon/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GuideStep, StepNo } from "./guide-types";
import { Ring, Road } from "./Road";
import { StepWork } from "./StepWork";

const NAMES = ["조건 확인", "모자란 것 받기", "신청서 쓰기", "신청서 내기", "심사 기다리기", "약정 맺기", "융자금 받기", "성공보수 받기"];
const IDS = ["rules", "lacks", "form", "send", "wait", "promise", "cash", "fee"] as const;
const STEPS: GuideStep[] = IDS.map((id, i) => ({ id, name: NAMES[i], days: null, goal: "", todo: [], screen: null, careful: null }));

const STEP: GuideStep = {
  id: "form",
  name: "신청서 쓰기",
  days: "1시간",
  goal: "아래 그림의 번호대로 칸을 채웁니다.",
  todo: [
    { who: "us", text: "회사 이름을 적습니다." },
    { who: "owner", text: "본인 확인을 누릅니다." },
    { who: "agency", text: "서류를 봅니다." },
  ],
  screen: {
    title: "신청서",
    common: false,
    rows: [
      { kind: "field", name: "회사 이름", value: "새봄상사", mark: 1 },
      { kind: "news", name: "본인 확인", value: null, mark: 2 },
      { kind: "file", name: "근로계약서", value: null, mark: 3 },
      { kind: "money", name: "지원금", value: "+ 720만 원", mark: null },
      { kind: "button", name: "임시 저장", value: null, mark: null },
    ],
  },
  careful: "글자가 다르면 다시 내야 합니다.",
};

const road = (now: StepNo, at?: StepNo) => renderToStaticMarkup(<Road steps={STEPS} now={now} at={at} onPick={() => {}} />);
const items = (html: string) => html.split("<li").slice(1);
const work = (step: GuideStep = STEP, foot?: ReactNode) => renderToStaticMarkup(<StepWork step={step} n={3} foot={foot} />);
const figure = (html: string) => html.slice(html.indexOf("<figure"), html.indexOf("</figure>"));
const icon = (node: ReactElement) => renderToStaticMarkup(node);
const marks = (html: string) => [...html.matchAll(/rounded-full bg-accent-500[^"]*">(\d)<\/span>/g)].map((m) => Number(m[1]));

type Pressable = ReactElement<{ onClick?: () => void; children?: ReactNode }>;
/** 화면 없이 단추를 눌러 보려고 그려질 나무에서 단추를 모은다. */
function buttons(node: ReactNode): Pressable[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement(node)) return [];
  const el = node as Pressable;
  return [...(el.type === "button" ? [el] : []), ...buttons(el.props.children)];
}

describe("단계 길", () => {
  it("path-01 여덟 칸이 차례로 연결선과 함께 보인다", () => {
    const html = road(1);
    expect(html).toContain('aria-label="신청부터 받을 때까지"');
    expect(items(html)).toHaveLength(8);
    items(html).forEach((li, i) => expect(li).toContain(`>${NAMES[i]}</span>`));
    expect(html.match(/top-\[23px\]/g)).toHaveLength(7);
  });

  it("path-02 좁으면 네 칸 두 줄, 넓으면 여덟 칸 한 줄", () => {
    const html = road(1);
    expect(html).toContain("grid-cols-4");
    expect(html).toContain("sm:grid-cols-8");
    expect(items(html).map((li) => li.includes("max-sm:hidden"))).toEqual([false, false, false, false, true, false, false, false]);
  });

  it("path-03 지금 단계", () => {
    const html = road(3);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html.match(/지금 여기/g)).toHaveLength(1);
    expect(items(html)[2]).toContain("bg-accent-500 text-text-white");
    expect(items(html)[2]).toContain("text-body-2-semibold text-accent-600");
  });

  it("path-04 지난 단계", () => {
    const li = items(road(3));
    for (const past of li.slice(0, 2)) {
      expect(past).toContain("끝남");
      expect(past).toContain(icon(<RiCheckLine className="size-[18px]" />));
    }
    expect(li.map((x) => x.includes("bg-accent-300"))).toEqual([false, true, true, false, false, false, false, false]);
  });

  it("path-05 남은 단계", () => {
    const li = items(road(3));
    li.slice(3).forEach((x, i) => expect(x).toContain(`${i + 4}단계`));
    expect(li[7]).toContain(icon(<RiBillLine className="size-[18px]" />));
    expect(li[7]).not.toContain("끝남");
  });

  it("path-06 누르면 그 단계를 알리고, 보고 있는 단계만 눌림이다", () => {
    const html = road(3, 5);
    expect(items(html).map((li) => li.includes('aria-pressed="true"'))).toEqual([false, false, false, false, true, false, false, false]);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(7);
    expect(items(html)[4]).toContain("bg-pill-tab-blue-selected-background hover:bg-pill-tab-blue-selected-background");
    expect(road(3)).not.toContain("aria-pressed");
    const picked: StepNo[] = [];
    for (const b of buttons(Road({ steps: STEPS, now: 3, onPick: (n) => picked.push(n) }))) b.props.onClick?.();
    expect(picked).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("path-07 준비 고리는 비율만큼 그리고 읽기 이름을 단다", () => {
    const all = 2 * Math.PI * 34;
    const html = renderToStaticMarkup(<Ring done={3} total={5} />);
    expect(html).toContain('aria-label="준비된 것 5가지 가운데 3가지"');
    expect(html).toContain(">3/5<");
    expect(html).toContain("준비됨");
    expect(html).toContain(`stroke-dasharray="${(all * 3) / 5} ${all}"`);
    expect(renderToStaticMarkup(<Ring done={0} total={0} />)).not.toContain("NaN");
  });
});

describe("단계 하나", () => {
  it("path-08 제목은 몇 단계인지와 이름", () => {
    expect(work()).toMatch(/<h3[^>]*><span class="[^"]*text-accent-600[^"]*">3단계<\/span>신청서 쓰기<\/h3>/);
  });

  it("path-09 제목 아래 목표 한 줄", () => {
    expect(work()).toContain(">아래 그림의 번호대로 칸을 채웁니다.</p>");
  });

  it("path-10 걸리는 시간, 자료가 없으면 줄을 보이지 않는다", () => {
    expect(work()).toMatch(/걸리는 시간 <span[^>]*>1시간<\/span>/);
    expect(work({ ...STEP, days: null })).not.toContain("걸리는 시간");
  });

  it("path-11 할 일은 번호와 문장", () => {
    const list = work().match(/<ol[\s\S]*<\/ol>/)![0];
    expect(marks(list)).toEqual([1, 2, 3]);
    for (const t of STEP.todo) expect(list).toContain(t.text);
  });

  it("path-12 누가 할 일인지 색과 글자로 단다", () => {
    const li = items(work().match(/<ol[\s\S]*<\/ol>/)![0]);
    expect(li[0]).toMatch(/bg-status-blue-background[^>]*>담당자가 할 일</);
    expect(li[1]).toMatch(/bg-status-yellow-background[^>]*>대표님이 할 일</);
    expect(li[2]).toMatch(/bg-background-tertiary-default[^>]*>기관이 할 일</);
  });

  it("path-13 path-76 그림은 할 일 옆(좁으면 아래), 공통 그림이면 알린다", () => {
    expect(work()).toContain("sm:grid-cols-2");
    expect(work().indexOf("<figure")).toBeGreaterThan(work().indexOf("</ol>"));
    expect(work()).not.toContain("이 기관 화면은 아직 자료에 없음");
    const common = work({ ...STEP, screen: { ...STEP.screen!, common: true } });
    expect(common.indexOf("이 기관 화면은 아직 자료에 없음")).toBeGreaterThan(common.indexOf("</figure>"));
    expect(work({ ...STEP, screen: null })).not.toContain("<figure");
  });

  it("path-14 주의는 주황 상자에 그림과 문장", () => {
    const box = work().match(/<p class="[^"]*bg-status-orange-background[^"]*">[\s\S]*?<\/p>/)![0];
    expect(box).toContain(icon(<RiAlarmWarningLine aria-hidden className="mt-0.5 size-4 shrink-0 text-status-orange-text" />));
    expect(box).toContain("글자가 다르면 다시 내야 합니다.");
    expect(work({ ...STEP, careful: null })).not.toContain("bg-status-orange-background");
  });

  it("path-15 단추는 구분선 아래에 붙는다", () => {
    expect(work(STEP, <button type="button">신청했어요</button>)).toMatch(/border-t border-separator-border[^"]*"><button type="button">신청했어요/);
    expect(work()).not.toContain("border-t ");
  });

  it("path-16 그림 머리에 화면 이름", () => {
    expect(work()).toContain('<figure aria-label="신청서 그림"');
    expect(work()).toMatch(/<figcaption[^>]*>신청서<\/figcaption>/);
  });

  it("path-17 그림 줄 번호는 할 일 번호와 같은 모양·같은 숫자", () => {
    const html = work();
    expect(marks(figure(html))).toEqual([1, 2, 3]);
    const mark = /<span aria-hidden="true" class="[^"]*">1<\/span>/g;
    const found = html.match(mark)!;
    expect(found).toHaveLength(2);
    expect(found[0]).toBe(found[1]);
  });

  it("path-18 줄은 종류마다 모양이 다르다", () => {
    const li = items(figure(work()));
    expect(li).toHaveLength(5);
    expect(li[0]).toContain(">회사 이름</span>");
    expect(li[0]).toMatch(/text-body-2-semibold[^"]*">새봄상사</);
    expect(li[1]).toContain(">자료에 없음</span>");
    expect(li[2]).toContain(icon(<RiFileTextLine aria-hidden className="size-4 shrink-0 text-text-secondary" />));
    expect(li[2]).not.toContain("자료에 없음");
    expect(li[3]).toMatch(/text-headline-semibold[^"]*">\+ 720만 원</);
    expect(li[4]).toContain("border-accent-500");
  });

  it("path-18 서류 이름을 모르는 파일 줄은 자료에 없다고 적는다", () => {
    const step: GuideStep = { ...STEP, screen: { title: "서류 올리기", common: false, rows: [{ kind: "file", name: "필요한 서류", value: "자료에 없음", mark: 1 }] } };
    expect(figure(work(step))).toContain("필요한 서류");
    expect(figure(work(step))).toContain(">자료에 없음</span>");
  });
});
