import { describe, expect, it } from "vitest";
import { buildSourcesSummary, mergeSourceCounts, type SourcesEntry } from "./sources-summary";
import { collectSourceNames } from "../collect/source-names";
import { proxyOnlySourceIds } from "../collect/board/source-list";

/**
 * ★회차 목록은 **설정값에 따라 달라진다** — `collectSourceNames()` 는 `POLICY_BOARD_PROXY_URL`
 *  이 있으면 국내 경유 전용 출처(대전신보 등)를 넣고, 없으면 뺀다. 그래서 그 함수 결과를
 *  그대로 기본 명부로 쓰면 **같은 시험이 내 컴퓨터에선 초록, 서버에선 빨강**이 된다
 *  (2026-09-07 ERP Railway 빌드 실측: 「회차 목록에 없는 출처」 시험이 expected 'error' to be
 *  'waiting' 으로 깨졌다 — 서버엔 경유 설정이 있어 대전신보가 회차 **안**이었다).
 *
 * 그래서 두 갈래를 **설정값과 무관하게 손으로 고정**한다.
 */
/** 경유가 **꺼진** 환경의 회차 목록 — 국내 경유 전용 출처가 빠져 있다. */
const PROXY_ONLY = new Set(proxyOnlySourceIds());
const NAMES = collectSourceNames().filter((n) => !PROXY_ONLY.has(n));
/** 경유가 **켜진** 환경의 회차 목록 — 국내 경유 전용 출처까지 든다(순서는 판정에 안 쓰인다). */
const NAMES_PROXIED = [...new Set([...collectSourceNames(), ...proxyOnlySourceIds()])];

const find = (entries: SourcesEntry[], id: string) => entries.find((e) => e.id === id)!;

function build(over: Partial<Parameters<typeof buildSourcesSummary>[0]> = {}) {
  return buildSourcesSummary({
    names: NAMES,
    countBy: new Map(),
    ledgerValue: null,
    capRows: [],
    capsUnknown: false,
    ...over,
  });
}

describe("mergeSourceCounts — 두 표의 건수 합치기", () => {
  it("공고 표와 상시 상품 표를 더한다 — 덮지 않는다", () => {
    const m = mergeSourceCounts(
      [{ source: "bizinfo", count: 1500 }],
      [{ source: "product-kinfa", count: 325 }, { source: "bizinfo", count: 3 }],
    );
    expect(m.get("bizinfo")).toBe(1503);
    expect(m.get("product-kinfa")).toBe(325);
  });
});

describe("수집원 현황 — 명부 + 건수 + 마지막 수집", () => {
  it("연결된 수집원에 건수와 마지막 저장 수가 붙는다", () => {
    const { entries, summary } = build({
      countBy: new Map([["bizinfo", 1500]]),
      ledgerValue: { lastReport: { ranAt: "2026-08-29T08:12:12Z",
        perSource: [{ name: "bizinfo", saved: 1500, error: null }] } },
    });
    const bizinfo = find(entries, "bizinfo");
    expect(bizinfo.status).toBe("connected");
    expect(bizinfo.count).toBe(1500);
    expect(bizinfo.lastSaved).toBe(1500);
    expect(bizinfo.hitCap).toBe(false);
    expect(summary.connected).toBeGreaterThan(20);
    expect(summary.lastRanAt).toBe("2026-08-29T08:12:12Z");
    // 미연결 행도 실려 온다
    expect(entries.some((e) => e.status === "waiting")).toBe(true);
  });

  it("쪽수 상한 장부를 행에 싣되 비고(note)는 건드리지 않는다", () => {
    const { entries } = build({
      ledgerValue: { lastReport: { ranAt: "2026-09-01T00:00:00Z", perSource: [] } },
      capRows: [{ key: "board-cap:semas", value: { hitCap: true, lastPageNew: 4, at: "2026-09-01T00:00:00.000Z" } }],
    });
    const semas = find(entries, "semas");
    expect(semas.hitCap).toBe(true);
    expect(semas.lastPageNew).toBe(4);
    expect(semas.note).toBe("");
  });

  it("⑦ 장부를 못 읽었으면 hitCap 을 false 로 만들지 않는다", () => {
    const { entries } = build({
      ledgerValue: { lastReport: { ranAt: "2026-09-02T00:00:00Z", perSource: [] } },
      capsUnknown: true,
    });
    const semas = find(entries, "semas");
    expect(semas.hitCap).not.toBe(false);
    expect(semas.hitCap).toBeNull();
  });

  it("★상시 상품은 다른 표에 있다 — 건수를 합쳐 준다(안 합치면 0 으로 보인다)", () => {
    const { entries } = build({
      countBy: mergeSourceCounts([{ source: "bizinfo", count: 10 }], [{ source: "product-kinfa", count: 325 }]),
      ledgerValue: { lastReport: { ranAt: "2026-09-03T00:00:00Z", perSource: [] } },
    });
    expect(find(entries, "product-kinfa").count).toBe(325);
    expect(find(entries, "bizinfo").count).toBe(10); // 두 표가 서로를 덮지 않는다
  });

  it("상품 표를 못 읽었으면 그 줄은 0 건 — 화면 전체가 죽지 않는다", () => {
    const { entries } = build({
      countBy: mergeSourceCounts([{ source: "bizinfo", count: 10 }], []),
      ledgerValue: { lastReport: { ranAt: "2026-09-03T00:00:00Z", perSource: [] } },
    });
    expect(find(entries, "product-kinfa").count).toBe(0);
  });

  it("연결됐는데 최근 회차 저장 0 + 오류면 status error 로 주고 요약에도 센다", () => {
    const { entries, summary } = build({
      ledgerValue: { lastReport: { ranAt: "2026-09-04T11:55:31Z", perSource: [
        { name: "kiat", saved: 0, error: "게시판 추출 전 단계 실패: selector: 행 0개" },
        { name: "bizinfo", saved: 1500, error: null },
      ] } },
    });
    const kiat = find(entries, "kiat");
    expect(kiat.status).toBe("error");
    expect(kiat.lastError).toContain("행 0개");
    expect(find(entries, "bizinfo").status).toBe("connected");
    expect(summary.error).toBe(1);
    expect(summary.excluded).toBeGreaterThanOrEqual(3);
  });

  it("★이어하기 중인 회차 결과가 완주한 보고서를 덮는다 — 배포에 끊긴 실패가 안 묻히게", () => {
    const { entries, summary } = build({
      countBy: new Map([["sida", 17]]),
      ledgerValue: {
        lastReport: { ranAt: "2026-09-04T00:00:00Z", perSource: [
          { name: "sida", saved: 17, error: null },
          { name: "bizinfo", saved: 1500, error: null },
        ] },
        cycle: { perSource: [{ name: "sida", saved: 0, error: "목록 행 0개" }] },
      },
    });
    const sida = find(entries, "sida");
    expect(sida.status).toBe("error");
    expect(sida.lastError).toBe("목록 행 0개");
    expect(sida.lastSaved).toBe(0);
    // 진행 중 회차에 없는 줄은 완주한 보고서 값 그대로
    expect(find(entries, "bizinfo").status).toBe("connected");
    expect(summary.error).toBe(1);
  });

  it("회차 장부가 손상돼도(perSource 가 배열이 아님) 값을 낸다", () => {
    const { entries } = build({
      ledgerValue: {
        lastReport: { ranAt: "2026-09-05T00:00:00Z", perSource: [{ name: "bizinfo", saved: 3, error: null }] },
        cycle: { perSource: "깨짐" },
      },
    });
    expect(find(entries, "bizinfo").lastSaved).toBe(3);
  });

  const DJ_LEDGER = {
    lastReport: { ranAt: "2026-09-05T11:58:21Z", perSource: [
      { name: "djsinbo", saved: 0, error: "게시판 추출 전 단계 실패: selector: fetch failed" },
    ] },
  };

  it("이번 회차 목록에 없는 출처에는 옛 회차의 오류·건수를 붙이지 않는다", () => {
    // 경유가 꺼진 환경의 명부 — djsinbo 는 회차 밖 → 명부 자리값 waiting.
    // ★명부를 손으로 넘긴다. `collectSourceNames()` 기본값은 설정값에 따라 갈려 서버에서만 깨진다.
    const { entries } = build({ names: NAMES, ledgerValue: DJ_LEDGER });
    const dj = find(entries, "djsinbo");
    expect(dj.status).toBe("waiting");
    expect(dj.lastError).toBeNull();
    expect(dj.lastSaved).toBeNull();
    expect(dj.note).toContain("국내 경유");
  });

  it("★회차 목록에 **있는** 출처(경유가 켜진 환경)에는 그 회차 오류가 그대로 붙어 error", () => {
    // 같은 장부인데 명부만 다르다 — 서버(경유 설정 있음)가 보는 모습.
    const { entries } = build({ names: NAMES_PROXIED, ledgerValue: DJ_LEDGER });
    const dj = find(entries, "djsinbo");
    expect(dj.status).toBe("error");
    expect(dj.lastError).toBe("게시판 추출 전 단계 실패: selector: fetch failed");
    expect(dj.lastSaved).toBe(0);
  });

  it("꼬리 시각은 글자일 때만 싣는다 — 장부가 깨져도 죽지 않는다", () => {
    expect(build({ ledgerValue: { lastTailAt: "2026-09-06T00:00:00Z" } }).summary.lastTailAt)
      .toBe("2026-09-06T00:00:00Z");
    expect(build({ ledgerValue: { lastTailAt: { 깨짐: 1 } } }).summary.lastTailAt).toBeNull();
  });

  it("★쪽수 상한 판정은 회차가 **시작한** 시각으로 잰다 — 재개 시각으로 재면 경고가 사라진다", () => {
    const capRows = [{ key: "board-cap:semas", value: { hitCap: true, lastPageNew: 4, at: "2026-09-05T09:00:00.000Z" } }];
    // 시작 09시 · 마지막 재개 15시. 시작 시각으로 재야 「그 뒤에 다시 안 돌았다」가 유지된다.
    const started = build({
      capRows,
      ledgerValue: { lastReport: { startedAt: "2026-09-05T08:00:00Z", ranAt: "2026-09-05T15:00:00Z", perSource: [] } },
    });
    expect(find(started.entries, "semas").hitCap).toBe(true);
  });
});

describe("수집원 현황 — 읽기 멈춤·새 글 없음", () => {
  const NOW = new Date("2026-12-24T03:00:00Z");
  const at = (day: string) => `${day}T03:00:00Z`;
  const ledgerValue = {
    lastReport: { ranAt: "2026-12-24T00:00:00Z", perSource: [
      { name: "bizinfo", fetched: 100, saved: 100, error: null },
      { name: "kiat", fetched: 0, saved: 0, error: "HTTP 404" },
      { name: "sida", fetched: 0, saved: 0, error: "목록 행 0개" },
      { name: "msit", fetched: 0, saved: 0, error: null },
      { name: "djsinbo", fetched: 0, saved: 0, error: "fetch failed" },
    ] },
  };
  const activity = [
    { source: "bizinfo", lastNewAt: at("2026-09-16"), lastSeenAt: at("2026-12-24") },
    { source: "kiat", lastNewAt: at("2026-10-28"), lastSeenAt: at("2026-10-28") },
    { source: "msit", lastNewAt: at("2026-12-20"), lastSeenAt: at("2026-12-20") },
    { source: "djsinbo", lastNewAt: at("2026-10-01"), lastSeenAt: at("2026-10-01") },
  ];

  it("activity 를 안 넘기면 health·stopped·quiet 칸이 아예 없다", () => {
    const { entries, summary } = build({ ledgerValue, now: NOW });
    expect(entries.some((e) => "health" in e)).toBe(false);
    expect("stopped" in summary).toBe(false);
    expect("quiet" in summary).toBe(false);
  });

  it("줄마다 health 를 붙이고 멈춤(never 포함)·새 글 없음을 센다", () => {
    const { entries, summary } = build({ ledgerValue, activity, now: NOW });
    expect(find(entries, "bizinfo").health).toEqual({ kind: "quiet", days: 99 });
    expect(find(entries, "kiat").health).toEqual({ kind: "stopped", days: 57 });
    expect(find(entries, "sida").health).toEqual({ kind: "never" });
    expect(find(entries, "msit").health).toEqual({ kind: "empty", days: 4 });
    expect(summary.stopped).toBe(2);
    expect(summary.quiet).toBe(1);
  });

  it("회차 목록에 없는 출처에는 health 를 붙이지 않는다", () => {
    const out = build({ names: NAMES, ledgerValue, activity, now: NOW });
    expect("health" in find(out.entries, "djsinbo")).toBe(false);

    const proxied = build({ names: NAMES_PROXIED, ledgerValue, activity, now: NOW });
    expect(find(proxied.entries, "djsinbo").health).toEqual({ kind: "stopped", days: 84 });
    expect(proxied.summary.stopped).toBe(3);
  });

  it("공고 표와 상품 표의 같은 출처는 더 늦은 시각으로 본다", () => {
    const { entries } = build({
      ledgerValue,
      activity: [...activity, { source: "kiat", lastNewAt: at("2026-12-23"), lastSeenAt: at("2026-12-23") }],
      now: NOW,
    });
    expect(find(entries, "kiat").health).toEqual({ kind: "ok" });
  });
});
