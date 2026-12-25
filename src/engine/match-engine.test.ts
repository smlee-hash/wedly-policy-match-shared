import { describe, expect, it } from "vitest";
import { fitVerdictOf } from "./recommend-score";
import {
  RULE_SOURCE_PREFIX,
  type AnnouncementStructure,
  type ConditionKey,
  type ConditionOp,
  type StructuredCondition,
} from "./structure-types";
import {
  MACHINE_OFF_NOTE,
  UNREADABLE_STRUCTURE_NOTE,
  businessAgeYears,
  canonicalRegion,
  checkCondition,
  isCorporationByBizno,
  matchAnnouncement,
  parseBusinessProfile,
  readStoredStructure,
  targetValuesInDictionary,
  type BusinessProfile,
} from "./match-engine";

const NOW = new Date("2026-08-22T00:00:00.000Z");

function cond(over: Partial<StructuredCondition> = {}): StructuredCondition {
  return {
    key: "region",
    op: "in",
    value: ["서울"],
    rawText: "서울 소재 중소기업",
    machineReadable: true,
    ...over,
  };
}

function structure(over: Partial<AnnouncementStructure> = {}): AnnouncementStructure {
  return {
    benefitSummary: "사업화 자금",
    supportAmountText: "최대 1억원",
    aiSummary: { purpose: "창업 지원", target: "중소기업", scale: "1억원", scaleItems: [] },
    conditions: [],
    humanCheck: [],
    documents: [],
    verified: true,
    industryScope: "all", regionScope: "all",
    ...over,
  };
}

/** 딱 N년 전 날짜(now 기준, 365.25일 환산) — 경계값 시험용. */
function foundedYearsAgo(years: number): string {
  return new Date(NOW.getTime() - years * 365.25 * 86_400_000).toISOString().slice(0, 10);
}

describe("businessAgeYears", () => {
  it("설립일이 없으면 null(모름)", () => {
    expect(businessAgeYears(undefined, NOW)).toBeNull();
    expect(businessAgeYears("", NOW)).toBeNull();
  });

  it("날짜가 아니면 null", () => {
    expect(businessAgeYears("어제", NOW)).toBeNull();
  });

  it("3년 전 설립이면 약 3년", () => {
    const age = businessAgeYears(foundedYearsAgo(3), NOW);
    expect(age).not.toBeNull();
    expect(age!).toBeCloseTo(3, 2);
  });
});

describe("checkCondition — 지역", () => {
  it("「전국」이면 소재지가 무엇이든 통과", () => {
    const c = cond({ value: ["전국"] });
    expect(checkCondition(c, { region: "제주" }, NOW).verdict).toBe("pass");
    expect(checkCondition(c, { region: "충북" }, NOW).verdict).toBe("pass");
  });

  it("소재지 미입력이면 unknown(모름)", () => {
    const r = checkCondition(cond(), {}, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toContain("소재지");
  });

  it("긴 이름·짧은 이름 어느 쪽이든 서로 포함되면 통과", () => {
    expect(checkCondition(cond({ value: ["서울"] }), { region: "서울특별시" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["서울특별시"] }), { region: "서울" }, NOW).verdict).toBe("pass");
  });

  it("대상 지역이 아니면 fail 이고 사유에 지역 목록이 담긴다", () => {
    const r = checkCondition(cond({ value: ["부산", "울산"] }), { region: "서울" }, NOW);
    expect(r.verdict).toBe("fail");
    expect(r.note).toContain("부산·울산");
  });
});

describe("checkCondition — 지역 별칭(줄임말 ↔ 정식명)", () => {
  // 글자 포함으로만 대조하던 때는 공고 「충청북도」 vs 프로필 「충북」이 서로 안 걸려
  // 자격이 되는 회사에 「안 됨」이 나왔다. 표준형으로 바꾼 뒤 대조한다.
  it("충북 ↔ 충청북도 는 어느 쪽으로 적어도 통과", () => {
    expect(checkCondition(cond({ value: ["충청북도"] }), { region: "충북" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["충북"] }), { region: "충청북도" }, NOW).verdict).toBe("pass");
  });

  it("특별자치도 표기도 같은 곳으로 읽는다", () => {
    expect(checkCondition(cond({ value: ["전북특별자치도"] }), { region: "전북" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["강원특별자치도"] }), { region: "강원" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["제주특별자치도"] }), { region: "제주" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["세종특별자치시"] }), { region: "세종" }, NOW).verdict).toBe("pass");
  });

  it("전남광주 는 광주다 — 앞 두 글자만 보고 전남으로 읽지 않는다", () => {
    expect(checkCondition(cond({ value: ["전남광주"] }), { region: "광주" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["광주"] }), { region: "전남광주" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["전남"] }), { region: "전남광주" }, NOW).verdict).toBe("fail");
  });

  it("다른 지역은 별칭을 넣어도 여전히 불가", () => {
    expect(checkCondition(cond({ value: ["부산"] }), { region: "서울" }, NOW).verdict).toBe("fail");
    expect(checkCondition(cond({ value: ["부산광역시"] }), { region: "서울특별시" }, NOW).verdict).toBe("fail");
    expect(checkCondition(cond({ value: ["충청남도"] }), { region: "충북" }, NOW).verdict).toBe("fail");
  });

  it("시·군까지 붙은 표기도 시도로 읽는다(판정은 그대로 — 「맞음」은 recommend-score 의 정밀 맞음이 따로 막는다)", () => {
    expect(checkCondition(cond({ value: ["충청북도 청주시"] }), { region: "충북" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["경기"] }), { region: "경기도 성남시" }, NOW).verdict).toBe("pass");
  });

  it("사전에 없는 표기(수도권·청주시)는 글자 포함이면 pass, 미일치는 fail 이 아니라 「확인 필요」", () => {
    // 추천이 fail 을 목록 제외로 격상한 뒤로(2026-08-30), 확신 없는 fail 은 자격 있는
    // 회사에게서 공고를 지운다 — 시도를 못 읽는 표기의 미일치는 unknown 으로 남긴다(적대 리뷰 치명1).
    expect(checkCondition(cond({ value: ["수도권"] }), { region: "수도권 전역" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["수도권"] }), { region: "서울" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(cond({ value: ["청주시"] }), { region: "충북" }, NOW).verdict).toBe("unknown");
  });

  it("붙여 쓴 복수 시도(「대구경북」)는 양쪽 시도 모두로 대조된다 — 뒤 시도가 삼켜지지 않는다", () => {
    expect(checkCondition(cond({ value: ["대구경북"] }), { region: "경북" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["대구경북"] }), { region: "대구" }, NOW).verdict).toBe("pass");
    // 시도가 읽히는 표기의 미일치는 확신 있는 fail — 여긴 그대로 떨어져야 한다.
    expect(checkCondition(cond({ value: ["대구경북"] }), { region: "전북" }, NOW).verdict).toBe("fail");
  });

  it("소재지를 「전국」으로 두면 지역 조건은 확인 필요(불가로 떨구지 않는다)", () => {
    const r = checkCondition(cond({ value: ["부산"] }), { region: "전국" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toContain("전국");
  });
});

describe("checkCondition — 시군구 사전(다른 시도만 fail, 같은 시도는 원문 확인)", () => {
  it("영월군 × 전북 전주시는 fail, × 강원 원주시는 unknown, × 강원 영월군은 pass", () => {
    const c = cond({ value: ["영월군"] });
    const fail = checkCondition(c, { region: "전북 전주시" }, NOW);
    expect(fail.verdict).toBe("fail");
    expect(fail.note).toBe("대상 지역: 영월군");
    expect(checkCondition(c, { region: "강원 원주시" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(c, { region: "강원특별자치도 영월군" }, NOW).verdict).toBe("pass");
  });

  it("전남광주통합특별시 여수시 × 여수시는 pass", () => {
    expect(checkCondition(cond({ value: ["여수시"] }), { region: "전남광주통합특별시 여수시" }, NOW).verdict).toBe("pass");
  });

  it("어간 구미 × 서울특별시 강남구는 fail", () => {
    const r = checkCondition(cond({ value: ["구미"] }), { region: "서울특별시 강남구" }, NOW);
    expect(r.verdict).toBe("fail");
    expect(r.note).toBe("대상 지역: 구미");
  });

  it("리뷰 지적 1: 다른 낱말의 일부(구미동·남양주시·강남대로·해남군)는 pass 가 아니다", () => {
    expect(checkCondition(cond({ value: ["구미"] }), { region: "경기도 성남시 분당구 구미동" }, NOW).verdict).toBe("fail");
    expect(checkCondition(cond({ value: ["시흥시"] }), { region: "서울특별시 금천구 시흥동" }, NOW).verdict).toBe("fail");
    expect(checkCondition(cond({ value: ["남해군"] }), { region: "전남 해남군" }, NOW).verdict).toBe("fail");
    expect(checkCondition(cond({ value: ["양주시"] }), { region: "경기도 남양주시" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(cond({ value: ["강남구"] }), { region: "서울 서초구 강남대로" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(cond({ value: ["거제시"] }), { region: "부산 연제구 거제대로" }, NOW).verdict).toBe("fail");
  });

  it("2차 리뷰: 긍정 경로 — 어간·낱말·괄호 안 소재지가 정확히 그 시군구면 pass", () => {
    expect(checkCondition(cond({ value: ["구미"] }), { region: "경상북도 구미시" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["영월군"] }), { region: "강원 영월" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["강남구"] }), { region: "서울 강남구(역삼동)" }, NOW).verdict).toBe("pass");
  });

  it("통합 리뷰 F4: 붙여 쓴 소재지(「강원영월군」·「서울특별시강남구」)도 pass, 「경기도남양주시」×양주시는 아니다", () => {
    expect(checkCondition(cond({ value: ["영월군"] }), { region: "강원영월군" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["강남구"] }), { region: "서울특별시강남구" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["양주시"] }), { region: "경기도남양주시" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(cond({ value: ["구미"] }), { region: "경기도성남시분당구구미동" }, NOW).verdict).toBe("fail");
  });

  it("3차 §7: 군위군 조건 × 「경북」 프로필은 옛 소속이라 fail 이 아니다(unknown)", () => {
    expect(checkCondition(cond({ value: ["군위군"] }), { region: "경북" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(cond({ value: ["군위군"] }), { region: "대구" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(cond({ value: ["군위군"] }), { region: "서울" }, NOW).verdict).toBe("fail");
  });

  it("2차 리뷰 지적 2: 옛 시도 표기 「경상북도 군위군」도 낱말이 같으면 pass(사전은 대구)", () => {
    expect(checkCondition(cond({ value: ["군위군"] }), { region: "경상북도 군위군" }, NOW).verdict).toBe("pass");
  });

  it("2차 리뷰 지적 3: 「제주시」·「부산진구」는 시군구 갈래 — 같은 시도 다른 시군구는 unknown, 다른 시도는 fail", () => {
    expect(checkCondition(cond({ value: ["제주시"] }), { region: "제주 서귀포시" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(cond({ value: ["제주시"] }), { region: "제주특별자치도 제주시" }, NOW).verdict).toBe("pass");
    expect(checkCondition(cond({ value: ["부산진구"] }), { region: "부산 해운대구" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(cond({ value: ["부산진구"] }), { region: "서울 강남구" }, NOW).verdict).toBe("fail");
  });

  it("리뷰 지적 3: 소재지의 시도를 못 읽으면 사유가 그렇게 적힌다", () => {
    const r = checkCondition(cond({ value: ["영월군"] }), { region: "수도권 전역" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toBe("소재지의 시도를 못 읽음 — 사업장 주소를 받으면 정해짐");
  });
});

describe("checkCondition — 회사 시군구를 알 때의 지역 판정", () => {
  it("확인용 조건(machineReadable false) × 다른 시군구는 unknown·blocksFit", () => {
    const r = checkCondition(
      cond({ value: ["포항시"], machineReadable: false }),
      { region: "경북", regionSigungu: "경산시" },
      NOW,
    );
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBe(true);
  });

  it("같은 시도의 다른 시군구 전용은 맞음 금지(화성시 × 안양시)", () => {
    const r = checkCondition(cond({ value: ["화성시"] }), { region: "경기", regionSigungu: "안양시" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBe(true);
  });

  it("회사 시군구가 조건과 같으면 pass(화성시 × 화성시)", () => {
    const r = checkCondition(cond({ value: ["화성시"] }), { region: "경기", regionSigungu: "화성시" }, NOW);
    expect(r.verdict).toBe("pass");
    expect(r.blocksFit).toBeUndefined();
  });

  it("시군구를 모르면 같은 시도는 기존처럼 unknown", () => {
    const r = checkCondition(cond({ value: ["화성시"] }), { region: "경기" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBeUndefined();
  });

  it("조건 목록에 회사 시군구가 있으면 pass(화성시·안양시 × 안양시)", () => {
    expect(
      checkCondition(
        cond({ value: ["화성시", "안양시"] }),
        { region: "경기", regionSigungu: "안양시" },
        NOW,
      ).verdict,
    ).toBe("pass");
  });

  it("사전 밖 값(수도권)이 섞이면 확신 fail 금지", () => {
    const r = checkCondition(
      cond({ value: ["화성시", "수도권"] }),
      { region: "경기", regionSigungu: "안양시" },
      NOW,
    );
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBeUndefined();
  });

  it("다른 시도 시군구는 기존처럼 fail(구미시 × 서울)", () => {
    const r = checkCondition(cond({ value: ["구미시"] }), { region: "서울" }, NOW);
    expect(r.verdict).toBe("fail");
    expect(r.note).toBe("대상 지역: 구미시");
    const filled = checkCondition(
      cond({ value: ["구미시"] }),
      { region: "서울", regionSigungu: "강남구" },
      NOW,
    );
    expect(filled.verdict).toBe("fail");
    expect(filled.note).toBe("대상 지역: 구미시");
    expect(filled.blocksFit).toBeUndefined();
  });

  it("parseBusinessProfile 이 regionSigungu 문자열을 읽고 숫자·빈 문자열은 undefined", () => {
    expect(parseBusinessProfile({ regionSigungu: "안양시" }).regionSigungu).toBe("안양시");
    expect(parseBusinessProfile({ regionSigungu: "  화성시  " }).regionSigungu).toBe("화성시");
    expect(parseBusinessProfile({ regionSigungu: 1 }).regionSigungu).toBeUndefined();
    expect(parseBusinessProfile({ regionSigungu: "" }).regionSigungu).toBeUndefined();
    expect(parseBusinessProfile({ regionSigungu: "  " }).regionSigungu).toBeUndefined();
  });

  it("화성시·구미시 × 경기(시군구 모름)는 unknown", () => {
    const r = checkCondition(cond({ value: ["화성시", "구미시"] }), { region: "경기" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBeUndefined();
  });

  it("화성시·구미시 × 경기 안양시는 맞음 금지", () => {
    const r = checkCondition(
      cond({ value: ["화성시", "구미시"] }),
      { region: "경기", regionSigungu: "안양시" },
      NOW,
    );
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBe(true);
  });

  it("구미시·수도권 × 경기는 기존처럼 fail", () => {
    expect(checkCondition(cond({ value: ["구미시", "수도권"] }), { region: "경기" }, NOW).verdict).toBe("fail");
  });

  it("시도 모순(서울·화성시) × 화성시는 unknown — 이름이 같으면 모순으로 지우지 않는다", () => {
    const c = cond({ value: ["화성시"] });
    const p = { region: "서울", regionSigungu: "화성시" };
    const r = checkCondition(c, p, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBeUndefined();
    expect(fitVerdictOf(matchAnnouncement(structure({ conditions: [c] }), p, NOW).checks)).not.toBe("excluded");
  });
});

describe("checkCondition — 시군구 맞음 금지 안전판(독립 리뷰 M-1·M-3·M-5)", () => {
  it("화면에서 사라지지 않음: 화성시 전용 × 경기 안양시는 unverified, 시군구 없으면 unverified", () => {
    const s = structure({ conditions: [cond({ value: ["화성시"] })] });
    expect(fitVerdictOf(matchAnnouncement(s, { region: "경기", regionSigungu: "안양시" }, NOW).checks)).toBe("unverified");
    expect(fitVerdictOf(matchAnnouncement(s, { region: "경기" }, NOW).checks)).toBe("unverified");
  });

  it("제목 추측 rawText 는 같은 시도·시군구를 알아도 unknown", () => {
    const c = cond({
      value: ["화성시"],
      rawText: `${RULE_SOURCE_PREFIX} [경기] 성남시 창업센터 입주기업 모집`,
    });
    const r = checkCondition(c, { region: "경기", regionSigungu: "안양시" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBe(true);
    expect(
      fitVerdictOf(matchAnnouncement(structure({ conditions: [c] }), { region: "경기", regionSigungu: "안양시" }, NOW).checks),
    ).toBe("unverified");
  });

  it("회사 시군구가 회사 시도와 어긋나면 unknown", () => {
    expect(
      checkCondition(cond({ value: ["강남구"] }), { region: "서울", regionSigungu: "화성시" }, NOW).verdict,
    ).toBe("unknown");
  });

  it("사전 밖 값(중구·경기도 안양시)은 unknown", () => {
    const c = cond({ value: ["화성시"] });
    expect(checkCondition(c, { region: "경기", regionSigungu: "중구" }, NOW).verdict).toBe("unknown");
    expect(checkCondition(c, { region: "경기", regionSigungu: "경기도 안양시" }, NOW).verdict).toBe("unknown");
  });

  it("광역시 자치구는 맞음 금지, 군위군은 옛 시도에서도 pass", () => {
    const r = checkCondition(cond({ value: ["부산진구"] }), { region: "부산", regionSigungu: "해운대구" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBe(true);
    expect(
      checkCondition(cond({ value: ["군위군"] }), { region: "경북", regionSigungu: "군위군" }, NOW).verdict,
    ).toBe("pass");
    expect(
      checkCondition(cond({ value: ["군위군"] }), { region: "대구", regionSigungu: "군위군" }, NOW).verdict,
    ).toBe("pass");
  });
});

describe("checkCondition — 시군구 맞음 금지는 확인 필요일 때만(3차 리뷰 H-1·M-1)", () => {
  it("H-1: 다른 시도 시군구는 시군구를 알아도 확신 fail(영월군 × 서울 강남구)", () => {
    const c = cond({ value: ["영월군"] });
    const p = { region: "서울", regionSigungu: "강남구" };
    const r = checkCondition(c, p, NOW);
    expect(r.verdict).toBe("fail");
    expect(r.blocksFit).toBeUndefined();
    expect(fitVerdictOf(matchAnnouncement(structure({ conditions: [c] }), p, NOW).checks)).toBe("excluded");
  });

  it("M-1: 소재지 글자가 그 시군구를 담으면 회사 시군구가 달라도 pass(본점·지점)", () => {
    const r = checkCondition(
      cond({ value: ["강남구"] }),
      { region: "경기 화성시, 서울 강남구", regionSigungu: "화성시" },
      NOW,
    );
    expect(r.verdict).toBe("pass");
    expect(r.blocksFit).toBeUndefined();
  });

  it("전국이 섞인 목록은 사전 시군구가 아니므로 pass", () => {
    const r = checkCondition(
      cond({ value: ["전국", "화성시"] }),
      { region: "경기", regionSigungu: "안양시" },
      NOW,
    );
    expect(r.verdict).toBe("pass");
    expect(r.blocksFit).toBeUndefined();
  });

  it("비교 방식이 어긋난 region 조건은 시군구를 알아도 비교 방식 unknown", () => {
    const r = checkCondition(
      cond({ value: ["화성시"], op: "eq" }),
      { region: "경기", regionSigungu: "안양시" },
      NOW,
    );
    expect(r.verdict).toBe("unknown");
    expect(r.note).toBe(MACHINE_OFF_NOTE);
    expect(r.blocksFit).toBeUndefined();
  });

  it("4차 M-2: 저장 단계에서 비교 방식이 꺼진 region 조건은 맞음 금지가 아니다", () => {
    const s = readStoredStructure({
      conditions: [{ key: "region", op: "eq", value: ["화성시"], rawText: "화성시 소재", machineReadable: true }],
    });
    expect(s.conditions[0].machineReadable).toBe(false);
    const r = checkCondition(s.conditions[0], { region: "경기", regionSigungu: "안양시" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toBe(MACHINE_OFF_NOTE);
    expect(r.blocksFit).toBeUndefined();
  });

  it("태그 경로 실제 모양(성남시 확인용) × 경기 안양시는 unknown·blocksFit", () => {
    const r = checkCondition(
      cond({
        value: ["성남시"],
        machineReadable: false,
        rawText: `${RULE_SOURCE_PREFIX} 성남시 대상으로 보임 — 원문 확인`,
      }),
      { region: "경기", regionSigungu: "안양시" },
      NOW,
    );
    expect(r.verdict).toBe("unknown");
    expect(r.blocksFit).toBe(true);
  });
});

describe("canonicalRegion", () => {
  it("줄임말·정식명·시군 표기를 모두 같은 표준형으로 바꾼다", () => {
    expect(canonicalRegion("서울시")).toBe("서울");
    expect(canonicalRegion("서울특별시 강남구")).toBe("서울");
    expect(canonicalRegion("경상북도")).toBe("경북");
    expect(canonicalRegion("전라남도 여수시")).toBe("전남");
    expect(canonicalRegion("인천광역시")).toBe("인천");
  });

  it("사전에 없는 이름·빈 값은 null", () => {
    expect(canonicalRegion("수도권")).toBeNull();
    expect(canonicalRegion("")).toBeNull();
    expect(canonicalRegion(undefined)).toBeNull();
  });

  it("17개 시도가 모두 사전에 있다 — 하나라도 빠지면 그 지역만 조용히 옛 방식으로 돈다", () => {
    const 시도 = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종",
      "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"];
    expect(시도.filter((r) => canonicalRegion(r) !== r)).toEqual([]);
  });
});

describe("checkCondition — 대상 분야(targetSector)", () => {
  const c = cond({ key: "targetSector", value: ["제약바이오"], rawText: "혁신형 제약기업" });

  it("기계제작은 분야가 안 겹쳐 fail", () => {
    const r = checkCondition(c, { industry: "기계제작" }, NOW);
    expect(r.verdict).toBe("fail");
    expect(r.note).toBe("대상 분야: 제약바이오");
  });

  it("의약품 판매 대리는 제약바이오라 pass", () => {
    expect(checkCondition(c, { industry: "의약품 판매 대리" }, NOW).verdict).toBe("pass");
  });

  it("안전보호구·소모품은 분야로 못 읽어 unknown", () => {
    const r = checkCondition(c, { industry: "안전보호구, 소모품" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toBe("업종 번호를 받으면 정해짐");
  });

  it("업종 없으면 unknown", () => {
    const r = checkCondition(c, {}, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toContain("업종 미입력");
  });

  it("readStoredStructure 가 targetSector 를 기계대조 대상으로 읽는다", () => {
    const s = readStoredStructure({
      conditions: [
        { key: "targetSector", op: "in", value: ["제약바이오"], rawText: "혁신형 제약기업", machineReadable: true },
      ],
      humanCheck: [],
      documents: [],
    });
    expect(s.conditions[0]?.machineReadable).toBe(true);
  });
});

describe("checkCondition — 대상 유형(targetOrg)", () => {
  const social = cond({ key: "targetOrg", value: ["사회적기업"], rawText: "(예비)사회적기업" });
  const preFounder = cond({ key: "targetOrg", value: ["예비창업자"], rawText: "예비창업자 모집" });

  it("프로필 orgTypes 없으면 unknown — 모르면 fail 이 아니다", () => {
    const r = checkCondition(social, {}, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toContain("기업 형태 미입력");
  });

  it("orgTypes 가 사회적기업이면 pass", () => {
    expect(checkCondition(social, { orgTypes: ["사회적기업"] }, NOW).verdict).toBe("pass");
  });

  it("리뷰 H2: orgTypes 가 「주식회사」처럼 사전 밖 형태면 fail 이 아니라 원문 확인 — 인증 사회적기업도 법인격은 주식회사다", () => {
    const r = checkCondition(social, { orgTypes: ["주식회사"] }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toBe("기업 형태를 받으면 정해짐");
  });

  it("orgTypes 가 다른 자격(마을기업)이면 fail", () => {
    const r = checkCondition(social, { orgTypes: ["마을기업"] }, NOW);
    expect(r.verdict).toBe("fail");
    expect(r.note).toBe("대상 유형: 사회적기업");
  });

  it("리뷰 C1: 예비창업자 조건 × 설립일 있어도 fail 이 아니다 — 「예비창업자 및 재창업자」 제목을 전용으로 오인했다", () => {
    const r = checkCondition(preFounder, { foundedDate: "2019-01-01" }, NOW);
    expect(r.verdict).toBe("unknown");
  });

  it("예비창업자 전용 × 설립일 없음은 unknown", () => {
    const r = checkCondition(preFounder, {}, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toContain("기업 형태 미입력");
  });

  it("parseBusinessProfile 이 문자열 배열·문자열을 orgTypes 로 읽는다", () => {
    expect(parseBusinessProfile({ orgTypes: ["사회적기업"] }).orgTypes).toEqual(["사회적기업"]);
    expect(parseBusinessProfile({ orgTypes: "사회적기업" }).orgTypes).toEqual(["사회적기업"]);
  });

  it("readStoredStructure 가 targetOrg 를 기계대조 대상으로 읽는다", () => {
    const s = readStoredStructure({
      conditions: [
        { key: "targetOrg", op: "in", value: ["사회적기업"], rawText: "(예비)사회적기업", machineReadable: true },
      ],
      humanCheck: [],
      documents: [],
    });
    expect(s.conditions[0]?.machineReadable).toBe(true);
  });
});

describe("checkCondition — 업종", () => {
  const c = cond({ key: "industry", value: ["제조", "정보통신"], rawText: "제조업 또는 정보통신업" });

  it("업종 문구에 키워드가 들어 있으면 통과", () => {
    expect(checkCondition(c, { industry: "전자부품 제조업" }, NOW).verdict).toBe("pass");
  });

  it("업종 미입력은 unknown", () => {
    expect(checkCondition(c, {}, NOW).verdict).toBe("unknown");
  });

  // 업종은 우리 표기(「소프트웨어 개발업」)와 공고 표기(「정보통신업」)가 자주 어긋난다.
  // 글자가 안 겹친다고 「안 됨」을 내면 자격 있는 회사를 떨어뜨린다(2026-08-22 리뷰 5번).
  it("키워드가 없어도 fail 이 아니라 unknown(표기 차이일 수 있다)", () => {
    const r = checkCondition(c, { industry: "음식점업" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toContain("업종 번호를 받으면 정해짐");
  });
});

describe("checkCondition — 업력 경계값", () => {
  const max3 = cond({ key: "businessAgeMaxYears", op: "lte", value: 3, rawText: "업력 3년 이하" });
  const min3 = cond({ key: "businessAgeMinYears", op: "gte", value: 3, rawText: "업력 3년 이상" });
  // 업력은 365.25일=1년으로 재므로 「딱 3년」은 2023-08-23 00:00 → 2026-08-22 18:00 이다.
  // 이 시각을 기준으로 잡아야 경계(=3.000000년)를 실제로 밟아 본다.
  const AT_3Y = new Date("2026-08-22T18:00:00.000Z");
  const EXACT = "2023-08-23";

  it("업력이 딱 상한이면 통과한다(lte — 경계 포함)", () => {
    expect(businessAgeYears(EXACT, AT_3Y)).toBe(3);
    expect(checkCondition(max3, { foundedDate: EXACT }, AT_3Y).verdict).toBe("pass");
  });

  it("업력이 딱 하한이면 통과한다(gte — 경계 포함)", () => {
    expect(checkCondition(min3, { foundedDate: EXACT }, AT_3Y).verdict).toBe("pass");
  });

  it("하루라도 더 오래됐으면 상한 fail·하한 pass", () => {
    expect(checkCondition(max3, { foundedDate: "2023-08-22" }, AT_3Y).verdict).toBe("fail");
    expect(checkCondition(min3, { foundedDate: "2023-08-22" }, AT_3Y).verdict).toBe("pass");
  });

  it("하루라도 덜 됐으면 하한 fail·상한 pass", () => {
    expect(checkCondition(min3, { foundedDate: "2023-08-24" }, AT_3Y).verdict).toBe("fail");
    expect(checkCondition(max3, { foundedDate: "2023-08-24" }, AT_3Y).verdict).toBe("pass");
  });

  it("설립일 미입력은 상·하한 모두 unknown", () => {
    expect(checkCondition(max3, {}, NOW).verdict).toBe("unknown");
    expect(checkCondition(min3, {}, NOW).verdict).toBe("unknown");
  });

  // 설립일을 미래로 잘못 적으면 업력이 음수가 된다 — 그대로 두면 「업력 3년 이하」를 통과해 버린다.
  it("설립일이 미래면 업력을 못 믿는다 — 상·하한 모두 unknown", () => {
    const future = "2027-01-01";
    const up = checkCondition(max3, { foundedDate: future }, NOW);
    expect(up.verdict).toBe("unknown");
    expect(up.note).toContain("설립일");
    expect(checkCondition(min3, { foundedDate: future }, NOW).verdict).toBe("unknown");
  });
});

describe("checkCondition — 매출·직원 수 경계값", () => {
  const revMax = cond({ key: "revenueMaxKrw", op: "lte", value: 1_000_000_000, rawText: "연매출 10억원 이하" });
  const revMin = cond({ key: "revenueMinKrw", op: "gte", value: 100_000_000, rawText: "연매출 1억원 이상" });
  const empMax = cond({ key: "employeeMax", op: "lte", value: 10, rawText: "상시근로자 10명 이하" });
  const empMin = cond({ key: "employeeMin", op: "gte", value: 5, rawText: "상시근로자 5명 이상" });

  it("매출이 딱 상한이면 통과, 1원 넘으면 fail", () => {
    expect(checkCondition(revMax, { lastYearRevenueKrw: 1_000_000_000 }, NOW).verdict).toBe("pass");
    expect(checkCondition(revMax, { lastYearRevenueKrw: 1_000_000_001 }, NOW).verdict).toBe("fail");
  });

  it("매출이 딱 하한이면 통과, 1원 모자라면 fail", () => {
    expect(checkCondition(revMin, { lastYearRevenueKrw: 100_000_000 }, NOW).verdict).toBe("pass");
    expect(checkCondition(revMin, { lastYearRevenueKrw: 99_999_999 }, NOW).verdict).toBe("fail");
  });

  it("매출 0원도 모름이 아니라 판정한다(0 은 값이다)", () => {
    expect(checkCondition(revMax, { lastYearRevenueKrw: 0 }, NOW).verdict).toBe("pass");
    expect(checkCondition(revMin, { lastYearRevenueKrw: 0 }, NOW).verdict).toBe("fail");
  });

  it("매출 미입력은 unknown", () => {
    expect(checkCondition(revMax, {}, NOW).verdict).toBe("unknown");
    expect(checkCondition(revMin, {}, NOW).verdict).toBe("unknown");
  });

  it("직원 수 경계값(딱 상한·딱 하한) 통과, 0명도 판정", () => {
    expect(checkCondition(empMax, { employeeCount: 10 }, NOW).verdict).toBe("pass");
    expect(checkCondition(empMax, { employeeCount: 11 }, NOW).verdict).toBe("fail");
    expect(checkCondition(empMin, { employeeCount: 5 }, NOW).verdict).toBe("pass");
    expect(checkCondition(empMin, { employeeCount: 0 }, NOW).verdict).toBe("fail");
    expect(checkCondition(empMax, {}, NOW).verdict).toBe("unknown");
    expect(checkCondition(empMin, {}, NOW).verdict).toBe("unknown");
  });
});

describe("checkCondition — 규모·체납·인증·특허", () => {
  const scale = cond({ key: "companyScale", value: ["중소기업", "소상공인"], rawText: "중소기업 또는 소상공인" });
  const noTax = cond({ key: "noTaxDelinquency", op: "eq", value: true, rawText: "국세·지방세 체납이 없을 것" });
  const certReq = cond({ key: "certRequired", op: "eq", value: true, rawText: "벤처기업 인증 보유" });
  const patentReq = cond({ key: "patentRequired", op: "eq", value: true, rawText: "특허 보유 기업" });

  it("기업 규모는 서로 포함되면 통과, 아니면 fail, 미입력은 unknown", () => {
    expect(checkCondition(scale, { companyScale: "중소기업" }, NOW).verdict).toBe("pass");
    expect(checkCondition(scale, { companyScale: "중견기업" }, NOW).verdict).toBe("fail");
    expect(checkCondition(scale, {}, NOW).verdict).toBe("unknown");
  });

  it("체납이 있으면 fail, 없으면 pass, 모름이면 unknown", () => {
    expect(checkCondition(noTax, { taxDelinquent: true }, NOW).verdict).toBe("fail");
    expect(checkCondition(noTax, { taxDelinquent: false }, NOW).verdict).toBe("pass");
    expect(checkCondition(noTax, {}, NOW).verdict).toBe("unknown");
  });

  // 우리 칸은 「인증이 있다/없다」만 안다 — 공고가 요구하는 **종류**(벤처·이노비즈…)까지는 모른다.
  // 그래서 보유는 통과로 올리지 않고 확인 필요로 둔다(2026-08-22 리뷰 4번). 미보유는 그대로 불가.
  it("인증·특허는 보유해도 통과가 아니라 unknown(종류 확인), 미보유는 fail, 모름은 unknown", () => {
    const cert = checkCondition(certReq, { hasCert: true }, NOW);
    expect(cert.verdict).toBe("unknown");
    expect(cert.note).toContain("인증의 이름");
    expect(checkCondition(certReq, { hasCert: false }, NOW).verdict).toBe("fail");
    expect(checkCondition(certReq, {}, NOW).verdict).toBe("unknown");
    expect(checkCondition(patentReq, { hasPatent: true }, NOW).verdict).toBe("unknown");
    expect(checkCondition(patentReq, { hasPatent: false }, NOW).verdict).toBe("fail");
    expect(checkCondition(patentReq, {}, NOW).verdict).toBe("unknown");
  });
});

describe("checkCondition — op 가 키와 안 맞으면 대조하지 않는다", () => {
  // 「업력 3년 이하」인데 op 가 gte 로 오면 대조가 거꾸로 돌아 못 받는 회사에 「가능」이 나온다.
  it("기대 op 와 다르면 machineReadable 이어도 unknown", () => {
    const flipped = cond({ key: "businessAgeMaxYears", op: "gte", value: 3, rawText: "업력 3년 이하" });
    const r = checkCondition(flipped, { foundedDate: "2010-01-01" }, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toBe(MACHINE_OFF_NOTE);
  });

  it("기대 op 와 같으면 그대로 판정한다", () => {
    const ok = cond({ key: "businessAgeMaxYears", op: "lte", value: 3, rawText: "업력 3년 이하" });
    expect(checkCondition(ok, { foundedDate: "2010-01-01" }, NOW).verdict).toBe("fail");
  });
});

describe("checkCondition — 기계로 못 읽는 조건", () => {
  const full: BusinessProfile = {
    region: "서울",
    industry: "제조",
    foundedDate: foundedYearsAgo(1),
    lastYearRevenueKrw: 1,
    employeeCount: 1,
    companyScale: "중소기업",
    taxDelinquent: false,
    hasCert: true,
    hasPatent: true,
  };

  it("machineReadable=false 면 값이 다 있어도 unknown", () => {
    const r = checkCondition(cond({ machineReadable: false }), full, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toBe(MACHINE_OFF_NOTE);
  });

  it("사전에 없는 조건(other)은 unknown", () => {
    const r = checkCondition(cond({ key: "other", machineReadable: true }), full, NOW);
    expect(r.verdict).toBe("unknown");
    expect(r.note).toContain("사전에 없는 조건");
  });
});

describe("matchAnnouncement — 등급", () => {
  const pass = cond({ value: ["전국"], rawText: "전국" });
  const failing = cond({ key: "employeeMax", op: "lte", value: 5, rawText: "5명 이하", machineReadable: true });
  const unknownCond = cond({ key: "revenueMaxKrw", op: "lte", value: 100, rawText: "매출 100원 이하" });

  it("전부 pass 이고 사람확인필요가 없으면 가능", () => {
    const r = matchAnnouncement(structure({ conditions: [pass] }), { region: "서울" }, NOW);
    expect(r.grade).toBe("possible");
    expect(r.checks).toHaveLength(1);
  });

  // 기계로 대조할 조건이 하나도 없으면 「된다」고 말할 근거가 없다 — 구조화가 깨진 공고가
  // 「받을 수 있음」으로 둔갑하던 자리라 애매로 둔다(2026-08-22 독립 화면 검사).
  it("조건이 하나도 없으면 애매 — 통과를 말할 근거가 없다", () => {
    expect(matchAnnouncement(structure(), {}, NOW).grade).toBe("uncertain");
  });

  it("fail 이 하나면 나머지가 pass·unknown 이어도 불가", () => {
    const r = matchAnnouncement(
      structure({ conditions: [pass, failing, unknownCond], humanCheck: ["직접 확인"] }),
      { region: "서울", employeeCount: 10 },
      NOW,
    );
    expect(r.grade).toBe("impossible");
  });

  it("미입력으로 생긴 unknown 이 있으면 애매", () => {
    const r = matchAnnouncement(structure({ conditions: [pass, unknownCond] }), { region: "서울" }, NOW);
    expect(r.grade).toBe("uncertain");
    expect(r.checks.filter((c) => c.verdict === "unknown")).toHaveLength(1);
  });

  // 2026-08-22 독립 화면 검사 1번 — 사람 확인 조건은 등급을 내리지 않는다.
  // (내리면 실공고 거의 전부가 우대사항 한 줄 때문에 애매가 되어 「받을 수 있음」이 영원히 0.)
  it("★2026-09-24 정밀 맞음 — 전부 pass 여도 사람확인필요가 남으면 애매(가능 아님), 그 조건은 결과에 그대로 실린다", () => {
    const r = matchAnnouncement(
      structure({ conditions: [pass], humanCheck: ["첨부 원문 확인 필요: 공고문.hwp"] }),
      { region: "서울" },
      NOW,
    );
    expect(r.grade).toBe("uncertain");
    expect(r.humanCheck).toEqual(["첨부 원문 확인 필요: 공고문.hwp"]);
  });
});

describe("readStoredStructure — 저장된 구조화 JSON 방어", () => {
  it("모양이 아예 아니면 사람확인필요 한 줄로 남긴다(애매 아래로 안 내려간다)", () => {
    const s = readStoredStructure(null);
    expect(s.conditions).toEqual([]);
    expect(s.humanCheck).toEqual([UNREADABLE_STRUCTURE_NOTE]);
    expect(matchAnnouncement(s, { region: "서울" }, NOW).grade).toBe("uncertain");
  });

  it("조건 목록이 배열이 아니면 사람확인필요로 남긴다", () => {
    const s = readStoredStructure({ conditions: "없음", humanCheck: [] });
    expect(s.humanCheck).toContain(UNREADABLE_STRUCTURE_NOTE);
  });

  it("모양이 깨진 조건은 버리지 않고 원문을 사람확인필요로 옮긴다", () => {
    const s = readStoredStructure({
      conditions: [cond(), { rawText: "매출 제한 있음", key: "revenueMaxKrw" }],
      humanCheck: [],
    });
    expect(s.conditions).toHaveLength(1);
    expect(s.humanCheck).toEqual(["매출 제한 있음"]);
    // 못 읽은 조건은 버려지지 않고 사람 확인 목록으로 남는다(화면엔 「직접 확인 조건 N건」 칩).
    // 등급은 읽어낸 기계 조건만으로 매긴다 — 2026-08-22 독립 화면 검사 1번.
    // 원문을 사람확인필요로 옮겼으므로 정밀 맞음에서는 「가능」이 아니라 「애매」다(2026-09-24).
    expect(matchAnnouncement(s, { region: "서울" }, NOW).grade).toBe("uncertain");
  });

  it("값 모양이 키와 안 맞으면 대조하지 않는다(터지지 않는다)", () => {
    const s = readStoredStructure({
      conditions: [{ key: "region", op: "in", value: 5, rawText: "서울", machineReadable: true }],
      humanCheck: [],
    });
    expect(s.conditions[0].machineReadable).toBe(false);
    expect(checkCondition(s.conditions[0], { region: "서울" }, NOW).verdict).toBe("unknown");
  });

  it("op 가 키와 안 맞으면 기계대조를 끄고 원문을 사람확인필요로도 남긴다", () => {
    const s = readStoredStructure({
      conditions: [
        { key: "revenueMaxKrw", op: "gte", value: 1_000_000_000, rawText: "연매출 10억원 이하", machineReadable: true },
      ],
      humanCheck: [],
    });
    expect(s.conditions[0].machineReadable).toBe(false);
    expect(s.humanCheck).toContain("연매출 10억원 이하");
    expect(matchAnnouncement(s, { lastYearRevenueKrw: 1 }, NOW).grade).toBe("uncertain");
  });

  it("정상 구조화는 그대로 읽는다", () => {
    const src = structure({ conditions: [cond()], humanCheck: ["직접 확인"], documents: ["사업자등록증"] });
    const s = readStoredStructure(JSON.parse(JSON.stringify(src)));
    expect(s.conditions).toEqual(src.conditions);
    expect(s.humanCheck).toEqual(["직접 확인"]);
    expect(s.documents).toEqual(["사업자등록증"]);
    expect(s.aiSummary).toEqual(src.aiSummary);
    expect(s.verified).toBe(true);
  });

  it("옛 저장값에 scaleItems 가 없으면 빈 배열로 읽는다", () => {
    const s = readStoredStructure({
      aiSummary: { purpose: "목적", target: "대상", scale: "1억" },
      conditions: [],
      humanCheck: [],
      documents: [],
    });
    expect(s.aiSummary.scaleItems).toEqual([]);
  });
});

describe("parseBusinessProfile — 바깥에서 들어온 값 방어", () => {
  it("빈 값·공백은 모름(undefined)으로 남긴다", () => {
    const p = parseBusinessProfile({ region: "  ", industry: "", foundedDate: null });
    expect(p.region).toBeUndefined();
    expect(p.industry).toBeUndefined();
    expect(p.foundedDate).toBeUndefined();
  });

  it("숫자 문자열·쉼표는 숫자로, 음수·글자는 모름", () => {
    expect(parseBusinessProfile({ lastYearRevenueKrw: "1,000,000" }).lastYearRevenueKrw).toBe(1_000_000);
    expect(parseBusinessProfile({ employeeCount: "12" }).employeeCount).toBe(12);
    expect(parseBusinessProfile({ employeeCount: -3 }).employeeCount).toBeUndefined();
    expect(parseBusinessProfile({ lastYearRevenueKrw: "열억" }).lastYearRevenueKrw).toBeUndefined();
    expect(parseBusinessProfile({ employeeCount: Number.NaN }).employeeCount).toBeUndefined();
  });

  it("참·거짓이 아닌 값은 모름으로 둔다(멋대로 false 로 만들지 않는다)", () => {
    expect(parseBusinessProfile({ taxDelinquent: "아니오" }).taxDelinquent).toBeUndefined();
    expect(parseBusinessProfile({ taxDelinquent: false }).taxDelinquent).toBe(false);
    expect(parseBusinessProfile({ hasCert: true }).hasCert).toBe(true);
  });

  it("객체가 아니면 전부 모름", () => {
    expect(parseBusinessProfile(null)).toEqual({});
    expect(parseBusinessProfile("문자열")).toEqual({});
  });
});

/* ───────── 자금 조달 지도(계획 2026-09-03 Task 5) ─────────
 * 상시 상품(은행 사업자대출·서민금융·대환)이 낳는 조건 키 4종.
 * 값이 없으면 절대 통과로 치지 않는다는 이 파일의 원칙은 여기서도 같다 — 미입력은 unknown. */
describe("자금 조달 지도 조건 — 신용점수·기존 대출·법인 여부", () => {
  // 이 파일 위쪽 cond(Partial) 과 인자 모양이 달라 이름을 따로 둔다.
  const ruleCond = (
    key: ConditionKey,
    op: ConditionOp,
    value: string[] | number | boolean,
  ): StructuredCondition => ({ key, op, value, rawText: "원문", machineReadable: true });

  it("신용점수 하한: 미입력 unknown, 이상 pass, 미만 fail", () => {
    expect(checkCondition(ruleCond("creditScoreMin", "gte", 600), {}, NOW).verdict).toBe("unknown");
    expect(checkCondition(ruleCond("creditScoreMin", "gte", 600), { creditScore: 700 }, NOW).verdict).toBe("pass");
    expect(checkCondition(ruleCond("creditScoreMin", "gte", 600), { creditScore: 550 }, NOW).verdict).toBe("fail");
  });

  it("신용점수 상한(취약 계층 상품): 이하 pass, 초과 fail", () => {
    expect(checkCondition(ruleCond("creditScoreMax", "lte", 839), { creditScore: 700 }, NOW).verdict).toBe("pass");
    expect(checkCondition(ruleCond("creditScoreMax", "lte", 839), { creditScore: 900 }, NOW).verdict).toBe("fail");
  });

  it("기존 대출: 대환 상품(true)은 있어야 pass, 없으면 fail; 미입력 unknown", () => {
    expect(checkCondition(ruleCond("hasExistingLoan", "eq", true), { hasExistingLoan: true }, NOW).verdict).toBe("pass");
    expect(checkCondition(ruleCond("hasExistingLoan", "eq", true), { hasExistingLoan: false }, NOW).verdict).toBe("fail");
    expect(checkCondition(ruleCond("hasExistingLoan", "eq", true), {}, NOW).verdict).toBe("unknown");
  });

  it("법인 여부는 사업자번호 가운데 두 자리로 안다(81~88 법인, 01~79 개인, 그 밖은 모름)", () => {
    expect(isCorporationByBizno("123-81-45678")).toBe(true);
    expect(isCorporationByBizno("1234512345")).toBe(false);
    expect(isCorporationByBizno("123-90-45678")).toBeNull();
    expect(checkCondition(ruleCond("isCorporation", "eq", false), { bizno: "123-45-67890" }, NOW).verdict).toBe("pass");
    expect(checkCondition(ruleCond("isCorporation", "eq", false), { bizno: "123-81-67890" }, NOW).verdict).toBe("fail");
    expect(checkCondition(ruleCond("isCorporation", "eq", true), {}, NOW).verdict).toBe("unknown");
  });

  it("parseBusinessProfile 이 두 칸을 읽는다(범위 밖 점수는 버린다)", () => {
    expect(parseBusinessProfile({ creditScore: 720, hasExistingLoan: "yes" })).toEqual({
      creditScore: 720,
      hasExistingLoan: true,
    });
    expect(parseBusinessProfile({ creditScore: 5000 })).toEqual({});
  });

  // 저장된 값을 다시 읽을 때도 네 키가 기계대조 대상이어야 한다
  // — valueFitsKey 에서 빠지면 조용히 machineReadable:false 가 되어 판정이 사라진다.
  it("readStoredStructure 가 네 키를 기계대조 대상으로 살려 읽는다", () => {
    const s = readStoredStructure({
      conditions: [
        { key: "creditScoreMin", op: "gte", value: 600, rawText: "신용점수 600점 이상", machineReadable: true },
        { key: "hasExistingLoan", op: "eq", value: true, rawText: "기존 대출 보유자", machineReadable: true },
        { key: "isCorporation", op: "eq", value: false, rawText: "개인사업자만", machineReadable: true },
      ],
      humanCheck: [],
      documents: [],
    });
    expect(s.conditions.map((c) => c.machineReadable)).toEqual([true, true, true]);
  });
});

describe("진단 등급 — 정밀 맞음 안전장치(2026-09-24)", () => {
  const s = {
    conditions: [{ key: "region", op: "in", value: ["서울"], rawText: "서울", machineReadable: true }],
    humanCheck: [] as string[], benefitSummary: "", supportAmountText: "",
    aiSummary: { purpose: "", target: "", scale: "", scaleItems: [] }, documents: [], verified: false, industryScope: "all", regionScope: "all",
  } as never;
  it("모든 조건 통과여도 제목이 다른 시도면 possible 이 아니라 uncertain", () => {
    expect(matchAnnouncement(s, { region: "서울" }, new Date(), { title: "대전 팁스타운 입주기업 모집" }).grade).toBe("uncertain");
  });
  it("사람 확인 조건이 있으면 uncertain", () => {
    const withHuman = { ...(s as object), humanCheck: ["대표자 나이"] } as never;
    expect(matchAnnouncement(withHuman, { region: "서울" }, new Date(), { title: "서울 지원" }).grade).toBe("uncertain");
  });
  it("막을 것이 없으면 possible 그대로", () => {
    expect(matchAnnouncement(s, { region: "서울" }, new Date(), { title: "서울 소상공인 지원" }).grade).toBe("possible");
  });
});

describe("지역 — 판정은 넓게, 「맞음」·「신청 가능」은 시군구까지 확인될 때만(리뷰 116b747b·7898081a·8c467476)", () => {
  const S = (value: string[]) => ({
    conditions: [{ key: "region", op: "in", value, rawText: value.join(","), machineReadable: true }],
    humanCheck: [] as string[], benefitSummary: "", supportAmountText: "",
    aiSummary: { purpose: "", target: "", scale: "", scaleItems: [] }, documents: [], verified: false, industryScope: "all", regionScope: "all",
  }) as never;
  const grade = (value: string[], p: object, title = "지원사업 모집") => matchAnnouncement(S(value), p, NOW, { title }).grade;
  it.each([
    [["서울특별시 광진구"], { region: "서울", regionSigungu: "영등포구" }],
    [["서울특별시광진구"], { region: "서울", regionSigungu: "영등포구" }],
    [["경기도성남시"], { region: "경기", regionSigungu: "안양시" }],
    [["경기도 광주시"], { region: "경기", regionSigungu: "성남시" }],
    [["충청북도 청주시"], { region: "충북" }],
  ])("%j 는 %j 회사에 신청 가능이 아니다(안 맞음으로 빼지도 않는다)", (value, p) => {
    expect(grade(value, p)).toBe("uncertain");
  });
  it.each([
    [["서울특별시 광진구"], { region: "서울", regionSigungu: "광진구" }],
    [["경기도 광주시"], { region: "경기", regionSigungu: "광주시" }],
    [["서울"], { region: "서울", regionSigungu: "영등포구" }],
  ])("%j 는 %j 회사에 신청 가능", (value, p) => {
    expect(grade(value, p)).toBe("possible");
  });
  it("여러 곳이 나열돼도 자격 있는 회사를 안 맞음으로 빼지 않는다(판정 회귀 없음)", () => {
    const c = { key: "region", op: "in", value: ["서울특별시 광진구 및 부산광역시 부산진구"], rawText: "", machineReadable: true } as never;
    expect(checkCondition(c, { region: "부산", regionSigungu: "부산진구" }, NOW).verdict).not.toBe("fail");
  });
  it.each([
    ["경기도 광주시 소재 소상공인 경영개선 지원", { region: "경기", regionSigungu: "성남시" }],
    ["서울특별시 중구 소재 소상공인 지원", { region: "서울", regionSigungu: "영등포구" }],
  ])("제목의 사전 밖 시군구 「%s」 도 막는다", (title, p) => {
    expect(grade(["서울", "경기"], p, title)).toBe("uncertain");
  });
});

describe("지역 맞음 — 덩어리 안에서 시도·시군구가 함께 맞아야(리뷰 review-059ee0f4)", () => {
  const S = (value: string[]) => ({
    conditions: [{ key: "region", op: "in", value, rawText: value.join(","), machineReadable: true }],
    humanCheck: [] as string[], benefitSummary: "", supportAmountText: "",
    aiSummary: { purpose: "", target: "", scale: "", scaleItems: [] }, documents: [], verified: false, industryScope: "all", regionScope: "all",
  }) as never;
  const grade = (value: string[], p: object, title = "지원사업 모집") => matchAnnouncement(S(value), p, NOW, { title }).grade;
  it("「서울 중구 및 부산 강서구」는 서울 강서구 회사에 신청 가능이 아니다", () => {
    expect(grade(["서울특별시 중구 및 부산광역시 강서구"], { region: "서울", regionSigungu: "강서구" })).toBe("uncertain");
  });
  it("여러 곳이 한 문장에 적힌 값은 대상 회사여도 「확인 필요」 — 허용 목록 원칙(빼지는 않는다)", () => {
    expect(grade(["서울특별시 중구 및 부산광역시 강서구"], { region: "부산", regionSigungu: "강서구" })).toBe("uncertain");
    expect(grade(["서울특별시 광진구, 부산광역시 부산진구"], { region: "부산", regionSigungu: "부산진구" })).toBe("uncertain");
  });
  it.each([
    [["전국(단, 서울 제외)"], { region: "서울", regionSigungu: "영등포구" }, "지원사업 모집"],
    [["서울특별시 중구와 부산광역시 강서구"], { region: "서울", regionSigungu: "강서구" }, "지원사업 모집"],
    [["서울", "부산"], { region: "서울", regionSigungu: "강서구" }, "서울특별시 중구 및 부산광역시 강서구 소재 기업 지원"],
    [["전국"], { region: "서울", regionSigungu: "영등포구" }, "전국(단, 서울 제외) 소상공인 지원"],
  ])("리뷰 review-641bb9db — %j 는 신청 가능이 아니다", (value, p, title) => {
    expect(grade(value as string[], p, title as string)).toBe("uncertain");
  });
  it("약칭 「구미」 는 구미시 회사에 신청 가능(리뷰 review-641bb9db P2-4)", () => {
    expect(grade(["구미"], { region: "경북", regionSigungu: "구미시" })).toBe("possible");
  });
  it("조사가 붙은 시군구도 읽는다 — 제목", () => {
    expect(grade(["서울"], { region: "서울", regionSigungu: "영등포구" }, "서울특별시 광진구에 소재한 소상공인 지원")).toBe("uncertain");
  });
  it("조사가 붙은 시군구도 읽는다 — 조건 값", () => {
    expect(grade(["서울특별시 광진구에 소재한 사업장"], { region: "서울", regionSigungu: "영등포구" })).toBe("uncertain");
  });
});

describe("정밀 맞음 — 지역 외 조건·원문·약칭(리뷰 review-afe4e27f)", () => {
  const S = (conditions: unknown[]) => ({
    conditions, humanCheck: [] as string[], benefitSummary: "", supportAmountText: "",
    aiSummary: { purpose: "", target: "", scale: "", scaleItems: [] }, documents: [], verified: false, industryScope: "all", regionScope: "all",
  }) as never;
  const grade = (conditions: unknown[], p: object, title = "지원사업 모집") => matchAnnouncement(S(conditions), p, NOW, { title }).grade;
  it("값은 「서울」이어도 원문에 광진구 제한이 있으면 영등포 회사에 신청 가능이 아니다", () => {
    expect(grade([{ key: "region", op: "in", value: ["서울"], rawText: "서울특별시 광진구 소재 사업장", machineReadable: true }], { region: "서울", regionSigungu: "영등포구" })).toBe("uncertain");
  });
  it("제목의 시군구 약칭(「수원 관내」)도 막는다", () => {
    expect(grade([{ key: "region", op: "in", value: ["경기"], rawText: "경기", machineReadable: true }], { region: "경기", regionSigungu: "안양시" }, "[경기] 수원 관내 소상공인 경영개선 지원사업")).toBe("uncertain");
  });
  it("「비금속」 업종은 「금속」 조건으로 신청 가능이 아니다", () => {
    expect(grade([{ key: "industry", op: "in", value: ["금속"], rawText: "금속 가공업 사업자", machineReadable: true }], { industry: "비금속 광물제품 제조업" })).toBe("uncertain");
  });
  // 2026-09-24(16차 리뷰): 업종 조건이 있는 공고는 글자 대조로 확정하지 않는다 — 항상 사람 확인(가능 금지).
  it("업종 조건이 있으면 「금속가공업」 회사여도 가능이 아니라 애매", () => {
    expect(grade([{ key: "industry", op: "in", value: ["금속"], rawText: "금속 가공업 사업자", machineReadable: true }], { industry: "금속가공업" })).toBe("uncertain");
  });
  it("「중소기업」은 「소기업」 조건으로 신청 가능이 아니다", () => {
    expect(grade([
      { key: "companyScale", op: "in", value: ["소기업"], rawText: "소기업에 한함", machineReadable: true },
      { key: "region", op: "in", value: ["서울"], rawText: "서울", machineReadable: true },
    ], { companyScale: "중소기업", region: "서울" })).toBe("uncertain");
  });
});

describe("targetValuesInDictionary — 대상 유형·분야 값이 사전 이름일 때만 기계 대조(2026-11-23 NO.789 후속)", () => {
  it.each([
    ["targetOrg", ["사회적기업", "협동조합"], true],
    ["targetOrg", ["예비창업자"], true],
    ["targetOrg", ["중소기업"], false],
    ["targetOrg", ["사회적기업", "대학"], false],
    ["targetOrg", [], false],
    ["targetOrg", true, false],
    ["targetSector", ["식품", "농림어업"], true],
    ["targetSector", ["제약"], false],
    ["industry", ["식품"], false],
  ])("%s %j → %s", (key, value, want) => {
    expect(targetValuesInDictionary(key as string, value)).toBe(want);
  });
});
