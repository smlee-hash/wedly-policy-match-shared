import { describe, expect, it } from "vitest";
import { sayText } from "./duty-say";
import { duty } from "./work.fixture";

const ask = (doc: string, got = false) => ({ factKey: doc, label: doc, doc, ask: "", policyCount: 2, got });

describe("고객에게 보낼 글", () => {
  it("자료 부탁은 아직 못 받은 것만 번호를 붙여 적는다", () => {
    const text = sayText(duty("d1", { kind: "docs", contact: "docs", ownerName: "김담당", asks: [ask("4대 보험 가입자 명부"), ask("사업자등록증", true), ask("재무제표")] }));
    expect(text).toBe(
      "안녕하세요, 대표님. WEDLY 김담당입니다.\n신청 준비에 아래 자료가 필요합니다.\n1. 4대 보험 가입자 명부\n2. 재무제표\n사진으로 찍어 보내 주셔도 됩니다. 언제쯤 보내 주실 수 있을까요?",
    );
  });
  it("서류가 없는 자료는 물어볼 말을 적고 빈 줄을 만들지 않는다", () => {
    const say = (over: object) => sayText(duty("d1", { kind: "docs", contact: "docs", asks: [{ ...ask("공장 등록"), doc: "", ...over }] }));
    expect(say({ ask: "공장을 등록했나요?" })).toContain("\n1. 공장을 등록했나요?\n");
    expect(say({ ask: "" })).toContain("\n1. 공장 등록\n");
  });
  it("한 서류로 여러 가지를 확인해도 한 번만 부탁한다", () => {
    const text = sayText(duty("d1", { kind: "docs", contact: "docs", asks: [ask("재무제표"), { ...ask("재무제표"), factKey: "sales" }] }))!;
    expect(text.match(/재무제표/g)).toHaveLength(1);
  });
  it("승인 문서를 다시 부탁하는 글은 아직 내지 않는다", () => {
    expect(sayText(duty("d1", { kind: "proof", contact: "docs", asks: [ask("승인 문서")] }))).toBeNull();
  });
  it("다 받았거나 전화로 할 일이면 글이 없다", () => {
    expect(sayText(duty("d1", { kind: "docs", contact: "docs", asks: [ask("재무제표", true)] }))).toBeNull();
    expect(sayText(duty("d1", { contact: "phone" }))).toBeNull();
    expect(sayText(duty("d1", { contact: null }))).toBeNull();
  });
  it("청구 글에는 금액이 없고, 담당이 없으면 「담당자」라고 적는다", () => {
    const text = sayText(duty("d1", { kind: "invoice", contact: "talk", ownerName: null, facts: { count: 1 } }))!;
    expect(text).toContain("WEDLY 담당자입니다.");
    expect(text).toContain("성공보수 청구서");
    expect(text).not.toMatch(/\d+\s*(만\s*)?원/);
  });
  it("안부 글은 달라진 것을 묻는다", () => expect(sayText(duty("d1", { kind: "check_in", contact: "talk" }))).toContain("그동안 회사에 달라진 것이 있는지"));
});
