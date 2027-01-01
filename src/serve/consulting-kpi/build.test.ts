import { describe, expect, it } from "vitest";
import { buildKpiResponse } from "./build";
import { NO_DATA, row, sampleRows } from "./test-fixture";
import type { KpiDailyRow, KpiGroup, KpiPeerNames, KpiPeriod } from "./types";

const NOW = new Date("2026-12-22T01:00:00Z");

interface Options {
  rows?: KpiDailyRow[];
  name?: string;
  isAdmin?: boolean;
  hideFee?: boolean;
  period?: KpiPeriod;
  group?: KpiGroup;
  peerNames?: KpiPeerNames;
}

const build = (o: Options = {}) =>
  buildKpiResponse({
    rows: o.rows ?? sampleRows(),
    viewer: { name: o.name ?? "한서윤", isAdmin: o.isAdmin ?? false, hideFee: o.hideFee },
    period: o.period ?? "30d",
    group: o.group ?? "all",
    peerNames: o.peerNames ?? "real",
    now: NOW,
  });

const myRank = (o: Options, key: "fee60" | "risk" | "guide") => build(o).standing?.[key];

describe("비율과 순위", () => {
  it("분모가 0이면 비율은 null 이고 순위·1위에서 빠진다", () => {
    const rows = [row("가", false, { fee60: { n: 0, d: 0 } }), row("나", false, { fee60: { n: 3, d: 10 } })];
    const out = build({ rows, name: "가" });
    expect(out.me?.metrics.fee60).toMatchObject({ rate: null, n: 0, d: 0, uncollected: false });
    expect(out.standing?.fee60).toEqual({ rank: null, of: 1, gap: null });
    expect(out.best.fee60).toEqual({ rate: 30 });
  });

  it("분모 5 미만은 순위·1위에서 빼고 of 에 세지 않는다", () => {
    const rows = [
      row("가", false, { guide: { n: 1, d: 1 } }),
      row("나", false, { guide: { n: 4, d: 5 } }),
      row("다", false, { guide: { n: 2, d: 4 } }),
    ];
    const out = build({ rows, name: "가" });
    expect(out.standing?.guide).toEqual({ rank: null, of: 1, gap: null });
    expect(out.best.guide).toEqual({ rate: 80 });
    expect(build({ rows: [rows[0]], name: "가" }).best.guide).toEqual({ rate: null });
  });

  it("연락·위험은 하루 평균 분모로 순위를 정하고, 동료 줄에 날 수를 함께 준다", () => {
    const cells = (n: number, d: number) => ({ contact14: { n, d, days: 2 }, risk: { n, d, days: 2 } });
    const rows = [row("가", false, cells(6, 6)), row("나", false, cells(5, 10))];
    const out = build({ rows, name: "가" });
    for (const key of ["contact14", "risk"] as const) {
      expect(out.standing?.[key]).toMatchObject({ rank: null, of: 1 });
      expect(out.best[key]).toEqual({ rate: 50 });
      expect(out.peers.map((peer) => peer.metrics[key]?.days)).toEqual([2, 2]);
    }
    expect(build({ rows, name: "나" }).standing?.contact14).toMatchObject({ rank: 1, of: 1 });
  });

  it("높을수록 좋은 지표는 큰 값이 1위, 위험 고객 비율은 낮은 값이 1위", () => {
    expect(myRank({ name: "문태오" }, "fee60")).toEqual({ rank: 1, of: 6, gap: 19 });
    expect(myRank({ name: "문태오" }, "risk")).toEqual({ rank: 1, of: 6, gap: -11 });
    expect(myRank({ name: "임나경" }, "risk")).toEqual({ rank: 6, of: 6, gap: 12 });
    expect(build().best.risk).toEqual({ rate: 5 });
    expect(build().best.fee60).toEqual({ rate: 55 });
  });

  it("같은 비율은 같은 등수(1, 2, 2, 4)", () => {
    const rows = ["가", "나", "다", "라"].map((name, i) => row(name, false, { fee60: { n: [9, 7, 7, 5][i], d: 10 } }));
    expect(["가", "나", "다", "라"].map((name) => build({ rows, name }).standing?.fee60?.rank)).toEqual([1, 2, 2, 4]);
  });

  it("gap 은 본인 − 전사(%p, 소수 한 자리)", () => {
    const rows = [row("가", false, { fee60: { n: 2, d: 7 } }), row("*all", false, { fee60: { n: 1, d: 3 } })];
    expect(build({ rows, name: "가" }).standing?.fee60?.gap).toBe(-4.8);
  });
});

describe("범위(전체·내부만·외부만)", () => {
  it("내부만 — 사람 목록·평균·1위·순위가 내부 사람만으로 다시 계산된다", () => {
    const out = build({ group: "in" });
    expect(out.peers.map((p) => p.external)).toEqual([false, false, false]);
    expect(out.company.fee60).toMatchObject({ rate: 43, n: 43, d: 100 });
    expect(out.standing?.fee60).toEqual({ rank: 3, of: 3, gap: -9 });
  });

  it("외부만 — 범위 밖의 내 줄은 등수가 없고 값은 그대로 보인다", () => {
    const out = build({ group: "ex" });
    expect(out.peers.map((p) => p.external)).toEqual([true, true, true]);
    expect(out.me?.metrics.fee60?.rate).toBe(34);
    expect(out.standing?.fee60).toEqual({ rank: null, of: 3, gap: 6 });
    expect(out.company.contact14).toEqual({ rate: null, n: 0, d: 0 });
    expect(out.best.contact14).toEqual({ rate: null });
  });

  it("외부 담당의 연락·약속은 null + uncollected, 순위에서 빠지고 성공보수는 센다", () => {
    const out = build({ name: "강도현" });
    expect(out.me?.metrics.contact14).toEqual({ rate: null, n: 0, d: 0, extra: {}, uncollected: true });
    expect(out.me?.metrics.promise?.uncollected).toBe(true);
    expect(out.standing?.contact14).toEqual({ rank: null, of: 3, gap: null });
    expect(out.me?.metrics.fee60?.rate).toBe(28);
  });
});

describe("남의 자료를 내보내지 않는다", () => {
  it("남의 줄에는 비율·건수·지연 수만 — 금액·받은 건수는 본인에게만", () => {
    const out = build();
    const other = out.peers.find((p) => p.label === "오지훈");
    expect(Object.keys(other?.metrics.fee60 ?? {}).sort()).toEqual(["d", "late", "n", "rate", "uncollected"]);
    expect(out.me?.metrics.fee60?.extra).toEqual({ count: 34, amount: 111_000_000 });
    const text = JSON.stringify(out);
    for (const amount of ["222000000", "333000000", "444000000", "555000000", "666000000", "420000000"]) {
      expect(text).not.toContain(amount);
    }
    expect(out.company.fee60).toEqual({ rate: 36, n: 36, d: 100 });
    expect(out.peerNames).toBeUndefined();
  });

  it("저장된 칸에 섞여 든 다른 값(고객 이름·열쇠·계정 id)은 응답에 옮기지 않는다", () => {
    const planted = { n: 3, d: 10, companyName: "새어나감상사", customerKey: "b:9999999999", consultantId: "acct-777", phone: "010-7777-7777" };
    const rows = [row("한서윤", false, { fee60: { n: 1, d: 10 } }), row("오지훈", false, { fee60: planted }), row("*all", false, { fee60: planted })];
    for (const isAdmin of [false, true]) {
      const text = JSON.stringify(build({ rows, isAdmin }));
      for (const leaked of ["새어나감상사", "9999999999", "acct-777", "7777"]) expect(text).not.toContain(leaked);
    }
  });

  it("별칭 설정이면 남의 실명이 0건이고 본인은 실명이다", () => {
    const out = build({ peerNames: "alias" });
    const text = JSON.stringify(out);
    for (const name of ["오지훈", "문태오", "강도현", "백시우", "임나경"]) expect(text).not.toContain(name);
    expect(out.peers.filter((p) => p.me).map((p) => p.label)).toEqual(["한서윤"]);
    expect(out.peers.filter((p) => !p.me).map((p) => p.label)).toEqual(["", "", "", "", ""]);
  });

  it("줄 순서에서 이름을 짐작할 수 없다 — 이름이 서로 바뀌어도, 저장된 순서가 달라도 같은 응답이다", () => {
    const swapped = sampleRows().map((r) => {
      if (r.consultantKey === "오지훈") return { ...r, consultantKey: "임나경" };
      return r.consultantKey === "임나경" ? { ...r, consultantKey: "오지훈" } : r;
    });
    const base = build({ peerNames: "alias" }).peers;
    expect(base).toHaveLength(6);
    expect(build({ peerNames: "alias", rows: swapped }).peers).toEqual(base);
    expect(build({ peerNames: "alias", rows: sampleRows().reverse() }).peers).toEqual(base);
  });

  it("관리자는 별칭 설정이어도 실명을 받고, 지금 설정과 전사 금액을 함께 받는다", () => {
    const out = build({ isAdmin: true, name: "관리자", peerNames: "alias" });
    expect(out.me).toBeNull();
    expect(out.standing).toBeNull();
    expect(out.peers.map((p) => p.label).sort()).toEqual(["강도현", "문태오", "백시우", "오지훈", "임나경", "한서윤"]);
    expect(out.peerNames).toBe("alias");
    expect(out.company.fee60?.extra).toEqual({ count: 36, amount: 420_000_000 });
  });
});

describe("날짜와 기준 시각", () => {
  it("가장 최근 날의 줄만 쓰고 기준 시각과 저장된 날 수를 준다", () => {
    const old = row("옛사람", false, { fee60: { n: 9, d: 10 } }, { day: "2026-12-21", computedAt: "2026-12-21T00:00:00.000Z" });
    const rows = [old, ...sampleRows()];
    rows[rows.length - 3] = row("*all", false, { contact14: { n: 70, d: 100, days: 12 }, risk: { n: 1, d: 10, days: 12 } });
    const out = build({ rows });
    expect(out.peers.map((p) => p.label)).not.toContain("옛사람");
    expect(out.asOf).toBe("2026-12-22T00:10:00.000Z");
    expect(out.days).toBe(12);
  });

  it("줄이 하나도 없으면 빈 응답", () => {
    const out = build({ rows: [] });
    expect(out).toMatchObject({ asOf: null, days: 0, me: null, peers: [], standing: null });
    expect(out.company.fee60).toEqual({ rate: null, n: 0, d: 0 });
  });

  it("정의표는 열쇠·이름·방향만 싣는다", () => {
    const out = build();
    expect(out.defs).toHaveLength(9);
    expect(out.defs[8]).toEqual({ key: "risk", label: "위험 고객 비율", better: "low" });
  });

  it("없는 칸은 분모 0 으로 채운다", () => {
    const rows = [row("한서윤", false, { guide: NO_DATA })];
    const out = build({ rows });
    expect(out.me?.metrics.fee90).toEqual({ rate: null, n: 0, d: 0, extra: {}, uncollected: false });
    expect(out.me?.metrics.guide?.uncollected).toBe(true);
  });
});

describe("이번 달 받은 성공보수", () => {
  const MONTH = "2026-12";
  const FEES: Record<string, number> = { "*all": 9_100_000, "*in": 5_300_000, "*ex": 3_800_000, 한서윤: 2_730_000, 오지훈: 4_170_000, 문태오: 2_200_000, 강도현: 0 };
  /** 담당마다 이번 달 받은 금액을 붙인 줄. 표에 없는 담당은 아직 모으지 않은 줄이다. */
  const paidRows = (fees: Record<string, number> = FEES, month = MONTH): KpiDailyRow[] =>
    sampleRows().map((line) => (line.consultantKey in fees ? { ...line, paid: { month, amount: fees[line.consultantKey]!, undated: line.consultantKey === "*all" ? 70_000 : 0 } } : line));

  it("컨설턴트는 자기 금액과 전체 가운데 비율만 받는다", () => {
    expect(build({ rows: paidRows() }).feeMonth).toEqual({ month: MONTH, mine: 2_730_000, share: 30 });
  });

  it("컨설턴트 응답 어디에도 동료 금액·회사 합계·날짜 없는 돈이 없다", () => {
    const text = JSON.stringify(build({ rows: paidRows() }));
    for (const hidden of ["4170000", "2200000", "9100000", "5300000", "3800000", "70000"]) expect(text).not.toContain(hidden);
  });

  it("받은 사람이 셋보다 적으면 비율을 비운다 — 둘이면 남의 금액을 거꾸로 셈할 수 있다", () => {
    const rows = paidRows({ "*all": 6_900_000, 한서윤: 2_730_000, 오지훈: 4_170_000, 문태오: 0 });
    expect(build({ rows }).feeMonth).toEqual({ month: MONTH, mine: 2_730_000, share: null });
  });

  it("공동 담당 중복으로 3명 이상처럼 보여도 나머지 금액을 한 사람으로 설명할 수 있으면 비율을 비운다", () => {
    // 사례 A: 고객1(한서윤·오지훈 공동 200만) + 고객2(문태오 단독 300만) → 회사 전체 500만
    const caseA = paidRows({ "*all": 5_000_000, 한서윤: 2_000_000, 오지훈: 2_000_000, 문태오: 3_000_000, 강도현: 0 });
    expect(build({ rows: caseA, name: "한서윤" }).feeMonth).toEqual({ month: MONTH, mine: 2_000_000, share: null });
    expect(build({ rows: caseA, name: "문태오" }).feeMonth).toEqual({ month: MONTH, mine: 3_000_000, share: null });

    // 사례 B: 고객1(한서윤·오지훈·문태오 공동 200만)뿐 → 회사 전체 200만
    const caseB = paidRows({ "*all": 2_000_000, 한서윤: 2_000_000, 오지훈: 2_000_000, 문태오: 2_000_000, 강도현: 0 });
    expect(build({ rows: caseB, name: "한서윤" }).feeMonth).toEqual({ month: MONTH, mine: 2_000_000, share: null });
    expect(build({ rows: caseB, name: "강도현" }).feeMonth).toEqual({ month: MONTH, mine: 0, share: null });
  });

  it("관리자는 담당별 금액을 많은 차례로 모두 받고, 모으지 않은 담당은 0원으로 적지 않는다", () => {
    const admin = build({ rows: paidRows(), isAdmin: true, name: "관리자" }).feeMonth;
    expect(admin).toEqual({
      month: MONTH,
      mine: null,
      share: null,
      admin: {
        total: 9_100_000,
        undated: 70_000,
        rows: [
          { name: "오지훈", amount: 4_170_000 },
          { name: "한서윤", amount: 2_730_000 },
          { name: "문태오", amount: 2_200_000 },
          { name: "강도현", amount: 0 },
        ],
      },
    });
  });

  it("전사 줄에 소속별 합계가 있으면 관리자에게만 넘긴다", () => {
    const sides = { wedly: { amount: 6_900_000, undated: 70_000 }, external: { amount: 2_200_000, undated: 0 } };
    const rows = paidRows().map((line) => (line.consultantKey === "*all" ? { ...line, paid: { ...line.paid!, sides } } : line));
    expect(build({ rows, isAdmin: true, name: "관리자" }).feeMonth?.admin?.sides).toEqual(sides);
    expect(JSON.stringify(build({ rows }))).not.toContain("6900000");
  });

  it("관리자가 구분을 바꿔도 이번 달 금액은 회사 전체 그대로다", () => {
    const all = build({ rows: paidRows(), isAdmin: true }).feeMonth;
    expect(build({ rows: paidRows(), isAdmin: true, group: "ex" }).feeMonth).toEqual(all);
  });

  it("아직 모으지 않았거나 지난달에 모은 줄이면 0원이 아니라 모름이다", () => {
    expect(build().feeMonth).toBeNull();
    expect(build({ rows: paidRows(FEES, "2026-11") }).feeMonth).toBeNull();
    expect(build({ rows: [], isAdmin: true }).feeMonth).toBeNull();
  });

  it("내 줄만 아직 모으지 않았으면 내 금액은 모름이다", () => {
    const others = Object.fromEntries(Object.entries(FEES).filter(([name]) => name !== "한서윤"));
    expect(build({ rows: paidRows(others) }).feeMonth).toEqual({ month: MONTH, mine: null, share: null });
  });

  it("성공보수를 볼 수 없는 등급에는 본인 금액도 싣지 않는다", () => {
    const out = build({ rows: paidRows(), hideFee: true });
    expect(out).not.toHaveProperty("feeMonth");
    expect(JSON.stringify(out)).not.toContain("2730000");
  });
});
