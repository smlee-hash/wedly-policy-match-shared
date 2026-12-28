import { describe, expect, it } from "vitest";
import { isWeekend } from "../../policy-deadline/business-days";
import type { GuideStateRecord } from "../../policy-deadline/guide-db";
import { pickedAt } from "../../policy-duty/next-at";
import type { JourneyCase, JourneyCaseRow, JourneyContext } from "../action-types";
import { BLOCK_WHYS, STUCK_REASONS, type BlockWhy } from "../codes";
import { NEW_FIELDS } from "../fields";
import type { NewQuestionCard } from "../question";
import { contactStep, type ContactDb } from "./contact";

const NOW = new Date("2026-03-02T10:00:00+09:00");
const at = (day: string, hour = "09") => new Date(`${day}T${hour}:00:00+09:00`);
const BUCKET = { bucketKey: "b1", title: "청년 지원금", agency: "서울시", category: "정책자금", applyEnd: null };
const closingOn = (day: string) => ({ ...BUCKET, applyEnd: at(day) });

const ctx: JourneyContext = {
  customer: { customerKey: "b:111", aliases: [], companyName: "한빛테크" },
  actor: { via: "track", name: "김담당", erpUserId: "u1" },
  accountId: "u1",
  app: "erp",
  now: NOW,
  isDayOff: isWeekend,
  may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true },
};

function caseOf(over: Partial<JourneyCaseRow> = {}, bucket: JourneyCase["bucket"] = BUCKET): JourneyCase {
  const row: JourneyCaseRow = {
    ...NEW_FIELDS,
    id: "j1",
    customerKey: "b:111",
    ownerName: "",
    bucketKey: "b1",
    title: "청년 지원금",
    agency: "서울시",
    applyEnd: null,
    firstSeenAt: NOW,
    goneAt: null,
    suggestDismissed: "",
    version: 1,
    ...over,
  };
  return { row, journey: row, state: { ...row, reviewed: false }, bucket, outcomes: [], review: null };
}

const unseen: JourneyCase = {
  row: null,
  journey: { customerKey: "b:111", ownerName: "", bucketKey: "b1", title: "청년 지원금", agency: "서울시", applyEnd: null, firstSeenAt: NOW },
  state: null,
  bucket: BUCKET,
  outcomes: [],
  review: null,
};

const HELD = { stage: "decided", decision: "hold", guidedAt: at("2026-02-20"), decidedAt: at("2026-02-20") };
const GOING = { stage: "decided", decision: "go", guidedAt: at("2026-02-20"), decidedAt: at("2026-02-24") };
const DECLINED = { stage: "decided", decision: "exclude", guidedAt: at("2026-02-20"), decidedAt: at("2026-02-24") };

function fake({ dismissed = false, company }: { dismissed?: boolean; company?: Partial<GuideStateRecord> } = {}) {
  const questions: NewQuestionCard[] = [];
  const dismissals = dismissed
    ? [{ customerKey: "b:111", bucketKey: "b1", reason: "기타", byUserId: "u1", byName: "김담당", createdAt: at("2026-02-24") }]
    : [];
  const rows: GuideStateRecord[] = company
    ? [{ customerKey: "b:111", ownerName: "", version: 1, nextContact: null, lastContact: null, guidedOn: null, openSince: null, missed: 0, ...company }]
    : [];
  const tables = {
    policyDeadlineDismiss: {
      findMany: async () => [...dismissals],
      deleteMany: async () => dismissals.splice(0),
      create: async ({ data }: { data: (typeof dismissals)[number] }) => dismissals.push(data),
    },
    consultingCard: {
      create: async ({ data }: { data: NewQuestionCard }) => ({ id: `q${questions.push(data)}` }),
    },
    policyGuideCompany: { findMany: async () => rows },
  };
  return { tx: tables as typeof tables & ContactDb, questions, dismissals };
}

const answer = (decision: "go" | "hold" | "exclude", over: { followUpAt?: Date; memo?: string } = {}) => ({
  action: "decide" as const,
  decision,
  dismissReason: decision === "exclude" ? ("자격이 안 됨" as const) : null,
  followUpAt: over.followUpAt ?? null,
  memo: over.memo ?? "",
});
const later = (kind: "delay" | "stuck" | "missed", over: { followUpAt?: Date; why?: (typeof STUCK_REASONS)[number] | BlockWhy; memo?: string } = {}) => ({
  action: "later" as const,
  kind,
  followUpAt: over.followUpAt ?? null,
  why: over.why ?? null,
  memo: over.memo ?? "",
});

describe("안내", () => {
  it("안내 기록 한 줄을 남기고 메모를 싣는다", async () => {
    const step = await contactStep(fake().tx, unseen, { action: "guide", memo: "자료 보냄" }, ctx);
    expect(step.moves).toEqual([{ action: "guide", from: "found", to: "guided", note: "안내함", memo: "자료 보냄" }]);
    expect(step.change).toMatchObject({ stage: "guided", guidedAt: NOW, guidedKind: "manual", guidedRef: "", guidedQuote: "", guidedBy: "김담당", followUpAt: null });
    expect(step.sides).toEqual([]);
  });
});

describe("고객 답", () => {
  it("안내 전 건에서 답하면 안내와 답 두 줄을 남기고 진행 표시를 시작한다", async () => {
    const step = await contactStep(fake().tx, unseen, answer("go", { memo: "다음 주에 서류" }), ctx);
    expect(step.moves).toEqual([
      { action: "guide", from: "found", to: "guided", note: "안내함 · 고객 답과 함께 남겼습니다" },
      { action: "decide", from: "guided", to: "decided", decision: "go", note: "신청하기로 함", memo: "다음 주에 서류" },
    ]);
    expect(step.change).toMatchObject({ stage: "decided", decision: "go", decisionReason: "다음 주에 서류", decidedAt: NOW, guidedAt: NOW, followUpAt: null });
    expect(step.progress).toEqual({ to: "start" });
  });

  it("생각해 봄에 날짜가 없으면 통화 저장과 같은 3근무일 뒤로 적는다", async () => {
    const step = await contactStep(fake().tx, unseen, answer("hold"), ctx);
    expect(step.change).toMatchObject({ decision: "hold", followUpAt: at("2026-03-05") });
    expect(step.moves.at(-1)!.note).toBe("생각해 봄 · 다시 연락할 날 3/5");
    expect(step.progress).toBeUndefined();
  });

  it("접수 마감이 가까우면 마감 전날로, 남은 날이 없으면 다음 근무일로 적는다", async () => {
    const near = await contactStep(fake().tx, caseOf({ stage: "guided" }, closingOn("2026-03-04")), answer("hold"), ctx);
    expect(near.change.followUpAt).toEqual(at("2026-03-03"));
    const last = await contactStep(fake().tx, caseOf({ stage: "guided" }, closingOn("2026-03-02")), answer("hold", { followUpAt: at("2026-03-10") }), ctx);
    expect(last.change.followUpAt).toEqual(at("2026-03-03"));
  });

  it("생각해 봄 건에 같은 날짜를 다시 고르면 쓰지 않는다", async () => {
    const found = caseOf({ ...HELD, followUpAt: at("2026-03-05") });
    const step = await contactStep(fake().tx, found, answer("hold", { followUpAt: at("2026-03-05") }), ctx);
    expect(step).toEqual({ moves: [], change: {}, sides: [], outcomeIds: [] });
  });

  it("생각해 봄 건에 새 날짜를 고르면 답 한 줄을 남긴다", async () => {
    const found = caseOf({ ...HELD, followUpAt: at("2026-03-05") });
    const step = await contactStep(fake().tx, found, answer("hold", { followUpAt: at("2026-03-10", "13") }), ctx);
    expect(step.moves).toEqual([{ action: "decide", from: "decided", to: "decided", decision: "hold", note: "생각해 봄 · 다시 연락할 날 3/10", memo: "" }]);
    expect(step.change.followUpAt).toEqual(at("2026-03-10", "13"));
  });

  it("생각해 봄에 고른 시각은 그대로 적는다. 마감 때문에 다음 근무일로 당겨도 그날을 골랐으면 시각이 남는다", async () => {
    const step = await contactStep(fake().tx, caseOf({ stage: "guided" }), answer("hold", { followUpAt: pickedAt("2026-03-05", "10:00") }), ctx);
    expect(step.change.followUpAt).toEqual(pickedAt("2026-03-05", "10:00"));
    const cramped = caseOf({ stage: "guided" }, closingOn("2026-03-02"));
    const next = await contactStep(fake().tx, cramped, answer("hold", { followUpAt: pickedAt("2026-03-03", "10:00") }), ctx);
    expect(next.change.followUpAt).toEqual(pickedAt("2026-03-03", "10:00"));
  });

  it("날짜 없이 다시 누르면 앞날이 남은 건은 두고, 날이 된 건은 새 날짜를 잡는다", async () => {
    const waiting = await contactStep(fake().tx, caseOf({ ...HELD, followUpAt: at("2026-03-10") }), answer("hold"), ctx);
    expect(waiting.moves).toEqual([]);
    const due = await contactStep(fake().tx, caseOf({ ...HELD, followUpAt: NOW }), answer("hold"), ctx);
    expect(due.change.followUpAt).toEqual(at("2026-03-05"));
  });

  it("신청 안 함은 까닭을 「이유: 설명」으로 적고 해당 없음 표시를 남긴다", async () => {
    const { tx, dismissals } = fake();
    const step = await contactStep(tx, caseOf(GOING), answer("exclude", { memo: "매출 기준 미달" }), ctx);
    expect(step.change).toMatchObject({ decision: "exclude", decisionReason: "자격이 안 됨: 매출 기준 미달", followUpAt: null });
    expect(step.moves.at(-1)).toMatchObject({ note: "신청 안 함 · 자격이 안 됨" });
    expect(step.sides).toEqual([{ on: "dismiss", before: null }]);
    expect(dismissals).toEqual([{ customerKey: "b:111", bucketKey: "b1", reason: "자격이 안 됨", byUserId: "u1", byName: "김담당", createdAt: NOW }]);
    expect(step.progress).toEqual({ to: "cancel", since: at("2026-02-24") });
  });

  it("생각해 봄에서 신청하기로 하면 다시 열고 답한다", async () => {
    const step = await contactStep(fake().tx, caseOf(HELD), answer("go"), ctx);
    expect(step.moves.map((move) => [move.action, move.note])).toEqual([
      ["reopen", "다시 열기"],
      ["decide", "신청하기로 함"],
    ]);
    expect(step.progress).toEqual({ to: "start" });
  });

  it("신청하지 않기로 한 건은 다시 열기 전에는 받지 않는다", async () => {
    await expect(contactStep(fake().tx, caseOf(DECLINED), answer("go"), ctx)).rejects.toMatchObject({ status: 400 });
  });

  it.each([
    ["오늘", at("2026-03-02")],
    ["주말", at("2026-03-07")],
    ["1년 뒤", at("2027-03-10")],
  ])("%s 은 다시 연락할 날로 받지 않는다", async (_name, day) => {
    await expect(contactStep(fake().tx, unseen, answer("hold", { followUpAt: day }), ctx)).rejects.toMatchObject({
      status: 400,
      message: "다시 볼 날은 내일부터 1년 안의 근무일로 골라 주세요.",
    });
  });

  it("접수 마감 뒤의 날은 받지 않는다", async () => {
    const found = caseOf({ stage: "guided" }, closingOn("2026-03-08"));
    await expect(contactStep(fake().tx, found, answer("hold", { followUpAt: at("2026-03-09") }), ctx)).rejects.toMatchObject({
      message: "접수 마감 전 마지막 근무일까지만 고를 수 있습니다.",
    });
    const friday = await contactStep(fake().tx, found, answer("hold", { followUpAt: at("2026-03-06") }), ctx);
    expect(friday.change.followUpAt).toEqual(at("2026-03-06"));
  });
});

describe("다시 열기", () => {
  it("안내한 적이 있으면 안내로 돌리고 해당 없음 표시를 거둔다", async () => {
    const { tx, dismissals } = fake({ dismissed: true });
    const step = await contactStep(tx, caseOf(DECLINED), { action: "reopen" }, ctx);
    expect(step.moves).toEqual([{ action: "reopen", from: "decided", to: "guided", note: "다시 열기" }]);
    expect(step.change).toMatchObject({ stage: "guided", decision: null, decisionReason: "", decidedAt: null, followUpAt: null });
    expect(step.sides).toEqual([{ on: "dismiss", before: { reason: "기타", byUserId: "u1", byName: "김담당", createdAt: at("2026-02-24").toISOString() } }]);
    expect(dismissals).toEqual([]);
  });

  it("안내한 적이 없으면 찾음으로 돌린다", async () => {
    const step = await contactStep(fake().tx, caseOf({ ...DECLINED, guidedAt: null }), { action: "reopen" }, ctx);
    expect(step.change.stage).toBe("found");
  });
});

describe("다른 날 다시 보기", () => {
  it("미루기는 단계는 두고 날짜와 메모만 남긴다", async () => {
    const step = await contactStep(fake().tx, caseOf(HELD), later("delay", { followUpAt: at("2026-03-10"), memo: "휴가" }), ctx);
    expect(step.moves).toEqual([{ action: "delay", from: "decided", to: "decided", note: "3/10 오전에 다시 봅니다", memo: "휴가" }]);
    expect(step.change).toEqual({ stage: "decided", followUpAt: at("2026-03-10") });
    expect(step.sides).toEqual([]);
  });

  it("오후를 고른 미루기는 오후라고 적는다", async () => {
    const step = await contactStep(fake().tx, caseOf(HELD), later("delay", { followUpAt: at("2026-03-10", "13") }), ctx);
    expect(step.moves).toMatchObject([{ note: "3/10 오후에 다시 봅니다" }]);
  });

  it("고객과 정한 시각을 고른 미루기는 그 시각을 적는다", async () => {
    for (const time of ["14:30", "09:00"]) {
      const followUpAt = pickedAt("2026-03-10", time);
      const step = await contactStep(fake().tx, caseOf(HELD), later("delay", { followUpAt }), ctx);
      expect(step).toMatchObject({ moves: [{ note: `3/10 ${time}에 다시 봅니다` }], change: { followUpAt } });
    }
  });

  it("할 일에서 막힌 것은 접수 마감까지 근무일이 없어도 고른 날로 적는다", async () => {
    const stuck = later("stuck", { why: BLOCK_WHYS.more_docs, followUpAt: at("2026-03-03"), memo: "재무제표" });
    const step = await contactStep(fake().tx, caseOf({ stage: "guided" }, closingOn("2026-03-02")), stuck, ctx);
    expect(step.moves).toMatchObject([{ action: "stuck", note: "서류가 더 필요함 · 3/3에 다시 봅니다", memo: "서류가 더 필요함\n재무제표" }]);
    expect(step.change.followUpAt).toEqual(at("2026-03-03"));
  });

  it.each([
    ["09", "서류를 기다리는 중 · 3/10에 다시 봅니다"],
    ["13", "서류를 기다리는 중 · 3/10 오후에 다시 봅니다"],
  ] as const)("막혔어요는 %s시를 고르면 「%s」", async (hour, note) => {
    const stuck = later("stuck", { why: "서류를 기다리는 중", followUpAt: at("2026-03-10", hour) });
    const step = await contactStep(fake().tx, caseOf({ stage: "guided" }), stuck, ctx);
    expect(step.moves).toMatchObject([{ note }]);
  });

  it("막혔어요에 날짜가 없으면 3근무일 뒤, 마감이 가까우면 마감 전 마지막 근무일", async () => {
    const stuck = later("stuck", { why: "서류를 기다리는 중", memo: "세금 서류" });
    const usual = await contactStep(fake().tx, caseOf({ stage: "guided" }), stuck, ctx);
    expect(usual.moves).toEqual([{ action: "stuck", from: "guided", to: "guided", note: "서류를 기다리는 중 · 3/5에 다시 봅니다", memo: "서류를 기다리는 중\n세금 서류" }]);
    expect(usual.change.followUpAt).toEqual(at("2026-03-05"));
    const near = await contactStep(fake().tx, caseOf({ stage: "guided" }, closingOn("2026-03-04")), stuck, ctx);
    expect(near.change.followUpAt).toEqual(at("2026-03-04"));
  });

  it.each([later("delay", { followUpAt: at("2026-03-03") }), later("stuck", { why: "서류를 기다리는 중" })])(
    "접수 마감까지 근무일이 없으면 $kind 는 거절한다",
    async (action) => {
      await expect(contactStep(fake().tx, caseOf({ stage: "guided" }, closingOn("2026-03-02")), action, ctx)).rejects.toMatchObject({
        status: 400,
        message: "접수 마감까지 남은 근무일이 없어 미룰 수 없습니다.",
      });
    },
  );

  it("신청한 건은 접수 마감이 지났어도 미룬다", async () => {
    const found = caseOf({ stage: "applied", appliedAt: at("2026-02-24") }, closingOn("2026-02-27"));
    const step = await contactStep(fake().tx, found, later("delay", { followUpAt: at("2026-03-16") }), ctx);
    expect(step.change.followUpAt).toEqual(at("2026-03-16"));
  });

  it.each([
    [undefined, "2026-03-03", "3/3"],
    [{ missed: 1, lastContact: "2026-02-27" }, "2026-03-04", "3/4"],
    [{ missed: 4, lastContact: "2026-02-27" }, "2026-03-09", "3/9"],
    [{ missed: 1, lastContact: "2026-03-02" }, "2026-03-03", "3/3"],
  ])("안 받음은 고객사의 횟수 %o 에 따라 %s 에 다시 건다", async (company, day, shown) => {
    const step = await contactStep(fake({ company }).tx, unseen, later("missed"), ctx);
    expect(step.moves).toMatchObject([{ action: "missed", from: "found", to: "found", note: `전화를 안 받음 · 다시 걸 날 ${shown}` }]);
    expect(step.change).toMatchObject({ stage: "found", followUpAt: at(day) });
  });

  it.each(STUCK_REASONS.map((why) => [why, why === "방법을 모르겠음" ? 1 : 0] as const))("까닭 「%s」의 질문은 %i 건", async (why, count) => {
    const { tx, questions } = fake();
    const step = await contactStep(tx, caseOf({ stage: "guided" }), later("stuck", { why, memo: "어디서 내나요" }), ctx);
    expect(questions).toHaveLength(count);
    expect(step.sides).toEqual(count ? [{ on: "question", id: "q1" }] : []);
  });

  it("질문에는 고객과 정책, 적은 글을 싣는다", async () => {
    const { tx, questions } = fake();
    await contactStep(tx, caseOf({ stage: "guided" }), later("stuck", { why: "방법을 모르겠음", memo: "어디서 내나요" }), ctx);
    expect(questions[0]).toMatchObject({ domain: "policy-fund", title: "[질문] 한빛테크 — 청년 지원금", taskRef: "policy:b:111|b1", authorId: "u1", reviewedAt: NOW });
    expect(questions[0].body).toContain("막힌 것: 어디서 내나요");
  });

  it("목록에서 사라진 정책은 단계 줄의 이름으로 묻는다", async () => {
    const { tx, questions } = fake();
    await contactStep(tx, caseOf({ stage: "guided", title: "옛 지원금" }, null), later("stuck", { why: "방법을 모르겠음" }), ctx);
    expect(questions[0]).toMatchObject({ domain: "sojt", title: "[질문] 한빛테크 — 옛 지원금" });
  });
});
