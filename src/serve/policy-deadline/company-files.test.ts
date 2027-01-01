// 업체가 낸 첨부 읽기 — 표 셋을 사업자번호로 모으고, 숨김·겹침·다른 앱 주소·이름 정리 기록을 다룬다.
import { describe, expect, it, vi } from "vitest";
import { openableFileUrl, readCompanyFiles, type CompanyFilesDb } from "./company-files";

type Rows = Record<string, unknown>[];

/** 표 이름이 든 SQL 마다 다른 줄을 돌려주는 가짜 DB. */
function fakeDb(rows: Record<string, Rows>) {
  const query = vi.fn<(sql: string, ids: string[]) => Promise<Rows>>(async (sql) => Object.entries(rows).find(([table]) => sql.includes(`FROM "${table}"`))?.[1] ?? []);
  return { db: { $queryRawUnsafe: query } as unknown as CompanyFilesDb, query };
}

describe("openableFileUrl", () => {
  it.each([
    ["/api/upload/a1", "/api/upload/a1"],
    ["https://wedly-erp-production.up.railway.app/api/upload/a1", "/api/upload/a1"],
    ["https://hive.wedly.kr/api/upload/a1?x=1", "/api/upload/a1"],
    ["https://drive.google.com/file/d/1", "https://drive.google.com/file/d/1"],
    ["https://evil-wedly.kr.example.com/api/upload/a1", "https://evil-wedly.kr.example.com/api/upload/a1"],
    ["//example.com/a", ""],
    ["javascript:alert(1)", ""],
    ["data:text/html,x", ""],
    ["", ""],
  ])("%s → %s", (raw, expected) => expect(openableFileUrl(raw)).toBe(expected));
});

describe("readCompanyFiles", () => {
  it("번호가 없으면 DB 를 부르지 않는다", async () => {
    const { db, query } = fakeDb({});
    expect((await readCompanyFiles(db, ["", "p:010", "123", "0000000000", "1111111111"])).size).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });

  it("번호는 값으로 넘기고(조회문에 넣지 않고) 겹친 번호는 한 번만 찾는다", async () => {
    const { db, query } = fakeDb({});
    await readCompanyFiles(db, ["1234567891", "2234567892", "1234567891"]);
    // 표 3곳 + SubsidyReportEntry + JsonCache(택스봇·통합함)
    expect(query).toHaveBeenCalledTimes(5);
    for (const [sql, ids] of query.mock.calls.slice(0, 4)) {
      expect(sql).not.toContain("1234567891");
      expect(ids).toEqual(["1234567891", "2234567892"]);
    }
  });

  it("휴지통에서 되살린 줄(_deletedAt 이 빈 글)도 읽는다", async () => {
    const { db, query } = fakeDb({});
    await readCompanyFiles(db, ["1234567891"]);
    for (const [sql] of query.mock.calls.slice(0, 4)) expect(sql).toContain(`coalesce(data->>'_deletedAt', '') = ''`);
  });

  it("택스봇 보관소(JsonCache)와 통합 파일함(secstore 섹션 키 포함) 서류를 합치고, 신원 미확인·읽기 실패·키 불일치·숨김 파일은 뺀다", async () => {
    const { db } = fakeDb({
      TaxAmendmentEntry: [
        {
          bizno: "1234567891",
          slots: {
            _hiddenFileUrls: ["/api/upload/hidden-in-secstore"],
          },
        },
      ],
      JsonCache: [
        {
          key: "funding-customer-source:1234567891:taxbot:abc",
          value: {
            envelope: {
              bizno: "1234567891",
              collectedAt: "2026-12-20T09:00:00Z",
              documents: [
                { id: "d1", name: "사업자등록증명.pdf", status: "read", identityVerified: true },
                { id: "d2", name: "2025_법인세신고서.pdf", status: "read", identityVerified: true },
                { id: "d3", name: "고용산재신고서.xlsx", status: "read", identityVerified: true },
                { id: "d4", name: "다른회사_납세증명서.pdf", status: "read", identityVerified: false },
                { id: "d5", name: "스캔실패_재무제표.pdf", status: "unreadable", identityVerified: true },
                { id: "d6", name: "국세완납증명서_20250601.pdf", status: "read", identityVerified: true },
                { id: "d7", name: "2023_법인세신고서.pdf", status: "read", identityVerified: true },
              ],
            },
          },
        },
        {
          key: "funding-customer-source:1234567891:taxbot:corrupt",
          value: {
            bizno: "9999999998",
            collectedAt: "2026-12-20T09:00:00Z",
            documents: [{ id: "bad", name: "오염문서.pdf", status: "read", identityVerified: true }],
          },
        },
        {
          key: "secstore:1234567891:policy-fund:files",
          value: [
            { url: "/api/upload/s1", fileName: "법인등기부등본_20261215.pdf", uploadedAt: "2026-12-15T00:00:00Z" },
            { url: "/api/upload/hidden-in-secstore", fileName: "숨긴서류.pdf", uploadedAt: "2026-12-15T00:00:00Z" },
          ],
        },
        {
          key: "secstore:1234567891:sec2:files",
          value: [{ url: "/api/upload/s2", fileName: "임대차계약서.pdf", uploadedAt: "2026-12-16T00:00:00Z" }],
        },
      ],
    });
    const files = (await readCompanyFiles(db, ["1234567891"])).get("1234567891") ?? [];
    expect(files.map((f) => f.name)).toEqual([
      "법인등기부등본_20261215.pdf",
      "임대차계약서.pdf",
      "사업자등록증명.pdf",
      "2025_법인세신고서.pdf",
      "고용산재신고서.xlsx",
      "국세완납증명서_20250601.pdf",
      "2023_법인세신고서.pdf",
    ]);
    // 날짜 없는 실시간 택스봇 서류는 collectedYmd가 docYmd로 설정돼 보유(have) 판정에 도달한다.
    expect(files.find((f) => f.name === "사업자등록증명.pdf")).toMatchObject({ docYmd: "20261220", uploadedYmd: "20261220", fromTaxbot: true, url: "" });
    // 파일명에 8자리 날짜가 있으면 docYmd를 덮어쓰지 않아 matchCompanyDocs가 파일명 날짜(20250601)로 만료를 정확히 판정한다.
    expect("docYmd" in (files.find((f) => f.name === "국세완납증명서_20250601.pdf") ?? {})).toBe(false);
    // 귀속연도만 있는 옛 신고서는 그 해 말일(20231231)로 설정돼 만료된 옛 신고서가 유효로 오판되지 않는다.
    expect(files.find((f) => f.name === "2023_법인세신고서.pdf")).toMatchObject({ docYmd: "20231231" });
    expect(files.find((f) => f.name === "2025_법인세신고서.pdf")).toMatchObject({ docYmd: "20251231" });
    expect(files.some((f) => f.name.includes("다른회사") || f.name.includes("스캔실패") || f.name.includes("숨긴서류") || f.name.includes("오염문서"))).toBe(false);
  });

  it("표마다 흩어진 파일을 업체별로 모으고, 어느 줄에서든 숨긴 파일과 겹친 주소는 뺀다", async () => {
    const { db } = fakeDb({
      PolicyFundEntry: [
        { bizno: "1234567891", slots: { _files: [{ url: "/api/upload/a1", fileName: "사업자등록증.pdf", at: "2026-07-01T01:00:00Z" }] } },
        { bizno: "2234567892", slots: { _files: [{ url: "/api/upload/z9", name: "다른 업체.pdf" }] } },
      ],
      TaxAmendmentEntry: [
        {
          bizno: "1234567891",
          slots: {
            // 칸 값이 글로 적힌 목록이어도 읽는다.
            재무제표: JSON.stringify([
              { url: "https://wedly-erp-production.up.railway.app/api/upload/a1", name: "겹친 파일.pdf" },
              { url: "/api/upload/b2", name: "2025 재무제표.pdf" },
            ]),
            _hiddenFileUrls: ["/api/upload/c3"],
          },
        },
      ],
      LaborSubsidyEntry: [{ bizno: "1234567891", slots: { _files: [{ url: "/api/upload/c3", name: "숨긴 파일.pdf" }, { url: "javascript:x", name: "x" }, null] } }],
    });
    const files = await readCompanyFiles(db, ["1234567891", "2234567892"]);
    expect(files.get("1234567891")?.map((f) => f.name)).toEqual(["사업자등록증.pdf", "2025 재무제표.pdf"]);
    expect(files.get("1234567891")?.[0]).toMatchObject({ url: "/api/upload/a1", uploadedYmd: "20260701", system: false, otherCompany: false });
    expect(files.get("1234567891")?.[1]).toMatchObject({ category: "재무제표" });
    expect(files.get("2234567892")?.map((f) => f.name)).toEqual(["다른 업체.pdf"]);
  });

  it("이름 정리 기록에서 서류 종류·서류에 적힌 날짜·다른 회사 표시를 읽는다", async () => {
    const { db, query } = fakeDb({
      PolicyFundEntry: [{ bizno: "1234567891", slots: { _files: [{ url: "/api/upload/a1", name: "scan1.pdf" }, { url: "/api/upload/b2", name: "scan2.pdf" }] } }],
      JsonCache: [
        { key: "attachment-name:file:v1:a1", value: { docType: "국세 납세증명서", ymd: "20261201", dateSource: "document", flags: [] } },
        { key: "attachment-name:file:v1:b2", value: { docType: "사업자등록증", ymd: "20261202", dateSource: "upload", flags: ["other-company"] } },
      ],
    });
    const files = (await readCompanyFiles(db, ["1234567891"])).get("1234567891") ?? [];
    expect(query.mock.calls.at(-1)?.[1]).toEqual(["attachment-name:file:v1:a1", "attachment-name:file:v1:b2", "attachment-type:file:v1:a1", "attachment-type:file:v1:b2"]);
    expect(files[0]).toMatchObject({ docType: "국세 납세증명서", docYmd: "20261201", otherCompany: false });
    expect(files[1]).toMatchObject({ docType: "사업자등록증", otherCompany: true });
    expect("docYmd" in (files[1] ?? {})).toBe(false);
  });

  it("옛 파일의 종류만 읽어 둔 기록도 함께 읽는다 — 사람이 바꾼 이름·이름 정리 기록이 먼저고, 「모름」·낮은 확신은 없는 것과 같다", async () => {
    const ids = ["a1", "b2", "c3", "d4", "e5", "f6", "g7", "h8", "i9"];
    const { db, query } = fakeDb({
      PolicyFundEntry: [{ bizno: "1234567891", slots: { _files: ids.map((id) => ({ url: `/api/upload/${id}`, name: `KakaoTalk_${id}.jpg`, at: "2026-07-01T01:00:00Z" })) } }],
      JsonCache: [
        { key: "attachment-type:file:v1:a1", value: { docType: "사업자등록증", confidence: "high" } },
        { key: "attachment-type:file:v1:b2", value: { docType: "견적서", confidence: "high" } },
        { key: "attachment-name:file:v1:b2", value: { docType: "통장사본", confidence: "high", flags: [] } },
        { key: "attachment-type:file:v1:c3", value: { docType: null, confidence: "high" } },
        { key: "attachment-type:file:v1:d4", value: { docType: "모름", confidence: "high" } },
        { key: "attachment-type:file:v1:e5", value: { docType: "사업자등록증", confidence: "low" } },
        { key: "attachment-type:file:v1:f6", value: { docType: "사업자등록증", confidence: "medium", flags: ["other-company"] } },
        { key: "attachment-type:file:v1:g7", value: { docType: "사업자등록증", confidence: "high" } },
        { key: "attachment-name:file:v1:g7", value: { docType: null, by: "manual", flags: [] } },
        // 종류는 못 알아봤어도 다른 회사 서류라는 것은 읽었다.
        { key: "attachment-type:file:v1:h8", value: { docType: "모름", confidence: "high", flags: ["other-company"] } },
        { key: "attachment-type:file:v1:i9", value: { docType: "사업자등록증", confidence: "low", flags: ["other-company"] } },
      ],
    });
    const files = (await readCompanyFiles(db, ["1234567891"])).get("1234567891") ?? [];
    expect(query.mock.calls.at(-1)?.[1]).toEqual([...ids.map((id) => `attachment-name:file:v1:${id}`), ...ids.map((id) => `attachment-type:file:v1:${id}`)]);
    expect(files.map((f) => f.docType)).toEqual(["사업자등록증", "통장사본", undefined, undefined, undefined, "사업자등록증", undefined, undefined, undefined]);
    expect(files.map((f) => f.otherCompany)).toEqual([false, false, false, false, false, true, false, true, true]);
    // 종류만 읽은 기록의 날짜는 쓰지 않는다 — 올린 날 그대로.
    expect(files.some((f) => "docYmd" in f)).toBe(false);
  });

  it("우리 시스템이 만든 파일은 표시한다(고객이 낸 자료가 아니다)", async () => {
    const { db } = fakeDb({
      PolicyFundEntry: [{
        bizno: "1234567891",
        slots: { _files: [{ url: "/api/upload/report-1", name: "리포트.pdf" }, { url: "/api/upload/d4", name: "계약서.pdf", _source: "modusign" }, { url: "/api/upload/e5", name: "통장.pdf" }] },
      }],
    });
    expect((await readCompanyFiles(db, ["1234567891"])).get("1234567891")?.map((f) => f.system)).toEqual([true, true, false]);
  });
});
