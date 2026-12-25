// 이동마다 단계 줄의 어느 칸을 적고 비우는가(NO.1092).
import { describe, expect, it } from "vitest";
import { changeAfter, fieldsFrom, NEW_FIELDS, snapshotOf, type JourneyFields, type JourneySnapshot, type StageFill } from "./fields";
import type { StageMove } from "./rules";

const day = (d: number, hour = 1) => new Date(Date.UTC(2026, 2, d, hour));
const AT = day(20);
const fill: StageFill = { at: AT, by: "김담당", reason: "전화로 확인" };

type Row = JourneyFields & { goneAt: Date | null };
const rowOf = (over: Partial<Row> = {}): Row => ({ ...NEW_FIELDS, goneAt: null, ...over });
const duty = { dutySince: day(2), dueAt: day(5), urgentSince: day(3) };
const guided = { stage: "guided", guidedAt: day(4), guidedKind: "call", guidedRef: "r1", guidedQuote: "말한 글", guidedBy: "", guidedAtSec: 12, guidedSide: "staff", guidedTraceTries: 1 };
const answered = { ...guided, stage: "decided", decision: "hold", decisionReason: "생각해 봄", decidedAt: day(6), decidedBy: "김담당" };
const applied = { ...answered, stage: "applied", decision: "go", appliedAt: day(8), appliedRef: "u1", appliedBy: "김담당" };
const lost = { ...applied, stage: "closed", result: "rejected", closedAt: day(12), closedNote: "점수가 모자람" };

const after = (row: Row, moves: StageMove[], over: Partial<StageFill> = {}) => ({ ...row, ...changeAfter(row, moves, { ...fill, ...over }) });
const NO_GUIDE = { guidedAt: null, guidedKind: null, guidedRef: "", guidedQuote: "", guidedBy: "", guidedAtSec: null, guidedSide: "", guidedTraceTries: 0 };
const NO_ANSWER = { decision: null, decisionReason: "", decidedAt: null, decidedBy: "", decidedAuto: false };
const NO_APPLY = { appliedAt: null, appliedRef: "", appliedBy: "" };
const NO_RESULT = { result: null, closedAt: null, closedNote: "" };
const NO_DUTY = { dutySince: null, dueAt: null, urgentSince: null };

describe("changeAfter", () => {
  it("안내와 고객 답을 한 번에 적는다", () => {
    const moves: StageMove[] = [
      { action: "guide", from: "found", to: "guided" },
      { action: "decide", from: "guided", to: "decided", decision: "go" },
    ];
    expect(after(rowOf(duty), moves, { guide: { at: AT, ref: "전화", quote: "안내함" } })).toEqual({
      ...rowOf(duty),
      stage: "decided",
      guidedAt: AT, guidedKind: "manual", guidedRef: "전화", guidedQuote: "안내함", guidedBy: "김담당",
      decision: "go", decisionReason: "전화로 확인", decidedAt: AT, decidedBy: "김담당",
    });
  });

  it("사람이 적은 안내에는 통화 안 위치가 남지 않는다", () => {
    const row = rowOf({ guidedAtSec: 12, guidedSide: "staff", guidedTraceTries: 3 });
    expect(after(row, [{ action: "guide", from: "found", to: "guided" }], { guide: { at: AT, ref: "방문", quote: "" } })).toMatchObject({
      guidedAtSec: null, guidedSide: "", guidedTraceTries: 0,
    });
  });

  it("신청과 결과는 앞 단계의 기록을 건드리지 않는다", () => {
    const go = rowOf({ ...answered, ...duty, decision: "go" });
    const next = after(go, [{ action: "apply", from: "decided", to: "applied" }], { applied: { at: day(19), ref: "u9" } });
    expect(next).toEqual({ ...go, stage: "applied", appliedAt: day(19), appliedRef: "u9", appliedBy: "김담당" });
    expect(after(next, [{ action: "result", from: "applied", to: "closed", result: "approved" }], { closed: { at: AT, note: "" } })).toEqual({
      ...next, stage: "closed", result: "approved", closedAt: AT, closedNote: "",
    });
  });

  it("건너뛴 단계는 비워 둔다", () => {
    expect(changeAfter(rowOf(), [{ action: "apply", from: "found", to: "applied" }], { ...fill, applied: { at: AT, ref: "" } })).toEqual({
      stage: "applied", appliedAt: AT, appliedRef: "", appliedBy: "김담당", followUpAt: null,
    });
  });

  it("다시 도전은 담당자의 결정으로 적고 신청과 결과를 비운다", () => {
    const next = after(rowOf({ ...lost, ...duty }), [{ action: "retry", from: "closed", to: "decided", decision: "go" }]);
    expect(next).toEqual({
      ...rowOf({ ...lost, ...duty, ...NO_APPLY, ...NO_RESULT }),
      stage: "decided", decision: "go", decisionReason: "전화로 확인", decidedAt: AT, decidedBy: "김담당", decidedAuto: false,
      attempt: 2, retriedAt: AT,
    });
  });

  it("다시 열면 고객 답이 비고, 안내한 줄의 기한은 그대로 둔다", () => {
    const row = rowOf({ ...answered, ...duty });
    expect(after(row, [{ action: "reopen", from: "decided", to: "guided" }])).toEqual({ ...row, ...NO_ANSWER, stage: "guided" });
  });

  it("옛 「신청 전 포기」를 다시 열면 결과도 비운다", () => {
    const row = rowOf({ ...answered, stage: "closed", decision: "go", result: "dropped", closedAt: day(9), closedNote: "그만둠" });
    expect(after(row, [{ action: "reopen", from: "closed", to: "guided" }])).toEqual({ ...row, ...NO_ANSWER, ...NO_RESULT, stage: "guided" });
  });

  it.each([
    ["답이 기한 안이던 줄은 기한도 처음부터 다시 정한다", day(5), {}],
    ["기한 뒤에 답한 줄은 못 지킨 기한을 남긴다", day(9), duty],
  ])("안내한 적 없는 줄을 다시 열 때 %s", (_name, decidedAt, left) => {
    const row = rowOf({ stage: "decided", decision: "exclude", decidedAt, decidedAuto: true, ...duty });
    expect(after(row, [{ action: "reopen", from: "decided", to: "found" }])).toEqual(rowOf(left));
  });

  describe("안내 기록 없이 답만 있던 줄을 다시 물어 안내까지 함께 적으면", () => {
    const asked: StageMove[] = [
      { action: "reopen", from: "decided", to: "found" },
      { action: "guide", from: "found", to: "guided" },
      { action: "decide", from: "guided", to: "decided", decision: "go" },
    ];
    const held = (decidedAt: Date) => rowOf({ ...duty, stage: "decided", decision: "hold", decidedAt });

    it("기한을 넘긴 줄은 기한을 남긴다 — 비우면 못 지킨 일이 「정책 안내 실행률」에서 빠진다", () => {
      expect(after(held(day(9)), asked)).toMatchObject({ ...duty, stage: "decided", decision: "go", guidedAt: AT, decidedAt: AT });
    });

    it("기한 안에 답을 받아 의무에서 빠졌던 줄은 기한을 비운다 — 남기면 오늘 안내가 늦은 일이 된다", () => {
      expect(after(held(day(5)), asked)).toMatchObject({ ...NO_DUTY, stage: "decided", decision: "go", guidedAt: AT, decidedAt: AT });
    });
  });

  describe("이 단계로 되돌리기", () => {
    const row = rowOf({ ...applied, ...duty });
    const back = (to: "found" | "guided" | "decided") => after(row, [{ action: "rewind", from: "applied", to }]);

    it("돌아간 단계 뒤의 기록만 비우고 기한은 그대로 둔다", () => {
      expect(back("decided")).toEqual({ ...row, ...NO_APPLY, stage: "decided" });
      expect(back("guided")).toEqual({ ...row, ...NO_APPLY, ...NO_ANSWER, stage: "guided" });
      expect(back("found")).toEqual({ ...rowOf(duty) });
      expect(back("found")).toMatchObject(NO_GUIDE);
    });
  });

  describe("안내 없이 기한 안에 끝나 의무에서 빠진 줄", () => {
    const inTime = rowOf({ ...duty, stage: "applied", appliedAt: day(5, 14) });
    const late = rowOf({ ...duty, stage: "applied", appliedAt: day(5, 15) });
    const rewind: StageMove[] = [{ action: "rewind", from: "applied", to: "found" }];

    it("끝난 날이 지워지면 기한도 비워 의무가 되살아나지 않는다", () => {
      expect(after(inTime, rewind)).toMatchObject(NO_DUTY);
      const closed = rowOf({ ...inTime, stage: "closed", result: "rejected", closedAt: day(12) });
      expect(after(closed, [{ action: "retry", from: "closed", to: "decided", decision: "go" }])).toMatchObject(NO_DUTY);
    });

    it("기한을 넘긴 줄은 그대로 둔다 — 못 지킨 기록이 지워지지 않는다", () => {
      expect(after(late, rewind)).toMatchObject(duty);
    });

    it("끝난 날이 그대로면 기한도 그대로다", () => {
      expect(after(inTime, [{ action: "result", from: "applied", to: "closed", result: "approved" }], { closed: { at: AT, note: "" } })).toMatchObject(duty);
    });
  });

  it("사람이 저장하면 「다시 볼 때」가 비거나 새 때로 바뀌고, 돌아보기는 건드리지 않는다", () => {
    const row = rowOf({ ...answered, followUpAt: day(25) });
    const decide: StageMove[] = [{ action: "decide", from: "decided", to: "decided", decision: "hold" }];
    expect(after(row, decide).followUpAt).toBeNull();
    expect(after(row, decide, { followUpAt: day(28) }).followUpAt).toEqual(day(28));
    expect(changeAfter(row, [{ action: "delay", from: "decided", to: "decided" }], { ...fill, followUpAt: day(28) })).toEqual({ stage: "decided", followUpAt: day(28) });
    expect(changeAfter(rowOf(lost), [{ action: "review", from: "closed", to: "closed" }], fill)).toEqual({ stage: "closed" });
  });
});

describe("snapshotOf", () => {
  it("이동이 바꿀 수 있는 칸만 날짜를 글자로 바꿔 담는다", () => {
    const row = { ...rowOf({ ...applied, ...duty }), id: "j1", title: "정책", version: 4 };
    const shot = snapshotOf(row);
    expect(Object.keys(shot).sort()).toEqual(Object.keys(NEW_FIELDS).sort());
    expect(shot).toMatchObject({ stage: "applied", appliedAt: day(8).toISOString(), result: null, attempt: 1, decidedAuto: false });
    expect(JSON.parse(JSON.stringify(shot))).toEqual(shot);
  });
});

describe("fieldsFrom", () => {
  // 칸마다 처음 값과 다른 값을 둔다 — 빠진 칸이 처음 값으로 통과하지 않는다.
  const full: JourneyFields = {
    ...lost,
    ...duty,
    guidedBy: "김담당",
    decidedAuto: true,
    attempt: 3,
    retriedAt: day(13),
    followUpAt: day(25),
  };
  const stored = (before: unknown): JourneySnapshot => JSON.parse(JSON.stringify(before));

  it("snapshotOf 로 적은 값을 되살리면 칸마다 같고 날짜는 Date 다", () => {
    expect(Object.keys(NEW_FIELDS).filter((key) => full[key as keyof JourneyFields] === NEW_FIELDS[key as keyof JourneyFields])).toEqual([]);
    expect(fieldsFrom(stored(snapshotOf(full)))).toStrictEqual(full);
    expect(fieldsFrom(stored(snapshotOf(NEW_FIELDS)))).toStrictEqual({ ...NEW_FIELDS });
  });

  it("단계 칸이 아닌 값은 버린다", () => {
    const before = stored({ ...snapshotOf(full), saved: { version: 4, sides: [] }, id: "j1", version: 4, goneAt: day(9).toISOString() });
    expect(fieldsFrom(before)).toStrictEqual(full);
  });

  it("그 기록 뒤에 생긴 칸은 처음 값이다", () => {
    expect(fieldsFrom({ stage: "guided", guidedAt: day(4).toISOString() })).toStrictEqual({ ...NEW_FIELDS, stage: "guided", guidedAt: day(4) });
  });
});
