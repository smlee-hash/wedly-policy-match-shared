import { describe, expect, it } from "vitest";
import {
  QUIET_AFTER_DAYS,
  STOPPED_AFTER_DAYS,
  indexSourceActivity,
  sourceHealthLabel,
  sourceHealthOf,
  type SourceActivity,
} from "./source-health";

/** 한국 시각 2026-12-24 12:00 */
const NOW = new Date("2026-12-24T03:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const act = (seenDays: number | null, newDays: number | null = seenDays): SourceActivity => ({
  source: "bizinfo",
  lastSeenAt: seenDays == null ? null : ago(seenDays),
  lastNewAt: newDays == null ? null : ago(newDays),
});

type Run = Parameters<typeof sourceHealthOf>[0]["run"];
const judge = (activity: SourceActivity | undefined, run?: Run, id = "bizinfo") =>
  sourceHealthOf({ id, activity, run, now: NOW });

const GOOD_RUN: Run = { fetched: 10, saved: 10, error: null };
const FAILED_RUN: Run = { fetched: 0, saved: 0, error: "HTTP 404" };

describe("회차가 오류로 끝난 곳", () => {
  it("한 번도 저장한 적이 없으면 never", () => {
    expect(judge(undefined, FAILED_RUN)).toEqual({ kind: "never" });
    expect(judge(act(null), FAILED_RUN)).toEqual({ kind: "never" });
  });

  it("2일 전에 읽었으면 아직 멈춤이 아니고 3일부터 멈춤", () => {
    expect(STOPPED_AFTER_DAYS).toBe(3);
    expect(judge(act(2), FAILED_RUN)).toEqual({ kind: "ok" });
    expect(judge(act(3), FAILED_RUN)).toEqual({ kind: "stopped", days: 3 });
    expect(judge(act(57), FAILED_RUN)).toEqual({ kind: "stopped", days: 57 });
  });

  it("어제 읽은 곳은 오늘 실패해도 멈춤이 아니다 — 새 글이 오래 없으면 그것을 말한다", () => {
    expect(judge(act(1), FAILED_RUN)).toEqual({ kind: "ok" });
    expect(judge(act(1, 40), FAILED_RUN)).toEqual({ kind: "quiet", days: 40 });
  });
});

describe("이번 회차에 없는 곳(run 없음)", () => {
  it("읽은 적이 없으면 unknown", () => {
    expect(judge(undefined)).toEqual({ kind: "unknown" });
    expect(judge(act(null))).toEqual({ kind: "unknown" });
  });

  it("마지막으로 읽은 날로 멈춤·새 글 없음을 가른다", () => {
    expect(judge(act(3))).toEqual({ kind: "stopped", days: 3 });
    expect(judge(act(2))).toEqual({ kind: "ok" });
    expect(judge(act(0, 45))).toEqual({ kind: "quiet", days: 45 });
  });
});

describe("오류 없이 끝난 회차", () => {
  it("fetched 가 0 이면 empty", () => {
    expect(judge(act(4, 50), { fetched: 0, error: null })).toEqual({ kind: "empty", days: 4 });
    expect(judge(undefined, { fetched: 0, error: "" })).toEqual({ kind: "empty", days: null });
  });

  it("fetched 가 없거나 null 이면 0 으로 보지 않는다", () => {
    expect(judge(act(0), { saved: 0, error: null })).toEqual({ kind: "ok" });
    expect(judge(act(0), { fetched: null, error: null })).toEqual({ kind: "ok" });
  });

  it("새 글 없음은 29일까지 아니고 30일부터", () => {
    expect(QUIET_AFTER_DAYS).toBe(30);
    expect(judge(act(0, 29), GOOD_RUN)).toEqual({ kind: "ok" });
    expect(judge(act(0, 30), GOOD_RUN)).toEqual({ kind: "quiet", days: 30 });
  });

  it("새 글을 저장한 날을 모르면 quiet 를 내지 않는다", () => {
    expect(judge(act(0, null), GOOD_RUN)).toEqual({ kind: "ok" });
  });

  it("상시 상품·work24·bojo24 는 새 글 없음을 보지 않되 멈춤은 본다", () => {
    for (const id of ["product-kinfa", "work24", "bojo24"]) {
      expect(judge(act(0, 200), GOOD_RUN, id), id).toEqual({ kind: "ok" });
      expect(judge(act(5, 200), FAILED_RUN, id), id).toEqual({ kind: "stopped", days: 5 });
    }
  });
});

describe("날짜 세기 — 한국 시각 달력 날짜", () => {
  const at = (lastSeenAt: string | Date, now: string) =>
    sourceHealthOf({
      id: "bizinfo",
      activity: { source: "bizinfo", lastSeenAt, lastNewAt: null },
      run: { fetched: 0, error: null },
      now: new Date(now),
    });

  it("12월 21일 23시 → 24일 1시는 3일", () => {
    expect(at("2026-12-21T23:00:00+09:00", "2026-12-24T01:00:00+09:00")).toEqual({ kind: "empty", days: 3 });
  });

  it("UTC 로는 날짜가 3일 벌어져도 한국 날짜로 2일이면 2일", () => {
    expect(at("2026-12-20T15:30:00Z", "2026-12-23T14:30:00Z")).toEqual({ kind: "empty", days: 2 });
  });

  it("미래 시각은 0일", () => {
    expect(at(ago(-5), NOW.toISOString())).toEqual({ kind: "empty", days: 0 });
  });

  it("Date 값도 읽는다", () => {
    expect(at(new Date(ago(7)), NOW.toISOString())).toEqual({ kind: "empty", days: 7 });
  });

  it("읽을 수 없는 날짜 글자는 없는 것으로 본다", () => {
    const broken: SourceActivity = { source: "bizinfo", lastSeenAt: "어제쯤", lastNewAt: "예전" };
    expect(judge(broken)).toEqual({ kind: "unknown" });
    expect(judge(broken, FAILED_RUN)).toEqual({ kind: "never" });
    expect(judge(broken, GOOD_RUN)).toEqual({ kind: "ok" });
  });
});

describe("indexSourceActivity — 여러 표 합치기", () => {
  it("같은 출처는 칸마다 더 늦은 쪽을 남긴다", () => {
    const merged = indexSourceActivity(
      [{ source: "bizinfo", lastNewAt: ago(1), lastSeenAt: ago(9) }],
      [
        { source: "bizinfo", lastNewAt: ago(8), lastSeenAt: ago(2) },
        { source: "product-kinfa", lastNewAt: null, lastSeenAt: ago(3) },
      ],
    );
    expect(merged.get("bizinfo")).toEqual({ source: "bizinfo", lastNewAt: ago(1), lastSeenAt: ago(2) });
    expect(merged.get("product-kinfa")).toEqual({ source: "product-kinfa", lastNewAt: null, lastSeenAt: ago(3) });
    expect(merged.size).toBe(2);
  });

  it("빈 값·읽을 수 없는 글자는 읽히는 날짜를 덮지 않는다", () => {
    const merged = indexSourceActivity(
      [{ source: "a", lastNewAt: ago(1), lastSeenAt: "깨짐" }],
      [{ source: "a", lastNewAt: null, lastSeenAt: ago(2) }],
      [{ source: "a", lastNewAt: "깨짐", lastSeenAt: null }],
    );
    expect(merged.get("a")).toEqual({ source: "a", lastNewAt: ago(1), lastSeenAt: ago(2) });
  });
});

describe("sourceHealthLabel", () => {
  it("보일 것이 있는 판정만 말이 있다", () => {
    expect(sourceHealthLabel({ kind: "stopped", days: 57 })).toBe("읽기 멈춤 57일");
    expect(sourceHealthLabel({ kind: "never" })).toBe("한 번도 읽지 못함");
    expect(sourceHealthLabel({ kind: "empty", days: 4 })).toBe("목록 0건 4일");
    expect(sourceHealthLabel({ kind: "empty", days: 0 })).toBe("목록 0건");
    expect(sourceHealthLabel({ kind: "empty", days: null })).toBe("목록 0건");
    expect(sourceHealthLabel({ kind: "quiet", days: 99 })).toBe("새 글 없음 99일");
    expect(sourceHealthLabel({ kind: "ok" })).toBe("");
    expect(sourceHealthLabel({ kind: "unknown" })).toBe("");
    expect(sourceHealthLabel(undefined)).toBe("");
  });
});
