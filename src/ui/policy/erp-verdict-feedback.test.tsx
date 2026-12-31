import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ERP_POLICY_MATCH_ENDPOINTS } from "./endpoints";
import type { DiagnoseItem } from "./PolicyMatchScreen";
import {
  deleteVerdictFeedback,
  fetchMyVerdictFeedback,
  postVerdictFeedback,
  scheduleSentenceOf,
  verdictGradeForFeedback,
} from "./erp-three-pane-logic";
import { ErpPolicyDetailView, type ErpDetailData } from "./ErpPolicyDetail";
import { ErpVerdictFeedbackView } from "./ErpVerdictFeedbackBox";

const RAW_COLOR =
  /(?:^|["\s])(?:bg|text|border|from|to)-(?:green|amber|red|sky|blue|indigo|violet|pink|gray|slate|zinc|orange|yellow|lime|emerald|teal|cyan|rose|fuchsia)-(?:50|100|200|300|400|500|600|700|800|900)\b/;
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const text = (html: string) => html.replace(/<!-- -->/g, "");

function makeDiagnoseItem(over: Partial<DiagnoseItem> = {}): DiagnoseItem {
  return {
    announcementId: "a1",
    title: "운전자금 융자",
    agency: "예시진흥공단",
    category: "정책자금",
    applyEnd: "2027-01-10T00:00:00.000Z",
    applyPeriodText: "2026.12.01 ~ 2027.01.10",
    grade: "possible",
    needsReview: false,
    failSummary: "",
    checks: { total: 4, pass: 3, fail: 0, unknown: 1, humanCheck: 0 },
    ...over,
  };
}

const SAMPLE_DETAIL: ErpDetailData = {
  id: "a1",
  source: "smes24",
  title: "운전자금 융자",
  agency: "예시진흥공단",
  category: "정책자금",
  region: "경기",
  summary: "운전자금을 지원합니다.",
  targetText: "경기도 소재 중소기업으로 설립 1년 이상, 상시근로자 5인 이상 기업을 대상으로 지원합니다.",
  applyStart: "2026-12-01T00:00:00.000Z",
  applyEnd: "2027-01-10T00:00:00.000Z",
  applyPeriodText: "2026-12-01 ~ 2027-01-10",
  url: "https://example.kr/notice/a1",
  status: "open",
  attachments: [
    { name: "모집 공고.pdf", url: "/api/files/1", kind: "pdf" },
    { name: "신청서 양식.hwp", url: "/api/files/2", kind: "hwp" },
  ],
  structure: {
    benefitSummary: "운전자금 최대 1억 원",
    supportAmountText: "최대 1억 원",
    aiSummary: {
      purpose: "작은 회사의 운영 자금 걱정을 덜어 줍니다.",
      target: "경기도 소재 제조업, 체납 없음",
      scale: "최대 1억 원",
      scaleItems: ["기업당 최대 1억 원"],
    },
    conditions: [
      { key: "region", op: "in", value: ["경기"], rawText: "경기도 소재 사업장", machineReadable: true },
      { key: "noTaxDelinquency", op: "eq", value: true, rawText: "세금과 4대보험이 밀리지 않음", machineReadable: true },
    ],
    humanCheck: [],
    documents: ["사업자등록증"],
    verified: true,
  },
  structureStatus: "done",
  structuredAt: "2026-12-28T00:00:00.000Z",
  applyMethod: "온라인 신청",
  contact: "예시진흥공단 02-0000-0000",
  receiptSiteUrl: "https://example.kr/apply/a1",
  benefitText: "낮은 이자로 운전자금을 빌려줍니다.",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("상세 2탭(판정·공고)과 접수 일정 문구(PM12~PM21)", () => {
  it("접수 일정 문구가 PM15 규칙에 맞게 생성된다", () => {
    const now = new Date("2026-12-28T00:00:00+09:00");
    expect(
      scheduleSentenceOf({ applyStart: "2027-01-04T00:00:00+09:00", applyEnd: "2027-01-30T00:00:00+09:00", applyPeriodText: "", status: "open", now }),
    ).toBe("1월 4일(월)부터 접수를 시작합니다.");
    expect(
      scheduleSentenceOf({ applyStart: "2026-12-01T00:00:00+09:00", applyEnd: "2027-01-02T00:00:00+09:00", applyPeriodText: "", status: "open", now }),
    ).toBe("지금 접수 중입니다. 마감까지 5일 남았습니다.");
    expect(
      scheduleSentenceOf({ applyStart: null, applyEnd: null, applyPeriodText: "상시 모집", status: "open", now }),
    ).toBe("마감일 없이 늘 접수합니다.");
  });

  it("판정 탭은 부족한 조건·조건 대조·AI 정밀 판정·강사에게 물어보기·돌파구·판정 피드백을 그린다", () => {
    const html = text(
      renderToStaticMarkup(
        <ErpPolicyDetailView
          detail={SAMPLE_DETAIL}
          tab="판정"
          onTabChange={() => {}}
          profile={{ bizno: "123-81-12345", businessAddress: "경기 화성시" }}
          fitVerdict="unverified"
          diagnoseItem={makeDiagnoseItem()}
          endpoints={ERP_POLICY_MATCH_ENDPOINTS}
          verdict={{
            grade: "uncertain",
            explanation: "체납 여부를 확인해 주세요.",
            checklist: [{ condition: "세금 체납 없음", status: "확인필요", note: "미입력" }],
          }}
          verdictBusy={false}
          verdictNote=""
          onRunVerdict={() => {}}
          btItems={null}
          btBusy={false}
          btNote=""
          onRunBreakthrough={() => {}}
          onRetryBreakthrough={() => {}}
          onAskInstructor={() => {}}
          onFillField={() => {}}
          feedbackNode={
            <ErpVerdictFeedbackView
              hasCustomerKey
              loading={false}
              loadError=""
              busy={false}
              submitError=""
              mark="wrong"
              reason=""
              saved={null}
              onPickRight={() => {}}
              onPickWrong={() => {}}
              onReasonChange={() => {}}
              onSubmitWrong={() => {}}
              onUndo={() => {}}
            />
          }
        />,
      ),
    );
    expect(html).toContain("운전자금 융자");
    expect(html).toContain("판정");
    expect(html).toContain("공고");
    expect(html).not.toContain("원공고");
    expect(html).toContain("부족한 조건 1개");
    expect(html).toContain("「세금·4대보험 체납」 칸이 비어 있습니다");
    expect(html).toContain("조건 대조");
    expect(html).toContain("정밀 판정 결과");
    expect(html).toContain("AI 정밀 판정");
    expect(html).toContain("강사에게 물어보기");
    expect(html).toContain("돌파구 제안");
    expect(html).toContain("돌파구 찾기");
    expect(html).toContain("이 판정이 맞나요?");
    expect(html).toContain("어디가 틀렸는지 적어 주세요");
    expect(html).toContain("까닭 보내기");
    expect(html).not.toMatch(RAW_COLOR);
    expect(html).not.toMatch(HEX_COLOR);
    expect(html).not.toMatch(/<select\b/);
  });

  it("공고 탭은 AI 요약 4항목·공고 정보 5항목·첨부 내려받기·원래 공고 열기를 그린다", () => {
    const html = text(
      renderToStaticMarkup(
        <ErpPolicyDetailView
          detail={{ ...SAMPLE_DETAIL, applyStart: null, applyEnd: null, applyPeriodText: "상시" }}
          tab="공고"
          onTabChange={() => {}}
          profile={{ bizno: "123-81-12345" }}
          fitVerdict="fit"
          diagnoseItem={makeDiagnoseItem()}
          endpoints={ERP_POLICY_MATCH_ENDPOINTS}
          verdict={null}
          verdictBusy={false}
          verdictNote=""
          onRunVerdict={() => {}}
          btItems={null}
          btBusy={false}
          btNote=""
          onRunBreakthrough={() => {}}
          onRetryBreakthrough={() => {}}
          onAskInstructor={() => {}}
          onFillField={() => {}}
        />,
      ),
    );
    for (const label of [
      "AI 요약", "이 사업이 주는 것", "프로그램 목적", "지원 대상 및 조건", "지원 규모",
      "공고 정보", "지원 기관", "접수 기간", "마감일 없이 늘 받습니다", "지원 내용",
      "신청방법", "문의처", "첨부 파일", "모집 공고.pdf", "내려받기", "원래 공고 열기",
    ]) {
      expect(html, label).toContain(label);
    }
    expect(html).not.toMatch(RAW_COLOR);
  });
});

describe("판정 피드백 서버 통로(PM19) 저장·읽기·되돌리기·실패", () => {
  it("verdictGradeForFeedback 는 AI 판정이 있으면 ai, 없으면 rule 로 만든다", () => {
    expect(verdictGradeForFeedback("fit", null, null)).toEqual({ verdictKind: "rule", verdict: "possible" });
    expect(verdictGradeForFeedback("unverified", null, null)).toEqual({ verdictKind: "rule", verdict: "uncertain" });
    expect(
      verdictGradeForFeedback("unverified", null, { grade: "impossible", explanation: "불가", checklist: [] }),
    ).toEqual({ verdictKind: "ai", verdict: "impossible" });
  });

  it("GET·POST·DELETE 가 13-다 서버 통로 스펙 그대로 요청하고 응답을 반환한다", async () => {
    const saved = {
      customerKey: "b:1234567890",
      announcementId: "a1",
      verdictKind: "rule" as const,
      verdict: "possible" as const,
      mark: "wrong" as const,
      reason: "업력이 다릅니다",
      updatedAt: "2026-12-31T01:00:00.000Z",
    };
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [saved] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: saved }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { removed: true } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);

    const got = await fetchMyVerdictFeedback("/api/policy-match/verdict-feedback", "b:1234567890", "a1");
    expect(got).toEqual({ ok: true, data: [saved] });
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/policy-match/verdict-feedback?customerKey=b%3A1234567890&announcementId=a1");

    const posted = await postVerdictFeedback("/api/policy-match/verdict-feedback", {
      customerKey: "b:1234567890",
      announcementId: "a1",
      verdictKind: "rule",
      verdict: "possible",
      mark: "wrong",
      reason: "업력이 다릅니다",
    });
    expect(posted).toEqual({ ok: true, data: saved });
    expect(JSON.parse(String(fetchSpy.mock.calls[1][1]?.body))).toMatchObject({ mark: "wrong", reason: "업력이 다릅니다" });

    const undone = await deleteVerdictFeedback("/api/policy-match/verdict-feedback", {
      customerKey: "b:1234567890",
      announcementId: "a1",
      verdictKind: "rule",
      verdict: "possible",
      updatedAt: saved.updatedAt,
    });
    expect(undone).toEqual({ ok: true, data: { removed: true } });
    expect(JSON.parse(String(fetchSpy.mock.calls[2][1]?.body))).toMatchObject({ updatedAt: saved.updatedAt });
  });

  it("저장 실패(500)나 되돌리기 충돌(409)은 ok:false 와 사람 말 사유를 돌려준다", async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, error: { code: "INTERNAL", message: "저장하지 못했습니다." } }), { status: 500 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, error: { code: "CONFLICT", message: "그 뒤에 다시 보낸 내용이 있어 지우지 않았습니다." } }),
          { status: 409 },
        ),
      );
    vi.stubGlobal("fetch", fetchSpy);

    const failPost = await postVerdictFeedback("/api/policy-match/verdict-feedback", {
      customerKey: "b:1234567890",
      announcementId: "a1",
      verdictKind: "rule",
      verdict: "possible",
      mark: "right",
      reason: "",
    });
    expect(failPost).toEqual({ ok: false, message: "저장하지 못했습니다.", status: 500 });

    const failDel = await deleteVerdictFeedback("/api/policy-match/verdict-feedback", {
      customerKey: "b:1234567890",
      announcementId: "a1",
      verdictKind: "rule",
      verdict: "possible",
      updatedAt: "2026-12-31T01:00:00.000Z",
    });
    expect(failDel).toEqual({ ok: false, message: "그 뒤에 다시 보낸 내용이 있어 지우지 않았습니다.", status: 409 });
  });

  it("저장된 피드백 보기와 실패 표시가 명확히 구분된다", () => {
    const savedHtml = text(
      renderToStaticMarkup(
        <ErpVerdictFeedbackView
          hasCustomerKey
          loading={false}
          loadError=""
          busy={false}
          submitError=""
          mark="right"
          reason=""
          saved={{
            customerKey: "b:1234567890",
            announcementId: "a1",
            verdictKind: "rule",
            verdict: "possible",
            mark: "right",
            reason: "",
            updatedAt: "2026-12-31T01:00:00.000Z",
          }}
          onPickRight={() => {}}
          onPickWrong={() => {}}
          onReasonChange={() => {}}
          onSubmitWrong={() => {}}
          onUndo={() => {}}
        />,
      ),
    );
    expect(savedHtml).toContain("알려 주셔서 고맙습니다");
    expect(savedHtml).toContain("되돌리기");

    const errHtml = text(
      renderToStaticMarkup(
        <ErpVerdictFeedbackView
          hasCustomerKey
          loading={false}
          loadError=""
          busy={false}
          submitError="저장하지 못했습니다."
          mark="wrong"
          reason="조건이 다름"
          saved={null}
          onPickRight={() => {}}
          onPickWrong={() => {}}
          onReasonChange={() => {}}
          onSubmitWrong={() => {}}
          onUndo={() => {}}
        />,
      ),
    );
    expect(errHtml).toContain("저장하지 못했습니다.");
    expect(errHtml).not.toContain("알려 주셔서 고맙습니다");
  });
});
