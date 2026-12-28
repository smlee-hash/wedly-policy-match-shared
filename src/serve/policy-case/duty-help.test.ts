import { describe, expect, it } from "vitest";
import { DUTY_HELP, DUTY_HELP_KINDS, dutyHelpOf, dutyHelpRows, dutyMessage, type DutyHelp } from "./duty-help";

const kinds: [string, DutyHelp][] = Object.entries(DUTY_HELP);
// 까닭에 따라 바뀌는 글도 같은 규칙으로 본다.
const entries: [string, DutyHelp][] = kinds.flatMap(([kind, help]): [string, DutyHelp][] => [
  [kind, help],
  ...Object.keys(help.byReason ?? {}).map((reason): [string, DutyHelp] => [`${kind}/${reason}`, dutyHelpOf(kind, reason)!]),
]);
const sentences = entries.flatMap(([kind, help]) =>
  [help.say, help.get].filter((text): text is string => text !== null).map((text): [string, string] => [kind, text]),
);
const ask = (doc: string, over: object = {}) => ({ label: `${doc} 이름`, doc, ask: `${doc} 있나요?`, got: false, ...over });
const line = (kind: string, over: object = {}) => ({ kind, reason: "", ownerName: "김담당", asks: [ask("재무제표")], ...over });

describe("할 일 종류마다 무엇을 말하고 무엇을 받나", () => {
  it("할 일 규칙이 만드는 종류 스물여덟을 모두 담는다", () => {
    expect([...DUTY_HELP_KINDS].sort()).toEqual(
      [
        "owner", "first_contact", "basics", "first_guide",
        "interview", "ai_feedback", "coach_feedback", "merge_feedback",
        "apply", "answer", "guide",
        "promise", "set_date", "check_in",
        "review", "contract", "received", "invoice", "paid",
        "docs", "fill", "deal", "plan", "link", "proof", "look_back", "call_note", "next_chance",
      ].sort(),
    );
  });

  it.each(entries)("%s — 받을 것(할 것)은 비지 않는다", (_kind, help) => {
    expect(help.get.trim()).not.toBe("");
    if (help.say !== null) expect(help.say.trim()).not.toBe("");
  });

  it.each(sentences)("%s — 공고나 원문을 읽으라고 시키지 않는다: %s", (_kind, text) => {
    expect(text).not.toMatch(/공고|원문|공고문|홈페이지에서|직접 확인/);
  });

  it.each(sentences)("%s — 금액·비율을 적지 않는다: %s", (_kind, text) => {
    expect(text).not.toMatch(/\d|만 ?원|억|퍼센트|%/);
  });

  it.each(sentences)("%s — 한 줄에 들어가는 길이다: %s", (_kind, text) => {
    expect(text.length).toBeLessThanOrEqual(56);
    expect(text).not.toContain("\n");
  });

  it("고객에게 말할 것이 없는 일은 「할 것」 한 줄만 낸다", () => {
    expect(dutyHelpRows("owner").map((row) => row.label)).toEqual(["할 것"]);
    expect(dutyHelpRows("guide").map((row) => row.label)).toEqual(["말할 것", "받을 것"]);
  });

  it("모르는 종류는 빈 도움말이 아니라 null 이다", () => {
    expect(dutyHelpOf("brand-new-kind")).toBeNull();
    expect(dutyHelpOf("toString")).toBeNull();
    expect(dutyHelpRows("constructor")).toEqual([]);
  });

  it("접수가 끝난 정책에는 마감일을 알리라고 하지 않고 신청을 마쳤는지 묻게 한다", () => {
    expect(dutyHelpOf("apply", "apply_before_close")!.say).toContain("마감일");
    expect(dutyHelpOf("apply", "apply_closed")!.say).toContain("신청을 마쳤는지");
    for (const reason of ["apply_closed", "apply_open_ended"]) expect(dutyHelpOf("apply", reason)!.say).not.toContain("마감일");
  });

  it("승인 문서의 금액만 다르면 고객에게 말할 것이 없다", () => {
    expect(dutyHelpRows("proof", "proof_redo").map((row) => row.label)).toEqual(["말할 것", "받을 것"]);
    expect(dutyHelpRows("proof", "proof_amount").map((row) => row.label)).toEqual(["할 것"]);
  });

  it("담당은 있는데 계정이나 확인 담당이 없으면 그것을 정하게 한다", () => {
    expect(dutyHelpOf("owner", "no_account")!.get).toContain("계정");
    expect(dutyHelpOf("owner", "no_reviewer")!.get).toContain("확인할 담당");
  });

  it("모르는 까닭은 그 종류의 기본 글을 낸다", () => {
    for (const reason of ["brand-new-reason", "toString", undefined]) {
      expect(dutyHelpOf("proof", reason)).toBe(DUTY_HELP.proof);
    }
  });
});

describe("고객에게 보낼 글", () => {
  const docsText = [
    "안녕하세요, 대표님. WEDLY 김담당입니다.",
    "신청 준비에 아래 자료가 필요합니다.",
    "1. 사업자등록증",
    "2. 공장 등록을 했나요?",
    "3. 대출",
    "사진으로 찍어 보내 주셔도 됩니다. 언제쯤 보내 주실 수 있을까요?",
  ].join("\n");

  // 승인된 시안의 글이다. 한 글자도 바꾸지 않는다.
  it.each(["basics", "docs", "apply"])("%s — 아직 못 받은 자료만 번호를 붙여 부탁한다", (kind) => {
    const asks = [
      ask("재무제표", { got: true }),
      ask("사업자등록증"),
      ask("", { ask: "공장 등록을 했나요?" }),
      ask("", { label: "대출", ask: "" }),
    ];
    expect(dutyMessage(line(kind, { asks }))).toBe(docsText);
  });

  it("한 서류로 여러 가지를 확인해도 고객에게는 한 번만 부탁한다", () => {
    const asks = [ask("사업자등록증", { label: "소재지" }), ask("재무제표"), ask("사업자등록증", { label: "업종" })];
    const items = dutyMessage(line("basics", { asks }))!.split("\n").filter((text) => /^\d/.test(text));
    expect(items).toEqual(["1. 사업자등록증", "2. 재무제표"]);
  });

  it("청구와 안부 글은 승인된 시안과 글자까지 같다", () => {
    expect(dutyMessage(line("invoice", { asks: [] }))).toBe(
      "안녕하세요, 대표님. WEDLY 김담당입니다.\n자금이 잘 들어온 것을 축하드립니다.\n약속드린 성공보수 청구서를 보내 드리려고 합니다. 받으실 이메일과 담당자 이름을 알려 주시겠어요?",
    );
    expect(dutyMessage(line("check_in", { asks: [] }))).toBe(
      "안녕하세요, 대표님. WEDLY 김담당입니다.\n그동안 회사에 달라진 것이 있는지 여쭙니다.\n매출, 직원, 대출, 주소 가운데 바뀐 것이 있으면 알려 주세요. 새로 받을 수 있는 지원을 찾아 드리겠습니다.",
    );
  });

  it("승인 문서를 다시 받을 때는 신청 준비라고 하지 않고 어떤 문서인지 적는다", () => {
    const text = dutyMessage(line("proof", { reason: "proof_redo", asks: [] }))!;
    expect(text).toContain("1. 회사 이름이 적힌 승인 문서");
    expect(text).not.toContain("신청 준비");
  });

  it("부탁할 것이 없으면 글을 만들지 않는다", () => {
    expect(dutyMessage(line("docs", { asks: [ask("재무제표", { got: true })] }))).toBeNull();
    expect(dutyMessage(line("docs", { asks: [] }))).toBeNull();
    expect(dutyMessage(line("apply", { reason: "apply_closed" }))).toBeNull();
    expect(dutyMessage(line("proof", { reason: "proof_amount", asks: [] }))).toBeNull();
    for (const kind of ["guide", "owner", "review", "brand-new-kind", "toString"]) expect(dutyMessage(line(kind))).toBeNull();
  });

  it.each([null, "", "  "])("담당 이름이 없으면(%j) 「담당자」라고 적는다", (ownerName) => {
    expect(dutyMessage(line("invoice", { ownerName }))).toMatch(/^안녕하세요, 대표님\. WEDLY 담당자입니다\./);
  });

  it.each(kinds.filter(([, help]) => help.message))("%s — 보낼 글에 금액과 공고 이야기가 없다", (kind, help) => {
    const text = [...help.message!.open, ...help.message!.close].join("\n");
    expect(text, kind).not.toMatch(/\d|만 ?원|억|퍼센트|%|공고|원문/);
  });
});

describe("받을 것", () => {
  const materials = entries.flatMap(([kind, help]) => (help.materials ?? []).map((row) => ({ kind, ...row })));

  it("회사 사정이 바뀌는 네 가지는 조건 판정이 쓰는 열쇠로 적는다", () => {
    expect(DUTY_HELP.check_in.materials.map((row) => row.factKey)).toEqual([
      "profile:lastYearRevenue",
      "number:employees",
      "number:loanBalanceWon",
      "profile:region",
    ]);
  });

  it("까닭 때문에 고객에게 할 말도 보낼 글도 없으면 받을 것도 비운다", () => {
    const quiet = entries.filter(([, help]) => help.say === null && !help.message);
    expect(quiet.map(([name]) => name)).toContain("proof/proof_amount");
    for (const [name, help] of quiet) expect(help.materials ?? [], name).toEqual([]);
  });

  it("이름과 서류가 비지 않고, 열쇠를 모르면 빈 글자가 아니라 null 이다", () => {
    expect(materials.length).toBeGreaterThan(0);
    for (const row of materials) {
      expect(row.label.trim(), row.kind).not.toBe("");
      expect(row.doc.trim(), row.kind).not.toBe("");
      if (row.factKey !== null) expect(row.factKey).toMatch(/^(profile|number|flag|list|date):[A-Za-z]+$/);
    }
  });
});
