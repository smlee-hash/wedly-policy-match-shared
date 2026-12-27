import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../policy-duty/kinds";
import type { DutyLine } from "../policy-duty/types";
import { DUTY_HELP_KINDS, dutyHelpOf, dutyMessage } from "./duty-help";

describe("할 일 규칙의 종류마다 도움 글이 있다", () => {
  it("규칙의 종류와 도움 글의 종류가 하나도 어긋나지 않는다", () => {
    expect([...DUTY_HELP_KINDS].sort()).toEqual(DUTY_KINDS.map((one) => one.kind).sort());
  });

  it("고객에게 연락하는 종류에는 말할 것이 있고, 혼자 하는 종류에는 없다", () => {
    const wrong = DUTY_KINDS.filter((one) => (one.contact === null) !== (dutyHelpOf(one.kind)?.say === null)).map((one) => one.kind);
    expect(wrong).toEqual([]);
  });

  it("글로 부탁하는 종류에만 보낼 글이 있다", () => {
    const wrong = DUTY_KINDS.filter((one) => (one.contact === "docs" || one.contact === "talk") !== Boolean(dutyHelpOf(one.kind)?.message));
    expect(wrong.map((one) => one.kind)).toEqual([]);
  });

  it("까닭에 따라 달라지는 글은 규칙에 있는 까닭 코드만 쓴다", () => {
    const wrong = DUTY_KINDS.flatMap((one) =>
      Object.keys(dutyHelpOf(one.kind)?.byReason ?? {})
        .filter((reason) => !(one.reasons as readonly string[]).includes(reason))
        .map((reason) => `${one.kind}/${reason}`),
    );
    expect(wrong).toEqual([]);
  });

  it("정산에 이어진 돈은 받았는지부터 확인하고, 안 들어왔을 때만 묻는다", () => {
    expect(dutyHelpOf("paid", "settle_unpaid")?.say).toMatch(/^먼저 입금 내역을 확인/);
    expect(dutyHelpOf("paid", "not_paid")?.say).toContain("청구서를 받았는지");
  });

  it("할 일 줄을 그대로 넘기면 보낼 글이 나온다", () => {
    const line = { kind: "check_in", reason: "silent", ownerName: "김담당", asks: [] } satisfies Partial<DutyLine>;
    const say: (one: DutyLine) => string | null = dutyMessage;
    expect(say(line as unknown as DutyLine)).toContain("WEDLY 김담당입니다.");
  });
});
