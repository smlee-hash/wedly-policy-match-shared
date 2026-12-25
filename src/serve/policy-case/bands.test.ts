import { describe, expect, it } from "vitest";
import type { BusinessProfile } from "../../engine/match-engine";
import type { CheckItem } from "../policy-deadline/tier";
import {
  AGE_GROUPS,
  BAND_KEYS,
  BAND_LABEL,
  EMPLOYEE_GROUPS,
  INDUSTRY_GROUPS,
  REVENUE_GROUPS,
  bandsOf,
  checkKeyOf,
  checkKeysOf,
  parseDateKey,
  readBands,
  readStrings,
  sameBands,
} from "./bands";

/** 한국 시간 2026-12-25 낮. */
const AT = new Date("2026-12-25T03:00:00Z");

const bandsFor = (profile: BusinessProfile) => bandsOf(profile, AT);

describe("값 목록", () => {
  it("범주마다 값이 정해진 차례로 있다", () => {
    expect(REVENUE_GROUPS).toEqual(["5억 미만", "5~10억", "10~30억", "30~50억", "50~100억", "100억 이상"]);
    expect(EMPLOYEE_GROUPS).toEqual(["없음", "1~4명", "5~9명", "10~49명", "50명 이상"]);
    expect(AGE_GROUPS).toEqual(["1년 미만", "1~3년", "3~7년", "7년 이상"]);
    expect(INDUSTRY_GROUPS).toEqual(["제조", "도소매", "음식·숙박", "건설", "정보통신", "전문·사업 서비스", "그 밖"]);
  });

  it("표시 차례와 이름표", () => {
    expect(BAND_KEYS).toEqual(["industry", "revenue", "employees", "region", "age", "form"]);
    expect(BAND_KEYS.map((key) => BAND_LABEL[key])).toEqual(["업종", "매출 구간", "직원 구간", "지역", "업력", "사업자 꼴"]);
  });
});

describe("bandsOf — 모르는 범주는 열쇠를 넣지 않는다", () => {
  it("프로필이 없거나 비면 빈 값", () => {
    expect(bandsOf(null, AT)).toEqual({});
    expect(bandsOf({}, AT)).toEqual({});
  });

  it("여섯 범주를 모두 채운다", () => {
    expect(
      bandsFor({
        industry: "기타 금속가공제품 제조업",
        lastYearRevenueKrw: 700_000_000,
        employeeCount: 7,
        region: "충청북도 청주시",
        foundedDate: "2021-01-01",
        isCorporation: true,
      }),
    ).toEqual({ industry: "제조", revenue: "5~10억", employees: "5~9명", region: "충북", age: "3~7년", form: "법인" });
  });
});

describe("매출 구간 — 경계값은 윗구간", () => {
  it.each([
    [0, "5억 미만"],
    [499_999_999, "5억 미만"],
    [500_000_000, "5~10억"],
    [999_999_999, "5~10억"],
    [1_000_000_000, "10~30억"],
    [2_999_999_999, "10~30억"],
    [3_000_000_000, "30~50억"],
    [5_000_000_000, "50~100억"],
    [9_999_999_999, "50~100억"],
    [10_000_000_000, "100억 이상"],
  ])("%i → %s", (lastYearRevenueKrw, expected) => {
    expect(bandsFor({ lastYearRevenueKrw }).revenue).toBe(expected);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])("%s 은 모름", (lastYearRevenueKrw) => {
    expect(bandsFor({ lastYearRevenueKrw })).toEqual({});
  });
});

describe("직원 구간", () => {
  it.each([
    [0, "없음"],
    [1, "1~4명"],
    [4, "1~4명"],
    [5, "5~9명"],
    [9, "5~9명"],
    [10, "10~49명"],
    [49, "10~49명"],
    [50, "50명 이상"],
  ])("%i명 → %s", (employeeCount, expected) => {
    expect(bandsFor({ employeeCount }).employees).toBe(expected);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("%s 은 모름", (employeeCount) => {
    expect(bandsFor({ employeeCount })).toEqual({});
  });
});

describe("지역", () => {
  it("표준 이름으로 바꾼다", () => {
    expect(bandsFor({ region: "경기도 화성시" }).region).toBe("경기");
    expect(bandsFor({ region: "서울특별시" }).region).toBe("서울");
  });

  it("사전에 없으면 모름", () => {
    expect(bandsFor({ region: "수도권" })).toEqual({});
    expect(bandsFor({ region: "" })).toEqual({});
  });
});

describe("업력 — 한국 날짜로 만 나이를 센다", () => {
  it.each([
    ["2026-12-25", "1년 미만"],
    ["2025-12-26", "1년 미만"],
    ["2025-12-25", "1~3년"],
    ["2023-12-26", "1~3년"],
    ["2023-12-25", "3~7년"],
    ["2019-12-26", "3~7년"],
    ["2019-12-25", "7년 이상"],
    ["1990-01-01", "7년 이상"],
  ])("%s 에 연 곳 → %s", (foundedDate, expected) => {
    expect(bandsFor({ foundedDate }).age).toBe(expected);
  });

  it("협정 시각이 아니라 한국 날짜로 본다", () => {
    const profile = { foundedDate: "2025-12-25" };
    // 한국 2026-12-25 0시 = 협정 2026-12-24 15시
    expect(bandsOf(profile, new Date("2026-12-24T15:00:00Z")).age).toBe("1~3년");
    expect(bandsOf(profile, new Date("2026-12-24T14:59:59Z")).age).toBe("1년 미만");
  });

  it("윤날에 연 곳은 평년 2월 28일에는 아직 한 살이 덜 찼다", () => {
    const profile = { foundedDate: "2024-02-29" };
    expect(bandsOf(profile, new Date("2025-02-28T03:00:00Z")).age).toBe("1년 미만");
    expect(bandsOf(profile, new Date("2025-03-01T03:00:00Z")).age).toBe("1~3년");
  });

  it.each(["2026-12-26", "2027-01-01", "2026-02-30", "2026-13-01", "2026/01/01", "2026-1-1", "20260101", "", "모름"])(
    "%j 는 모름",
    (foundedDate) => {
      expect(bandsFor({ foundedDate })).toEqual({});
    },
  );

  it("기준 시각이 잘못됐으면 모름", () => {
    expect(bandsOf({ foundedDate: "2020-01-01" }, new Date("잘못"))).toEqual({});
  });
});

describe("parseDateKey — 그 날짜의 한국 0시", () => {
  it("있는 날짜만 읽는다", () => {
    expect(parseDateKey("2026-12-25")?.toISOString()).toBe("2026-12-24T15:00:00.000Z");
    expect(parseDateKey("2026-02-30")).toBeNull();
    expect(parseDateKey("2026-12-25T00:00:00Z")).toBeNull();
    expect(parseDateKey(null)).toBeNull();
    expect(parseDateKey(undefined)).toBeNull();
  });
});

describe("사업자 꼴", () => {
  it("사업자번호가 먼저, 없으면 적힌 값", () => {
    expect(bandsFor({ bizno: "000-81-00000", isCorporation: false }).form).toBe("법인");
    expect(bandsFor({ bizno: "000-10-00000" }).form).toBe("개인");
    expect(bandsFor({ isCorporation: false }).form).toBe("개인");
    expect(bandsFor({ bizno: "000-89-00000" })).toEqual({});
  });
});

describe("업종 묶음", () => {
  it.each([
    ["기타 금속가공제품 제조업", "제조"],
    ["자동차 부품 제조업", "제조"],
    ["화장품 제조업", "제조"],
    ["인공사료 제조업", "제조"],
    ["통신장비 제조업", "제조"],
    ["음식점용 주방기구 제조업", "제조"],
    ["광고물 제조업", "제조"],
    ["간판 제작업", "제조"],
    ["식품 가공업", "제조"],
    ["식품 제조 및 도매업", "제조"],
    ["의류 도매 및 제조업", "도소매"],
    ["식육 도매업", "도소매"],
    ["전자상거래 소매업", "도소매"],
    ["의류 소매업", "도소매"],
    ["통신판매업", "도소매"],
    ["통신 판매업", "도소매"],
    ["농산물 유통업", "도소매"],
    ["자동차 판매업", "도소매"],
    ["인테리어 소품 판매업", "도소매"],
    ["무역업", "도소매"],
    ["한식 일반 음식점업", "음식·숙박"],
    ["숙박업", "음식·숙박"],
    ["카페", "음식·숙박"],
    ["제과점업", "음식·숙박"],
    ["기타 주점업", "음식·숙박"],
    ["건축 마감공사업", "건설"],
    ["인테리어", "건설"],
    ["전기 공사업", "건설"],
    ["정보통신 공사업", "건설"],
    ["실내건축 공사업", "건설"],
    ["카페 인테리어 공사업", "건설"],
    ["종합 건설업", "건설"],
    ["응용 소프트웨어 개발 및 공급업", "정보통신"],
    ["컴퓨터 프로그래밍 서비스업", "정보통신"],
    ["데이터베이스 및 온라인 정보 제공업", "정보통신"],
    ["영상 제작업", "정보통신"],
    ["IT 서비스업", "정보통신"],
    ["경영 컨설팅업", "전문·사업 서비스"],
    ["광고 대행업", "전문·사업 서비스"],
    ["건축 설계 및 관련 서비스업", "전문·사업 서비스"],
    ["건축사 사무소", "전문·사업 서비스"],
    ["인테리어 디자인업", "전문·사업 서비스"],
    ["시각 디자인업", "전문·사업 서비스"],
    ["세무사업", "전문·사업 서비스"],
    ["인력 공급업", "전문·사업 서비스"],
    ["화물 운송업", "그 밖"],
    ["미용업", "그 밖"],
    ["부동산 중개업", "그 밖"],
    ["교육 서비스업", "그 밖"],
    ["음식물 폐기물 처리업", "그 밖"],
    ["자동차 정비업", "그 밖"],
  ])("%s → %s", (industry, expected) => {
    expect(bandsFor({ industry }).industry).toBe(expected);
  });

  it("빈 글은 모름", () => {
    expect(bandsFor({ industry: "" })).toEqual({});
    expect(bandsFor({ industry: "   " })).toEqual({});
  });
});

describe("sameBands", () => {
  it("둘 다 값이 있고 같은 범주만 표시 차례로", () => {
    expect(
      sameBands(
        { form: "법인", region: "서울", industry: "제조", revenue: "5~10억", age: "3~7년" },
        { industry: "제조", region: "부산", form: "법인", revenue: "5~10억", employees: "없음" },
      ),
    ).toEqual(["industry", "revenue", "form"]);
  });

  it("모름끼리는 같다고 세지 않는다", () => {
    expect(sameBands({}, {})).toEqual([]);
    expect(sameBands({ region: undefined }, { region: undefined })).toEqual([]);
  });
});

const item = (over: Partial<CheckItem>): CheckItem => ({
  label: "이름표",
  what: "확인할 것",
  group: "company",
  rank: 1,
  where: "서류",
  ...over,
});

describe("확인 항목 열쇠", () => {
  it("빈 칸 → 걸림돌 → 그 밖 차례로 정한다", () => {
    expect(checkKeyOf(item({ field: "revenue", obstacle: true }))).toBe("field:revenue");
    expect(checkKeyOf(item({ obstacle: true, what: "체납" }))).toBe("obstacle:체납");
    expect(checkKeyOf(item({ group: "notice", what: "접수 방법" }))).toBe("check:접수 방법");
  });

  it("참고 줄은 열쇠가 없다", () => {
    expect(checkKeyOf(item({ group: "ref", field: "revenue" }))).toBeNull();
  });

  it("중복 없이 처음 나온 차례", () => {
    expect(
      checkKeysOf([
        item({ what: "나" }),
        item({ field: "loan" }),
        item({ group: "ref", what: "참고" }),
        item({ what: "나" }),
        item({ field: "loan", what: "다른 말" }),
      ]),
    ).toEqual(["check:나", "field:loan"]);
  });
});

describe("저장된 Json 읽기", () => {
  it("아는 열쇠 · 아는 값만 남긴다", () => {
    expect(
      readBands({
        industry: "제조",
        revenue: "5~10억",
        employees: "1~4명",
        region: "경기",
        age: "7년 이상",
        form: "개인",
        credit: "900",
      }),
    ).toEqual({ industry: "제조", revenue: "5~10억", employees: "1~4명", region: "경기", age: "7년 이상", form: "개인" });
  });

  it("모르는 값은 버린다 — 지역은 표준 이름만", () => {
    expect(readBands({ industry: "농업", revenue: 5, employees: null, region: "경기도", age: "3년", form: true })).toEqual({});
    expect(readBands({ region: "가나상사" })).toEqual({});
  });

  it.each([null, undefined, "제조", 3, ["제조"]])("%j 는 빈 값", (value) => {
    expect(readBands(value)).toEqual({});
  });

  it("글자 목록만 읽는다", () => {
    expect(readStrings(["docs", 1, null, "other"])).toEqual(["docs", "other"]);
    expect(readStrings("docs")).toEqual([]);
    expect(readStrings(null)).toEqual([]);
    expect(readStrings({ 0: "docs" })).toEqual([]);
  });
});
