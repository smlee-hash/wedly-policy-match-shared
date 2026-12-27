import { describe, expect, it } from "vitest";
import { hasWon, oldWonLeft, swapWon, tellOf, type TellOf } from "./today-tell";

const of = (over: Partial<TellOf> = {}): TellOf => ({ me: "홍길동", company: "가나다식품", policy: "새싹 자금", won: 18_000_000, ...over });

describe("알리는 글", () => {
  it("전화로 할 말은 늘 네 줄이고, 글에는 누가 보냈는지가 있다", () => {
    for (const kind of ["won", "lost", "apply"] as const) {
      const { call, sms } = tellOf(kind, of());
      expect(call.map((row) => row.label)).toEqual(["첫인사", "용건", "부탁", "마무리"]);
      expect(sms).toContain("안녕하세요, 가나다식품 대표님. WEDLY 컨설턴트 홍길동입니다.");
    }
  });

  it("상호가 비면 빈칸 없이 대표님께 바로 말한다", () => {
    const { call, sms } = tellOf("won", of({ company: "" }));
    expect(sms).toContain("안녕하세요, 대표님. WEDLY");
    expect(call[1].text).toMatch(/^새싹 자금 1,800만 원에 선정되었습니다\./);
  });

  it("뽑힌 금액을 알면 적고, 모르면 금액도 입금 이야기도 하지 않는다", () => {
    expect(tellOf("won", of()).sms).toContain("가나다식품이 새싹 자금 1,800만 원에 선정되었습니다.");
    const { sms, call } = tellOf("won", of({ won: null }));
    const all = [sms, ...call.map((row) => row.text)].join(" ");
    expect(all).toContain("새싹 자금에 선정되었습니다.");
    expect(all).not.toMatch(/원에|지원금이 들어오는/);
  });

  it("떨어진 글에는 언제 연락하겠다고 약속하지 않는다", () => {
    const { sms } = tellOf("lost", of());
    expect(sms).toContain("새싹 자금은 이번에 선정되지 않았습니다.");
    expect(sms).not.toMatch(/\d+월|\d+일|내일|오늘/);
  });

  it("정책 이름이나 내 이름을 모르면 빈칸을 남기지 않는다", () => {
    const { sms } = tellOf("apply", of({ me: " ", policy: null }));
    expect(sms).toContain("WEDLY입니다.");
    expect(sms).toContain("신청하신 지원금 신청을 마쳤습니다.");
    expect(sms).not.toMatch(/null|undefined| {2}/);
  });
});

describe("글 속 금액", () => {
  it("바꾼 금액만 바꾸고, 그 숫자가 든 다른 금액은 그대로 둔다", () => {
    const text = "1,800만 원 가운데 800만 원, 그리고 11,800만 원입니다. 1,800만 원.";
    expect(swapWon(text, 18_000_000, 20_000_000)).toBe("2,000만 원 가운데 800만 원, 그리고 11,800만 원입니다. 2,000만 원.");
    expect(swapWon(text, 8_000_000, 9_000_000)).toBe("1,800만 원 가운데 900만 원, 그리고 11,800만 원입니다. 1,800만 원.");
    expect(swapWon(text, null, 20_000_000)).toBe(text);
    expect(hasWon(text, 18_000_000)).toBe(true);
    expect(hasWon("11,800만 원", 18_000_000)).toBe(false);
  });

  it("옛 금액이 남았는지 안다", () => {
    expect(oldWonLeft("2,000만 원", 18_000_000, 20_000_000)).toBe(false);
    expect(oldWonLeft("천팔백만 원", 18_000_000, 20_000_000)).toBe(true);
    expect(oldWonLeft("1,800만 원", 18_000_000, null)).toBe(true);
    expect(oldWonLeft("뽑히셨습니다", 18_000_000, null)).toBe(false);
    expect(oldWonLeft("뽑히셨습니다", null, 20_000_000)).toBe(false);
  });

  it("서버의 원 단위 표기(1,800,000원)도 치환·감지하고, 금액이 바뀌면 어긋난 계산 근거 줄을 지운다", () => {
    const serverSms =
      "안녕하세요, 대표님.\n\n계약한 성공보수는 1,800,000원입니다.\n통장에 들어온 자금 18,000,000원의 10%로 계산한 금액입니다.\n\n감사합니다.";
    const swapped = swapWon(serverSms, 1_800_000, 1_500_000);
    expect(swapped).toContain("계약한 성공보수는 1,500,000원입니다.");
    expect(swapped).not.toContain("1,800,000원");
    expect(swapped).not.toContain("18,000,000원의 10%로 계산한 금액입니다.");
    expect(oldWonLeft(swapped, 1_800_000, 1_500_000)).toBe(false);
    expect(oldWonLeft(serverSms, 1_800_000, null)).toBe(true);
    expect(hasWon(serverSms, 1_800_000)).toBe(true);
    expect(hasWon("통장에 들어온 자금 18,000,000원", 1_800_000)).toBe(false);
    expect(swapWon("지원금 1억 원과 180만원입니다.", 1_800_000, 1_500_000)).toBe("지원금 1억 원과 150만 원입니다.");
    // AI 가 계산 근거 문장을 다르게 쓴 글에서 금액을 바꾸면 모순된 근거가 남아 있음을 감지한다.
    const aiSms = "입금된 18,000,000원의 10% 기준 1,800,000원입니다.";
    const aiSwapped = swapWon(aiSms, 1_800_000, 1_500_000);
    expect(aiSwapped).toBe("입금된 18,000,000원의 10% 기준 1,500,000원입니다.");
    expect(oldWonLeft(aiSwapped, 1_800_000, 1_500_000)).toBe(true);
  });
});
