// 공고 요약(view=brief) — 핵심 내용·조건·자료 출처 고르기, 업체마다 가진 자료 세기, 범위 밖 업체 막기.
import { describe, expect, it, vi } from "vitest";
import { UNREADABLE_STRUCTURE_NOTE } from "../../engine/match-engine";
import type { HeldFile } from "../../engine/required-docs";
import { handleDeadlineGet, type RequestedScope } from "./handler";
import { readPolicyBrief } from "./brief";
import type { DeadlineScope } from "./scope";
import type { BriefAnnouncementRow, DeadlineBucket, ReadCompany, ReadSource } from "./types";

// 2026-12-23 10:00 KST
const NOW = new Date("2026-12-23T01:00:00Z");
const ALL: DeadlineScope = { kind: "all" };

const BUCKET: DeadlineBucket = {
  bucketKey: "B1", repAnnouncementId: "rep", announcementIds: ["other", "rep"], title: "청년 채용 장려금", agency: "고용노동부",
  category: "무상지원금", url: "https://example.com/notice", applyEnd: new Date("2026-12-30T05:00:00Z"), summary: "묶음 요약", amountText: "",
  supportType: "cashFree",
};
const row = (id: string, over: Partial<BriefAnnouncementRow> = {}): BriefAnnouncementRow => ({
  id, summary: "", targetText: "", applyPeriodText: "", amountText: "", attachments: [], raw: {}, structure: null, structureStatus: "pending", ...over,
});
const company = (customerKey: string, companyName: string, readConsultantIds: string[] = ["u1"]): ReadCompany => ({
  customerKey, companyName, consultant: "김컨설", consultantNames: ["김컨설"], readConsultantIds, statusText: "", profileGaps: [],
});
const COMPANIES = [company("b:1234567891", "가나상사"), company("b:2234567892", "다라상사", ["u2"]), company("p:01000000000", "번호없는상사")];

function source(rows: BriefAnnouncementRow[], over: Partial<ReadSource> = {}): ReadSource {
  return {
    companies: async (f) => COMPANIES.filter((c) => (f.customerKeys === undefined || f.customerKeys.includes(c.customerKey))
      && (f.readerId === undefined || c.readConsultantIds.includes(f.readerId))),
    buckets: async (keys) => (keys === undefined || keys.includes("B1") ? [BUCKET] : []),
    matchCounts: async () => [],
    matches: async (f) => COMPANIES.filter((c) => f.customerKeys === null || f.customerKeys.includes(c.customerKey)).map((c) => ({
      customerKey: c.customerKey, bucketKey: "B1", repAnnouncementId: "rep", verdict: "fit" as const, fitLabels: [], toCheck: [], gaps: [],
    })),
    matchKeys: async () => [],
    progress: async () => [],
    announcements: async (ids) => rows.filter((r) => ids.includes(r.id)),
    companyFiles: async () => new Map<string, HeldFile[]>(),
    lastRun: async () => null,
    ...over,
  };
}
const read = (rows: BriefAnnouncementRow[], over: Partial<ReadSource> = {}) => readPolicyBrief(ALL, { bucketKey: "B1" }, NOW, source(rows, over));

const STRUCTURE = {
  benefitSummary: "1인당 월 60만 원씩 12개월", supportAmountText: "최대 720만 원",
  aiSummary: { purpose: "청년 채용 촉진", target: "5인 이상 기업", scale: "", scaleItems: ["전국 1만 명", " "] },
  conditions: [
    { key: "employees", op: "gte", value: 5, rawText: "상시근로자 5인 이상", machineReadable: true },
    { key: "employees", op: "gte", value: 5, rawText: "상시근로자 5인 이상", machineReadable: true },
    { key: "region", op: "in", value: [], rawText: "", machineReadable: false },
  ],
  humanCheck: ["최근 1년 감원 여부"], documents: ["사업자등록증", "근로계약서 사본"], verified: true,
};

describe("readPolicyBrief — 자부담", () => {
  const evidence = "정부지원금 70%, 기업 자부담 30%";
  const burdenOf = async (supportType: DeadlineBucket["supportType"], supportEvidence: unknown) => {
    const rows = [row("rep", { structure: { ...STRUCTURE, supportEvidence }, structureStatus: "done" })];
    return (await read(rows, { buckets: async () => [{ ...BUCKET, supportType }] }))?.brief.burden;
  };
  it("자부담 있는 현금 지원이면 공고에 적힌 내용을 싣는다", async () => {
    expect(await burdenOf("cashShared", evidence)).toBe(evidence);
  });
  it("그 밖의 지원 형태이거나 적힌 내용이 없으면 비운다", async () => {
    expect(await burdenOf("cashFree", evidence)).toBe("");
    expect(await burdenOf("unknown", evidence)).toBe("");
    expect(await burdenOf("cashShared", undefined)).toBe("");
  });
});

describe("readPolicyBrief — 공고 내용", () => {
  it("정리본이 있으면 핵심 내용·금액·조건·서류를 정리본에서 읽는다(빈 줄·겹친 줄은 뺀다)", async () => {
    const view = await read([row("rep", { structure: STRUCTURE, structureStatus: "done" })]);
    expect(view?.brief).toMatchObject({
      title: "청년 채용 장려금", url: "https://example.com/notice", applyEnd: "2026-12-30", dDay: 7, supportType: "cashFree",
      benefit: "1인당 월 60만 원씩 12개월", amount: "최대 720만 원", purpose: "청년 채용 촉진", target: "5인 이상 기업", scaleItems: ["전국 1만 명"],
      humanCheck: ["최근 1년 감원 여부"], docsFrom: "announcement",
    });
    expect(view?.brief.conditions.map((c) => c.text)).toEqual(["상시근로자 5인 이상"]);
    expect(view?.brief.docs.map((d) => d.label)).toHaveLength(2);
  });

  it("정리 전이면 정리본을 쓰지 않고 출처가 준 글을 줄을 살려 보여 준다", async () => {
    const view = await read([row("rep", {
      structure: STRUCTURE, structureStatus: "pending", applyPeriodText: "",
      raw: { 지원내용: "○ 지원 1\r\n○ <b>지원 2</b>", 지원대상: "중소기업", 신청기한: "상시", 신청방법: "온라인\n방문", 문의처: "1350", 온라인신청사이트URL: "www.work24.go.kr" },
    })]);
    expect(view?.brief).toMatchObject({
      benefit: "○ 지원 1\n○ 지원 2", target: "중소기업", applyPeriod: "상시", applyMethod: "온라인\n방문", contact: "1350",
      receiptUrl: "https://www.work24.go.kr", conditions: [],
    });
  });

  it("공고 줄이 없어도 묶음에 담긴 내용으로 보여 준다", async () => {
    const view = await read([]);
    expect(view?.brief).toMatchObject({ benefit: "묶음 요약", url: "https://example.com/notice", docsFrom: "basic", attachments: [] });
  });

  it.each(["javascript:alert(1)", "신청 사이트 없음", "https://example.com/notice"])("접수 주소가 %s 면 따로 싣지 않는다", async (value) => {
    expect((await read([row("rep", { raw: { applyUrl: value } })]))?.brief.receiptUrl).toBe("");
  });

  it.each([
    ["복지로(www.bokjiro.go.kr)에서 신청", "https://www.bokjiro.go.kr"],
    ["누리집 www.work24.go.kr에서 접수", "https://www.work24.go.kr"],
    ["접수: https://a.go.kr/apply?id=1. 문의 1350", "https://a.go.kr/apply?id=1"],
    ["https://a.go.kr/view.do?name=한글", "https://a.go.kr/view.do?name=한글"],
    ["http://한국지원.kr 참고", ""],
  ])("접수 주소 글 「%s」에서 주소만 읽는다", async (value, want) => {
    expect((await read([row("rep", { raw: { applyUrl: value } })]))?.brief.receiptUrl).toBe(want);
  });

  it("한국어 꺾쇠 갈래는 지우지 않는다", async () => {
    const view = await read([row("rep", { raw: { 지원대상: "<개인사업자>\n<b>소상공인</b>", 구비서류: "<개인사업자>\n주민등록등본" } })]);
    expect(view?.brief.target).toBe("<개인사업자>\n소상공인");
    expect(view?.brief.docs).toEqual([{ label: "주민등록등본", by: "customer", when: "개인사업자만" }]);
  });

  it("창업지원 공고의 나뉜 신청 방법을 이름과 함께 잇는다", async () => {
    const view = await read([row("rep", { raw: { aply_mthd_onli_rcpt_istc: "누리집", aply_mthd_eml_rcpt_istc: "a@b.kr" } })]);
    expect(view?.brief.applyMethod).toBe("온라인: 누리집\n이메일: a@b.kr");
  });

  it("읽기 상태를 적은 안내 글은 고객에게 물을 것에서 뺀다", async () => {
    const view = await read([row("rep", { structure: { ...STRUCTURE, humanCheck: ["원문 없는 조건이 있음 — 공고문에서 자격 확인 필요", UNREADABLE_STRUCTURE_NOTE, "수출 실적이 있는 기업"] }, structureStatus: "done" })]);
    expect(view?.brief.humanCheck).toEqual(["수출 실적이 있는 기업"]);
  });

  it("정리본 모양이 어긋나도 오류 없이 빈 칸으로 둔다", async () => {
    const view = await read([row("rep", { structure: { conditions: "x", documents: [1, null], aiSummary: null, humanCheck: {} }, structureStatus: "done", raw: null, attachments: "x" })]);
    expect(view?.brief).toMatchObject({ conditions: [], humanCheck: [], scaleItems: [], attachments: [], docsFrom: "basic" });
  });
});

describe("readPolicyBrief — 필요한 자료의 출처", () => {
  it("정리본에 서류가 없으면 보조금24 구비서류를 쓴다", async () => {
    const view = await read([row("rep", { structure: { documents: [] }, structureStatus: "done", raw: { 구비서류: "○ 사업자등록증\n○ 통장 사본" } })]);
    expect(view?.brief.docsFrom).toBe("gov24");
    expect(view?.brief.docs).toHaveLength(2);
  });

  it("「해당없음」이면 낼 서류가 없다고 알린다", async () => {
    expect((await read([row("rep", { raw: { 구비서류: "해당없음" } })]))?.brief).toMatchObject({ docsFrom: "none-needed", docs: [] });
    expect((await read([row("rep", { raw: { 구비서류: "구비서류\n해당없음" } })]))?.brief).toMatchObject({ docsFrom: "none-needed", docs: [] });
  });

  it("대표 공고에 없으면 같은 사업의 다른 공고 서류를 쓰고 출처를 밝힌다", async () => {
    expect((await read([row("rep"), row("other", { raw: { 구비서류: "사업자등록증" } })]))?.brief.docsFrom).toBe("sibling");
  });

  it("다른 공고가 「해당없음」이어도 이 공고까지 없다고 하지 않는다", async () => {
    const view = await read([row("rep"), row("other", { raw: { 구비서류: "해당없음" } })]);
    expect(view?.brief.docsFrom).toBe("basic");
    expect(view?.brief.docs.length).toBeGreaterThan(0);
  });
});

describe("readPolicyBrief — 첨부", () => {
  const attachments = [{ name: "공고문.hwp", url: "https://files.example.com/1", kind: "hwp" }];
  it("그냥 열리는 첨부는 주소 그대로 준다", async () => {
    expect((await read([row("rep", { attachments })]))?.brief.attachments).toMatchObject([{ name: "공고문.hwp", url: "https://files.example.com/1" }]);
  });
});

describe("readPolicyBrief — 업체 자료", () => {
  const rows = [row("rep", { raw: { 구비서류: "사업자등록증\n통장 사본" } })];
  const files = new Map<string, HeldFile[]>([["1234567891", [{ url: "/api/upload/a1", name: "가나상사 사업자등록증.pdf", uploadedYmd: "20261220" }]]]);

  it("범위 안에서 해당하는 업체마다 가진 자료와 받을 자료를 센다", async () => {
    const view = await read(rows, { companyFiles: async () => files });
    expect(view?.company).toBeNull();
    const [first, second, third] = view?.companies ?? [];
    expect(first).toMatchObject({ customerKey: "b:1234567891", files: "ok", counts: { need: 1 } });
    expect(first?.need).toHaveLength(1);
    expect(second).toMatchObject({ customerKey: "b:2234567892", files: "ok", counts: { need: 2 } });
    expect(third).toMatchObject({ customerKey: "p:01000000000", files: "no-bizno" });
  });

  it("자리만 채운 사업자번호(같은 숫자 열 번)로는 파일을 찾지 않는다 — 남의 파일이 섞이지 않게", async () => {
    const companyFiles = vi.fn<(biznos: string[]) => Promise<Map<string, HeldFile[]>>>(async () => new Map([["0000000000", [{ url: "/api/upload/x", name: "사업자등록증.pdf" }]]]));
    const src = source(rows, { companyFiles });
    const view = await readPolicyBrief(ALL, { bucketKey: "B1" }, NOW, { ...src, companies: async () => [company("b:0000000000", "자리채움상사")], matches: async () => (await src.matches({ customerKeys: null })).slice(0, 1).map((m) => ({ ...m, customerKey: "b:0000000000" })) });
    expect(companyFiles.mock.calls.flatMap(([biznos]) => biznos)).toEqual([]);
    expect(view?.companies[0]).toMatchObject({ customerKey: "b:0000000000", files: "no-bizno", counts: { have: 0 } });
  });

  it("범위 안 업체의 사업자번호로만 첨부를 찾는다", async () => {
    const companyFiles = vi.fn<(biznos: string[]) => Promise<Map<string, HeldFile[]>>>(async () => files);
    const view = await readPolicyBrief({ kind: "reader", readerId: "u2" }, { bucketKey: "B1" }, NOW, source(rows, { companyFiles }));
    expect(companyFiles.mock.calls).toEqual([[["2234567892"]]]);
    expect(view?.companies.map((c) => c.customerKey)).toEqual(["b:2234567892"]);
  });

  it("업체를 고르면 그 업체의 자료 목록과 가진 파일을 준다", async () => {
    const view = await readPolicyBrief(ALL, { bucketKey: "B1", customerKey: "b:1234567891" }, NOW, source(rows, { companyFiles: async () => files }));
    expect(view?.companies).toEqual([]);
    expect(view?.company).toMatchObject({ companyName: "가나상사", files: "ok" });
    expect(view?.company?.items.filter((i) => i.file).map((i) => i.file?.url)).toEqual(["/api/upload/a1"]);
  });

  it("범위 밖 업체를 고르면 아무것도 주지 않고 첨부도 찾지 않는다", async () => {
    const companyFiles = vi.fn<(biznos: string[]) => Promise<Map<string, HeldFile[]>>>(async () => files);
    const view = await readPolicyBrief({ kind: "reader", readerId: "u2" }, { bucketKey: "B1", customerKey: "b:1234567891" }, NOW, source(rows, { companyFiles }));
    expect(view).toBeNull();
    expect(companyFiles).not.toHaveBeenCalled();
  });

  it("첨부 자리가 없는 앱이면 까닭을 남긴다", async () => {
    const src = source(rows);
    delete src.companyFiles;
    expect((await readPolicyBrief(ALL, { bucketKey: "B1" }, NOW, src))?.companies.map((c) => c.files)).toEqual(["off", "off", "off"]);
  });
});

describe("통로(view=brief)", () => {
  const call = (query: string, scopeOf: (r: RequestedScope) => DeadlineScope = () => ALL) =>
    handleDeadlineGet(new URLSearchParams(query), scopeOf, { now: NOW, src: source([row("rep")]), allowExport: false });

  it("업체를 고르지 않으면 요청한 범위로, 고르면 볼 수 있는 전부로 읽는다", async () => {
    const seen: RequestedScope[] = [];
    const scopeOf = (r: RequestedScope) => (seen.push(r), ALL);
    expect((await call("view=brief&bucket=B1&scope=mine", scopeOf)).status).toBe(200);
    expect((await call("view=brief&bucket=B1&customerKey=b:1234567891&scope=mine", scopeOf)).status).toBe(200);
    expect(seen).toEqual(["mine", null]);
  });

  it.each([
    ["view=brief", 400, "공고를 골라 주세요."],
    ["view=brief&bucket=B1&customerKey=%27", 400, "업체를 골라 주세요."],
    ["view=brief&bucket=NOPE", 404, "공고를 찾지 못했습니다."],
    ["view=brief&bucket=B1&customerKey=b:9999999999", 404, "공고를 찾지 못했습니다."],
  ])("%s → %i", async (query, status, message) => {
    const result = await call(query);
    expect(result.status).toBe(status);
    expect(result.body).toMatchObject({ success: false, error: { message } });
  });
});
