import { describe, expect, it } from "vitest";
import { hasScript, materialHash, materialOf, scriptKeyOf } from "./key";
import { ask, key, line } from "./line.fixture";
import { slotValuesOf } from "./slots";

const BRIEF = {
  title: "2027년 청년 창업 자금 3차 모집",
  purpose: "창업 7년 이내 기업의 자금 부담을 덜어 줍니다",
  benefit: "최대 1억 원 융자",
  target: "만 39세 이하 대표",
};

describe("글이 있는 일", () => {
  it("할 말이 없는 일은 글을 만들지 않는다", () => {
    expect(hasScript("first_contact", "never_linked")).toBe(true);
    expect(hasScript("proof", "proof_redo")).toBe(true);
    for (const kind of ["owner", "deal", "plan", "look_back", "call_note", "모르는 종류"]) expect(hasScript(kind, "x")).toBe(false);
    expect(hasScript("proof", "proof_amount")).toBe(false);
  });
});

describe("저장 열쇠", () => {
  const make = (over: Parameters<typeof line>[0]) => {
    const made = line(over);
    return scriptKeyOf(made, slotValuesOf(made, null));
  };

  it("자리표시 이름을 정렬해 적고 정책이 없으면 빈 글자다", () => {
    const made = make({ asks: [ask("초본", "초본")] });
    expect(made).toEqual({ bucketKey: "", kind: "docs", reason: "materials_missing", slots: "담당자,받을 서류,상호", again: false });
  });

  it("답을 기다리는 일에 이미 부탁한 날이 있으면 다시 부탁이다", () => {
    const facts = { askedOn: "2026-12-21" };
    expect(make({ facts }).again).toBe(true);
    expect(make({ kind: "paid", reason: "not_paid", facts }).again).toBe(true);
    expect(make({ kind: "first_contact", reason: "never_linked", facts }).again).toBe(false);
    expect(make({ facts: { askedOn: null } }).again).toBe(false);
  });
});

describe("AI 에 보낼 재료", () => {
  it("말할 것이 없는 일은 재료가 없다", () => {
    expect(materialOf(key({ kind: "owner", reason: "no_owner" }), BRIEF)).toBeNull();
  });

  it("도움말과 가려진 공고 요약, 자리표시 뜻을 담는다", () => {
    const made = materialOf(key(), BRIEF)!;
    expect(made).toMatchObject({ kind: "docs", reason: "materials_missing", again: false });
    expect(made.say.length).toBeGreaterThan(0);
    expect(made.get.length).toBeGreaterThan(0);
    expect(made.policy?.title).toBe("○○○○년 청년 창업 자금 ○차 모집");
    expect(made.policy?.about).not.toMatch(/\p{N}/u);
    expect(made.policy?.about).toContain("○억 원 융자");
    expect(made.slots.map((slot) => slot.name)).toEqual(["담당자", "받을 서류", "상호", "약속한 일", "지원금 이름"]);
    expect(made.slots.filter((slot) => slot.callOnly).map((slot) => slot.name)).toEqual(["약속한 일"]);
    expect(made.mustUse).toEqual(["담당자", "받을 서류", "지원금 이름"]);
  });

  it("첫 인사를 하라는 재료는 새로 맡은 고객에게만 준다", () => {
    const factsFor = (reason: string) => materialOf(key({ kind: "first_contact", reason, slots: "담당자,상호" }), null)!.facts.join(" ");
    expect(factsFor("newly_assigned")).toContain("이번 전화는 인사드리고 회사에 필요한 것을 듣는 전화다.");
    for (const reason of ["never_linked", "not_answered"]) {
      expect(factsFor(reason), reason).toContain("이번 전화는 회사에 필요한 것을 듣는 전화다.");
      expect(factsFor(reason), reason).not.toContain("인사드리고");
    }
  });

  it("꼭 써야 하는 것은 있는 자리표시만이다", () => {
    expect(materialOf(key({ slots: "담당자,상호" }), null)).toMatchObject({ mustUse: ["담당자"], policy: null });
  });

  it("긴 요약은 600자에서 자른다", () => {
    const made = materialOf(key(), { ...BRIEF, purpose: "가".repeat(900) })!;
    expect([...made.policy!.about]).toHaveLength(600);
  });

  it("고객의 값은 열쇠에도 재료에도 없다", () => {
    const made = line({
      kind: "docs",
      reason: "call_docs",
      companyName: "다라마테크",
      ownerName: "홍길동",
      bucketKey: "b9",
      policyTitle: "비밀 지원 사업",
      applyEnd: "2027-02-03",
      facts: {
        what: "010-9999-8888 사장님 입원 뒤 연락",
        dueTime: "15:30",
        stuckWhy: "대표 입원",
        askedOn: "2026-12-21",
        calledOn: "2026-12-11",
      },
      asks: [ask("법인 인감증명서", "법인 인감증명서")],
    });
    const scriptKey = scriptKeyOf(made, slotValuesOf(made, 7_777_000));
    const json = JSON.stringify([scriptKey, materialOf(scriptKey, BRIEF)]);
    const secrets = [
      "다라마테크",
      "홍길동",
      "010-9999-8888",
      "입원",
      "인감증명서",
      "15:30",
      "2027-02-03",
      "2월 3일",
      "12월 11일",
      "12월 21일",
      "7,777",
      "7777",
      "비밀 지원 사업",
    ];
    for (const secret of secrets) expect(json).not.toContain(secret);
  });

  it("지문은 32자이고 재료가 다르면 달라진다", () => {
    const hash = (over: Parameters<typeof key>[0], brief = BRIEF) => materialHash(materialOf(key(over), brief)!);
    expect(hash({})).toMatch(/^[0-9a-f]{32}$/);
    expect(hash({})).toBe(hash({}));
    expect(new Set([hash({}), hash({ again: true }), hash({}, { ...BRIEF, benefit: "다른 지원" })]).size).toBe(3);
  });
});
