import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeadlineScope } from "../policy-deadline/scope";
import { DeadlineReadError } from "../policy-deadline/scope";
import { handlePolicyLibraryGet, LIBRARY_LIMIT, type PolicyLibraryView } from "./read";
import { companyRow, libraryCard, libraryDb, librarySource, type LibraryFixture } from "./read.fixture";

const POLICY = "g:수출바우처";
const TITLE = "2026년 수출바우처사업 참여기업 모집 공고";
const mine = companyRow("b:1111111111", "아람설비");
const mineToo = companyRow("p:01022223333", "라온금속", ["b:2222222222"]);

const base = (over: Partial<LibraryFixture> = {}): LibraryFixture => ({
  companies: [mine, mineToo],
  matches: [{ customerKey: mine.customerKey, bucketKey: POLICY }],
  buckets: [{ bucketKey: POLICY, title: TITLE, category: "수출" }],
  cards: [libraryCard("export", { title: "수출바우처사업 신청 절차", domain: "voucher" })],
  ...over,
});

const SCOPE: DeadlineScope = { kind: "keys", customerKeys: [mine.customerKey, mineToo.customerKey] };

const ask = (data: LibraryFixture, bucket: string | null = POLICY, scope: DeadlineScope = SCOPE) => {
  const db = libraryDb(data);
  const cards = vi.spyOn(db.consultingCard, "findMany");
  const params = new URLSearchParams(bucket === null ? {} : { bucket });
  return handlePolicyLibraryGet(params, () => scope, { src: { guide: librarySource(data) }, db }).then((res) => ({ ...res, cardReads: cards.mock.calls.length }));
};
const viewOf = async (data: LibraryFixture, bucket: string = POLICY): Promise<PolicyLibraryView> => {
  const res = await ask(data, bucket);
  if (!res.body.success) throw new Error(`실패 응답 ${res.status}`);
  return res.body.data as PolicyLibraryView;
};
const idsOf = async (data: LibraryFixture, bucket?: string) => (await viewOf(data, bucket)).cards.map((card) => card.id);

afterEach(() => vi.restoreAllMocks());

describe("누구의 정책인가", () => {
  it("담당 고객에게 걸린 정책이면 자료를 연다", async () => {
    const res = await ask(base());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { title: TITLE, scope: "policy", total: 1, cards: [{ id: "export" }] } });
  });

  it("담당이 아닌 고객의 정책 번호로 부르면 거절하고 카드를 읽지 않는다", async () => {
    const data = base({
      matches: [{ customerKey: "b:9999999999", bucketKey: POLICY }],
      progress: [{ customerKey: "b:9999999999", bucketKey: POLICY }],
      stages: [{ customerKey: "b:9999999999", bucketKey: POLICY, title: TITLE }],
    });
    const res = await ask(data);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(JSON.stringify(res.body)).not.toContain("수출바우처");
    expect(res.cardReads).toBe(0);
  });

  it("없는 정책과 남의 정책은 답이 같다", async () => {
    const others = await ask(base({ matches: [{ customerKey: "b:9999999999", bucketKey: POLICY }] }));
    const missing = await ask(base(), "g:없는-정책");
    expect(missing.body).toEqual(others.body);
  });

  it("담당 고객이 0곳이면 0건이고 카드를 읽지 않는다", async () => {
    const res = await ask(base(), POLICY, { kind: "keys", customerKeys: [] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { title: "", total: 0, cards: [] } });
    expect(res.cardReads).toBe(0);
  });

  it("원천이 정책 번호나 열쇠로 덜 걸러 와도 남의 줄로는 열리지 않는다", async () => {
    const data = base({ matches: [] });
    const guide = librarySource(data);
    guide.read.matchKeys = async () => [{ customerKey: "b:9999999999", bucketKey: POLICY }, { customerKey: mine.customerKey, bucketKey: "g:다른-정책" }] as never;
    const res = await handlePolicyLibraryGet(new URLSearchParams({ bucket: POLICY }), () => SCOPE, { src: { guide }, db: libraryDb(data) });
    expect(res.status).toBe(404);
  });

  it.each([
    ["진행 줄", { progress: [{ customerKey: mine.customerKey, bucketKey: POLICY }] }],
    ["단계 줄", { stages: [{ customerKey: mine.customerKey, bucketKey: POLICY }] }],
    ["별칭 열쇠의 판정 줄", { matches: [{ customerKey: "b:2222222222", bucketKey: POLICY }] }],
  ])("%s 만 있어도 내 고객의 정책이다", async (_name, rows) => {
    expect((await ask(base({ matches: [], ...rows }))).status).toBe(200);
  });

  it("전화번호를 같이 쓰는 다른 업체의 단계 줄로는 열리지 않고, 내 업체 줄이면 열린다", async () => {
    const stage = (ownerName: string) => base({ matches: [], stages: [{ customerKey: mineToo.customerKey, bucketKey: POLICY, ownerName }] });
    expect((await ask(stage("다른업체"))).status).toBe(404);
    expect((await ask(stage("라온금속"))).status).toBe(200);
  });

  it("범위 값이 이상하면 400 이고, 범위를 정하다 난 거절은 그대로 전한다", async () => {
    const data = base();
    const deps = { src: { guide: librarySource(data) }, db: libraryDb(data) };
    const odd = await handlePolicyLibraryGet(new URLSearchParams({ bucket: POLICY, scope: "이상한값" }), () => SCOPE, deps);
    expect(odd.status).toBe(400);
    const denied = await handlePolicyLibraryGet(
      new URLSearchParams({ bucket: POLICY }),
      () => {
        throw new DeadlineReadError(403, "FORBIDDEN", "권한이 없습니다.");
      },
      deps,
    );
    expect(denied).toEqual({ status: 403, body: { success: false, error: { code: "FORBIDDEN", message: "권한이 없습니다." } } });
  });

  it.each([null, "", "   ", "가".repeat(301)])("정책 번호가 %j 면 400", async (bucket) => {
    const res = await ask(base(), bucket);
    expect(res.status).toBe(400);
    expect(res.cardReads).toBe(0);
  });
});

describe("열지 않는 카드", () => {
  const SECRET = "수출바우처사업 비공개 내용";
  const closed: [string, Parameters<typeof libraryCard>[1]][] = [
    ["확인할 것", { confidence: "needs-check" }],
    ["고객 안내 금지", { confidence: "no-customer" }],
    ["웹에서 찾은 것", { confidence: "web-found" }],
    ["초안", { confidence: "draft" }],
    ["내린 카드", { archivedAt: new Date("2026-12-01T00:00:00Z") }],
    ["업무 질문", { taskRef: "track:t1" }],
    ["화법", { kind: "talk" }],
    ["고객사 사례", { kind: "case" }],
    ["연락처", { kind: "contact" }],
    ["연습문제", { kind: "drill" }],
    ["자가진단", { kind: "check" }],
    ["모르는 종류", { kind: "새종류" }],
    ["광고 분야", { domain: "ad-marketing" }],
    ["사례 장", { section: "cases" }],
    ["확인 못 한 것 장", { section: "open" }],
    ["대본 장", { section: "script" }],
    ["고객 히스토리에서 온 것", { sourceType: "history" }],
    ["추측", { sourceType: "guess" }],
  ];

  it.each(closed)("%s 카드는 이어 두었어도 응답에 없다", async (_name, over) => {
    const data = base({
      cards: [libraryCard("open", { title: "수출바우처사업 절차" }), libraryCard("closed", { title: SECRET, body: SECRET, ...over })],
      links: [{ bucketKey: POLICY, cardId: "closed" }],
    });
    const res = await ask(data);
    expect(res.body).toMatchObject({ success: true, data: { total: 1, cards: [{ id: "open" }] } });
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
  });

  it.each(closed)("%s 카드는 DB 가 걸러 오지 않아도 응답에 없다", async (_name, over) => {
    const data = base({ cards: [libraryCard("closed", { title: SECRET, ...over })] });
    const db = libraryDb(data);
    db.consultingCard.findMany = async () => data.cards;
    const res = await handlePolicyLibraryGet(new URLSearchParams({ bucket: POLICY }), () => SCOPE, { src: { guide: librarySource(data) }, db });
    expect(res.body).toMatchObject({ success: true, data: { total: 0, cards: [] } });
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
  });

  const everyone = [{ customerKey: "b:3333333333", companyName: "㈜한빛정밀공업", bizno: "333-33-33333" }];
  it.each([
    ["제목에 든 다른 고객사 이름", { title: "수출바우처사업 — 한빛정밀공업 사례" }],
    ["본문에 든 다른 고객사 이름", { body: "작년에 한빛 정밀공업이 받았습니다" }],
    ["특수 덩어리 안의 이름", { body: '```도구-골라보기\n{"제목":"예","항목":[{"이름":"한빛정밀공업","내용":"선정"}]}\n```' }],
    ["조건 글에 든 이름", { conditionNote: "한빛정밀공업처럼 수출 실적이 있는 회사" }],
    ["조건 목록에 든 이름", { conditions: [{ field: "상호", value: "한빛정밀공업" }] }],
    ["꼬리표에 든 이름", { tags: ["한빛정밀공업"] }],
    ["출처에 든 이름", { sourceRef: "한빛정밀공업 상담 기록" }],
    ["원문 인용에 든 이름", { sourceQuote: "한빛정밀공업은" }],
    ["출처 주소에 든 이름", { sourceUrl: `https://example.com/${encodeURIComponent("한빛정밀공업")}.pdf` }],
    ["앞쪽에 깨진 % 가 있는 출처 주소에 든 이름", { sourceUrl: `https://example.com/?title=100%지원&file=${encodeURIComponent("한빛정밀공업")}` }],
    ["옛 방식(EUC-KR)으로 적은 출처 주소에 든 이름", { sourceUrl: "https://example.com/%C7%D1%BA%FB%C1%A4%B9%D0%B0%F8%BE%F7.hwp" }],
    ["두 번 감싼 출처 주소에 든 이름", { sourceUrl: `https://example.com/${encodeURIComponent(encodeURIComponent("한빛정밀공업"))}` }],
    ["목록에 없는 장 이름에 든 이름", { section: "한빛정밀공업 사례" }],
    ["휴대전화", { body: "담당자 010-5555-6666" }],
    ["고객 사업자번호", { body: "번호 3333333333" }],
    ["대표자 이름", { body: "김민수 대표가 직접 신청했습니다" }],
    ["굵게 표시한 대표자 이름", { body: "**김민수** 대표가 신청했습니다" }],
    ["직함만 굵게 한 대표자 이름", { body: "김민수 **대표**가 신청했습니다" }],
    ["코드 표시한 대표자 이름", { body: "`김민수` 대표가 신청했습니다" }],
    ["줄바꿈 표시로 나눈 대표자 이름", { body: "김민수<br>대표" }],
    ["화면이 걷지 않는 홑 별표가 낀 대표자 이름", { body: "*김민수* 대표" }],
    ["화면이 걷지 않는 태그가 낀 대표자 이름", { body: "<b>김민수</b> 대표" }],
    ["빈칸 글자표가 낀 대표자 이름", { body: "김민수&nbsp;대표" }],
    ["굵게 표시가 낀 휴대전화", { body: "**010**-5555-6666" }],
    ["밑줄로 나눈 휴대전화", { body: "010_5555_6666" }],
    ["굵게 표시가 낀 사업자번호", { body: "**333-33**-33333" }],
    ["굵게 표시가 낀 메일", { body: "**hong55**@gmail.com" }],
    ["표 칸의 줄바꿈 표시로 나눈 이름", { body: "| 회사 |\n|---|\n| 한빛<br>정밀공업 |" }],
    ["위키 연결로 나눈 이름", { body: "한빛[[문서|정밀공업]] 접수" }],
    ["링크로 나눈 이름", { body: "[한빛](https://a.kr)정밀공업 접수" }],
    ["제목의 표식으로 나눈 이름", { title: "수출바우처사업 `김민수` 대표" }],
    ["출처의 표식으로 나눈 이름", { sourceRef: "**김민수** 대표 상담" }],
    ["조건 글의 표식으로 나눈 이름", { conditionNote: "**김민수** 대표처럼 처음 내는 회사" }],
    ["도구 덩어리의 표식으로 나눈 이름", { body: '```그림-흐름\n{"단계":[{"이름":"**김민수** 대표"}]}\n```' }],
  ])("%s 이 있는 카드는 응답에 없다", async (_name, over) => {
    const data = base({
      everyone,
      cards: [libraryCard("open", { title: "수출바우처사업 절차" }), libraryCard("marked", { title: "수출바우처사업 안내", ...over })],
    });
    const res = await ask(data);
    expect(res.body).toMatchObject({ success: true, data: { total: 1, cards: [{ id: "open" }] } });
    expect(JSON.stringify(res.body)).not.toMatch(/한빛|정밀공업|5555|33333|김민수|hong55/);
  });

  it.each(["TEXT", "NOTE", "TABLE", "LIST", "HEADING"])("응답의 구분 값과 이름이 같은 고객사(%s)가 있어도 자료를 거르지 않는다", async (name) => {
    const body = "# 준비할 것\n글\n\n- 하나\n\n> 참고\n\n| 가 |\n|---|\n| 나 |";
    const data = base({ everyone: [{ customerKey: "b:4444444444", companyName: `(주)${name}` }], cards: [libraryCard("open", { title: "수출바우처사업 절차", body })] });
    expect(await viewOf(data)).toMatchObject({ total: 1, cards: [{ id: "open" }] });
  });

  it("이어 둔 카드가 고객 흔적으로 모두 빠지면 같은 분야 자료를 보인다", async () => {
    const data = base({
      everyone,
      cards: [libraryCard("marked", { title: "수출바우처사업 안내", body: "한빛정밀공업" }), libraryCard("field", { title: "사업계획서 쓰는 법", domain: "voucher" })],
      links: [{ bucketKey: POLICY, cardId: "marked" }],
    });
    expect(await viewOf(data)).toMatchObject({ scope: "domain", total: 1, cards: [{ id: "field" }] });
  });

  it("같은 분야 자료에서도 고객 흔적이 든 카드는 빼고 센다", async () => {
    const data = base({
      everyone,
      cards: [libraryCard("marked", { title: "사업계획서 예시", body: "한빛정밀공업", domain: "voucher" }), libraryCard("field", { title: "사업계획서 쓰는 법", domain: "voucher" })],
    });
    expect(await viewOf(data)).toMatchObject({ scope: "domain", total: 1, cards: [{ id: "field" }] });
  });

  it("고객 신호 표에만 있는 이름도 거른다", async () => {
    const data = base({ signals: [{ customerKey: "p:0317778888", companyName: "누리솔" }], cards: [libraryCard("a", { title: "수출바우처사업", body: "누리솔은 선정됐습니다" })] });
    expect(await idsOf(data)).toEqual([]);
  });

  it("고객 이름표를 못 읽으면 자료를 주지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const data = base();
    const db = libraryDb(data);
    db.policyDeadlineCompany.findMany = async () => Promise.reject(new Error("postgres://secret"));
    const res = await handlePolicyLibraryGet(new URLSearchParams({ bucket: POLICY }), () => SCOPE, { src: { guide: librarySource(data) }, db });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toMatch(/postgres|export/);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("postgres");
  });

  it("아직 확인 중인 내용은 카드가 열려도 응답에 없다", async () => {
    const body = '절차입니다.\n\n```확인-대기\n{"질문":"아직모르는질문","근거와빈곳":"빈곳내용"}\n```';
    const res = await ask(base({ cards: [libraryCard("a", { title: "수출바우처사업", body })] }));
    expect(res.body).toMatchObject({ success: true, data: { total: 1 } });
    expect(JSON.stringify(res.body)).not.toMatch(/아직모르는질문|빈곳내용|확인-대기/);
  });

  it("쓴 사람 · 올린 파일 같은 안쪽 칸은 내보내지 않는다", async () => {
    const [card] = (await viewOf(base())).cards;
    expect(Object.keys(card).sort()).toEqual(["body", "id", "kindLabel", "onlyFor", "sectionTitle", "source", "title"]);
  });
});

describe("어떤 카드를 어떤 차례로", () => {
  it("이어 둔 카드와 이름이 든 카드를 함께, 읽는 차례로 준다", async () => {
    const data = base({
      cards: [
        libraryCard("trap", { kind: "trap", title: "수출바우처사업 자주 틀리는 곳" }),
        libraryCard("step2", { title: "수출바우처사업 접수", order: 2 }),
        libraryCard("step1", { title: "수출바우처사업 준비", order: 1 }),
        libraryCard("linked", { kind: "requirement", title: "되는 회사" }),
        libraryCard("other", { title: "청년창업사관학교 절차", domain: "voucher" }),
      ],
      links: [{ bucketKey: POLICY, cardId: "linked" }],
    });
    const view = await viewOf(data);
    expect(view.scope).toBe("policy");
    expect(view.cards.map((card) => card.id)).toEqual(["linked", "step1", "step2", "trap"]);
    expect(view.cards.map((card) => card.kindLabel)).toEqual(["지원 자격", "신청 절차", "신청 절차", "자주 하는 실수"]);
  });

  it("이 정책 카드가 없으면 같은 분야 자료이고, 그렇다고 알린다", async () => {
    const data = base({
      buckets: [{ bucketKey: POLICY, title: "2026년 혁신성장 촉진자금 공고", category: "정책자금" }],
      cards: [libraryCard("fund"), libraryCard("cert", { domain: "cert" })],
    });
    expect(await viewOf(data)).toMatchObject({ scope: "domain", domainName: "정책자금", total: 1, cards: [{ id: "fund" }] });
  });

  it("분야도 모르면 아무 분야나 보이지 않는다", async () => {
    const data = base({ buckets: [{ bucketKey: POLICY, title: "2026년 새봄 어울림 공고", category: "모르는 분야" }], cards: [libraryCard("fund")] });
    expect(await viewOf(data)).toMatchObject({ scope: "domain", domainName: "", total: 0, cards: [] });
  });

  it("상품은 상품 이름과 종류로 찾는다", async () => {
    const data = base({
      matches: [{ customerKey: mine.customerKey, bucketKey: "canon:youth" }],
      canons: [{ key: "youth", name: "청년전용창업자금", content: {} }],
      cards: [libraryCard("youth", { title: "청년전용창업자금 자격" })],
    });
    expect(await viewOf(data, "canon:youth")).toMatchObject({ title: "청년전용창업자금", scope: "policy", cards: [{ id: "youth" }] });
  });

  it("묶음에서 빠진 옛 공고는 내 고객의 단계 줄 이름으로 찾는다", async () => {
    const data = base({ buckets: [], matches: [], stages: [{ customerKey: mine.customerKey, bucketKey: POLICY, title: TITLE }] });
    expect(await viewOf(data)).toMatchObject({ title: TITLE, scope: "policy" });
  });

  it("많으면 앞에서부터 주고 모두 몇 장인지 함께 알린다", async () => {
    const cards = Array.from({ length: LIBRARY_LIMIT + 5 }, (_, i) => libraryCard(`c${i}`, { title: `수출바우처사업 ${i}`, order: i }));
    const view = await viewOf(base({ cards }));
    expect([view.cards.length, view.total]).toEqual([LIBRARY_LIMIT, LIBRARY_LIMIT + 5]);
    expect(view.cards[0].id).toBe("c0");
  });
});

describe("카드에 적는 말", () => {
  const one = async (over: Parameters<typeof libraryCard>[1]) => (await viewOf(base({ cards: [libraryCard("a", { title: "수출바우처사업", ...over })] }))).cards[0];

  it("출처는 이름 · 문서 · 인용 · 웹 주소만 준다", async () => {
    const card = await one({ sourceType: "notice", sourceRef: "공고 3쪽", sourceQuote: "수출 실적이 있는 기업", sourceUrl: "https://www.example.go.kr/a" });
    expect(card.source).toEqual({ name: "공고 원문", ref: "공고 3쪽", quote: "수출 실적이 있는 기업", url: "https://www.example.go.kr/a" });
  });

  it.each(["javascript:alert(1)", "/api/files/1", "data:text/html,x", " https://x.kr"])("주소 %s 는 주지 않는다", async (sourceUrl) => {
    expect((await one({ sourceUrl })).source.url).toBe("");
  });

  it("해당하는 회사를 적는다 — 설명 없이 조건만 있어도 모든 회사로 읽히지 않는다", async () => {
    expect((await one({ conditionNote: "수출 실적이 있는 회사" })).onlyFor).toBe("수출 실적이 있는 회사");
    expect((await one({ conditions: [{ field: "업력", op: "<", value: 7 }] })).onlyFor).toBe("조건에 맞는 회사에만 해당합니다.");
    expect((await one({ conditions: [] })).onlyFor).toBe("");
  });
});
