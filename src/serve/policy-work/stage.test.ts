import { describe, expect, it } from "vitest";
import type { JourneyState } from "../policy-journey/rules";
import { workPlaceOf, workTrailOf } from "./stage";
import { casesOf, type WorkPolicy } from "./types";

const row = (over: Partial<JourneyState>): JourneyState => ({
  stage: "found",
  decision: null,
  result: null,
  guidedAt: null,
  decidedAt: null,
  retriedAt: null,
  appliedAt: null,
  reviewed: false,
  ...over,
});
const day = new Date("2026-12-20T00:00:00Z");

describe("저장된 단계를 화면 단계로 옮긴다", () => {
  it.each([
    ["줄이 없으면 찾음", null, 1, false],
    ["보고 나면 안내할 차례", row({}), 2, false],
    ["안내했으면 고객 답을 들을 차례", row({ stage: "guided" }), 3, false],
    ["생각해 봄도 고객 답 차례", row({ stage: "decided", decision: "hold" }), 3, false],
    ["신청하기로 했으면 신청 차례", row({ stage: "decided", decision: "go" }), 4, false],
    ["신청했으면 결과를 기다린다", row({ stage: "applied", appliedAt: day }), 5, false],
    ["결과가 나오면 돌아볼 차례", row({ stage: "closed", result: "rejected", appliedAt: day }), 6, false],
    ["돌아보기까지 적으면 끝", row({ stage: "closed", result: "approved", appliedAt: day, reviewed: true }), 6, true],
    ["신청 안 함은 돌아보기 없이 끝", row({ stage: "decided", decision: "exclude" }), 6, true],
    ["신청 전 포기도 끝", row({ stage: "closed", result: "dropped" }), 6, true],
    ["모르는 값은 다시 권하지 않는다", row({ stage: "새 단계" }), 6, true],
  ] as const)("%s", (_name, state, stage, finished) => {
    expect(workPlaceOf(state)).toMatchObject({ stage, finished });
  });
});

const at = (date: string) => new Date(`${date}T00:00:00Z`);

describe("지나온 자취", () => {
  const all = { guidedAt: at("2026-12-01"), decidedAt: at("2026-12-03"), appliedAt: at("2026-12-05") };

  it.each([
    ["빠짐없이 적은 건", row({ stage: "applied", decision: "go", ...all }), { blanks: [], since: "2026-12-05", result: null, stoppedAt: null }],
    ["안내를 적지 않고 신청까지 간 건", row({ stage: "applied", appliedAt: at("2026-12-05") }), { blanks: [2, 3], since: "2026-12-05" }],
    ["안내를 적지 않고 신청하기로 한 건", row({ stage: "decided", decision: "go", decidedAt: at("2026-12-03") }), { blanks: [2], since: "2026-12-03" }],
    ["다시 도전하는 건은 다시 연 날부터", { ...row({ retriedAt: at("2026-12-10") }), firstSeenAt: at("2026-11-01") }, { blanks: [], since: "2026-12-10" }],
    ["탈락", { ...row({ stage: "closed", result: "rejected", decision: "go", ...all }), closedAt: at("2026-12-20") }, { result: "rejected", since: "2026-12-20", blanks: [] }],
    ["신청한 뒤 포기", row({ stage: "closed", result: "dropped", decision: "go", ...all }), { result: "dropped", since: null, stoppedAt: null }],
  ] as const)("%s", (_name, state, want) => {
    expect(workTrailOf(state)).toMatchObject(want);
  });

  it("신청하지 않기로 한 건은 멈춘 단계까지만 보고 결과로 세지 않는다", () => {
    const said = { guidedAt: at("2026-12-01"), decidedAt: at("2026-12-03") };
    expect(workTrailOf(row({ stage: "decided", decision: "exclude", ...said }))).toEqual({ result: null, since: "2026-12-03", blanks: [], stoppedAt: 3 });
    expect(workTrailOf(row({ stage: "closed", decision: "go", result: "dropped", ...said }))).toMatchObject({ result: null, blanks: [], stoppedAt: 4 });
  });

  it("줄이 없거나 모르는 값이면 자취가 없다", () => {
    const none = { result: null, since: null, blanks: [], stoppedAt: null };
    expect(workTrailOf(null)).toEqual(none);
    expect(workTrailOf(row({ stage: "새 단계" }))).toEqual(none);
  });
});

const policy = (bucketKey: string): WorkPolicy => ({
  bucketKey,
  title: bucketKey,
  agency: null,
  category: "금융",
  supportType: null,
  applyEnd: null,
  summary: null,
  amountText: null,
  url: null,
  gone: false,
});

describe("손대지 않은 정책을 건으로 펼친다", () => {
  const policies = [policy("a"), policy("b"), policy("c")];

  it("번호마다 찾음 건 하나가 되고 자료를 받아야 정해지는 것은 따로 표시한다", () => {
    const all = casesOf({ policies, cases: [], waiting: { "b:1": { ready: [0], materials: [2] } } });
    expect(all.map((c) => [c.id, c.stage, c.fit])).toEqual([
      ["b:1|a", 1, "can-apply"],
      ["b:1|c", 1, "need-materials"],
    ]);
  });

  it("이미 단계를 저장한 건은 다시 만들지 않는다", () => {
    const [saved] = casesOf({ policies, cases: [], waiting: { "b:1": { ready: [0], materials: [] } } });
    const guided = { ...saved, stage: 3 as const, place: "guided" as const, journeyId: "j1" };
    const all = casesOf({ policies, cases: [guided], waiting: { "b:1": { ready: [0, 1], materials: [] } } });
    expect(all.map((c) => [c.id, c.stage])).toEqual([
      ["b:1|a", 3],
      ["b:1|b", 1],
    ]);
  });

  it("없는 번호는 건너뛴다", () => {
    expect(casesOf({ policies, cases: [], waiting: { "b:1": { ready: [9], materials: [] } } })).toEqual([]);
  });
});
