// 할 일 열쇠(NO.1092) — 마디에 구분 글자가 들어 있어도 섞이지 않는다.
import { describe, expect, it } from "vitest";
import { customerKeyOfDuty, dutyId, joinKey } from "./id";

const duty = { customerKey: "c1", kind: "apply", target: "b1", attempt: 1 };

describe("할 일 열쇠", () => {
  it("네 마디를 세로줄로 잇는다", () => {
    expect(dutyId(duty)).toBe("c1|apply|b1|1");
  });

  it.each(["가|나", "100% 상사", "a%7Cb", "%25|%", ""])("고객 열쇠 %s 를 그대로 되찾는다", (customerKey) => {
    const id = dutyId({ ...duty, customerKey });
    expect(id.split("|")).toHaveLength(4);
    expect(customerKeyOfDuty(id)).toBe(customerKey);
  });

  it("구분 글자가 다른 자리에 있으면 다른 열쇠다", () => {
    expect(joinKey("a|b", "c")).not.toBe(joinKey("a", "b|c"));
    expect(joinKey("a%7Cb")).not.toBe(joinKey("a|b"));
  });
});
