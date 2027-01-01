import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ButtonProps } from "@wedly/ui-shared/design/button";
import { citeText, PoliciesView, statusOf } from "./PoliciesView";
import type { GuideLack, GuideSource, PolicyLine, PolicyPage } from "./guide-types";
import { readyFirst } from "./verdict";

// jsdom 없이 누름을 재려고, 그려진 단추와 고르는 줄의 받은 값을 모아 둔다.
const seen = vi.hoisted(() => ({ buttons: [] as unknown[], rows: [] as unknown[] }));
vi.mock("@wedly/ui-shared/design/button", async (importOriginal) => {
  const real = await importOriginal<typeof import("@wedly/ui-shared/design/button")>();
  return {
    ...real,
    Button: (props: ButtonProps) => {
      seen.buttons.push(props);
      return real.Button(props);
    },
  };
});
vi.mock("./Split", async (importOriginal) => {
  const real = await importOriginal<typeof import("./Split")>();
  return {
    ...real,
    PickRow: (props: Parameters<typeof real.PickRow>[0]) => {
      seen.rows.push(props);
      return real.PickRow(props);
    },
  };
});

const TODAY = "2026-12-28";
type Row = NonNullable<PolicyPage["customers"]>[number];

const line = (over: Partial<PolicyLine> = {}): PolicyLine => ({ bucketKey: "p1", name: "청년 일자리 지원금", close: "2026-12-30", closeNote: null, customers: 3, ...over });
const lack = (id: string): GuideLack => ({ id, kind: "paper", short: id, name: id, why: null, paper: null });
const who = (over: Partial<Row> = {}): Row => ({
  customerKey: "a",
  customerName: "가나상사",
  field: "식품 제조",
  bucketKey: "p1",
  name: "청년 일자리 지원금",
  amount: "최대 720만 원",
  close: "2026-12-30",
  closeNote: null,
  start: null,
  total: 4,
  lacks: [lack("l1")],
  allRead: true,
  step: 2,
  stepName: "모자란 것 채우기",
  blocked: null,
  jobId: null,
  ...over,
});
const source: GuideSource = {
  key: "s1",
  kind: "공고",
  name: "청년일자리 도약장려금 사업 시행 공고",
  short: "청년 공고",
  by: null,
  no: null,
  day: null,
  read: null,
  unread: null,
  unreadFiles: null,
  url: null,
  checkedOn: null,
};
const page = (over: Partial<PolicyPage> = {}): PolicyPage => ({
  line: line(),
  amount: "최대 720만 원",
  papers: ["사업자등록증", "4대 보험 명부"],
  rules: [
    { id: "r1", q: "직원이 5명 넘나요?", plain: "사장을 뺀 사람 수입니다.", plainByAi: false, cite: { source: "s1", at: "7쪽", quote: null } },
    { id: "r2", q: "밀린 세금이 없나요?", plain: null, plainByAi: false, cite: null },
  ],
  sources: [source],
  customers: [who()],
  ...over,
});
const actions = { openJob: vi.fn(), openPath: vi.fn(), makeJob: vi.fn(async () => null) };

type Props = Parameters<typeof PoliciesView>[0];
const render = (over: Partial<Props> = {}) =>
  renderToStaticMarkup(
    <PoliciesView today={TODAY} policies={[line()]} picked="p1" onPick={() => {}} page={{ state: "ready", value: page() }} actions={actions} {...over} />,
  );
const ready = (over: Partial<PolicyPage> = {}) => render({ page: { state: "ready", value: page(over) } });

beforeEach(() => {
  seen.buttons.length = 0;
  seen.rows.length = 0;
  vi.clearAllMocks();
});

describe("정책 목록", () => {
  it("policies-01 제목 · 안내가 있고 줄은 받은 차례 그대로다", () => {
    const rows = [
      line({ bucketKey: "e", name: "빠른것", close: "2026-12-29" }),
      line({ bucketKey: "f", name: "늦은것", close: "2027-02-01" }),
      line({ bucketKey: "n", name: "마감없음", close: null }),
      line({ bucketKey: "o", name: "접수끝난것", close: "2026-12-20" }),
    ];
    const html = render({ policies: rows, picked: null });
    expect(html).toContain("마감이 가까운 차례입니다.");
    const places = rows.map((x) => html.indexOf(x.name));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(html).toContain("lg:max-h-[760px] lg:overflow-y-auto");
  });

  it("policies-02 줄마다 이름 · 맞는 고객 수 · 남은 날, 마감이 없으면 까닭", () => {
    const html = render({ picked: null });
    for (const text of ["청년 일자리 지원금", "맞는 고객 3곳", "2일 남음"]) expect(html).toContain(text);
    expect(render({ picked: null, policies: [line({ close: null, closeNote: "예산이 떨어지면 끝남" })] })).toContain("예산이 떨어지면 끝남");
    expect(render({ picked: null, policies: [line({ close: null })] })).toContain("자료에 없음");
  });

  it("policies-02 맞는 고객 수를 읽지 못했으면 0곳이라고 하지 않는다", () => {
    const html = render({ picked: null, policies: [line({ customers: null })] });
    expect(html).toContain("맞는 고객 수 자료에 없음");
    expect(html).not.toContain("곳</span>");
  });

  it("policies-02 줄을 누르면 그 정책을 고른다", () => {
    const onPick = vi.fn();
    render({ onPick });
    (seen.rows as { onClick: () => void }[])[0].onClick();
    expect(onPick).toHaveBeenCalledWith("p1");
  });

  it("policies-01 정책이 0개면 까닭을 적는다", () => {
    const html = render({ policies: [], picked: null });
    expect(html).toContain("고객에게 맞는 정책이 아직 없습니다");
    expect(html).toContain("AI가 확인을 마치면 마감이 가까운 차례로 나옵니다.");
  });

  it("policies-01 고르기 전 · 불러오는 중 · 못 읽음", () => {
    expect(render({ picked: null })).toContain("왼쪽에서 정책을 고르세요");
    expect(render({ page: { state: "loading" } })).toContain("불러오는 중입니다");
    const retry = vi.fn();
    expect(render({ page: { state: "error", retry } })).toContain("내용을 읽지 못했습니다");
    (seen.buttons as ButtonProps[]).find((b) => b.children === "다시 읽기")?.onClick?.({} as never);
    expect(retry).toHaveBeenCalled();
  });
});

describe("정책 내용", () => {
  it("policies-03 이름 큰 제목 · 받을 수 있는 돈 · 신청 마감", () => {
    const html = ready();
    expect(html).toMatch(/<h2[^>]*>청년 일자리 지원금<\/h2>/);
    for (const text of ["받을 수 있는 돈", "최대 720만 원", "신청 마감", "12월 30일(수)", "2일 남음"]) expect(html).toContain(text);
    expect(ready({ amount: null })).toContain("자료에 없음");
    expect(ready({ line: line({ close: null, closeNote: "예산이 떨어지면 끝남" }) })).toContain("예산이 떨어지면 끝남");
  });

  it("policies-04 필요한 서류 수와 이름, 0개면 그렇다고 적는다", () => {
    const html = ready();
    for (const text of ["필요한 서류 2개", "사업자등록증", "4대 보험 명부"]) expect(html).toContain(text);
    expect(ready({ papers: [] })).toContain("필요한 서류가 아직 자료에 없습니다");
  });

  it("policies-04 긴 서류 이름은 칸 안에서 줄을 바꾼다 — 카드 밖으로 나가지 않는다", () => {
    const long = "전년도 수출실적증명서(한국무역협회 또는 거래 은행이 발급한 것) [선택]";
    const html = ready({ papers: [long] });
    const chip = html.match(new RegExp(`<span class="([^"]*)">${long.replace(/[()[\]]/g, "\\$&")}</span>`))![1]!.split(" ");
    expect(chip).toEqual(expect.arrayContaining(["max-w-full", "whitespace-normal"]));
    expect(chip).not.toContain("whitespace-nowrap");
  });

  it("policies-05 조건 수와 읽은 문서 수를 적는다", () => {
    const html = ready();
    expect(html).toContain("신청 조건 2가지");
    expect(html).toContain("AI가 문서 1개를 읽고 고객마다 하나씩 맞춰 봅니다. 조건마다 어느 문서의 어디에 적혀 있는지 함께 나옵니다.");
    const none = ready({ rules: [] });
    expect(none).toContain("신청 조건이 아직 자료에 없습니다. AI가 읽기를 마치면 여기에 나옵니다.");
    expect(none).not.toContain("0가지");
  });

  it("policies-06 조건마다 질문 · 쉬운 뜻 · 근거가 두 칸으로 보인다", () => {
    const html = ready();
    for (const text of ["직원이 5명 넘나요?", "사장을 뺀 사람 수입니다.", "근거: 청년일자리 도약장려금 사업 시행 공고 7쪽", "근거: 자료에 없음"]) expect(html).toContain(text);
    expect(html).toContain("grid gap-x-8 sm:grid-cols-2");
  });

  it("policies-06 근거는 문서 전체 이름과 자리다", () => {
    expect(citeText({ source: "s1", at: null, quote: null }, [source])).toBe(source.name);
    expect(citeText({ source: "x", at: "1쪽", quote: null }, [source])).toBe("자료에 없음");
    expect(citeText(null, [source])).toBe("자료에 없음");
  });

  it("policies-07 맞는 고객 머리와 차례", () => {
    const rows = [
      who({ customerKey: "blocked", blocked: "접수가 끝났습니다.", lacks: [] }),
      who({ customerKey: "sent", step: 5, lacks: [] }),
      who({ customerKey: "two", lacks: [lack("1"), lack("2")] }),
      who({ customerKey: "none", lacks: [] }),
    ];
    expect(readyFirst(rows).map((c) => c.customerKey)).toEqual(["none", "two", "sent", "blocked"]);
    const html = ready({ customers: rows });
    expect(html).toContain("이 정책에 맞는 고객");
    expect(html).toContain("준비가 많이 된 고객이 위에 있습니다.");
    expect(html).toContain(">4</span>");
  });

  it("policies-08 줄마다 이름 · 업종 · 준비 막대 · 꼬리표 · 「자세히 보기」", () => {
    const html = ready();
    for (const text of ["가나상사", "식품 제조", "준비된 것", "3/4", "1가지 더 필요", "자세히 보기"]) expect(html).toContain(text);
    expect(ready({ customers: [who({ total: 0, lacks: [] })] })).toContain("조건이 아직 자료에 없음");
  });

  it("policies-08 모자란 것이 전체 수보다 많아도 준비된 것은 0보다 작아지지 않는다", () => {
    expect(ready({ customers: [who({ total: 1, lacks: [lack("1"), lack("2")] })] })).toContain(">0/1</span>");
  });

  it("policies-07 맞는 고객이 0곳이면 0과 함께 까닭과 다음에 할 일을 적는다", () => {
    const html = ready({ customers: [] });
    expect(html).toContain(">0</span>");
    expect(html).toContain("이 정책에 맞는 고객이 아직 없습니다. AI가 확인을 마치면 여기에 나옵니다. 그동안 다른 정책을 준비하세요.");
  });

  it("policies-07 맞는 고객을 읽지 못했으면 0건과 다르게 적고 수는 적지 않는다", () => {
    const html = ready({ customers: null });
    expect(html).toContain("이 정책에 맞는 고객을 읽지 못했습니다. 잠시 뒤 다시 열어 보세요.");
    expect(html).not.toContain("맞는 고객이 아직 없습니다");
    expect(html).not.toContain(">0</span>");
    expect(ready({ customers: [] })).toContain(">0</span>");
  });

  it("policies-06 쉬운 뜻이 없으면 원문 문장을 감싸 보이고, AI가 푼 뜻에는 그렇다고 적는다", () => {
    const html = ready({
      rules: [
        { id: "a", q: "질문 하나", plain: "사장을 뺀 사람 수입니다.", plainByAi: true, cite: null },
        { id: "b", q: "질문 둘", plain: null, plainByAi: true, cite: { source: "s1", at: "7쪽", quote: "상시 근로자 5인 이상" } },
      ],
    });
    expect(html).toContain("「상시 근로자 5인 이상」");
    expect(html.split("AI가 쉽게 푼 글")).toHaveLength(2);
  });

  it("policies-08 조건 수를 모르면 막대 대신 볼 곳을 적고, 모자란 것을 알거나 이미 신청했으면 「자료에 없음」", () => {
    const html = ready({ customers: [who({ total: null, lacks: [] })] });
    expect(html).toContain("자세히 보기에서 확인");
    expect(html).toContain("조건 확인 필요");
    expect(html).not.toContain("준비된 것<span");
    for (const over of [{ total: null }, { total: null, lacks: [], step: 5 as const }]) {
      const known = ready({ customers: [who(over)] });
      expect(known).toMatch(/<span class="[^"]*">자료에 없음<\/span>/);
      expect(known).not.toContain("자세히 보기에서 확인");
    }
  });

  it("policies-07 맞는 고객이 많으면 앞의 열 곳과 「모두 보기」이고, 머리에는 전체 수를 적는다", () => {
    const many = Array.from({ length: 11 }, (_, i) => who({ customerKey: `k${i}`, customerName: `상사${i}` }));
    const html = ready({ customers: many });
    expect(html).toContain(">11</span>");
    expect(html.match(/ 자세히 보기"/g)).toHaveLength(10);
    expect(html).toContain("모두 보기");
    expect(ready({ customers: many.slice(0, 10) })).not.toContain("모두 보기");
  });

  it("policies-09 조건이 안 맞으면 「신청 못 함」 빨강", () => {
    expect(statusOf(who({ blocked: "업종이 다릅니다", step: 6 }))).toEqual({ text: "신청 못 함", color: "rose" });
    expect(ready({ customers: [who({ blocked: "업종이 다릅니다" })] })).toMatch(/<span class="[^"]*bg-status-rose-background[^"]*">신청 못 함<\/span>/);
  });

  it("policies-10 신청한 고객은 지금 단계 이름 연두", () => {
    expect(statusOf(who({ step: 5, stepName: "심사 기다리기" }))).toEqual({ text: "심사 기다리기", color: "lime" });
  });

  it("policies-11 모자란 고객은 「{n}가지 더 필요」 회색", () => {
    expect(statusOf(who({ lacks: [lack("1"), lack("2")], allRead: false }))).toEqual({ text: "2가지 더 필요", color: "neutral" });
  });

  it("policies-12 다 갖추면 「신청할 차례」 파랑, 공고를 다 못 읽었으면 「조건 확인 필요」", () => {
    expect(statusOf(who({ lacks: [] }))).toEqual({ text: "신청할 차례", color: "blue" });
    expect(statusOf(who({ lacks: [], allRead: false }))).toEqual({ text: "조건 확인 필요", color: "yellow" });
    for (const total of [null, 0]) expect(statusOf(who({ lacks: [], total }))).toEqual({ text: "조건 확인 필요", color: "yellow" });
  });

  it("policies-13 「{회사} 자세히 보기」 를 누르면 그 고객의 정책 길잡이를 연다", () => {
    expect(ready()).toContain('aria-label="가나상사 자세히 보기"');
    (seen.buttons as ButtonProps[]).find((b) => b["aria-label"] === "가나상사 자세히 보기")?.onClick?.({} as never);
    expect(actions.openPath).toHaveBeenCalledWith("a", "p1");
  });
});
