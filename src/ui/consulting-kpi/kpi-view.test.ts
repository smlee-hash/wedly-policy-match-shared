import { describe, expect, it } from "vitest";
import type { KpiPeerRow } from "../../serve/consulting-kpi/types";
import { aliasAt, asOfText, cardDescription, diffText, formatWon, labelsStacked, orderPeers, toneOf } from "./kpi-view";

describe("색 판정", () => {
  it("높을수록 좋음 — 평균 이상 초록, 10%p 이내 낮음 노랑, 그보다 낮음 빨강", () => {
    expect(toneOf(50, 50, "high")).toBe("good");
    expect(toneOf(51, 50, "high")).toBe("good");
    expect(toneOf(49, 50, "high")).toBe("near");
    expect(toneOf(40, 50, "high")).toBe("near");
    expect(toneOf(39, 50, "high")).toBe("bad");
  });

  it("위험 고객 비율은 방향이 반대다", () => {
    expect(toneOf(8, 16, "low")).toBe("good");
    expect(toneOf(16, 16, "low")).toBe("good");
    expect(toneOf(26, 16, "low")).toBe("near");
    expect(toneOf(27, 16, "low")).toBe("bad");
  });

  it("보이는 정수로 견준다 — 화면 숫자와 색이 어긋나지 않는다", () => {
    expect(toneOf(49.6, 50.4, "high")).toBe("good");
    expect(diffText(49.6, 50.4)).toBe("평균보다 0%p 높음");
  });

  it("「평균보다 N%p」의 부호", () => {
    expect(diffText(34, 36)).toBe("평균보다 2%p 낮음");
    expect(diffText(85, 76)).toBe("평균보다 9%p 높음");
    expect(diffText(8, 16)).toBe("평균보다 8%p 낮음");
  });
});

describe("글 모양", () => {
  it("원 단위 금액", () => {
    expect(formatWon(420_000_000)).toBe("4억 2,000만 원");
    expect(formatWon(300_000_000)).toBe("3억 원");
    expect(formatWon(1_100_000)).toBe("110만 원");
    expect(formatWon(9_000)).toBe("9,000원");
    expect(formatWon(0)).toBe("0원");
  });

  it("기준 시각은 한국 시각", () => {
    expect(asOfText("2026-12-22T00:10:00.000Z")).toBe("2026-12-22 09:10 기준");
    expect(asOfText("2026-12-21T15:00:00.000Z")).toBe("2026-12-22 00:00 기준");
    expect(asOfText(null)).toBe("");
    expect(asOfText("모름")).toBe("");
  });

  it("평균·1위 값이 가까우면 두 글자를 위아래로 가른다", () => {
    expect(labelsStacked(36, 55)).toBe(false);
    expect(labelsStacked(76, 85)).toBe(true);
    expect(labelsStacked(50, 68)).toBe(false);
    expect(labelsStacked(50, 67)).toBe(true);
  });
});

describe("성공보수 카드 설명", () => {
  it("60일 기준 옆에 90일 기준과 전체 기준을 함께 적는다", () => {
    const text = cardDescription("fee60", {
      fee60: { n: 10, d: 29, extra: { amount: 420_000_000 } },
      fee90: { n: 9, d: 22 },
      feeAll: { n: 12, d: 48 },
    });
    expect(text).toBe("계약 뒤 60일 지난 29곳 가운데 10곳 · 승인 4억 2,000만 원 · 90일 지난 고객 기준 41% · 전체 고객 기준 25%");
  });

  it("90일 지난 고객이 없으면 그 비율을 적지 않는다", () => {
    expect(cardDescription("fee60", { fee60: { n: 1, d: 3 }, fee90: { n: 0, d: 0 } })).toBe("계약 뒤 60일 지난 3곳 가운데 1곳");
  });
});

it("별칭은 가·나·다 순서이고 사람이 많아도 겹치지 않는다", () => {
  expect([0, 1, 2, 3, 4, 5].map(aliasAt).join()).toBe("컨설턴트 가,컨설턴트 나,컨설턴트 다,컨설턴트 라,컨설턴트 마,컨설턴트 바");
  expect(new Set(Array.from({ length: 60 }, (_, i) => aliasAt(i))).size).toBe(60);
});

describe("동료 순서", () => {
  const peer = (label: string, rate: number | null, d: number, uncollected = false): KpiPeerRow => ({
    label,
    me: false,
    external: uncollected,
    metrics: { guide: { rate, n: 0, d, late: 0, uncollected }, risk: { rate, n: 0, d, late: 0, uncollected } },
  });
  const peers = [
    peer("모름", null, 0, true), peer("둘째", 70, 10), peer("적음", 100, 4), peer("첫째", 90, 10),
    peer("같은둘째", 70, 10), peer("없음", null, 0), peer("넷째", 50, 10),
  ];

  it("높은 값부터, 같은 값은 같은 등수, 순위에서 빠진 줄은 뒤로·통화 미수집은 맨 뒤", () => {
    expect(orderPeers(peers, "guide", "high").map((r) => [r.peer.label, r.rank, r.state])).toEqual([
      ["첫째", 1, "ranked"], ["둘째", 2, "ranked"], ["같은둘째", 2, "ranked"], ["넷째", 4, "ranked"],
      ["적음", null, "unranked"], ["없음", null, "none"], ["모름", null, "uncollected"],
    ]);
  });

  it("위험 고객 비율은 낮은 값이 먼저", () => {
    expect(orderPeers(peers, "risk", "low").slice(0, 2).map((r) => r.peer.label)).toEqual(["넷째", "둘째"]);
  });
});
