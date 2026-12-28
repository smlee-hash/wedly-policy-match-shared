import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { duty, TODAY } from "../work.fixture";
import { applyPlan, applyStops, BLANK, docsDone, invoicePlan, isMiss, manText, outsOf, payDay, quickWhens, recordOut, sentPlan, whenMiss, wonOf, type OutInput, type OutPlace, type SavePlan } from "./today-outs";

// TODAY = 2026-12-24(목). 12/25 와 주말은 쉬는 날이라 다음 근무일은 12/28(월)이다.
const OFF = new Set(["2026-12-25", "2027-01-01"]);
const isDayOff = (day: string) => OFF.has(day) || [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
const place = (over: Partial<DutyLine>, staged = false): OutPlace => ({ line: duty("d1", over), staged, today: TODAY, isDayOff });

const pick = (at: OutPlace, id: string, input: Partial<OutInput> = {}, extra?: Parameters<typeof outsOf>[1]) => {
  const out = outsOf(at, extra).find((one) => one.id === id);
  if (!out) throw new Error(`고를 수 없는 결과: ${id}`);
  return out.save({ ...BLANK, ...input });
};
const plan = (made: ReturnType<typeof pick>): SavePlan => {
  if (isMiss(made)) throw new Error(made.error);
  return made;
};
const DATED = { fields: ["memo", "date"] as DutyLine["fields"] };

describe("결과 고르기", () => {
  it("종류마다 고를 결과가 있거나, 다른 방법으로 끝내는 일이다", () => {
    const elsewhere = ["apply", "invoice", "owner", "fill", "link", "call_note", "look_back", "deal", "plan"];
    const none = DUTY_KINDS.map(({ kind }) => kind).filter((kind) => outsOf(place({ kind })).length === 0);
    expect(none.sort()).toEqual(elsewhere.sort());
  });

  it("첫 전화는 통화 결과와 다음 날짜를 함께 남긴다", () => {
    const at = place({ kind: "first_contact", ...DATED });
    expect(outsOf(at).map(({ title }) => title)).toEqual(["서류를 보내 주기로 함", "생각해 보겠다고 함", "다시 걸어 달라고 함", "전화를 안 받음", "안 하겠다고 함", "번호가 틀림"]);
    expect(plan(pick(at, "yes"))).toEqual({
      via: "duty",
      save: { action: "save", values: { memo: "통화 결과: 서류를 보내 주기로 함", date: "2026-12-29", time: "10:00" } },
      label: "서류를 보내 주기로 함",
      after: "12월 29일(화) 오전 10시에 다시 알려 드려요.",
    });
    expect(plan(pick(at, "missed")).save).toEqual({ action: "missed", values: {} });
    expect(plan(pick(at, "wrong")).save).toEqual({ action: "blocked", values: { reason: "wrong_number" } });
  });

  it("새 고객이 서류를 보내 주기로 하면 언제 서류를 확인하는지 미리 알린다", () => {
    const note = (at: OutPlace) => outsOf(at).find(({ id }) => id === "yes")!.note;
    expect(note(place({ kind: "first_contact", ...DATED }))).toBe("12월 29일(화)에 서류를 확인하도록 잡아 둬요");
    expect(note(place({ kind: "promise", reason: "promised_contact", ...DATED }))).toBe("12월 29일(화) 오전 10시에 확인하도록 잡아 둬요");
  });

  it("날짜 칸이 없는 종류에는 날짜를 보내지 않는다", () => {
    const at = place({ kind: "next_chance", fields: ["memo"] });
    expect(plan(pick(at, "yes")).save).toEqual({ action: "save", values: { memo: "통화 결과: 하겠다고 함" } });
    expect(plan(pick(at, "think")).save).toEqual({ action: "delay", values: { date: "2026-12-28", time: "10:00" } });
  });

  it("정책 안내의 답은 정책 단계에 남기고, 답을 미루면 사흘 뒤 오전 10시로 잡는다", () => {
    const at = place({ kind: "guide", fields: ["memo"], bucketKey: "p1" }, true);
    expect(plan(pick(at, "yes"))).toMatchObject({ via: "journey", save: { action: "decide", decision: "go" } });
    expect(plan(pick(at, "think"))).toMatchObject({ via: "journey", save: { action: "decide", decision: "hold", followUpAt: "2026-12-28T10:00:01+09:00" }, after: "12월 28일(월) 오전 10시에 다시 알려 드려요." });
    const monday = { ...at, today: "2026-12-28" };
    expect(plan(pick(monday, "think")).after).toBe("12월 31일(목) 오전 10시에 다시 알려 드려요.");
    expect(plan(pick(at, "missed"))).toMatchObject({ via: "journey", save: { action: "later", kind: "missed" } });
    expect(pick(at, "no")).toEqual({ error: "이유를 하나 골라 주세요.", field: "reason" });
    expect(plan(pick(at, "no", { reason: "고객이 원하지 않음" }))).toMatchObject({ via: "journey", save: { action: "decide", decision: "exclude", dismissReason: "고객이 원하지 않음" } });
  });

  it("고객이 정한 날은 우리가 미룬 날이 아니라 고객과의 약속으로 저장한다", () => {
    const at = { day: "2027-01-29", time: "15:00" };
    const agreed = { via: "duty", save: { action: "callback", values: { date: at.day, time: at.time } } };
    const again = [
      place({ kind: "first_contact", ...DATED }),
      place({ kind: "check_in", ...DATED }),
      place({ kind: "next_chance", fields: ["memo"] }),
      place({ kind: "guide", fields: ["memo"], bucketKey: "p1" }, true),
    ];
    // 두 주가 넘는 날도 고객이 정했으면 그대로 받는다.
    for (const one of again) expect(plan(pick(one, "again", at))).toMatchObject({ ...agreed, label: "다시 걸어 달라고 함 · 1월 29일(금) 오후 3시" });
    expect(plan(pick(place({ kind: "contract", fields: ["date"] }), "send", at))).toMatchObject(agreed);
    expect(plan(pick(place({ kind: "proof", fields: ["memo"] }), "send", at))).toMatchObject(agreed);
    expect(plan(pick(place({ kind: "paid", fields: ["date"] }), "will", at, { asking: true }))).toMatchObject(agreed);
  });

  it("고객이 정한 날도 쉬는 날과 신청 마감 뒤는 받지 않는다", () => {
    const at = place({ kind: "guide", fields: ["memo"], applyEnd: "2027-01-08" });
    expect(pick(at, "again", { day: "2027-01-09" })).toEqual({ error: "1월 9일은 쉬는 날이에요. 다른 날을 골라 주세요.", field: "day" });
    expect(pick(at, "again", { day: "2027-01-08" })).toEqual({ error: "신청 마감 전인 1월 7일까지만 고를 수 있어요.", field: "day" });
    expect(plan(pick(at, "again", { day: "2027-01-07" })).save).toEqual({ action: "callback", values: { date: "2027-01-07", time: "10:00" } });
  });

  it("고객과 정하지 않은 날은 미룬 날로 저장한다", () => {
    const at = { day: "2026-12-29", time: "10:00" };
    expect(plan(pick(place({ kind: "received", fields: ["date"] }), "notyet", at)).save).toEqual({ action: "delay", values: { date: at.day, time: at.time } });
  });

  it("약속한 일은 했다고 적는 단추가 먼저다", () => {
    const outs = outsOf(place({ kind: "promise", reason: "promised_work", ...DATED }));
    expect(outs[0]!.title).toBe("약속한 일을 했음");
    expect(outs.map(({ id }) => id)).not.toContain("yes");
  });

  it("신청 마감이 코앞이면 뒤로 미루는 결과를 보이지 않는다", () => {
    const at = place({ kind: "docs", fields: ["date"], applyEnd: TODAY });
    expect(outsOf(at).map(({ id }) => id)).toEqual(["missed", "cant"]);
    expect(quickWhens(at)).toEqual([]);
    // 정책 단계 건(staged)이라도 delay·toReceive·문자 보내기는 마감일에 막히고, decide(hold)만 다음 근무일을 허용한다.
    const stagedDocs = place({ kind: "docs", fields: ["date"], applyEnd: TODAY, bucketKey: "p1" }, true);
    expect(outsOf(stagedDocs).map(({ id }) => id)).toEqual(["missed", "cant"]);
    expect(sentPlan(stagedDocs, null)).toBeNull();
    const stagedGuide = place({ kind: "guide", fields: ["memo"], applyEnd: TODAY, bucketKey: "p1" }, true);
    expect(outsOf(stagedGuide).map(({ id }) => id)).toEqual(["yes", "think", "missed", "no", "wrong"]);
    expect(plan(pick(stagedGuide, "think"))).toMatchObject({ via: "journey", save: { action: "decide", decision: "hold", followUpAt: "2026-12-28T10:00:01+09:00" } });
    expect(sentPlan(stagedGuide, null)).toBeNull();
  });

  it("서류를 받기로 한 날은 미루기가 아니라 받기로 한 날로 적는다", () => {
    const at = place({ kind: "docs", fields: ["date"] });
    expect(plan(pick(at, "send", { day: "2026-12-29", time: "14:00" })).save).toEqual({ action: "save", values: { date: "2026-12-29", time: "14:00" } });
    expect(plan(pick(at, "cant")).save).toEqual({ action: "blocked", values: { reason: "no_docs" } });
    expect(docsDone({ kind: "docs" }).save).toEqual({ action: "save", values: {} });
  });

  it("뽑힘은 금액이 있어야 저장하고, 돈이 아닌 지원은 비울 수 있다", () => {
    const at = place({ kind: "review", fields: ["result"] }, true);
    expect(pick(at, "won")).toEqual({ error: "금액을 적어 주세요.", field: "amount" });
    expect(plan(pick(at, "won", { amount: "1,800" }))).toMatchObject({ label: "뽑힘 · 1,800만 원", via: "duty", save: { action: "save", values: { result: "approved", amount: "18000000" } } });
    expect(plan(pick(at, "won", { noMoney: true }))).toMatchObject({ label: "뽑힘", via: "duty", save: { action: "save", values: { result: "approved", amount: "0" } } });
    expect(plan(pick(at, "wait")).save).toEqual({ action: "delay", values: { date: "2026-12-28", time: "14:00" } });
    // 쉬는 날이 끼면 날짜로, 바로 다음 날이면 「내일」로 — 「에」는 시각 뒤에 한 번만 붙는다.
    const again = (now: OutPlace) => outsOf(now).find(({ id }) => id === "wait")!.note;
    expect(again(at)).toBe("12월 28일(월) 오후 2시에 다시 알려 드려요");
    expect(again({ ...at, today: "2026-12-28" })).toBe("내일 오후 2시에 다시 알려 드려요");
    expect(pick(at, "lost", { reason: "gaveup" })).toMatchObject({ field: "reason" });
    expect(plan(pick(at, "lost", { reason: "docs" }))).toMatchObject({ via: "duty", save: { action: "save", values: { result: "rejected", reason: "docs" } } });
  });

  it("들어온 돈은 오늘까지의 날짜와 금액을 원으로 남기고, 덜 들어왔으면 그렇게 말한다", () => {
    const at = place({ kind: "paid", fields: ["date"] });
    const due = { due: { grant: null, fee: 1_800_000 } };
    expect(pick(at, "paid", {}, due)).toEqual({ error: "들어온 날을 골라 주세요.", field: "day" });
    expect(pick(at, "paid", { day: "2026-12-28", amount: "180" }, due)).toEqual({ error: "오늘까지만 고를 수 있어요.", field: "day" });
    expect(plan(pick(at, "paid", { day: TODAY, amount: "180" }, due))).toMatchObject({ save: { values: { date: TODAY, amount: "1800000" } }, after: "이 일은 다 끝났어요." });
    expect(plan(pick(at, "paid", { day: TODAY, amount: "100" }, due)).after).toBe("덜 들어온 돈은 할 일로 남아요.");
    expect(plan(pick(at, "paid", { day: TODAY, amount: "180" }, due)).label).toBe("성공보수 180만 원 받음");
    expect(plan(pick(place({ kind: "received", fields: ["date"] }), "in", { day: TODAY, amount: "1800" })).label).toBe("12월 24일(목)에 1,800만 원 들어옴");
    expect(outsOf(at).map(({ id, ask }) => [id, !!ask])).toEqual([["paid", false], ["notpaid", true]]);
    expect(outsOf(at, { asking: true }).map(({ id }) => id)).toEqual(["paid", "will", "missed"]);
  });

  it("신청은 접수 번호가 있어야 저장하고, 분야로 못 정하는 정책은 종류도 고르게 한다", () => {
    expect(applyPlan(place({ kind: "apply" }), "  ")).toEqual({ error: "접수 번호를 적으면 눌러져요.", field: "receipt" });
    expect(applyPlan(place({ kind: "apply" }), " 2026-000-0142 ")).toMatchObject({ via: "journey", save: { action: "apply", receiptNo: "2026-000-0142", uploadId: null, appliedOn: TODAY, kind: null } });
    expect(applyPlan(place({ kind: "apply" }), "2026-000-0142", TODAY, null, true)).toEqual({ error: "정책 종류를 고르면 눌러져요.", field: "kind" });
    expect(applyPlan(place({ kind: "apply" }), "2026-000-0142", TODAY, "grant", true)).toMatchObject({ via: "journey", save: { action: "apply", receiptNo: "2026-000-0142", kind: "grant" } });
    expect(applyStops(place({ kind: "apply" })).map(({ title }) => title)).toEqual(["서류가 더 필요함", "고객이 안 하겠다고 함"]);
  });

  it("청구는 금액을 알 때만 금액을 보내고, 돈을 확인할 날을 말한다", () => {
    const at = place({ kind: "invoice" });
    expect(invoicePlan(at, 1_800_000).save).toEqual({ action: "save", values: { date: TODAY, amount: "1800000" } });
    expect(invoicePlan(at, null).save).toEqual({ action: "save", values: { date: TODAY } });
    expect(invoicePlan(at, null).after).toBe("12월 31일(목)에 돈이 들어왔는지 다시 알려 드려요.");
  });

  it("돈을 확인할 날은 청구한 날부터 이레 뒤고, 쉬는 날이면 다음 근무일이다", () => {
    expect(payDay({ today: TODAY, isDayOff: () => false })).toBe("2026-12-31");
    expect(payDay({ today: TODAY, isDayOff: (day) => day >= "2026-12-31" && day <= "2027-01-03" })).toBe("2027-01-04");
  });

  it("글을 보낸 것만으로 끝내지 않고 다시 볼 날을 남긴다", () => {
    expect(sentPlan(place({ kind: "docs" }), null)!.save).toMatchObject({ action: "delay", values: { date: "2026-12-28", time: "13:00" } });
    expect(sentPlan(place({ kind: "first_guide" }), null)!.save).toMatchObject({ action: "delay", values: { date: "2026-12-28", time: "10:00" } });
    expect(sentPlan(place({ kind: "invoice" }), 1_800_000)!.save).toMatchObject({ action: "save", values: { date: TODAY, amount: "1800000" } });
    // 다시 볼 날이 접수 마감 뒤면 미루지 못한다.
    expect(sentPlan(place({ kind: "docs", applyEnd: TODAY }), null)).toBeNull();
  });

  it("정리할 기록은 이 화면에서 적는 것만 준다", () => {
    expect(recordOut(place({ kind: "deal" }), "계약한 날")).toBeNull();
    expect(recordOut(place({ kind: "fill" }), "입금된 날")!.save(BLANK)).toEqual({ error: "입금된 날을 골라 주세요.", field: "day" });
    expect(recordOut(place({ kind: "call_note" }), "")!.save({ ...BLANK, memo: "다음 주에 서류" })).toMatchObject({ save: { action: "save", values: { memo: "다음 주에 서류" } } });
  });
});

describe("승인본과 맞춘 결과", () => {
  it("안부 전화에서도 안 하겠다고 한 고객을 적을 수 있다", () => {
    const at = place({ kind: "check_in", ...DATED });
    expect(outsOf(at).map(({ title }) => title)).toEqual(["달라진 점이 있음", "달라진 점이 없음", "다시 걸어 달라고 함", "전화를 안 받음", "안 하겠다고 함", "번호가 틀림"]);
    const call = place({ kind: "first_contact", ...DATED });
    expect(plan(pick(at, "no"))).toEqual(plan(pick(call, "no")));
    expect(plan(pick(place({ kind: "check_in", fields: ["memo"] }), "no")).save).toEqual({ action: "save", values: { memo: "통화 결과: 안 하겠다고 함" } });
  });

  it("0원은 숫자가 아니라 빈 금액으로 말한다", () => {
    const won = place({ kind: "review", fields: ["result"] });
    const money = place({ kind: "received", fields: ["date"] });
    for (const amount of ["", "0", "0.0"]) {
      expect(pick(won, "won", { amount })).toEqual({ error: "금액을 적어 주세요.", field: "amount" });
      expect(pick(money, "in", { amount, day: TODAY })).toEqual({ error: "금액을 적어 주세요.", field: "amount" });
    }
    expect(pick(won, "won", { amount: "삼천" })).toEqual({ error: "금액은 숫자로 적어 주세요.", field: "amount" });
  });
});

describe("날짜와 금액", () => {
  it("빠른 날짜는 쉬는 날을 건너뛴다", () => {
    expect(quickWhens(place({}))).toEqual([
      { key: "am", name: "다음 근무일 오전", day: "2026-12-28", time: "10:00" },
      { key: "pm", name: "다음 근무일 오후", day: "2026-12-28", time: "14:00" },
      { key: "week", name: "일주일 뒤", day: "2026-12-31", time: "10:00" },
    ]);
    const tuesday = { ...place({}), today: "2026-12-29" };
    expect(quickWhens(tuesday).map(({ name, day }) => [name, day])).toEqual([["내일 오전", "2026-12-30"], ["내일 오후", "2026-12-30"], ["다음 월요일", "2027-01-04"]]);
  });

  it("잘못 고른 날짜는 까닭을 말한다", () => {
    const at = place({ applyEnd: "2026-12-31" });
    expect(whenMiss(at, { day: "", time: "10:00" })?.error).toBe("날짜와 시각을 모두 적어 주세요.");
    expect(whenMiss(at, { day: TODAY, time: "10:00" })?.error).toBe("내일부터 고를 수 있어요.");
    expect(whenMiss(at, { day: "2026-12-26", time: "10:00" })?.error).toBe("12월 26일은 쉬는 날이에요. 다른 날을 골라 주세요.");
    expect(whenMiss(at, { day: "2026-12-31", time: "10:00" })?.error).toBe("신청 마감 전인 12월 30일까지만 고를 수 있어요.");
    expect(whenMiss(at, { day: "2026-12-30", time: "10:00" })).toBeNull();
  });

  it("만 원 단위 글을 원으로 바꾼다", () => {
    expect([wonOf("1,800"), wonOf("0.5"), wonOf("천만"), wonOf("")]).toEqual([18_000_000, 5_000, null, null]);
    expect(manText(18_000_000)).toBe("1,800");
  });

  it("결과 확인은 서버가 성과 줄과 단계 상태를 확인하는 duty 경로로 저장한다", () => {
    const line = { kind: "review" as const, fields: ["result" as const], bucketKey: "p1", ref: { kind: "outcome" as const, id: "o1" } };
    for (const staged of [true, false]) {
      const at = place(line, staged);
      expect(plan(pick(at, "won", { amount: "1,800" }))).toMatchObject({
        via: "duty",
        save: { action: "save", values: { result: "approved", amount: "18000000" } },
      });
      expect(plan(pick(at, "lost", { reason: "score", memo: "점수 부족" }))).toMatchObject({
        via: "duty",
        save: { action: "save", values: { result: "rejected", reason: "score", memo: "점수 부족" } },
      });
    }
  });
});
