import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Button } from "@wedly/ui-shared/design/button";
import type { GuidePolicy, ScoreMonth } from "./guide-types";
import { manwon, ScoreView, SoonList, soonShown } from "./ScoreView";
import { FoldButton } from "./Split";

const TODAY = "2026-12-28";
const month = (at: string, sent: number | null, won: number | null, grant: number | null, fee: number | null): ScoreMonth => ({ month: at, sent, won, grant, fee });
const MONTHS = [month("2025-12", 1, 0, 0, null), month("2026-11", 4, 2, 27_000_000, 2_700_000), month("2026-12", 3, 1, 15_000_000, 1_000_000)];
const policy = (id: string, close: string | null): GuidePolicy => ({
  customerKey: id,
  customerName: `${id}상사`,
  bucketKey: "b1",
  name: `${id} 지원사업`,
  amount: null,
  close,
  closeNote: null,
  start: null,
  total: 0,
  lacks: [],
  allRead: true,
  step: 1,
  stepName: "조건 확인",
  blocked: null,
  jobId: null,
});
const twelve = Array.from({ length: 12 }, (_, i) => policy(`곳${i + 1}`, `2027-01-${String(12 - i).padStart(2, "0")}`));

const view = (months: ScoreMonth[] = MONTHS, soon: GuidePolicy[] | null = []) => renderToStaticMarkup(<ScoreView today={TODAY} months={months} soon={soon} onToday={() => {}} />);
const section = (html: string, label: string) => html.match(new RegExp(`<section aria-label="${label}"[^>]*>(.*?)</section>`))?.[1] ?? "";
const plain = (html: string) => html.replace(/<[^>]+>/g, "");
const items = (html: string) => [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((m) => m[1]);
const cards = (months?: ScoreMonth[]) => items(section(view(months), "이번 달 성과")).map(plain);
const soonSection = (soon: GuidePolicy[] | null) => section(view(MONTHS, soon), "2주 안에 마감하는 신청");
const table = (months?: ScoreMonth[]) => {
  const body = view(months).match(/<tbody[^>]*>(.*?)<\/tbody>/)?.[1] ?? "";
  return [...body.matchAll(/<tr([^>]*)>(.*?)<\/tr>/g)].map((row) => ({
    bold: row[1].includes("text-body-semibold"),
    cells: [...row[2].matchAll(/<(?:th|td)[^>]*>(.*?)<\/(?:th|td)>/g)].map((m) => m[1]),
  }));
};

type El = ReactElement<{ children?: ReactNode; onClick?: () => void }>;
const find = (node: ReactNode, type: unknown): El[] => {
  if (Array.isArray(node)) return node.flatMap((child: ReactNode) => find(child, type));
  if (!isValidElement<El["props"]>(node)) return [];
  return [...(node.type === type ? [node] : []), ...find(node.props.children, type)];
};

describe("이번 달 성과", () => {
  it("score-01 제목 아래 카드 네 장이 좁은 화면에서 두 줄로 선다", () => {
    const html = section(view(), "이번 달 성과");
    expect(html).toContain(">이번 달 성과</h2>");
    expect(html).toContain("grid-cols-2");
    expect(html).toContain("lg:grid-cols-4");
    expect(items(html)).toHaveLength(4);
  });
  it("score-02 신청한 정책은 이번 달 신청 건수와 그림이다", () => {
    expect(cards()[0]).toBe("신청한 정책3건");
    expect(items(section(view(), "이번 달 성과"))[0]).toContain("<svg");
  });
  it("score-03 선정된 정책 건수가 보이고 0은 0건이다", () => {
    expect(cards()[1]).toBe("선정된 정책1건");
    expect(cards([month("2026-12", 0, 0, 0, 0)])).toEqual(["신청한 정책0건", "선정된 정책0건", "고객이 받은 지원금0만 원", "입금된 성공보수0만 원"]);
  });
  it("score-04 지원금은 만 원으로 반올림하고 천 단위 쉼표를 찍는다", () => {
    expect(cards()[2]).toBe("고객이 받은 지원금1,500만 원");
    expect([manwon(12_345_000), manwon(14_999), manwon(10_000), manwon(0), manwon(9_999), manwon(1)]).toEqual(["1,235", "1", "1", "0", "1만 원 미만", "1만 원 미만"]);
  });
  it("score-05 성공보수는 만 원이고 기록이 없으면 단위 없이 「기록 없음」이다", () => {
    expect(cards()[3]).toBe("입금된 성공보수100만 원");
    expect(cards([month("2026-12", null, 1, 5_000, null)])).toEqual(["신청한 정책기록 없음", "선정된 정책1건", "고객이 받은 지원금1만 원 미만", "입금된 성공보수기록 없음"]);
    expect(cards([MONTHS[1]])).toEqual(["신청한 정책기록 없음", "선정된 정책기록 없음", "고객이 받은 지원금기록 없음", "입금된 성공보수기록 없음"]);
  });
  it("score-02 성과를 아직 읽지 못했으면 카드와 표 대신 그 말만 적고 마감 임박은 보인다", () => {
    const html = renderToStaticMarkup(<ScoreView today={TODAY} months={{ text: "성과를 읽지 못했습니다", retry: () => {} }} soon={[]} onToday={() => {}} />);
    expect(html).toContain("성과를 읽지 못했습니다");
    expect(html).toContain("다시 읽기");
    expect(html).not.toContain("기록 없음");
    expect(html).not.toContain("<table");
    expect(html).toContain("2주 안에 마감하는 신청");
  });
});

describe("2주 안에 마감하는 신청", () => {
  it("score-06 score-11 머리에 설명과 전체 건수가 있고 0건이면 까닭과 다음 할 일을 적는다", () => {
    const html = soonSection(twelve);
    expect(html).toContain("2주 안에 마감하는 신청");
    expect(html).toContain("먼저 끝내면 성과가 됩니다.");
    expect(html).toMatch(/<\/div><span[^>]*>12<\/span>/);
    const none = soonSection([]);
    expect(none).toContain("2주 안에 마감하는 신청이 없습니다");
    expect(none).toContain("오늘 할 일에서 다음 정책을 준비하세요.");
    expect(none).toContain("오늘 할 일로 가기");
    expect(none).not.toContain("모두 보기");
  });
  it("score-06 읽지 못했으면 0건과 다르게 적고 수는 적지 않는다", () => {
    const html = soonSection(null);
    expect(html).toContain("마감하는 신청을 읽지 못했습니다");
    expect(html).toContain("잠시 뒤 다시 열어 보세요.");
    expect(html).not.toContain("신청이 없습니다");
    expect(html).not.toContain(">0</span>");
    expect(html).toContain("오늘 할 일로 가기");
  });
  it("score-07 회사·정책·남은 날을 마감 순으로 보이고 많으면 열 건과 「모두 보기」다", () => {
    const rows = items(soonSection([policy("나중", "2027-01-05"), policy("먼저", "2026-12-30")])).map(plain);
    expect(rows).toEqual(["먼저상사먼저 지원사업2일 남음", "나중상사나중 지원사업8일 남음"]);
    expect(items(soonSection(twelve))).toHaveLength(10);
    expect(soonSection(twelve)).toContain("모두 보기");
    expect(soonSection(twelve.slice(0, 10))).not.toContain("모두 보기");
    expect(soonShown(twelve, false).map((x) => x.close)[0]).toBe("2027-01-01");
    expect(soonShown(twelve, true)).toHaveLength(12);
    expect(soonShown([policy("없음", null), policy("있음", "2027-01-05")], false).map((x) => x.customerKey)).toEqual(["있음", "없음"]);

    const open = renderToStaticMarkup(<SoonList today={TODAY} soon={twelve} all onAll={() => {}} onToday={() => {}} />);
    expect(items(open)).toHaveLength(12);
    expect(open).toContain("줄여 보기");
    const onAll = vi.fn();
    const buttons = find(SoonList({ today: TODAY, soon: twelve, all: false, onAll, onToday: () => {} }), FoldButton);
    buttons.find((b) => b.props.onClick === onAll)?.props.onClick?.();
    expect(onAll).toHaveBeenCalledTimes(1);
  });
  it("score-08 「오늘 할 일로 가기」를 누르면 밖에 알린다", () => {
    const onToday = vi.fn();
    const buttons = find(SoonList({ today: TODAY, soon: [], all: false, onAll: () => {}, onToday }), Button);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props.children).toBe("오늘 할 일로 가기");
    buttons[0].props.onClick?.();
    expect(onToday).toHaveBeenCalledTimes(1);
  });
});

describe("달마다 모은 성과", () => {
  it("score-09 머리와 돈의 단위를 적는다", () => {
    const html = section(view(), "달마다 모은 성과");
    expect(html).toContain("달마다 모은 성과");
    expect(html).toContain("돈은 만 원으로 적습니다.");
  });
  it("score-10 표는 최근 달부터이고 이번 달 줄만 굵다", () => {
    expect([...view().matchAll(/<th scope="col"[^>]*>([^<]+)<\/th>/g)].map((m) => m[1])).toEqual(["달", "신청", "선정", "지원금", "성공보수"]);
    expect(view()).toContain("table-fixed");
    expect(table()).toEqual([
      { bold: true, cells: ["12월", "3", "1", "1,500", "100"] },
      { bold: false, cells: ["11월", "4", "2", "2,700", "270"] },
      { bold: false, cells: ["2025년 12월", "1", "0", "0", "기록 없음"] },
    ]);
    expect(table([MONTHS[1]])[0]).toEqual({ bold: true, cells: ["12월", "기록 없음", "기록 없음", "기록 없음", "기록 없음"] });
  });
});
