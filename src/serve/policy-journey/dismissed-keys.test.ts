import { describe, expect, it } from "vitest";

import { isDismissed, withDismissed, withoutDismissed } from "./dismissed-keys";

describe("닫은 물음 열쇠", () => {
  it("빈 글에 더하면 그 열쇠만 남는다", () => {
    expect(withDismissed("", "outcome:o1")).toBe("outcome:o1");
  });

  it("빈칸으로 이어 적고 닫은 것만 닫혔다고 답한다", () => {
    const value = withDismissed(withDismissed("", "outcome:o1"), "files:abc");

    expect(value).toBe("outcome:o1 files:abc");
    expect([isDismissed(value, "outcome:o1"), isDismissed(value, "files:abc"), isDismissed(value, "outcome:o")]).toEqual([true, true, false]);
  });

  it("같은 열쇠를 다시 닫으면 한 번만 남고 맨 뒤로 간다", () => {
    expect(withDismissed("outcome:o1 files:abc", "outcome:o1")).toBe("files:abc outcome:o1");
  });

  it("최근 20개만 남긴다", () => {
    const keys = Array.from({ length: 21 }, (_, at) => `outcome:o${at + 1}`);
    const value = keys.reduce(withDismissed, "");

    expect(value.split(" ")).toEqual(keys.slice(1));
  });

  it("다시 묻게 돌리면 그 열쇠만 뺀다", () => {
    expect(withoutDismissed("outcome:o1 files:abc outcome:o2", "files:abc")).toBe("outcome:o1 outcome:o2");
    expect(withoutDismissed("outcome:o1", "outcome:o1")).toBe("");
  });
});
