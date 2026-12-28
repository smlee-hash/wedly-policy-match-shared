import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PolicyMatchScreen, { diagnoseIndex, mapVerdictContext } from "./PolicyMatchScreen";
import ProfileForm from "./ProfileForm";
import ResultList, { type BrowseBundle } from "./ResultList";
import DetailPanel, { AskInstructorModal, BreakthroughPrompt } from "./DetailPanel";
import SourceDirectoryPanel, { SourceDirectoryTable, type DirectoryRow } from "./SourceDirectoryPanel";
import { Modal } from "./Modal";
import { ERP_POLICY_MATCH_ENDPOINTS, type PolicyMatchEndpoints, type VerdictFeedbackContext } from "./endpoints";
import type { DiagnoseItem, Diagnosis } from "./PolicyMatchScreen";
import { deadlineOfProduct, type FundingItem } from "../../funding/funding-map";

/**
 * 「앱마다 다른 것은 전부 인자로 받는다」를 **그려서** 잰다(P4 계획서 Task A2 Step 4).
 *
 * ★무엇을 못 재는가(솔직히 적어 둔다): 이 저장소엔 jsdom 이 없어(2026-09-03 실측)
 *  `renderToStaticMarkup` 한 번뿐이라 **손잡이(useEffect)가 돌지 않는다.** 그래서
 *  「공고를 골라 상세가 그려진 뒤」에만 보이는 자리(AI 판정 단추·돌파구 구역·상세 머리의
 *  판정 피드백)는 여기서 화면째로 재지 못한다. 대신 그 자리에 들어가는 **조각 부품**을
 *  따로 그려서 재고, 화면째 확인은 배포본 브라우저 QA 몫으로 남긴다.
 */

/** CLAUDE.md rule#1 의 금지 목록 — 그려 낸 HTML 에서 잰다(파일 글자가 아니라). */
const RAW색 =
  /(?:^|["\s])(?:bg|text|border|from|to)-(?:green|amber|red|sky|blue|indigo|violet|pink|gray|slate|zinc|orange|yellow|lime|emerald|teal|cyan|rose|fuchsia)-(?:50|100|200|300|400|500|600|700|800|900)\b/;

/** 랩(`wedly-policy-lab`) 이 넘길 통로 — 사내 전용 다섯(verdict 는 있고 나머지)은 빠진다. */
const LAB_ENDPOINTS: PolicyMatchEndpoints = {
  fundingMap: "/api/policy-match/funding-map",
  announcements: "/api/policy-match/announcements",
  announcement: (id, o) => `/api/policy-match/announcements/${encodeURIComponent(id)}${o?.noAi ? "?noAi=1" : ""}`,
  diagnose: "/api/policy-match/diagnose",
  verdict: "/api/policy-match/verdict",
  // sources·breakthrough·askInstructor·sync·prefill 없음 — 랩엔 수집원 현황도, 자료실도, 고객 표도, 수집기도 없다.
};

const browse: BrowseBundle = {
  rows: [], total: 0, page: 1, q: "", qInput: "", status: "open",
  loading: false, refreshing: false, lastSyncAt: null,
  setQInput: () => {}, submitSearch: () => {}, setStatus: () => {}, setPage: () => {},
};

function item(over: Partial<DiagnoseItem> = {}): DiagnoseItem {
  return {
    announcementId: "a1",
    title: "서울 중소기업 지원",
    agency: "중기부",
    category: "금융",
    applyEnd: "2026-09-30T00:00:00.000Z",
    applyPeriodText: "2026-08-01 ~ 2026-09-30",
    grade: "possible",
    needsReview: false,
    ruleOnly: false,
    failSummary: "",
    checks: { total: 2, pass: 2, fail: 0, unknown: 0, humanCheck: 1 },
    ...over,
  };
}

const diagnosis = (items: DiagnoseItem[]): Diagnosis => ({
  possible: items,
  uncertain: [],
  impossible: [],
  structureProgress: { total: items.length, done: items.length, pending: 0, needsReview: 0, failed: 0 },
  analyzedCount: items.length,
  candidateCount: items.length,
});

function renderList(props: Partial<Parameters<typeof ResultList>[0]> = {}): string {
  return renderToStaticMarkup(
    <ResultList
      mode="browse"
      onModeChange={() => {}}
      diagnosis={null}
      selectedId=""
      onSelect={() => {}}
      browse={browse}
      announcementsEndpoint="/api/policy-match/announcements"
      {...props}
    />,
  );
}

const directoryRow = (over: Partial<DirectoryRow> = {}): DirectoryRow => ({
  label: "부산테크노파크", url: "https://www.btp.or.kr", status: "connected", note: "",
  count: 36, lastSaved: 36, lastError: null, id: "tp-busan", ...over,
});

// ── ① 「지금 새로 받아오기」 — 수집기가 있는 앱에만 ─────────────────────────
describe("① 수집 통로가 없으면 「지금 새로 받아오기」 단추가 없다", () => {
  it("onManualSync 를 안 주면 그 글자가 화면에 한 번도 안 나온다", () => {
    expect(renderList()).not.toContain("지금 새로 받아오기");
  });

  it("대조군 — 주면 단추가 그려진다(안 그러면 이 시험은 아무것도 못 잡는다)", () => {
    const html = renderList({ onManualSync: () => {} });
    expect(html).toContain("지금 새로 받아오기");
    expect(html).toContain("<button");
  });

  it("화면째로 봐도 같다 — 두 단계 개편으로 화면에서 전체 공고 목록이 없어져 어느 통로로 그려도 그 글자가 없다", () => {
    // 예전엔 수집 통로가 있는 ERP 화면에만 있었다. 이제 화면은 회사 정보 단계로 열려 목록 자체가 없다.
    const lab = renderToStaticMarkup(<PolicyMatchScreen endpoints={LAB_ENDPOINTS} />);
    const erp = renderToStaticMarkup(<PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} />);
    expect(lab).not.toContain("지금 새로 받아오기");
    expect(erp).not.toContain("지금 새로 받아오기");
  });
});

// ── ①-2 수집원 현황 — 수집원 통로를 넘긴 화면에만(ERP 관리자) ─────────────────
describe("①-2 수집원 통로가 없으면 「수집원 현황」 판이 없다", () => {
  it("랩·컨설턴트 앱처럼 sources 를 안 넘기면 그 판도 그 글자도 없고, 넘기면 있다(대조군)", () => {
    const none = renderToStaticMarkup(<PolicyMatchScreen endpoints={LAB_ENDPOINTS} features={{ exportSources: async () => {} }} />);
    const erp = renderToStaticMarkup(<PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} />);
    expect(none).not.toContain("수집원");
    expect(erp).toContain("수집원 현황");
  });
});

// ── ② 기존 고객 검색 — 고객 표가 있는 앱에만 ───────────────────────────────
describe("② 고객 불러오기 통로가 없으면 검색 칸이 없다", () => {
  it("prefillEndpoint 를 안 주면 검색 칸도 「불러오기」 단추도 안 그린다", () => {
    const html = renderToStaticMarkup(<ProfileForm onDiagnose={async () => true} diagnosing={false} />);
    expect(html).not.toContain("기존 고객 검색");
    expect(html).not.toContain("불러오기");
    // 나머지 입력 칸은 그대로 있다 — 없어지는 것은 고객 검색 한 줄뿐이다.
    expect(html).toContain("사업자 정보");
    expect(html).toContain("매칭 진단");
  });

  it("대조군 — 주면 검색 칸이 그려진다", () => {
    const html = renderToStaticMarkup(
      <ProfileForm onDiagnose={async () => true} diagnosing={false} prefillEndpoint="/api/policy-match/prefill" />,
    );
    expect(html).toContain("기존 고객 검색");
    expect(html).toContain("불러오기");
  });

  it("화면째로 봐도 같다", () => {
    expect(renderToStaticMarkup(<PolicyMatchScreen endpoints={LAB_ENDPOINTS} />)).not.toContain("기존 고객 검색");
    expect(renderToStaticMarkup(<PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} />)).toContain("기존 고객 검색");
  });
});

// ── ②-2 서류 올리기 칸 — 올리기 주소가 있는 앱에만 ───────────────────────────
describe("②-2 서류 올리기 통로가 없으면 올리기 칸이 없다", () => {
  it("documentPrefillEndpoint 를 안 주면 올리기 칸을 안 그리고, 주면 그린다(대조군)", () => {
    const 없음 = renderToStaticMarkup(<ProfileForm onDiagnose={async () => true} diagnosing={false} />);
    expect(없음).not.toContain("서류를 올리면 칸을 채워 드려요");
    expect(없음).not.toContain('type="file"');
    const 있음 = renderToStaticMarkup(
      <ProfileForm onDiagnose={async () => true} diagnosing={false} documentPrefillEndpoint="/api/policy-match/document-prefill" />,
    );
    expect(있음).toContain("서류를 올리면 칸을 채워 드려요");
    expect(있음).toContain('type="file"');
  });

  it("화면째로 봐도 같다 — ERP 통로엔 있고 올리기 주소가 없는 랩 통로엔 없다", () => {
    expect(renderToStaticMarkup(<PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} />)).toContain('aria-label="서류 파일 고르기"');
    expect(renderToStaticMarkup(<PolicyMatchScreen endpoints={LAB_ENDPOINTS} />)).not.toContain('type="file"');
  });

  it("features.documentPrefillMode 가 화면까지 전해져 안내 문구를 가른다", () => {
    const attach = renderToStaticMarkup(<PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} />);
    expect(attach).toContain("그 고객 자료에 붙여 둡니다");
    const lab = renderToStaticMarkup(
      <PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} features={{ documentPrefillMode: "lab" }} />,
    );
    expect(lab).toContain("서류를 저장하지 않아요. 사진·스캔본은 글자 있는 PDF로 올려 주세요");
    expect(lab).not.toContain("그 고객 자료에 붙여 둡니다");
  });
});

// ── ③ 판정 피드백 조각 — 카드마다 한 번, place:"card" ──────────────────────
describe("③ 판정 피드백 조각은 카드마다 한 번 불리고 자리를 알려 준다", () => {
  it("카드 두 장이면 두 번 불리고, 넘어온 값이 그 카드의 것이다", () => {
    const calls: VerdictFeedbackContext[] = [];
    const items = [item({ announcementId: "a1", title: "첫째 공고" }), item({ announcementId: "a2", title: "둘째 공고" })];
    const profile = { region: "서울", industry: "제조업" };
    const html = renderList({
      mode: "diagnosed",
      diagnosis: diagnosis(items),
      profile,
      verdictFeedback: (ctx) => {
        calls.push(ctx);
        return <span>판정 피드백</span>;
      },
    });

    expect(calls).toHaveLength(2);
    expect(calls.map((c) => c.announcementId)).toEqual(["a1", "a2"]);
    expect(calls.map((c) => c.title)).toEqual(["첫째 공고", "둘째 공고"]);
    for (const c of calls) {
      expect(c.place).toBe("card");
      expect(c.aiVerdict, "목록에는 AI 판정이 아직 없다").toBeNull();
      expect(c.profile).toBe(profile);
    }
    expect(calls[0].item).toBe(items[0]);
    expect(html.match(/판정 피드백/g)).toHaveLength(2);
  });

  it("조각을 안 주면 한 번도 안 불리고 아무것도 안 그린다(ERP)", () => {
    const html = renderList({ mode: "diagnosed", diagnosis: diagnosis([item()]) });
    expect(html).not.toContain("판정 피드백");
    expect(html).toContain("서울 중소기업 지원"); // 카드 자체는 그대로 있다
  });
});

// ── ④ 자료실 전제 문구 — 그 통로가 있는 앱에만 ─────────────────────────────
describe("④ 자료실 통로가 없으면 「자료실」이라는 말이 화면에 안 나온다", () => {
  const modalProps = {
    policyTitle: "청년창업 지원",
    category: "금융",
    condition: "고용보험 피보험자 5인 이상",
    onClose: () => {},
  };

  it("강사 문의 창 — saveEndpoint 가 없으면 저장 단추도, 자료실을 전제한 안내도 없다", () => {
    const html = renderToStaticMarkup(<AskInstructorModal {...modalProps} />);
    expect(html).not.toContain("자료실");
    // 복사해서 쓰는 평문은 그대로 남는다 — 없어지는 것은 사내 저장 갈래뿐이다.
    expect(html).toContain("카카오톡용 복사");
    expect(html).toContain("카카오톡에 붙여넣을 평문입니다.");
  });

  it("대조군 — saveEndpoint 를 주면 저장 단추와 안내가 돌아온다", () => {
    const html = renderToStaticMarkup(
      <AskInstructorModal {...modalProps} saveEndpoint="/api/policy-match/ask-instructor" />,
    );
    expect(html).toContain("자료실에 질문 저장");
    expect(html).toContain("자료실에도 같은 내용으로 질문 카드를 남길 수 있습니다.");
  });

  it("돌파구 안내 구역은 「우리 자료실·고객이력」을 전제한다 — 그래서 통로가 있을 때만 그린다", () => {
    // 이 글자가 사는 곳은 이 부품 하나다(상세는 endpoints.breakthrough 가 있을 때만 이걸 그린다).
    const html = renderToStaticMarkup(<BreakthroughPrompt summary="미충족 1건" onRun={() => {}} />);
    expect(html).toContain("우리 자료실·고객이력에서 넘는 방법을 찾아봅니다");
    expect(html).toContain("돌파구 찾기");
  });

  it("랩 통로로 그린 화면·상세에는 「자료실」이 한 번도 안 나온다", () => {
    // ※ 손잡이가 안 도는 자리(공고를 고른 뒤의 상세 본문)까지는 여기서 못 잰다 — 위 머리주석 참고.
    for (const html of [
      renderToStaticMarkup(<PolicyMatchScreen endpoints={LAB_ENDPOINTS} />),
      renderToStaticMarkup(<DetailPanel endpoints={LAB_ENDPOINTS} announcementId="" mode="browse" profile={{}} profileNonce={0} item={null} hasDiagnosis={false} />),
      renderToStaticMarkup(<DetailPanel endpoints={LAB_ENDPOINTS} announcementId="a1" mode="diagnosed" profile={{}} profileNonce={1} item={item()} hasDiagnosis />),
    ]) {
      expect(html).not.toContain("자료실");
      expect(html).not.toContain("고객이력");
    }
  });
});

/**
 * 손잡이가 안 도는 자리는 **그려서** 못 잰다. 그 자리만 「배선을 읽어」 감시한다 —
 * 그리는 시험을 대신하지는 못하지만, 통로 조건을 지우는 흔한 회귀는 여기서 걸린다.
 * (배포본에서 실제로 눌러 보는 확인은 브라우저 QA 몫이다.)
 */
describe("④-감시선 — 통로 조건이 코드에서 사라지면 걸린다", () => {
  const 폴더 = new URL(".", import.meta.url);
  const 읽기 = (name: string) => readFileSync(new URL(name, 폴더), "utf8");

  it("자료실·고객이력이라는 말은 DetailPanel 밖으로 안 나간다", () => {
    // ※ `endpoints.ts` 는 그리는 파일이 아니라 계약 파일이라 뺀다 — 「이 통로가 없으면
    //    자료실 문구를 안 그린다」를 주석으로 설명하는 자리다.
    for (const name of [
      "PolicyMatchScreen.tsx", "ProfileForm.tsx", "ResultList.tsx",
      "SourceDirectoryPanel.tsx", "Modal.tsx",
      "detail-poll.ts", "ask-instructor-text.ts",
    ]) {
      const src = 읽기(name);
      expect(src, `${name} 에 자료실 전제 문구가 생겼다`).not.toContain("자료실");
      expect(src, `${name} 에 고객이력 전제 문구가 생겼다`).not.toContain("고객이력");
    }
    // 대조군 — 그 말이 사는 곳은 실제로 여기다(아무 데도 없으면 위 시험은 공허하다).
    expect(읽기("DetailPanel.tsx")).toContain("자료실");
  });

  it("AI 판정·돌파구·자료실 저장은 각자 통로에 묶여 있다", () => {
    const src = 읽기("DetailPanel.tsx");
    expect(src, "AI 판정 단추가 통로 조건 없이 그려진다").toContain("endpoints.verdict && (");
    expect(src, "돌파구 구역이 통로 조건 없이 그려진다").toContain("endpoints.breakthrough && verdict &&");
    expect(src, "강사 문의 창에 저장 통로를 안 넘긴다").toContain("saveEndpoint={endpoints.askInstructor}");
  });

  /**
   * P4 랩 개편(2026-09-07) — 랩은 상세를 열어도 서버가 AI 구조화를 하지 않는다(저장본만 준다).
   * 그런데 AI 판정 단추는 필요하다. `serverStructurizes:false` 는 「읽는 중」 폴링·안내만 끄고
   * 판정 단추는 그대로 둬야 한다 — 이 시험은 배선(누가 무엇을 넘기는가)과 「판정 단추 조건이
   * serverStructurizes 에 엮이지 않았다」를 소스 문자열로 잰다(jsdom 이 없어 그려서 못 잰다 — 위
   * 머리주석). ①「읽는 중」 문구가 실제로 0건인지·기본값이 기존 문구 그대로인지는
   * `detail-poll.test.ts` 의 `readingMessageFor` 시험이 순수 함수로 직접 잰다 — DetailPanel 은
   * 그 함수를 아래에서 실제로 호출한다(껍데기 배선이면 이 시험이 깨진다).
   */
  it("PolicyMatchScreen → DetailPanel 로 serverStructurizes 가 실제로 배선된다 (기본 true·AI 판정 단추는 그대로 noServerAi 만 본다)", () => {
    // C2 — DetailPanel 을 고르는 자리가 화면에서 ResultDetail(상세 칸)로 옮겨 갔다. 화면은 features 를 통째로 넘긴다.
    const screenSrc = 읽기("PolicyMatchScreen.tsx");
    const detailSrcOfScreen = 읽기("ResultDetail.tsx");
    expect(screenSrc, "PolicyMatchScreen 이 features 를 상세 칸으로 안 넘긴다 — 랩이 「읽는 중」을 못 끈다")
      .toContain("features={features}");
    expect(detailSrcOfScreen, "ResultDetail 이 serverStructurizes 를 DetailPanel 로 안 넘긴다 — 랩이 「읽는 중」을 못 끈다")
      .toContain("serverStructurizes={features?.serverStructurizes ?? true}");
    expect(screenSrc, "PolicyMatchScreen 이 DetailPanel 에 noServerAi 를 넘긴다 — 그러면 랩의 AI 판정 단추까지 숨는다")
      .not.toContain("noServerAi=");
    expect(detailSrcOfScreen, "ResultDetail 이 DetailPanel 에 noServerAi 를 넘긴다 — 그러면 랩의 AI 판정 단추까지 숨는다")
      .not.toContain("noServerAi=");

    const detailSrc = 읽기("DetailPanel.tsx");
    expect(detailSrc, "DetailPanel 이 serverStructurizes prop 을 안 받는다").toContain("serverStructurizes?: boolean;");
    // 껍데기 배선이 아니라 실제로 두 자리(폴링 판단·읽는-중 문구)에서 이 값을 쓴다.
    expect(detailSrc, "폴링 판단(reading)이 serverStructurizes 를 안 쓴다")
      .toContain("serverKeepsStructurizing({ noServerAi, serverStructurizes })");
    expect(detailSrc, "읽는-중 문구가 serverStructurizes 를 안 쓴다")
      .toContain("readingMessageFor({ noServerAi, serverStructurizes, readWaitedOut })");
    expect(detailSrc, "상태 띠가 serverStructurizes 를 안 쓴다 — 랩에서 「다시 읽는 중」이 거짓이 된다")
      .toContain("{incompleteMessageFor({ noServerAi, serverStructurizes })}");
    expect(detailSrc, "못 읽은 첨부 줄이 순수 함수를 안 쓴다").toContain("{unreadNote}");
    // ★AI 판정·돌파구 단추 조건은 그대로 noServerAi 만 본다 — serverStructurizes 에 엮이면
    //   verdict 통로가 있는 랩에서도 단추가 숨는 회귀가 생긴다.
    expect(detailSrc, "AI 판정 단추 조건이 serverStructurizes 를 보게 바뀌었다")
      .toContain("{item && !noServerAi && endpoints.verdict && (");
    expect(detailSrc, "돌파구 단추 조건이 serverStructurizes 를 보게 바뀌었다")
      .toContain("{item && !noServerAi && endpoints.breakthrough && verdict &&");
    // endpoints.announcement 호출은 여전히 noServerAi 만 본다 — serverStructurizes 로 바뀌지 않았다.
    expect(detailSrc, "announcement 조회의 noAi 인자가 바뀌었다").toContain("{ noAi: noServerAi }");
  });
});

// ── ⑤ raw Tailwind 색 0건 — 다섯 부품을 그려서 잰다 ─────────────────────────
describe("⑤ 그려 낸 HTML 에 raw Tailwind 색이 하나도 없다(WEDLY 토큰만)", () => {
  const 화면들: Array<[string, string]> = [
    ["PolicyMatchScreen(ERP 통로)", renderToStaticMarkup(<PolicyMatchScreen endpoints={ERP_POLICY_MATCH_ENDPOINTS} />)],
    ["PolicyMatchScreen(랩 통로)", renderToStaticMarkup(<PolicyMatchScreen endpoints={LAB_ENDPOINTS} />)],
    ["ProfileForm", renderToStaticMarkup(
      <ProfileForm onDiagnose={async () => true} diagnosing={false} prefillEndpoint="/api/policy-match/prefill" />,
    )],
    // 서류 올리기 칸(형식 카드·칩·안내)의 색도 토큰만 쓴다 — 두 안내 방식 모두 잰다.
    ["ProfileForm(서류 올리기·attach)", renderToStaticMarkup(
      <ProfileForm
        onDiagnose={async () => true}
        diagnosing={false}
        documentPrefillEndpoint="/api/policy-match/document-prefill"
      />,
    )],
    ["ProfileForm(서류 올리기·lab)", renderToStaticMarkup(
      <ProfileForm
        onDiagnose={async () => true}
        diagnosing={false}
        documentPrefillEndpoint="/api/policy-match/document-prefill"
        documentPrefillMode="lab"
      />,
    )],
    ["ResultList(진단)", renderList({
      mode: "diagnosed",
      diagnosis: diagnosis([
        item({ needsReview: true, grade: "possible" }),
        item({ announcementId: "a2", ruleOnly: true, grade: "possible" }),
        item({ announcementId: "a3", unanalyzed: true, grade: "possible" }),
      ]),
      onManualSync: () => {},
    })],
    ["ResultList(탐색)", renderList({ onManualSync: () => {} })],
    ["DetailPanel(빈 상태)", renderToStaticMarkup(
      <DetailPanel endpoints={ERP_POLICY_MATCH_ENDPOINTS} announcementId="" mode="browse" profile={{}} profileNonce={0} item={null} hasDiagnosis={false} />,
    )],
    ["SourceDirectoryPanel(접힘)", renderToStaticMarkup(
      <SourceDirectoryPanel endpoint="/api/policy-match/sources" onExport={async () => {}} trailingPaddingClass="pr-14" />,
    )],
    // 랩의 `/sources` 전용 화면 모습 — `defaultOpen` 으로 첫 그림부터 펼친다(접힘만 재면 몸통 색을 못 잰다).
    ["SourceDirectoryPanel(펼침·defaultOpen)", renderToStaticMarkup(
      <SourceDirectoryPanel
        endpoint="/api/policy-match/sources"
        defaultOpen
        onExport={async () => {}}
        actions={<button type="button">빠진 수집원 신고</button>}
      />,
    )],
    ["SourceDirectoryTable", renderToStaticMarkup(
      <SourceDirectoryTable entries={[
        directoryRow(),
        directoryRow({ label: "전북테크노파크", status: "waiting", note: "국내 IP 로만 열림", lastSaved: null }),
        directoryRow({ label: "한국산업기술진흥원", status: "error", lastError: "목록 행 0개" }),
        directoryRow({ label: "훈련과정 API", status: "excluded", note: "공고가 아니라 카탈로그" }),
        directoryRow({ label: "상한 도달", hitCap: true, lastSaved: 1234 }),
      ]} />,
    )],
    ["Modal", renderToStaticMarkup(
      <Modal open onClose={() => {}} title="제목" description="설명" footer={<button type="button">확인</button>}>
        <p>내용</p>
      </Modal>,
    )],
    ["AskInstructorModal", renderToStaticMarkup(
      <AskInstructorModal policyTitle="청년창업 지원" category="금융" condition="업력 3년 이하" onClose={() => {}} saveEndpoint="/api/policy-match/ask-instructor" />,
    )],
    ["BreakthroughPrompt", renderToStaticMarkup(<BreakthroughPrompt summary="미충족 1건 · 확인필요 2건" onRun={() => {}} />)],
  ];

  it("대조군 — 이 자(RAW색)가 실제로 금지 색을 잡는다", () => {
    // ★금지 색을 **글자 그대로** 적지 않고 이어 붙여 만든다 — 그대로 적으면 CLAUDE.md rule#1 의
    //  「raw 색 찾기」 grep 이 이 시험 파일을 진짜 위반으로 잡아 남의 완료 관문을 막는다.
    const 금지 = `class="bg-${"green"}-50 text-${"red"}-600"`;
    expect(금지).toMatch(RAW색);
    expect('class="bg-wedly-bg-green text-wedly-red"').not.toMatch(RAW색);
  });

  for (const [이름, html] of 화면들) {
    it(`${이름} — raw 색 0건`, () => {
      expect(html.length, "그린 것이 없으면 이 시험은 아무것도 못 잡는다").toBeGreaterThan(80);
      expect(html).not.toMatch(RAW색);
    });
  }
});

// ── 엑셀 단추도 같은 규칙 — 앱이 저장을 대신해 줄 때만 그린다 ────────────────
describe("엑셀 내려받기는 앱이 저장을 맡을 때만 그린다", () => {
  it("펼친 표(SourceDirectoryTable)는 단추와 무관하게 그대로 그려진다", () => {
    const html = renderToStaticMarkup(<SourceDirectoryTable entries={[directoryRow()]} />);
    expect(html).toContain("부산테크노파크");
    expect(html).not.toContain("엑셀 내려받기");
  });
});

// ── ⑥ 지도 카드의 판정 피드백 자료 — place:"map" (P4, 2026-09-07) ──────────────
describe("⑥ 지도 카드의 판정 피드백 자료 — diagnoseIndex·mapVerdictContext", () => {
  const NOW = new Date("2026-09-07T10:00:00+09:00");

  /** 지도 카드 하나 — mapVerdictContext 에 넣을 최소한의 FundingItem. */
  function fundingItem(over: Partial<FundingItem> & { refId: string }): FundingItem {
    return {
      id: `a:${over.refId}`,
      kind: "announcement",
      group: "grant",
      title: "지도 카드 공고",
      agency: "중기부",
      url: "https://example.kr/a",
      applyUrl: "",
      targetText: "",
      amountText: "",
      amountMaxWon: null,
      rateText: "",
      rateMin: null,
      deadline: deadlineOfProduct("상시", NOW),
      where: "",
      fit: [],
      fitVerdict: "unverified",
      humanCheck: 0,
      score: 0,
      why: "",
      source: "smes24",
      isNew: false,
      ...over,
    };
  }

  it("diagnoseIndex — 세 등급(possible·uncertain·impossible)을 공고 번호 하나의 표로 합친다", () => {
    const d: Diagnosis = {
      possible: [item({ announcementId: "a1" })],
      uncertain: [item({ announcementId: "a2" })],
      impossible: [item({ announcementId: "a3" })],
      structureProgress: { total: 3, done: 3, pending: 0, needsReview: 0, failed: 0 },
      analyzedCount: 3,
      candidateCount: 3,
    };
    const byId = diagnoseIndex(d);
    expect([...byId.keys()].sort()).toEqual(["a1", "a2", "a3"]);
    expect(byId.get("a2")?.announcementId).toBe("a2");
    expect(diagnoseIndex(null).size, "진단 전(null)이면 빈 표다").toBe(0);
  });

  it('mapVerdictContext — place 는 언제나 "map", aiVerdict 는 언제나 null', () => {
    const byId = diagnoseIndex({
      possible: [item({ announcementId: "a1", title: "찾은 공고" })],
      uncertain: [],
      impossible: [],
      structureProgress: { total: 1, done: 1, pending: 0, needsReview: 0, failed: 0 },
    });
    const profile = { region: "서울", industry: "제조업" };

    const 찾음 = mapVerdictContext(fundingItem({ refId: "a1", title: "지도의 그 공고" }), { byId, profile });
    expect(찾음.place).toBe("map");
    expect(찾음.aiVerdict, "지도 카드는 AI 판정을 가진 적이 없다").toBeNull();
    expect(찾음.announcementId).toBe("a1");
    expect(찾음.title, "제목은 지도 항목의 것이다 — 진단 표의 제목으로 덮지 않는다").toBe("지도의 그 공고");
    expect(찾음.item?.announcementId, "진단 표에서 찾은 규칙 판정을 싣는다").toBe("a1");
    expect(찾음.profile).toBe(profile);
  });

  it("mapVerdictContext — 진단 표에 없는 공고도 item:null 로 단추는 그대로 살아 있다(지어내지 않는다)", () => {
    const byId = diagnoseIndex(null);
    const 못찾음 = mapVerdictContext(fundingItem({ refId: "z9" }), { byId, profile: null });
    expect(못찾음.place).toBe("map");
    expect(못찾음.item, "진단 표에 없는 값을 지어내면 안 된다").toBeNull();
    expect(못찾음.profile).toBeNull();
  });
});

/**
 * 손잡이가 안 도는 자리는 그려서 못 잰다(위 ④-감시선 머리주석과 같은 이유) — 지도는
 * `mode==="diagnosed"` 이후에만 뜨는데 기본값은 "browse" 라 정적 렌더 한 번으론 못 지나간다.
 * 그래서 배선(누가 무엇을 넘기는가)을 소스 문자열로 감시한다.
 */
describe("⑥-감시선 — PolicyMatchScreen 이 slots.verdictFeedback 을 결과 목록 줄(place:card)로 넘긴다", () => {
  const 폴더 = new URL(".", import.meta.url);
  const 읽기 = (name: string) => readFileSync(new URL(name, 폴더), "utf8");

  // C2 — 「한눈에」 지도 보기를 이 화면에서 뺐으므로 지도 카드 바닥(place:"map")에 조각을 끼우던 배선은 없어졌다.
  //  같은 조각은 결과 목록 줄 안(place:"card")으로 이어졌다. mapVerdictContext(place:"map")는 export 로 남는다(다른 쪽이 쓴다).
  it("결과 목록에 renderRowFooter={rowFooter} 가 배선돼 있고, 그 조각은 place:card 이다", () => {
    const src = 읽기("PolicyMatchScreen.tsx");
    expect(src, "결과 목록에 renderRowFooter 를 안 넘긴다").toContain("renderRowFooter={rowFooter}");
    expect(src, "rowFooter 가 slots.verdictFeedback 을 안 쓴다").toContain(
      "const verdictFeedback = slots?.verdictFeedback;",
    );
    expect(src, "rowFooter 가 verdictFeedback 을 안 부른다").toMatch(
      /verdictFeedback\(listVerdictContext\(item, \{ byId: diagnoseById, profile \}\)\)/,
    );
    expect(src, "목록 줄 자리가 「card」로 못박혀 있지 않다").toContain('place: "card"');
    expect(src, "지도 카드 배선이 화면에 남아 있다").not.toContain("renderCardFooter");
  });

  it("대조군 — mapVerdictContext(place:map)는 export 로 남아 있다", () => {
    const src = 읽기("PolicyMatchScreen.tsx");
    expect(src).toContain("export function mapVerdictContext(");
    expect(src).toContain('place: "map"');
  });
});

/**
 * 2026-09-23 사용자 결정 — 화면에서 고친 조건으로 이번 진단만 돌린다(저장된 고객 정보는 그대로).
 * 화면이 보내는 네 통로(진단·지도·AI 판정·돌파구)는 「화면 입력값」 표시를 달아야 서버가
 * 저장값으로 덮어쓰지 않는다. 표시가 없는 자동 호출은 서버가 저장값을 쓴다.
 */
describe("화면 입력값 표시 — 네 통로 모두 profileSource 를 보낸다", () => {
  const 폴더 = new URL(".", import.meta.url);
  const 읽기 = (name: string) => readFileSync(new URL(name, 폴더), "utf8");

  it("표시 값은 endpoints 의 상수 하나다", async () => {
    const mod = await import("./endpoints");
    expect(mod.SCREEN_PROFILE_SOURCE).toBe("screen");
  });

  it("진단 요청 몸통에 profileSource 가 있다", () => {
    expect(읽기("PolicyMatchScreen.tsx")).toContain(
      "body: JSON.stringify({ profile: p, profileSource: SCREEN_PROFILE_SOURCE })",
    );
  });

  it("AI 판정·돌파구 요청 몸통에 profileSource 가 있다", () => {
    const src = 읽기("DetailPanel.tsx");
    expect(src).toContain(
      "body: JSON.stringify({ announcementId: detail.id, profile, profileSource: SCREEN_PROFILE_SOURCE })",
    );
    expect(src).toMatch(/profile,\s*\n\s*profileSource: SCREEN_PROFILE_SOURCE,\s*\n\s*bizno: profile\.bizno/);
  });
});
