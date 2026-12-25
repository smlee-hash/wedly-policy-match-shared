import { describe, expect, it } from "vitest";
import { DUTY_HELP, DUTY_HELP_KINDS, dutyHelpOf, dutyHelpRows, type DutyHelp } from "./duty-help";

const entries: [string, DutyHelp][] = Object.entries(DUTY_HELP);
const sentences = entries.flatMap(([kind, help]) =>
  [help.say, help.get].filter((text): text is string => text !== null).map((text): [string, string] => [kind, text]),
);

describe("할 일 종류마다 무엇을 말하고 무엇을 받나", () => {
  it("할 일 규칙이 만드는 종류 스물넷을 모두 담는다", () => {
    expect([...DUTY_HELP_KINDS].sort()).toEqual(
      [
        "owner", "first_contact", "basics", "first_guide",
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
});
