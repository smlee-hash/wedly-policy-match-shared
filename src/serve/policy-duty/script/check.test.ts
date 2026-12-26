import { describe, expect, it } from "vitest";
import { readScriptBody, scriptProblems } from "./check";
import { good, key } from "./line.fixture";
import type { ScriptBody } from "./types";

const problems = (change: (body: ScriptBody) => void, over: Parameters<typeof key>[0] = {}): string[] => {
  const body = good();
  change(body);
  return scriptProblems(body, key(over));
};
/** 부탁 줄 끝에 한 마디를 덧붙인 답. */
const saying = (text: string, over: Parameters<typeof key>[0] = {}) => problems((body) => (body.call[2] += ` ${text}`), over);

describe("맞는 답", () => {
  it("걸리는 것이 없다", () => {
    expect(scriptProblems(good(), key())).toEqual([]);
  });

  it.each([
    "한 번 확인하겠습니다.",
    "한번 더 여쭙겠습니다.",
    "한 가지만 여쭙겠습니다.",
    "오늘 보내 드리겠습니다.",
    "받으실 수 있습니다.",
    "선정됐는지 여쭙니다.",
    "접수됐으면 알려 주시면 됩니다.",
    "입금됐는지 여쭙습니다.",
    "지금 잠시 통화 괜찮으실까요?",
    "궁금한 분은 말씀해 주시면 됩니다.",
    "신청할 일정을 여쭙겠습니다.",
    "국민내일배움카드 안내입니다.",
    "만일 어려우시면 말씀 부탁드립니다.",
    "이것만 원하시면 말씀 부탁드립니다.",
  ])("%s 는 된다", (text) => {
    expect(saying(text)).toEqual([]);
  });

  it("고객이 되묻는 말은 편한 말투여도 된다", () => {
    expect(problems((body) => (body.asks[0]!.q = "뭘 해야 해요?"))).toEqual([]);
  });
});

describe("틀린 답", () => {
  it.each([
    ["digit", "마감이 3일 남았습니다."],
    ["digit", "서류 ３장입니다."],
    ["digit", "Ⅱ 유형입니다."],
    ["counted", "세 가지 서류입니다."],
    ["counted", "일억 원까지 됩니다."],
    ["counted", "백만 원을 받습니다."],
    ["counted", "두 장만 있으면 됩니다."],
    ["relative-date", "내일 연락드리겠습니다."],
    ["relative-date", "다음 주에 뵙겠습니다."],
    ["relative-date", "금요일까지입니다."],
    ["relative-date", "며칠 안에 됩니다."],
    ["unknown-slot", "{{전화번호}}로 연락드리겠습니다."],
    ["brace", "{상호} 대표님."],
    ["brace", "[상호] 대표님."],
    ["brace", "{{상호} 대표님."],
    ["promise", "선정은 보장됩니다."],
    ["promise", "반드시 받게 해 드립니다."],
    ["promise", "백 퍼센트 됩니다."],
    ["ahead", "저희가 신청했습니다."],
    ["ahead", "접수되었습니다."],
    ["ahead", "이미 선정되셨습니다."],
    ["commit", "수수료는 환불해 드립니다."],
    ["commit", "저희가 책임지겠습니다."],
    ["inside", "판정 결과를 말씀드립니다."],
    ["inside", "AI 로 살펴봤습니다."],
    ["inside", "이번 할 일은 서류입니다."],
    ["inside", "필요한 서류를 문자로 보내 드리겠습니다."],
    ["tone", "꼭 보내주세요."],
    ["tone", "편하게 알려 주세요, 기다립니다."],
    ["tone", "확인하세요."],
    ["tone", "금방 끝나요."],
    ["tone", "괜찮으시죠?"],
    ["tone", "감사합니다!!"],
    ["tone", "감사합니다 😊"],
    ["contact", "010-1234-5678 로 주시면 됩니다."],
    ["contact", "help@example.com 로 주시면 됩니다."],
    ["contact", "https://example.com 에 있습니다."],
  ])("%s: %s", (code, text) => {
    expect(saying(text)).toContain(code);
  });

  it("약속한 일은 전화 말에만 쓴다", () => {
    expect(saying("{{약속한 일}}을 말씀드립니다.")).toEqual([]);
    expect(problems((body) => (body.sms += " {{약속한 일}}"))).toEqual(["call-only"]);
    expect(problems((body) => (body.missed += " {{약속한 일}}"))).toEqual(["call-only"]);
    expect(problems((body) => (body.asks[0]!.a += " {{약속한 일}}"))).toEqual(["call-only"]);
  });

  it("빈 줄과 줄 수", () => {
    expect(problems((body) => (body.call[3] = ""))).toContain("shape");
    expect(problems((body) => body.call.pop())).toContain("shape");
    expect(problems((body) => body.call.push("감사합니다."))).toContain("shape");
    expect(problems((body) => body.asks.pop())).toContain("shape");
    expect(problems((body) => (body.sms = ""))).toContain("shape");
  });

  it("상한은 자리표시를 이름 길이로 센다", () => {
    const chunk = (fill: number) => problems((body) => (body.call[3] = `${"가".repeat(fill)}{{담당자}}`));
    expect(chunk(157)).toEqual([]);
    expect(chunk(158)).toEqual(["long"]);
    expect(problems((body) => (body.asks[0]!.q = "가".repeat(61)))).toEqual(["long"]);
    expect(problems((body) => (body.asks[0]!.a = "가".repeat(161)))).toEqual(["long"]);
    expect(problems((body) => (body.sms += "가".repeat(421)))).toEqual(["long"]);
    expect(problems((body) => (body.missed += "가".repeat(160)))).toEqual(["long"]);
  });

  it("꼭 써야 할 자리표시", () => {
    expect(problems((body) => (body.sms = body.sms.replace("{{받을 서류}}", "서류")))).toEqual(["missing"]);
    expect(problems((body) => (body.call[2] = "보내 주실 수 있을까요?"))).toEqual(["missing"]);
    expect(problems((body) => (body.call[1] = "필요한 자료 때문에 연락드렸습니다."))).toEqual(["missing"]);
    const noOwner = (body: ScriptBody) => {
      body.call[0] = "안녕하세요, {{상호}} 대표님 맞으실까요?";
      body.sms = "{{상호}} 대표님, 자료를 알려 드립니다.\n{{받을 서류}}";
    };
    expect(problems(noOwner)).toEqual(["missing"]);
    expect(problems((body) => (body.sms = "{{상호}} 대표님, 자료를 알려 드립니다.\n{{받을 서류}}"))).toEqual([]);
  });

  it("계산에 쓴 비율과 금액은 보낼 글에 적는다", () => {
    const over = { kind: "invoice", reason: "x", slots: "담당자,상호,성공보수 비율,입금된 금액" };
    const calc = (sms: string) => problems((body) => Object.assign(body, { call: ["{{담당자}}입니다.", "가", "나", "다"], sms }), over);
    expect(calc("{{입금된 금액}}의 {{성공보수 비율}}로 계산했습니다.")).toEqual([]);
    expect(calc("{{입금된 금액}}으로 계산했습니다.")).toEqual(["missing"]);
  });

  it.each([
    ["first_contact", "접수됐습니다.", true],
    ["next_chance", "지급됐습니다.", true],
    ["review", "신청했습니다.", false],
    ["review", "선정되었습니다.", true],
    ["contract", "선정되었습니다.", false],
    ["contract", "지급됐습니다.", true],
    ["received", "자금이 들어왔습니다.", true],
    ["received", "자금이 입금됐습니다.", true],
    ["received", "자금이 들어왔는지 여쭙니다.", false],
    ["invoice", "청구서를 보내 드렸습니다.", true],
    ["invoice", "청구서를 보내 드리겠습니다.", false],
    ["paid", "잘 받았습니다.", true],
    ["paid", "입금이 확인되었습니다.", true],
    ["paid", "청구서를 받으셨는지 여쭙니다.", false],
  ])("%s 에서 「%s」가 앞선 단정인가: %s", (kind, text, ahead) => {
    expect(saying(text, { kind, reason: "x" }).includes("ahead")).toBe(ahead);
  });
});

describe("미루는 답", () => {
  const answered = (...answers: string[]) => problems((body) => answers.forEach((a, i) => (body.asks[i]!.a = a)));

  it("한 벌에 하나까지는 된다", () => {
    expect(answered("더 필요한 서류가 있는지 확인한 뒤 연락드리겠습니다.")).toEqual([]);
  });

  it.each([
    ["확인한 뒤", "접수 방법을 확인한 뒤 연락드리겠습니다.", "필요한 서류를 확인한 후 안내해 드리겠습니다."],
    ["다른 말투", "접수 방법을 확인하고 알려 드리겠습니다.", "마감일이 맞는지 확인되는 대로 말씀드리겠습니다."],
    ["하겠습니다", "접수 방법을 확인한 뒤 연락하겠습니다.", "필요한 서류를 확인한 다음 안내하겠습니다."],
    ["알아보고", "접수 방법을 알아보고 연락드리겠습니다.", "필요한 서류를 확인해서 알려 드릴게요."],
  ])("둘이면 걸린다 — %s", (_, first, second) => {
    expect(answered(first, second)).toContain("defer");
  });

  it.each([
    "확인한 뒤 바로 연락드리겠습니다.",
    "네, 확인 후 연락드리겠습니다.",
    "그 부분은 제가 다시 확인한 뒤 연락드리겠습니다.",
    "자세한 내역은 확인한 뒤 안내해 드리겠습니다.",
    "좋은 질문입니다. 정확히 확인해 보고 말씀드리겠습니다.",
  ])("무엇을 확인하는지 없으면 하나여도 걸린다: %s", (text) => {
    expect(answered(text)).toEqual(["defer"]);
  });

  it("받은 서류를 살피고 연락하는 것은 다음 순서라 세지 않는다", () => {
    expect(
      answered(
        "서류를 보내 주시면 확인한 뒤 신청할 수 있는지 알려 드리겠습니다.",
        "서류를 받으면 확인하고 연락드리겠습니다.",
        "편하신 때를 말씀해 주시면 그때 다시 연락드리겠습니다.",
      ),
    ).toEqual([]);
  });
});

describe("모양 읽기", () => {
  it("앞뒤 빈칸을 정리해 네 칸만 돌려준다", () => {
    const raw = { ...good(), sms: "  글입니다.  ", extra: 1 };
    const read = readScriptBody(raw)!;
    expect(read.sms).toBe("글입니다.");
    expect(Object.keys(read).sort()).toEqual(["asks", "call", "missed", "sms"]);
  });

  it.each([
    null,
    "글",
    [],
    {},
    { ...good(), sms: undefined },
    { ...good(), call: "한 줄" },
    { ...good(), call: [1, 2, 3, 4] },
    { ...good(), asks: [null] },
    { ...good(), asks: [{ q: "물음" }] },
  ])("모양이 다르면 null: %j", (raw) => {
    expect(readScriptBody(raw)).toBeNull();
  });
});
