// 「오늘 안내」의 읽는 쪽 셋이 정책 단계를 어떻게 보는가 — 단계 · 답의 모든 짝을 한 표로 고정한다(NO.1092).
import { describe, expect, it } from "vitest";
import { planStateOf, type GuideStage } from "./guide-day";
import { tracksDocs, wantsDocs } from "./guide-docs";
import type { DeadlineBucket } from "./types";

const at = (stage: string, decision: string | null = null): GuideStage => ({ stage, decision });
const bucket = { applyEnd: new Date("2026-03-10T14:59:59.000Z") } as DeadlineBucket;
const TODAY = "2026-03-02";

interface Expected {
  /** 하루 목록에서 본 상태 — 업무 현황에 없을 때 · 있을 때. */
  plan: [string, string];
  tracks: boolean;
  /** 서류를 챙기나 — 업무 현황에 없을 때 · 있을 때. */
  wants: [boolean, boolean];
}

const NEW: Omit<Expected, "plan"> = { tracks: true, wants: [false, true] };
const OVER = { plan: ["closed", "closed"] as [string, string], tracks: false, wants: [false, false] as [boolean, boolean] };

const CASES: [string, GuideStage | null, Expected][] = [
  ["줄 없음", null, { ...NEW, plan: ["new", "closed"] }],
  ["찾음", at("found"), { ...NEW, plan: ["new", "closed"] }],
  ["안내", at("guided"), { ...NEW, plan: ["follow", "follow"] }],
  ["생각해 봄", at("decided", "hold"), { plan: ["follow", "follow"], tracks: true, wants: [false, false] }],
  ["신청하기로 함", at("decided", "go"), { plan: ["follow", "follow"], tracks: true, wants: [true, true] }],
  ["신청 안 함", at("decided", "exclude"), OVER],
  ["신청", at("applied", "go"), OVER],
  ["건너뛴 신청", at("applied"), OVER],
  ["끝", at("closed", "go"), OVER],
  ["건너뛴 끝", at("closed"), OVER],
  ["모르는 단계", at("archived"), OVER],
];

describe("정책 단계를 읽는 곳", () => {
  it.each(CASES)("%s", (_name, stage, expected) => {
    const see = (inProgress: boolean, dismissed = false) => ({ stage, inProgress, dismissed, bucket });
    expect([planStateOf(see(false)), planStateOf(see(true))]).toEqual(expected.plan);
    expect(tracksDocs(see(false))).toBe(expected.tracks);
    expect([wantsDocs(see(false), TODAY), wantsDocs(see(true), TODAY)]).toEqual(expected.wants);
  });

  it.each(CASES)("%s — 「해당 없음」으로 내린 정책은 끝난 것으로 본다", (_name, stage) => {
    const match = { stage, inProgress: true, dismissed: true, bucket };
    expect([planStateOf(match), tracksDocs(match), wantsDocs(match, TODAY)]).toEqual(["closed", false, false]);
  });
});
