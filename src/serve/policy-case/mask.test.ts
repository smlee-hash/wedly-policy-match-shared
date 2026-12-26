import { describe, expect, it, vi } from "vitest";
import { companyCounter, DROP_ORDER, maskBands, MIN_COMPANIES } from "./mask";
import type { CaseBands } from "./types";

const FULL: CaseBands = {
  industry: "제조",
  revenue: "10~30억",
  employees: "10~49명",
  region: "경기",
  age: "3~7년",
  form: "법인",
};

function company(n: number, bands: CaseBands, ownerName = "") {
  return { customerKey: `b:${n}`, ownerName, bands };
}

describe("companyCounter — 그 범주를 모두 가진 고객사 수", () => {
  it("조합을 모두 가진 서로 다른 고객사만 센다", () => {
    const count = companyCounter([
      company(1, FULL),
      company(2, { ...FULL, region: "서울" }),
      company(3, { industry: "제조" }),
    ]);
    expect(count({ industry: "제조" })).toBe(3);
    expect(count({ industry: "제조", revenue: "10~30억" })).toBe(2);
    expect(count(FULL)).toBe(1);
  });

  it("같은 고객사가 여러 줄이어도 한 곳이다", () => {
    const count = companyCounter([company(1, FULL), company(1, FULL), company(1, FULL)]);
    expect(count(FULL)).toBe(1);
  });

  it("전화번호 열쇠를 함께 쓰는 다른 상호는 다른 곳이다", () => {
    const count = companyCounter([company(1, FULL, "가게 하나"), company(1, FULL, "가게 둘")]);
    expect(count(FULL)).toBe(2);
  });

  it("여러 줄에 나뉘어 있는 범주를 이어 붙여 세지 않는다", () => {
    const count = companyCounter([company(1, { industry: "제조" }), company(1, { region: "경기" })]);
    expect(count({ industry: "제조", region: "경기" })).toBe(0);
  });
});

describe("maskBands — 누구인지 짐작되지 않게 범주를 줄인다", () => {
  it("기준과 빼는 차례는 설계 그대로다", () => {
    expect(MIN_COMPANIES).toBe(3);
    expect(DROP_ORDER).toEqual(["region", "age", "employees", "form", "revenue", "industry"]);
  });

  it("조합이 3곳이면 그대로 보인다", () => {
    const count = companyCounter([company(1, FULL), company(2, FULL), company(3, FULL)]);
    expect(maskBands(FULL, count)).toEqual(FULL);
  });

  it("조합이 2곳이면 지역부터 뺀다", () => {
    const count = companyCounter([company(1, FULL), company(2, FULL), company(3, { ...FULL, region: "서울" })]);
    expect(maskBands(FULL, count)).toEqual({
      industry: "제조",
      revenue: "10~30억",
      employees: "10~49명",
      age: "3~7년",
      form: "법인",
    });
  });

  it("3곳이 될 때까지 정한 차례로 하나씩 뺀다", () => {
    const seen: string[][] = [];
    const masked = maskBands(FULL, (bands) => {
      seen.push(Object.keys(bands));
      return Object.keys(bands).length <= 2 ? 3 : 2;
    });
    expect(masked).toEqual({ industry: "제조", revenue: "10~30억" });
    const dropped = seen.slice(1).map((keys, i) => seen[i].filter((key) => !keys.includes(key)));
    expect(dropped).toEqual([["region"], ["age"], ["employees"], ["form"]]);
  });

  it("하나도 못 남으면 범주 없이 보인다", () => {
    expect(maskBands(FULL, () => 2)).toEqual({});
  });

  it("빈 범주는 세지 않고 빈 범주다", () => {
    const count = vi.fn(() => 100);
    expect(maskBands({}, count)).toEqual({});
    expect(count).not.toHaveBeenCalled();
  });

  it("없는 범주는 빼는 차례에서 건너뛴다", () => {
    const count = vi.fn((bands: CaseBands) => (bands.industry && !bands.form ? 3 : 0));
    expect(maskBands({ industry: "건설", form: "개인" }, count)).toEqual({ industry: "건설" });
    expect(count).toHaveBeenCalledTimes(2);
  });

  it("다른 기준 수도 받는다", () => {
    const count = companyCounter([company(1, FULL), company(2, FULL)]);
    expect(maskBands(FULL, count, 2)).toEqual(FULL);
  });

  it("원본은 바꾸지 않는다", () => {
    const original: CaseBands = { ...FULL };
    maskBands(original, () => 0);
    expect(original).toEqual(FULL);
  });

  it("여섯 범주 밖의 칸과 모르는 값은 옮기지 않는다", () => {
    const dirty = Object.assign({ ...FULL }, { amount: 5000, owner: "SECRET" });
    expect(maskBands(dirty, () => 3)).toStrictEqual(FULL);
    const address: CaseBands = { industry: "제조", region: "경기 어느시 어느길 12" };
    expect(maskBands(address, () => 3)).toStrictEqual({ industry: "제조" });
  });
});
