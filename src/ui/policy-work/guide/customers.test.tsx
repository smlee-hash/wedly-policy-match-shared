import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ButtonProps } from "@wedly/ui-shared/design/button";
import { CustomersView, emptyList, findCustomers, nextLine, peopleText } from "./CustomersView";
import { narrowOpen } from "./Split";
import type { CustomerLine, CustomerPage, ListedPolicy } from "./guide-types";

// jsdom 없이 누름을 재려고, 그려진 단추와 고르는 줄의 받은 값을 모아 둔다.
const seen = vi.hoisted(() => ({ buttons: [] as unknown[], rows: [] as unknown[], details: [] as unknown[] }));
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
    Split: (props: Parameters<typeof real.Split>[0]) => {
      seen.details.push(props.detail);
      return real.Split(props);
    },
    PickRow: (props: Parameters<typeof real.PickRow>[0]) => {
      seen.rows.push(props);
      return real.PickRow(props);
    },
  };
});

const TODAY = "2026-12-28";
const line = (over: Partial<CustomerLine> = {}): CustomerLine => ({
  key: "a",
  name: "가나상사",
  field: "식품 제조",
  stage: 5,
  stageName: "서류·신청",
  today: null,
  next: null,
  unread: false,
  ...over,
});
const policy = (over: Partial<ListedPolicy> = {}): ListedPolicy => ({
  group: "고용지원금",
  customerKey: "a",
  customerName: "가나상사",
  bucketKey: "p1",
  name: "청년 일자리 지원금",
  amount: "최대 720만 원",
  close: "2026-12-30",
  closeNote: null,
  start: null,
  total: 4,
  lacks: [{ id: "l1", kind: "paper", short: "사업자등록증", name: "사업자등록증", why: null, paper: null }],
  allRead: true,
  step: 2,
  stepName: "모자란 것 채우기",
  blocked: null,
  jobId: null,
  ...over,
});
const page = (over: Partial<CustomerPage> = {}): CustomerPage => ({
  line: line(),
  people: 12,
  beforeInterview: false,
  policies: [],
  checking: false,
  noFits: [],
  ...over,
});
const actions = { openJob: vi.fn(), openPath: vi.fn(), makeJob: vi.fn(async () => null) };

type Props = Parameters<typeof CustomersView>[0];
const render = (over: Partial<Props> = {}) =>
  renderToStaticMarkup(
    <CustomersView today={TODAY} customers={[line()]} picked="a" onPick={() => {}} page={{ state: "ready", value: page() }} actions={actions} {...over} />,
  );
const ready = (over: Partial<CustomerPage> = {}) => render({ page: { state: "ready", value: page(over) } });
const press = (find: (b: ButtonProps) => boolean) => (seen.buttons as ButtonProps[]).find(find)?.onClick?.({} as never);

beforeEach(() => {
  seen.buttons.length = 0;
  seen.rows.length = 0;
  seen.details.length = 0;
  vi.clearAllMocks();
});

describe("고객 목록", () => {
  it("customers-01 「내 고객」 제목과 전체 고객 수가 보인다", () => {
    const html = render({ customers: [line(), line({ key: "b" }), line({ key: "c" })], picked: null });
    expect(html).toContain("내 고객");
    expect(html).toContain(">3</span>");
  });

  it("customers-02 검색 칸의 안내 · 읽기 이름 · 지우기", () => {
    const html = render();
    expect(html).toContain('placeholder="회사 이름으로 찾기"');
    expect(html).toContain('aria-label="고객 찾기"');
    expect(html).toContain('aria-label="지우기"');
  });

  it("customers-02 이름과 하는 일에서 찾고 앞뒤 빈칸과 영문 대소문자를 가리지 않는다", () => {
    const all = [line({ key: "a", name: "ABC상사", field: "식품 제조" }), line({ key: "b", name: "다라", field: "Software 개발" }), line({ key: "c", name: "마바", field: null })];
    const keys = (word: string) => findCustomers(all, word).map((c) => c.key);
    expect(keys("  abc ")).toEqual(["a"]);
    expect(keys("software")).toEqual(["b"]);
    expect(keys("제조")).toEqual(["a"]);
    expect(keys("")).toEqual(["a", "b", "c"]);
    expect(keys("null")).toEqual([]);
  });

  it("customers-03 긴 목록은 넓은 화면에서 따로 스크롤한다", () => {
    expect(render()).toContain("lg:max-h-[760px] lg:overflow-y-auto");
  });

  it("customers-04 줄마다 회사 이름 · 단계 이름 · 다음에 할 일이 보인다", () => {
    const html = render({ picked: null, customers: [line({ next: { day: "2027-01-05", text: "서류 받기" } })] });
    for (const text of ["가나상사", "서류·신청", "1월 5일", "서류 받기"]) expect(html).toContain(text);
  });

  it("customers-04 단계를 읽지 못한 고객은 단계 이름 자리에 「자료에 없음」", () => {
    expect(render({ picked: null, customers: [line({ stage: null, stageName: null })] })).toContain(">자료에 없음</span>");
  });

  it("customers-05 고객을 누르면 그 고객을 고른다", () => {
    const onPick = vi.fn();
    render({ customers: [line(), line({ key: "b", name: "다라" })], onPick });
    (seen.rows as { onClick: () => void }[])[1].onClick();
    expect(onPick).toHaveBeenCalledWith("b");
  });

  it("customers-05 좁은 화면은 처음에 목록이 보이고, 고르거나 바깥에서 넘어오면 내용이 열린다", () => {
    expect(render()).toContain("gap-4 max-lg:hidden");
    expect(render({ startOpen: true })).toContain("min-w-0 max-lg:hidden");
    expect(render({ guide: <p>길잡이 자리</p> })).toContain("min-w-0 max-lg:hidden");
    const closed = { key: "a", guide: false };
    expect(narrowOpen(closed, "a", false)).toBe(false);
    expect(narrowOpen(null, "a", false)).toBe(true);
    expect(narrowOpen(closed, "b", false)).toBe(true);
    expect(narrowOpen(closed, "a", true)).toBe(true);
    expect(narrowOpen({ key: "a", guide: true }, "a", true)).toBe(false);
    expect(narrowOpen(null, null, false)).toBe(false);
  });

  it("customers-06 찾는 고객이 없으면 까닭과 다음 할 일을 적는다", () => {
    expect(emptyList(3, 0)).toEqual({ title: "찾는 고객이 없습니다", text: "회사 이름을 다시 적어 보세요." });
    expect(emptyList(3, 2)).toBeNull();
  });

  it("customers-06 맡은 고객이 0곳이면 그렇다고 적는다", () => {
    const html = render({ customers: [], picked: null });
    expect(html).toContain("맡은 고객이 없습니다");
    expect(html).not.toContain("왼쪽에서 고객을 고르세요");
    expect(html).toContain("담당으로 정해지면 여기에 나옵니다.");
  });
});

describe("다음 일", () => {
  it("customers-07 오늘 일이 있으면 「오늘」 과 그 일 제목이다", () => {
    expect(nextLine(line({ today: { jobId: "j1", title: "인터뷰 전화" }, next: { day: "2027-01-05", text: "뒤" } }))).toEqual({ when: "오늘", what: "인터뷰 전화" });
  });

  it("customers-08 다음 날짜가 있으면 「M월 D일」, 날짜가 없으면 글만이다", () => {
    expect(nextLine(line({ next: { day: "2027-01-05", text: "서류 받기" } }))).toEqual({ when: "1월 5일", what: "서류 받기" });
    expect(nextLine(line({ next: { day: null, text: "답 기다리기" } }))).toEqual({ when: null, what: "답 기다리기" });
  });

  it("customers-09 아무 일도 없으면 「정해진 일이 없습니다」", () => {
    expect(nextLine(line())).toEqual({ when: null, what: "정해진 일이 없습니다" });
    expect(render()).toContain("정해진 일이 없습니다");
  });

  it("customers-09 할 일을 읽지 못했으면 목록과 내용 모두 없다고 하지 않는다", () => {
    expect(nextLine(line({ unread: true }))).toEqual({ when: null, what: "할 일을 읽지 못했습니다" });
    expect(nextLine(line({ unread: true, next: { day: null, text: "답 기다리기" } })).what).toBe("답 기다리기");
    const unread = line({ unread: true });
    const html = render({ customers: [unread], page: { state: "ready", value: page({ line: unread }) } });
    expect(html.match(/할 일을 읽지 못했습니다/g)).toHaveLength(2);
    expect(html).not.toContain("정해진 일이 없습니다");
  });

  it("customers-10 「오늘」 은 파랑, 다른 날짜는 회색이다", () => {
    const html = render({
      picked: null,
      customers: [line({ today: { jobId: "j1", title: "전화" } }), line({ key: "b", next: { day: "2027-01-05", text: "서류" } })],
    });
    expect(html).toMatch(/<span class="[^"]*bg-status-blue-background[^"]*">오늘<\/span>/);
    expect(html).toMatch(/<span class="[^"]*bg-background-tertiary-default[^"]*">1월 5일<\/span>/);
  });
});

describe("고객 내용", () => {
  it("customers-11 길잡이를 열었으면 내용 자리에 길잡이만 보인다", () => {
    const html = render({ guide: <p>길잡이 자리</p>, talks: <p>나눈 이야기</p> });
    expect(html).toContain("길잡이 자리");
    for (const text of ["다음에 할 일", "신청할 수 있는 정책", "나눈 이야기"]) expect(html).not.toContain(text);
  });

  it("customers-12 회사 이름 큰 제목과 「하는 일」 이 보인다", () => {
    const html = ready();
    expect(html).toMatch(/<h2[^>]*>가나상사<\/h2>/);
    expect(html).toContain("하는 일");
    expect(html).toContain("식품 제조");
    expect(ready({ line: line({ field: null }) })).toContain("자료에 없음");
  });

  it("customers-13 직원 수는 {N}명, 인터뷰 전이면 「인터뷰에서 묻기」", () => {
    expect(ready()).toContain("12명");
    expect(peopleText({ people: 12, beforeInterview: true })).toBe("인터뷰에서 묻기");
    expect(peopleText({ people: null, beforeInterview: false })).toBe("자료에 없음");
    expect(peopleText({ people: 0, beforeInterview: false })).toBe("0명");
  });

  it("customers-14 오늘 일이 있는 고객만 「오늘 할 일 열기」 가 있고 누르면 그 일이 열린다", () => {
    expect(ready()).not.toContain("오늘 할 일 열기");
    const html = ready({ line: line({ today: { jobId: "j1", title: "전화" } }) });
    expect(html).toContain("오늘 할 일 열기");
    press((b) => b.children === "오늘 할 일 열기");
    expect(actions.openJob).toHaveBeenCalledWith("j1");
  });

  it("customers-15 진행 막대 일곱 칸에서 지금 단계가 보인다", () => {
    const html = ready();
    expect(html).toContain('aria-label="고객이 지금 있는 단계"');
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain("5/7단계");
  });

  it("customers-15 단계를 읽지 못했으면 막대 대신 그렇다고 적는다", () => {
    const html = ready({ line: line({ stage: null, stageName: null, unread: true }) });
    expect(html).toContain("지금 단계를 읽지 못했습니다.");
    expect(html).not.toContain('aria-label="고객이 지금 있는 단계"');
  });

  it("customers-16 「다음에 할 일」 줄에 날짜 꼬리표와 굵은 일 글이 보인다", () => {
    const html = ready({ line: line({ next: { day: "2027-01-05", text: "서류 받기" } }) });
    const after = html.slice(html.indexOf("다음에 할 일"));
    expect(after).toContain("1월 5일");
    expect(after).toMatch(/<span class="[^"]*text-body-semibold[^"]*">서류 받기<\/span>/);
  });

  it("customers-17 정책 상자의 제목 · 안내 · 정책 수", () => {
    const html = ready({ policies: [policy(), policy({ bucketKey: "p2", name: "수출 바우처" })] });
    expect(html).toContain("신청할 수 있는 정책");
    expect(html).toContain("종류마다 마감이 가까운 정책이 위에 있습니다.");
    expect(html).toContain(">2</span>");
  });

  it("customers-18 정책 줄에 이름 · 금액 · 마감 · 준비 · 모자란 것 · 단추가 마감 순으로 보인다", () => {
    const html = ready({ policies: [policy(), policy({ bucketKey: "p2", name: "수출 바우처", close: "2027-01-20" })] });
    expect(html.indexOf("청년 일자리 지원금")).toBeGreaterThan(-1);
    expect(html.indexOf("청년 일자리 지원금")).toBeLessThan(html.indexOf("수출 바우처"));
    for (const text of ["최대 720만 원", "12월 30일", "2일 남음", "준비된 것", "더 필요한 것 1가지", "사업자등록증", "자세히 보기"]) expect(html).toContain(text);
  });

  it("customers-17 한 종류에 정책이 많으면 마감이 가까운 세 건과 「모두 보기」이고, 머리에는 전체 수를 적는다", () => {
    const many = Array.from({ length: 11 }, (_, i) => policy({ bucketKey: `p${i}`, name: `지원금 ${String.fromCharCode(97 + i)}`, close: `2027-01-${String(20 - i).padStart(2, "0")}` }));
    const html = ready({ policies: many });
    expect(html).toContain(">11</span>");
    expect(html).toContain("11건");
    expect(html.match(/>자세히 보기</g)).toHaveLength(3);
    expect(html).toContain("지원금 k");
    expect(html).not.toContain("지원금 a<");
    expect(html).toContain("모두 보기");
    // 단추는 그 종류의 줄 바로 아래에 있어야 무엇을 펴는지 안다.
    expect(html).toContain("</ol><button");
    expect(ready({ policies: many.slice(0, 3) })).not.toContain("모두 보기");
  });

  it("customers-21 맞지 않는 정책이 많으면 열 건과 「모두 보기」이고, 머리에 전체 수를 적는다", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ bucketKey: `n${i}`, name: `안 맞는 ${i}번`, why: null }));
    const html = ready({ noFits: many });
    expect(html).toContain(">12</span>");
    expect(html).toContain("안 맞는 9번");
    expect(html).not.toContain("안 맞는 10번");
    expect(html).toContain("모두 보기");
    expect(ready({ noFits: many.slice(0, 10) })).not.toMatch(/모두 보기|>10<\/span>/);
  });

  it("customers-19 AI 확인 중이면 그렇다고 적는다", () => {
    const html = ready({ checking: true });
    expect(html).toContain("AI가 맞는 정책을 확인하고 있습니다");
    expect(html).toContain("확인이 끝나면 오늘 할 일에 나옵니다.");
  });

  it("customers-20 맞는 정책이 없고 확인 중도 아니면 찾기 전이라고 적는다", () => {
    const html = ready();
    expect(html).toContain("아직 맞는 정책을 찾기 전입니다");
    expect(html).toContain("인터뷰와 피드백을 마치면 마감이 가까운 차례로 나옵니다.");
  });

  it("customers-20 정책을 읽지 못했으면 0건과 다르게 적고 수는 적지 않는다", () => {
    const html = ready({ policies: null });
    expect(html).toContain("맞는 정책을 읽지 못했습니다");
    expect(html).toContain("잠시 뒤 다시 열어 보세요.");
    expect(html).not.toContain("아직 맞는 정책을 찾기 전입니다");
    expect(html.slice(html.indexOf("신청할 수 있는 정책"))).not.toContain("bg-badge-neutral-background");
  });

  it("customers-21 맞지 않는 정책은 이름과 까닭, 없으면 상자가 없다", () => {
    const html = ready({ noFits: [{ bucketKey: "n1", name: "스마트공장", why: "제조업만 신청할 수 있습니다." }, { bucketKey: "n2", name: "고용 장려금", why: null }] });
    for (const text of ["맞지 않는 정책", "스마트공장", "제조업만 신청할 수 있습니다.", "고용 장려금", "자료에 없음"]) expect(html).toContain(text);
    expect(ready({ noFits: [] })).not.toContain("맞지 않는 정책");
    expect(ready({ noFits: null })).toContain("맞지 않는 정책을 읽지 못했습니다.");
  });

  it("customers-21 맞지 않는 정책을 아직 읽는 중이면 상자를 그리지 않는다", () => {
    expect(ready({ noFits: undefined })).not.toContain("맞지 않는 정책");
  });

  it("customers-22 나눈 이야기는 내용 맨 아래에 늘 보인다", () => {
    const talks = <p>나눈 이야기 기록</p>;
    const html = render({ talks, page: { state: "ready", value: page({ noFits: [{ bucketKey: "n1", name: "스마트공장", why: null }] }) } });
    expect(html.indexOf("나눈 이야기 기록")).toBeGreaterThan(html.indexOf("맞지 않는 정책"));
    expect(render({ talks, page: { state: "loading" } })).toContain("나눈 이야기 기록");
    expect(render({ talks, picked: null })).not.toContain("나눈 이야기 기록");
  });

  it("customers-05 customers-11 상세와 나눈 이야기가 같은 Fragment 안에서 key 가 겹치지 않는다", () => {
    // 같은 key 가 겹치면 React 19 가 고객을 바꿀 때 앞 고객의 Detail 을 지우지 못해 DOM 에 쌓인다.
    render({ talks: <p key="a">나눈 이야기 기록</p> });
    const detail = seen.details[0] as { props?: { children?: ({ key?: string | null } | null)[] } };
    const keys = (detail?.props?.children ?? []).map((child) => child?.key).filter((k): k is string => k != null);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("customers-12 고르기 전 · 불러오는 중 · 못 읽음", () => {
    expect(render({ picked: null })).toContain("왼쪽에서 고객을 고르세요");
    expect(render({ page: { state: "loading" } })).toContain("불러오는 중입니다");
    const retry = vi.fn();
    const html = render({ page: { state: "error", retry } });
    expect(html).toContain("내용을 읽지 못했습니다");
    expect(html).toContain("다시 읽기");
    press((b) => b.children === "다시 읽기");
    expect(retry).toHaveBeenCalled();
  });
});
