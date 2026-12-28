import { describe, expect, it } from "vitest";
import type { WorkCompany } from "../../../serve/policy-work/types";
import { company, duty } from "../work.fixture";
import { aboutCompany, siteRows } from "./today-talk";

const known = company("c1", "가나다식품", "김담당");
const about = (industry: string | null, employees?: WorkCompany["employees"]) => aboutCompany({ ...known, industry, employees });
const staffRow = (own: number | null | undefined, read: number | null) =>
  siteRows(duty("a"), { ...known, employees: own }, read).find(({ label }) => label === "직원 수")?.text ?? null;

describe("고객사를 알려 주는 칩", () => {
  it("업종과 직원 수 가운데 아는 것만 적는다", () => {
    expect(about("제조", 12)).toBe("제조 · 직원 12명");
    expect(about("제조", 1200)).toBe("제조 · 직원 1,200명");
    expect(about("제조", null)).toBe("제조");
    expect(about(null, 12)).toBe("직원 12명");
    expect(about("", 12)).toBe("직원 12명");
  });

  it("0명은 모르는 것이 아니다", () => {
    expect(about("제조", 0)).toBe("제조 · 직원 0명");
  });

  it("직원 수가 없는 옛 답이나 모르는 고객사에서도 빈칸과 가운뎃점을 남기지 않는다", () => {
    expect(about("제조", undefined)).toBe("제조");
    expect(about(null, undefined)).toBe("");
    expect(aboutCompany(undefined)).toBe("");
  });
});

describe("신청 사이트에 옮겨 적을 직원 수", () => {
  it("이 정책에서 확인한 수를 먼저 쓰고, 없으면 회사 정보의 수를 쓴다", () => {
    expect(staffRow(12, 7)).toBe("7명");
    expect(staffRow(12, null)).toBe("12명");
    expect(staffRow(12, 0)).toBe("0명");
    expect(staffRow(null, null)).toBe(null);
    expect(staffRow(undefined, null)).toBe(null);
  });
});
