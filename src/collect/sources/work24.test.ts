import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// 저장 행 조회(loadStored)는 앱이 주입한다 — 「열린 행만」 같은 조건은 앱 쪽 시험이 잰다.
import type { NormalizedAnnouncement } from "../types";
import {
  fetchWork24All,
  mergeWork24Cards,
  parseWork24Detail,
  parseWork24List,
  toWork24Announcement,
  type Work24Card,
  type Work24Detail,
  type Work24Fetcher,
  type Work24Program,
} from "./work24";

const FX = (name: string) => readFileSync(join(__dirname, "__fixtures__", name), "utf8");
const LIST_PAGES = [1, 2, 3, 4, 5, 6].map((n) => FX(`work24-list-${n}.html`));
const LIST_7 = FX("work24-list-7.html");
const D524 = FX("work24-detail-si00000524.html");
const D543 = FX("work24-detail-si00000543.html");
const D555 = FX("work24-detail-si00000555.html");
const D566 = FX("work24-detail-si00000566.html");
const D585 = FX("work24-detail-si00000585.html");
const D586 = FX("work24-detail-si00000586.html");

const ALL_CARDS = LIST_PAGES.flatMap((html) => parseWork24List(html).cards);
const PROGRAMS = mergeWork24Cards(ALL_CARDS);
const IDS = PROGRAMS.map((p) => p.systId);
const programOf = (systId: string) => PROGRAMS.find((p) => p.systId === systId)!;

/** 서버가 내보내는 모양(백틱 글자 속 JSON)으로 만든 작은 상세 화면. */
const literal = (value: unknown) =>
  JSON.stringify(value).replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/"/g, '\\"');
const detailPage = (indexList: unknown[], indexValList: unknown[], markup = "") =>
  `<h2 class="h2_sb">고용정보 콘텐츠</h2>` +
  `<script>var indexList = JSON.parse(\`${literal(indexList)}\`);</script>` +
  `<script>var indexValList = JSON.parse(\`${literal(indexValList)}\`);</script>` +
  markup;
const head = (systCnntId: string, cnntCdnm: string, sortSodSn = 1) => ({ systCnntId, cnntCdnm, sortSodSn });
const row = (systCnntId: string, iemVal: string, extra: Record<string, unknown> = {}) => ({
  systCnntId,
  iemCd: "ER91M",
  iemVal,
  sortSodSn: 1,
  ...extra,
});
const infoTable = (entries: Record<string, string>) =>
  `<dl class="policy_info">${Object.entries(entries)
    .map(([k, v]) => `<div class="policy_info_item"><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("")}</dl>`;

const program = (over: Partial<Work24Program> = {}): Work24Program => ({
  systId: "SI00000001",
  title: "제도",
  cardTitles: ["제도"],
  summaryLine: "한 줄",
  audiences: ["기업"],
  fields: [],
  ...over,
});
const detailOf = (over: Partial<Work24Detail> = {}): Work24Detail => ({
  title: "제도",
  policyInfo: {},
  sections: {},
  links: [],
  attachmentNames: [],
  updatedAt: "",
  ...over,
});
const rawOf = (a: NormalizedAnnouncement) => a.raw as { applyUrl: string; applyMethod: string };

describe("parseWork24List — 고정본", () => {
  it("1쪽: 전체 135장, 카드 24장, 첫 카드", () => {
    const page = parseWork24List(LIST_PAGES[0]);
    expect(page.total).toBe(135);
    expect(page.cards).toHaveLength(24);
    expect(page.cards[0]).toEqual({
      systClId: "SC00000109",
      systId: "SI00000585",
      title: "기업 채용지원 서비스",
      summaryLine: "서류 접수, 기초 심사 등 채용 업무 대행",
      audiences: ["기업"],
      fields: ["고용·창출"],
    });
  });

  it("1~6쪽을 합치면 카드 135장·제도 79개(처음 나온 순서)", () => {
    expect(ALL_CARDS).toHaveLength(135);
    expect(PROGRAMS).toHaveLength(79);
    expect(IDS.slice(0, 3)).toEqual(["SI00000585", "SI00000524", "SI00000520"]);
  });

  it("7쪽은 카드 0장", () => {
    expect(parseWork24List(LIST_7)).toEqual({ total: 0, cards: [] });
  });

  it("한 줄 설명은 이름표 칸이 아니라 b1_r 문단이고 엔티티가 풀린다", () => {
    expect(programOf("SI00000624")).toEqual({
      systId: "SI00000624",
      title: "실업급여(상용직)",
      cardTitles: ["실업급여(상용직)"],
      summaryLine: "퇴사 후 다시 취업하기 위해 노력하는 사람을 위한 급여",
      audiences: ["개인"],
      fields: ["생활·안정"],
    });
    expect(programOf("SI00000525").summaryLine).toBe(
      "전문가가 직접 방문해 우리 회사 여건 진단->맞춤형 처방->정부 지원사업 추천까지 단계별로 지원해드립니다.",
    );
    expect(programOf("SI00000579").summaryLine).toBe(
      "일자리를 많이 늘리고 일자리의 질을 개선한 기업 100개사를 매년 '대한민국 일자리 으뜸기업'으로 선정",
    );
    expect(ALL_CARDS.filter((c) => c.summaryLine === "" || c.summaryLine.includes("고용·창출"))).toEqual([]);
  });

  it("스크립트 속 {totCnt=2897 과 조립용 fn_goPolicyIntro 글자는 세지 않는다", () => {
    const html =
      `<script>var selectedMenu = "{totCnt=2897, menuId=A}";\n` +
      `var s = '<a href="#none" onclick="fn_goPolicyIntro(\\''+ sp[1] +'\\', \\''+sp[0]+'\\');">'+k+'</a>';</script>` +
      `<span class="txt_total" id="totCnt">1</span>` +
      `<a href="#none" onclick="fn_goPolicyIntro(\\''+ sp[1] +'\\', \\''+sp[0]+'\\');">'+hkeyword+'</a>` +
      `<a href="#none" onclick="fn_goPolicyIntro('SC00000001', 'SI00000002')">` +
      `<p class="tbl_label_set"><span class="tbl_label fill">신규</span><span class="tbl_label fill b_person">개인</span></p>` +
      `<strong>새 제도</strong><p class="b1_r">설명</p></a>`;
    expect(parseWork24List(html)).toEqual({
      total: 1,
      cards: [
        {
          systClId: "SC00000001",
          systId: "SI00000002",
          title: "새 제도",
          summaryLine: "설명",
          audiences: ["개인"],
          fields: [],
        },
      ],
    });
  });

  it("같은 제도의 이름표·분야는 겹침 없이 합친다", () => {
    expect(programOf("SI00000550")).toMatchObject({
      title: "청년성장프로젝트 - 직장적응(조직문화) 지원",
      cardTitles: [
        "청년성장프로젝트 - 직장적응(조직문화) 지원",
        "청년성장프로젝트 - 청년카페",
        "청년성장프로젝트 - 직장적응(온보딩) 지원",
      ],
      audiences: ["기업", "개인"],
      fields: ["고용·창출"],
    });
    const card = (over: Partial<Work24Card>): Work24Card => ({
      systClId: "SC00000001",
      systId: "SI00000001",
      title: "가",
      summaryLine: "설명",
      audiences: ["기업"],
      fields: ["고용·창출"],
      ...over,
    });
    expect(
      mergeWork24Cards([card({}), card({ systClId: "SC00000002", audiences: ["개인"], fields: ["생활·안정"] }), card({})]),
    ).toEqual([
      {
        systId: "SI00000001",
        title: "가",
        cardTitles: ["가"],
        summaryLine: "설명",
        audiences: ["기업", "개인"],
        fields: ["고용·창출", "생활·안정"],
      },
    ]);
  });
});

describe("parseWork24Detail — 고정본", () => {
  it("524: 제목·구역·표 값, 성별 「제약없음」은 뺀다", () => {
    const d = parseWork24Detail(D524)!;
    expect(d.title).toBe("청년일자리도약장려금");
    expect(Object.keys(d.sections)).toEqual(["지원대상", "지원내용"]);
    expect(d.sections["지원대상"]).toBe(
      [
        "지원 대상",
        "(지원 대상) 고용보험 피보험자 수 5인 이상*인 우선지원대상기업 등",
        "* 지식서비스·문화콘텐츠·신재생에너지 산업, 청년창업기업, 미래유망기업, 지역주력산업, 고용위기지역 소재 기업, 특별고용지원업종 기업은 1인 이상도 가능",
        "",
        "- (수도권) 취업애로청년*을 채용한 5인 이상 우선지원대상기업",
        "* 만 15~34세의 ▴4개월 이상 실업, ▴고졸 이하 청년 등",
        "",
        "- (비수도권) 청년(만 15~34세)을 채용한 ①5인 이상 우선지원대상기업·중견기업 및 ②해당 기업 취업 청년",
      ].join("\n"),
    );
    expect(d.policyInfo).toEqual({
      개요: "기업과 청년 근로자를 지원하여 청년 신규 일자리 창출을 통한 청년 고용 활성화를 위한 사업입니다.",
      나이: "만 15세 이상 34세 이하",
      신청수단: "온라인신청",
      지원형태: "지원금",
      신청시기: "상시신청",
    });
    expect(d.updatedAt).toBe("2026-11-12");
    expect(d.links).toEqual([]);
  });

  it("524 → 공고의 나머지 칸", () => {
    const a = toWork24Announcement(programOf("SI00000524"), parseWork24Detail(D524)!)!;
    expect(a).toMatchObject({
      source: "work24",
      sourceId: "SI00000524",
      title: "청년 일자리도약 장려금",
      agency: "고용노동부(고용24)",
      category: "인력",
      region: "",
      applyStart: null,
      applyEnd: null,
      applyPeriodText: "상시신청",
      url: "https://www.work24.go.kr/cm/c/f/1100/selecSystInfo.do?systId=SI00000524",
      attachments: [],
    });
    expect(a.targetText.split("\n").slice(0, 4)).toEqual([
      "신청하는 쪽: 기업",
      "나이: 만 15세 이상 34세 이하",
      "[지원대상]",
      "지원 대상",
    ]);
    expect(a.summary.split("\n").slice(0, 7)).toEqual([
      "취업이 어려운 청년을 채용하면 인건비 지원",
      "지원형태: 지원금",
      "신청수단: 온라인신청",
      "[지원내용]",
      "지원금액",
      "ㅇ (수도권)",
      "우선지원대상기업이 취업애로청년을 정규직으로 채용하고 6개월 이상 고용유지 시 1년간 최대 720만원 지원",
    ]);
    expect(a.raw).toMatchObject({
      systId: "SI00000524",
      applyUrl: "",
      applyMethod: "온라인신청",
      audiences: ["기업"],
      fields: ["고용·창출"],
      updatedAt: "2026-11-12",
    });
  });

  it("543: 신청시기가 신규 지원 중단이면 공고로 만들지 않는다", () => {
    const d = parseWork24Detail(D543)!;
    expect(d.policyInfo["신청시기"]).toBe("'24년 신규 지원 중단");
    expect(toWork24Announcement(programOf("SI00000543"), d)).toBeNull();
  });

  it("555: 나이는 빈값, 질문·답·절차·첨부 이름이 글에 남고 첨부는 받지 않는다", () => {
    const d = parseWork24Detail(D555)!;
    expect(Object.keys(d.policyInfo)).toEqual(["개요", "신청수단", "지원형태", "신청시기"]);
    expect(Object.keys(d.sections)).toEqual([
      "개요",
      "지원내용",
      "지원대상",
      "지원절차",
      "주의사항",
      "자주묻는질문",
      "첨부파일",
    ]);
    expect(d.sections["자주묻는질문"].startsWith("질문: 노사협의는 꼭 거쳐야 하나요?\n답: 근로자 권리를 보호하고")).toBe(true);
    expect(d.sections["지원절차"].split("\n")[0]).toBe("무급 고용유지조치계획서 제출");
    expect(d.sections["지원대상"]).toContain("(Ⓐ > Ⓑ (20% 이상) > Ⓒ (20% 이상) )");
    expect(d.attachmentNames).toEqual([
      "[별지 1] 무급 고용유지조치 (계획서, 변경 계획서)(고용유지지원금 신청 및 지급에 관한 규정).hwp",
      "[별지 8] 무급 고용유지조치 실시에 대한 근로자 확인서(고용유지지원금 신청 및 지급에 관한 규정).hwp",
      "[별지 6] 무급 고용유지지원금 신청서(고용유지지원금 신청 및 지급에 관한 규정).hwp",
      "[별지 1의1] 무급 고용유지조치계획서(고용유지지원금 신청 및 지급에 관한 규정).hwp",
    ]);
    const a = toWork24Announcement(programOf("SI00000555"), d)!;
    expect(a.summary).toContain("\n질문: 노사협의는 꼭 거쳐야 하나요?\n");
    expect(a.summary).toContain("\n첨부 양식: [별지 6] 무급 고용유지지원금 신청서(");
    expect(a.attachments).toEqual([]);
  });

  it("566: 글 속 꺾쇠 제목은 태그로 지우지 않고, 지원요건 구역도 자격으로 간다", () => {
    const d = parseWork24Detail(D566)!;
    expect(d.sections["지원대상"]).toContain("\n<고용노동부 장관이 고시한 취업지원 프로그램>\n");
    expect(d.sections["지원대상"]).toContain("\n<취업지원 프로그램 이수면제자>\n");
    const a = toWork24Announcement(programOf("SI00000566"), d)!;
    expect(a.targetText).toContain("\n[지원요건]\n◼ 근로자 채용\n");
    expect(a.summary).toContain("\n[지원금 지원 절차]\n지급 단위 기간\n");
  });

  it("585: 링크를 전체 주소로 바꾸고 신청 주소를 고른다", () => {
    const d = parseWork24Detail(D585)!;
    expect(Object.keys(d.sections)).toEqual(["개요", "지원대상", "지원내용", "신청방법"]);
    expect(d.links).toEqual([
      {
        section: "지원내용",
        name: "구인신청 하러 가기",
        url: "https://www.work24.go.kr/a/c/2130/registerWantedApplFormPost.do",
      },
      {
        section: "지원내용",
        name: "채용행사 일정 알아보기",
        url: "https://www.work24.go.kr/a/f/1100/retrieveEmpEventListPost.do",
      },
    ]);
    expect(d.sections["지원내용"]).toContain(
      "\n구인신청 하러 가기: https://www.work24.go.kr/a/c/2130/registerWantedApplFormPost.do\n",
    );
    const a = toWork24Announcement(programOf("SI00000585"), d)!;
    expect(rawOf(a).applyUrl).toBe("https://www.work24.go.kr/a/c/2130/registerWantedApplFormPost.do");
    expect(rawOf(a).applyMethod).toBe("고용센터, 온라인신청");
  });

  it("586: 자격 글이 줄바꿈과 함께 targetText 로, 개인만 있는 제도도 담는다", () => {
    const a = toWork24Announcement(programOf("SI00000586"), parseWork24Detail(D586)!)!;
    expect(a.targetText.split("\n").slice(0, 7)).toEqual([
      "신청하는 쪽: 개인",
      "[지원대상]",
      "1년 이상 자영업자 고용보험에 가입한 사업주로서, 매출액이 감소하는 등의 사유로 폐업한 경우여야 합니다. 또한 재취업·재창업을 위해 적극적으로 노력하고 있음을 증명하여야 합니다.",
      "",
      "1) 1년 이상 자영업자 고용보험에 가입",
      "",
      "폐업일 이전 24개월 동안 1년 이상 자영업자 고용보험에 가입하여 고용보험료를 납부하여야 합니다. 현재 사업 이전에도 자영업자 고용보험에 가입하여 고용보험료를 납부한 적이 있다면 그 기간도 합산할 수 있습니다. 단, ‘자영업자’로서 고용보험료를 납부한 기간만 포함되는 점을 기억해주세요.",
    ]);
    expect(a.summary).toContain("\n(1등급) 1,820,000원/ 40,950원\n");
    expect(a.summary).not.toContain("[지원대상]");
  });

  it("첫 h2 「고용정보 콘텐츠」는 제목이 아니다", () => {
    expect([D524, D543, D555, D566, D585, D586].map((h) => parseWork24Detail(h)!.title)).toEqual([
      "청년일자리도약장려금",
      "청년내일채움공제",
      "무급 고용유지지원금",
      "고용촉진장려금",
      "기업 채용지원 서비스",
      "실업급여(자영업자)",
    ]);
    const noTitle = detailPage([head("C1", "개요")], [row("C1", "글", { synm: "표 속 이름" })]);
    expect(parseWork24Detail(noTitle)!.title).toBe("표 속 이름");
  });

  // 실제 화면에는 제목 뒤로 비밀번호·자동 로그아웃 창의 h2_sb 가 줄줄이 온다(고정본은 줄인 것).
  it("제목은 화면 이름 바로 다음 h2 다 — 뒤에 오는 창 제목이 아니다", () => {
    const popups = ["비밀번호 신규 추가", "자동 로그아웃 안내", "급여신청"];
    const markup = ["청년성장프로젝트", ...popups].map((t) => `<h2 class="h2_sb">${t}</h2>`).join("");
    expect(parseWork24Detail(detailPage([], [], markup))!.title).toBe("청년성장프로젝트");
  });
});

describe("parseWork24Detail — 경계", () => {
  it("스크립트 JSON 이 없거나 깨지면 null", () => {
    expect(parseWork24Detail("<h2 class=\"h2_sb\">고용정보 콘텐츠</h2><h2 class=\"h2_sb\">제목</h2>")).toBeNull();
    expect(parseWork24Detail("<script>var indexList = JSON.parse(`[]`);</script>")).toBeNull();
    expect(
      parseWork24Detail(
        "<script>var indexList = JSON.parse(`[]`); var indexValList = JSON.parse(`[{\\\"a\\\":`);</script>",
      ),
    ).toBeNull();
  });

  it("indexList 에 없는 줄은 「그 밖의 안내」로, 이름이 같은 구역은 이어 붙이고 빈 구역은 뺀다", () => {
    const d = parseWork24Detail(
      detailPage(
        [head("C2", "주의사항", 2), head("C1", "주의사항", 1), head("C3", "빈 구역", 3)],
        [row("C9", "떠도는 글"), row("C2", "둘째<br>줄"), row("C1", "첫째&nbsp;&amp;&nbsp;글"), row("C3", "  ")],
      ),
    )!;
    expect(d.sections).toEqual({ 주의사항: "첫째 & 글\n둘째\n줄", "그 밖의 안내": "떠도는 글" });
  });

  it.each([
    ["만 15세 이상 세 이하", "만 15세 이상"],
    ["만 세 이상 34세 이하", "만 34세 이하"],
  ])("나이가 한쪽만 있으면 그쪽만: %s", (input, expected) => {
    const d = parseWork24Detail(detailPage([], [], infoTable({ 나이: input })))!;
    expect(d.policyInfo).toEqual({ 나이: expected });
  });

  it("제한 없는 성별·기호뿐인 값은 뺀다", () => {
    const d = parseWork24Detail(detailPage([], [], infoTable({ 성별: "무관", 기타: " - ", 제출서류: "." })))!;
    expect(d.policyInfo).toEqual({});
  });

  it("주소 정리: 상대경로·스킴 없음·http 는 살리고 javascript·# 는 버린다", () => {
    const addresses = [
      "/wk/a.do",
      "//www.moel.go.kr/b",
      "cw.or.kr",
      "work24.go.kr/wk/p/c",
      "http://www.moel.go.kr/d",
      "javascript:void(0)",
      "#none",
      "",
    ];
    const d = parseWork24Detail(
      detailPage(
        [head("C1", "지원내용")],
        addresses.map((a) => row("C1", a, { iemCd: "ER91N", systIemAdiCn1: null })),
      ),
    )!;
    expect(d.links.map((l) => l.url)).toEqual([
      "https://www.work24.go.kr/wk/a.do",
      "https://www.moel.go.kr/b",
      "https://cw.or.kr",
      "https://work24.go.kr/wk/p/c",
      "http://www.moel.go.kr/d",
    ]);
    expect(d.sections["지원내용"].split("\n").slice(-3)).toEqual([
      "http://www.moel.go.kr/d",
      "javascript:void(0)",
      "#none",
    ]);
  });

  it("신청 주소: http·민간 주소·「신청」이 없는 링크는 고르지 않는다", () => {
    const link = (name: string, url: string, section = "지원내용") => ({ section, name, url });
    const applyUrl = (links: Work24Detail["links"]) =>
      rawOf(toWork24Announcement(program(), detailOf({ links }))!).applyUrl;
    expect(
      applyUrl([
        link("신청하기", "http://www.work24.go.kr/a"),
        link("신청하기", "https://www.example.com/a"),
        link("홈페이지", "https://www.moel.go.kr/a"),
        link("신청 바로가기", "https://cw.or.kr/apply"),
      ]),
    ).toBe("https://cw.or.kr/apply");
    expect(applyUrl([link("바로가기", "https://www.moel.go.kr/b", "신청방법")])).toBe("https://www.moel.go.kr/b");
    expect(applyUrl([link("신청하기", "https://go.kr.example.com/a")])).toBe("");
  });
});

describe("toWork24Announcement", () => {
  it("summary 는 12,000자까지, 뒤를 자른다", () => {
    const a = toWork24Announcement(program(), detailOf({ sections: { 개요: "가".repeat(13_000) } }))!;
    expect(a.summary).toHaveLength(12_000);
    expect(a.summary.startsWith("한 줄\n[개요]\n가가")).toBe(true);
  });

  it("자격 구역은 targetText 에만, 나머지는 개요·지원내용 먼저 summary 에", () => {
    const a = toWork24Announcement(
      program({ summaryLine: "", audiences: [] }),
      detailOf({
        policyInfo: { 개요: "표 개요", 제출서류: "신청서", 기타: "비고" },
        sections: {
          주의사항: "주의",
          지원대상: "대상",
          지원내용: "내용",
          "의무 대상": "의무",
          자격: "자",
          개요: "개",
        },
      }),
    )!;
    expect(a.targetText).toBe("기타: 비고\n[지원대상]\n대상\n[의무 대상]\n의무\n[자격]\n자");
    expect(a.summary).toBe("표 개요\n제출서류: 신청서\n[개요]\n개\n[지원내용]\n내용\n[주의사항]\n주의");
    expect(a.applyPeriodText).toBe("상시(제도)");
  });

  it("본문에만 「신규 지원 중단」이 있으면 담고, 신청시기가 종료면 뺀다", () => {
    const sections = { 지원대상: "일부 유형은 신규 지원 중단" };
    const kept = toWork24Announcement(program(), detailOf({ sections, policyInfo: { 신청시기: "상시신청" } }));
    expect(kept?.sourceId).toBe("SI00000001");
    expect(toWork24Announcement(program(), detailOf({ policyInfo: { 신청시기: "신규지원 종료" } }))).toBeNull();
  });

  it("목록 제도명이 비면 상세 제목을 쓴다", () => {
    expect(toWork24Announcement(program({ title: "" }), detailOf({ title: "상세 이름" }))!.title).toBe("상세 이름");
  });

  it("카드 이름이 여럿인 제도는 상세 제목을 쓰고 세부 지원 이름을 글에 남긴다", () => {
    const cardTitles = ["프로젝트 - 조직문화", "프로젝트 - 청년카페"];
    const a = toWork24Announcement(program({ title: cardTitles[0], cardTitles }), detailOf({ title: "프로젝트" }))!;
    expect(a.title).toBe("프로젝트");
    expect(a.summary).toBe("한 줄\n세부 지원: 프로젝트 - 조직문화 / 프로젝트 - 청년카페");
  });

  it("상세 제목이 카드 이름과 다르면 글에 함께 남긴다(띄어쓰기 차이는 빼고)", () => {
    const summaryOf = (title: string) => toWork24Announcement(program(), detailOf({ title }))!.summary;
    expect(summaryOf("제도(10시 출근 지원)")).toBe("한 줄\n상세 화면 이름: 제도(10시 출근 지원)");
    expect(summaryOf("제 도")).toBe("한 줄");
    expect(summaryOf("")).toBe("한 줄");
  });

  it("신청시기가 날짜 범위면 그 기간을 시작·마감으로 담는다", () => {
    const of = (신청시기: string) => toWork24Announcement(program(), detailOf({ policyInfo: { 신청시기 } }))!;
    const fixed = of("2024-01-01 ~ 2025-12-31");
    expect(fixed.applyStart?.toISOString()).toBe("2023-12-31T15:00:00.000Z");
    expect(fixed.applyEnd?.toISOString()).toBe("2025-12-31T14:59:59.000Z");
    expect(fixed.applyPeriodText).toBe("2024-01-01 ~ 2025-12-31");
    for (const text of ["상시신청", "이직일로부터 12개월 이내", "2025-02-30 ~ 2025-13-01"]) {
      expect(of(text)).toMatchObject({ applyStart: null, applyEnd: null, applyPeriodText: text });
    }
  });

  it("본문에 연도까지 적힌 신청기간 줄이 있으면 기간 글에 붙인다", () => {
    const of = (body: string, 신청시기 = "상시신청") =>
      toWork24Announcement(program(), detailOf({ policyInfo: { 신청시기 }, sections: { 지원절차: body } }))!;
    expect(of("앞줄\n2026년 공고상 신청기간: 2026. 1. 2. ~ 10. 30.(조기 종료 가능)\n뒷줄").applyPeriodText).toBe(
      "상시신청 / 2026년 공고상 신청기간: 2026. 1. 2. ~ 10. 30.(조기 종료 가능)",
    );
    // 예시 날짜는 기간이 아니다.
    expect(of("예를 들어, 신청일이 2월 11일이라면").applyPeriodText).toBe("상시신청");
    expect(of("장려금 신청 기간은 개시일 다음 달부터 12개월 이내").applyPeriodText).toBe("상시신청");
  });
});

describe("fetchWork24All — 한 바퀴(fetcher 주입)", () => {
  type Reply = { status: number; text: string };
  const isList = (url: string) => url.includes("selecPolicyList.do");
  const ok524: Reply = { status: 200, text: D524 };
  const BLOCKED: Reply = { status: 200, text: "<script>alert('정상적인 접근 방식이 아닙니다.');</script>" };

  /** 목록은 고정본, 상세는 `detail(번호)` 로 답하는 가짜 사이트. */
  function site(detail: (systId: string) => Reply = () => ok524, pages: string[] = LIST_PAGES) {
    const calls: string[] = [];
    const fetcher: Work24Fetcher = async (url) => {
      calls.push(url);
      const params = new URL(url).searchParams;
      if (isList(url)) return { status: 200, text: pages[Number(params.get("currentPageNo")) - 1] };
      return detail(params.get("systId") ?? "");
    };
    return { fetcher, calls };
  }
  /** 제도 순번별 응답 — 안 정한 순번은 524 고정본. */
  const byIndex = (pick: (i: number) => Reply | undefined) => (systId: string) =>
    pick(IDS.indexOf(systId)) ?? ok524;
  const storedRow = (sourceId: string): NormalizedAnnouncement => ({
    source: "work24",
    sourceId,
    title: "저장된 제도",
    agency: "고용노동부(고용24)",
    category: "인력",
    region: "",
    summary: "저장 요약",
    targetText: "저장 대상",
    applyStart: null,
    applyEnd: null,
    applyPeriodText: "상시(제도)",
    url: "",
    attachments: [],
    raw: {},
  });
  const muteWarn = () => vi.spyOn(console, "warn").mockImplementation(() => {});

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("목록 6쪽 + 상세 79개를 읽어 79건을 낸다", async () => {
    const { fetcher, calls } = site();
    const out = await fetchWork24All({ fetcher, delayMs: 0 });
    expect(out.map((a) => a.sourceId)).toEqual(IDS);
    expect(calls).toEqual([
      ...[1, 2, 3, 4, 5, 6].map(
        (n) =>
          `https://www.work24.go.kr/cm/c/f/1100/selecPolicyList.do?systClId=&currentPageNo=${n}&recordCountPerPage=24`,
      ),
      ...IDS.map((id) => `https://www.work24.go.kr/cm/c/f/1100/selecSystInfo.do?systId=${id}`),
    ]);
  });

  it.each<[string, Reply, string]>([
    ["200 이 아니면", { status: 500, text: "" }, "1쪽 응답 500"],
    ["전체 건수를 못 읽으면", { status: 200, text: "<html></html>" }, "전체 건수를 못 읽음"],
    ["카드가 0장이면", { status: 200, text: LIST_7 }, "카드 0장"],
    [
      "쪽 수가 60을 넘으면",
      { status: 200, text: LIST_PAGES[0].replace('id="totCnt">135<', 'id="totCnt">1,500<') },
      "1500장(63쪽)",
    ],
  ])("1쪽이 %s 던진다", async (_, reply, message) => {
    await expect(fetchWork24All({ fetcher: async () => reply, delayMs: 0 })).rejects.toThrow(message);
  });

  it("카드 수가 전체 건수와 다르면 던지고 상세는 안 읽는다", async () => {
    const { fetcher, calls } = site(undefined, [...LIST_PAGES.slice(0, 5), LIST_7]);
    await expect(fetchWork24All({ fetcher, delayMs: 0 })).rejects.toThrow("135장 중 120장만 읽음");
    expect(calls).toHaveLength(6);
  });

  it("제도 수가 minPrograms 미만이면 던진다", async () => {
    const { fetcher } = site();
    await expect(fetchWork24All({ fetcher, delayMs: 0, minPrograms: 80 })).rejects.toThrow("제도 79개");
  });

  it("목록에서 차단 문구가 오면 즉시 던진다", async () => {
    const calls: string[] = [];
    const fetcher: Work24Fetcher = async (url) => {
      calls.push(url);
      return BLOCKED;
    };
    await expect(fetchWork24All({ fetcher, delayMs: 0 })).rejects.toThrow("차단 감지");
    expect(calls).toHaveLength(1);
  });

  it("상세에서 차단 문구가 오면 즉시 던진다", async () => {
    const { fetcher, calls } = site(byIndex((i) => (i === 2 ? BLOCKED : undefined)));
    await expect(fetchWork24All({ fetcher, delayMs: 0 })).rejects.toThrow("차단 감지");
    expect(calls).toHaveLength(6 + 3);
  });

  it("302·303·404·410 은 없는 번호 — 빠지고 되살리지 않는다", async () => {
    const statuses = [302, 303, 404, 410];
    const { fetcher } = site(byIndex((i) => (i < statuses.length ? { status: statuses[i], text: "" } : undefined)));
    const loadStored = vi.fn(async (ids: string[]) => ids.map(storedRow));
    const out = await fetchWork24All({ fetcher, delayMs: 0, loadStored });
    expect(out.map((a) => a.sourceId)).toEqual(IDS.slice(4));
    expect(loadStored).toHaveBeenCalledTimes(0);
  });

  it("500·파싱 실패·통신 예외는 저장된 행으로 되살려 뒤에 붙인다", async () => {
    const warn = muteWarn();
    const { fetcher } = site(
      byIndex((i) => {
        if (i === 1) return { status: 500, text: "err" };
        if (i === 2) return { status: 200, text: "<html></html>" };
        if (i === 3) throw new Error("연결 실패");
        return undefined;
      }),
    );
    const loadStored = vi.fn(async (ids: string[]) => ids.map(storedRow));
    const out = await fetchWork24All({ fetcher, delayMs: 0, loadStored });
    expect(loadStored.mock.calls).toEqual([[[IDS[1], IDS[2], IDS[3]]]]);
    expect(out).toHaveLength(79);
    expect(out.slice(-3)).toEqual([IDS[1], IDS[2], IDS[3]].map(storedRow));
    expect(warn.mock.calls).toEqual([
      [`[policy-match] 고용24 상세 3건 읽기 실패 — 저장된 행으로 대신(${IDS[1]}, ${IDS[2]}, ${IDS[3]})`],
    ]);
  });

  it("목록·상세 어디에도 제목이 없으면 실패로 세고 되살린다", async () => {
    muteWarn();
    const card = (n: number, title: string) =>
      `<a onclick="fn_goPolicyIntro('SC0000000${n}', 'SI0000000${n}')"><strong>${title}</strong></a>`;
    const list = `<span id="totCnt">3</span>${card(1, "")}${card(2, "나")}${card(3, "다")}`;
    const nameless = detailPage([], []);
    const { fetcher } = site((id) => (id === "SI00000001" ? { status: 200, text: nameless } : ok524), [list]);
    const loadStored = vi.fn(async (ids: string[]) => ids.map(storedRow));
    const out = await fetchWork24All({ fetcher, delayMs: 0, minPrograms: 1, loadStored });
    expect(loadStored.mock.calls).toEqual([[["SI00000001"]]]);
    expect(out.map((a) => a.title)).toEqual(["나", "다", "저장된 제도"]);
  });

  it("본문 구역이 하나도 없으면 실패로 세고 되살린다 — 빈 글이 저장분을 덮지 않게", async () => {
    muteWarn();
    const hollow = detailPage([head("C1", "지원대상")], [{ systCnntId: "C1", 새칸: "글" }]);
    const { fetcher } = site((id) => (id === IDS[1] ? { status: 200, text: hollow } : ok524));
    const loadStored = vi.fn(async (ids: string[]) => ids.map(storedRow));
    const out = await fetchWork24All({ fetcher, delayMs: 0, loadStored });
    expect(loadStored.mock.calls).toEqual([[[IDS[1]]]]);
    expect(out.at(-1)).toEqual(storedRow(IDS[1]));
  });

  it("읽는 사이 순서가 밀려 같은 카드가 겹치면(다른 카드가 빠지면) 던진다", async () => {
    const shifted = LIST_PAGES.map((html, i) => (i === 1 ? LIST_PAGES[0] : html));
    const { fetcher } = site(undefined, shifted);
    await expect(fetchWork24All({ fetcher, delayMs: 0 })).rejects.toThrow("135장 중 111장만 읽음");
  });

  it("상세 실패가 연속 10번이면 즉시 던진다", async () => {
    const { fetcher, calls } = site(() => ({ status: 500, text: "" }));
    await expect(fetchWork24All({ fetcher, delayMs: 0 })).rejects.toThrow("연속 10건");
    expect(calls).toHaveLength(6 + 10);
  });

  it("없는 번호가 끼면 연속 실패 수를 다시 센다", async () => {
    muteWarn();
    const { fetcher } = site(
      byIndex((i) => {
        if (i === 9) return { status: 302, text: "" };
        return i < 19 ? { status: 500, text: "" } : undefined;
      }),
    );
    const out = await fetchWork24All({ fetcher, delayMs: 0 });
    expect(out.map((a) => a.sourceId)).toEqual(IDS.slice(19));
  });

  it("실패+없는 번호가 절반 이상이면 던진다", async () => {
    const { fetcher } = site(
      byIndex((i) => {
        if (i % 4 === 0) return { status: 500, text: "" };
        return i % 4 === 2 ? { status: 302, text: "" } : undefined;
      }),
    );
    const loadStored = vi.fn(async (ids: string[]) => ids.map(storedRow));
    await expect(fetchWork24All({ fetcher, delayMs: 0, loadStored })).rejects.toThrow(
      "읽기 실패 20개·없는 번호 20개",
    );
    expect(loadStored).toHaveBeenCalledTimes(0);
  });

  it("loadStored 가 던지면 그대로 던진다", async () => {
    muteWarn();
    const { fetcher } = site(byIndex((i) => (i === 0 ? { status: 500, text: "" } : undefined)));
    await expect(
      fetchWork24All({
        fetcher,
        delayMs: 0,
        loadStored: async () => {
          throw new Error("저장소 조회 실패");
        },
      }),
    ).rejects.toThrow("저장소 조회 실패");
  });

  it("실제 요청은 넘김(302)을 따라가지 않는다", async () => {
    const redirects: (string | undefined)[] = [];
    vi.stubGlobal("fetch", async (...args: [string, RequestInit?]) => {
      redirects.push(args[1]?.redirect);
      return new Response(BLOCKED.text);
    });
    await expect(fetchWork24All({ delayMs: 0 })).rejects.toThrow("차단 감지");
    expect(redirects).toEqual(["manual"]);
  });
});
