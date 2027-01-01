// 새 「오늘 할 일」의 결과 저장 — 결과마다의 칸, 저장할 것이 서버의 읽기와 셈을 지나는지, 다음 날짜에 올라올 일을 본다.
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../serve/policy-duty/save-mark", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../serve/policy-duty/save-mark")>()),
  saveDutyWrite: vi.fn(async () => undefined),
}));

import { DISMISS_REASONS } from "../../../serve/policy-deadline/types";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import { readDutySaveBody, saveDuty } from "../../../serve/policy-duty/save";
import type { DutyBrief, PolicyBrief } from "../../../serve/policy-duty/today-types";
import { readJourneyBody } from "../../../serve/policy-journey/action-body";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { outcomeCards } from "../duty-say";
import { duty } from "../work.fixture";
import { APPLIED, applyFields, askByOf, callMemoSupported, dayFields, dayMiss, dayPlan, NOT_APPLIED, type DayPlan } from "./day-outs";
import type { DayField, DayFinish, DayValues } from "./day-types";
import type { OutPlace } from "./today-outs";

// 2026-12-28 은 월요일이다. 1월 1일(금)과 주말은 쉬는 날이다.
const TODAY = "2026-12-28";
const OFF = new Set(["2027-01-01"]);
const isDayOff = (day: string) => OFF.has(day) || [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

const POLICY: PolicyBrief = {
  bucketKey: "b1",
  name: "청년 채용 지원금",
  pays: "hire",
  amount: "최대 720만 원",
  closeOn: null,
  closeNote: null,
  answers: [],
  docs: [],
  owedOn: null,
  resultOn: null,
  reviewText: null,
  payText: null,
  promiseText: null,
  fee: null,
};
// askBy 와 againOn 은 화면이 스스로 셀 날과 다르게 두어, 서버가 준 날을 쓰는지 보이게 한다.
const BRIEF: DutyBrief = {
  today: TODAY,
  askBy: "2026-12-31",
  tomorrow: "2026-12-29",
  againOn: "2027-01-05",
  careOn: "2027-01-08",
  policy: POLICY,
  others: [],
  interview: null,
  feedback: null,
  promise: null,
};
const OTHER = { bucketKey: "b2", name: "수출 바우처", amount: null, closeOn: null };

const line = (kind: string, over: Partial<DutyLine> = {}): DutyLine =>
  duty(`c1|${kind}||1`, {
    kind,
    bucketKey: "b1",
    policyTitle: POLICY.name,
    fields: DUTY_KINDS.find((one) => one.kind === kind)?.fields ?? [],
    brief: BRIEF,
    ...(kind === "set_date" ? { promises: [{ id: "pr1", what: "다시 연락", madeOn: "2026-12-24" }] } : {}),
    ...over,
  });
/** 신청 전에 받을 것이 남은 줄. 서버는 이때 신청 일을 「서류 받기」 카드로 보낸다. */
const ASK: DutyLine["asks"][number] = { factKey: "bizreg", label: "사업자등록증", doc: "사업자등록증", ask: "", policyCount: 1, got: false };
const LACKING: Partial<DutyLine> = { card: "docs", asks: [ASK] };
const place = (kind: string, over: Partial<DutyLine> = {}, staged = true): OutPlace => ({ line: line(kind, over), staged, today: TODAY, isDayOff });

const result = (id: string, values: DayValues = {}): DayFinish => ({ how: "result", id, values, sent: null });

/** 미리 채운 값은 그대로 두고 빈칸만 알맞은 값으로 채운다. 안 골라도 되는 시각은 비워 둔다. */
function firstOf(field: DayField): string {
  if (field.value !== "") return field.value;
  if (field.kind === "day") return field.min;
  if (field.kind === "time") return field.optional ? "" : "10:00";
  if (field.kind === "won") return "1000000";
  if (field.kind === "choice") return field.choices[0]?.value ?? "";
  return "접수-1";
}
const filled = (at: OutPlace, id: string): DayValues => Object.fromEntries(dayFields(at, id).map((field) => [field.id, firstOf(field)]));

function saved(at: OutPlace, end: DayFinish): DayPlan {
  const made = dayPlan(at, end);
  if (typeof made === "string") throw new Error(made);
  return made;
}

type Deps = Parameters<typeof saveDuty>[2];
type Tx = Parameters<Deps["lineOf"]>[1];
const ACTOR = { id: "u1", name: "김담당", email: "kim@example.com", role: "consultant" };

const depsFor = (found: DutyLine): Deps => ({
  readCompany: async () => null,
  isAssigned: () => true,
  isAdmin: () => false,
  isDayOff,
  now: () => new Date(`${TODAY}T01:00:00Z`),
  erpUserId: () => null,
  lineOf: async () => ({
    line: found,
    company: null,
    facts: found.promises?.length ? ({ promises: found.promises.map((p) => ({ id: p.id, version: 1 })) } as never) : null,
    mark: null,
  }),
  transaction: <T>(run: (tx: Tx) => Promise<T>) => run({} as Tx),
  handlers: {} as Deps["handlers"],
  followUp: {} as Deps["followUp"],
});

/** 서버의 읽기와 셈(종류별 규칙)을 그대로 지난다. 거절하면 던진다. DB 에 쓰는 것만 대역이다. */
async function accepted(target: DutyLine, made: DayPlan): Promise<void> {
  const body = { ...made.save, ...(made.outcome && { outcome: made.outcome }), ...(made.sent && { sent: made.sent }) };
  if (made.via === "journey") {
    readJourneyBody({ customerKey: target.customerKey, bucketKey: target.bucketKey, version: target.version, ...body });
    return;
  }
  await saveDuty(readDutySaveBody({ id: target.id, version: target.version, label: made.label, ...body }), ACTOR, depsFor(target));
}

const PICK_AGAIN = "이 일에는 그 결과를 저장할 수 없습니다. 결과를 다시 고르세요.";
const NO_STAGE = "이 정책의 단계를 이 화면에서 바꿀 수 없습니다. 「정책」 탭에서 바꾸세요.";

const CARD_KINDS = [
  "guide",
  "first_guide",
  "answer",
  "next_chance",
  "promise",
  "check_in",
  "set_date",
  "first_contact",
  "interview",
  "docs",
  "basics",
  "fill",
  "review",
  "received",
  "invoice",
  "paid",
];

/** 고를 수 있는 결과를 모두 저장해 보고, 저장하지 못한 것만 까닭과 함께 모은다. */
async function refusals(kind: string, briefs: readonly DutyBrief[]): Promise<string[]> {
  const bad: string[] = [];
  for (const brief of briefs) {
    for (const staged of [true, false]) {
      const at = place(kind, { brief }, staged);
      // 빠진 날짜를 적는 일은 결과를 고르지 않고 적은 날짜만 저장한다.
      for (const card of outcomeCards(at.line).filter(({ id }) => kind !== "fill" || id === "got_all")) {
        const name = `${card.id} staged=${staged} 정책=${brief.policy ? "있음" : "없음"}`;
        const made = dayPlan(at, result(card.id, filled(at, card.id)));
        if (typeof made === "string") bad.push(`${name}: ${made}`);
        else await accepted(at.line, made).catch((error: Error) => bad.push(`${name}: ${error.message}`));
      }
    }
  }
  return bad;
}

describe("고를 수 있는 모든 결과", () => {
  it("결과를 고르는 종류는 열여섯 가지다", () => {
    const kinds = DUTY_KINDS.map((one) => one.kind).filter((kind) => outcomeCards(line(kind)).length > 0);
    expect([...kinds].sort()).toEqual([...CARD_KINDS].sort());
  });

  it.each(CARD_KINDS)("%s 의 결과는 모두 저장할 것이 되고 서버를 지난다", async (kind) => {
    const briefs = kind === "promise" || kind === "check_in" ? [BRIEF, { ...BRIEF, policy: null }] : [BRIEF];
    expect(await refusals(kind, briefs)).toEqual([]);
  });

  it("신청에 받을 것이 남았으면 네 가지 결과를 고를 수 있고 모두 서버를 지난다", async () => {
    const got = { ...LACKING, asks: [{ ...ASK, got: true }] };
    const cards = outcomeCards(line("apply", LACKING)).map((card) => card.id);
    expect(cards).toEqual(["got_all", "asked_again", "callback", "missed"]);
    for (const id of cards) {
      const over = id === "got_all" ? got : LACKING;
      const at = place("apply", over);
      await expect(accepted(line("apply", over), saved(at, result(id, filled(at, id))))).resolves.toBe(undefined);
    }
  });

  it("서버 확인은 틀린 저장을 거절한다", async () => {
    const plan = { via: "duty" as const, label: "틀림", next: null };
    await expect(accepted(line("first_contact"), { ...plan, save: { action: "missed", values: {} }, outcome: "callback" })).rejects.toThrow("저장할 내용을 다시 확인해 주세요.");
    await expect(accepted(line("review"), { ...plan, save: { action: "save", values: { date: TODAY } } })).rejects.toThrow("저장할 내용을 다시 확인해 주세요.");
  });

  it("그 일에 없는 결과는 저장하지 않는다", () => {
    expect(dayPlan(place("guide"), result("won"))).toBe(PICK_AGAIN);
    expect(dayPlan(place("guide", { brief: undefined }), result("go"))).toBe(PICK_AGAIN);
  });
});

describe("결과 아래의 칸", () => {
  const date = (label: string, value: string) => ({ id: "date", label, kind: "day", value, min: "2026-12-29" });
  const time = (optional: boolean) => ({ id: "time", label: "시각", kind: "time", value: "", optional });

  it("날을 고르는 결과는 날과 시각 칸을 낸다", () => {
    const at = place("first_contact");
    expect(dayFields(at, "think")).toMatchObject([date("다시 전화할 날", "2027-01-05"), time(true)]);
    expect(dayFields(at, "interview_later")).toMatchObject([date("인터뷰할 날", "2026-12-31"), time(true)]);
    expect(dayFields(at, "callback")).toMatchObject([date("고객이 말한 날", ""), time(false)]);
    expect(dayFields(at, "interview_no")).toMatchObject([date("안부 전화할 날", "2027-01-08")]);
    expect(dayFields(at, "interview_no")).toHaveLength(1);
  });

  it("안 하는 까닭은 정책 단계에만 묻는다", () => {
    const choices = DISMISS_REASONS.map((name) => ({ value: name, label: name }));
    expect(dayFields(place("guide"), "no")).toEqual([{ id: "reason", label: "안 하는 까닭", kind: "choice", value: "고객이 원하지 않음", choices }]);
    expect(dayFields(place("guide", {}, false), "no")).toEqual([]);
    expect(dayFields(place("promise", { brief: { ...BRIEF, policy: null } }), "no")).toEqual([]);
    expect(dayFields(place("promise", { brief: { ...BRIEF, policy: null } }, false), "no")).toEqual([]);
  });

  it("뽑힌 금액은 비워도 되고 0도 받으며 안내 글이 있다 (check-10)", () => {
    expect(dayFields(place("review"), "won")).toEqual([{ id: "amount", label: "뽑힌 금액", kind: "won", value: "", zero: true, optional: true, placeholder: "모르면 비워 두세요" }]);
  });

  it("떨어진 까닭은 미리 고르지 않고 포기는 없다", () => {
    const [reason] = dayFields(place("review"), "lost");
    expect(reason).toMatchObject({ id: "reason", label: "떨어진 까닭", kind: "choice", value: "" });
    const values = reason?.kind === "choice" ? reason.choices.map((one) => one.value) : [];
    expect([values.includes("revenue"), values.includes("gaveup")]).toEqual([true, false]);
  });

  it("들어온 날과 금액은 아는 값으로 채운다", () => {
    const money = { grant: 5000000, fee: 700000 };
    const day = { id: "date", label: "들어온 날", kind: "day", value: TODAY, min: "2025-12-28", max: TODAY };
    const amount = (label: string, value: string) => ({ id: "amount", label, kind: "won", value });
    expect(dayFields(place("paid"), "paid", money)).toEqual([day, amount("들어온 금액", "700000")]);
    expect(dayFields(place("received"), "paid", money)).toEqual([day, amount("들어온 금액", "5000000")]);
    // 청구할 줄의 「이미 입금됨」은 지원금이 아니라 성공보수가 들어온 것이다.
    expect(dayFields(place("invoice"), "paid", money)).toEqual([day, amount("들어온 금액", "700000")]);
    expect(dayFields(place("received"), "paid")).toEqual([day, amount("들어온 금액", "")]);
    expect(dayFields(place("invoice"), "invoiced", money)).toEqual([amount("청구한 금액", "700000")]);
  });

  it("적을 것이 없는 결과는 칸이 없다", () => {
    const ids = ["go", "missed", "waiting", "unpaid", "got_all", "asked_again", "interview_now"];
    expect(ids.map((id) => dayFields(place("docs"), id))).toEqual(ids.map(() => []));
  });

  it("빠진 날짜는 짐작해 채우지 않고 오늘까지만 받는다", () => {
    expect(dayFields(place("fill"), "got_all")).toEqual([
      { id: "date", label: "실제로 한 날", kind: "day", value: "", min: "2025-12-28", max: TODAY },
    ]);
  });

  it("신청 칸은 접수 번호이고 정책 종류는 후보가 있을 때만 묻는다", () => {
    const receipt = { id: "receipt", label: "접수 번호", kind: "text", value: "", placeholder: "신청하고 받은 번호" };
    const kinds = [{ value: "fund" as const, label: "정책자금" }];
    expect(applyFields(place("apply"))).toEqual([receipt]);
    expect(applyFields(place("apply"), kinds)).toEqual([receipt, { id: "kind", label: "정책 종류", kind: "choice", value: "", choices: kinds }]);
  });

  it("마감 지난 신청은 신청한 날 칸이 생긴다", () => {
    const on = { id: "on", label: "신청한 날", kind: "day", min: "2025-12-28", max: TODAY };
    expect(applyFields(place("apply", { reason: "apply_closed", applyEnd: "2026-12-10" }))[1]).toEqual({ ...on, value: "2026-12-10" });
    expect(applyFields(place("apply", { reason: "apply_closed" }))[1]).toEqual({ ...on, value: TODAY });
  });

  it("부탁한 것을 확인할 날은 서버가 준 날이고 마감을 넘기지 않는다", () => {
    expect(askByOf(place("docs"))).toBe("2026-12-31");
    expect(askByOf(place("docs", { brief: undefined }))).toBe("2026-12-30");
    expect(askByOf(place("docs", { applyEnd: "2026-12-31" }))).toBe("2026-12-30");
  });
});

describe("다시 걸어 달라고 함", () => {
  const at = place("first_contact");

  it("날과 시각 하나라도 비면 둘을 적으라고 한다", () => {
    const BLANK = "다시 걸 날과 시각을 적으세요.";
    const cases: DayValues[] = [{}, { date: "2027-01-05" }, { time: "10:00" }, { date: "", time: "" }];
    expect(cases.map((values) => [dayMiss(at, "callback", values), dayPlan(at, result("callback", values))])).toEqual(cases.map(() => [BLANK, BLANK]));
  });

  it("14일을 넘겨도 말한 날 그대로 저장한다", async () => {
    const made = saved(at, result("callback", { date: "2027-01-29", time: "15:00" }));
    expect(made).toEqual({
      via: "duty",
      save: { action: "callback", values: { date: "2027-01-29", time: "15:00" } },
      label: "다시 걸어 달라고 함",
      next: { day: "2027-01-29", title: "약속한 전화 하기" },
      outcome: "callback",
    });
    await expect(accepted(at.line, made)).resolves.toBe(undefined);
  });

  it("쉬는 날이면 근무일을 고르라고 한다", () => {
    const miss = "1/1(금)은 쉬는 날입니다. 1/4(월)처럼 근무일을 골라 주세요.";
    expect(dayPlan(at, result("callback", { date: "2027-01-01", time: "15:00" }))).toBe(miss);
  });
});

describe("더 생각해 보겠다고 함", () => {
  it("14일을 넘기면 까닭을 알리고 14일째는 저장한다", () => {
    const miss = "다시 전화할 날은 14일 안에서 고르세요. 더 뒤로 미루면 오늘 할 일에 그대로 남습니다.";
    expect(dayPlan(place("promise"), result("think", { date: "2027-01-12" }))).toBe(miss);
    expect(saved(place("promise"), result("think", { date: "2027-01-11" })).next).toEqual({ day: "2027-01-11", title: "생각해 봤는지 전화하기" });
  });

  it("정책의 답은 단계에 다시 볼 때를 적는다", () => {
    const followUp = (time: string) => ({ via: "journey", save: { action: "decide", decision: "hold", followUpAt: time }, outcome: "think" });
    expect(saved(place("guide"), result("think", { date: "2027-01-05" }))).toMatchObject(followUp("2027-01-05T09:00:00+09:00"));
    expect(saved(place("guide"), result("think", { date: "2027-01-05", time: "15:30" }))).toMatchObject(followUp("2027-01-05T15:30:01+09:00"));
  });

  it("신청 마감을 넘기지 않는다", () => {
    const at = place("guide", { applyEnd: "2026-12-31" });
    expect(dayFields(at, "think")[0]).toEqual({ id: "date", label: "다시 전화할 날", kind: "day", value: "2026-12-30", min: "2026-12-29", max: "2026-12-30" });
    expect(dayPlan(at, result("think", { date: "2026-12-31" }))).toBe("신청 마감이 12월 31일이라 12/30(수)까지만 고를 수 있습니다.");
  });

  it("마감이 코앞이면 정책의 답만 다음 근무일까지 준다", () => {
    const late = { applyEnd: "2026-12-29" };
    const values = { date: "2026-12-29" };
    expect(saved(place("guide", late), result("think", values))).toMatchObject({ save: { decision: "hold", followUpAt: "2026-12-29T09:00:00+09:00" } });
    const miss = "신청 마감이 12월 29일이라 뒤로 미룰 수 없습니다. 오늘 다시 연락하세요.";
    expect(dayPlan(place("guide", late, false), result("think", values))).toBe(miss);
  });
});

describe("통화 결과", () => {
  const memo = (label: string) => `통화 결과: ${label}`;

  it("신청하기로 하면 정책 단계와 정책이 붙은 약속 모두 바로 진행으로 저장한다", () => {
    expect(saved(place("guide"), result("go"))).toEqual({ via: "journey", save: { action: "decide", decision: "go" }, label: "신청하기로 함", next: null, outcome: "go" });
    expect(saved(place("promise"), result("go"))).toMatchObject({
      via: "duty",
      save: { action: "save", values: { memo: memo("신청하기로 함") } },
      next: null,
      outcome: "go",
    });
    expect(saved(place("next_chance"), result("go"))).toMatchObject({ save: { action: "save", values: { memo: memo("신청하기로 함") } }, next: null });
  });

  it("단계를 못 바꿔도 답을 받는 일은 서버가 받는 답으로 저장한다", async () => {
    const made = saved(place("answer", {}, false), result("go"));
    expect(made).toEqual({ via: "duty", save: { action: "save", values: { result: "go" } }, label: "신청하기로 함", next: null, outcome: "go" });
    await expect(accepted(line("answer"), made)).resolves.toBe(undefined);
  });

  it("안 하기로 하면 남은 정책 안내가 다음 일이다", () => {
    const at = place("guide", { brief: { ...BRIEF, others: [OTHER] } });
    expect(saved(at, result("no", { reason: "고객이 원하지 않음" }))).toEqual({
      via: "journey",
      save: { action: "decide", decision: "exclude", dismissReason: "고객이 원하지 않음" },
      label: "이번에는 안 하기로 함",
      next: { day: "2026-12-29", title: "수출 바우처 안내하기" },
      outcome: "no",
    });
    expect(saved(place("guide"), result("no", { reason: "기타" })).next).toBe(null);
    expect(saved(place("promise", { brief: { ...BRIEF, others: [OTHER] } }), result("no", { reason: "고객이 원하지 않음" })).next).toEqual({
      day: "2026-12-29",
      title: "수출 바우처 안내하기",
    });
  });

  it("남은 정책이 없으면 약속의 안 함은 까닭을 남기고 안부 전화를 잡는다", () => {
    expect(saved(place("promise"), result("no", { reason: "고객이 원하지 않음" }))).toMatchObject({
      save: { action: "save", values: { memo: memo("이번에는 안 하기로 함"), date: "2027-01-05", reason: "고객이 원하지 않음" } },
      next: { day: "2027-01-05", title: "안부 전화하기" },
    });
  });

  it("안 하는 까닭을 비우면 저장하지 않는다", () => {
    expect(dayPlan(place("guide"), result("no", { reason: "" }))).toBe("안 하는 까닭을 고르세요.");
  });

  it("차례 안내(bucketKey: null, brief.policy 있음)는 go·think·no 를 정책 단계로, missed 는 할 일로 저장한다", () => {
    const turn = place("guide", { bucketKey: null, brief: BRIEF }, true);
    expect(saved(turn, result("go"))).toMatchObject({ via: "journey", save: { action: "decide", decision: "go" } });
    expect(saved(turn, result("think", { date: "2027-01-05" }))).toMatchObject({ via: "journey", save: { action: "decide", decision: "hold" } });
    expect(saved(turn, result("no", { reason: "고객이 원하지 않음" }))).toMatchObject({ via: "journey", save: { action: "decide", decision: "exclude", dismissReason: "고객이 원하지 않음" } });
    expect(saved(turn, { how: "missed", sent: null })).toMatchObject({ via: "duty", save: { action: "missed", values: {} } });
  });

  it("정책이 붙은 약속·안부(brief.policy)에서 go·think·no 는 단일 saveDuty 로 보내고 think 는 brief.policy.closeOn 을 넘지 않는다", () => {
    const withClose = { ...BRIEF, policy: { ...BRIEF.policy!, closeOn: "2027-01-06" } };
    const stagedPromise = place("promise", { bucketKey: null, applyEnd: null, brief: withClose }, true);
    expect(dayFields(stagedPromise, "no").map((f) => f.id)).toEqual(["reason"]);
    // go 는 이어지는 apply 가 자동 열리도록 날짜 없는 완료(done)로 보낸다.
    expect(saved(stagedPromise, result("go"))).toEqual({
      via: "duty",
      save: { action: "save", values: { memo: memo("신청하기로 함") } },
      label: "신청하기로 함",
      next: null,
      outcome: "go",
    });
    // think 는 brief.policy.closeOn(2027-01-06) 이후 날짜(2027-01-07)를 사전에 막는다.
    expect(dayMiss(stagedPromise, "think", { date: "2027-01-07" })).toContain("마감");
    expect(dayMiss(stagedPromise, "think", { date: "2027-01-05" })).toBeNull();
    expect(saved(stagedPromise, result("think", { date: "2027-01-05" }))).toMatchObject({
      via: "duty",
      save: { action: "save", values: { memo: memo("생각해 보겠다고 함"), date: "2027-01-05" } },
      outcome: "think",
    });
    // no 는 reason 을 함께 실어 단일 saveDuty 로 보낸다(next_chance 도 action: save).
    expect(saved(stagedPromise, result("no", { reason: "고객이 원하지 않음" }))).toMatchObject({
      via: "duty",
      save: { action: "save", values: { memo: memo("이번에는 안 하기로 함"), date: "2027-01-05", reason: "고객이 원하지 않음" } },
      outcome: "no",
    });
    const nextChance = place("next_chance", { bucketKey: null, applyEnd: null, brief: withClose }, true);
    expect(saved(nextChance, result("no", { reason: "고객이 원하지 않음" }))).toMatchObject({
      via: "duty",
      save: { action: "save", values: { memo: memo("이번에는 안 하기로 함"), reason: "고객이 원하지 않음" } },
      outcome: "no",
    });
  });

  it("첫 연락의 인터뷰 답은 인터뷰나 안부 날을 남긴다", () => {
    const at = place("first_contact");
    expect(saved(at, result("interview_now"))).toMatchObject({ save: { action: "save", values: { memo: memo("지금 인터뷰하기로 함") } }, next: null });
    expect(saved(at, result("interview_later", { date: "2027-01-06", time: "14:00" }))).toMatchObject({
      save: { action: "save", values: { memo: memo("인터뷰 날짜를 잡음"), date: "2027-01-06", time: "14:00" } },
      next: { day: "2027-01-06", title: "기업상태표 인터뷰 하기" },
    });
    expect(saved(at, result("interview_no", { date: "2027-01-08" }))).toMatchObject({
      save: { action: "save", values: { memo: memo("지금은 안 하기로 함"), date: "2027-01-08" } },
      next: { day: "2027-01-08", title: "안부 전화하기" },
    });
  });
});

describe("전화를 안 받음", () => {
  const missed: DayFinish = { how: "missed", sent: null };
  const next = { day: "2026-12-29", title: "다시 전화하기" };

  it("보통 일은 안 받음으로 저장하고 다음 근무일에 다시 건다", () => {
    expect(saved(place("first_contact"), missed)).toEqual({ via: "duty", save: { action: "missed", values: {} }, label: "전화를 안 받음", next, outcome: "missed" });
  });

  it("정책의 답을 기다리면 단계에 안 받음을 적는다", () => {
    const save = { action: "later", kind: "missed", followUpAt: "2026-12-29T09:00:00+09:00" };
    expect(saved(place("answer"), missed)).toEqual({ via: "journey", save, label: "전화를 안 받음", next, outcome: "missed" });
  });

  it("신청도 안 받음으로 저장한다", async () => {
    const made = saved(place("apply"), missed);
    expect(made).toEqual({ via: "duty", save: { action: "missed", values: {} }, label: "전화를 안 받음", next, outcome: "missed" });
    await expect(accepted(line("apply"), made)).resolves.toBe(undefined);
  });

  it("빠진 기록은 날만 미루고 안 받음으로 세지 않는다", async () => {
    const made = saved(place("fill"), missed);
    expect(made).toEqual({ via: "duty", save: { action: "delay", values: { date: "2026-12-29" } }, label: "전화를 안 받음", next });
    expect("outcome" in made).toBe(false);
    await expect(accepted(line("fill"), made)).resolves.toBe(undefined);
  });

  it("심사 결과를 기다리는 일은 저장하지 않는다", () => {
    expect(dayPlan(place("review"), missed)).toBe(PICK_AGAIN);
  });
});

describe("부탁하고 기다림", () => {
  const wait: DayFinish = { how: "wait", sent: null };
  const label = "카톡으로 부탁하고 기다림";
  const delay = { action: "delay", values: { date: "2026-12-31" } };
  const check = { day: "2026-12-31", title: "부탁한 것을 받았는지 확인하기" };

  it("자료를 받을 일은 받을 날을 저장한다", async () => {
    const made = saved(place("docs"), wait);
    expect(made).toEqual({ via: "duty", save: { action: "save", values: { date: "2026-12-31" } }, label, next: check, outcome: "asked_again" });
    await expect(accepted(line("docs"), made)).resolves.toBe(undefined);
  });

  it("신청에 모자란 것을 부탁하면 날만 미루고 다시 부탁한 것으로 남긴다", async () => {
    const made = saved(place("apply", LACKING), wait);
    expect(made).toEqual({ via: "duty", save: delay, label, next: check, outcome: "asked_again" });
    await expect(accepted(line("apply", LACKING), made)).resolves.toBe(undefined);
  });

  it("다른 일은 날만 미룬다", () => {
    expect(saved(place("first_contact"), wait)).toEqual({ via: "duty", save: delay, label, next: check, outcome: "asked_again" });
  });

  it("마감 때문에 확인할 날이 없으면 오늘 다시 연락하라고 한다", () => {
    expect(dayPlan(place("docs", { applyEnd: "2026-12-29" }), wait)).toBe("신청 마감이 12월 29일이라 뒤로 미룰 수 없습니다. 오늘 다시 연락하세요.");
  });
});

describe("마침 · 고르기 · 끝내기", () => {
  const done: DayFinish = { how: "done", sent: null };
  const chosen = (...ids: string[]): DayFinish => ({ how: "chosen", ids, sent: null });
  const stop: DayFinish = { how: "stop", answer: "직원이 없음", sent: null };

  it("마친 일은 적을 값 없이 끝낸다", async () => {
    const cases = [
      ["interview", "인터뷰 마침"],
      ["ai_feedback", "AI 피드백 확인"],
      ["coach_feedback", "강사에게 물어볼 것 없음"],
      ["merge_feedback", "넣을 할 일 없음"],
    ];
    for (const [kind, label] of cases) {
      const made = saved(place(kind), done);
      expect(made).toEqual({ via: "duty", save: { action: "save", values: {} }, label, next: null });
      await expect(accepted(line(kind), made)).resolves.toBe(undefined);
    }
  });

  it("자료를 모두 받으면 받음으로 끝낸다", () => {
    for (const kind of ["docs", "basics", "apply"]) {
      expect(saved(place(kind), done)).toEqual({ via: "duty", save: { action: "save", values: {} }, label: "모두 받음", next: null, outcome: "got_all" });
    }
  });

  it("신청에 필요한 것은 서버에도 모두 받은 것으로 남아 있어야 끝난다", async () => {
    const made = saved(place("apply", LACKING), done);
    await expect(accepted(line("apply", { ...LACKING, asks: [{ ...ASK, got: true }] }), made)).resolves.toBe(undefined);
    await expect(accepted(line("apply", LACKING), made)).rejects.toThrow("이 일은 정책 작업판에서 처리해 주세요.");
  });

  it("빠진 날짜는 적어야 저장하고 고객과 나눈 이야기로 남기지 않는다", async () => {
    expect(typeof dayPlan(place("fill"), result("got_all"))).toBe("string");
    expect(typeof dayPlan(place("fill"), result("got_all", { date: "2026-12-29" }))).toBe("string");
    const made = saved(place("fill"), result("got_all", { date: "2026-12-10" }));
    expect(made).toEqual({ via: "duty", save: { action: "save", values: { date: "2026-12-10" } }, label: "날짜 적음", next: null });
    await expect(accepted(line("fill"), made)).resolves.toBe(undefined);
  });

  it("선정 알림은 완료(save)로 기록해 통화 이력과 단계 이동을 유지한다", async () => {
    const made = saved(place("contract"), done);
    expect(made).toEqual({
      via: "duty",
      save: { action: "save", values: {} },
      label: "대표님께 알림",
      next: null,
    });
    await expect(accepted(line("contract"), made)).resolves.toBe(undefined);
  });

  it("마침이 없는 일은 저장하지 않는다", () => {
    expect(dayPlan(place("review"), done)).toBe(PICK_AGAIN);
  });

  it("아무것도 안 고르면 고르라고 한다", () => {
    expect(dayPlan(place("coach_feedback"), chosen())).toBe("하나 이상 고르세요.");
  });

  it("고른 수를 이름에 적고 강사 답은 이틀 뒤 확인한다", () => {
    expect(saved(place("coach_feedback"), chosen("q1", "q2"))).toMatchObject({ label: "질문 2개 보냄", next: { day: "2026-12-30", title: "강사 답 확인하기" } });
    expect(saved(place("merge_feedback"), chosen("a", "b", "c"))).toMatchObject({ label: "할 일 3개 넣음", next: null });
    expect(dayPlan(place("docs"), chosen("a"))).toBe(PICK_AGAIN);
  });

  it("조건에 안 맞으면 정책을 끝내고 다음 정책을 잡는다", () => {
    const made = saved(place("guide"), stop);
    expect(made).toEqual({
      via: "journey",
      save: { action: "decide", decision: "exclude", dismissReason: "자격이 안 됨", memo: "신청 안 함: 직원이 없음" },
      label: "신청 안 함: 직원이 없음",
      next: { day: "2026-12-29", title: "다음 정책 안내하기" },
      outcome: "no",
    });
    expect(made.via === "journey" && readJourneyBody({ customerKey: "c1", bucketKey: "b1", version: 1, ...made.save }).action.action).toBe("decide");
  });

  it("단계를 못 바꾸면 정책을 끝내지 않는다", () => {
    expect(dayPlan(place("guide", {}, false), stop)).toBe(NO_STAGE);
  });
});

describe("신청을 마침", () => {
  const apply = (values: DayValues) => result(APPLIED, values);
  const closed = { reason: "apply_closed", applyEnd: "2026-12-10" };

  it("접수 번호를 저장하고 2주 뒤 심사 결과를 확인한다", async () => {
    const made = saved(place("apply"), apply({ receipt: " 2026-001 " }));
    expect(made).toEqual({
      via: "journey",
      save: { action: "apply", uploadId: null, receiptNo: "2026-001", appliedOn: TODAY, kind: null },
      label: "신청함",
      next: { day: "2027-01-11", title: "심사 결과 확인하기" },
    });
    await expect(accepted(line("apply"), made)).resolves.toBe(undefined);
  });

  it("공고에 결과일이 있으면 그날 확인한다", () => {
    const brief = { ...BRIEF, policy: { ...POLICY, resultOn: "2027-02-10" } };
    expect(saved(place("apply", { brief }), apply({ receipt: "1" })).next).toEqual({ day: "2027-02-10", title: "심사 결과 확인하기" });
  });

  it("접수 번호는 비면 안 되고 100자까지다", async () => {
    const blanks: DayValues[] = [{}, { receipt: "   " }];
    expect(blanks.map((values) => dayPlan(place("apply"), apply(values)))).toEqual(["접수 번호를 적으세요.", "접수 번호를 적으세요."]);
    expect(dayPlan(place("apply"), apply({ receipt: "9".repeat(101) }))).toBe("접수 번호는 100자까지 적을 수 있습니다.");
    await expect(accepted(line("apply"), saved(place("apply"), apply({ receipt: "9".repeat(100) })))).resolves.toBe(undefined);
  });

  it("마감 지난 신청은 적은 신청한 날로 저장한다", () => {
    expect(saved(place("apply", closed), apply({ receipt: "1", on: "2026-12-10" }))).toMatchObject({
      save: { action: "apply", appliedOn: "2026-12-10" },
      next: { day: "2026-12-29", title: "심사 결과 확인하기" },
    });
  });

  it("신청한 날이 내일이거나 없는 날이면 막는다", () => {
    const miss = "신청한 날은 오늘까지만 고를 수 있습니다.";
    expect(["2026-12-29", "2026-13-01"].map((on) => dayPlan(place("apply", closed), apply({ receipt: "1", on })))).toEqual([miss, miss]);
  });

  it("단계를 못 바꾸거나 신청 일이 아니면 저장하지 않는다", () => {
    expect(dayPlan(place("apply", {}, false), apply({ receipt: "1" }))).toBe(NO_STAGE);
    expect(dayPlan(place("docs"), apply({ receipt: "1" }))).toBe(PICK_AGAIN);
  });
});

describe("신청하지 못함", () => {
  const missedClose = (reason: string) => result(NOT_APPLIED, { reason });
  const closed = { reason: "apply_closed", applyEnd: "2026-12-10" };

  it("까닭을 미리 고르지 않고 적은 까닭으로 정책을 끝낸다", async () => {
    const choices = DISMISS_REASONS.map((name) => ({ value: name, label: name }));
    expect(dayFields(place("apply", closed), NOT_APPLIED)).toEqual([{ id: "reason", label: "못 한 까닭", kind: "choice", value: "", choices }]);
    expect(dayPlan(place("apply", closed), missedClose(""))).toBe("못 한 까닭을 고르세요.");
    const made = saved(place("apply", { ...closed, brief: { ...BRIEF, others: [OTHER] } }), missedClose("고객이 따로 신청함"));
    expect(made).toEqual({
      via: "journey",
      save: { action: "decide", decision: "exclude", dismissReason: "고객이 따로 신청함" },
      label: "신청하지 못함",
      next: { day: "2026-12-29", title: "수출 바우처 안내하기" },
    });
    await expect(accepted(line("apply", closed), made)).resolves.toBe(undefined);
  });

  it("없는 까닭이거나 단계를 못 바꾸거나 신청 일이 아니면 저장하지 않는다", () => {
    expect(dayPlan(place("apply", closed), missedClose("그냥"))).toBe("못 한 까닭을 고르세요.");
    expect(dayPlan(place("apply", closed, false), missedClose("기타"))).toBe(NO_STAGE);
    expect(dayPlan(place("docs"), missedClose("기타"))).toBe(PICK_AGAIN);
  });
});

describe("심사와 돈", () => {
  it("뽑힌 금액은 0도 저장하고, 비면 금액 없이 「선정됨」만 저장한다 (check-10)", async () => {
    const plain = saved(place("review"), result("won", { amount: "" }));
    expect(plain).toEqual({ via: "duty", save: { action: "save", values: { result: "approved" } }, label: "선정됨", next: null, outcome: "won" });
    await expect(accepted(line("review"), plain)).resolves.toBe(undefined);
    expect(dayPlan(place("review"), result("won", { amount: "1.5" }))).toBe("뽑힌 금액을 적으세요.");
    const made = saved(place("review"), result("won", { amount: "0" }));
    expect(made).toEqual({ via: "duty", save: { action: "save", values: { result: "approved", amount: "0" } }, label: "선정됨", next: null, outcome: "won" });
    await expect(accepted(line("review"), made)).resolves.toBe(undefined);
  });

  it("떨어지면 까닭을 꼭 받고 다음 정책을 잡는다", () => {
    expect(dayPlan(place("review"), result("lost", { reason: "" }))).toBe("떨어진 까닭을 고르세요.");
    expect(saved(place("review"), result("lost", { reason: "revenue" }))).toMatchObject({
      save: { action: "save", values: { result: "rejected", reason: "revenue" } },
      next: { day: "2026-12-29", title: "다음 정책 안내하기" },
    });
  });

  it("아직이면 다음 근무일에 다시 확인한다", () => {
    const next = (kind: string, id: string) => saved(place(kind), result(id)).next;
    expect([next("review", "waiting"), next("received", "unpaid"), next("paid", "unpaid")]).toEqual([
      { day: "2026-12-29", title: "심사 결과 확인하기" },
      { day: "2026-12-29", title: "지원금 입금 확인하기" },
      { day: "2026-12-29", title: "성공보수 입금 확인하기" },
    ]);
  });

  it("청구한 금액은 원 단위 숫자 글자이고 입금 확인 날을 잡는다", () => {
    expect(saved(place("invoice"), result("invoiced", { amount: "1500000" }))).toMatchObject({
      save: { action: "save", values: { date: TODAY, amount: "1500000" } },
      next: { day: "2027-01-04", title: "성공보수 입금 확인하기" },
    });
    const brief = { ...BRIEF, paidCheckOn: "2027-01-06" };
    expect(saved(place("invoice", { brief }), result("invoiced", { amount: "1500000" })).next).toEqual({ day: "2027-01-06", title: "성공보수 입금 확인하기" });
  });

  it("들어온 날과 원 단위 금액을 저장한다", () => {
    // 성공보수까지 들어오면 이 정책은 끝나고, 다음 근무일에 다음 정책을 안내한다.
    const guide = { day: "2026-12-29", title: "다음 정책 안내하기" };
    for (const [kind, next] of [["received", null], ["paid", guide], ["invoice", guide]] as const) {
      expect(saved(place(kind), result("paid", { date: "2026-12-24", amount: "700000" }))).toMatchObject({
        save: { action: "save", values: { date: "2026-12-24", amount: "700000" } },
        next,
      });
    }
  });
});

describe("보낸 글", () => {
  it("보낸 글이 있으면 함께 담고 없으면 칸이 없다", () => {
    const sent = saved(place("docs"), { how: "wait", sent: { way: "after", text: "서류 부탁드려요." } });
    expect(sent.sent).toBe("서류 부탁드려요.");
    expect("sent" in saved(place("docs"), { how: "wait", sent: null })).toBe(false);
  });

  it("정책이 없는 약속·안부 전화는 done 으로 마치고 서버가 그대로 수락한다", async () => {
    const noPolicy = { ...BRIEF, policy: null };
    const work = place("promise", { reason: "promised_work", brief: noPolicy });
    const care = place("check_in", { brief: noPolicy });
    const workPlan = saved(work, result("done"));
    const carePlan = saved(care, result("done"));
    expect(workPlan).toEqual({
      via: "duty",
      save: { action: "save", values: { memo: "통화 결과: 약속한 일을 마침" } },
      label: "약속한 일을 마침",
      next: null,
      outcome: "done",
    });
    expect(carePlan).toEqual({
      via: "duty",
      save: { action: "save", values: { memo: "통화 결과: 안부 통화를 마침" } },
      label: "안부 통화를 마침",
      next: null,
      outcome: "done",
    });
    await expect(accepted(work.line, workPlan)).resolves.toBe(undefined);
    await expect(accepted(care.line, carePlan)).resolves.toBe(undefined);
  });

  it("통화 메모는 지원하는 모든 결과(guide·promise·check_in)에 실려 서버 검증을 통과하고, 미지원 결과(callback 등)는 입력란을 노출하지 않는다", async () => {
    const guide = place("guide");
    for (const [id, values] of [
      ["go", { memo: "1월 둘째 주 진행 확정" }],
      ["think", { date: "2027-01-05", memo: "대표님 내부 검토 중" }],
      ["no", { reason: "고객이 원하지 않음", memo: "내년 상반기 재검토 희망" }],
      ["missed", { memo: "오전 부재중" }],
    ] as const) {
      expect(callMemoSupported(guide, id)).toBe(true);
      const p = saved(guide, result(id, values));
      expect(p).toMatchObject({ via: "journey", save: { memo: values.memo } });
      await expect(accepted(guide.line, p)).resolves.toBe(undefined);
    }
    expect(callMemoSupported(guide, "callback")).toBe(false);

    const promWithPolicy = place("promise");
    const pThink = saved(promWithPolicy, result("think", { date: "2027-01-05", memo: "서류 확인 후 재통화" }));
    expect(pThink).toMatchObject({ via: "duty", save: { values: { memo: expect.stringContaining("서류 확인 후 재통화") } } });
    await expect(accepted(promWithPolicy.line, pThink)).resolves.toBe(undefined);

    const longMemo = "가".repeat(1200);
    const clampedJourney = saved(guide, result("go", { memo: longMemo }));
    expect((clampedJourney.save as { memo?: string }).memo?.length).toBe(500);
    await expect(accepted(guide.line, clampedJourney)).resolves.toBe(undefined);

    const prom = place("promise", { brief: { ...BRIEF, policy: null } });
    const clampedDuty = saved(prom, result("done", { memo: longMemo }));
    expect((clampedDuty.save as { values?: { memo?: string } }).values?.memo?.length).toBe(1000);
    await expect(accepted(prom.line, clampedDuty)).resolves.toBe(undefined);
  });
});
