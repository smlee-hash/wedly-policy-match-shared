import { describe, expect, it } from "vitest";
import type { BusinessProfile } from "../../engine/match-engine";
import { deriveCases } from "./derive";
import type {
  CaseEvent,
  CaseJourney,
  CaseMatch,
  CaseOutcome,
  CaseReview,
  CaseSource,
  CaseWrite,
  StoredCase,
} from "./types";

/** 2026년 3월 `d` 일 한국 낮. */
const day = (d: number) => new Date(Date.UTC(2026, 2, d, 3));
const NOW = day(20);
const LATER = day(28);
const NO_DAYS = { toDecide: null, toApply: null, toResult: null };

const ev = (d: number, action: string, over: Partial<CaseEvent> = {}): CaseEvent => ({
  id: `${action}${d}`,
  attempt: 1,
  at: day(d),
  seq: 0,
  action,
  fromStage: null,
  toStage: null,
  decision: null,
  result: null,
  refKind: null,
  refId: null,
  note: "",
  ...over,
});
const resultAt = (d: number, value: string, over: Partial<CaseEvent> = {}) => ev(d, "result", { result: value, ...over });

const guide = ev(2, "guide");
const decide = ev(4, "decide", { decision: "go" });
const apply = ev(7, "apply");

const journey = (over: Partial<CaseJourney> = {}): CaseJourney => ({
  id: "j1",
  customerKey: "b:0000000000",
  ownerName: "",
  bucketKey: "정책열쇠",
  attempt: 1,
  stage: "closed",
  decision: "go",
  decisionReason: "",
  guidedAt: day(2),
  decidedAt: day(4),
  appliedAt: day(7),
  result: "approved",
  closedAt: day(12),
  ...over,
});

const outcome = (over: Partial<CaseOutcome> = {}): CaseOutcome => ({
  id: "o1",
  attempt: 1,
  stage: "selected",
  appliedAt: "2026-03-07",
  selectedAt: "2026-03-12",
  failedAt: null,
  failureCategory: null,
  ...over,
});
const failedOutcome = (failureCategory: string | null, over: Partial<CaseOutcome> = {}) =>
  outcome({ stage: "failed", selectedAt: null, failedAt: "2026-03-12", failureCategory, ...over });

const review = (over: Partial<CaseReview> = {}): CaseReview => ({
  attempt: 1,
  blockerKinds: ["docs"],
  updatedAt: day(15),
  ...over,
});

const profile: BusinessProfile = { companyName: "가나상사", industry: "식품 제조업", region: "서울", employeeCount: 3 };
const match: CaseMatch = {
  tier: "high",
  checkItems: [{ label: "매출", what: "매출 확인", group: "company", rank: 1, where: "재무제표", field: "revenue" }],
};

/** 선정으로 끝난 건. */
const source = (over: Partial<CaseSource> = {}): CaseSource => ({
  journey: journey(),
  events: [guide, decide, apply, resultAt(12, "approved")],
  outcomes: [outcome()],
  reviews: [],
  bucket: { title: "가상 지원사업", category: "정책자금", agency: "가상진흥원" },
  match,
  profile,
  stored: [],
  ...over,
});

/** 탈락으로 끝난 건. */
const rejected = (over: Partial<CaseSource> = {}): CaseSource =>
  source({
    journey: journey({ result: "rejected" }),
    events: [guide, decide, apply, resultAt(12, "rejected")],
    outcomes: [failedOutcome("score")],
    ...over,
  });

/** 「신청 안 함」으로 끝난 건. */
const excluded = (over: Partial<CaseSource> = {}): CaseSource =>
  source({
    journey: journey({
      stage: "decided",
      decision: "exclude",
      decisionReason: "기타",
      appliedAt: null,
      result: null,
      closedAt: null,
    }),
    events: [guide, ev(4, "decide", { decision: "exclude", note: "기타" })],
    outcomes: [],
    ...over,
  });

/** 아직 안 끝난 단계 줄(신청하기로 함). */
const going = (over: Partial<CaseJourney> = {}) =>
  journey({ stage: "decided", appliedAt: null, result: null, closedAt: null, ...over });

/** 쓰기 목록을 저장된 줄에 반영한다. */
function saved(src: CaseSource, writes: readonly CaseWrite[]): CaseSource {
  let stored = [...src.stored];
  for (const write of writes) {
    if (write.kind === "create") {
      stored.push({
        ...write.facts,
        id: `row${write.facts.attempt}`,
        shareStatus: "none",
        confirmedAt: null,
        editedAt: null,
      });
    } else if (write.kind === "update") {
      stored = stored.map((row) => (row.id === write.id ? { ...row, ...write.changed } : row));
    } else {
      stored = stored.filter((row) => row.id !== write.id);
    }
  }
  return { ...src, stored };
}

/** 계산해 반영하고, 같은 원본으로 다시 계산하면 아무것도 나오지 않는지까지 본다. */
function run(src: CaseSource, now: Date = NOW) {
  const writes = deriveCases(src, now);
  const next = saved(src, writes);
  expect(deriveCases(next, now)).toEqual([]);
  expect(deriveCases(next, LATER)).toEqual([]);
  return { writes, stored: next.stored };
}

function rowOf(rows: readonly StoredCase[], attempt = 1): StoredCase {
  const found = rows.find((row) => row.attempt === attempt);
  if (!found) throw new Error(`${attempt}번째 도전 줄이 없다`);
  return found;
}

/** 새로 계산한 줄 하나. */
const fresh = (src: CaseSource, attempt = 1) => rowOf(run(src).stored, attempt);

/** 저장된 줄에 사람이 확인한 글이 있는 것처럼 만든다. */
const withText = (
  rows: readonly StoredCase[],
  over: Partial<StoredCase> = { shareStatus: "shared", confirmedAt: day(13) },
): StoredCase[] => rows.map((row) => ({ ...row, ...over }));

describe("새 줄", () => {
  it("선정으로 끝난 건의 모든 칸을 채운다", () => {
    expect(run(source()).writes).toEqual([
      {
        kind: "create",
        facts: {
          attempt: 1,
          policyTitle: "가상 지원사업",
          category: "정책자금",
          agency: "가상진흥원",
          result: "approved",
          closedAt: day(12),
          bands: { industry: "제조", employees: "1~4명", region: "서울" },
          tier: "high",
          checkKeys: ["field:revenue"],
          stampedAt: NOW,
          blockerKinds: [],
          reviewedAt: null,
          rejectKind: "",
          dismissReason: "",
          stageDays: { toDecide: 2, toApply: 3, toResult: 5 },
          outcomeId: "o1",
          hiddenAt: null,
          sourceChangedAt: null,
        },
      },
    ]);
  });

  it("공고 · 판정 줄 · 회사 조건이 없으면 빈 값", () => {
    expect(fresh(source({ bucket: null, match: null, profile: null }))).toMatchObject({
      policyTitle: "",
      category: "",
      agency: "",
      bands: {},
      tier: "",
      checkKeys: [],
      stampedAt: NOW,
    });
  });

  it("등급이 없는 판정 줄은 빈 글", () => {
    expect(fresh(source({ match: { tier: null, checkItems: [] } }))).toMatchObject({ tier: "", checkKeys: [] });
  });
});

describe("지금 도전의 상태 — 단계 줄이 정본", () => {
  it.each([
    ["찾음", { stage: "found" }],
    ["안내", { stage: "guided" }],
    ["생각해 봄", { stage: "decided", decision: "hold" }],
    ["답 없음", { stage: "decided", decision: null }],
    ["모르는 단계", { stage: "어딘가" }],
  ])("%s 은 사례 줄이 없다", (_name, over) => {
    expect(run(source({ journey: journey(over) })).writes).toEqual([]);
  });

  it("생각해 봄으로 바뀌면 글 없는 줄은 지운다", () => {
    const { stored } = run(source());
    const next = run(source({ journey: journey({ stage: "decided", decision: "hold" }), stored }));
    expect(next.writes).toEqual([{ kind: "delete", id: "row1" }]);
  });

  it.each([
    ["신청하기로 함", going()],
    ["신청", journey({ stage: "applied", result: null, closedAt: null })],
  ])("%s 는 줄만 있고 결과가 없다", (_name, stageLine) => {
    const row = fresh(source({ journey: stageLine, events: [guide, decide], outcomes: [] }));
    expect(row).toMatchObject({ result: null, closedAt: null, rejectKind: "", dismissReason: "", hiddenAt: null });
    expect(row.stageDays.toResult).toBeNull();
  });

  it.each([
    ["approved", { result: "approved" }, "approved"],
    ["rejected", { result: "rejected" }, "rejected"],
    ["신청한 뒤 dropped", { result: "dropped" }, "dropped"],
    ["신청 없이 dropped", { result: "dropped", appliedAt: null }, "excluded"],
  ])("끝 · %s → %s", (_name, over, expected) => {
    expect(fresh(source({ journey: journey(over) })).result).toBe(expected);
  });

  it("옛 줄(끝 · 포기 · 신청한 날 없음)은 「신청 안 함」", () => {
    const row = fresh(
      source({
        journey: journey({ decision: null, decidedAt: null, result: "dropped", appliedAt: null }),
        events: [],
        outcomes: [],
      }),
    );
    expect(row).toMatchObject({ result: "excluded", closedAt: day(12), stageDays: NO_DAYS, outcomeId: null });
  });

  it("「신청 안 함」에 끝난 날이 비면 답한 날", () => {
    expect(fresh(excluded())).toMatchObject({
      result: "excluded",
      closedAt: day(4),
      dismissReason: "기타",
      stageDays: { toDecide: 2, toApply: null, toResult: null },
    });
  });
});

describe("걸린 날", () => {
  it("안내 · 고객 답을 건너뛰고 신청한 건은 0 이 아니라 모름", () => {
    const row = fresh(
      source({
        journey: journey({ decision: null, guidedAt: null, decidedAt: null }),
        events: [apply, resultAt(12, "approved")],
      }),
    );
    expect(row.stageDays).toEqual({ toDecide: null, toApply: null, toResult: 5 });
  });

  it("decide 가 둘이면 마지막 답으로 잰다", () => {
    const again = ev(6, "decide", { decision: "go" });
    const row = fresh(source({ events: [guide, decide, again, apply, resultAt(12, "approved")] }));
    expect(row.stageDays).toEqual({ toDecide: 4, toApply: 1, toResult: 5 });
  });

  it("답한 뒤에 다시 안내해도 답하기 전 안내로 잰다", () => {
    const row = fresh(source({ events: [guide, decide, ev(5, "guide"), apply, resultAt(12, "approved")] }));
    expect(row.stageDays.toDecide).toBe(2);
  });

  it("답과 같은 때에 적은 안내는 0일이다", () => {
    const both = [ev(4, "guide", { seq: 0 }), ev(4, "decide", { seq: 1, decision: "go" })];
    expect(fresh(source({ events: [...both, apply, resultAt(12, "approved")] })).stageDays.toDecide).toBe(0);
  });

  it("답과 같은 때라도 답 뒤에 적은 안내로는 재지 않는다", () => {
    const events = [guide, ev(4, "decide", { seq: 0, decision: "go" }), ev(4, "guide", { seq: 1 }), apply, resultAt(12, "approved")];
    expect(fresh(source({ events })).stageDays.toDecide).toBe(2);
  });

  it.each(["", "  ", "3월쯤"])("성과 줄의 신청일 글이 날짜가 아니면(「%s」) 다음 것을 쓴다", (appliedAt) => {
    const outcomes = [outcome({ appliedAt: "2026-03-05" }), outcome({ id: "o2", appliedAt })];
    expect(fresh(source({ outcomes })).stageDays.toApply).toBe(1);
    expect(fresh(source({ outcomes: [outcome({ appliedAt })] })).stageDays.toApply).toBe(3);
  });

  it("한국 달력 날짜로 센다", () => {
    const row = fresh(
      source({
        events: [
          ev(2, "guide", { at: new Date("2026-03-02T14:59:00Z") }),
          ev(2, "decide", { id: "d", decision: "go", at: new Date("2026-03-02T15:01:00Z") }),
        ],
        journey: going(),
        outcomes: [],
      }),
    );
    expect(row.stageDays.toDecide).toBe(1);
  });

  it("날짜가 거꾸로면 모름", () => {
    const row = fresh(source({ outcomes: [outcome({ appliedAt: "2026-03-01" })] }));
    expect(row.stageDays).toEqual({ toDecide: 2, toApply: null, toResult: 11 });
  });

  it("안내 줄이 없으면 첫 도전만 단계 줄의 안내 날짜를 쓴다", () => {
    const row = fresh(source({ events: [decide, apply, resultAt(12, "approved")] }));
    expect(row.stageDays.toDecide).toBe(2);
    const second = fresh(
      source({
        journey: journey({ attempt: 2 }),
        events: [ev(4, "decide", { attempt: 2, decision: "go" })],
        outcomes: [],
      }),
      2,
    );
    expect(second.stageDays.toDecide).toBeNull();
  });

  it.each([
    ["성과 줄", [outcome({ appliedAt: "2026-03-05" })], day(6), 1],
    ["단계 줄", [outcome({ appliedAt: null })], day(6), 2],
    ["신청 기록", [outcome({ appliedAt: null })], null, 3],
  ])("신청일은 %s 것을 먼저 쓴다", (_name, outcomes, appliedAt, toApply) => {
    expect(fresh(source({ journey: journey({ appliedAt }), outcomes })).stageDays.toApply).toBe(toApply);
  });
});

describe("탈락 이유", () => {
  it("사유 분류를 글자 그대로 찍는다 — 모르는 값도", () => {
    expect(fresh(rejected({ outcomes: [failedOutcome("처음 보는 값")] })).rejectKind).toBe("처음 보는 값");
    expect(fresh(rejected({ outcomes: [failedOutcome(null)] })).rejectKind).toBe("");
  });

  it("성과 줄이 여럿이면 마지막 탈락 줄, 번호는 마지막 줄", () => {
    const outcomes = [
      failedOutcome("docs"),
      failedOutcome("budget", { id: "o2" }),
      outcome({ id: "o3", stage: "applied", selectedAt: null }),
    ];
    expect(fresh(rejected({ outcomes }))).toMatchObject({ rejectKind: "budget", outcomeId: "o3" });
  });

  it("뒤에 온 포기 줄이 탈락 이유를 덮지 않는다", () => {
    const outcomes = [failedOutcome("docs"), failedOutcome("gaveup", { id: "o2" })];
    expect(fresh(rejected({ outcomes })).rejectKind).toBe("docs");
    expect(fresh(rejected({ outcomes: [failedOutcome("gaveup")] })).rejectKind).toBe("");
  });

  it("이유만 나중에 고치면 그 칸만 바뀐다", () => {
    const stored = withText(run(rejected()).stored);
    const next = run(rejected({ stored, outcomes: [failedOutcome("requirement")] }));
    expect(next.writes).toEqual([{ kind: "update", id: "row1", changed: { rejectKind: "requirement" } }]);
  });

  it("다시 심사로 선정되면 탈락 이유가 빈다", () => {
    const stored = withText(run(rejected()).stored);
    const next = run(
      source({
        events: [guide, decide, apply, resultAt(12, "rejected"), resultAt(16, "approved")],
        outcomes: [outcome({ failureCategory: "score" })],
        stored,
      }),
    );
    expect(next.writes).toEqual([
      { kind: "update", id: "row1", changed: { result: "approved", rejectKind: "", sourceChangedAt: NOW } },
    ]);
  });
});

describe("「신청 안 함」 이유", () => {
  it("단계 줄의 까닭을 먼저, 비면 마지막 답의 글", () => {
    expect(fresh(excluded()).dismissReason).toBe("기타");
    const stageLine = { ...excluded().journey, decisionReason: "" };
    const events = [ev(4, "decide", { decision: "exclude", note: "자격이 안 됨" })];
    expect(fresh(excluded({ journey: stageLine, events })).dismissReason).toBe("자격이 안 됨");
  });

  it.each([
    ["자격이 안 됨: 김가나 대표 010-1234-5678 통화", "자격이 안 됨"],
    ["  고객이 원하지 않음 : 내년에", "고객이 원하지 않음"],
    ["이미 신청함: 은행에서 직접", "고객이 따로 신청함"],
    ["고객이 따로 신청함", "고객이 따로 신청함"],
  ])("정한 이유만 남기고 뒤에 적은 글은 버린다: %s", (decisionReason, reason) => {
    const stageLine = { ...excluded().journey, decisionReason };
    expect(fresh(excluded({ journey: stageLine })).dismissReason).toBe(reason);
  });

  it.each(["김가나 대표가 싫다고 함", "자격이 안 됨 같음", ": 기타", ""])("정한 이유로 읽히지 않으면 비운다: %s", (text) => {
    const stageLine = { ...excluded().journey, decisionReason: text };
    const events = [ev(4, "decide", { decision: "exclude", note: text })];
    expect(fresh(excluded({ journey: stageLine, events })).dismissReason).toBe("");
  });

  it("단계 줄의 글이 정한 이유가 아니면 마지막 답의 이유를 쓴다", () => {
    const stageLine = { ...excluded().journey, decisionReason: "전화함" };
    const events = [ev(4, "decide", { decision: "exclude", note: "다른 정책으로 진행: 전화함" })];
    expect(fresh(excluded({ journey: stageLine, events })).dismissReason).toBe("다른 정책으로 진행");
  });

  it("신청하기로 한 답의 글은 까닭이 아니다", () => {
    const stopped = journey({ result: "dropped", appliedAt: null, decisionReason: "전화로 신청하기로 함" });
    const events = [guide, ev(4, "decide", { decision: "go", note: "바로 신청하기로 함" }), resultAt(12, "dropped")];
    expect(fresh(source({ journey: stopped, events, outcomes: [] }))).toMatchObject({
      result: "excluded",
      dismissReason: "",
    });
  });

  it("신청 안 함이 아니면 빈 글", () => {
    expect(fresh(source({ journey: journey({ decisionReason: "전화로 신청하기로 함" }) })).dismissReason).toBe("");
  });
});

describe("돌아보기", () => {
  it("아는 분류만 겹치지 않게, 그 도전 것만", () => {
    const reviews = [
      review({ blockerKinds: ["docs", "모르는 값", "docs", "other"] }),
      review({ attempt: 2, blockerKinds: ["budget"] }),
    ];
    expect(fresh(source({ reviews }))).toMatchObject({ blockerKinds: ["docs", "other"], reviewedAt: day(15) });
  });

  it("없으면 빈 값", () => {
    expect(fresh(source())).toMatchObject({ blockerKinds: [], reviewedAt: null });
  });
});

/** 첫 도전이 탈락하고 다시 도전해 신청까지 한 원본. */
const retried = (over: Partial<CaseSource> = {}): CaseSource =>
  source({
    journey: journey({ attempt: 2, stage: "applied", decidedAt: day(14), appliedAt: day(16), result: null, closedAt: null }),
    events: [
      guide,
      decide,
      apply,
      resultAt(12, "rejected"),
      ev(14, "retry", { attempt: 2 }),
      ev(16, "apply", { attempt: 2 }),
    ],
    outcomes: [failedOutcome("score"), outcome({ id: "o2", attempt: 2, stage: "applied", appliedAt: "2026-03-16", selectedAt: null })],
    ...over,
  });

describe("다시 도전", () => {
  it("줄이 둘이고 앞 줄 결과가 그대로다", () => {
    const { writes, stored } = run(retried());
    expect(writes.map((write) => write.kind)).toEqual(["create", "create"]);
    expect(rowOf(stored, 1)).toMatchObject({
      result: "rejected",
      rejectKind: "score",
      closedAt: day(12),
      outcomeId: "o1",
      stageDays: { toDecide: 2, toApply: 3, toResult: 5 },
    });
    expect(rowOf(stored, 2)).toMatchObject({ result: null, outcomeId: "o2", stageDays: NO_DAYS });
  });

  it("앞 줄이 저장돼 있으면 새 줄만 만든다", () => {
    const { stored } = run(rejected());
    expect(run(retried({ stored })).writes).toEqual([expect.objectContaining({ kind: "create" })]);
  });

  /** 회사 조건과 판정이 그 뒤 바뀌었다. 앞 줄을 다시 찍으면 이 값이 들어간다. */
  const moved: Partial<CaseSource> = {
    profile: { ...profile, employeeCount: 80, region: "부산" },
    match: { ...match, tier: "low" },
  };

  it("적은 날과 끝난 날이 달라도 앞 줄은 끝난 때 그대로다", () => {
    // 단계 줄의 끝난 날은 12일, 기록 줄을 적은 때는 15일.
    const events = [guide, decide, apply, resultAt(15, "rejected")];
    const { stored } = run(rejected({ events }));
    const after = run(retried({ events: [...events, ev(16, "retry", { attempt: 2 })], stored, ...moved }), LATER);
    expect(rowOf(after.stored, 1)).toEqual(rowOf(stored, 1));
  });

  it("기록이 쌓이기 전에 끝난 옛 건도 결과가 지워지지 않는다", () => {
    const { stored } = run(rejected({ events: [], outcomes: [] }));
    expect(rowOf(stored, 1).result).toBe("rejected");
    const after = run(retried({ events: [ev(14, "retry", { attempt: 2 })], outcomes: [], stored, ...moved }), LATER);
    expect(rowOf(after.stored, 1)).toEqual(rowOf(stored, 1));
  });

  it("「신청 안 함」이던 옛 건을 다시 도전해도 까닭이 남는다", () => {
    const { stored } = run(excluded({ events: [] }));
    const after = run(retried({ events: [ev(14, "retry", { attempt: 2 })], outcomes: [], stored }), LATER);
    expect(rowOf(after.stored, 1)).toMatchObject({ result: "excluded", dismissReason: "기타" });
  });

  describe("기록이 쌓이기 전에 끝난 옛 건에 돌아보기만 남기고 다시 도전하면", () => {
    const reviewed = [ev(15, "review"), ev(16, "retry", { attempt: 2 })];

    it.each([
      ["탈락", rejected({ events: [], outcomes: [] }), "rejected"],
      ["신청 안 함", excluded({ events: [] }), "excluded"],
    ])("앞 줄(%s)의 결과 · 끝난 날 · 까닭이 그대로고 공유한 글도 감추지 않는다", (_name, old, expected) => {
      const { stored } = run(old);
      for (const rows of [stored, withText(stored)]) {
        const after = run(retried({ events: reviewed, outcomes: [], reviews: [review()], stored: rows }), LATER);
        const { result, closedAt, dismissReason } = rowOf(rows, 1);
        expect(rowOf(after.stored, 1)).toMatchObject({ result, closedAt, dismissReason, hiddenAt: null });
        expect(result).toBe(expected);
      }
    });

    it("저장된 줄이 없으면 빈 줄을 만들지 않는다", () => {
      const after = run(retried({ events: reviewed, outcomes: [], reviews: [review()] }), LATER);
      expect(after.stored.map((row) => row.attempt)).toEqual([2]);
    });
  });

  it("앞 도전의 탈락 이유 · 돌아보기를 나중에 고치면 그 칸만 바뀐다", () => {
    const { stored } = run(rejected());
    const outcomes = [failedOutcome("docs"), outcome({ id: "o2", attempt: 2, stage: "applied", selectedAt: null })];
    const { writes } = run(retried({ stored, outcomes, reviews: [review()], ...moved }), LATER);
    expect(writes[0]).toEqual({
      kind: "update",
      id: "row1",
      changed: { rejectKind: "docs", blockerKinds: ["docs"], reviewedAt: day(15) },
    });
  });

  it("앞 도전의 결과가 뒤집히면 새 결과로 다시 찍는다", () => {
    const { stored } = run(rejected());
    const outcomes = [outcome(), outcome({ id: "o2", attempt: 2, stage: "applied", selectedAt: null })];
    const events = [guide, decide, apply, resultAt(12, "rejected"), resultAt(18, "approved"), ev(14, "retry", { attempt: 2 })];
    const after = run(retried({ stored, outcomes, events }), LATER);
    expect(rowOf(after.stored, 1)).toMatchObject({ result: "approved", closedAt: day(18), rejectKind: "" });
  });

  it("다시 도전을 되돌리면 둘째 줄만 지운다 — 글이 있어도", () => {
    const stored = withText(run(retried()).stored);
    expect(run(rejected({ stored })).writes).toEqual([{ kind: "delete", id: "row2" }]);
  });
});

describe("지난 도전 — 기록 줄과 성과 줄로 되짚는다", () => {
  /** 지금은 둘째 도전이 찾음 단계라 첫 도전 줄만 생긴다. */
  const past = (events: CaseEvent[], outcomes: CaseOutcome[], over: Partial<CaseSource> = {}) =>
    source({ journey: journey({ attempt: 2, stage: "found", guidedAt: null }), events, outcomes, ...over });

  it.each([
    ["selected", null, "approved"],
    ["guaranteed", null, "approved"],
    ["received", null, "approved"],
    ["failed", "score", "rejected"],
    ["failed", null, "rejected"],
    ["failed", "gaveup", "dropped"],
  ])("성과 줄 %s(%s) → %s", (stage, failureCategory, expected) => {
    expect(fresh(past([apply], [outcome({ stage, failureCategory })])).result).toBe(expected);
  });

  it("결과 기록이 성과 줄보다 먼저다", () => {
    expect(fresh(past([apply, resultAt(12, "dropped")], [outcome()])).result).toBe("dropped");
  });

  it("끝난 날은 성과 줄 날짜의 한국 0시", () => {
    expect(fresh(past([apply], [failedOutcome("docs")])).closedAt).toEqual(new Date("2026-03-11T15:00:00Z"));
    expect(fresh(past([apply], [outcome()])).closedAt).toEqual(new Date("2026-03-11T15:00:00Z"));
  });

  it("신청한 흔적이 없는 포기는 「신청 안 함」", () => {
    const gaveUp = failedOutcome("gaveup", { appliedAt: null });
    expect(fresh(past([decide], [gaveUp])).result).toBe("excluded");
    expect(fresh(past([decide], [{ ...gaveUp, appliedAt: "" }])).result).toBe("excluded");
    expect(fresh(past([decide], [{ ...gaveUp, appliedAt: "3월쯤" }])).result).toBe("excluded");
    expect(fresh(past([decide, resultAt(12, "dropped")], [])).result).toBe("excluded");
  });

  it("마지막 답이 「신청 안 함」", () => {
    const row = fresh(past([decide, ev(6, "decide", { decision: "exclude", note: "기타" })], []));
    expect(row).toMatchObject({ result: "excluded", closedAt: day(6), dismissReason: "기타" });
  });

  it("그래도 모르면 결과 없이 줄만 — 끝난 날은 마지막 decide", () => {
    const row = fresh(past([guide, decide, apply], []));
    expect(row).toMatchObject({ result: null, closedAt: day(4), hiddenAt: null });
    expect(row.stageDays).toEqual({ toDecide: 2, toApply: 3, toResult: null });
  });

  it("decide 도 없으면 끝난 날은 그 도전의 마지막 기록", () => {
    expect(fresh(past([guide, apply], []))).toMatchObject({ result: null, closedAt: day(7) });
  });

  it("남은 것이 하나도 없으면 줄을 만들지 않는다", () => {
    expect(run(past([], [])).writes).toEqual([]);
    expect(run(past([ev(3, "delay")], [])).writes).toEqual([]);
  });

  it("settle 뒤에는 결과가 없다", () => {
    const events = [decide, apply, resultAt(12, "approved"), ev(13, "settle")];
    expect(fresh(past(events, [outcome({ stage: "applied", selectedAt: null })])).result).toBeNull();
  });

  it("글이 있는 지난 줄의 결과를 모르게 되면 감춘다", () => {
    const events = [decide, apply, resultAt(12, "approved")];
    const stored = withText(run(past(events, [outcome()])).stored);
    const next = run(past([...events, ev(13, "settle")], [], { stored }));
    expect(rowOf(next.stored)).toMatchObject({ result: null, closedAt: null, stageDays: NO_DAYS, hiddenAt: NOW });
  });
});

describe("지금 도전의 settle", () => {
  it("단계 줄이 신청으로 돌아가면 결과 · 분기 · 탈락 이유가 빈다", () => {
    const { stored } = run(rejected());
    const next = run(
      rejected({
        journey: journey({ stage: "applied", result: null, closedAt: null }),
        events: [guide, decide, apply, resultAt(12, "rejected"), ev(13, "settle")],
        outcomes: [outcome({ stage: "applied", selectedAt: null })],
        stored,
      }),
    );
    expect(rowOf(next.stored)).toMatchObject({ result: null, closedAt: null, rejectKind: "", hiddenAt: null });
    expect(rowOf(next.stored).stageDays.toResult).toBeNull();
  });
});

describe("글이 있는 줄은 지우지 않고 감춘다", () => {
  const back = (stored: StoredCase[]) =>
    source({
      journey: journey({ stage: "guided", decision: null, decidedAt: null, appliedAt: null, result: null, closedAt: null }),
      events: [guide, decide, apply, resultAt(12, "approved"), ev(14, "rewind", { toStage: "guided" })],
      outcomes: [],
      stored,
    });

  it("「사례 없음」이 되면 결과 칸만 비우고 감춘다", () => {
    const stored = withText(run(source()).stored);
    expect(run(back(stored)).writes).toEqual([
      {
        kind: "update",
        id: "row1",
        changed: { result: null, closedAt: null, outcomeId: null, stageDays: NO_DAYS, hiddenAt: NOW },
      },
    ]);
  });

  it.each<[string, Partial<StoredCase>]>([
    ["확인 대기 글", { shareStatus: "draft" }],
    ["버린 글", { shareStatus: "dropped" }],
    ["확인한 때", { confirmedAt: day(13) }],
    ["고친 때", { editedAt: day(13) }],
  ])("%s 만 있어도 글이 있는 줄이다", (_name, mark) => {
    const stored = withText(run(source()).stored, mark);
    expect(run(back(stored)).writes.map((write) => write.kind)).toEqual(["update"]);
  });

  it("글이 없으면 지운다", () => {
    const { stored } = run(source());
    expect(run(back(stored)).writes).toEqual([{ kind: "delete", id: "row1" }]);
  });

  it("다시 열어 「아직 안 끝남」이어도 감추고, 다시 끝나면 「원본이 바뀜」", () => {
    const first = withText(run(excluded(), day(5)).stored);
    const reopenedEvents = [...excluded().events, ev(13, "reopen"), ev(14, "decide", { decision: "go" })];
    const reopened = run(excluded({ journey: going(), events: reopenedEvents, stored: first }));
    expect(rowOf(reopened.stored)).toMatchObject({
      result: null,
      closedAt: null,
      dismissReason: "",
      stageDays: NO_DAYS,
      hiddenAt: NOW,
      sourceChangedAt: null,
    });

    const again = day(23);
    const closed = run(
      source({
        journey: journey({ appliedAt: day(21), closedAt: day(22) }),
        events: [...reopenedEvents, ev(21, "apply"), resultAt(22, "approved")],
        outcomes: [outcome({ appliedAt: "2026-03-21", selectedAt: "2026-03-22" })],
        stored: reopened.stored,
      }),
      again,
    );
    expect(rowOf(closed.stored)).toMatchObject({ result: "approved", hiddenAt: null, sourceChangedAt: again });
  });

  it("글이 없는 줄이 아직 안 끝남으로 돌아가면 결과만 비고 감추지 않는다", () => {
    const { stored } = run(source());
    const next = run(source({ journey: journey({ stage: "applied", result: null, closedAt: null }), stored }));
    expect(rowOf(next.stored)).toMatchObject({ result: null, closedAt: null, hiddenAt: null, outcomeId: "o1" });
  });
});

describe("「원본이 바뀜」 표시", () => {
  it("공유 중이 아니면 결과가 바뀌어도 표시하지 않는다", () => {
    const stored = withText(run(rejected()).stored, { shareStatus: "draft" });
    const next = run(source({ stored }));
    expect(rowOf(next.stored)).toMatchObject({ result: "approved", sourceChangedAt: null });
  });

  it("확인한 뒤에 돌아보기를 고치면 표시한다", () => {
    const stored = withText(run(source()).stored);
    const next = run(source({ reviews: [review()], stored }));
    expect(next.writes).toEqual([
      { kind: "update", id: "row1", changed: { blockerKinds: ["docs"], reviewedAt: day(15), sourceChangedAt: NOW } },
    ]);
  });

  it("확인하기 전에 쓴 돌아보기는 표시하지 않는다", () => {
    const stored = withText(run(source()).stored);
    const next = run(source({ reviews: [review({ updatedAt: day(12) })], stored }));
    expect(rowOf(next.stored)).toMatchObject({ reviewedAt: day(12), sourceChangedAt: null });
  });

  it("한 번 붙은 표시는 지우지 않는다", () => {
    const stored = withText(run(source()).stored, { shareStatus: "shared", confirmedAt: day(13), sourceChangedAt: day(14) });
    expect(run(source({ stored })).writes).toEqual([]);
  });
});

describe("범주 · 판정 다시 찍기", () => {
  const goingSource = (over: Partial<CaseSource> = {}) =>
    source({ journey: going(), events: [guide, decide], outcomes: [], ...over });
  const changedProfile: BusinessProfile = { ...profile, region: "부산" };
  const changedMatch: CaseMatch = { tier: "low", checkItems: [] };

  it("회사 조건 · 판정만 바뀐 것은 다시 찍지 않는다", () => {
    const { stored } = run(source());
    expect(run(source({ profile: changedProfile, match: changedMatch, stored })).writes).toEqual([]);
  });

  it("끝날 때 다시 찍고, 업력은 끝난 날로 잰다", () => {
    const young: BusinessProfile = { foundedDate: "2023-03-10" };
    const first = run(goingSource({ profile: young }), day(5));
    expect(rowOf(first.stored)).toMatchObject({ bands: { age: "1~3년" }, stampedAt: day(5) });
    const closed = run(source({ profile: young, stored: first.stored }));
    expect(rowOf(closed.stored)).toMatchObject({ bands: { age: "3~7년" }, stampedAt: NOW });
  });

  it("끝난 날이 바뀌면 다시 찍는다", () => {
    const { stored } = run(source());
    const next = run(source({ journey: journey({ closedAt: day(11) }), profile: changedProfile, stored }));
    expect(rowOf(next.stored)).toMatchObject({ closedAt: day(11), bands: { region: "부산" } });
  });

  it("새 고객 답이 오면 다시 찍는다", () => {
    const first = run(goingSource(), day(5));
    const next = run(
      goingSource({
        events: [guide, decide, ev(10, "decide", { decision: "go" })],
        profile: changedProfile,
        match: changedMatch,
        stored: first.stored,
      }),
    );
    expect(rowOf(next.stored)).toMatchObject({ bands: { region: "부산" }, tier: "low", checkKeys: [], stampedAt: NOW });
  });

  it("답 없이 신청한 건은 첫 신청 기록으로 잰다", () => {
    const first = run(goingSource({ events: [] }), day(5));
    const next = run(goingSource({ events: [apply], match: changedMatch, stored: first.stored }), day(8));
    expect(rowOf(next.stored)).toMatchObject({ tier: "low", stampedAt: day(8) });
    // 신청을 한 번 더 적어도 다시 찍지 않는다.
    expect(run(goingSource({ events: [apply, ev(9, "apply")], stored: next.stored })).writes).toEqual([]);
  });

  it("판정 줄 · 회사 조건이 사라졌으면 먼저 찍은 값을 둔다", () => {
    const first = run(goingSource(), day(5));
    const closed = run(source({ match: null, profile: null, stored: first.stored }));
    expect(rowOf(closed.stored)).toMatchObject({
      result: "approved",
      bands: { industry: "제조", region: "서울" },
      tier: "high",
      checkKeys: ["field:revenue"],
      stampedAt: NOW,
    });
  });

  it("공고가 사라지면 저장된 정책 이름을 둔다", () => {
    const { stored } = run(source());
    expect(run(source({ bucket: null, stored })).writes).toEqual([]);
  });
});
