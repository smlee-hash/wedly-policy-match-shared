import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  announcementsFromBojo24Json,
  bojo24PageCap,
  extractBojo24Items,
  fetchBojo24All,
  keepIdentifiable,
  regionFromAgency,
  normalizeBojo24Item,
} from "./bojo24";

const bodyOf = (name: string) =>
  readFileSync(join(__dirname, "__fixtures__/datago", name), "utf8").replace(/^HTTP \d+\r?\n/, "");

const listJson = JSON.parse(bodyOf("bojo24-list.sample.txt")) as {
  data: Record<string, unknown>[];
};

describe("보조금24 정규화 — 고정본 3건", () => {
  const items = extractBojo24Items(listJson);
  it("고정본에서 3건을 꺼낸다", () => {
    expect(items).toHaveLength(3);
  });
  it("1건: 제목·기관·대상이 고정본 문자열 그대로", () => {
    const a = normalizeBojo24Item(items[0]);
    expect(a.source).toBe("bojo24");
    expect(a.sourceId).toBe("000000465790");
    expect(a.title).toBe("유아학비 (누리과정) 지원");
    expect(a.agency).toBe("교육부");
    expect(a.targetText).toBe(`${items[0]["지원대상"]}\n[선정기준]\n${items[0]["선정기준"]}`);
    expect(a.url).toBe("https://www.gov.kr/portal/rcvfvrSvc/dtlEx/000000465790");
  });
  it("2건: 제목·기관·대상이 고정본 문자열 그대로", () => {
    const a = normalizeBojo24Item(items[1]);
    expect(a.title).toBe("근로·자녀장려금");
    expect(a.agency).toBe("국세청");
    expect(a.targetText).toBe(`${items[1]["지원대상"]}\n[선정기준]\n${items[1]["선정기준"]}`);
  });
  it("3건: 선정기준이 비면 지원대상만 둔다", () => {
    const a = normalizeBojo24Item(items[2]);
    expect(a.title).toBe("주택금융공사 월세자금보증");
    expect(a.agency).toBe("한국주택금융공사");
    expect(a.targetText).toBe(items[2]["지원대상"]);
  });
});

describe("보조금24 사용자구분 거르기", () => {
  it("개인 전용은 빼고 소상공인·법인/시설/단체가 포함된 건만 남긴다", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const list = announcementsFromBojo24Json({
      data: [
        { 서비스ID: "p", 서비스명: "개인혜택", 사용자구분: "개인", 상세조회URL: "https://x.test/p", 지원대상: "개인" },
        { 서비스ID: "h", 서비스명: "가구혜택", 사용자구분: "가구", 상세조회URL: "https://x.test/h", 지원대상: "가구" },
        { 서비스ID: "s", 서비스명: "소상공인 지원", 사용자구분: "소상공인", 상세조회URL: "https://x.test/s", 지원대상: "소상공인" },
        { 서비스ID: "c", 서비스명: "법인 지원", 사용자구분: "법인/시설/단체", 상세조회URL: "https://x.test/c", 지원대상: "법인" },
        { 서비스ID: "m", 서비스명: "혼합", 사용자구분: "개인||소상공인", 상세조회URL: "https://x.test/m", 지원대상: "혼합" },
      ],
    });
    expect(list.map((a) => a.sourceId)).toEqual(["s", "c", "m"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("2건"));
    warn.mockRestore();
  });
  it("고정본 3건은 개인·가구라 전부 제외된다", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(announcementsFromBojo24Json(listJson)).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("3건"));
    warn.mockRestore();
  });
});

/**
 * 원본이 붙인 「사용자구분」만 믿으면 사업주 공고가 샌다 — 2026-09-01 원본 10,968건 전량 실측에서
 * 두루누리(사회보험사각지대해소)·혁신 소상공인 창업지원·소규모사업장 건강상담이 전부 「개인」으로
 * 표시돼 버려지고 있었다. 그래서 지원대상·선정기준 글자의 사업주 신호도 함께 본다.
 * 범위는 사장님 결정(2026-09-01): 기업 + 농·어·임업 사업주, 순수 개인복지는 제외.
 */
describe("보조금24 — 원본이 「개인」이라 해도 사업주 공고면 담는다", () => {
  const q = (over: Record<string, unknown>) => ({
    서비스ID: "x", 서비스명: "이름", 사용자구분: "개인",
    상세조회URL: "https://x.test/x", 지원대상: "", 선정기준: "", ...over,
  });
  const passes = (item: Record<string, unknown>) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = announcementsFromBojo24Json({ data: [item] }).length === 1;
    warn.mockRestore();
    return out;
  };

  it.each([
    ["두루누리", { 서비스명: "사회보험사각지대해소", 지원대상: "10인 미만 사업장의 사업주와 근로자" }],
    ["소상공인 창업", { 서비스명: "혁신 소상공인 창업지원", 지원대상: "예비창업자 및 창업 3년 이내" }],
    ["사업장 건강상담", { 서비스명: "소규모사업장 근로자 건강상담서비스 제공", 지원대상: "50인 미만 사업장" }],
    ["제조 중소기업", { 서비스명: "스마트공장 구축", 지원대상: "제조업을 영위하는 중소기업" }],
    ["어업인 교육", { 서비스명: "어업인및어업인후계자교육지원", 지원대상: "어업인 및 수산업경영인" }],
    ["어촌 정착", { 서비스명: "청년어촌정착지원", 지원대상: "어촌에 정착한 청년" }],
    ["농업 경영체", { 서비스명: "농기계 임대", 지원대상: "농업경영체 등록 농가" }],
  ])("%s 는 담는다", (_label, over) => {
    expect(passes(q(over))).toBe(true);
  });

  it.each([
    ["기초연금", { 서비스명: "기초연금 지급", 지원대상: "만 65세 이상" }],
    ["범죄피해", { 서비스명: "범죄 피해 구조금 지급", 지원대상: "범죄피해자" }],
    ["한부모", { 서비스명: "한부모가족 임대주택 특별공급", 지원대상: "한부모가족" }],
    ["유아학비", { 서비스명: "유아학비 (누리과정) 지원", 지원대상: "유치원에 다니는 3~5세 유아" }],
    ["월세보증", { 서비스명: "주택금융공사 월세자금보증", 지원대상: "월세 계약을 체결한 대출 대상자" }],
    ["북한이탈", { 서비스명: "북한이탈주민 정착금 지원(기본금)", 지원대상: "북한이탈주민" }],
  ])("%s 는 계속 뺀다", (_label, over) => {
    expect(passes(q(over))).toBe(false);
  });

  it("개인복지 이름이면 본문에 「사업자등록」이 있어도 뺀다 — 이름이 우선", () => {
    expect(passes(q({ 서비스명: "근로·자녀장려금", 지원대상: "사업자등록을 한 사업소득자 가구" }))).toBe(false);
  });

  it("원본이 「법인/시설/단체」로 표시했으면 글자 신호가 없어도 담는다", () => {
    expect(passes(q({ 사용자구분: "법인/시설/단체", 서비스명: "이름", 지원대상: "" }))).toBe(true);
  });

  // ★적대 리뷰 ④ — 이름만 보고 자르면 지원대상에 「소상공인 사업자」가 대놓고 적힌 공고가 버려졌다.
  it.each([
    ["소상공인 월세", { 서비스명: "소상공인 임차료(월세) 지원", 지원대상: "관내 소상공인 사업자" }],
    ["지역화폐 가맹점", { 서비스명: "지역화폐 가맹점 결제수수료 지원", 지원대상: "연매출 3억 이하 소상공인" }],
    ["온누리상품권", { 서비스명: "온누리상품권 가맹점 등록 지원", 지원대상: "전통시장 내 소상공인" }],
    ["소상공인 재해위로금", { 서비스명: "소상공인 재해위로금 지원", 지원대상: "재해 피해 소상공인" }],
    ["요양기관 사업주", { 서비스명: "장기요양기관 종사자 처우개선비 지원", 지원대상: "장기요양기관을 운영하는 사업주" }],
  ])("이름이 개인복지로 보여도 지원대상에 사업주 신호가 있으면 담는다 — %s", (_l, over) => {
    expect(passes(q(over))).toBe(true);
  });

  // ★적대 리뷰 ⑤ — 「어가」가 「만들어가는」에 걸려 순수 복지가 담기던 것
  it.each([
    ["만들어가는", { 서비스명: "행복 돌봄 지원", 지원대상: "함께 만들어가는 행복도시 주민 누구나" }],
    ["들어가는", { 서비스명: "아이 돌봄 서비스", 지원대상: "돌봄에 들어가는 비용을 지원받으려는 가구" }],
    ["되어선", { 서비스명: "청소년 상담", 지원대상: "혼자가 되어선 안 되는 청소년" }],
  ])("낱말 안에 우연히 든 「어가·어선」은 안 담는다 — %s", (_l, over) => {
    expect(passes(q(over))).toBe(false);
  });

  it("진짜 어가·어선 공고는 담는다", () => {
    expect(passes(q({ 서비스명: "어선 안전장비 지원", 지원대상: "연근해 어선 소유자" }))).toBe(true);
    expect(passes(q({ 서비스명: "어가 소득안정 지원", 지원대상: "어가 단위로 신청" }))).toBe(true);
  });

  // ★2026-09-23 누락 실측 — 「농가」 앞을 막았더니 「양봉농가·축산농가」 같은 합성어가 전부 빠졌다
  //  (원본 개인 표시 93건: 양봉농가 구제약품·축산농가 톱밥·양돈농가 백신·벼 재배농가 …).
  it.each([
    ["양봉농가", { 서비스명: "양봉농가 구제약품지원", 지원대상: "관내 양봉농가" }],
    ["축산농가 붙여 씀", { 서비스명: "축산농가지원", 지원대상: "" }],
    ["재배농가", { 서비스명: "벼 재배농가 동력살분무기 지원", 지원대상: "" }],
    ["한돈농가", { 서비스명: "한돈농가 인공수정(정액) 지원", 지원대상: "" }],
    ["꿀벌사육농가", { 서비스명: "꿀벌사육농가 화분 지원", 지원대상: "" }],
  ])("합성어 「…농가」 공고는 담는다 — %s", (_l, over) => {
    expect(passes(q(over))).toBe(true);
  });

  // ★리뷰 review-0f08ca4d — 「학비」가 「화학비료」에, 「농가」가 「영세농가의 자녀」에 걸리던 것
  it("「화학비료」 공고는 「학비」 복지로 보지 않는다", () => {
    expect(passes(q({ 서비스명: "화학비료 구입비 지원", 지원대상: "관내 농업경영체로 등록한 농업인" }))).toBe(true);
  });
  // ★리뷰 review-c3f06329 — 「과학비즈니스」, 「영세농가의 대학생 자녀」
  it("「과학비즈니스벨트」 창업 공고는 「학비」 복지로 보지 않는다", () => {
    expect(passes(q({ 서비스명: "과학비즈니스벨트 창업지원", 지원대상: "예비창업자 및 창업 3년 이내 기업" }))).toBe(true);
  });
  // ★리뷰 review-94cbbf54 — 예외 규칙이 사업주 공고를 버리던 두 경우. 예외를 없애 담는다.
  it("「농가 경영비 지원」 은 다른 칸에 「자녀」가 있어도 담는다", () => {
    expect(passes(q({ 서비스명: "농가 경영비 지원", 지원대상: "자녀를 양육하는 가구 우대" }))).toBe(true);
  });
  it("「영농기술 교육 학비」 는 농업인 공고로 담는다", () => {
    expect(passes(q({ 서비스명: "농업인 영농기술 교육 학비 지원", 지원대상: "농업경영체를 운영하며 영농기술 교육과정을 수강하는 농업인 본인" }))).toBe(true);
  });
  it("「농가 자녀 영농 승계」 는 영농 신호로 담는다", () => {
    expect(passes(q({ 서비스명: "농가 자녀 영농 승계 지원", 지원대상: "영농 승계 희망 농가 자녀" }))).toBe(true);
  });

  // ★적대 리뷰 ⑥ — 「사업장가입자」·「사업자등록 여부 무관」은 배경·부정문이다
  it.each([
    ["사업장가입자", { 서비스명: "국민연금 실업크레딧 지원", 지원대상: "국민연금 사업장가입자였던 자" }],
    ["사업자등록 여부", { 서비스명: "희망키움통장", 선정기준: "가구(사업자등록 여부 무관)" }],
  ])("배경·부정문으로 나온 사업 낱말은 안 담는다 — %s", (_l, over) => {
    expect(passes(q(over))).toBe(false);
  });
});

/**
 * ★적대 리뷰 ⑧ — 보조금24는 지역 칸을 안 준다. 그대로 두면 지역 조건이 0개라
 * 「안동시 축사 CCTV 지원」이 서울 회사에게 「맞음」으로 뜨고, 지역 필터에서는 사라진다.
 * 운영 실측: 열린 3,056건 전부 region="" 이고 그중 1,733건이 시·군·구 소관이었다.
 */
describe("보조금24 지역 칸 — 소관기관이 지자체면 그 이름을 싣는다", () => {
  it.each([
    ["경상북도 안동시", "경상북도 안동시"],
    ["전남광주통합특별시 보성군", "전남광주통합특별시 보성군"],
    ["서울특별시 성동구", "서울특별시 성동구"],
    ["경기도", "경기도"],
    ["제주특별자치도", "제주특별자치도"],
  ])("지자체 %s 는 지역 칸에 싣는다", (agency, want) => {
    expect(regionFromAgency(agency)).toBe(want);
  });

  it.each(["고용노동부", "중소벤처기업부", "산림청", "국세청", "보건복지부", "한국장학재단", ""])(
    "중앙기관 %s 는 전국이므로 비운다", (agency) => {
      expect(regionFromAgency(agency)).toBe("");
    });

  it("정규화 결과에도 실제로 실린다 — 배선까지 확인", () => {
    const a = normalizeBojo24Item({
      서비스ID: "x", 서비스명: "축사관리용 CCTV 지원", 소관기관명: "경상북도 안동시",
      상세조회URL: "https://x.test/x", 지원대상: "관내 축산농가",
    });
    expect(a.region).toBe("경상북도 안동시");
  });
});

/** 판정의 절반이 이 칸에 달려 있다 — 원본에서 사라지면 통과 건수가 조용히 준다(적대 리뷰 사소). */
describe("보조금24 — 판정에 쓰는 칸이 원본에 실제로 있다", () => {
  it.each(["서비스ID", "서비스명", "소관기관명", "지원대상", "선정기준", "사용자구분", "상세조회URL", "신청기한"])(
    "고정본에 「%s」 칸이 있다", (key) => {
      const items = extractBojo24Items(listJson);
      expect(items.some((i) => key in i)).toBe(true);
    });
});

describe("보조금24 keepIdentifiable", () => {
  it("공고번호·링크가 둘 다 빈 항목은 거른다", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const kept = keepIdentifiable([
      normalizeBojo24Item({ 서비스ID: "P1", 상세조회URL: "https://x.test/1" }),
      normalizeBojo24Item({ 서비스명: "빈 것" }),
    ]);
    expect(kept).toHaveLength(1);
    expect(kept[0].sourceId).toBe("P1");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("1건"));
    warn.mockRestore();
  });
});

describe("보조금24 호출", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("열쇠가 없으면 던진다", async () => {
    vi.stubEnv("DATA_GO_KR_API_KEY", "");
    await expect(fetchBojo24All()).rejects.toThrow("DATA_GO_KR_API_KEY 없음");
  });

  it("빈 data 배열은 빈 목록", async () => {
    vi.stubEnv("DATA_GO_KR_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [], matchCount: 0 }),
      text: async () => "",
    }));
    await expect(fetchBojo24All()).resolves.toEqual([]);
  });

  it("data 배열이 없으면 던진다", async () => {
    vi.stubEnv("DATA_GO_KR_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ matchCount: 10 }),
      text: async () => "",
    }));
    await expect(fetchBojo24All()).rejects.toThrow(/data/);
    expect(() => extractBojo24Items({})).toThrow(/data/);
    expect(() => extractBojo24Items(null)).toThrow(/data/);
  });

  it("수집+제외 합계가 matchCount 의 90% 미만이면 던진다", async () => {
    vi.stubEnv("DATA_GO_KR_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        matchCount: 1000,
        data: [
          { 서비스ID: "s", 서비스명: "소상공인 지원", 사용자구분: "소상공인", 상세조회URL: "https://x.test/s", 지원대상: "소상공인" },
        ],
      }),
      text: async () => "",
    }));
    await expect(fetchBojo24All()).rejects.toThrow(/90/);
  });

  it("쪽 상한 산수: ceil(matchCount/100)+2, 절대 상한 130", () => {
    expect(bojo24PageCap(200)).toBe(4);
    expect(bojo24PageCap(10957)).toBe(112);
    expect(bojo24PageCap(1)).toBe(3);
    expect(bojo24PageCap(20000)).toBe(130);
  });

  it("쪽 상한은 ceil(matchCount/100)+2 이고 절대 상한 130이다", async () => {
    vi.stubEnv("DATA_GO_KR_API_KEY", "test-key");
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: async () => ({
          matchCount: 200,
          data: Array.from({ length: 100 }, (_, i) => ({
            서비스ID: `s${i}`,
            서비스명: "소상공인 지원",
            사용자구분: "소상공인",
            상세조회URL: `https://x.test/${i}`,
            지원대상: "소상공인",
          })),
        }),
        text: async () => "",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const list = await fetchBojo24All();
    const listCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("/serviceList?"));
    expect(listCalls).toHaveLength(4); // ceil(200/100)+2
    expect(list).toHaveLength(400);
  });

  it("오류 응답은 상태코드와 본문 일부를 담아 던진다", async () => {
    vi.stubEnv("DATA_GO_KR_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({}),
      text: async () => "UNAUTHORIZED key",
    }));
    await expect(fetchBojo24All()).rejects.toThrow(/401/);
    await expect(fetchBojo24All()).rejects.toThrow(/UNAUTHORIZED/);
  });
});

describe("보조금24 상세 합치기", () => {
  // 주소에 실릴 때 모양이 달라지는 열쇠 — 두 모양 다 새면 안 된다.
  const KEY = "ab+c/d==";

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const listItem = (id: number) => ({
    서비스ID: `s${id}`,
    서비스명: `소상공인 지원 ${id}`,
    사용자구분: "소상공인",
    상세조회URL: `https://x.test/${id}`,
    지원대상: "소상공인",
    서비스목적요약: "목록 요약",
    신청기한: "20260801 ~ 20260930",
    지원내용: "목록 내용",
    신청방법: "",
  });
  const detailItem = (id: number) => ({
    서비스ID: `s${id}`,
    서비스명: "상세 이름",
    지원대상: "상세 대상",
    구비서류: `서류 ${id}`,
    신청방법: "방문신청",
    지원내용: "상세 내용",
    신청기한: "상세 기한",
    접수기관명: "주민센터",
    문의처: "",
  });
  const details = (count: number) => Array.from({ length: count }, (_, i) => detailItem(i + 1));

  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => "" });
  const fail = (status: number, body = "") => ({ ok: false, status, json: async () => ({}), text: async () => body });
  const pageOf = (items: unknown[], page: number, totalCount = items.length) =>
    ok({ page, perPage: 500, totalCount, data: items.slice((page - 1) * 500, page * 500) });

  const stubGov24 = (ids: number[], detail: (page: number, url: string) => unknown) => {
    vi.stubEnv("DATA_GO_KR_API_KEY", KEY);
    const detailPages: number[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const u = new URL(url);
      if (u.pathname.endsWith("/serviceList")) return ok({ matchCount: ids.length, data: ids.map(listItem) });
      const page = Number(u.searchParams.get("page"));
      expect(u.searchParams.get("perPage")).toBe("500");
      detailPages.push(page);
      return detail(page, url);
    }));
    return detailPages;
  };
  const rawOf = (a: { raw: unknown }) => a.raw as Record<string, unknown>;
  const marked = (list: { sourceId: string; rawIncomplete?: true }[]) =>
    list.filter((a) => a.rawIncomplete).map((a) => a.sourceId);

  it("상세 칸이 raw 에 합쳐지고 빈 값·정하지 않은 칸은 넣지 않는다", async () => {
    stubGov24([1, 2], (page) => pageOf(details(2), page));
    const list = await fetchBojo24All();
    expect(rawOf(list[0])).toEqual({ ...listItem(1), 구비서류: "서류 1", 신청방법: "방문신청", 접수기관명: "주민센터" });
    expect(rawOf(list[1])["구비서류"]).toBe("서류 2");
    expect("문의처" in rawOf(list[0])).toBe(false);
    expect("rawIncomplete" in list[0]).toBe(false);
  });

  it("목록 칸을 덮지 않고 raw 밖 칸은 목록만으로 만든 것과 같다", async () => {
    stubGov24([1], (page) => pageOf(details(1), page));
    const [got] = await fetchBojo24All();
    expect(rawOf(got)["지원내용"]).toBe("목록 내용");
    expect(rawOf(got)["신청기한"]).toBe("20260801 ~ 20260930");
    expect({ ...got, raw: null }).toEqual({ ...normalizeBojo24Item(listItem(1)), raw: null });
  });

  it("상세가 전부 정상이면 상세에 없는 서비스ID 는 표시하지 않는다", async () => {
    stubGov24([1, 2], (page) => pageOf(details(1), page));
    const list = await fetchBojo24All();
    expect(list).toHaveLength(2);
    expect(marked(list)).toEqual([]);
  });

  it("상세 한 쪽이 끝내 실패하면 그 쪽 줄만 rawIncomplete 이고 목록은 전부 돌아온다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls = stubGov24([1, 501, 1001], (page) => (page === 2 ? fail(500) : pageOf(details(1001), page)));
    const list = await fetchBojo24All();
    expect(list.map((a) => a.sourceId)).toEqual(["s1", "s501", "s1001"]);
    expect(marked(list)).toEqual(["s501"]);
    expect(rawOf(list[2])["구비서류"]).toBe("서류 1001");
    expect(calls.filter((p) => p === 2)).toHaveLength(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("2쪽 HTTP 500"));
  });

  it("일시 실패는 다시 시도해 받는다", async () => {
    let tries = 0;
    const calls = stubGov24([1], (page) => (++tries === 1 ? fail(429) : pageOf(details(1), page)));
    const list = await fetchBojo24All();
    expect(calls).toEqual([1, 1]);
    expect(marked(list)).toEqual([]);
  });

  it("상세가 한 묶음(5쪽)만큼 실패하면 남은 쪽은 부르지 않고 그만둔다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const pages = stubGov24([1, 2], (page) => (page === 1 ? pageOf(details(1), 1, 6000) : fail(404)));
    const list = await fetchBojo24All();
    expect([...pages].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(marked(list)).toEqual(["s2"]);
  });

  it("상세 첫 쪽부터 실패하면 전부 rawIncomplete", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls = stubGov24([1, 2], () => fail(500));
    const list = await fetchBojo24All();
    expect(marked(list)).toEqual(["s1", "s2"]);
    expect(rawOf(list[0])).toEqual(listItem(1));
    expect(calls).toEqual([1, 1, 1]);
  });

  it("쪽수는 40에서 막고 5개씩 받으며, 못 받은 줄은 표시한다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let running = 0;
    let peak = 0;
    const calls = stubGov24([1, 99_999], async () => {
      peak = Math.max(peak, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      return pageOf(details(500), 1, 100_000);
    });
    const list = await fetchBojo24All();
    expect(calls).toHaveLength(40);
    expect(peak).toBe(5);
    expect(marked(list)).toEqual(["s99999"]);
  });

  it("경고·오류 글에 열쇠가 없다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubGov24([1], (_page, url) => {
      throw new TypeError(`fetch failed ${url} ${KEY}`);
    });
    await fetchBojo24All();
    const logged = warn.mock.calls.flat().join("\n");
    expect(logged).toContain("상세 수집 불완전");
    expect(logged).not.toContain(KEY);
    expect(logged).not.toContain(encodeURIComponent(KEY));

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(fail(401, `bad ${KEY} ${encodeURIComponent(KEY)}`)));
    const message = await fetchBojo24All().then(() => "", (err: Error) => err.message);
    expect(message).toContain("401");
    expect(message).not.toContain(KEY);
    expect(message).not.toContain(encodeURIComponent(KEY));
  });
});
