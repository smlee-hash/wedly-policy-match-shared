import { describe, expect, it } from "vitest";
import { UNREADABLE_STRUCTURE_NOTE } from "../engine/match-engine";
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
    ["(~2027. 1. 15.) 청년 창업 지원사업 공고", "청년창업지원"],
    ["청년 창업 지원사업 (2027. 1. 1.(금) ~ 1. 31.)", "청년창업지원"],
    ["2027년 상반기 긴급 경영안정자금 추가 모집 공고", "긴급경영안정자금"],
    ["2027년 1/4분기 소상공인 정책자금 접수 안내", "소상공인정책자금"],
    ["2027년 제2차 수출바우처 지원사업 수혜기업 모집", "수출바우처지원"],
    ["2027년 3월분 고용장려금 지원 신청 안내", "고용장려금지원"],
    ["'27년 5기 청년창업사관학교 입교생 모집", "청년창업사관학교입교생"],
    ["2027년 SMART 공장 보급 사업 재공고", "smart공장보급"],
    ["「Mobile World Congress 2027 (MWC 2027)」 전시관 참가기업 모집", "mobileworldcongressmwc전시관"],
    ["CES2027 경상북도 공동관 참가기업 추가모집 공고", "ces경상북도공동관"],
    ["2026 ~ 2027년 절충교역 대상사업(예상) 공고", "절충교역대상사업예상"],
    ["2027년 1차 협력사 품질혁신 지원 공고", "1차협력사품질혁신지원"],
    ["2027년 6차 산업 창업 지원 공고", "6차산업창업지원"],
    ["[수정공고] 2027년 국제관광박람회 참가기업 등 모집", "국제관광박람회"],
  ])("%s → %s", (title, key) => {
    expect(editionKeyOf(title)).toBe(key);
  });

  it.each([
    ["소상공인 정책자금 융자지원 계획 공고", "소상공인 정책자금 융자지원계획 공고"],
    ["대ㆍ중소기업 상생협력 지원", "대·중소기업 상생협력 지원"],
    ["글로벌 액셀러레이팅 수시모집 공고", "글로벌 액셀러레이팅 모집"],
    ["해외 인턴십 운영 사업 안내", "해외 인턴십 운영 공고"],
  ])("해마다 달리 쓰는 말만 다르면 같은 열쇠 — %s", (next, prev) => {
    expect(editionKeyOf(`2027년 ${next}`)).toBe(editionKeyOf(`2026년 ${prev}`));
    expect(editionKeyOf(next)).not.toBe("");
  });

  it.each([
    ["긴급 경영안정자금 지원", "경영안정자금 지원"],
    ["제633호 창업기획자 등록", "제634호 창업기획자 등록"],
    ["자동차산업 유공자 포상", "조선산업 유공자 포상"],
  ])("다른 사업은 다른 열쇠 — %s", (one, other) => {
    expect(editionKeyOf(`2027년 ${one} 공고`)).not.toBe(editionKeyOf(`2026년 ${other} 공고`));
  });

  it("여섯 글자보다 짧으면 빈 열쇠", () => {
    expect(editionKeyOf("2027년 창업 지원 모집 공고")).toBe("");
    expect(editionKeyOf("2027년 AI 지원 모집 공고")).toBe("");
  });
  it("영문 이름은 세 글자부터 이름으로 본다", () => {
    expect(editionKeyOf("CES 2027 참가기업 모집")).toBe("ces");
  });
  it("괄호 속이 이름이면 지우지 않는다", () => {
    expect(editionKeyOf("2027년 희망리턴패키지(재창업) 모집 공고")).toBe("희망리턴패키지재창업");
    expect(editionKeyOf("2027년 희망리턴패키지 모집 공고(수정, 연장)")).toBe("희망리턴패키지");
  });
  it("괄호로 붙인 수시·상시는 이름이 아니다", () => {
    expect(editionKeyOf("2027년도 양자산업협력사업 시행계획 공고(수시)")).toBe("양자산업협력");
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
  it("출처와 기관이 같으면 source", () => {
    const prev = titleRow();
    expect(pickPreviousEdition(target(), [prev])).toEqual({ row: prev, matchedBy: "source" });
  });

  it("한 수집원에 있는 다른 기관의 같은 이름 공고는 짝이 아니다", () => {
    const title = "중소기업 육성기금 융자 지원 공고";
    const next = target({ agency: "강남구", title: `2027년 ${title}` });
    expect(pickPreviousEdition(next, [titleRow({ agency: "송파구", title: `2026년 ${title}` })])).toBeNull();
  });

  it("기관 이름의 (재)·재단법인 표기는 같은 기관으로 본다", () => {
    const prev = titleRow({ agency: "인천테크노파크" });
    expect(pickPreviousEdition(target({ agency: "(재)인천테크노파크" }), [prev])).toEqual({ row: prev, matchedBy: "source" });
  });

  it("기관이 둘 다 비면 같은 수집원일 때만 짝이다", () => {
    const prev = titleRow({ agency: "" });
    expect(pickPreviousEdition(target({ agency: "" }), [prev])).toEqual({ row: prev, matchedBy: "source" });
  });

  it("출처가 달라도 빈칸 뺀 기관이 같으면 agency", () => {
    const prev = titleRow({ source: "other", agency: "중소 벤처 기업부" });
    expect(pickPreviousEdition(target(), [prev])).toEqual({ row: prev, matchedBy: "agency" });
  });

  it("출처·기관이 달라도 맨 앞 지역이 같으면 region", () => {
    const prev = stranger(상담회_작년);
    expect(pickPreviousEdition(target({ title: 상담회_새 }), [prev])).toEqual({ row: prev, matchedBy: "region" });
  });

  it("지역만 같은 후보의 기관이 여럿이면 고르지 않는다", () => {
    const one = stranger(상담회_작년);
    const two = { ...stranger(상담회_작년), id: "prev2", agency: "또다른기관" };
    expect(pickPreviousEdition(target({ title: 상담회_새 }), [one, two])).toBeNull();
  });

  it("기관이 같은 후보가 지역만 같은 후보보다 먼저다", () => {
    const sameAgency = titleRow({ id: "same", title: 상담회_작년, structureStatus: "pending" });
    expect(pickedId(target({ title: 상담회_새 }), [stranger(상담회_작년), sameAgency])).toBe("same");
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
const structure = (conditions: unknown[], documents: string[] = [], humanCheck: string[] = []) => ({ conditions, documents, humanCheck });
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
  it("읽기 상태만 적은 줄은 조건으로 견주지 않는다", () => {
    const notes = ["원문 없는 조건이 있음 — 공고문에서 자격 확인 필요", "첨부를 다 읽지 못함 — 조건이 빠졌을 수 있습니다", UNREADABLE_STRUCTURE_NOTE];
    const { rows } = compareEditions(side(), side({ structure: structure([], [], [...notes, "수출 실적이 있는 기업"]) }));
    expect(rows.map((row) => row.after)).toEqual(["수출 실적이 있는 기업"]);
  });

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

  it.each([
    ["기준금리 +0.5%p", "기준금리 −0.5%p", "changed"],
    ["1~2억원", "12억원", "changed"],
    ["1.5억원", "15억원", "changed"],
    ["만 19세~39세", "만 19세 - 39세", "same"],
    ["1억원 ~ 2억원", "1억원∼2억원", "same"],
    ["- 최대 1,000만원.", "최대 1000만원", "same"],
  ])("부호와 범위는 지우지 않는다 — %s ↔ %s", (before, after, change) => {
    expect(compareEditions(side({ amountText: before }), side({ amountText: after })).rows.map((r) => r.change)).toEqual([change]);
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
      { label: "기업 규모", before: "중소기업기본법상 중소기업", after: "중소기업기본법상 중소기업", change: "same" },
      { label: "업력", before: "업력 3년 이하 기업", after: "업력 7년 이하 기업", change: "changed" },
      { label: "지역", before: "", after: "부산에 본사를 둔 사업자", change: "added" },
      { label: "지역", before: "서울 소재 기업", after: "", change: "removed" },
    ]);
  });

  it("key 가 다르면 글이 닮아도 잇지 않는다", () => {
    const { rows } = compareEditions(
      side({ structure: structure([cond("employeeMax", "상시 근로자 10명 이하")]) }),
      side({ structure: structure([cond("employeeMin", "상시 근로자 10명 이상")]) }),
    );
    expect(rows.map((r) => r.change)).toEqual(["added", "removed"]);
  });

  it("사람 확인 칸으로 옮겨 간 조건은 없어진 것이 아니다", () => {
    const { rows } = compareEditions(
      side({ structure: structure([cond("region", "서울 소재 기업"), cond("businessAgeMaxYears", "업력 3년 이하 기업")]) }),
      side({ structure: structure([], [], ["서울 소재 기업", "업력 7년 이하 기업", "첨부 원문 확인 필요: 공고문.hwp"]) }),
    );
    expect(rows).toEqual([
      { label: "지역", before: "서울 소재 기업", after: "서울 소재 기업", change: "same" },
      { label: "업력", before: "업력 3년 이하 기업", after: "업력 7년 이하 기업", change: "changed" },
    ]);
  });

  it("읽기 상태를 적은 줄은 조건으로 세지 않는다", () => {
    const notes = ["첨부를 다 읽지 못함 — 조건이 빠졌을 수 있습니다", "자격조건을 본문에서 못 찾음 — 원문·첨부 확인"];
    const { rows, conditionsReady } = compareEditions(side(), side({ structure: structure([], [], notes) }));
    expect({ rows, conditionsReady }).toEqual({ rows: [], conditionsReady: true });
  });

  it("한 문장에서 뽑힌 조건 둘은 한 줄이다", () => {
    const text = "서울 소재 업력 3년 이하";
    const both = structure([cond("region", text), cond("businessAgeMaxYears", text)]);
    expect(compareEditions(side({ structure: both }), side({ structure: both })).rows).toHaveLength(1);
  });

  it.each([
    ["상한·하한이 한 문장이면 하나로", ["businessAgeMinYears", "businessAgeMaxYears"], "업력"],
    ["이름이 둘이면 나란히", ["region", "businessAgeMaxYears"], "지역·업력"],
    ["셋을 넘으면 묶어서", ["region", "industry", "employeeMax"], "신청 조건"],
    ["어느 조건인지 모르면", ["other"], "신청 조건"],
    ["모르는 key 는 아는 것만", ["앞으로 생길 key", "region"], "지역"],
  ])("조건 줄 이름 — %s", (_name, keys, label) => {
    const next = side({ structure: structure(keys.map((key) => cond(key, "한 문장에 적힌 조건"))) });
    expect(compareEditions(side(), next).rows.map((r) => r.label)).toEqual([label]);
  });

  it("서류 — 원문을 고치지 않고, 닮으면 changed", () => {
    const { rows } = compareEditions(
      side({ structure: structure([], ["사업자등록증 사본 1부", "국세 납세증명서"]) }),
      side({ structure: structure([], ["사업자등록증 1부", "4대보험 가입자 명부"]) }),
    );
    expect(rows).toEqual([
      { label: "필요 서류", before: "사업자등록증 사본 1부", after: "사업자등록증 1부", change: "changed" },
      { label: "필요 서류", before: "", after: "4대보험 가입자 명부", change: "added" },
      { label: "필요 서류", before: "국세 납세증명서", after: "", change: "removed" },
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
