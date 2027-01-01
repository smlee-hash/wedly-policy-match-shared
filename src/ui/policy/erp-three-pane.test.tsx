import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PolicyMatchScreen, { type DiagnoseItem } from "./PolicyMatchScreen";
import { ERP_POLICY_MATCH_ENDPOINTS, type PolicyMatchEndpoints } from "./endpoints";
import {
  ERP_PROFILE_FIELDS,
  cardCheckCountOf,
  cardMoneyAndDeadlineOf,
  cardReasonLineOf,
  clearProfileFieldValue,
  companyDraftKeyOf,
  conditionToProfileField,
  countUnknownProfileFields,
  customerKeyOf,
  erpListViewOf,
  INITIAL_ERP_LIST_STATE,
  setProfileFieldValue,
} from "./erp-three-pane-logic";
import ErpPolicyListPane from "./ErpPolicyListPane";
import type { FundingItem } from "../../funding/funding-map";

const RAW_COLOR =
  /(?:^|["\s])(?:bg|text|border|from|to)-(?:green|amber|red|sky|blue|indigo|violet|pink|gray|slate|zinc|orange|yellow|lime|emerald|teal|cyan|rose|fuchsia)-(?:50|100|200|300|400|500|600|700|800|900)\b/;
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const text = (html: string) => html.replace(/<!-- -->/g, "");

const LAB_ENDPOINTS: PolicyMatchEndpoints = {
  fundingMap: "/api/policy-match/funding-map",
  announcements: "/api/policy-match/announcements",
  announcement: (id) => `/api/policy-match/announcements/${encodeURIComponent(id)}`,
  diagnose: "/api/policy-match/diagnose",
  verdict: "/api/policy-match/verdict",
};

function makeItem(over: Partial<FundingItem> & { refId: string }): FundingItem {
  return {
    id: `a:${over.refId}`,
    kind: "announcement",
    group: "grant",
    title: `지원 공고 ${over.refId}`,
    agency: "예시진흥원",
    url: "https://example.kr/notice",
    applyUrl: "https://example.kr/apply",
    targetText: "",
    amountText: "최대 5,000만 원",
    amountMaxWon: 50_000_000,
    rateText: "",
    rateMin: null,
    deadline: { kind: "date", date: "2027-01-10", text: "2027.01.10", dDay: 10 },
    where: "",
    fit: [
      { label: "지역 경기", verdict: "pass", note: "경기" },
      { label: "직원 수 5명 이상", verdict: "pass", note: "10명" },
    ],
    fitVerdict: "fit",
    humanCheck: 0,
    score: 100,
    why: "입력한 조건 2개 모두 맞음",
    source: "smes24",
    isNew: false,
    ...over,
  };
}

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

describe("기본 모드(일루아·정책 랩) 무변 회귀", () => {
  it("features.erpThreePane 를 넘기지 않으면 기존 2단계 화면을 그대로 그린다", () => {
    const erpDefault = text(renderToStaticMarkup(<PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} />));
    const labDefault = text(renderToStaticMarkup(<PolicyMatchScreen endpoints={LAB_ENDPOINTS} />));

    expect(erpDefault).toContain('data-area="step-bar"');
    expect(erpDefault).toContain("매칭 결과 보기");
    expect(erpDefault).not.toContain('data-area="erp-three-pane"');
    expect(erpDefault).not.toContain("지금 신청할 수 있는 것만");

    expect(labDefault).toContain('data-area="step-bar"');
    expect(labDefault).not.toContain('data-area="erp-three-pane"');
    expect(labDefault).not.toContain("기존 고객 검색");
    expect(labDefault).not.toContain("수집원");
  });

  it("ERP_POLICY_MATCH_ENDPOINTS 에 판정 피드백 통로가 있고, 랩 통로에는 선택값이다", () => {
    expect(ERP_POLICY_MATCH_ENDPOINTS.verdictFeedback).toBe("/api/policy-match/verdict-feedback");
    expect(LAB_ENDPOINTS.verdictFeedback).toBeUndefined();
  });
});

describe("ERP 3칸 모드(PM02·PM04·PM05·Z01·Z02) 첫 그림과 토큰 규칙", () => {
  it("한 화면 3칸 배치를 그리고 단계 넘기기 단추(매칭 결과 보기)가 없다", () => {
    const html = text(
      renderToStaticMarkup(
        <PolicyMatchScreen
          endpoints={ERP_POLICY_MATCH_ENDPOINTS}
          features={{ erpThreePane: true, documentPrefillMode: "attach", profileStorageScope: "u1" }}
        />,
      ),
    );
    expect(html).toContain('data-area="erp-three-pane"');
    expect(html).toContain("xl:grid-cols-[300px_minmax(0,1fr)_420px]");
    expect(html).toContain("lg:grid-cols-[300px_minmax(0,1fr)]");
    expect(html).toContain("업체 조건");
    expect(html).toContain("맞는 정책");
    expect(html).toContain("지금 신청할 수 있는 것만");
    expect(html).toContain("모르는 칸이 15개 있습니다. 채우면 결과가 바뀝니다.");
    expect(html).toContain("회사 정보 모두 보기");
    expect(html).not.toContain("매칭 결과 보기");
    expect(html).not.toContain('data-area="step-bar"');
    expect(html).toContain("수집원 현황");
    // 공용 찾기 칸의 도는 표시는 모양을 오려 내는 데만 #000 을 쓴다. 보이는 색이 아니라 뺀다.
    const painted = html.replace(/mask-image:[^;"]*/g, "");
    expect(painted).not.toMatch(RAW_COLOR);
    expect(painted).not.toMatch(HEX_COLOR);
    expect(html).not.toMatch(/<select\b/);
  });

  it("업체 조건 15칸이 PM04 순서대로 보인다", () => {
    expect(ERP_PROFILE_FIELDS.map((f) => f.label)).toEqual([
      "상호", "사업자번호", "법인·개인", "주업종", "사업장 주소", "설립일",
      "작년 연매출", "직원 수", "기업 규모", "세금·4대보험 체납", "보유 인증",
      "특허·지재권", "기존 대출 잔액", "신용점수 NICE", "신용점수 KCB",
    ]);
    const html = text(
      renderToStaticMarkup(<PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} features={{ erpThreePane: true }} />),
    );
    let prev = -1;
    for (const f of ERP_PROFILE_FIELDS) {
      const idx = html.indexOf(f.label, prev + 1);
      expect(idx, `${f.label} 순서`).toBeGreaterThan(prev);
      prev = idx;
    }
  });

  it("sources·prefill·documentPrefill 통로가 없으면 해당 칸을 그리지 않는다", () => {
    const html = text(
      renderToStaticMarkup(<PolicyMatchScreen endpoints={LAB_ENDPOINTS} features={{ erpThreePane: true }} />),
    );
    expect(html).not.toContain("수집원 현황");
    expect(html).not.toContain("기존 고객 검색");
    expect(html).not.toContain("서류로 채우기");
  });

  it("불러오기 실패 시 까닭과 다시 시도 단추가 보이고 「맞는 정책이 없습니다」로 보이지 않는다(PM22)", () => {
    const html = text(
      renderToStaticMarkup(
        <ErpPolicyListPane
          hasData={false}
          busy={false}
          listError="정책 목록을 불러오지 못했습니다"
          updatedText=""
          searchCut={null}
          query=""
          onQueryChange={() => {}}
          listState={INITIAL_ERP_LIST_STATE}
          onListStateChange={() => {}}
          view={{ list: [], fitCount: 0, unverifiedCount: 0, totalCount: 0, cut: null, selected: null }}
          diagnoseById={new Map()}
          showSources={false}
          isWide
          onRetry={() => {}}
          renderInlineDetail={() => null}
        />,
      ),
    );
    expect(html).toContain("정책 목록을 불러오지 못했습니다");
    expect(html).toContain("다시 시도");
    expect(html).not.toContain("맞는 정책이 없습니다");
  });

  it("빈 상태(PM10)는 「맞는 정책이 없습니다」와 안내 문구를 보인다", () => {
    const html = text(
      renderToStaticMarkup(
        <ErpPolicyListPane
          hasData
          busy={false}
          listError=""
          updatedText="12월 28일(월) 08:00 기준"
          searchCut={null}
          query=""
          onQueryChange={() => {}}
          listState={INITIAL_ERP_LIST_STATE}
          onListStateChange={() => {}}
          view={{ list: [], fitCount: 0, unverifiedCount: 0, totalCount: 0, cut: null, selected: null }}
          diagnoseById={new Map()}
          showSources={false}
          isWide
          onRetry={() => {}}
          renderInlineDetail={() => null}
        />,
      ),
    );
    expect(html).toContain("맞는 정책 0개");
    expect(html).toContain("맞는 정책이 없습니다");
    expect(html).toContain("거르기를 바꾸거나 업체 조건을 확인해 주세요.");
    expect(html).toContain("12월 28일(월) 08:00 기준");
  });

  it("찾기 칸에 「지우기」가 있고, 글이 없을 때는 숨긴다(PM08)", () => {
    const search = (query: string) =>
      renderToStaticMarkup(
        <ErpPolicyListPane
          hasData
          busy={false}
          listError=""
          updatedText=""
          searchCut={null}
          query={query}
          onQueryChange={() => {}}
          listState={INITIAL_ERP_LIST_STATE}
          onListStateChange={() => {}}
          view={{ list: [], fitCount: 0, unverifiedCount: 0, totalCount: 0, cut: null, selected: null }}
          diagnoseById={new Map()}
          showSources={false}
          isWide
          onRetry={() => {}}
          renderInlineDetail={() => null}
        />,
      );
    const clear = (html: string) => html.match(/<button[^>]*aria-label="지우기"[^>]*>/)?.[0] ?? "";
    expect(search("운전자금")).toContain('value="운전자금"');
    expect(search("운전자금")).toContain('maxLength="');
    expect(clear(search("운전자금"))).not.toBe("");
    expect(clear(search("운전자금"))).not.toContain("aria-hidden");
    expect(clear(search(""))).toContain('aria-hidden="true"');
  });
});

describe("맞는 정책 목록 계산(PM07·PM08·PM09·PM11)", () => {
  const items: FundingItem[] = [
    makeItem({
      refId: "always",
      title: "경영 안정 보증",
      group: "guarantee",
      amountText: "최대 2억 원",
      amountMaxWon: 200_000_000,
      deadline: { kind: "always", date: null, text: "상시", dDay: null },
      fitVerdict: "fit",
      fit: [{ label: "KCB 650점 이상", verdict: "pass", note: "800점" }],
    }),
    makeItem({
      refId: "soon",
      title: "운전자금 융자",
      group: "policy",
      amountText: "최대 1억 원",
      amountMaxWon: 100_000_000,
      deadline: { kind: "date", date: "2026-12-31", text: "2026.12.31", dDay: 3 },
      fitVerdict: "fit",
      fit: [
        { label: "설립 1년 이상", verdict: "pass", note: "3년" },
        { label: "직원 5명 이상", verdict: "pass", note: "10명" },
        { label: "체납 없음", verdict: "pass", note: "없음" },
      ],
    }),
    makeItem({
      refId: "upcoming",
      title: "시설 개선 지원금",
      group: "grant",
      amountText: "최대 1,500만 원",
      amountMaxWon: 15_000_000,
      deadline: { kind: "upcoming", date: "2027-01-04T00:00:00.000Z", text: "2027.01.04 ~ 2027.01.30", dDay: 7, endDDay: 33 },
      fitVerdict: "unverified",
      toCheck: ["세금·4대보험 체납"],
      fit: [
        { label: "경기도 소재", verdict: "pass", note: "경기" },
        { label: "체납 없음", verdict: "unknown", note: "" },
      ],
    }),
    makeItem({ refId: "excluded", title: "안 맞는 공고", group: "grant", fitVerdict: "excluded" }),
  ];

  const diagMap = new Map<string, DiagnoseItem>([
    ["soon", makeDiagnoseItem({ announcementId: "soon", checks: { total: 4, pass: 3, fail: 0, unknown: 1, humanCheck: 0 } })],
  ]);

  it("기본 정렬은 마감 빠른 순이고 상시 모집은 맨 뒤, 안 맞음은 제외된다", () => {
    const view = erpListViewOf(items, INITIAL_ERP_LIST_STATE, "", diagMap);
    expect(view.list.map((i) => i.refId)).toEqual(["soon", "upcoming", "always"]);
    expect(view.fitCount).toBe(2);
    expect(view.unverifiedCount).toBe(1);
    expect(view.selected?.refId).toBe("soon");
  });

  it("금액 큰 순·맞는 조건 많은 순 정렬이 정확히 동작한다", () => {
    expect(erpListViewOf(items, { ...INITIAL_ERP_LIST_STATE, sort: "amt" }, "", diagMap).list.map((i) => i.refId))
      .toEqual(["always", "soon", "upcoming"]);
    expect(erpListViewOf(items, { ...INITIAL_ERP_LIST_STATE, sort: "pass" }, "", diagMap).list[0].refId).toBe("soon");
  });

  it("지금 신청할 수 있는 것만 스위치를 켜면 접수 시작 전(upcoming) 공고가 빠진다", () => {
    const view = erpListViewOf(items, { ...INITIAL_ERP_LIST_STATE, openOnly: true }, "", diagMap);
    expect(view.list.map((i) => i.refId)).toEqual(["soon", "always"]);
    expect(view.fitCount).toBe(2);
    expect(view.unverifiedCount).toBe(0);
  });

  it("판정 전환(지원 가능/확인 필요)을 바꿔도 fitCount·unverifiedCount 는 그대로 유지된다", () => {
    const fitOnly = erpListViewOf(items, { ...INITIAL_ERP_LIST_STATE, verdict: "fit" }, "", diagMap);
    expect(fitOnly.list.map((i) => i.refId)).toEqual(["soon", "always"]);
    expect(fitOnly.fitCount).toBe(2);
    expect(fitOnly.unverifiedCount).toBe(1);
  });

  it("돈의 성격 필터(정책자금·무상지원금·보증)와 카드 줄 문구가 PM08·PM09 형식이다", () => {
    expect(erpListViewOf(items, { ...INITIAL_ERP_LIST_STATE, kind: "policy" }, "", diagMap).list.map((i) => i.refId)).toEqual(["soon"]);
    expect(erpListViewOf(items, { ...INITIAL_ERP_LIST_STATE, kind: "guarantee" }, "", diagMap).list.map((i) => i.refId)).toEqual(["always"]);
    expect(cardMoneyAndDeadlineOf(items[0])).toBe("최대 2억 원 · 상시 모집");
    expect(cardMoneyAndDeadlineOf(items[1])).toBe("최대 1억 원 · 3일 남음");
    expect(cardMoneyAndDeadlineOf(makeItem({ refId: "d0", amountText: "1,000만 원", deadline: { kind: "date", date: "2026-12-28", text: "", dDay: 0 } })))
      .toBe("1,000만 원 · 오늘 마감");
    expect(cardCheckCountOf(items[1], diagMap.get("soon") ?? null).text).toBe("4개 중 3개 맞음 · 1개 확인 필요");
    expect(cardReasonLineOf(items[2])).toContain("확인할 것:");
    expect(cardReasonLineOf(items[1])).toContain("맞는 까닭:");
  });
});

describe("업체 조건 채우기·지우기·업체별 분리(PM06·PM13·PM23·PM24)", () => {
  it("값을 채우고 지우면 모름 칸 수가 바뀌고 원래대로 되돌아간다", () => {
    expect(countUnknownProfileFields({})).toBe(15);
    const p1 = setProfileFieldValue({}, "tax", "no");
    expect(p1.taxDelinquent).toBe(false);
    expect(countUnknownProfileFields(p1)).toBe(14);
    const p2 = setProfileFieldValue(p1, "bizno", "1238112345");
    expect(p2.bizno).toBe("123-81-12345");
    expect(p2.isCorporation).toBe(true);
    expect(countUnknownProfileFields(p2)).toBe(12);
    const p3 = clearProfileFieldValue(p2, "tax");
    expect(p3.taxDelinquent).toBeUndefined();
    expect(countUnknownProfileFields(p3)).toBe(13);
  });

  it("업체 열쇠(customerKeyOf / companyDraftKeyOf)와 조건-칸 연결이 정확하다", () => {
    expect(customerKeyOf({ bizno: "123-81-12345" })).toBe("b:1238112345");
    expect(customerKeyOf({ bizno: "123-81" })).toBeNull();
    expect(companyDraftKeyOf({ bizno: "123-81-12345" })).toBe("b:1238112345");
    expect(companyDraftKeyOf({ companyName: "가상" })).toBe("manual");
    expect(conditionToProfileField("noTaxDelinquency")).toBe("tax");
    expect(conditionToProfileField("region")).toBe("address");
    expect(conditionToProfileField("certRequired")).toBe("cert");
    expect(conditionToProfileField("creditScoreMin")).toBe("nice");
  });

  it("ErpThreePaneScreen 은 업체·공고 번호를 key 로 묶어 상세 상태를 분리한다(PM24)", () => {
    const src = readFileSync(new URL("./ErpThreePaneScreen.tsx", import.meta.url), "utf8");
    expect(src).toMatch(/<ErpPolicyDetail[\s\S]*key=\{`\$\{companyScopeKey\}:\$\{/);
  });
});
