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
    "이번 전화는 서류 때문에 드린 것이 아닙니다.",
    "서류가 없으시면 말씀 부탁드립니다.",
    "모든 서류를 한꺼번에 보내지 않으셔도 됩니다.",
    "달라진 것이 없으면 없다고만 말씀해 주시면 됩니다.",
    "신청하지 않으셔도 괜찮습니다.",
    "정해진 마감일은 없지만 예산이 다 쓰이면 일찍 끝날 수 있습니다.",
    "이 주소로 보내 주시면 됩니다.",
    "이 일 안내를 도와드리겠습니다.",
    "이 건으로 연락드렸습니다.",
    "사장이 바뀌셨으면 말씀 부탁드립니다.",
    "구분이 필요합니다.",
    "이월 금액을 여쭙니다.",
    "이만 줄이겠습니다.",
    "연말정산 안내입니다.",
    "서류를 받으면 살펴보고 안내드리겠습니다.",
    "신청하셨는지 여쭙습니다.",
    "신청하셨다면 말씀 부탁드립니다.",
    "접수가 완료되면 말씀 부탁드립니다.",
    "접수가 완료되어야 다음 안내를 드릴 수 있습니다.",
    "신청을 마치셨으면 말씀 부탁드립니다.",
    "신청하실 뜻이 있으신지 여쭙습니다.",
    "자금이 들어왔는지 여쭙습니다.",
    "입금된 줄만 보이면 됩니다.",
    "어려운 점이 없으셨는지 여쭙습니다.",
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
    ["counted", "삼 개월이 걸립니다."],
    ["counted", "삼 프로입니다."],
    ["counted", "오 퍼센트입니다."],
    ["counted", "이십오 퍼센트입니다."],
    ["counted", "이 주 정도 걸립니다."],
    ["counted", "삼 년 동안 갚습니다."],
    ["counted", "십오 일이 걸립니다."],
    ["counted", "십이 개월입니다."],
    ["counted", "일억까지 됩니다."],
    ["counted", "삼억 한도입니다."],
    ["counted", "두 달이 걸립니다."],
    ["counted", "한 달 안에 됩니다."],
    ["counted", "삼월 말에 나옵니다."],
    ["relative-date", "이틀이면 됩니다."],
    ["relative-date", "하루 만에 됩니다."],
    ["relative-date", "며칠 뒤에 연락드리겠습니다."],
    ["relative-date", "차주에 연락드리겠습니다."],
    ["relative-date", "월말에 나옵니다."],
    ["promise", "대표님은 선정되실 것입니다."],
    ["promise", "꼭 선정됩니다."],
    ["commit", "떨어지면 비용을 돌려드립니다."],
    ["ahead", "저희가 접수했습니다."],
    ["ahead", "대표님께서 접수하셨습니다."],
    ["ahead", "신청이 완료되었습니다."],
    ["ahead", "접수를 마쳤습니다."],
    ["ahead", "신청해 드렸습니다."],
    ["ahead", "접수가 완료되어 연락드렸습니다."],
    ["ahead", "대표님께서 신청하셨으니 다음 안내를 드립니다."],
    ["ahead", "접수를 마쳤고 서류를 살펴보고 있습니다."],
    ["ahead", "신청을 끝냈기에 연락드렸습니다."],
    ["ahead", "선정을 축하드립니다."],
    ["ahead", "합격하셨습니다."],
    ["contact", "hometax.go.kr 에서 받으시면 됩니다."],
    ["contact", "example.com/apply 에서 받으시면 됩니다."],
    ["inside", "문자 보내 드리겠습니다."],
    ["inside", "문자 남겨 드리겠습니다."],
    ["inside", "SMS 로 보내 드리겠습니다."],
    ["no-docs", "지금 준비하실 서류는 없습니다."],
    ["no-docs", "통화 전에 준비하실 것은 없습니다."],
    ["no-docs", "필요한 서류는 모두 잘 받았습니다."],
    ["no-docs", "서류는 필요하지 않습니다."],
    ["no-docs", "따로 챙기실 서류는 없으십니다."],
    ["no-docs", "지금 준비할 것은 없습니다."],
    ["no-docs", "더 보내 주실 것은 없습니다."],
    ["guarantee", "선정되시면 다음 차례는 약정입니다."],
    ["guarantee", "보증서를 받으시면 됩니다."],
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

describe("신청할지 답을 받는 글", () => {
  const closing = { kind: "guide", reason: "x", slots: "담당자,상호,신청 마감일,지원금 이름" };
  const open = { ...closing, slots: "담당자,상호,지원금 이름" };
  const turn = { ...closing, reason: "turn", slots: "담당자,상호" };
  const rushes = ["지금 바로 정하지 않으셔도 됩니다.", "신청할 날은 회사 일정에 맞춰 정하시면 됩니다.", "천천히 생각해 보시면 됩니다.", "편하실 때 답 주시면 됩니다.", "정해진 마감일이 없습니다.", "마감일이 따로 정해져 있지 않습니다.", "상시 접수하는 정책입니다.", "상시로 접수합니다.", "상시 모집하는 정책입니다.", "마감 기한이 따로 없습니다."];

  it.each(rushes)("「%s」는 마감일이 없어도 예산이 다 쓰이면 끝나므로 틀렸다", (text) => {
    expect(saying(text, closing)).toContain("no-rush");
    expect(saying(text, turn)).toContain("no-rush");
    expect(saying(text, open)).toContain("no-rush");
  });

  it("일찍 끝날 수 있다고 함께 말하면 괜찮다", () => {
    expect(saying("정해진 마감일은 없지만 예산이 다 쓰이면 일찍 끝날 수 있습니다.", open)).not.toContain("no-rush");
  });

  it("신청이 끝난 뒤의 서류는 천천히 챙겨도 된다", () => {
    expect(saying("천천히 챙기셔도 됩니다.", { kind: "proof", reason: "x", slots: "담당자,받을 서류,상호" })).not.toContain("no-rush");
  });

  it("고객이 되묻는 말에 있는 것은 괜찮다", () => {
    expect(problems((body) => (body.asks[0]!.q = "지금 바로 정하지 않으셔도 되나요?"), closing)).not.toContain("no-rush");
  });
});

describe("일마다 다른 규칙", () => {
  it.each([
    ["contract", "x"],
    ["received", "guaranteed_waiting"],
  ])("%s.%s 는 보증서를 말해도 된다", (kind, reason) => {
    expect(saying("보증서를 받으시면 말씀 부탁드립니다.", { kind, reason })).not.toContain("guarantee");
  });

  it.each([
    ["invoice", "청구서를 발송했습니다."],
    ["invoice", "청구서 보내 드렸습니다."],
    ["invoice", "성공보수 입금이 확인되었습니다."],
    ["paid", "입금 확인했습니다."],
    ["paid", "입금이 완료되었습니다."],
    ["contract", "자금이 들어왔습니다."],
    ["contract", "통장에 자금이 들어온 것을 축하드립니다."],
    ["received", "자금이 들어왔으니 다음 안내를 드립니다."],
    ["received", "입금된 것을 축하드립니다."],
    ["received", "입금이 완료되어 연락드렸습니다."],
    ["review", "자금이 들어왔습니다."],
    ["link", "접수했습니다."],
  ])("%s — 아직 일어나지 않은 일을 끝났다고 하지 않는다: %s", (kind, text) => {
    expect(saying(text, { kind })).toContain("ahead");
  });

  it.each([
    ["received", "선정된 자금이 통장에 들어왔는지 여쭙습니다."],
    ["received", "입금된 것이 보이는 화면이면 됩니다."],
    ["received", "입금되셨으면 말씀 부탁드립니다."],
    ["contract", "자금이 들어오면 말씀 부탁드립니다."],
    ["invoice", "자금이 들어온 것을 축하드립니다."],
  ])("%s — 묻거나 조건을 다는 말은 된다: %s", (kind, text) => {
    expect(saying(text, { kind })).not.toContain("ahead");
  });

  it("종류 이름이 코드에 있는 낱말과 같아도 멈추지 않는다", () => {
    expect(saying("감사합니다.", { kind: "constructor" })).not.toContain("ahead");
  });
});

describe("아주 긴 글", () => {
  it.each(["서류 ", "확인하고 ", "일이삼", "a.", "("])("「%s」가 오만 자 이어져도 금방 끝난다", (piece) => {
    const long = piece.repeat(Math.ceil(50_000 / piece.length));
    const from = performance.now();
    expect(problems((body) => (body.call[1] = long))).toContain("long");
    expect(problems((body) => (body.asks[0]!.a = long))).toContain("long");
    expect(performance.now() - from).toBeLessThan(500);
  });
});
