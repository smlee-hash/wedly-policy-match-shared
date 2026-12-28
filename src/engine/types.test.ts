import { describe, it, expect } from "vitest";
import {
  ALL_SOURCES_FAILED_MESSAGE,
  amendedKeysOf,
  announcementsOrderBy,
  attachmentKindOf,
  dedupKeyOf,
  formatPolicyDate,
  isAmendedTitle,
  ledgerLastRunAtAfterSync,
  parseApplyPeriod,
  sourceFetchOutcome,
  syncUserMessage,
} from "./types";

describe("attachmentKindOf — 확장자 형식 판별", () => {
  it("pdf·hwp·hwpx·zip 을 가리고 나머지는 etc", () => {
    expect(attachmentKindOf("공고문.pdf")).toBe("pdf");
    expect(attachmentKindOf("공고문.PDF")).toBe("pdf");
    expect(attachmentKindOf("안내.hwp")).toBe("hwp");
    expect(attachmentKindOf("안내.hwpx")).toBe("hwpx");
    expect(attachmentKindOf("묶음.zip")).toBe("zip");
    expect(attachmentKindOf("표.xlsx")).toBe("etc");
    expect(attachmentKindOf("표.xls")).toBe("etc");
  });
  it("이름이 비면 주소의 확장자를 본다", () => {
    expect(attachmentKindOf("", "https://x.test/a.hwpx?x=1")).toBe("hwpx");
  });
});

describe("attachmentKindOf — 주소 물음표 뒤에서도 확장자를 찾는다", () => {
  it("중기중앙회 download.do 는 경로엔 확장자가 없고 saveFle 값에 .pdf 가 있다", () => {
    expect(attachmentKindOf("", "https://www.kbiz.or.kr/download.do?orgalFle=ebb699&saveFle=178822886143198980.pdf&fleDwnDs=bbsAttachFile&seq=92548")).toBe("pdf");
  });
  it("물음표 뒤 값이 URL 인코딩돼 있어도 푼다", () => {
    expect(attachmentKindOf("", "https://x.test/down?f=%EA%B3%B5%EA%B3%A0%EB%AC%B8.hwpx")).toBe("hwpx");
  });
  it("경로의 확장자가 먼저다 — 물음표 뒤 .zip 이 있어도 경로가 .pdf 면 pdf", () => {
    expect(attachmentKindOf("", "https://x.test/a.pdf?next=b.zip")).toBe("pdf");
  });
  it("어디에도 확장자가 없으면 여전히 etc", () => {
    expect(attachmentKindOf("", "https://ccei.creativekorea.or.kr/json/common/fileDown.download?uuid=2026082415")).toBe("etc");
  });
});

describe("dedupKeyOf — 출처 간 같은 공고 묶기", () => {
  it("공백·괄호·기호 차이를 무시한다", () => {
    expect(dedupKeyOf({ title: "2026년 창업도약패키지 (예비)", agency: "중소벤처기업부" }))
      .toBe(dedupKeyOf({ title: "2026년 창업도약패키지(예비)", agency: "중소벤처기업부" }));
  });
  it("기관이 다르면 다른 키", () => {
    expect(dedupKeyOf({ title: "같은 제목", agency: "A" }))
      .not.toBe(dedupKeyOf({ title: "같은 제목", agency: "B" }));
  });
  // 2026-12-25 — 원래 공고와 「수정 공고」가 관제실에 따로 한 줄씩 나왔다(기업마당 열린 공고 1,047건에서 다섯 쌍).
  it.each([
    ["2026년 현장실습 훈련(시니어인턴십) 참여기업 모집 수정 공고", "2026년 현장실습훈련(시니어인턴십) 참여기업 모집 공고"],
    ["2026년 기업승계 M&A 활성화를 위한 컨설팅 지원사업 시행계획 (변경 공고)", "2026년 기업승계 M&A 활성화를 위한 컨설팅 지원사업 시행계획 공고"],
    ["[경남] 2026년 소상공인 정책자금 운용계획 변경 공고", "[경남] 2026년 소상공인 정책자금 운용계획 공고"],
    ["2026년 수출 지원사업 참여기업 모집 정정공고", "2026년 수출 지원사업 참여기업 모집공고"],
    ["2026년 수출 지원사업 참여기업 모집 연장 공고", "2026년 수출 지원사업 참여기업 모집공고"],
    ["[수정공고] 2026년 수출 지원사업 참여기업 모집 공고", "2026년 수출 지원사업 참여기업 모집 공고"],
    ["[수정공고] 2027년 국제관광박람회 참가기업 등 모집", "2027년 국제관광박람회 참가기업 등 모집"],
    ["(정정) 2026년 수출 지원사업 참여기업 모집 공고", "2026년 수출 지원사업 참여기업 모집 공고"],
    ["2026년 수출 지원사업 참여기업 모집 공고（연장）", "2026년 수출 지원사업 참여기업 모집 공고"],
    ["2026년 수출 지원사업 참여기업 모집 공고(기한 연장)", "2026년 수출 지원사업 참여기업 모집 공고"],
    ["2026년 수출 지원사업(신청기간 연장) 공고", "2026년 수출 지원사업 공고"],
    ["2026년 수출 지원사업 참여기업 모집 공고(신청 기간 연장)", "2026년 수출 지원사업 참여기업 모집 공고"],
    ["2026년 수출 지원사업 참여기업 모집 공고(2차 수정)", "2026년 수출 지원사업 참여기업 모집 공고"],
    ["2026년 수출 지원사업 참여기업 모집 공고(수정, 연장)", "2026년 수출 지원사업 참여기업 모집 공고"],
    ["2026년 수출 지원사업 참여기업 모집(변경) 공고", "2026년 수출 지원사업 참여기업 모집 공고"],
    ["2026년 수출 지원사업 참여기업 모집 공고문(수정)", "2026년 수출 지원사업 참여기업 모집 공고문"],
    ["[부산] (연장) 2026년 수출 지원사업 참여기업 모집", "[부산] 2026년 수출 지원사업 참여기업 모집"],
    ["2026년 중동 특화 긴급 물류바우처 사업 참여기업 수정 공고", "2026년 중동 특화 긴급 물류바우처 사업 참여기업 공고"],
    ["2027년 대한민국 중소기업인대회 유공자 포상 연장 공고", "2027년 대한민국 중소기업인대회 유공자 포상 공고"],
    ["[수정 재공고] 2026년 수출 지원사업", "[재공고] 2026년 수출 지원사업"],
    ["[수정 재공고] 2026년 수출 지원사업 참여기업 모집 재공고", "2026년 수출 지원사업 참여기업 모집 재공고"],
    ["[경기] [수정공고] 2027년 국제관광박람회 참가기업 등 모집", "[경기] 2027년 국제관광박람회 참가기업 등 모집"],
    ["2026년 수출 지원사업 시행계획(변경 공고)(경기도 협약)", "2026년 수출 지원사업 시행계획 공고(경기도 협약)"],
    ["[부산] 소상공인 에너지바우처 지급 신청기간 연장 공고", "[부산] 소상공인 에너지바우처 지급 공고"],
    ["2026년 소상공인 배달 바우처 접수 기간 연장 공고", "2026년 소상공인 배달 바우처 공고"],
    ["2026년 수출 지원사업 모집기간 연장 공고", "2026년 수출 지원사업 모집 공고"],
    ["[대구] 2026년 5차 수혜기업 모집 수정 재공고(광역이음)", "[대구] 2026년 5차 수혜기업 모집 재공고(광역이음)"],
    ["[전남광주] 2026년 육성자금 지원계획 3차 변경 공고", "[전남광주] 2026년 육성자금 지원계획 3차 공고"],
    ["2026년 수출 지원사업 공고(수정)(연장)", "2026년 수출 지원사업 공고"],
    ["[수정공고] 2026년 수출 지원사업 시행계획 (변경 공고)", "2026년 수출 지원사업 시행계획 공고"],
    ["[수정 재공고] 2026년 수출 지원사업 공고(연장 재공고)", "[재공고] 2026년 수출 지원사업 공고"],
    ["[수정 재공고] [부산] (연장) 2026년 수출 지원사업", "[재공고] [부산] 2026년 수출 지원사업"],
    ["2026년 수출 지원사업 시행계획(변경 공고)(연장)", "2026년 수출 지원사업 시행계획 공고"],
    ["2026년 수출 지원사업(재공고)(연장)", "2026년 수출 지원사업(재공고)"],
  ])("고친 공고는 원래 공고와 같은 키다 — %s", (amended, original) => {
    expect(isAmendedTitle(amended)).toBe(true);
    expect(isAmendedTitle(original)).toBe(false);
    expect(dedupKeyOf({ title: amended, agency: "A" })).toBe(dedupKeyOf({ title: original, agency: "A" }));
  });
  it.each([
    ["2026년 수출 지원사업 2차 모집 공고", "2026년 수출 지원사업 모집 공고"],
    ["2026년 수출 지원사업 모집 재공고", "2026년 수출 지원사업 모집 공고"],
    ["2026년 수출 지원사업 추가 모집 공고", "2026년 수출 지원사업 모집 공고"],
    ["성남시 수정구 소상공인 지원 공고", "성남시 소상공인 지원 공고"],
    ["업종 변경 기업 지원사업 공고", "업종 기업 지원사업 공고"],
    ["2026년 지원사업(업종 변경 기업) 공고", "2026년 지원사업 공고"],
    ["2026년 고령자 계속고용장려금(정년연장) 공고", "2026년 고령자 계속고용장려금(정년) 공고"],
    ["2026년 중소기업 지원사업(업종 변경) 공고", "2026년 중소기업 지원사업(업종) 공고"],
    ["2026년 소상공인 특례보증 만기연장 공고", "2026년 소상공인 특례보증 만기 공고"],
    ["2026년 소상공인 특례보증 만기 연장 공고", "2026년 소상공인 특례보증 만기 공고"],
    ["2026년 고용유지지원금 지원기간 연장 공고", "2026년 고용유지지원금 공고"],
    ["2026년 소상공인 정책자금 상환연장 공고", "2026년 소상공인 정책자금 상환 공고"],
    ["2026년 소상공인 특례보증(기한연장) 지원 공고", "2026년 소상공인 특례보증 지원 공고"],
    ["2026년 소상공인 특례보증(기한연장) 공고", "2026년 소상공인 특례보증 공고"],
    ["[기한연장] 2026년 소상공인 특례보증 공고", "2026년 소상공인 특례보증 공고"],
    ["2026년 소상공인 특례보증(기한연장 공고)", "2026년 소상공인 특례보증 공고"],
    ["2026년 창업보육센터 입주기업(연장) 모집 공고", "2026년 창업보육센터 입주기업 모집 공고"],
    ["2026년 창업보육센터 입주기업(기간연장) 모집 공고", "2026년 창업보육센터 입주기업 모집 공고"],
    ["2026년 산업단지 입주계약(변경) 공고", "2026년 산업단지 입주계약 공고"],
    ["2026년 소상공인 특례보증(만기) 연장 공고", "2026년 소상공인 특례보증(만기) 공고"],
    ["2026년 고령자 계속고용장려금(정년) 연장 공고", "2026년 고령자 계속고용장려금(정년) 공고"],
    ["2026년 창업보육센터 입주기업 연장 공고", "2026년 창업보육센터 입주기업 공고"],
    ["2026년 고용유지지원금 지원 연장 공고", "2026년 고용유지지원금 지원 공고"],
    ["2026년 이차보전 사업 연장 공고", "2026년 이차보전 사업 공고"],
    ["2026년 수출 지원사업 사전신청 기간 연장 공고", "2026년 수출 지원사업 사전공고"],
    ["2026년 수출 지원사업 재신청 기간 연장 공고", "2026년 수출 지원사업 재공고"],
    ["2026년 수출 지원사업 사전 신청기간 연장 공고", "2026년 수출 지원사업 사전 공고"],
    ["2026년 수출 지원사업 사전 접수 기간 연장 공고", "2026년 수출 지원사업 사전 공고"],
    ["2026년 수출 지원사업 예비 신청기간 연장 공고", "2026년 수출 지원사업 예비 공고"],
    ["2026년 수출 지원사업 재 신청기간 연장 공고", "2026년 수출 지원사업 재공고"],
  ])("새로 여는 회차나 다른 사업은 묶지 않는다 — %s", (title, other) => {
    expect(isAmendedTitle(title)).toBe(false);
    expect(dedupKeyOf({ title, agency: "A" })).not.toBe(dedupKeyOf({ title: other, agency: "A" }));
  });
});

it("다시 연 공고를 고친 것은 처음 공고가 아니라 다시 연 공고와 묶인다 — 「신소재」의 재는 다시 연다는 말이 아니다", () => {
  const key = (title: string) => dedupKeyOf({ title, agency: "A" });
  expect(key("2026년 신소재 공고 [수정 재공고]")).not.toBe(key("2026년 신소재 공고"));
  expect(key("[수정 재공고] 2026년 신소재 지원 재공고")).toBe(key("2026년 신소재 지원 재공고"));
});

it("「신소재 신청기간 연장 공고」의 재는 다시 연다는 말이 아니라 원래 공고와 묶인다", () => {
  const key = (title: string) => dedupKeyOf({ title, agency: "A" });
  expect(key("2026년 신소재 신청기간 연장 공고")).toBe(key("2026년 신소재 공고"));
});

it("고친 표시를 걷어내도 이름에 든 「기한연장」은 남는다", () => {
  const key = (title: string) => dedupKeyOf({ title, agency: "A" });
  expect(key("[수정 재공고] [기한연장] 2026년 소상공인 특례보증 공고")).toBe(key("[재공고] [기한연장] 2026년 소상공인 특례보증 공고"));
  expect(key("2026년 소상공인 특례보증(수정 공고)(기한연장 공고)")).not.toBe(key("2026년 소상공인 특례보증 공고"));
});

describe("amendedKeysOf — 고친 공고의 묶는 키가 규칙이 바뀌며 어떻게 달라졌나", () => {
  const now = "2026년수출지원사업공고|중소벤처기업부";
  it.each(["2026년 수출 지원사업 수정 공고", "2026년 수출 지원사업 공고(정정)"])("옛 키로 저장된 줄도 새 키로 저장된 줄도 같은 짝을 준다 — %s", (title) => {
    const former = `${title.replace(/[\s()]/g, "")}|중소벤처기업부`;
    expect(dedupKeyOf({ title, agency: "중소벤처기업부" })).toBe(now);
    expect(amendedKeysOf({ title, dedupKey: former })).toEqual({ now, former });
    expect(amendedKeysOf({ title, dedupKey: now })).toEqual({ now, former });
  });
  it("제목이 잘려 줄마다 다른 키(#번호)를 쓰는 줄은 번호를 지킨다", () => {
    expect(amendedKeysOf({ title: "수출 지원 수정 공고", dedupKey: "수출지원수정공고|기관#77" }))
      .toEqual({ now: "수출지원공고|기관#77", former: "수출지원수정공고|기관#77" });
  });
  it("고친 공고가 아니거나 제목에서 나온 키가 아니면 짝이 없다", () => {
    expect(amendedKeysOf({ title: "수출 지원 공고", dedupKey: "수출지원공고|기관" })).toBeNull();
    expect(amendedKeysOf({ title: "수출 지원 수정 공고", dedupKey: "다른이름|기관" })).toBeNull();
    expect(amendedKeysOf({ title: "수출 지원 수정 공고", dedupKey: "" })).toBeNull();
  });
});

describe("parseApplyPeriod — 신청기간 원문 → 한국시간 하루", () => {
  it("시작은 KST 00:00(UTC 전날 15:00), 끝은 KST 23:59:59(UTC 14:59:59)", () => {
    const r = parseApplyPeriod("20260801 ~ 20260930");
    expect(r.start?.toISOString()).toBe("2026-07-31T15:00:00.000Z");
    expect(r.end?.toISOString()).toBe("2026-09-30T14:59:59.000Z");
  });
  it("YYYY-MM-DD ~ YYYY-MM-DD 도 같은 KST 하루 끝", () => {
    const r = parseApplyPeriod("2026-08-01 ~ 2026-09-30");
    expect(r.start?.toISOString()).toBe("2026-07-31T15:00:00.000Z");
    expect(r.end?.toISOString()).toBe("2026-09-30T14:59:59.000Z");
  });
  it("YYYY.MM.DD~YYYY.MM.DD(보조금24 새출발기금 등) 점 구분자도 읽는다", () => {
    const r = parseApplyPeriod("2022.10.04~2026.12.31");
    expect(r.start?.toISOString()).toBe("2022-10-03T15:00:00.000Z");
    expect(r.end?.toISOString()).toBe("2026-12-31T14:59:59.000Z");
    expect(parseApplyPeriod("2022-10.04~2026.12.31")).toEqual({ start: null, end: null });
  });
  it("상시·예산소진은 날짜 없음(원문 보존은 호출자 몫)", () => {
    expect(parseApplyPeriod("예산 소진시까지")).toEqual({ start: null, end: null });
  });
  it("존재하지 않는 날짜는 자동 보정하지 않고 null", () => {
    const r = parseApplyPeriod("2026-02-31 ~ 2026-09-30");
    expect(r.start).toBeNull();
    expect(r.end?.toISOString()).toBe("2026-09-30T14:59:59.000Z");
  });
  it("끝 날짜가 없으면 시작만 두고 끝은 null", () => {
    const r = parseApplyPeriod("2026-08-01 ~ 2026-02-31");
    expect(r.start?.toISOString()).toBe("2026-07-31T15:00:00.000Z");
    expect(r.end).toBeNull();
  });
  it("양쪽이 달력에 없으면 둘 다 null", () => {
    expect(parseApplyPeriod("2026-02-31 ~ 2026-04-31")).toEqual({ start: null, end: null });
  });
  it("윤년 2월 29일은 허용하고 평년은 null", () => {
    const leap = parseApplyPeriod("2024-02-29 ~ 2024-02-29");
    expect(leap.start?.toISOString()).toBe("2024-02-28T15:00:00.000Z");
    expect(leap.end?.toISOString()).toBe("2024-02-29T14:59:59.000Z");
    expect(parseApplyPeriod("2026-02-29 ~ 2026-02-29")).toEqual({ start: null, end: null });
  });
  it("화면용 날짜는 UTC가 아니라 한국 달력", () => {
    const r = parseApplyPeriod("2026-08-01 ~ 2026-09-30");
    expect(formatPolicyDate(r.start)).toBe("2026.08.01");
    expect(formatPolicyDate(r.end)).toBe("2026.09.30");
  });
});

describe("announcementsOrderBy — 정렬 분기", () => {
  it("모집중은 마감 임박순", () => {
    expect(announcementsOrderBy("open")).toEqual([
      { applyEnd: { sort: "asc", nulls: "last" } },
      { lastSeenAt: "desc" },
    ]);
  });
  it("마감·전체는 최근 수집순", () => {
    expect(announcementsOrderBy("closed")).toEqual([{ lastSeenAt: "desc" }]);
    expect(announcementsOrderBy("all")).toEqual([{ lastSeenAt: "desc" }]);
  });
});

describe("sourceFetchOutcome — 출처 실패 판정", () => {
  it("전부 실패", () => {
    expect(sourceFetchOutcome([{ error: "timeout" }])).toBe("all-failed");
  });
  it("일부 실패", () => {
    expect(sourceFetchOutcome([{ error: "down" }, { error: undefined }])).toBe("partial");
  });
  it("전부 성공", () => {
    expect(sourceFetchOutcome([{}])).toBe("ok");
  });
  it("출처 목록이 비면 전부 실패로 본다", () => {
    expect(sourceFetchOutcome([])).toBe("all-failed");
  });
});

describe("장부 되돌림 · 알림 문구", () => {
  const nowIso = "2026-08-22T03:00:00.000Z";
  it("모든 출처 실패면 이전 실행 시각을 유지한다", () => {
    expect(ledgerLastRunAtAfterSync("2026-08-01T00:00:00.000Z", [{ error: "x" }], nowIso))
      .toBe("2026-08-01T00:00:00.000Z");
  });
  it("이전 값이 없고 전부 실패면 빈 시각(다음 틱에 재시도)", () => {
    expect(ledgerLastRunAtAfterSync(undefined, [{ error: "x" }], nowIso)).toBe("");
  });
  it("일부·전부 성공이면 이번 시각을 기록한다", () => {
    expect(ledgerLastRunAtAfterSync("old", [{}], nowIso)).toBe(nowIso);
    expect(ledgerLastRunAtAfterSync("old", [{ error: "x" }, {}], nowIso)).toBe(nowIso);
  });
  it("알림 문구", () => {
    expect(syncUserMessage([{ error: "x" }])).toBe(ALL_SOURCES_FAILED_MESSAGE);
    expect(syncUserMessage([{ error: "x" }, {}])).toBe("새로 받아왔습니다 — 일부 출처 실패");
    expect(syncUserMessage([{}])).toBe("새로 받아왔습니다");
  });
});
