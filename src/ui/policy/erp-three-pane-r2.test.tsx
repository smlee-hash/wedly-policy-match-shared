import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ErpThreePaneScreen from "./ErpThreePaneScreen";
import { ErpPolicyDetailView, type ErpDetailData } from "./ErpPolicyDetailView";
import { ERP_POLICY_MATCH_ENDPOINTS } from "./endpoints";
import { applyDocumentFields } from "./document-prefill";
import { validateAndSetProfileField } from "./erp-three-pane-logic";
import { deriveProfileFlags } from "../../engine/profile-derive";
import { PROFILE_STORAGE_KEY } from "./step-state";
import type { BusinessProfile } from "../../engine/match-engine";
import type { DocumentFieldKey, DocumentPrefillResult } from "../../documents/types";
import type { FundingItem } from "../../funding/funding-map";
import type { FundingMapPayload } from "../FundingMap";
import { MiniReact, findNode, flushMicrotasks, makeDiagnosis, mockJsonResponse as jsonRes, textOf } from "./erp-test-harness";

vi.mock("@wedly/ui-shared/design/search-field", () => import("./search-field-test-double"));

const htmlText = (s: string) => s.replace(/<!-- -->/g, "");
const makeItem = (refId: string): FundingItem => ({
  id: `a:${refId}`, refId, kind: "announcement", group: "policy", title: `공고 ${refId}`, agency: "예시기관",
  url: "https://example.kr/n", applyUrl: "https://example.kr/a", targetText: "", amountText: "최대 1억 원",
  amountMaxWon: 100_000_000, rateText: "", rateMin: null,
  deadline: { kind: "date", date: "2027-02-01", text: "2027.02.01", dDay: 10 }, where: "",
  fit: [{ label: "조건", verdict: "pass", note: "충족" }], fitVerdict: "fit",
  humanCheck: 0, score: 90, why: "조건 충족", source: "smes24", isNew: false,
});
const makeFunding = (items: FundingItem[]): FundingMapPayload => ({
  generatedAt: "2026-12-31T00:00:00.000Z",
  glance: { open: items.length, soon: 0, grantFit: 0, grantMaxWon: null, minRate: null },
  profileGaps: [], unclassified: 0,
  groups: [{ group: "policy", total: items.length, fit: items.length, unverified: 0, excluded: 0, soon: 0, truncated: false, unclassifiedCounts: { fit: 0, unverified: 0, excluded: 0 }, items }],
});

const CUSTOMER_A: BusinessProfile = {
  companyName: "가나다식품", bizno: "111-81-11111", industry: "식품제조업", employeeCount: 12,
  loanUses: [{ agency: "신용보증기금", name: "신용보증기금", status: "in-use", source: "기업상태표" }],
  loanUsesComplete: true, loanDelinquentDays: 45, delinquentLenders: ["예시은행"],
  closedOrLongSuspended: true, closedDate: "2025-01-01",
};
const CUSTOMER_B: BusinessProfile = { companyName: "나다라테크", bizno: "222-81-22222", industry: "소프트웨어개발", employeeCount: 30 };

async function settle(app: MiniReact) {
  await flushMicrotasks(); app.rerender(); await flushMicrotasks(); app.rerender();
}
async function searchCustomer(app: MiniReact, query: string) {
  const input = findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === "기존 고객 검색 (사업자번호 또는 상호)");
  (input!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: query } });
  app.rerender();
  await (findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("찾기"))!.props.onClick as () => Promise<void>)();
  await settle(app);
}
async function setInput(app: MiniReact, label: string, value: string) {
  const input = findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === label);
  (input!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } });
  app.rerender();
  (findNode(app.tree, (n) => n.type === "input" && n.props["aria-label"] === label)!.props.onBlur as () => void)();
  await settle(app);
}
async function uploadDoc(app: MiniReact, fileName = "doc.pdf") {
  const openBtn = findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("서류로 채우기"));
  if (openBtn && openBtn.props["aria-expanded"] === false) { (openBtn.props.onClick as () => void)(); app.rerender(); }
  const fileInput = findNode(app.tree, (n) => n.type === "input" && n.props.type === "file");
  await (fileInput!.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
    target: { files: [new File(["dummy"], fileName, { type: "application/pdf" })], value: fileName },
  });
  await settle(app);
}
function mountScreen(storageScope?: string) {
  const app = new MiniReact();
  app.render(<ErpThreePaneScreen endpoints={{ ...ERP_POLICY_MATCH_ENDPOINTS, sources: undefined }} features={{ erpThreePane: true, profileStorageScope: storageScope }} />);
  return app;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("R2 P1-1: 서류 충돌 선택(handleApplyDocChoice)으로 bizno 변경 시 고객 열쇠·숨은 필드·초안 오염 차단", () => {
  it("고객 A에서 bizno 충돌 222-81-22222 선택 시 숨은 필드 제거 + 후속 업로드 customerKey null + 고객 A 재검색 비오염", async () => {
    const diagnoseBodies: BusinessProfile[] = [];
    const uploadedKeys: Array<FormDataEntryValue | null> = [];
    let docCall = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/prefill?query=")) return jsonRes({ success: true, data: CUSTOMER_A });
      if (url.includes("/document-prefill")) {
        docCall += 1;
        uploadedKeys.push((init?.body as FormData).get("customerKey"));
        if (docCall === 1) {
          const data: DocumentPrefillResult = {
            fields: { bizno: "111-81-11111" },
            sources: { bizno: { files: ["a.pdf"], docTypes: ["biz-registration"] } },
            conflicts: [{
              field: "bizno",
              options: [
                { value: "111-81-11111", files: ["a.pdf"], docTypes: ["biz-registration"] },
                { value: "222-81-22222", files: ["b.pdf"], docTypes: ["company-status"] },
              ],
              recommended: 0,
            }],
            files: [{ name: "a.pdf", status: "read", docType: "biz-registration", fields: ["bizno"] }],
          };
          return jsonRes({ success: true, data });
        }
        return jsonRes({ success: true, data: { fields: {}, sources: {}, conflicts: [], files: [] } });
      }
      if (url.includes("/diagnose")) {
        diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile);
        return jsonRes({ success: true, data: makeDiagnosis() });
      }
      return jsonRes({ success: true, data: makeFunding([makeItem("a1")]) });
    }));

    const app = mountScreen();
    await settle(app);
    await searchCustomer(app, "가나다식품");
    await uploadDoc(app, "both.pdf");

    const choiceBtn = findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("222-81-22222"));
    expect(choiceBtn ? textOf(choiceBtn) : "").toContain("222-81-22222");
    (choiceBtn!.props.onClick as () => void)();
    await settle(app);

    const afterChoice = diagnoseBodies[diagnoseBodies.length - 1];
    expect(afterChoice.bizno).toBe("222-81-22222");
    expect(afterChoice.loanUses).toBeUndefined();
    expect(afterChoice.loanDelinquentDays).toBeUndefined();
    expect(afterChoice.closedOrLongSuspended).toBeUndefined();
    expect(afterChoice.closedDate).toBeUndefined();

    await uploadDoc(app, "second.pdf");
    expect(uploadedKeys[1]).toBeNull();
    await searchCustomer(app, "가나다식품");
    expect(diagnoseBodies[diagnoseBodies.length - 1].bizno).toBe("111-81-11111");
    app.unmount();
  });
});

describe("R2 P1-2: loadedBiznoRef 비어 있을 때 타 업체 bizno 서류 업로드 시 draftsRef 오염 차단", () => {
  it("bizno 직접 입력(222-81-22222) 후 타 업체 서류(333-81-33333) 업로드 시 새 스코프로 분리되고 고객 B DB 비오염", async () => {
    const diagnoseBodies: BusinessProfile[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/prefill?query=")) return jsonRes({ success: true, data: CUSTOMER_B });
      if (url.includes("/document-prefill")) {
        return jsonRes({
          success: true,
          data: {
            fields: { bizno: "333-81-33333", industry: "건설업", employeeCount: 99 }, sources: {}, conflicts: [],
            files: [{ name: "c.pdf", status: "read", docType: "biz-registration", fields: ["bizno", "industry", "employeeCount"] }],
          },
        });
      }
      if (url.includes("/diagnose")) {
        diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile);
        return jsonRes({ success: true, data: makeDiagnosis() });
      }
      return jsonRes({ success: true, data: makeFunding([makeItem("a1")]) });
    }));

    const app = mountScreen();
    await settle(app);
    await setInput(app, "사업자번호", "2228122222");
    await uploadDoc(app, "c.pdf");
    const afterC = diagnoseBodies[diagnoseBodies.length - 1];
    expect(afterC.bizno).toBe("333-81-33333");
    expect(afterC.industry).toBe("건설업");
    expect(afterC.employeeCount).toBe(99);

    await searchCustomer(app, "222-81-22222");
    const afterB = diagnoseBodies[diagnoseBodies.length - 1];
    expect(afterB.bizno).toBe("222-81-22222");
    expect(afterB.industry).toBe("소프트웨어개발");
    expect(afterB.employeeCount).toBe(30);
    app.unmount();
  });

  it("DB에 bizno 없는 고객 A 불러오기 후 서로 다른 bizno 서류 2건 연속 업로드 시 숨은 필드 제거 및 첨부 열쇠 해제", async () => {
    const noBizA: BusinessProfile = { companyName: "무번호상사", loanDelinquentDays: 30, closedOrLongSuspended: true };
    const diagnoseBodies: BusinessProfile[] = [];
    const uploadedKeys: Array<FormDataEntryValue | null> = [];
    let call = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/prefill?query=")) return jsonRes({ success: true, data: noBizA });
      if (url.includes("/document-prefill")) {
        call += 1;
        uploadedKeys.push((init?.body as FormData).get("customerKey"));
        const bizno = call === 1 ? "111-81-11111" : call === 2 ? "222-81-22222" : undefined;
        return jsonRes({ success: true, data: { fields: bizno ? { bizno } : {}, sources: {}, conflicts: [], files: [] } });
      }
      if (url.includes("/diagnose")) {
        diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile);
        return jsonRes({ success: true, data: makeDiagnosis() });
      }
      return jsonRes({ success: true, data: makeFunding([]) });
    }));

    const app = mountScreen();
    await settle(app);
    await searchCustomer(app, "무번호상사");
    await uploadDoc(app, "1.pdf");
    await uploadDoc(app, "2.pdf");
    const after2 = diagnoseBodies[diagnoseBodies.length - 1];
    expect(after2.bizno).toBe("222-81-22222");
    expect(after2.loanDelinquentDays).toBeUndefined();
    expect(after2.closedOrLongSuspended).toBeUndefined();
    await uploadDoc(app, "3.pdf");
    expect(uploadedKeys[2]).toBeNull();
    app.unmount();
  });
});

describe("R2 P1-3: 새로고침(sessionStorage 복원) 뒤 loadedBiznoRef·loadedCompanyNameRef 복원", () => {
  it("새로고침 복원 직후 상호 변경·삭제 및 타 업체 서류 업로드 시 이전 고객 bizno·숨은 필드가 모두 제거된다", async () => {
    const run = async (mode: "rename" | "clear" | "doc") => {
      const map = new Map<string, string>([[`${PROFILE_STORAGE_KEY}:u1`, JSON.stringify(CUSTOMER_A)]]);
      vi.stubGlobal("window", { sessionStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } } });
      const diagnoseBodies: BusinessProfile[] = [];
      vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/prefill?query=")) return jsonRes({ success: true, data: CUSTOMER_A });
        if (url.includes("/document-prefill")) return jsonRes({ success: true, data: { fields: { bizno: "222-81-22222", industry: "건설업" }, sources: {}, conflicts: [], files: [] } });
        if (url.includes("/diagnose")) { diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile); return jsonRes({ success: true, data: makeDiagnosis() }); }
        return jsonRes({ success: true, data: makeFunding([makeItem("a1")]) });
      }));
      const app = mountScreen("u1");
      await settle(app);
      if (mode === "rename") await setInput(app, "상호", "신규회사B");
      else if (mode === "clear") {
        const nameRow = findNode(app.tree, (n) => n.props["data-field"] === "name");
        (findNode(nameRow!, (n) => n.type === "button" && textOf(n) === "지우기")!.props.onClick as () => void)();
        await settle(app);
      } else await uploadDoc(app, "b.pdf");
      const last = diagnoseBodies[diagnoseBodies.length - 1];
      let backA: BusinessProfile | null = null;
      if (mode === "doc") { await searchCustomer(app, "가나다식품"); backA = diagnoseBodies[diagnoseBodies.length - 1]; }
      app.unmount();
      return { last, backA };
    };

    const r1 = await run("rename");
    expect(r1.last.bizno).toBeUndefined();
    expect(r1.last.loanUses).toBeUndefined();
    expect(r1.last.loanDelinquentDays).toBeUndefined();
    expect(r1.last.closedOrLongSuspended).toBeUndefined();
    expect(r1.last.closedDate).toBeUndefined();

    const r2 = await run("clear");
    expect(r2.last.bizno).toBeUndefined();
    expect(r2.last.loanUses).toBeUndefined();
    expect(r2.last.loanDelinquentDays).toBeUndefined();

    const r3 = await run("doc");
    expect(r3.last.bizno).toBe("222-81-22222");
    expect(r3.last.loanUses).toBeUndefined();
    expect(r3.last.loanDelinquentDays).toBeUndefined();
    expect(r3.last.closedOrLongSuspended).toBeUndefined();
    expect(r3.backA?.bizno).toBe("111-81-11111");
  });
});

describe("R2 P2-4: ErpPolicyDetailView missingConditions는 이미 채워진 칸을 제외한다", () => {
  it("certTypes·patentCount·businessAddress가 채워져 있으면 부족한 조건에 칸이 비어 있습니다로 뜨지 않는다", () => {
    const detail: ErpDetailData = {
      id: "a1", source: "smes24", title: "인증·특허 지원", agency: "예시기관", category: "정책자금", region: "서울",
      summary: "", targetText: "", applyStart: null, applyEnd: null, applyPeriodText: "상시",
      url: "https://example.kr/a1", status: "open", attachments: [],
      structure: {
        conditions: [
          { key: "certRequired", op: "eq", value: true, rawText: "인증 보유 기업", machineReadable: true },
          { key: "patentRequired", op: "eq", value: true, rawText: "특허 보유 기업", machineReadable: true },
          { key: "region", op: "in", value: ["서울"], rawText: "서울 소재", machineReadable: true },
          { key: "noTaxDelinquency", op: "eq", value: true, rawText: "국세·지방세 체납 없음", machineReadable: true },
        ],
        humanCheck: [], documents: [], verified: true,
      },
      structureStatus: "done", structuredAt: "2026-12-28T00:00:00.000Z", applyMethod: "", contact: "", receiptSiteUrl: "",
    };
    const html = htmlText(renderToStaticMarkup(
      <ErpPolicyDetailView
        detail={detail} tab="판정" onTabChange={() => {}}
        profile={{ certTypes: ["벤처", "이노비즈"], patentCount: 2, businessAddress: "경기 성남시" }}
        fitVerdict="unverified" diagnoseItem={null} endpoints={ERP_POLICY_MATCH_ENDPOINTS}
        verdict={null} verdictBusy={false} verdictNote="" onRunVerdict={() => {}}
        btItems={null} btBusy={false} btNote="" onRunBreakthrough={() => {}}
        onRetryBreakthrough={() => {}} onAskInstructor={() => {}} onFillField={() => {}}
      />,
    ));
    expect(html).not.toContain("「보유 인증」 칸이 비어 있습니다");
    expect(html).not.toContain("「특허·지재권」 칸이 비어 있습니다");
    expect(html).not.toContain("「사업장 주소」 칸이 비어 있습니다");
    expect(html).toContain("부족한 조건 1개");
    expect(html).toContain("「세금·4대보험 체납」 칸이 비어 있습니다");
  });
});

describe("R2 P2-5: 업체 전환 시 commitProfile resetSelection=true 일관 적용", () => {
  it("고객 A 조회 성공 후 bizno 수동 변경·타 업체 서류 전환 시 새 /funding-map 500이면 고객 A 목록이 남지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/prefill?query=")) return jsonRes({ success: true, data: CUSTOMER_A });
      if (url.includes("/document-prefill")) return jsonRes({ success: true, data: { fields: { bizno: "333-81-33333" }, sources: {}, conflicts: [], files: [] } });
      if (url.includes("/diagnose")) return jsonRes({ success: true, data: makeDiagnosis() });
      if (url.includes("/funding-map")) {
        const body = JSON.parse(String(init?.body)) as { profile?: BusinessProfile };
        if (body.profile?.bizno === "222-81-22222" || body.profile?.bizno === "333-81-33333") {
          return jsonRes({ success: false, error: { message: "새 업체 목록 조회 실패" } }, 500);
        }
        return jsonRes({ success: true, data: makeFunding([makeItem("a1")]) });
      }
      return jsonRes({ success: true, data: {} });
    }));
    const app = mountScreen();
    await settle(app);
    await searchCustomer(app, "가나다식품");
    expect(textOf(app.tree)).toContain("공고 a1");

    await setInput(app, "사업자번호", "2228122222");
    expect(textOf(app.tree)).not.toContain("공고 a1");
    expect(textOf(app.tree)).toContain("새 업체 목록 조회 실패");

    await searchCustomer(app, "가나다식품");
    expect(textOf(app.tree)).toContain("공고 a1");
    await uploadDoc(app, "c.pdf");
    expect(textOf(app.tree)).not.toContain("공고 a1");
    expect(textOf(app.tree)).toContain("새 업체 목록 조회 실패");
    app.unmount();
  });
});

describe("R2 P2-6: certTypes 서류 적용·충돌 선택 시 orgTypes 정리 + bizno 89·90 전환 시 구 isCorporation 제거", () => {
  it("applyDocumentFields로 certTypes 변경 시 기존 여성기업·사회적기업 orgTypes가 제거된다", () => {
    const out = applyDocumentFields(
      { certTypes: ["여성기업"], orgTypes: ["여성기업", "착한가격업소"] },
      { fields: { certTypes: ["벤처"] }, sources: {}, conflicts: [], files: [] },
      new Set<DocumentFieldKey>(),
    );
    expect(deriveProfileFlags(out.next).orgTypes).toEqual(["착한가격업소"]);
  });

  it("handleApplyDocChoice로 certTypes 변경 시 기존 여성기업 orgTypes가 제거된다", async () => {
    const diagnoseBodies: BusinessProfile[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/prefill?query=")) return jsonRes({ success: true, data: { companyName: "여성기업A", bizno: "111-81-11111", certTypes: ["여성기업"], orgTypes: ["여성기업"] } });
      if (url.includes("/document-prefill")) {
        const data: DocumentPrefillResult = {
          fields: { certTypes: ["여성기업"] }, sources: {},
          conflicts: [{ field: "certTypes", options: [{ value: ["여성기업"], files: ["a.pdf"], docTypes: ["company-status"] }, { value: ["벤처"], files: ["b.pdf"], docTypes: ["company-status"] }], recommended: 0 }],
          files: [],
        };
        return jsonRes({ success: true, data });
      }
      if (url.includes("/diagnose")) { diagnoseBodies.push((JSON.parse(String(init?.body)) as { profile: BusinessProfile }).profile); return jsonRes({ success: true, data: makeDiagnosis() }); }
      return jsonRes({ success: true, data: makeFunding([]) });
    }));
    const app = mountScreen();
    await settle(app);
    await searchCustomer(app, "여성기업A");
    await uploadDoc(app, "certs.pdf");
    (findNode(app.tree, (n) => n.type === "button" && textOf(n).includes("벤처"))!.props.onClick as () => void)();
    await settle(app);
    const last = diagnoseBodies[diagnoseBodies.length - 1];
    expect(last.certTypes).toEqual(["벤처"]);
    expect(last.orgTypes).toBeUndefined();
    app.unmount();
  });

  it("validateAndSetProfileField(bizno)가 89·90으로 바뀌면 이전 isCorporation을 제거한다", () => {
    const r89 = validateAndSetProfileField({ bizno: "111-81-11111", isCorporation: true }, "bizno", "123-89-12345");
    expect(r89.ok).toBe(true);
    if (r89.ok) expect(r89.next.isCorporation).toBeUndefined();
    const r90 = validateAndSetProfileField({ bizno: "111-81-11111", isCorporation: true }, "bizno", "123-90-12345");
    expect(r90.ok).toBe(true);
    if (r90.ok) expect(r90.next.isCorporation).toBeUndefined();
  });
});
