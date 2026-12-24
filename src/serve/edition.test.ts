import { describe, expect, it } from "vitest";
import {
  compareEditions,
  editionKeyOf,
  editionYearOf,
  pickPreviousEdition,
  type EditionSide,
  type EditionTitleRow,
} from "./edition";

const 융자_새 = "2027년도 중소기업 정책자금 융자계획 공고";
const 융자_작년 = "2026년 중소기업 정책자금 융자계획 변경 공고";
const 상담회_새 = "[경남] 2027년 1차 수출상담회 참가기업 모집 공고";
const 상담회_작년 = "[경남] 2026년 3차 수출상담회 참가기업 모집";
const 창조_새 = "1인 창조기업 지원센터 2027년 입주기업 모집";
const 창조_작년 = "1인 창조기업 지원센터 2026년 입주기업 모집";

describe("editionYearOf — 제목의 판 연도", () => {
  it.each([
    [융자_새, 2027],
    [융자_작년, 2026],
    [상담회_새, 2027],
    [상담회_작년, 2026],
    [창조_새, 2027],
    ["'27년 스마트공장 보급 사업 공고", 2027],
    ["’27년 탄소중립 설비 지원사업 공고", 2027],
    ["2026~2027년 산학협력 사업 공고", 2027],
    ["3차원 측정 장비 지원 2027년 공고", 2027],
    ["2027 수출바우처 지원사업 참여기업 모집", 2027],
    ["2026년 12월 접수 후 2027년 시행 지원사업", 2027],
  ])("%s → %i", (title, year) => {
    expect(editionYearOf(title)).toBe(year);
  });

  it.each([
    "2026년 12월 소상공인 교육 안내",
    "(~2027. 1. 15.) 청년 창업 지원사업 공고",
    "(～2027.1.15) 청년 창업 지원사업 공고",
    "2023년 창업 지원사업 공고",
    "소상공인 경영환경 개선사업 모집",
  ])("%s → 연도 없음", (title) => {
    expect(editionYearOf(title)).toBeNull();
  });

  it("300자 뒤의 연도는 보지 않는다", () => {
    expect(editionYearOf(`${"가".repeat(300)} 2027년 공고`)).toBeNull();
  });
});

describe("editionKeyOf — 해가 바뀌어도 같은 열쇠", () => {
  it.each([
    [융자_새, "중소기업정책자금융자"],
    [융자_작년, "중소기업정책자금융자"],
    [상담회_새, "경남수출상담회"],
    [상담회_작년, "경남수출상담회"],
    [창조_새, "1인창조기업지원센터입주기업"],
    ["3차원 측정 장비 지원 2027년 공고", "3차원측정장비지원"],
    ["(~2027. 1. 15.) 청년 창업 지원사업 공고", "청년창업지원사업"],
    ["청년 창업 지원사업 (2027. 1. 1.(금) ~ 1. 31.)", "청년창업지원사업"],
    ["2027년 상반기 긴급 경영안정자금 추가 모집 공고", "경영안정자금"],
    ["2027년 1/4분기 소상공인 정책자금 접수 안내", "소상공인정책자금"],
    ["2027년 제2차 수출바우처 지원사업 수혜기업 모집", "수출바우처지원사업"],
    ["2027년 3월분 고용장려금 지원 신청 안내", "고용장려금지원"],
    ["'27년 5기 청년창업사관학교 입교생 모집", "청년창업사관학교입교생"],
    ["2027년 SMART 공장 보급 사업 재공고", "smart공장보급사업"],
  ])("%s → %s", (title, key) => {
    expect(editionKeyOf(title)).toBe(key);
  });

  it("여섯 글자보다 짧으면 빈 열쇠", () => {
    expect(editionKeyOf("2027년 창업 지원 모집 공고")).toBe("");
  });
});

const titleRow = (over: Partial<EditionTitleRow> = {}): EditionTitleRow => ({
  id: "prev",
  source: "bizinfo",
  agency: "중소벤처기업부",
  title: 융자_작년,
  structureStatus: "done",
  firstSeenAt: new Date("2026-01-05T00:00:00Z"),
  ...over,
});
const target = (over: Partial<EditionTitleRow> = {}): EditionTitleRow =>
  titleRow({ id: "next", title: 융자_새, firstSeenAt: new Date("2026-12-20T00:00:00Z"), ...over });
/** 출처·기관이 모두 다른 작년 공고. */
const stranger = (title: string): EditionTitleRow => titleRow({ source: "other", agency: "다른기관", title });

const pickedId = (t: EditionTitleRow, candidates: EditionTitleRow[]) => pickPreviousEdition(t, candidates)?.row.id ?? "";

describe("pickPreviousEdition — 작년 판 고르기", () => {
  it("출처가 같으면 source", () => {
    const prev = titleRow({ agency: "다른기관" });
    expect(pickPreviousEdition(target(), [prev])).toEqual({ row: prev, matchedBy: "source" });
  });

  it("출처가 달라도 빈칸 뺀 기관이 같으면 agency", () => {
    const prev = titleRow({ source: "other", agency: "중소 벤처 기업부" });
    expect(pickPreviousEdition(target(), [prev])).toEqual({ row: prev, matchedBy: "agency" });
  });

  it("출처·기관이 달라도 맨 앞 지역이 같으면 region", () => {
    const prev = stranger(상담회_작년);
    expect(pickPreviousEdition(target({ title: 상담회_새 }), [prev])).toEqual({ row: prev, matchedBy: "region" });
  });

  it("출처·기관·지역이 모두 다르면 이름이 같아도 짝이 아니다", () => {
    expect(pickPreviousEdition(target({ title: 창조_새 }), [stranger(창조_작년)])).toBeNull();
  });

  it("기관이 둘 다 비면 기관이 같은 것으로 치지 않는다", () => {
    expect(pickPreviousEdition(target({ agency: "" }), [titleRow({ source: "other", agency: " " })])).toBeNull();
  });

  it("지역이 아닌 머리말([재공고])은 지역으로 치지 않는다", () => {
    const next = target({ title: "[재공고] 2027년 해외 전시회 공동관 참가기업 모집" });
    expect(pickPreviousEdition(next, [stranger("[재공고] 2026년 해외 전시회 공동관 참가기업 모집")])).toBeNull();
  });

  it("연도 차가 정확히 1이 아니면 짝이 아니다", () => {
    const older = titleRow({ title: "2025년 중소기업 정책자금 융자계획 공고" });
    const sameYear = titleRow({ title: "2027년 중소기업 정책자금 융자계획 변경 공고" });
    expect(pickPreviousEdition(target(), [older, sameYear])).toBeNull();
  });

  it("열쇠가 다르거나 비면 짝이 아니다", () => {
    expect(pickPreviousEdition(target(), [titleRow({ title: "2026년 소상공인 정책자금 융자계획 공고" })])).toBeNull();
    const short = titleRow({ title: "2026년 창업 지원 모집 공고" });
    expect(pickPreviousEdition(target({ title: "2027년 창업 지원 모집 공고" }), [short])).toBeNull();
  });

  it("정리 상태가 먼저다 — done, needs_review, 그 밖", () => {
    const pending = titleRow({ id: "c", structureStatus: "pending" });
    const review = titleRow({ id: "b", structureStatus: "needs_review", source: "other" });
    const done = titleRow({ id: "a", structureStatus: "done", source: "other" });
    expect(pickedId(target(), [pending, review, done])).toBe("a");
    expect(pickedId(target(), [pending, review])).toBe("b");
  });

  it("상태가 같으면 출처 같은 것 → 늦게 본 것 → id 순", () => {
    const late = new Date("2026-06-01T00:00:00Z");
    const otherSource = titleRow({ id: "a", source: "other", firstSeenAt: late });
    const early = titleRow({ id: "b" });
    const newer = titleRow({ id: "d", firstSeenAt: late });
    const newerTwin = titleRow({ id: "c", firstSeenAt: late });
    expect(pickedId(target(), [otherSource, early])).toBe("b");
    expect(pickedId(target(), [early, newer])).toBe("d");
    expect(pickedId(target(), [newer, newerTwin])).toBe("c");
  });
});

const cond = (key: string, rawText: string) => ({ key, op: "in", value: ["값"], rawText, machineReadable: false });
const structure = (conditions: unknown[], documents: string[] = []) => ({ conditions, documents });
const side = (over: Partial<EditionSide> = {}): EditionSide => ({
  applyStart: null,
  applyEnd: null,
  applyPeriodText: "",
  targetText: "",
  amountText: "",
  rateText: "",
  benefitText: "",
  structure: structure([]),
  structureStatus: "done",
  ...over,
});

describe("compareEditions — 달라진 점", () => {
  it("글 칸 — 띄어쓰기·쉼표만 다르면 same, 한쪽만 있으면 added·removed, 둘 다 없으면 줄이 없다", () => {
    const { rows } = compareEditions(
      side({ targetText: "중소기업, 소상공인", amountText: "최대 1억원", benefitText: "융자" }),
      side({ targetText: "중소기업 소상공인", amountText: "최대 2억원", rateText: "연 2.5%" }),
    );
    expect(rows).toEqual([
      { label: "지원 대상", before: "중소기업, 소상공인", after: "중소기업 소상공인", change: "same" },
      { label: "지원 내용", before: "융자", after: "", change: "removed" },
      { label: "한도", before: "최대 1억원", after: "최대 2억원", change: "changed" },
      { label: "금리", before: "", after: "연 2.5%", change: "added" },
    ]);
  });

  it("접수 기간 — 적힌 글이 먼저, 없으면 시작~끝을 한국 날짜로", () => {
    const { rows } = compareEditions(
      side({ applyPeriodText: "예산 소진 시까지", applyStart: "2026-01-01T00:00:00Z" }),
      side({ applyStart: "2027-01-01T15:00:00Z", applyEnd: new Date("2027-01-31T14:59:59Z") }),
    );
    expect(rows).toEqual([
      { label: "접수 기간", before: "예산 소진 시까지", after: "2027.01.02 ~ 2027.01.31", change: "changed" },
    ]);
  });

  it("조건 — 같은 글은 same, 같은 key 의 닮은 글은 changed, 나머지는 added·removed", () => {
    const { rows, conditionsReady } = compareEditions(
      side({
        structure: structure([
          cond("region", "서울 소재 기업"),
          cond("businessAgeMaxYears", "업력 3년 이하 기업"),
          cond("companyScale", "중소기업기본법상 중소기업"),
        ]),
      }),
      side({
        structureStatus: "needs_review",
        structure: structure([
          cond("companyScale", "중소기업기본법상 중소기업"),
          cond("businessAgeMaxYears", "업력 7년 이하 기업"),
          cond("region", "부산에 본사를 둔 사업자"),
        ]),
      }),
    );
    expect(conditionsReady).toBe(true);
    expect(rows).toEqual([
      { label: "신청 조건", before: "중소기업기본법상 중소기업", after: "중소기업기본법상 중소기업", change: "same" },
      { label: "신청 조건", before: "업력 3년 이하 기업", after: "업력 7년 이하 기업", change: "changed" },
      { label: "신청 조건", before: "", after: "부산에 본사를 둔 사업자", change: "added" },
      { label: "신청 조건", before: "서울 소재 기업", after: "", change: "removed" },
    ]);
  });

  it("key 가 다르면 글이 닮아도 잇지 않는다", () => {
    const { rows } = compareEditions(
      side({ structure: structure([cond("employeeMax", "상시 근로자 10명 이하")]) }),
      side({ structure: structure([cond("employeeMin", "상시 근로자 10명 이상")]) }),
    );
    expect(rows.map((r) => r.change)).toEqual(["added", "removed"]);
  });

  it("한 문장에서 뽑힌 조건 둘은 한 줄이다", () => {
    const text = "서울 소재 업력 3년 이하";
    const both = structure([cond("region", text), cond("businessAgeMaxYears", text)]);
    expect(compareEditions(side({ structure: both }), side({ structure: both })).rows).toHaveLength(1);
  });

  it("서류 — 원문을 고치지 않고, 닮으면 changed", () => {
    const { rows } = compareEditions(
      side({ structure: structure([], ["사업자등록증 사본 1부", "국세 납세증명서"]) }),
      side({ structure: structure([], ["사업자등록증 1부", "4대보험 가입자 명부"]) }),
    );
    expect(rows).toEqual([
      { label: "준비 서류", before: "사업자등록증 사본 1부", after: "사업자등록증 1부", change: "changed" },
      { label: "준비 서류", before: "", after: "4대보험 가입자 명부", change: "added" },
      { label: "준비 서류", before: "국세 납세증명서", after: "", change: "removed" },
    ]);
  });

  it.each([
    ["정리 전", { structureStatus: "pending" }],
    ["정리 실패", { structureStatus: "failed" }],
    ["정리 끝인데 조건 칸이 깨짐", { structure: "깨진 값" }],
  ])("한쪽이 %s 이면 조건·서류 줄을 만들지 않는다", (_name, broken) => {
    const full = side({ amountText: "1억원", structure: structure([cond("region", "서울 소재")], ["신청서"]) });
    for (const result of [compareEditions(full, side(broken)), compareEditions(side(broken), full)]) {
      expect(result.conditionsReady).toBe(false);
      expect(result.rows.map((r) => r.label)).toEqual(["한도"]);
    }
  });
});
