import { describe, expect, it } from "vitest";
import { buildKpiResponse } from "../../../serve/consulting-kpi/build";
import type { KpiDailyRow, KpiKey, KpiResponse } from "../../../serve/consulting-kpi/types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, work } from "../work.fixture";
import type { WorkSignal, WorkSignals } from "../work-signals";
import { carePatch, careOf, feeLine, headText, lateCount, latePatch, noRecord, ownCard, ownerLines, peerLines } from "./owner-view";

type Cells = Partial<Record<KpiKey, { n: number; d: number; days?: number } | { uncollected: true }>>;
const nd = (n: number, d: number, days?: number) => ({ n, d, ...(days ? { days } : {}) });
const NONE = { uncollected: true } as const;

const row = (consultantKey: string, cells: Cells, external = false): KpiDailyRow => ({
  day: "2026-12-24",
  consultantKey,
  external,
  values: { "30d": cells, "90d": {}, quarter: {}, all: {} },
  computedAt: "2026-12-24T05:00:00.000Z",
});

const ME: Cells = { contact14: nd(10, 10), guide: nd(4, 6), followup: nd(18, 20), promise: nd(0, 5), risk: nd(2, 10), fee60: nd(0, 0) };
const ROWS: KpiDailyRow[] = [
  row("김담당", ME),
  row("이담당", { contact14: nd(10, 10), guide: nd(5, 6), followup: nd(10, 20), promise: nd(4, 5), risk: nd(1, 10) }),
  row("박담당", { contact14: NONE, guide: nd(3, 6), followup: nd(14, 20), promise: NONE, risk: nd(3, 10) }, true),
  row("*all", { contact14: nd(20, 20), guide: nd(12, 18), followup: nd(42, 60), promise: nd(4, 10), risk: nd(6, 30) }),
];

const respond = (rows = ROWS, name = "김담당", peerNames: "real" | "alias" = "real", isAdmin = false): KpiResponse =>
  buildKpiResponse({ rows, viewer: { name, isAdmin }, period: "30d", group: "all", peerNames, now: new Date("2026-12-24T06:00:00.000Z") });

/** 동료 표의 한 칸. 열은 성공보수 · 연락 · 안내 · 팔로업 · 약속 · 위험 차례. */
const cellAt = (data: KpiResponse, name: string, column: number) => peerLines(data).find((line) => line.name === name)!.cells[column];

describe("내 성과 카드", () => {
  it("0% 와 센 것이 없음을 다르게 준다", () => {
    expect(ownCard(respond(), "promise")).toMatchObject({ value: 0, diff: "평균보다 40%p 낮음", tone: "bad" });
    const empty = respond([row("김담당", { ...ME, promise: nd(0, 0) }), ROWS[1], ROWS[3]]);
    expect(ownCard(empty, "promise")).toMatchObject({ value: null, diff: null, chip: "참고" });
  });

  it("통화를 모으지 않는 사람의 지표는 카드에도 표에도 0% 로 적지 않는다", () => {
    const data = respond(ROWS, "박담당");
    expect(ownCard(data, "contact14")).toEqual({ key: "contact14", label: "고객 연락 비율", uncollected: true });
    expect(cellAt(data, "나", 1)).toEqual({ text: "수집 미연동", note: null, lag: false });
  });

  it("순위를 매길 사람의 값이 모두 같으면 순위 · 차이 · 1위 눈금 대신 「모두 같음」", () => {
    expect(ownCard(respond(), "contact14")).toMatchObject({ value: 100, chip: "모두 같음", diff: null, best: null, tone: null });
    expect(cellAt(respond(), "나", 1).note).toBe("모두 같음");
    expect(cellAt(respond(), "이담당", 1).note).toBeNull();
  });

  it("순위를 매길 사람이 한 명뿐이면 순위를 그대로 적는다", () => {
    const data = respond([ROWS[0], ROWS[3]]);
    expect(ownCard(data, "contact14")).toMatchObject({ chip: "1명 중 1위", diff: "평균과 같음", best: 100 });
    expect(cellAt(data, "나", 1).note).toBe("1위");
  });

  it("순위 글과 평균과의 차이", () => {
    expect(ownCard(respond(), "guide")).toMatchObject({ chip: "3명 중 2위", diff: "평균과 같음", best: 83, average: 67 });
    expect(ownCard(respond(), "followup")).toMatchObject({ chip: "3명 중 1위", diff: "평균보다 20%p 높음" });
  });

  it("무엇을 센 것인지 한 줄 — 연락은 여러 날의 합을 하루 평균으로", () => {
    expect(ownCard(respond(), "guide")).toMatchObject({ say: "찾은 정책 6건 가운데 4건 안내" });
    expect(ownCard(respond(), "followup")).toMatchObject({ say: "기한 있는 할 일 20건 가운데 18건을 제때 처리" });
    expect(ownCard(respond(), "promise")).toMatchObject({ say: "고객과 한 약속 5건 가운데 0건을 지킴" });
    const summed = respond([row("김담당", { contact14: nd(150, 180, 30) })]);
    expect(ownCard(summed, "contact14")).toMatchObject({ say: "진행 중인 고객 6곳 가운데 5곳에 14일 안에 연락" });
  });
});

describe("동료와 견주기", () => {
  it("「나」가 맨 위이고, 평균에 처진 「나」의 칸에만 평균을 붙인다", () => {
    const lines = peerLines(respond());
    expect(lines.map((line) => line.name)[0]).toBe("나");
    expect(lines.map((line) => line.name).sort()).toEqual(["나", "박담당", "이담당"]);
    expect(cellAt(respond(), "나", 4)).toEqual({ text: "0%", note: "2위 · 평균 40%", lag: true });
    expect(cellAt(respond(), "박담당", 2)).toEqual({ text: "50%", note: "3위", lag: false });
    // 낮을수록 좋은 지표는 평균과 같으면 처진 것이 아니다.
    expect(cellAt(respond(), "나", 5)).toEqual({ text: "20%", note: "2위", lag: false });
  });

  it("센 것이 없는 칸은 0% 가 아니라 — 이고, 적어서 순위를 못 매기는 칸은 따로 말한다", () => {
    expect(cellAt(respond(), "나", 0).text).toBe("—");
    const few = respond([row("김담당", { guide: nd(1, 2) }), ROWS[1]]);
    expect(cellAt(few, "나", 2)).toEqual({ text: "50%", note: "순위에서 뺌", lag: false });
  });

  it("이름이 가려져 오면 동료에게 보이는 순서대로 별칭을 붙인다", () => {
    const names = peerLines(respond(ROWS, "김담당", "alias")).map((line) => line.name);
    expect(names).toEqual(["나", "컨설턴트 가", "컨설턴트 나"]);
  });
});

describe("머리 글 · 빈 기간", () => {
  it("「M월 D일 N시 기준 · 기간」(한국 시각)", () => {
    expect(headText("2026-12-24T05:00:00.000Z", "30d")).toBe("12월 24일 14시 기준 · 최근 30일");
    expect(headText("2026-12-31T15:30:00.000Z", "quarter")).toBe("1월 1일 0시 기준 · 이번 분기");
  });

  it("센 것이 하나도 없을 때만 빈 기간이다", () => {
    expect(noRecord(respond([row("김담당", { guide: nd(0, 0), contact14: NONE })]))).toBe(true);
    expect(noRecord(respond([row("김담당", { guide: nd(0, 3) })]))).toBe(false);
  });
});

const signal = (quick: string[], done = false): WorkSignal => ({ level: "check", reason: "", quick, workTypes: [], done, complaint: null });
const SIGNALS: WorkSignals = {
  byCustomer: { c1: signal(["q-cut"]), c2: signal(["q-cut"]), c3: signal(["q-cut"], true) },
  quicks: [{ value: "q-cut", label: "연락 끊김" }],
  workTypes: [],
};
const data = work({ companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "이담당"), company("c3", "사아자건설", "김담당")] });
const manager = { name: "김담당", manager: true };

describe("챙길 곳 · 밀린 일", () => {
  it("앱이 준 거르기를 이름으로 찾아, 누르면 열릴 목록과 같은 수를 센다", () => {
    // 끝난 고객은 빠지고, 관리자는 본인 몫만 센다.
    expect(careOf(viewOf({ data, signals: SIGNALS, viewer: manager }), "contact14")).toEqual({ quick: "q-cut", count: 1 });
    expect(careOf(viewOf({ data, signals: SIGNALS }), "contact14")).toEqual({ quick: "q-cut", count: 2 });
    expect(careOf(viewOf({ data, signals: SIGNALS }), "guide")).toBeNull();
  });

  it("신호가 없거나 못 읽었으면 0곳이 아니라 셀 수 없음", () => {
    expect(careOf(viewOf({ data }), "contact14")).toBeNull();
    expect(careOf(viewOf({ data, signals: null }), "contact14")).toBeNull();
  });

  it("누를 때 앞서 건 찾는 말과 거르기를 모두 푼다", () => {
    const cleared = { q: "", signal: null, workType: null, closed: false, policyKind: null, noReview: false, company: null, bucket: null };
    expect(carePatch(manager, "q-cut")).toMatchObject({ ...cleared, tab: "company", quick: "q-cut", owner: "김담당" });
    expect(latePatch({ name: "김담당", manager: false })).toMatchObject({ ...cleared, tab: "today", when: "late", quick: null, owner: "" });
  });

  it("밀린 일은 찾는 말과 상관없이 세고, 관리자는 본인 것만, 못 읽었으면 null", () => {
    const lines = [duty("a", { dueOn: "2026-12-20" }), duty("b", { dueOn: "2026-12-20", ownerName: "이담당" }), duty("c")];
    const withDuties = work({ duties: duties(lines) });
    const view = viewOf({ data: withDuties, viewer: manager });
    expect(lateCount({ ...view, state: { ...view.state, q: "없는 말" } })).toBe(1);
    expect(lateCount(viewOf({ data: withDuties }))).toBe(2);
    expect(lateCount(viewOf({ data: work({ duties: null }) }))).toBeNull();
  });
});

describe("담당자별 성과 줄", () => {
  it("지표에 없어도 할 일이나 이번 달 받은 돈이 있는 사람은 뒤에 붙이고, 처진 칸은 누구에게나 짚는다", () => {
    const paid = [{ name: "최담당", amount: 5 }, { name: "정담당", amount: 0 }];
    const answer: KpiResponse = {
      ...respond(ROWS, "팀장", "real", true),
      feeMonth: { month: "2026-12", mine: null, share: null, admin: { total: 5, undated: 0, rows: paid } },
    };
    const lines = [duty("a", { ownerName: "황담당", dueOn: "2026-12-20" }), duty("b", { ownerName: null })];
    const made = ownerLines(viewOf({ data: work({ duties: duties(lines) }), viewer: { name: "팀장", manager: true } }), answer);

    expect(made.map((line) => line.name)).toEqual([...answer.peers.map((peer) => peer.label), "황담당", "최담당"]);
    expect(made[3]).toMatchObject({ late: 1, today: 0, paid: null });
    expect(made[3]!.cells.map((cell) => cell.text)).toEqual(["—", "—", "—", "—", "—", "—"]);
    expect(made[4]).toMatchObject({ late: 0, paid: 5 });
    expect(made.find((line) => line.name === "이담당")!.cells[3]).toEqual({ text: "50%", note: "3위 · 평균 70%", lag: true, care: null });
  });

  it("아직 모으지 않는 칸은 챙길 곳이 있어도 누르는 자리로 만들지 않는다", () => {
    const both = work({ companies: [company("c1", "가나다식품", "이담당"), company("c2", "라마바테크", "박담당")] });
    const made = ownerLines(viewOf({ data: both, signals: SIGNALS, viewer: { name: "팀장", manager: true } }), respond(ROWS, "팀장", "real", true));
    const contactOf = (name: string) => made.find((line) => line.name === name)!.cells.find((cell) => cell.care !== null || cell.text === "수집 미연동");
    expect(contactOf("이담당")!.care).toMatchObject({ count: 1 });
    expect(contactOf("박담당")).toMatchObject({ text: "수집 미연동", care: null });
  });

  it("지표 줄이 없는 담당은 칸이 「—」 이고 누르는 자리가 없다", () => {
    const made = ownerLines(
      viewOf({ data: work({ companies: [company("c1", "가나다식품", "새담당")] }), signals: SIGNALS, viewer: { name: "팀장", manager: true } }),
      { ...respond(ROWS, "팀장", "real", true), feeMonth: { month: "2026-12", mine: null, share: null, admin: { total: 100, undated: 0, rows: [{ name: "새담당", amount: 100 }] } } },
    );
    const line = made.find((item) => item.name === "새담당")!;
    expect(line.paid).toBe(100);
    expect(line.cells.map(({ text, care }) => ({ text, care }))).toEqual(line.cells.map(() => ({ text: "—", care: null })));
  });
});

describe("이번 달 받은 성공보수 한 줄", () => {
  const fee = (mine: number | null, share: number | null) => ({ month: "2026-12", mine, share });

  it("숨기는 등급에는 줄 자체가 없다", () => {
    expect(feeLine(undefined)).toBeNull();
  });

  it("아직 모으지 않았으면 0원이 아니라 모른다고 적는다", () => {
    const unknown = "이번 달 받은 성공보수는 아직 모릅니다.";
    expect(feeLine(null)).toBe(unknown);
    expect(feeLine(fee(null, null))).toBe(unknown);
  });

  it("비율을 비울 때는 까닭을 함께 적는다", () => {
    expect(feeLine(fee(2_730_000, null))).toBe(
      "이번 달 받은 성공보수 2,730,000원. 회사 전체 가운데 비율은 받은 사람이 적어 아직 보여 드리지 않습니다.",
    );
  });

  it("비율이 있으면 금액 뒤에 붙인다", () => {
    expect(feeLine(fee(2_730_000, 18))).toBe("이번 달 받은 성공보수 2,730,000원, 회사 전체의 18%");
    expect(feeLine(fee(0, 0))).toBe("이번 달 받은 성공보수 0원, 회사 전체의 0%");
  });
});
