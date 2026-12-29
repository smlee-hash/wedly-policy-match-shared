import { describe, expect, it } from "vitest";
import { docSourceOf } from "./doc-source";
import { ask, line } from "./line.fixture";
import { SCRIPT_SLOTS, slotValuesOf, type ScriptLine, type SlotName } from "./slots";

const of = (over: Partial<ScriptLine> = {}, fee: number | null = null) => slotValuesOf(line(over), fee);
const call = (name: SlotName, over: Partial<ScriptLine> = {}, fee: number | null = null) => of(over, fee).get(name)?.call;

describe("늘 있는 값", () => {
  it("상호·담당자는 늘 있고 담당자 이름이 비면 「담당자」다", () => {
    expect(call("상호")).toBe("가나상사");
    expect(call("담당자")).toBe("김담당");
    expect(call("담당자", { ownerName: null })).toBe("담당자");
    expect(call("담당자", { ownerName: "  " })).toBe("담당자");
    expect(call("상호", { companyName: "" })).toBe("고객사");
  });

  it("값 속의 중괄호와 줄바꿈은 지운다", () => {
    expect(call("상호", { companyName: "{{성공보수 금액}}\n상사" })).toBe("성공보수 금액 상사");
  });

  it("설명은 모든 자리표시에 있고 「약속한 일」만 전화 말 전용이다", () => {
    const names = Object.keys(SCRIPT_SLOTS) as SlotName[];
    expect(names).toHaveLength(18);
    expect(names.every((name) => SCRIPT_SLOTS[name].mean.length > 0)).toBe(true);
    expect(names.filter((name) => SCRIPT_SLOTS[name].callOnly)).toEqual(["약속한 일"]);
  });
});

describe("지원금 이름", () => {
  const named = (policyTitle: string | null, bucketKey: string | null = "b1") => call("지원금 이름", { bucketKey, policyTitle });

  it("정책이 없는 일에는 주지 않는다", () => {
    expect(named("청년 창업 자금", null)).toBeUndefined();
  });

  it("이름이 비었거나 60자를 넘으면 두루 부르는 말을 쓴다", () => {
    expect(named("청년 창업 자금")).toBe("청년 창업 자금");
    expect(named(null)).toBe("안내드린 지원사업");
    expect(named("가".repeat(60))).toBe("가".repeat(60));
    expect(named("가".repeat(61))).toBe("안내드린 지원사업");
  });
});

describe("날짜", () => {
  it("월·일·요일로 적는다", () => {
    expect(call("신청 마감일", { applyEnd: "2026-12-23" })).toBe("12월 23일(수)");
    expect(call("신청 마감일", { facts: { closesOn: "2027-01-04" } })).toBe("1월 4일(월)");
    expect(call("신청 마감일", { applyEnd: "곧", facts: { closesOn: "2027-01-04" } })).toBe("1월 4일(월)");
    expect(call("신청 마감일")).toBeUndefined();
  });

  it.each([
    ["약속한 날", "madeOn"],
    ["신청한 날", "appliedOn"],
    ["선정된 날", "selectedOn"],
    ["보증서 받은 날", "guaranteedOn"],
    ["입금된 날", "receivedOn"],
  ] as const)("%s 은 facts.%s 다", (name, fact) => {
    expect(call(name, { facts: { [fact]: "2026-12-21" } })).toBe("12월 21일(월)");
    expect(call(name, { facts: { [fact]: null } })).toBeUndefined();
  });

  it("보증서를 받은 날은 입금된 날이 아니다", () => {
    expect(call("입금된 날", { facts: { guaranteedOn: "2026-12-21" } })).toBeUndefined();
  });

  it("청구한 날은 성공보수 입금 확인에서만 준다", () => {
    const facts = { claimedOn: "2026-12-21" };
    expect(call("청구한 날", { kind: "paid", facts })).toBe("12월 21일(월)");
    expect(call("청구한 날", { kind: "invoice", facts })).toBeUndefined();
  });
});

describe("지난 연락일", () => {
  const day = (kind: string, facts: Record<string, string>, reason = "x") => call("지난 연락일", { kind, reason, facts });

  it("남아 있는 연락 날 가운데 먼저 맞는 것을 쓴다", () => {
    expect(day("check_in", { lastOn: "2026-12-14" })).toBe("12월 14일(월)");
    expect(day("guide", { missedOn: "2026-12-15", answeredOn: "2026-12-14" })).toBe("12월 15일(화)");
  });

  it("답을 기다리는 일은 이미 부탁한 날을 쓴다", () => {
    expect(day("review", { askedOn: "2026-12-21" })).toBe("12월 21일(월)");
    expect(day("review", { askedOn: "2026-12-21", missedOn: "2026-12-14" })).toBe("12월 14일(월)");
    expect(day("docs", { askedOn: "2026-12-21", calledOn: "2026-12-14" }, "call_docs")).toBe("12월 21일(월)");
    expect(day("docs", { calledOn: "2026-12-14" }, "call_docs")).toBe("12월 14일(월)");
    expect(day("basics", { askedOn: "2026-12-21", calledOn: "2026-12-14" }, "call_docs")).toBe("12월 21일(월)");
    expect(day("first_contact", { askedOn: "2026-12-21" })).toBeUndefined();
  });
});

describe("성공보수 금액", () => {
  const fee = (kind: string, amount: number | null) => call("성공보수 금액", { kind }, amount);

  it("청구와 입금 확인에서만, 받은 값만 쓴다", () => {
    expect(fee("paid", 1_234_000)).toBe("1,234,000원");
    expect(fee("invoice", 500)).toBe("500원");
    expect(fee("review", 1_234_000)).toBeUndefined();
    expect(fee("paid", null)).toBeUndefined();
    expect(fee("invoice", null)).toBeUndefined();
  });

  it.each([0, -1, 1.5, 1_000_000_000_000, Number.NaN, Number.POSITIVE_INFINITY])("%s 은 주지 않는다", (amount) => {
    expect(fee("paid", amount)).toBeUndefined();
  });

  it("1조 바로 아래는 준다", () => {
    expect(fee("paid", 999_999_999_999)).toBe("999,999,999,999원");
  });
});

describe("약속", () => {
  const what = (text: string) => call("약속한 일", { kind: "promise", facts: { what: text } });

  it("약속한 일과 시각을 그대로 준다", () => {
    expect(what("서류 목록 보내기")).toBe("서류 목록 보내기");
    expect(call("약속한 시각", { facts: { dueTime: "14:00" } })).toBe("14:00");
    expect(call("약속한 시각", { facts: { dueTime: "" } })).toBeUndefined();
  });

  it.each([
    "가".repeat(81),
    "010-1234-5678 로 전화",
    "계좌 12345678 확인",
    "전화 010 1234 5678",
    "a@b.co 로 보내기",
  ])("개인 값이 섞였을 수 있으면 주지 않는다: %s", (text) => {
    expect(what(text)).toBeUndefined();
  });

  it("막힌 까닭은 어디에도 넣지 않는다", () => {
    const facts = { stuckWhy: "대표 입원", stuckOn: "2026-12-21" };
    const all = [...of({ kind: "guide", reason: "stuck", facts }, 100).values()].flatMap((v) => [v.call, v.text]);
    expect(all.join(" ")).not.toContain("입원");
  });
});

describe("받을 서류", () => {
  const docs = (names: string[], over: Partial<ScriptLine> = {}) => of({ asks: names.map((name) => ask(name, name)), ...over }).get("받을 서류");

  it("아직 안 받은 것만, 겹치면 한 번, 서류 이름이 없으면 항목 이름", () => {
    const value = of({ asks: [ask("가", "초본"), ask("나", "초본"), ask("다", "등본", true), ask("체납 여부")] }).get("받을 서류");
    expect(value?.call).toBe("초본, 체납 여부");
    expect(value?.text).toBe("- 초본\n- 체납 여부");
  });

  it("전화 말은 공통 서류 수인 일곱 개까지 이름을 모두 부른다", () => {
    const names = [..."가나다라마바사아자"];
    expect(docs(names.slice(0, 7))?.call).toBe("가, 나, 다, 라, 마, 바, 사");
    expect(docs(names)?.call).toBe("가, 나, 다, 라, 마, 바, 사 외 2가지");
  });

  it("글에는 떼는 곳을 아는 것만 다음 줄에 적는다", () => {
    expect(docs(["지방세 납세증명서", "사업 계획서"])?.text).toBe("- 지방세 납세증명서\n  받는 곳: 위택스 누리집\n- 사업 계획서");
  });

  it("글에는 몇 가지든 이름을 모두 적는다", () => {
    const names = Array.from({ length: 12 }, (_, i) => `서류${"가나다라마바사아자차카타"[i]}`);
    const text = docs(names)?.text ?? "";
    expect(text.split("\n")).toEqual(names.map((name) => `- ${name}`));
  });

  it("서류를 받는 종류에서만 준다", () => {
    expect(docs(["초본"], { kind: "first_contact", reason: "never_linked" })).toBeUndefined();
    expect(docs(["초본"], { kind: "basics" })?.call).toBe("초본");
    expect(docs(["초본"], { kind: "apply", reason: "apply_before_close" })?.call).toBe("초본");
    expect(docs(["초본"], { kind: "apply", reason: "apply_closed" })).toBeUndefined();
    expect(docs(["초본"], { kind: "proof", reason: "proof_redo" })?.call).toBe("초본");
    expect(docs(["초본"], { kind: "check_in", reason: "silent" })).toBeUndefined();
  });

  it("줄에 적힌 것이 없으면 도움말의 서류를 쓰고, 다 받았으면 주지 않는다", () => {
    expect(of({ kind: "received", reason: "selected_waiting" }).get("받을 서류")?.call).toBe("입금이 찍힌 통장 화면이나 거래 내역");
    expect(of({ kind: "contract", reason: "selected_waiting" }).get("받을 서류")?.call).toBe("약정서나 보증서");
    expect(of({ asks: [ask("가", "초본", true)] }).get("받을 서류")).toBeUndefined();
    expect(of().get("받을 서류")).toBeUndefined();
  });

  it("신청 전에는 접수 화면을, 안부 전화에서는 자료를 부탁하지 않는다", () => {
    expect(of({ kind: "apply", reason: "apply_before_close" }).get("받을 서류")).toBeUndefined();
    expect(of({ kind: "check_in", reason: "long_time" }).get("받을 서류")).toBeUndefined();
  });
});

describe("서류 받는 곳", () => {
  const places = (names: string[], over: Partial<ScriptLine> = {}) =>
    call("서류 받는 곳", { asks: names.map((name) => ask(name, name)), ...over });

  it("모든 서류를 한곳에서 떼면 곳 이름만 준다", () => {
    expect(places(["지방세 납세증명서"])).toBe("위택스 누리집");
    expect(places(["국세 납세증명서", "표준재무제표증명"])).toBe("국세청 홈택스 누리집");
  });

  it("여러 곳이거나 모르는 서류가 섞이면 어느 서류의 곳인지 적는다", () => {
    expect(places(["지방세 납세증명서", "재무제표"])).toBe("위택스 누리집(지방세 납세증명서), 거래하시는 세무사무소(재무제표)");
    expect(places(["지방세 납세증명서", "사업 계획서"])).toBe("위택스 누리집(지방세 납세증명서)");
  });

  it("아는 곳이 없거나, 서류를 받지 않는 일이거나, 너무 길면 주지 않는다", () => {
    expect(places(["사업 계획서"])).toBeUndefined();
    expect(places([])).toBeUndefined();
    expect(places(["재무제표"], { kind: "guide", reason: "turn" })).toBeUndefined();
    expect(places(["지방세", "재무제표", "주민등록"].map((name) => `${name} ${"가".repeat(30)}`))).toBeUndefined();
  });
});

describe("성공보수 셈", () => {
  const shown = (fee: number | null, grant: number | null, rate: number | null, kind = "invoice") => {
    const values = slotValuesOf(line({ kind, reason: "x" }), fee, { grant, rate });
    return [values.get("입금된 금액")?.text, values.get("성공보수 비율")?.text];
  };
  const NONE = [undefined, undefined];

  it("원 단위까지 같을 때만 금액과 비율을 함께 준다", () => {
    expect(shown(2_400_000, 24_000_000, 10)).toEqual(["24,000,000원", "10%"]);
    expect(shown(2_400_001, 24_000_000, 10)).toEqual(NONE);
    expect(shown(2_399_999, 24_000_000, 10)).toEqual(NONE);
  });

  it("소수 비율도 어긋나지 않게 센다", () => {
    expect(shown(7_700_000, 100_000_000, 7.7)).toEqual(["100,000,000원", "7.7%"]);
    expect(shown(330_000, 10_000_000, 3.3)).toEqual(["10,000,000원", "3.3%"]);
    expect(shown(33_333, 100_001, 33.333)).toEqual(NONE);
  });

  it("하나라도 없거나 바르지 않으면 주지 않는다", () => {
    expect(shown(2_400_000, 24_000_000, null)).toEqual(NONE);
    expect(shown(2_400_000, null, 10)).toEqual(NONE);
    expect(shown(null, 24_000_000, 10)).toEqual(NONE);
    for (const rate of [0, -10, 101, Number.NaN, Number.POSITIVE_INFINITY]) expect(shown(2_400_000, 24_000_000, rate)).toEqual(NONE);
    expect(shown(2_400_000, 24_000_000.5, 10)).toEqual(NONE);
  });

  it("청구하는 일에서만 준다", () => {
    expect(shown(2_400_000, 24_000_000, 10, "paid")).toEqual(NONE);
    expect(shown(2_400_000, 24_000_000, 10, "review")).toEqual(NONE);
  });
});

describe("떼는 곳", () => {
  it.each([
    ["지방세 납세증명서", "위택스 누리집"],
    ["4대 보험 가입자 명부", "4대사회보험 정보연계센터 누리집"],
    ["4대사회보험 완납증명", "4대사회보험 정보연계센터 누리집"],
    ["중소기업 확인서", "중소기업현황정보시스템 누리집"],
    ["소상공인확인서", "중소기업현황정보시스템 누리집"],
    ["법인 등기부등본", "인터넷등기소 누리집"],
    ["등기사항전부증명서", "인터넷등기소 누리집"],
    ["고용보험 가입 확인", "고용·산재보험 토탈서비스 누리집"],
    ["주민등록등본", "정부24 누리집"],
    ["부가가치세 과세표준증명", "국세청 홈택스 누리집"],
    ["표준재무제표증명", "국세청 홈택스 누리집"],
    ["재무제표", "거래하시는 세무사무소"],
  ])("%s → %s", (name, place) => {
    expect(docSourceOf(name)).toBe(place);
  });

  it("모르는 서류는 곳을 적지 않는다", () => {
    expect(docSourceOf("사업 계획서")).toBeNull();
    expect(docSourceOf("사업자등록증")).toBeNull();
  });
});

describe("정책과 이어지지 않은 성과", () => {
  const over = { bucketKey: null, policyTitle: null, facts: { policy: "성장 자금" } };
  const policy = (kind: string) => slotValuesOf(line({ ...over, kind }), null).get("지원금 이름")?.text;

  it.each(["review", "contract", "received", "invoice"])("%s 는 성과에 적힌 이름을 쓴다", (kind) => {
    expect(policy(kind)).toBe("성장 자금");
  });

  it.each(["review", "contract", "received", "invoice"])("%s 에 이름이 비어 있어도 무엇에 관한 연락인지 말한다", (kind) => {
    const nameless = (facts: ScriptLine["facts"]) => slotValuesOf(line({ ...over, kind, facts }), null).get("지원금 이름")?.text;
    expect(nameless({ policy: "" })).toBe("지원사업");
    expect(nameless({})).toBe("지원사업");
  });

  it.each(["basics", "docs", "paid"])("%s 에는 다른 정책의 이름일 수 있어 주지 않는다", (kind) => {
    expect(policy(kind)).toBeUndefined();
  });
});

describe("입금 확인의 성공보수 비율", () => {
  const rate = (value: number | null) =>
    slotValuesOf(line({ kind: "received" }), null, { grant: null, rate: value }).get("성공보수 비율")?.call;

  it("계약한 비율을 알면 입금된 금액이 없어도 준다", () => {
    expect(rate(10)).toBe("10%");
    expect(rate(7.7)).toBe("7.7%");
  });

  it.each([null, 0, -1, 101, 3.33333333])("%s 은 주지 않는다", (value) => {
    expect(rate(value)).toBeUndefined();
  });
});

describe("떼는 곳을 함부로 정하지 않는다", () => {
  it.each(["주민등록증", "국세·지방세 완납증명서", "국세 및 지방세 납세증명서"])("%s 는 곳을 적지 않는다", (name) => {
    expect(docSourceOf(name)).toBeNull();
  });

  it("이름 속의 괄호와 띄어쓰기는 상관없다", () => {
    expect(docSourceOf("납세증명서(국세)")).toBe("국세청 홈택스 누리집");
    expect(docSourceOf("납세증명서 ( 국세 )")).toBe("국세청 홈택스 누리집");
    expect(docSourceOf("납세증명서")).toBeNull();
  });
});
