// 「인터뷰 · 피드백」 네 가지 일(2026-12-28 새 시안). 달력: 오늘은 수요일 12/23, 쉬는 날은 주말 · 12/25 · 1/1.
import { describe, expect, it } from "vitest";
import { addDays } from "../policy-deadline/business-days";
import { CLOCK, customerFacts, everyState, isDayOff, journey, mark, outcome, promise, TODAY, type Over } from "./every-state.fixture";
import type { CustomerFacts, DoneFact, FeedbackFact, InterviewFact, MarkFact } from "./facts";
import { buildDuties } from "./rules";

const at = (day: string) => new Date(`${day}T01:00:00.000Z`);
const ago = (days: number) => addDays(TODAY, -days);
const TOMORROW = "2026-12-24";

const interview = (over: Partial<InterviewFact> = {}): InterviewFact => ({ filled: 2, total: 5, asks: [], doneOn: null, version: 1, ...over });
const FULL = interview({ filled: 5 });
const feedback = (over: Partial<FeedbackFact> = {}): FeedbackFact => ({
  ai: { state: "none", readyOn: null },
  coach: { state: "none", askedOn: null, answeredOn: null, coachName: null, question: null },
  points: [],
  settledOn: null,
  version: 1,
  ...over,
});
const coach = (over: Partial<FeedbackFact["coach"]>) => feedback({ coach: { ...feedback().coach, ...over } });

/** 이틀 전에 맡은 고객 — 맡은 지 7일이 안 됐다. */
const fresh = { startedOn: ago(2), assignedAt: at(ago(2)) };
const talked = (days: number) => ({ firstOn: ago(days), lastOn: ago(days) });
const run = (over: Over, today = TODAY) => {
  const facts = customerFacts({ interview: interview(), feedback: feedback(), ...over, customer: { ...fresh, ...over.customer } });
  const result = buildDuties({ customers: [facts], loose: { calls: [], promises: [], doneToday: [], marks: [] } }, { ...CLOCK, today, now: at(today) });
  return { ...result, kinds: result.duties.map((line) => line.kind), place: result.places![0]! };
};
const only = (over: Over, today = TODAY) => {
  const { duties } = run(over, today);
  expect(duties.map((line) => line.kind)).toHaveLength(1);
  return duties[0]!;
};

describe("기업상태표 인터뷰", () => {
  it("오늘 새로 맡은 고객은 첫 연락 대신 인터뷰가 「새 고객」으로 선다", () => {
    const line = only({ customer: { startedOn: TODAY, assignedAt: at(TODAY) } });
    expect(line).toMatchObject({ kind: "interview", reason: "assigned", card: "meet", dueOn: TODAY, pill: { kind: "new", tone: "now" }, facts: { left: 3 } });
    // 맡은 날을 넘기면 늦은 일이다.
    expect(only({})).toMatchObject({ kind: "interview", reason: "assigned", dueOn: ago(2), pill: { kind: "late" } });
  });

  it("맡고 7일 동안 이야기하지 못했으면 인터뷰보다 첫 연락이 먼저다", () => {
    const long = { customer: { startedOn: ago(7), assignedAt: at(ago(7)) } };
    const { kinds, place } = run(long);
    expect(kinds).toEqual(["first_contact"]);
    expect(place).toMatchObject({ place: "silent", why: "never", days: 7 });
    expect(run({ customer: { startedOn: ago(6), assignedAt: at(ago(6)) } }).kinds).toEqual(["interview"]);
  });

  it("우리가 보낸 글만 있으면 아직 새 고객이다", () => {
    expect(only({ contacts: { firstOn: ago(1), lastOn: ago(1), talkedOn: null } })).toMatchObject({ kind: "interview", reason: "assigned" });
  });

  it("이야기했는데 빈칸이 남았으면 오늘 할 일이고 늦은 일이 아니다", () => {
    const line = only({ contacts: talked(2) });
    expect(line).toMatchObject({ kind: "interview", reason: "blank_left", backlog: true, facts: { left: 3, talkedOn: ago(2) } });
    expect(line.pill?.kind).not.toBe("late");
  });

  it("인터뷰하기로 한 날은 인터뷰 한 줄로만 선다", () => {
    const on = { id: "next:2026-12-28", madeOn: ago(1), dueOn: "2026-12-28", dueTime: "14:00" };
    const { duties, place } = run({ contacts: talked(1), promises: [promise(on)] });
    expect(duties).toMatchObject([{ kind: "interview", reason: "day_set", dueOn: "2026-12-28", time: "14:00", facts: { madeOn: ago(1) } }]);
    expect(place).toMatchObject({ place: "dated", nextOn: "2026-12-28", next: { kind: "interview", exact: true } });
  });

  it("인터뷰하기로 한 날이 지났으면 늦은 일이다", () => {
    const line = only({ contacts: talked(5), promises: [promise({ madeOn: ago(5), dueOn: ago(2) })] });
    expect(line).toMatchObject({ kind: "interview", reason: "day_set", dueOn: ago(2), pill: { kind: "late" } });
  });

  it("방금 통화에서 바로 인터뷰하기로 했으면 오늘 이어서 한다", () => {
    const said = mark({ key: "first_contact||1", on: TODAY, outcome: "interview_now" });
    expect(only({ contacts: talked(0), marks: [said] })).toMatchObject({ kind: "interview", reason: "agreed_now", dueOn: TODAY });
    expect(only({ contacts: talked(1), marks: [{ ...said, on: ago(1) }] })).toMatchObject({ reason: "blank_left" });
  });

  it("남은 답을 카톡으로 부탁하고 기다리면 부탁한 날에 확인하고, 인터뷰를 마친 것으로 보지 않는다", () => {
    const asked = mark({ key: "interview||1", state: "later", until: "2026-12-28", on: TODAY, outcome: "asked_again" });
    const { duties, kinds } = run({ contacts: talked(0), marks: [asked] });
    expect(kinds).toEqual(["interview"]);
    expect(duties[0]).toMatchObject({ reason: "answers_asked", dueOn: "2026-12-28", facts: { left: 3, askedOn: TODAY } });
  });

  it("전화를 안 받았으면 다음 근무일에 한 줄만 다시 선다", () => {
    const missed = mark({ key: "interview||1", state: "later", until: TOMORROW, on: TODAY, missed: true, missedCount: 1 });
    const { duties } = run({ marks: [missed] });
    expect(duties).toMatchObject([{ kind: "interview", reason: "not_answered", dueOn: TOMORROW, missedCount: 1 }]);
  });

  it("끊긴 고객과 지금 인터뷰하기로 하면 줄이 같은 날 그대로 이어지고 끊김이 풀린다", () => {
    const quiet = { contacts: talked(10) };
    expect(run(quiet).place).toMatchObject({ place: "silent" });
    const now = mark({ key: "interview||1", state: "done", on: TODAY, outcome: "interview_now" });
    const { duties, place } = run({ ...quiet, marks: [now] });
    expect(duties).toMatchObject([{ kind: "interview", reason: "agreed_now", dueOn: TODAY }]);
    expect(duties[0]!.silent ?? false).toBe(false);
    expect(place.place).not.toBe("silent");
    // 그날 못 마쳤으면 다음 근무일에 남은 빈칸을 묻는다.
    expect(run({ ...quiet, marks: [now] }, TOMORROW).duties).toMatchObject([{ kind: "interview", reason: "blank_left", dueOn: TODAY }]);
  });

  it("지금 인터뷰하기로 한 것은 마친 것이 아니다 — 답을 다 들어도 「인터뷰 마쳤어요」까지 줄이 남는다", () => {
    const asks = [{ key: "k1", name: "매출", ask: "매출이 얼마인가요?", why: "조건" }];
    const allHeard = interview({ filled: 4, total: 5, asks, heard: ["k1"] });
    const now = mark({ key: "interview||1", state: "done", on: TODAY, outcome: "interview_now" });
    expect(run({ contacts: talked(10), interview: allHeard, marks: [now] }).duties).toMatchObject([{ kind: "interview", reason: "agreed_now" }]);
    expect(run({ contacts: talked(10), interview: allHeard, marks: [{ ...now, outcome: undefined }] }).kinds).toEqual(["ai_feedback"]);
  });

  it("마쳤다고 적은 날이 있으면 빈칸이 남았어도 인터뷰를 끝낸 것이다", () => {
    const line = only({ contacts: talked(1), interview: interview({ doneOn: TODAY }) });
    expect(line).toMatchObject({ kind: "ai_feedback", reason: "interviewed", facts: { interviewedOn: TODAY } });
    const marked = run({ contacts: talked(1), marks: [mark({ key: "interview||1", state: "done", on: TODAY })] });
    expect(marked.duties).toMatchObject([{ kind: "ai_feedback", facts: { interviewedOn: TODAY } }]);
  });

  it("기업상태표가 절반 넘게 차 있고 이야기한 적이 있으면 인터뷰를 한 것이다 — 마친 날은 지어내지 않는다", () => {
    const line = only({ contacts: talked(1), interview: interview({ filled: 3 }) });
    expect(line).toMatchObject({ kind: "ai_feedback", reason: "interviewed", dueOn: ago(1), facts: { interviewedOn: null, filled: 3, total: 5 } });
    expect(run({ contacts: talked(1), interview: interview({ filled: 3 }) }).place.place).toBe("today");
    // 절반이 안 되면 아직 인터뷰다.
    expect(run({ contacts: talked(1) }).kinds).toEqual(["interview"]);
    // 이야기한 적이 없으면 표가 차 있어도 첫 인사가 먼저다.
    expect(run({ interview: interview({ filled: 4 }) }).kinds).toEqual(["interview"]);
    expect(run({ customer: { startedOn: ago(9), assignedAt: at(ago(9)) }, interview: interview({ filled: 4 }) }).kinds).toEqual(["first_contact"]);
  });

  it("이 화면에서 인터뷰를 하는 중이면 절반이 넘어도 끝낼 때까지 인터뷰다", () => {
    const half = { contacts: talked(1), interview: interview({ filled: 3, asks: [{ key: "k1", name: "매출", ask: "매출이 얼마인가요?", why: "조건" }] }) };
    const going: [string, Over][] = [
      ["지금 하기로 함", { marks: [mark({ key: "interview||1", state: "done", on: TODAY, outcome: "interview_now" })] }],
      ["첫 연락에서 지금 하기로 함", { marks: [mark({ key: "first_contact||1", state: "done", on: TODAY, outcome: "interview_now" })] }],
      ["남은 답을 부탁함", { marks: [mark({ key: "interview||1", state: "later", until: TODAY, on: ago(1), outcome: "asked_again" })] }],
      ["답을 듣는 중", { interview: { ...half.interview, heard: ["k1"] } }],
    ];
    for (const [name, over] of going) expect(run({ ...half, ...over }).kinds, name).toEqual(["interview"]);
    const later = run({ ...half, marks: [mark({ key: "first_contact||1", state: "done", on: TODAY, outcome: "interview_later" })], promises: [promise({ madeOn: TODAY, dueOn: TOMORROW })] });
    expect(later.kinds).toEqual(["interview"]);
  });

  it("빈칸을 모두 heard 로 표시하고 끝내면 filled 가 모자라도 인터뷰가 끝나고 AI 피드백이 이어진다", () => {
    const asks = [
      { key: "k1", name: "매출", ask: "매출이 얼마인가요?", why: "조건" },
      { key: "k2", name: "직원", ask: "직원 수가 몇 명인가요?", why: "조건" },
    ];
    const allHeard = interview({ filled: 3, total: 5, asks, heard: ["k1", "k2"] });
    // 끝내기 전에는 카드가 열려 있고 남은 답은 0개다.
    const open = run({ contacts: talked(0), interview: allHeard });
    expect(open.kinds).toEqual(["interview"]);
    expect(open.duties[0]!.facts.left).toBe(0);
    // 일부만 heard 면 total - filled - heard.length 로 센다.
    expect(run({ contacts: talked(0), interview: interview({ filled: 3, total: 5, asks, heard: ["k1"] }) }).duties[0]!.facts.left).toBe(1);
    // 끝냄 표시나 doneOn 이 들어오면 AI 피드백으로 넘어간다.
    expect(run({ contacts: talked(0), interview: allHeard, marks: [mark({ key: "interview||1", state: "done", on: TODAY })] }).kinds).toEqual(["ai_feedback"]);
    expect(run({ contacts: talked(0), interview: { ...allHeard, doneOn: TODAY } }).kinds).toEqual(["ai_feedback"]);
  });

  it.each<[string, Over]>([
    ["정책을 안내한 고객", { journeys: [journey({ stage: "guided", guidedAt: at(ago(1)) })] }],
    ["신청한 고객", { outcomes: [outcome()] }],
    ["계약이 끝난 고객", { customer: { finished: true, finishedOn: ago(1) } }],
  ])("%s에게는 인터뷰도 피드백도 없다", (_, over) => {
    const { kinds } = run({ contacts: talked(1), ...over });
    expect(kinds.filter((kind) => ["interview", "ai_feedback", "coach_feedback", "merge_feedback"].includes(kind))).toEqual([]);
  });

  const paid = (paidBeforeOn: string | null) => ({ contract: { hasBasis: true, paidBeforeOn } });
  const owed = { claims: [{ id: "c1", name: "성공보수", claimedOn: ago(9), since: ago(9), dueOn: null, paidOn: null, version: 1 }] };
  const undated = { claims: [{ ...owed.claims[0]!, claimedOn: null, since: ago(1), undated: true as const }] };
  const NEVER = { firstOn: null, lastOn: null };
  const START = ["first_contact", "interview", "ai_feedback", "coach_feedback", "merge_feedback"];

  it.each<[string, Over]>([
    ["성공보수를 받은 고객", paid(ago(40))],
    ["지금 계약 뒤에 성공보수를 받은 고객", { ...paid(ago(3)), customer: { contractOn: ago(90) } }],
    ["계약한 날 바로 받은 고객", { ...paid(ago(90)), customer: { contractOn: ago(90) } }],
    ["성공보수를 청구해 둔 고객", owed],
    ["지금 계약 뒤에 성공보수를 청구해 둔 고객", { ...owed, customer: { contractOn: ago(9) } }],
    ["언제 청구했는지 모르는 성공보수가 있고 계약일도 모르는 고객", undated],
  ])("%s에게는 첫 연락·인터뷰·피드백이 없다", (_, over) => {
    for (const contacts of [NEVER, talked(1)]) {
      const { kinds } = run({ ...over, contacts });
      expect(kinds.filter((kind) => START.includes(kind))).toEqual([]);
    }
  });

  it.each<[string, Over]>([
    ["받은 적이 없음", paid(null)],
    ["돈 기록을 못 읽음", { contract: { hasBasis: true } }],
    ["계약 자료를 못 읽음", { contract: null }],
    ["옛 계약에서 받고 다시 계약함", { ...paid(ago(200)), customer: { contractOn: ago(5) } }],
    ["옛 계약의 성공보수를 아직 못 받고 다시 계약함", { ...owed, customer: { contractOn: ago(5) } }],
    ["언제 청구했는지 모르는 성공보수가 있고 다시 계약함", { ...undated, customer: { contractOn: ago(5) } }],
  ])("%s — 첫 인사를 겸한 인터뷰부터 한다", (_, over) => {
    expect(run({ ...over, contacts: NEVER }).kinds.filter((kind) => START.includes(kind))).toEqual(["interview"]);
  });
});

describe("지금은 안 하기로 함", () => {
  const CARE = "2027-01-25";
  const no = mark({ key: "interview||1", state: "later", until: CARE, on: ago(1), outcome: "interview_no" });
  const next = promise({ id: `next:${CARE}`, madeOn: ago(1), dueOn: CARE });

  it("인터뷰는 없어지고 한 달 뒤 안부 전화 한 줄만 선다", () => {
    const { duties, place } = run({ contacts: talked(1), marks: [no], promises: [next] });
    expect(duties).toMatchObject([{ kind: "promise", reason: "promised_care", dueOn: CARE }]);
    expect(place).toMatchObject({ place: "dated", nextOn: CARE });
  });

  it("고객과 정한 날이라 14일을 넘어도 연락 끊긴 고객이 아니다", () => {
    const day = addDays(TODAY, 20);
    expect(run({ contacts: talked(1), marks: [no], promises: [next] }, day).place).toMatchObject({ place: "dated", nextOn: CARE });
  });

  it("그 뒤에 다시 이야기하면 인터뷰가 돌아온다", () => {
    expect(run({ contacts: { firstOn: ago(1), lastOn: TODAY }, marks: [no] }).kinds).toEqual(["interview"]);
  });

  it("다른 비통화 저장(asked_again 등)이 섞여도 안부일 다음 날까지 거절 상태가 유지된다", () => {
    const asked = mark({ key: "docs||1", state: "later", until: "2027-01-30", on: TODAY, outcome: "asked_again", at: at(TODAY).getTime() + 1000 });
    const missed = mark({ key: `promise|m:next:${CARE}|1`, state: "later", until: "2027-01-26", on: CARE, missed: true, missedCount: 1, at: at(CARE).getTime() });
    const { duties } = run({ contacts: talked(1), marks: [no, asked, missed], promises: [next] }, "2027-01-26");
    expect(duties).toMatchObject([{ kind: "promise", reason: "promised_care", missedCount: 1 }]);
  });

  it("인터뷰가 흡수했던 약속은 인터뷰 완료나 거절 직후 통화 동기화 전에도 오늘 되살아나지 않는다", () => {
    const p1 = promise({ id: "p1", madeOn: ago(3), dueOn: TODAY });
    const doneNow = run({
      contacts: { firstOn: ago(5), lastOn: ago(3), talkedOn: TODAY },
      interview: FULL,
      marks: [mark({ key: "interview||1", state: "done", on: TODAY })],
      promises: [p1],
    });
    expect(doneNow.kinds).toEqual(["ai_feedback"]);

    const refusedNow = run({
      contacts: { firstOn: ago(5), lastOn: ago(3), talkedOn: TODAY },
      marks: [mark({ key: "interview||1", state: "later", until: CARE, on: TODAY, outcome: "interview_no" })],
      promises: [p1, promise({ id: `next:${CARE}`, madeOn: TODAY, dueOn: CARE })],
    });
    expect(refusedNow.duties.map((d) => [d.kind, d.ref?.id, d.dueOn])).toEqual([["promise", `next:${CARE}`, CARE]]);
  });
});

describe("빈칸이 0개이거나 성과 읽기 실패일 때", () => {
  it("빈칸이 0개인 기업상태표에는 인터뷰가 서지 않고 첫 연락이 유지된다", () => {
    expect(run({ interview: interview({ filled: 0, total: 0 }) }).kinds).toEqual(["first_contact"]);
    expect(run({ interview: FULL }).kinds).toEqual(["first_contact"]);
  });

  it("outcomes 를 못 읽으면 인터뷰 · 피드백 4종을 만들지 않고 실패로 알린다", () => {
    const { kinds, failed } = run({ contacts: talked(1), outcomes: null });
    expect(kinds.filter((k) => ["interview", "ai_feedback", "coach_feedback", "merge_feedback"].includes(k))).toEqual([]);
    expect(failed).toContainEqual({ customerKey: "c1", companyName: "가나상사", part: "outcomes" });
  });
});

describe("AI 피드백 → 강사 피드백 → 의견 정리", () => {
  const done = (kind: string, on = ago(1)) => mark({ key: `${kind}||1`, on });
  const base = { contacts: talked(1), interview: FULL };

  it("빈칸을 모두 채우면 저절로 AI 피드백이 이어진다", () => {
    expect(only(base)).toMatchObject({ kind: "ai_feedback", reason: "interviewed", card: "meet", backlog: true, dueOn: ago(1), facts: { interviewedOn: null, filled: 5, total: 5 } });
  });

  it("인터뷰를 오늘 마치면 오늘 바로 이어진다", () => {
    const line = only({ contacts: talked(0), interview: FULL, marks: [done("interview", TODAY)] });
    expect(line).toMatchObject({ kind: "ai_feedback", dueOn: TODAY, facts: { interviewedOn: TODAY } });
  });

  it("AI 피드백을 확인하면 강사 피드백이 이어진다", () => {
    expect(only({ ...base, marks: [done("ai_feedback")] })).toMatchObject({
      kind: "coach_feedback",
      reason: "ai_checked",
      facts: { checkedOn: ago(1) },
    });
  });

  it("강사에게 물었으면 이틀 뒤 근무일에 답을 확인한다", () => {
    const marks = [done("ai_feedback"), done("coach_feedback", TODAY)];
    const waiting = { kind: "coach_feedback", reason: "coach_waiting", dueOn: "2026-12-28", facts: { coachAskedOn: TODAY } };
    expect(only({ ...base, marks })).toMatchObject(waiting);
    // 강사 자료가 따로 저장되는 앱은 그 날짜를 쓴다.
    expect(only({ ...base, marks: [done("ai_feedback")], feedback: coach({ state: "asked", askedOn: TODAY }) })).toMatchObject(waiting);
  });

  it("묻기 전 일과 답을 기다리는 일은 판이 다르다 — 옛 화면에서 두 번 저장해도 다음 일이 끝나지 않는다", () => {
    const before = only({ ...base, marks: [done("ai_feedback")] });
    // 「물어볼 것이 없어요」로 끝내면 강사 자료의 판은 그대로다.
    const after = only({ ...base, marks: [done("ai_feedback"), done("coach_feedback", TODAY)] });
    expect([before.reason, after.reason]).toEqual(["ai_checked", "coach_waiting"]);
    expect(after.version).not.toBe(before.version);
    // 저장은 0 이상의 판만 받는다.
    expect(after.version).toBeGreaterThanOrEqual(0);
  });

  it("강사에게 물은 뒤 끝내기를 저장할 때, 앱이 오늘 보낸 질문을 묻기 전으로 돌려주면 옛 화면의 일과 판이 같다", () => {
    const marks = [done("ai_feedback")];
    const before = only({ ...base, marks });
    const asked = only({ ...base, marks, feedback: coach({ state: "asked", askedOn: TODAY }) });
    expect(asked.version).not.toBe(before.version);
    // 질문을 먼저 저장하고 할 일을 끝내므로, 끝낼 때 읽는 자료는 질문을 뺀 것이어야 한다(`FeedbackFact`).
    expect(only({ ...base, marks, feedback: coach({ state: "none", askedOn: null }) })).toEqual(before);
  });

  it("강사가 답하면 의견을 정리할 일이 「의견 도착」으로 올라온다", () => {
    const answered = coach({ state: "answered", askedOn: ago(2), answeredOn: ago(1) });
    const line = only({ ...base, marks: [done("ai_feedback"), done("coach_feedback", ago(2))], feedback: answered });
    expect(line).toMatchObject({ kind: "merge_feedback", reason: "coach_answered", pill: { kind: "opinion" }, facts: { answeredOn: ago(1) } });
  });

  it.each<[string, Over]>([
    ["표에 빈칸이 많아도", { contacts: talked(1) }],
    ["이야기한 기록이 없어도", {}],
    ["오래 맡고 이야기한 기록이 없어도", { customer: { startedOn: ago(40), assignedAt: at(ago(40)) } }],
    ["답한 날을 몰라도", { feedback: coach({ state: "answered" }) }],
    ["표에 물을 칸이 하나도 없어도", { interview: interview({ filled: 0, total: 0 }) }],
  ])("%s 강사가 이미 답했으면 인터뷰나 첫 연락이 아니라 의견을 정리할 차례다", (_, over) => {
    const { kinds } = run({ feedback: coach({ state: "answered", answeredOn: ago(1) }), ...over });
    // 오래 연락이 없던 고객에게는 안부 전화가 함께 선다.
    expect(kinds.filter((kind) => kind !== "check_in")).toEqual(["merge_feedback"]);
  });

  it.each<[string, Over]>([
    ["정리했다고 적은 뒤", { marks: [done("ai_feedback"), done("merge_feedback", TODAY)], feedback: coach({ state: "answered", answeredOn: ago(1) }) }],
    ["앱이 정리한 날을 준 뒤", { feedback: { ...coach({ state: "answered", answeredOn: ago(1) }), settledOn: TODAY } }],
  ])("%s에는 다시 나오지 않는다", (_, over) => {
    const { kinds } = run({ ...base, ...over });
    expect(kinds.filter((kind) => kind.endsWith("feedback"))).toEqual([]);
    expect(kinds.length).toBeGreaterThan(0);
  });

  it("정리한 뒤 강사가 새로 답하면 다시 올라온다", () => {
    const again = { marks: [done("merge_feedback", ago(3))], feedback: coach({ state: "answered", answeredOn: ago(1) }) };
    expect(run({ ...base, ...again }).kinds).toEqual(["merge_feedback"]);
  });

  describe("앱이 마지막 의견이 온 시각을 줄 때", () => {
    const clock = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+09:00`).getTime();
    const settled = (day: string, hour: number, over: Partial<MarkFact> = {}) => mark({ key: "merge_feedback||1", on: day, at: clock(day, hour), ...over });
    const cameAt = (day: string, hour: number) => ({ ...coach({ state: "answered", answeredOn: ago(1) }), cameAt: clock(day, hour) });

    it.each<[string, MarkFact, FeedbackFact]>([
      ["같은 날 정리한 뒤에 새 의견이 오면", settled(TODAY, 9), cameAt(TODAY, 10)],
      ["어제 정리했는데 오늘 새 의견이 오면", settled(ago(1), 15), cameAt(TODAY, 8)],
    ])("%s 오늘 다시 올라온다", (_, one, said) => {
      const line = only({ ...base, marks: [done("ai_feedback"), one], feedback: said });
      expect(line).toMatchObject({ kind: "merge_feedback", movedFrom: null });
      expect(line.dueOn <= TODAY).toBe(true);
    });

    it("의견이 온 뒤에 정리했으면 다시 나오지 않는다", () => {
      const { kinds } = run({ ...base, marks: [done("ai_feedback"), settled(TODAY, 11)], feedback: cameAt(TODAY, 10) });
      expect(kinds).not.toContain("merge_feedback");
      expect(kinds.length).toBeGreaterThan(0);
    });

    it("「나중에 하기」로 미룬 날은 그 전에 온 의견과 상관없이 지킨다", () => {
      const later = settled(TODAY, 9, { state: "later", until: "2026-12-28", wrote: "delay" });
      expect(only({ ...base, marks: [done("ai_feedback"), later], feedback: cameAt(TODAY, 10) })).toMatchObject({ kind: "merge_feedback", dueOn: "2026-12-28" });
    });

    it("다시 올라온 일은 처음 일과 판이 다르다 — 옛 화면에서 저장해도 끝나지 않는다", () => {
      const first = only({ ...base, marks: [done("ai_feedback")], feedback: cameAt(ago(1), 10) });
      const again = only({ ...base, marks: [done("ai_feedback"), settled(TODAY, 9)], feedback: cameAt(TODAY, 10) });
      expect(again.version).not.toBe(first.version);
    });

    it("다시 올라온 뒤에 의견이 하나 더 오면 판이 또 달라진다 — 못 본 의견을 정리한 것으로 저장하지 않는다", () => {
      const marks = [done("ai_feedback"), settled(TODAY, 9)];
      const versionAt = (hour: number) => only({ ...base, marks, feedback: cameAt(TODAY, hour) }).version;
      expect(versionAt(11)).not.toBe(versionAt(10));
    });

    it("오늘 끝냈다가 다시 올라온 일은 끝낸 앞 일로 세지 않는다 — 첫 안내 아래로 숨지 않는다", () => {
      const ended: DoneFact = {
        id: "c1|merge_feedback||1",
        kind: "merge_feedback",
        customerKey: "c1",
        companyName: "가나상사",
        bucketKey: null,
        againOn: null,
        at: new Date(clock(TODAY, 9)).toISOString(),
        undo: null,
      };
      const over: Over = {
        ...base,
        marks: [done("ai_feedback"), settled(TODAY, 9)],
        journeys: [journey({ fit: "can-apply", applyEnd: null })],
        turn: { on: TODAY, nextOpenOn: null, ours: true },
        doneToday: [ended],
      };
      // 새 의견이 없으면 정리한 일에 첫 안내가 이어진다.
      const closed = run({ ...over, feedback: cameAt(TODAY, 8) }).duties;
      expect(closed.find((line) => line.kind === "first_guide")).toMatchObject({ follows: ended.id });
      const { duties } = run({ ...over, feedback: cameAt(TODAY, 10) });
      const again = duties.find((line) => line.kind === "merge_feedback")!;
      expect(again).toMatchObject({ id: ended.id, section: expect.any(String) });
      expect(again.under).toBeUndefined();
      expect(duties.filter((line) => line.follows === ended.id)).toEqual([]);
    });

    it("처음 답한 날이 오래됐어도 새 의견이 온 날의 일이라, 하루 몫이 찼다고 뒷날로 밀리지 않는다", () => {
      const customers = Array.from({ length: 7 }, (_, i) =>
        customerFacts({
          ...base,
          customer: { ...fresh, key: `m${i}` },
          marks: [done("ai_feedback"), settled(TODAY, 9)],
          feedback: { ...coach({ state: "answered", answeredOn: ago(40) }), cameAt: clock(TODAY, 10) },
        }),
      );
      const { duties } = buildDuties({ customers, loose: { calls: [], promises: [], doneToday: [], marks: [] } }, CLOCK);
      const lines = duties.filter((line) => line.kind === "merge_feedback");
      expect(lines).toHaveLength(7);
      expect(lines.map((line) => [line.dueOn, line.movedFrom])).toEqual(lines.map(() => [TODAY, null]));
      expect(lines[0]).toMatchObject({ facts: { answeredOn: ago(40) } });
    });
  });

  it("answeredOn 이 비어 있어도 표시로 끝내면 다음 날 다시 올라오지 않고, 첫 안내가 당겨진다", () => {
    const over: Over = {
      ...base,
      marks: [done("ai_feedback", ago(2)), done("merge_feedback", TODAY)],
      feedback: coach({ state: "answered", answeredOn: null }),
      journeys: [journey({ fit: "can-apply", applyEnd: null })],
      turn: { on: "2027-01-15", nextOpenOn: null, ours: true },
    };
    const nextDay = run(over, TOMORROW);
    expect(nextDay.kinds).not.toContain("merge_feedback");
    expect(nextDay.duties.find((d) => d.kind === "first_guide")).toMatchObject({ dueOn: TODAY });
  });
});

describe("자료가 없을 때", () => {
  it("앱이 자료를 꽂지 않았으면 예전처럼 첫 연락이 서고, 실패로 알리지 않는다", () => {
    const { kinds, failed } = run({ interview: undefined, feedback: undefined });
    expect(kinds).toEqual(["first_contact"]);
    expect(failed).toEqual([]);
  });

  it("인터뷰 자료를 못 읽으면 알리고, 첫 연락이 대신 선다", () => {
    const { kinds, failed } = run({ interview: null });
    expect(kinds).toEqual(["first_contact"]);
    expect(failed).toMatchObject([{ customerKey: "c1", part: "interview" }]);
  });

  it("피드백 자료를 못 읽어도 인터뷰는 그대로 선다", () => {
    const { kinds, failed } = run({ feedback: null });
    expect(kinds).toEqual(["interview"]);
    expect(failed).toMatchObject([{ part: "feedback" }]);
  });
});

describe("모든 상태에서 빠지는 고객이 없다", () => {
  const MEET = ["interview", "ai_feedback", "coach_feedback", "merge_feedback"];
  const COACH: [string, FeedbackFact][] = [
    ["강사에게 묻기 전", feedback()],
    ["강사에게 물은 뒤", coach({ state: "asked", askedOn: ago(1) })],
    ["강사가 답한 뒤", coach({ state: "answered", answeredOn: ago(1) })],
  ];
  const cases = COACH.flatMap(([name, said]) => [
    { name: `빈칸이 남았고 ${name}`, state: interview(), said },
    { name: `빈칸을 다 채웠고 ${name}`, state: FULL, said },
  ]);

  it.each(cases)("$name — 고객마다 할 일과 자리가 하나는 있고, 인터뷰 · 피드백은 한 가지만 선다", ({ state, said }) => {
    const customers: CustomerFacts[] = everyState().map((facts) => ({ ...facts, interview: state, feedback: said }));
    const result = buildDuties({ customers, loose: { calls: [], promises: [], doneToday: [], marks: [] } }, CLOCK);
    const open = customers.filter(({ customer }) => !customer.finished);
    expect(result.failed).toEqual([]);
    expect(result.noDuty).toEqual([]);
    expect(new Set(result.places!.map((row) => row.customerKey)).size).toBe(open.length);

    const kinds = new Map<string, string[]>();
    for (const line of result.duties) kinds.set(line.customerKey, [...(kinds.get(line.customerKey) ?? []), line.kind]);
    expect(open.filter(({ customer }) => !kinds.has(customer.key)).slice(0, 3)).toEqual([]);
    const several = [...kinds.values()].map((all) => all.filter((kind) => kind === "first_contact" || MEET.includes(kind)));
    expect(several.filter((all) => all.length > 1).slice(0, 3)).toEqual([]);
    expect(several.some((all) => MEET.includes(all[0]!))).toBe(true);
    // 강사의 답은 쉬는 날에 확인하지 않는다.
    expect(result.duties.filter((line) => line.reason === "coach_waiting" && isDayOff(line.dueOn))).toEqual([]);
  }, 30_000);
});
