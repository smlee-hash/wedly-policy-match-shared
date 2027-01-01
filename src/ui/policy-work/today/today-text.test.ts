import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import { duty, TODAY } from "../work.fixture";
import { clockText, dueLabel, exactWon, jobChips, jobSentence, jobWhy, longDayWeek, pendingAsks, shortTitle, TEXT_KINDS, whyCodes, wonText } from "./today-text";

const whyText = (...args: Parameters<typeof jobWhy>) => jobWhy(...args).map((part) => part.text).join("");
const ask = (label: string, doc: string, got = false) => ({ factKey: label, label, doc, ask: "", policyCount: 1, got });

describe("상호가 비어 있는 일", () => {
  it("모든 종류에서 빈칸이나 「고객에 전화해서」 같은 말을 남기지 않는다", () => {
    for (const kind of TEXT_KINDS)
      for (const reason of whyCodes(kind))
        for (const dueOn of ["2026-12-21", TODAY]) {
          const line = duty("a", { kind: kind as never, reason: reason as never, companyName: "", dueOn, asks: [ask("a", "사업자등록증"), ask("b", "")] });
          const say = jobSentence(line, TODAY);
          expect(say, `${kind}/${reason}`).not.toMatch(/^\s|\s{2}|고객에 |고객에서 /);
        }
  });

  it("고객사와 이어지지 않은 약속은 내용과 약속한 날을 말하고, 정한 적 없는 날짜를 말하지 않는다", () => {
    const stray = (over = {}) => duty("a", { kind: "promise", reason: "promised_contact", customerKey: "", companyName: "", dueOn: TODAY, facts: { what: "견적 다시 보내기", madeOn: "2026-12-18" }, ...over });
    expect(shortTitle(stray(), TODAY)).toBe("견적 다시 보내기");
    expect(jobSentence(stray(), TODAY)).toBe("누구와 한 약속인지 확인하고 전화하세요.");
    expect(whyText(stray(), TODAY)).toBe("12월 18일(금)에 「견적 다시 보내기」라고 약속했어요. 어느 고객사인지 기록에 없어요.");
    expect(whyText(stray({ facts: {} }), TODAY)).toBe("어느 고객사인지 기록에 없어요.");
    expect(whyText(stray({ facts: { madeOn: "2026-12-18" } }), TODAY)).toBe("12월 18일(금)에 한 약속이에요. 어느 고객사인지 기록에 없어요.");
    expect(whyText(stray({ reason: "promised_work" }), TODAY)).toContain("어느 고객사인지 기록에 없어요.");
    expect(jobSentence(stray({ reason: "promised_work" }), TODAY)).toBe("고객에게 하기로 한 일을 오늘 끝내세요.");
    expect(whyText(stray({ dueOn: "2026-12-21" }), TODAY)).toMatch(/기록에 없어요\. 할 때가 3일 지났어요\.$/);
    // 고객사가 있으면 전과 같다.
    expect(whyText(stray({ customerKey: "c1", companyName: "가나다식품", dueOn: "2026-12-21" }), TODAY)).toBe("12월 21일(월)에 다시 전화드린다고 했어요. 12월 21일(월)에 할 일이었는데 3일 지났어요.");
  });
});

describe("우리가 정한 차례로 오늘 남긴 일", () => {
  const kept = (over = {}) => duty("a", { kind: "check_in", reason: "silent", dueOn: "2026-12-10", facts: { days: 30, lastOn: "2026-11-24" }, ...over });

  it("며칠 지났다는 말과 빨간 글을 붙이지 않는다", () => {
    expect(dueLabel(kept(), TODAY)).toEqual({ text: "14일 지남", late: true });
    expect(whyText(kept(), TODAY)).toContain("14일 지났어요.");
    expect(dueLabel(kept({ backlog: true }), TODAY)).toEqual({ text: "오늘 안에", late: false });
    expect(whyText(kept({ backlog: true }), TODAY)).not.toMatch(/지났어요|할 일이었는데/);
    expect(jobWhy(kept({ backlog: true }), TODAY).some((part) => part.tone === "bad")).toBe(false);
  });

  it("신청 마감이 남아 있으면 그 날을 말한다", () => {
    const guide = duty("a", { kind: "first_guide", reason: "turn", dueOn: "2026-12-23", applyEnd: "2026-12-29", backlog: true });
    expect(dueLabel(guide, TODAY)).toEqual({ text: "마감 5일 남음", late: false });
  });
});

describe("새 고객과 오래된 고객", () => {
  const first = (reason: string, facts = {}, over = {}) => duty("a", { reason: reason as never, facts, ...over });
  const words = (line: ReturnType<typeof first>) => [shortTitle(line, TODAY), jobSentence(line, TODAY), whyText(line, TODAY), dueLabel(line, TODAY).text, jobChips(line).tag ?? ""].join(" / ");

  it("새로 맡은 고객만 새 고객이라고 부른다", () => {
    const line = first("newly_assigned", { assignedOn: "2026-12-23", was: "newly_assigned" });
    expect(shortTitle(line, TODAY)).toBe("새 고객 첫 전화");
    expect(jobSentence(line, TODAY)).toBe("가나다식품에 첫 전화를 하세요.");
    expect([dueLabel(line, TODAY).text, jobChips(line).tag]).toEqual(["오늘 첫 전화", "새 고객"]);
    expect(shortTitle(first("not_answered", { missedOn: "2026-12-23", was: "newly_assigned" }), TODAY)).toBe("새 고객 다시 전화");
  });

  it("계약한 날을 알면 맡은 날보다 먼저 말하고, 모르면 있는 날을 그 이름대로 말한다", () => {
    const say = (facts: Record<string, string | null>) => {
      const line = first("newly_assigned", { was: "newly_assigned", ...facts });
      return [jobChips(line).days, whyText(line, TODAY)];
    };
    const rest = "새 고객이에요. 첫 전화가 빠를수록 고객이 안심해요.";
    expect(say({ contractOn: "2026-12-22", assignedOn: "2026-12-23" })).toEqual([["계약 12월 22일(화)"], `12월 22일(화)에 계약한 ${rest}`]);
    expect(say({ contractOn: TODAY })).toEqual([[`계약 ${longDayWeek(TODAY)}`], `오늘 계약한 ${rest}`]);
    expect(say({ contractOn: null, assignedOn: "2026-12-23" })).toEqual([["맡은 날 12월 23일(수)"], `12월 23일(수)에 맡은 ${rest}`]);
    expect(say({ contractOn: null, startedOn: "2026-12-22" })).toEqual([["시작한 날 12월 22일(화)"], `새로 맡은 ${rest}`]);
  });

  it("연락한 기록이 없는 오래된 고객은 기록이 없다고만 말한다", () => {
    const line = first("never_linked", { startedOn: "2026-09-01", was: "never_linked" });
    expect(shortTitle(line, TODAY)).toBe("연락한 기록 없음");
    expect(jobSentence(line, TODAY)).toBe("가나다식품에 전화하세요.");
    expect(jobSentence({ ...line, asks: [ask("명부", "4대보험 명부")] }, TODAY)).toBe("가나다식품에 전화해서 4대보험 명부를 부탁하세요.");
    expect(whyText(line, TODAY)).toBe("9월 1일(화)에 시작했는데 연락한 기록이 아직 한 번도 없어요.");
    expect([dueLabel(line, TODAY).text, jobChips(line).tag]).toEqual(["오늘 전화", null]);
  });

  it("전화를 안 받아 까닭이 바뀌어도 오래된 고객을 새 고객이라고 부르지 않는다", () => {
    for (const was of ["never_linked", undefined]) {
      const line = first("not_answered", { missedOn: "2026-12-23", ...(was && { was }) });
      expect(shortTitle(line, TODAY)).toBe("다시 전화하기");
      expect(words(line)).not.toMatch(/새 고객|첫 전화|처음/);
    }
    expect(words(first("never_linked", { startedOn: "2026-09-01" }))).not.toMatch(/새 고객|첫 전화|처음/);
  });
});

describe("날짜를 안 정한 약속이 여럿인 고객", () => {
  const promises = [
    { id: "p1", what: "견적 보내기", madeOn: "2026-12-10" },
    { id: "p2", what: "", madeOn: "2026-12-17" },
    { id: "p3", what: "서류 목록 보내기", madeOn: "2026-12-17" },
  ];
  const line = (list: typeof promises) => duty("a", { kind: "set_date", reason: "no_date", facts: { what: list[0].what, madeOn: list[0].madeOn }, promises: list });

  it("약속한 것을 모두 보이고, 한 번 정하면 함께 잡힌다고 말한다", () => {
    expect(whyText(line(promises), TODAY)).toBe(
      "약속이 3가지 있는데 정한 날짜가 없어요. 12월 10일(목) 「견적 보내기」, 12월 17일(목)에 한 약속, 12월 17일(목) 「서류 목록 보내기」. 날짜를 정하면 모두 그날로 잡혀요.",
    );
  });

  it("하나면 전과 같다", () => {
    expect(whyText(line(promises.slice(0, 1)), TODAY)).toBe("12월 10일(목)에 「견적 보내기」라고 했는데 정한 날짜가 없어요.");
  });
});

describe("오늘 할 일의 글", () => {
  it("28종 모두 제 글이 있다 — 새 종류가 생기면 실패한다", () => {
    expect([...TEXT_KINDS].sort()).toEqual(DUTY_KINDS.map((item) => item.kind).sort());
  });

  it("종류와 까닭마다 빈 글 · undefined · 「공고를 확인」 부류가 없다", () => {
    for (const kind of TEXT_KINDS)
      for (const reason of whyCodes(kind)) {
        const line = duty("a", { kind: kind as never, reason: reason as never });
        for (const text of [shortTitle(line, TODAY), jobSentence(line, TODAY), whyText(line, TODAY), dueLabel(line, TODAY).text]) {
          expect(text.trim(), `${kind}/${reason}`).not.toBe("");
          expect(text, `${kind}/${reason}`).not.toMatch(/undefined|null|NaN|원문|공고문?을? 확인/);
        }
      }
  });

  it("모르는 종류도 고객 이름과 함께 보인다", () => {
    const line = duty("a", { kind: "brand_new" as never });
    expect(shortTitle(line, TODAY)).toBe("할 일");
    expect(jobSentence(line, TODAY)).toContain(line.companyName);
    expect(jobWhy(line, TODAY)).toEqual([]);
  });

  it("늦은 일은 며칠 지났는지를 빨갛게 말한다", () => {
    const line = duty("a", { kind: "docs", reason: "materials_missing", dueOn: "2026-12-21", asks: [ask("명부", "4대보험 명부")] });
    expect(dueLabel(line, TODAY)).toEqual({ text: "3일 지남", late: true });
    expect(jobWhy(line, TODAY).at(-1)).toEqual({ text: "3일 지났어요.", tone: "bad" });
    expect(jobSentence(line, TODAY)).toMatch(/에 전화해서 4대보험 명부를 오늘 받으세요\.$/);
  });

  it("오늘 끝나는 마감은 빨갛게, 아직 남은 마감은 굵게 말한다", () => {
    const tones = (kind: string, reason: string, applyEnd: string) => {
      const why = jobWhy(duty("a", { kind: kind as never, reason: reason as never, applyEnd }), TODAY);
      return why.filter(({ text }) => text.includes("마감돼요")).map(({ text, tone }) => [text, tone]);
    };
    for (const [kind, reason] of [["apply", "apply_before_close"], ["guide", "guide_closing"], ["docs", "materials_closing"]]) {
      expect(tones(kind, reason, TODAY), kind).toEqual([["오늘 신청이 마감돼요.", "bad"]]);
      expect(tones(kind, reason, "2026-12-25"), kind).toEqual([["내일 신청이 마감돼요.", "strong"]]);
      expect(tones(kind, reason, "2026-12-23"), kind).toEqual([]);
    }
  });

  it("서류와 말로 물을 것을 나눠 말하고 받은 것은 뺀다", () => {
    const asks = [ask("명부", "4대보험 명부", true), ask("매출", "작년 매출 자료"), ask("직원 수", "")];
    const line = duty("a", { kind: "docs", reason: "materials_missing", dueOn: TODAY, asks });
    expect(pendingAsks(line)).toEqual({ docs: ["작년 매출 자료"], words: ["직원 수"] });
    expect(jobSentence(line, TODAY)).toMatch(/에서 작년 매출 자료를 받고 직원 수를 물어보세요\.$/);
  });

  it("금액은 받은 값이 있을 때만 말한다", () => {
    const line = duty("a", { kind: "invoice", reason: "not_claimed" });
    expect(jobSentence(line, TODAY)).toMatch(/에 성공보수 청구서를 보내세요\.$/);
    expect(jobSentence(line, TODAY, { grant: null, fee: 2_400_000 })).toMatch(/에 성공보수 240만 원 청구서를 보내세요\.$/);
    const partialLine = { ...line, kind: "paid", reason: "not_paid", facts: { claimedOn: null, partial: 1 } };
    expect(jobSentence(partialLine, TODAY, { grant: null, fee: 660_000, paid: 600_000 })).toContain("66만 원 가운데 60만 원만 들어왔습니다. 남은 6만 원을 확인하세요.");
    expect(whyText(partialLine, TODAY)).toContain("일부만 입금됐어요.");
    expect(wonText(1_234_567)).toBe("1,234,567원");
    expect([exactWon(3_000_000), exactWon(13_696_548), exactWon(0)]).toEqual(["3,000,000원", "13,696,548원", "0원"]);
  });

  it("인터뷰를 마친 날을 모르면 날 대신 채운 칸 수로 말한다", () => {
    const facts = { interviewedOn: null, filled: 41, total: 66 };
    expect(whyText(duty("a", { kind: "ai_feedback", reason: "interviewed", facts } as never), TODAY)).toBe("기업상태표 66칸 가운데 41칸이 채워져 있어요.");
  });

  it("AI 피드백이 준비됐을 때만 함께 정리했다고 말한다", () => {
    const say = (state: string) => whyText(duty("a", { kind: "merge_feedback", reason: "coach_answered", brief: { feedback: { ai: { state } } } } as never), TODAY);
    expect(say("ready")).toBe("강사 피드백이 도착했어요. AI 피드백과 함께 정리했어요.");
    expect(say("none")).toBe("강사 피드백이 도착했어요.");
  });

  it("같은 지원금에 받을 돈이 여럿이면 한 건씩 나온다고 말한다", () => {
    const say = (kind: string, count: number) => whyText(duty("a", { kind, dueOn: TODAY, facts: { count } } as never), TODAY);
    for (const kind of ["received", "invoice", "paid"]) expect(say(kind, 2)).toContain("확인할 돈이 2건 있어요. 이 건을 끝내면 다음 건이 나와요.");
    expect(say("invoice", 1)).not.toContain("건 있어요");
    expect(say("fill", 2)).not.toContain("확인할 돈이");
  });

  it("정책을 알리거나 답을 듣는 전화에는 신청 마감을 붙이고, 마감을 모르면 다른 날을 붙인다", () => {
    const days = (kind: string, applyEnd: string | null) => jobChips(duty("a", { kind: kind as never, applyEnd, facts: { foundOn: "2026-12-20", answeredOn: "2026-12-21" } })).days;
    for (const kind of ["guide", "first_guide", "answer"]) expect(days(kind, "2026-12-31")).toEqual(["신청 마감 12월 31일(목)"]);
    expect(days("guide", null)).toEqual(["찾은 날 12월 20일(일)"]);
    expect(days("answer", null)).toEqual(["지난 답 12월 21일(월)"]);
  });

  it("지원금이 붙은 일이면 종류를 가리지 않고 날짜 칩 다음에 그 이름을 붙인다", () => {
    const days = (kind: string, over = {}) => jobChips(duty("a", { kind: kind as never, policyTitle: "수출 지원금", ...over })).days;
    expect(days("apply", { applyEnd: "2026-12-31" })).toEqual(["신청 마감 12월 31일(목)", "수출 지원금"]);
    expect(days("review", { facts: { appliedOn: "2026-12-07" } })).toEqual(["신청한 날 12월 7일(월)", "수출 지원금"]);
    expect(days("invoice", { facts: { receivedOn: "2026-12-22" } })).toEqual(["지원금 들어온 날 12월 22일(화)", "수출 지원금"]);
    expect(days("docs")).toEqual(["수출 지원금"]);
    expect(days("docs", { policyTitle: null })).toEqual([]);
  });

  it("날짜와 시각을 쉬운 말로 적는다", () => {
    expect(longDayWeek("2026-12-28")).toBe("12월 28일(월)");
    expect([clockText("10:30"), clockText("13:00"), clockText("00:05"), clockText("12:00")]).toEqual(["오전 10시 30분", "오후 1시", "오전 12시 5분", "오후 12시"]);
    // 손으로 적은 때를 다른 시각으로 바꿔 말하지 않는다.
    expect([clockText("오후 2시"), clockText("오전")]).toEqual(["오후 2시", "오전"]);
    expect([clockText("14:00~15:00"), clockText("25:99"), clockText(" 9:05 ")]).toEqual(["14:00~15:00", "25:99", "오전 9시 5분"]);
  });
});
