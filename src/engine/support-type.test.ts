import { describe, expect, it } from "vitest";
import {
  groupSupportType,
  supportFirst,
  supportTypeOf,
  verifySupportType,
  SUPPORT_TYPES,
  SUPPORT_TYPE_LABEL,
  SUPPORT_TYPE_RANK,
  type SupportType,
} from "./support-type";

const verify = (answer: unknown, evidence: unknown, text: string, title = "2026년 소상공인 지원사업 공고") =>
  verifySupportType({ answer, evidence, title, text }).supportType;

describe("지원 형태 값·이름표·순위", () => {
  it("요청 글의 이름 네 가지와 순서를 그대로 쓴다", () => {
    expect(SUPPORT_TYPES.map((t) => SUPPORT_TYPE_LABEL[t])).toEqual([
      "자부담 없는 현금 지원",
      "자부담 있는 현금 지원",
      "지원 방식 확인 필요",
      "입주·교육 등 (현금 외)",
    ]);
    expect(SUPPORT_TYPES.map((t) => SUPPORT_TYPE_RANK[t])).toEqual([0, 1, 2, 3]);
  });

  it("무상지원금이 아니면 값이 있어도 null, 무상지원금인데 값이 없거나 모르는 값이면 확인 필요", () => {
    expect(supportTypeOf("정책자금", "cashFree")).toBeNull();
    expect(supportTypeOf(null, "cashFree")).toBeNull();
    expect(supportTypeOf("무상지원금", "cashFree")).toBe("cashFree");
    for (const v of ["", null, undefined, "무엇"]) expect(supportTypeOf("무상지원금", v)).toBe("unknown");
  });
});

describe("묶음 값", () => {
  it.each<[unknown[], string]>([
    [["cashShared", "cashFree"], "cashShared"], // 대표가 정리됐으면 대표 값
    [["unknown", "cashFree"], "unknown"], // 「확인 필요」도 정리된 값 — 다른 수집본으로 올리지 않는다
    [["", "cashFree"], "cashFree"], // 대표가 정리 전이면 묶음 안 정리된 공고
    [[undefined, "unknown", "nonCash"], "nonCash"],
    [["", "cashFree", "cashShared"], "unknown"], // 서로 다르면 고르지 않는다
    [["", "unknown"], "unknown"],
    [["", undefined], ""],
    [[], ""],
  ])("%j → %s", (values, want) => expect(groupSupportType(values)).toBe(want));
});

describe("무상지원금 줄 다시 앉히기", () => {
  type Row = { id: string; support: SupportType | null; tail?: number };
  const order = (rows: Row[]) => supportFirst(rows, (r) => r).map((r) => r.id);

  it("다른 분야 줄의 자리는 그대로, 무상지원금끼리만 형태 순으로 바뀐다", () => {
    const rows: Row[] = [
      { id: "자금1", support: null },
      { id: "입주", support: "nonCash" },
      { id: "고용", support: null },
      { id: "부담", support: "cashShared" },
      { id: "모름", support: "unknown" },
      { id: "무부담", support: "cashFree" },
      { id: "자금2", support: null },
    ];
    expect(order(rows)).toEqual(["자금1", "무부담", "고용", "부담", "모름", "입주", "자금2"]);
  });

  it("같은 형태는 들어온 순서를 지키고, 두 번 불러도 같다", () => {
    const rows: Row[] = [
      { id: "a", support: "cashShared" },
      { id: "b", support: "cashFree" },
      { id: "c", support: "cashShared" },
      { id: "d", support: "cashFree" },
    ];
    const once = supportFirst(rows, (r) => r);
    expect(once.map((r) => r.id)).toEqual(["b", "d", "a", "c"]);
    expect(supportFirst(once, (r) => r)).toEqual(once);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("새 칸을 모르는 옛 응답(undefined)은 자리를 지킨다", () => {
    const rows = [{ id: "옛것" }, { id: "입주", support: "nonCash" as const }, { id: "무부담", support: "cashFree" as const }];
    expect(supportFirst(rows, (r) => ({ support: (r as { support?: SupportType }).support as SupportType | null })).map((r) => r.id)).toEqual([
      "옛것",
      "무부담",
      "입주",
    ]);
  });

  it("뒤로 미룬 줄(정리 전·해당 없음)은 형태가 좋아도 앞으로 나오지 않는다", () => {
    expect(
      order([
        { id: "입주", support: "nonCash" },
        { id: "해당없음", support: "cashFree", tail: 2 },
        { id: "정리전", support: "unknown", tail: 1 },
        { id: "부담", support: "cashShared" },
      ]),
    ).toEqual(["부담", "입주", "정리전", "해당없음"]);
  });
});

describe("AI 답 검증 — 자부담 없는 현금 지원은 근거가 분명할 때만", () => {
  it.each<[string, string, string]>([
    ["자부담 없음", "업체당 최대 300만원 지원 (자부담 없음)", "자부담 없음"],
    ["콜론·조사", "지원금 200만원, 자부담금: 면제", "자부담금: 면제"],
    ["0%", "보조 100%, 자부담 0%", "자부담 0%"],
    ["전액 지원", "점포 환경개선 비용을 전액 지원합니다", "비용을 전액 지원"],
    ["100% 지원", "공급가액의 100% 지원, 업체당 100만원", "공급가액의 100% 지원"],
    ["장려금", "신규 채용 시 장려금 1인당 60만원 지급", "장려금 1인당 60만원"],
    ["상금", "대상 1팀 상금 1,000만원", "상금 1,000만원"],
    ["정액 지급", "업체당 50만원 정액 지급", "50만원 정액 지급"],
    ["세금만 업체 몫", "자부담 없음. 단, 부가세는 기업 부담", "자부담 없음"],
    ["비즈매칭은 돈 얘기가 아니다", "바이어 비즈매칭 제공, 자부담 없이 200만원 지원금 지급", "자부담 없이 200만원 지원금 지급"],
    ["우선 선정 비율은 부담이 아니다", "지역기업 30% 우선 선정, 전액 지원", "전액 지원"],
  ])("남긴다: %s", (_name, text, evidence) => expect(verify("cashFree", evidence, text)).toBe("cashFree"));

  // 접수 중 공고 1,210건을 맞춰 보며 나온 문구 그대로다(2026-12-23).
  it.each<[string, string, string, string]>([
    ["관광객 인센티브", "2026년 완주군 단체관광객 유치 인센티브 지원사업 공고", "국내ㆍ외 숙박 관광객, 당일 관광객 등 인센티브 지원", "국내ㆍ외 숙박 관광객, 당일 관광객 등 인센티브 지원"],
    ["1인당 월 정해진 돈", "정규직 전환 지원", "전환 근로자 1인당 월 60만원 또는 월 40만원", "전환 근로자 1인당 월 60만원 또는 월 40만원"],
    ["전입 지원금을 상품권으로", "기관·기업체 임직원 전입지원금 지원", "1년간 주소 유지 시 홍성사랑상품권 30만원 지원", "홍성사랑상품권 30만원 지원"],
    ["바우처지만 지역화폐로 지급", "소상공인 에너지바우처 지급", "제외: 담배 도매업(전자담배 등) 포함. 1인당 부산지역화폐 동백전 정책지원금 20만원 지원", "1인당 부산지역화폐 동백전 정책지원금 20만원 지원"],
    ["비용의 100%", "마케팅(홍보)지원 사업", "BI, CI 리브랜딩 등 제작지원 제작비용의 100%(최대 100만원)", "제작비용의 100%(최대 100만원)"],
    ["정부지원 연구비 전액(100%)", "여성과학기술인 연구협력 지원 사업", "전액(100%) 정부지원연구개발비 지원", "전액(100%) 정부지원연구개발비 지원"],
    ["카드 매출액의 0.4%", "소상공인 카드수수료 지원사업", "2025년도 카드 매출액의 0.4% 지원 (최대 40만원, 최소 5만원)", "카드 매출액의 0.4% 지원"],
    ["필수 요건 아님·부가세만 업체 몫", "부산 그로우업 지원사업", "기업 자부담금 필수 요건 아님. 단, 부가세는 지원하지 않으므로 자부담", "기업 자부담금 필수 요건 아님"],
    ["보험의 기업부담금은 매칭이 아니다", "방산분야 직무 체험형 인턴십 참여기업 모집", "인턴 1인당 2,000천원 지원 (산재보험 기업부담금 포함)", "인턴 1인당 2,000천원 지원"],
    ["재원표의 줄표는 없음", "GAP 안정성 분석 지원사업", "재원구성(%) 국고 50 지방비 50 융자 - 자부담 -", "국고 50 지방비 50 융자 - 자부담 -"],
    ["경진대회에서 주는 돈", "청년창업 경진대회", "창업지원금 총 19,000천원 지원 (3개팀)", "창업지원금 총 19,000천원 지원 (3개팀)"],
  ])("남긴다(운영 문구): %s", (_name, title, text, evidence) =>
    expect(verify("cashFree", evidence, text, title)).toBe("cashFree"));

  it.each<[string, string, string]>([
    ["보조 50%·자부담 50%", "보조 50%, 자부담 50%", "지원금 500만원"],
    ["사업비 80% 이내 지원", "총사업비의 80% 이내 지원, 최대 2천만원", "최대 2천만원 지원"],
    ["지원율 70%", "지원율 : 최대 70%", "지원금 지급"],
    ["임차료 절반", "월 임차료의 50% 지원", "임차료 지원"],
    ["크기가 앞에 온다", "총 사업비 중 20% 이상 자부담", "사업비 지원"],
    ["앞 줄의 보험 얘기에 가리지 않는다", "지원대상: 고용보험 가입 기업\n자부담 20%\n채용 장려금 50만원 지급", "채용 장려금 50만원 지급"],
    ["같은 줄의 보험 가입 조건에도 가리지 않는다", "산재보험 가입 기업, 자부담 20%", "장려금 50만원 지급"],
    ["표에서 온 글은 칸이 줄로 나뉜다", "기업부담\n30%\n장려금 50만원 지급", "장려금 50만원 지급"],
    ["자부담 금액", "자부담금 100만원 납부 필요", "지원금 지급"],
    ["기업부담금", "기업부담금 30% 이상 (현금 10%)", "지원금 지급"],
    ["참가비", "참가비 10만원 납부", "상금 100만원"],
    ["쉼표 앞의 부가세에 가리지 않는다", "부가세 별도, 자부담 20%. 장려금 50만원 지급", "장려금 50만원 지급"],
    ["부가세와 나란히 적힌 자부담", "부가세 및 자부담 20% 기업 납부. 장려금 50만원 지급", "장려금 50만원 지급"],
    ["보험료 완납 조건 뒤의 자부담", "4대보험료 완납 기업, 자부담 20%. 장려금 50만원 지급", "장려금 50만원 지급"],
    ["한도를 넘는 돈과 나란히 적힌 자부담", "초과분 및 자부담 20%는 기업이 납부. 장려금 50만원 지급", "장려금 50만원 지급"],
    ["면제 불가는 없음이 아니다", "자부담(면제 불가) 20%. 장려금 50만원 지급", "장려금 50만원 지급"],
    ["크기 뒤의 면제 불가", "총사업비의 20% 자부담(면제 불가). 장려금 50만원 지급", "장려금 50만원 지급"],
    ["비용의 절반 지급", "임차료의 50% 지급", "임차료 지급"],
  ])("자부담 있는 현금으로: %s", (_name, text, evidence) =>
    expect(verify("cashFree", evidence, text)).toBe("cashShared"));

  it.each<[string, string, string]>([
    ["근거 없음", "업체당 최대 500만원 지원", ""],
    ["금액만 있고 자부담 말이 없다", "업체당 최대 500만원 지원", "최대 500만원 지원"],
    ["갈래마다 다르다", "소상공인 100% 지원, 중소기업 사업비의 80% 지원", "소상공인 100% 지원"],
    ["없음과 비율이 함께", "일반 자부담 20%, 취약계층 자부담 면제", "자부담 면제"],
    ["크기 없는 부담", "선정 기업은 자부담을 확보해야 함. 지원금 지급", "전액 지원"],
    ["지어낸 근거", "업체당 최대 500만원 지원", "자부담 없음"],
    ["지어낸 전액", "업체당 최대 500만원 지원", "비용 전액 지원"],
    ["지어낸 정액", "업체당 최대 500만원 지원", "업체당 50만원 지급"],
    ["한도만 적힌 지급", "지원금액 : 최대 200만원 지급(6개월간)", "최대 200만원 지급(6개월간)"],
    ["본인 몫이 따로 있는 일이 잦은 바우처", "여성농업인 바우처 1인 20만원", "여성농업인 바우처 1인 20만원"],
    ["서비스에 딸린 수당", "밀착상담, 프로그램 지원, 참여수당 및 인센티브 지원", "밀착상담, 프로그램 지원, 참여수당 및 인센티브 지원"],
    ["일한 값", "참여 청년 임 금 : 월 200만원 지급", "임 금 : 월 200만원 지급"],
    ["연구비 정액", "과제당 연구개발비 5,000만원 지급", "연구개발비 5,000만원 지급"],
    ["재원표에 자부담 칸이 있다", "사업비(국비, 지방비 등) 자부담 작성. 총사업비 국고 100%", "총사업비 국고 100%"],
    ["재원표의 줄표 뒤에 숫자", "국고 50 융자 - 자부담 - 50. 전액 지원", "전액 지원"],
    ["없으면 못 받는다는 말", "자부담 없는 경우 지원 불가. 장려금 50만원 지급", "장려금 50만원 지급"],
    ["면제되지 않는다", "자부담은 면제되지 않음. 장려금 50만원 지급", "장려금 50만원 지급"],
    ["근거에서 한도 말을 뺐다", "지원금액 : 최대 200만원 지급(6개월간)", "200만원 지급"],
    ["근거에서 뒤의 한도 말을 뺐다", "업체당 50만원 이내 지급", "업체당 50만원"],
    ["근거에서 연구비 말을 뺐다", "과제당 연구개발비 5,000만원 지급", "5,000만원 지급"],
    ["근거에서 바우처 말을 뺐다", "여성농업인 바우처 1인 20만원", "1인 20만원"],
  ])("확인 필요로: %s", (_name, text, evidence) => expect(verify("cashFree", evidence, text)).toBe("unknown"));

  it("입주·교육·컨설팅 제목은 받는 돈 얘기가 없으면 현금 외", () => {
    expect(verify("cashFree", "입주비 전액 지원", "입주비 전액 지원", "창업보육센터 입주기업 모집")).toBe("nonCash");
    expect(verify("cashFree", "사업화 지원금 500만원, 자부담 없음", "자부담 없음", "창업보육센터 입주기업 모집")).toBe("nonCash");
    expect(verify("cashFree", "교육비 전액 지원", "교육비 전액 지원", "소상공인 온라인 교육 참여자 모집")).toBe("nonCash");
    expect(verify("cashFree", "부스비 전액 지원", "참가 업체당 200만원 한도 내 부스비 전액 지원", "식품박람회 참가 지원 사업")).toBe("nonCash");
    expect(verify("cashFree", "컨설팅 비용 200만원 전액 지원", "컨설팅 비용 200만원 전액 지원", "경영 컨설팅 지원사업")).toBe("nonCash");
    expect(
      verify("cashFree", "사업화 자금 1천만원, 자부담 없음", "컨설팅과 사업화 자금 1천만원, 자부담 없음", "컨설팅 및 사업화 지원"),
    ).toBe("cashFree");
  });

  it("다른 답은 근거가 있으면 그대로, 근거가 없으면 확인 필요 — 자부담 없음으로 올리지 않는다", () => {
    expect(verify("cashShared", "자부담 20%", "자부담 20%")).toBe("cashShared");
    expect(verify("nonCash", "사무공간 제공", "사무공간 제공, 자부담 없음")).toBe("nonCash");
    expect(verify("unknown", "자부담 없음", "자부담 없음, 전액 지원")).toBe("unknown");
    expect(verify("cashShared", "", "자부담 20%")).toBe("unknown");
    expect(verify("nonCash", undefined, "사무공간 제공")).toBe("unknown");
    expect(verify("현금", "자부담 없음", "자부담 없음")).toBe("unknown");
  });

  it("근거 문구는 한 줄로 줄여 200자까지만 남긴다", () => {
    const got = verifySupportType({ answer: "cashShared", evidence: ` 자부담\n 20% ${"가".repeat(400)}`, title: "t", text: "" });
    expect(got.supportEvidence.startsWith("자부담 20% 가")).toBe(true);
    expect(got.supportEvidence).toHaveLength(200);
  });

  it("두 칸짜리 글자를 반으로 자르지 않는다 — 반쪽 글자가 남으면 DB 가 저장을 거절한다", () => {
    const got = verifySupportType({ answer: "cashShared", evidence: `${"가".repeat(199)}😀😀`, title: "t", text: "" });
    expect(got.supportEvidence).toBe(`${"가".repeat(199)}😀`);
  });

  it("아주 긴 원문도 금방 끝난다", () => {
    const long = "사업비 지원 비용 부담 자부담 매칭 지원율 ".repeat(20_000);
    const t0 = Date.now();
    verify("cashFree", "자부담 없음", long);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
});
