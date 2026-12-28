import { describe, expect, it } from "vitest";
import type { NeedAnswer, NeedDoc, PolicyAt } from "../../../serve/policy-duty/today-types";
import { guidePolicy } from "./from-work";
import type { GuidePathRead } from "./guide-read";
import { filledAt, guidePathOf, wordsPolicy } from "./path-of";
import { readiness } from "./verdict";

const answer = (key: string, over: Partial<NeedAnswer> = {}): NeedAnswer => ({ key, name: `답 ${key}`, ask: "목록의 묻는 말", more: null, why: "목록의 까닭", good: null, bad: null, ...over });

const doc = (key: string, over: Partial<NeedDoc> = {}): NeedDoc => ({ key, name: `서류 ${key}`, got: false, source: null, how: [], look: [], tell: null, why: null, workdays: null, ...over });

const policyAt = (over: Partial<PolicyAt> = {}): PolicyAt => ({
  customerKey: "c1", bucketKey: "p1", name: "청년 지원금", pays: "grant", amount: "최대 720만 원", closeOn: "2026-12-30", answers: [answer("a1")], docs: [doc("d1"), doc("d2", { got: true })], owedOn: null,
  resultOn: null, reviewText: null, payText: null, fee: null, attempt: 1, step: "lacks", ended: null, conds: 2, papers: 2, dutyId: null, prep: null, notFit: null, allRead: true, closeNote: null, promiseText: null,
  ...over,
});

const readOf = (over: Partial<GuidePathRead> = {}): GuidePathRead => ({
  sources: [{ key: "s1", kind: "공고", name: "공고문", short: null, by: null, no: null, day: null, read: null, unread: null, unreadFiles: null, url: null, checkedOn: null }],
  rules: [{ id: "a1", q: "수출했나요?", plain: null, plainByAi: false, cite: null, state: "ask", value: null, valueFrom: null }],
  facts: { spend: null, money: "720만 원", field: null, resultDay: null, promiseWithin: null, promiseDay: null, workMonths: null, spendTime: null, cashTime: null, cashDay: null, paid: null, feeRate: null, fee: null, screens: {} },
  answers: [answer("a1", { ask: "지난해 수출 금액이 얼마인가요?", more: "달러로 답해 주세요.", why: "금액이 정해집니다" })],
  docs: [doc("d1", { source: "홈택스", how: ["로그인", "내려받기"], look: ["발급일"], why: "신청서에 붙입니다" }), doc("d2", { got: true })],
  marks: {},
  ...over,
});

const pathOf = (read: GuidePathRead = readOf(), at: PolicyAt = policyAt()) => guidePathOf(guidePolicy(at, "가나다식품"), at, read);

describe("목록이 조건을 모르는 정책", () => {
  const unknown = (over: Partial<PolicyAt> = {}) => policyAt({ step: "rules", conds: null, papers: null, answers: [], docs: [], allRead: false, ...over });

  it("path-72 path-35 길잡이로 읽은 조건 · 서류로 수와 모자란 것을 채운다", () => {
    const at = filledAt(unknown(), readOf({ allRead: true }));
    const line = guidePolicy(at, "가나다식품");
    expect([line.total, line.lacks.map((x) => x.id), line.allRead]).toEqual([3, ["a1", "d1"], true]);
    expect(readiness(line)).toEqual({ done: 1, total: 3 });
    expect(wordsPolicy(at, readOf()).docs.map((d) => [d.key, d.source])).toEqual([["d1", "홈택스"], ["d2", null]]);
  });

  it("path-53 공고를 다 읽었는지 알려 주지 않으면 다 읽었다고 하지 않는다", () => {
    expect(filledAt(unknown(), readOf()).allRead).toBe(false);
    expect(guidePolicy(filledAt(unknown(), readOf({ rules: [], answers: [], docs: [] })), "가나다식품").total).toBe(0);
  });

  it("path-72 목록이 하나라도 아는 건과 이미 신청한 건은 목록 값 그대로다", () => {
    for (const at of [policyAt(), unknown({ conds: 2 }), unknown({ papers: 1 }), unknown({ answers: [answer("a1")] }), unknown({ docs: [doc("d1")] }), unknown({ step: "wait" })]) expect(filledAt(at, readOf({ allRead: true }))).toBe(at);
  });
});

describe("길잡이 값", () => {
  it("path-72 모자란 것의 차례와 수는 목록 값 그대로라 정책 줄과 같은 준비 수가 나온다", () => {
    const at = policyAt();
    const line = guidePolicy(at, "가나다식품");
    const path = pathOf(readOf({ answers: [answer("zz"), answer("a1")], docs: [] }), at);
    expect(path.policy.lacks.map((x) => x.id)).toEqual(line.lacks.map((x) => x.id));
    expect(path.policy.lacks.map((x) => x.id)).toEqual(["a1", "d1"]);
    expect(readiness(path.policy)).toEqual(readiness(line));
  });

  it("path-72 같은 열쇠의 묻는 말 · 까닭 · 받는 법 · 볼 글자만 채우고 이름은 목록 값이다", () => {
    const [ask, paper] = pathOf().policy.lacks;
    expect(ask).toEqual({ kind: "ask", id: "a1", short: "답 a1", name: "답 a1", why: "금액이 정해집니다", ask: { q: "지난해 수출 금액이 얼마인가요?", more: "달러로 답해 주세요.", good: "답 들음", bad: null } });
    expect(paper).toEqual({ kind: "paper", id: "d1", short: "서류 d1", name: "서류 d1", why: "신청서에 붙입니다", paper: { from: "홈택스", how: ["로그인", "내려받기"], look: ["발급일"] } });
  });

  it("path-72 따로 읽은 것에 없거나 비어 있으면 목록 값을 쓴다", () => {
    const at = policyAt({ docs: [doc("d1", { source: "은행", how: ["창구"], look: ["도장"], why: "목록 서류 까닭" })] });
    const listed = guidePolicy(at, "가나다식품").lacks;
    expect(pathOf(readOf({ answers: [], docs: [] }), at).policy.lacks).toEqual(listed);
    expect(pathOf(readOf({ answers: [answer("a1", { why: null })], docs: [doc("d1")] }), at).policy.lacks).toEqual(listed);
  });

  it("path-72 들어갈 값은 목록의 이름 · 마감 · 돈의 종류와 읽은 서류 이름이다", () => {
    const path = pathOf();
    expect(path.facts).toEqual({ ...readOf().facts, customerName: "가나다식품", close: "2026-12-30", group: "spend", papers: ["서류 d1", "서류 d2"], allRead: true, docsWorkdays: null });
    expect(path.sources).toEqual(readOf().sources);
    expect(path.rules).toEqual(readOf().rules);
  });

  it("path-53 조건이 하나도 없는 공고는 판정과 같이 다 읽었다고 하지 않는다", () => {
    const none = policyAt({ answers: [], docs: [], conds: 0, papers: 0 });
    expect(pathOf(readOf(), none).facts.allRead).toBe(false);
    expect(pathOf(readOf(), policyAt({ allRead: false })).facts.allRead).toBe(false);
    expect(pathOf().facts.allRead).toBe(true);
  });

  it("path-54 서류 받는 날 수는 서류 목록에서 센 값만 쓰고, 기본 날수로 어림한 값은 쓰지 않는다", () => {
    const prep = { startOn: "2026-12-26", docsWorkdays: 2, reviewWorkdays: 1, guessed: false, late: false };
    expect(pathOf(readOf(), policyAt({ prep })).facts.docsWorkdays).toBe(2);
    expect(pathOf(readOf(), policyAt({ prep: { ...prep, guessed: true } })).facts.docsWorkdays).toBeNull();
  });

  it("path-72 융자와 채용은 돈의 종류를 그대로 쓰고 지원금만 「쓰는 돈」이다", () => {
    for (const [pays, group] of [["loan", "loan"], ["hire", "hire"], ["grant", "spend"]] as const) {
      expect(pathOf(readOf(), policyAt({ pays })).facts.group).toBe(group);
    }
  });
});

describe("길잡이가 읽은 말", () => {
  it("path-72 답의 두 갈래 글은 목록에서 오고, 읽은 것이 있으면 그것이 먼저다", () => {
    const at = policyAt({ answers: [answer("a1", { good: "목록의 맞는 답", bad: "목록의 안 되는 답" })] });
    const asked = (read: GuidePathRead) => pathOf(read, at).policy.lacks[0];
    expect(asked(readOf())).toMatchObject({ ask: { good: "목록의 맞는 답", bad: "목록의 안 되는 답" } });
    expect(asked(readOf({ answers: [answer("a1", { good: "없다고 함", bad: "받았다고 함" })] }))).toMatchObject({ ask: { good: "없다고 함", bad: "받았다고 함" } });
  });

  it("path-35 부탁 말의 재료는 차례와 받음 표시는 목록 값, 묻는 말과 받는 법은 읽은 값이고 읽은 것에 없으면 뺀다", () => {
    const at = policyAt({ answers: [answer("a1"), answer("a2")], docs: [doc("d2"), doc("d1"), doc("d3"), doc("d4", { got: true })] });
    const read = readOf({
      answers: [answer("a1", { ask: "읽은 묻는 말", more: "덧붙인 말" })],
      docs: [doc("d1", { got: true, source: "홈택스", how: ["로그인"], tell: "홈택스에서 받아요" }), doc("d2", { source: "은행" }), doc("d4")],
    });
    const made = wordsPolicy(at, read);
    expect(made.answers.map((one) => [one.key, one.ask, one.more])).toEqual([["a1", "읽은 묻는 말", "덧붙인 말"]]);
    expect(made.docs.map((one) => [one.key, one.got, one.source, one.tell])).toEqual([
      ["d2", false, "은행", null],
      ["d1", false, "홈택스", "홈택스에서 받아요"],
      ["d4", true, null, null],
    ]);
  });

  it("path-37 담당자가 적은 결과 발표일이 있으면 부탁 말도 그 날을 쓰고, 없으면 목록 값이다", () => {
    const at = policyAt({ resultOn: "2027-01-20" });
    const noted = readOf({ facts: { ...readOf().facts, resultDay: "2027-01-25" } });
    expect(wordsPolicy(at, noted).resultOn).toBe("2027-01-25");
    expect(wordsPolicy(at, readOf()).resultOn).toBe("2027-01-20");
  });

  it("path-61 단계 그림의 결과 발표일은 부탁 말과 같은 날이고, 둘 다 모르면 비어 있다", () => {
    const at = policyAt({ resultOn: "2027-01-20" });
    const noted = readOf({ facts: { ...readOf().facts, resultDay: "2027-01-25" } });
    expect([pathOf(noted, at), pathOf(readOf(), at), pathOf()].map((path) => path.facts.resultDay)).toEqual(["2027-01-25", "2027-01-20", null]);
  });
});
