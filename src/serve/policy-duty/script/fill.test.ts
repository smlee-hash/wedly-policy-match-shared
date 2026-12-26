import { describe, expect, it } from "vitest";
import { fillScript } from "./fill";
import { good, values } from "./line.fixture";
import type { ScriptBody } from "./types";

const body = (text: string): ScriptBody => ({ call: [text], asks: [], sms: text, missed: "남깁니다." });
const filled = (text: string, value: string) => fillScript(body(text), values({ 상호: value }))?.sms;

describe("조사 맞추기", () => {
  it.each([
    ["가나상사", "을", "를"],
    ["가나상사", "는", "는"],
    ["가나상사", "이", "가"],
    ["가나상사", "과", "와"],
    ["청년 창업 자금", "를", "을"],
    ["청년 창업 자금", "가", "이"],
    ["청년 창업 자금", "로", "으로"],
    ["서울", "으로", "로"],
    ["서울", "로", "로"],
    ["서울", "를", "을"],
    ["1", "으로", "로"],
    ["2", "을", "를"],
    ["3", "를", "을"],
    ["10", "가", "이"],
    ["100", "가", "이"],
    ["1,000", "로", "으로"],
    ["L", "는", "은"],
    ["A", "은", "는"],
    ["M", "와", "과"],
    ["12월 23일(수)", "가", "이"],
    ["12월 29일(화)", "는", "은"],
    ["나라상사(주)", "을", "를"],
    ["(주)", "를", "를"],
    ["12월 24일(목)", "를", "을"],
    ["지원(L)", "이", "이"],
    ["(L)", "가", "이"],
  ])("%s + %s → %s", (value, given, expected) => {
    expect(filled(`{{상호}}${given} 확인`, value)).toBe(`${value}${expected} 확인`);
  });

  it.each([
    ["{{상호}}이라고 합니다", "가나상사", "가나상사라고 합니다"],
    ["{{상호}}라는 곳", "서울", "서울이라는 곳"],
    ["{{상호}}이며 곳", "가나상사", "가나상사며 곳"],
    ["{{상호}}고 합니다", "서울", "서울이고 합니다"],
    ["{{상호}}로부터", "서울", "서울로부터"],
    ["{{상호}} 이용", "자금", "자금 이용"],
    ["{{상호}}은행", "가나상사", "가나상사은행"],
    ["{{상호}}가게", "자금", "자금가게"],
    ["{{상호}}입니다", "자금", "자금입니다"],
    ["「{{상호}}」를", "자금", "「자금」을"],
  ])("%s (%s) → %s", (text, value, expected) => {
    expect(filled(text, value)).toBe(expected);
  });
});

describe("채우기", () => {
  it("이름이 「자금」으로 끝나면 바로 뒤의 「자금」을 겹쳐 말하지 않는다", () => {
    const said = (title: string) =>
      fillScript({ ...good(), call: ["{{지원금 이름}} 자금이 들어온 것을 축하드립니다."], asks: [], sms: "가", missed: "나" }, values({ "지원금 이름": title }))?.call[0];
    expect(said("긴급경영안정자금")).toBe("긴급경영안정자금이 들어온 것을 축하드립니다.");
    expect(said("창업 지원사업")).toBe("창업 지원사업 자금이 들어온 것을 축하드립니다.");
  });

  it("전화 말은 call 값, 글은 text 값을 쓴다", () => {
    const made = fillScript(good(), new Map([...values({ 상호: "가나상사", 담당자: "김담당", "지원금 이름": "창업 자금" }), ["받을 서류", { call: "초본", text: "- 초본" }]]));
    expect(made?.call[2]).toBe("초본을 보내 주실 수 있을까요?");
    expect(made?.sms).toContain("\n\n- 초본\n\n");
    expect(made?.missed).toContain("김담당입니다.");
  });

  it("값 안의 자리표시는 다시 풀지 않는다", () => {
    const made = fillScript(body("{{상호}} 확인"), values({ 상호: "{{담당자}}", 담당자: "김담당" }));
    expect(made?.sms).toBe("{{담당자}} 확인");
  });

  it("값이 없는 자리표시가 남거나 중괄호가 깨졌으면 null", () => {
    expect(fillScript(body("{{상호}}"), values({}))).toBeNull();
    expect(fillScript(body("{{상호}"), values({ 상호: "가" }))).toBeNull();
    expect(fillScript(body("상호}}"), values({ 상호: "가" }))).toBeNull();
  });

  it("채운 뒤 상한을 넘으면 null", () => {
    const long = (over: Partial<ScriptBody>) => fillScript({ ...body("글"), ...over }, values({ 상호: "가".repeat(100) }));
    const around = (limit: number) => ["{{상호}}" + "나".repeat(limit - 100), "{{상호}}" + "나".repeat(limit - 99)];
    for (const [field, limit] of [["call", 260], ["a", 260], ["sms", 900], ["missed", 220]] as const) {
      const [ok, over] = around(limit);
      const wrap = (text: string): Partial<ScriptBody> =>
        field === "call" ? { call: [text] } : field === "a" ? { asks: [{ q: "물음", a: text }] } : { [field]: text };
      const filled = long(wrap(ok!))!;
      const got = field === "call" ? filled.call[0] : field === "a" ? filled.asks[0]!.a : filled[field];
      expect(got).toHaveLength(limit);
      expect(long(wrap(over!))).toBeNull();
    }
  });
});
