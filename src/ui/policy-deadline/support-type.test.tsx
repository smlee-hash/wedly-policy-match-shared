// NO.1061 무상지원금 지원 형태 — 배지·하위 거르기·순서·업체 대표 공고·펼친 표 열·엑셀.
import { Checkbox, Toast } from "@wedly/ui-shared/ui";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CustomSelect from "../CustomSelect";
import { SUPPORT_TYPES, SUPPORT_TYPE_LABEL, type SupportType } from "../../engine/support-type";
import type {
  AnnouncementListRow,
  CompanyAnnouncementRow,
  ContactBest,
  ContactCompanyRow,
  ContactKind,
  ExportRow,
} from "../../serve/policy-deadline/types";
import AnnouncementBoard from "./AnnouncementBoard";
import ContactsBoard from "./ContactsBoard";
import { DeadlineToast, SupportBadge } from "./DeadlineBits";
import { CompanyAnnouncementsPanel, ContactAnnouncementTable } from "./DeadlineTables";
import {
  EXPORT_HEADERS,
  announcementsBySupport,
  companyLinesBySupport,
  contactPartsBySupport,
  contactRowsFor,
  exportBody,
  filterAnnouncements,
  rebuildContactRow,
} from "./deadline-view";
import { DEADLINE_ENDPOINTS } from "./endpoints";
import { LISTCARD_COPY } from "./guide-copy";
import * as screen from "./index";
import { partitionContactRows } from "./tier-view";
import { buttonsWith, byTag, cellOf, find, findAll, headsOf, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "./test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./test-kit")).hooks,
}));

const OPAQUE = [Checkbox, Toast, CustomSelect, DeadlineToast, ChevronLeft, ChevronRight, Download];
const fetchMock = vi.fn();
let mounted: ReturnType<typeof mountTree> | null = null;

const root = (): HostNode => {
  if (!mounted) throw new Error("먼저 화면을 그려야 합니다.");
  return mounted.tree;
};
const flat = (node: HostNode | string | ReadonlyArray<HostNode | string>) => textOf(node).replace(/\s+/g, " ").trim();
const groupOf = (label: string) => find(root(), (n) => n.props.role === "group" && n.props["aria-label"] === label);
const supportButtons = () => byTag(groupOf("지원 형태") ?? root(), "button");
const LABELS = SUPPORT_TYPES.map((t) => SUPPORT_TYPE_LABEL[t]);
const hasSupportLabel = (node: HostNode | undefined) => LABELS.some((label) => flat(node ?? []).includes(label));
/** 「필터 더 보기」를 펴서 접어 둔 거르기(맞을 확률·다른 분야)를 꺼낸다. */
const openMore = async () => mounted?.click(byTag(root(), "button").find((b) => flat(b).startsWith(LISTCARD_COPY.more)));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  stubBrowser();
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

const listRow = (bucketKey: string, category: string, supportType: SupportType | null): AnnouncementListRow => ({
  bucketKey, repAnnouncementId: `a-${bucketKey}`, title: `공고 ${bucketKey}`, agency: "기관", category, url: "", applyEnd: "2026-11-20", dDay: 6,
  amountText: "", supportType, summary: "", fit: 1, unverified: 0, tiers: { high: 1, mid: 0, low: 0 }, unstructured: 0, bestTier: "high",
});
const LIST = [
  listRow("shared", "무상지원금", "cashShared"),
  listRow("fund", "정책자금", null),
  listRow("noncash", "무상지원금", "nonCash"),
  listRow("free", "무상지원금", "cashFree"),
  listRow("unknown", "무상지원금", "unknown"),
];

const bestOf = (bucketKey: string, over: Partial<ContactBest> = {}): ContactBest => ({
  bucketKey, title: `공고 ${bucketKey}`, category: "무상지원금", url: "", applyEnd: "2026-11-20", dDay: 6, amountMaxWon: null, supportType: "cashShared",
  tier: "high", tierScore: 80, tierReason: "", checkItems: [], checkCount: 0, nextAction: "연락", unstructured: false, ...over,
});
const HIGH_SHARED = bestOf("high-shared");
const MID_FREE = bestOf("mid-free", { tier: "mid", supportType: "cashFree" });
const HIGH_UNKNOWN = bestOf("high-unknown", { supportType: "unknown", tierScore: 100 });
const HIGH_FUND = bestOf("high-fund", { category: "정책자금", supportType: null, tierScore: 90 });

const company = (companyName: string, nearestDDay: number, kinds: ContactKind[]): ContactCompanyRow => ({
  customerKey: `b:${companyName}`, companyName, consultant: "김컨설", consultantNames: ["김컨설"], statusText: "",
  nearestApplyEnd: "2026-11-20", nearestDDay, kinds: kinds.map((k) => ({ ...k, nearestDDay })), announcementCount: 1, progressCount: 0, bestTier: kinds[0].best.tier,
  tiers: { high: 1, mid: 0, low: 0, unstructured: 0 }, best: kinds[0].best,
});
const kindOf = (best: ContactBest, supportPicks?: ContactBest[]): ContactKind => ({
  category: best.category, count: supportPicks?.length ?? 1, nearestDDay: best.dDay, best, ...(supportPicks ? { supportPicks } : {}),
});
const GANA = company("가나상사", 4, [kindOf(HIGH_SHARED, [HIGH_SHARED, MID_FREE])]);
const DARA = company("다라상사", 3, [kindOf(HIGH_FUND)]);
const MABA = company("마바상사", 2, [kindOf(HIGH_UNKNOWN)]);
const NAMES = ["가나상사", "다라상사", "마바상사"];

const line = (bucketKey: string, category: string, supportType: SupportType | null, over: Partial<CompanyAnnouncementRow> = {}): CompanyAnnouncementRow => ({
  bucketKey, repAnnouncementId: `a-${bucketKey}`, title: `공고 ${bucketKey}`, agency: "기관", category, url: `https://example.invalid/${bucketKey}`,
  applyEnd: "2026-11-20", dDay: 6, supportType, verdict: "fit", fitLabels: [], toCheck: [], gaps: [], progress: null,
  amountMaxWon: null, dismissed: null, tier: "high", tierScore: 100, tierReason: "", checkItems: [], checkCount: 0, nextAction: "연락",
  unstructured: false, ...over,
});

describe("SupportBadge", () => {
  const badge = (type: SupportType | null) => {
    mounted = mountTree(<SupportBadge type={type} />);
    const span = byTag(root(), "span")[0];
    return span ? { text: flat(span), cls: String(span.props.className) } : null;
  };

  it("무상지원금이 아니면(null) 아무것도 그리지 않는다", () => {
    expect(badge(null)).toBeNull();
  });

  it("「자부담 없는 현금 지원」만 연한 초록 바탕의 강조 모양이고 나머지 셋은 서로 다른 흰 딱지다", () => {
    const drawn = SUPPORT_TYPES.map((t) => {
      const got = badge(t);
      const dot = byTag(root(), "span")[1];
      mounted?.unmount();
      return { ...got!, dot: String(dot?.props.className ?? "") };
    });
    expect(drawn.map((d) => d.text)).toEqual(LABELS);
    expect(drawn[0].cls).toContain("bg-wedly-bg-green");
    for (const d of drawn.slice(1)) {
      expect(d.cls).toContain("bg-white");
      expect(d.cls).not.toContain("bg-wedly-bg-green");
    }
    expect(new Set(drawn.slice(1).map((d) => d.dot)).size).toBe(3);
  });

  it("폴더 입구에서도 가져갈 수 있다", () => {
    expect(typeof screen.SupportBadge).toBe("function");
    expect(typeof screen.SupportFilter).toBe("function");
  });
});

describe("공고 줄 거르기·순서", () => {
  const keys = (rows: AnnouncementListRow[]) => rows.map((r) => r.bucketKey);
  const base = { fitOnly: false, hideEmpty: true };

  it("지원 형태를 고르면 그 형태만 남는다", () => {
    for (const [type, key] of [["cashFree", "free"], ["cashShared", "shared"], ["unknown", "unknown"], ["nonCash", "noncash"]] as const) {
      expect(keys(filterAnnouncements(LIST, { ...base, category: "무상지원금", support: type }))).toEqual([key]);
    }
  });

  it("맞을 확률 순은 무상지원금 자리 안에서만 형태 순, 마감 순은 무상지원금만 볼 때만", () => {
    const grants = LIST.filter((r) => r.category === "무상지원금");
    expect(keys(announcementsBySupport(LIST, "", "tier"))).toEqual(["free", "fund", "shared", "unknown", "noncash"]);
    expect(keys(announcementsBySupport(LIST, "", "deadline"))).toEqual(["shared", "fund", "noncash", "free", "unknown"]);
    expect(keys(announcementsBySupport(grants, "무상지원금", "deadline"))).toEqual(["free", "shared", "unknown", "noncash"]);
  });

  it("맞을 확률 순에서 원문 확인만 있는 공고는 형태가 좋아도 뒤에 남는다", () => {
    const rows = [listRow("a", "무상지원금", "nonCash"), { ...listRow("b", "무상지원금", "cashFree"), bestTier: null }];
    expect(keys(announcementsBySupport(rows, "", "tier"))).toEqual(["a", "b"]);
  });
});

describe("정책별 고객사 화면", () => {
  const idsOf = () => findAll(root(), (n) => String(n.props.id ?? "").startsWith("pdl-")).map((n) => String(n.props.id).slice(4));
  const rowOf = (key: string) => find(root(), (n) => n.props.id === `pdl-${key}`);
  /** 첫 줄의 「분야」 단추 — 글자 뒤의 줄 수는 빼고 고른다. */
  const select = async (category: string) =>
    mounted?.click(byTag(groupOf("분야") ?? root(), "button").find((b) => flat(b).replace(/ [\d,]+$/, "") === (category || "전체")));
  const pressed = () => supportButtons().filter((b) => b.props["aria-pressed"] === true).map((b) => flat(b));
  const press = async (label: string) => mounted?.click(supportButtons().find((b) => flat(b) === label));

  async function draw(saveSheet = vi.fn(), dated = LIST, categories = ["무상지원금", "정책자금"]) {
    fetchMock.mockImplementation((input: string) => {
      const url = String(input);
      const data = url.includes("view=export")
        ? { rows: [], total: 0, truncated: false }
        : { lastRun: null, companyCount: 1, bucketCount: LIST.length, categories, dated, always: [] };
      return Promise.resolve(jsonResponse({ success: true, data }));
    });
    mounted = mountTree(
      <AnnouncementBoard scope="all" defaultDays={14} endpoints={{ ...DEADLINE_ENDPOINTS, export: "/api/x" }} features={{ saveSheet }} />,
      { opaque: OPAQUE },
    );
    await mounted.settle();
  }

  it("배지는 무상지원금 줄에만 있다", async () => {
    await draw();
    expect(flat(rowOf("free") ?? [])).toContain("자부담 없는 현금 지원");
    expect(flat(rowOf("noncash") ?? [])).toContain("입주·교육 등 (현금 외)");
    expect(hasSupportLabel(rowOf("fund"))).toBe(false);
  });

  it("하위 거르기는 무상지원금일 때만 보이고, 분야를 바꾸면 「전체」로 돌아간다", async () => {
    await draw();
    expect(groupOf("지원 형태")).toBeUndefined();
    await select("무상지원금");
    expect(supportButtons().map((b) => flat(b))).toEqual(["전체", ...LABELS]);
    expect(pressed()).toEqual(["전체"]);
    await press("자부담 있는 현금 지원");
    expect(idsOf()).toEqual(["shared"]);
    await select("정책자금");
    expect(groupOf("지원 형태")).toBeUndefined();
    expect(idsOf()).toEqual(["fund"]);
    await select("무상지원금");
    expect(pressed()).toEqual(["전체"]);
    expect(idsOf()).toEqual(["free", "shared", "unknown", "noncash"]);
  });

  it("고르지 않은 단계라 숨는 무상지원금은 보이는 무상지원금의 자리를 빼앗지 않는다", async () => {
    const only = (tier: "high" | "mid" | "low") => ({ bestTier: tier, tiers: { high: 0, mid: 0, low: 0, [tier]: 1 } });
    await draw(vi.fn(), [
      { ...listRow("high-shared", "무상지원금", "cashShared"), ...only("high") },
      { ...listRow("mid-fund", "정책자금", null), ...only("mid") },
      { ...listRow("low-free", "무상지원금", "cashFree"), ...only("low") },
    ]);
    expect(idsOf()).toEqual(["high-shared", "mid-fund"]);
    await openMore();
    await mounted?.click(byTag(groupOf("맞을 확률") ?? root(), "button").find((b) => flat(b).includes("낮음")));
    expect(idsOf()).toEqual(["low-free", "mid-fund", "high-shared"]);
  });

  it("「다른 분야」 고르기로 분야를 바꿔도 고른 형태가 풀린다", async () => {
    await draw(vi.fn(), LIST, ["무상지원금", "정책자금", "인증"]);
    await select("무상지원금");
    await press("지원 방식 확인 필요");
    expect(idsOf()).toEqual(["unknown"]);
    await openMore();
    const other = find(root(), (n) => n.tag === "CustomSelect" && n.props["aria-label"] === "다른 분야");
    expect((other?.props.options as { value: string }[]).map((o) => o.value)).toEqual(["", "인증"]);
    await mounted?.act(() => (other?.props.onChange as (v: string) => void)("인증"));
    expect(idsOf()).toEqual([]);
    await select("");
    expect(idsOf()).toHaveLength(LIST.length);
  });

  it("엑셀에는 고른 형태만 support 로 싣고 전체면 싣지 않는다", async () => {
    await draw();
    const download = async () => mounted?.click(buttonsWith(root(), /엑셀 내려받기/)[0]);
    const lastParams = () => new URL(String(fetchMock.mock.calls.at(-1)?.[0]), "http://localhost").searchParams;
    await select("무상지원금");
    await download();
    expect([lastParams().get("category"), lastParams().has("support")]).toEqual(["무상지원금", false]);
    await press("자부담 없는 현금 지원");
    await download();
    expect(lastParams().get("support")).toBe("cashFree");
  });
});

describe("연락 예정 업체의 대표 공고", () => {
  const rows = () => contactRowsFor([MABA, DARA, GANA], "", "tier");
  const shown = (tiers: ("high" | "mid" | "low")[]) =>
    contactPartsBySupport(partitionContactRows(rows(), tiers), tiers, "", "tier").main.map((r) => [r.row.companyName, r.best.bucketKey]);

  it("고른 단계 안에서만 지원 형태가 더 좋은 줄로 바뀌고, 맞을 확률 순이면 무상지원금 자리끼리 앉는다", () => {
    expect(shown(["high", "mid"])).toEqual([["가나상사", "mid-free"], ["다라상사", "high-fund"], ["마바상사", "high-unknown"]]);
    expect(shown(["high"])).toEqual([["가나상사", "high-shared"], ["다라상사", "high-fund"], ["마바상사", "high-unknown"]]);
  });

  it("「높음」과 「낮음」만 골라도 그 안에서 지원 형태가 가장 좋은 줄이 대표다 — 형태가 같으면 높은 단계", () => {
    const picks = [
      bestOf("high-non", { supportType: "nonCash" }),
      bestOf("mid-free", { supportType: "cashFree", tier: "mid" }),
      bestOf("low-shared", { supportType: "cashShared", tier: "low" }),
    ];
    const listed = contactRowsFor([company("사아상사", 5, [kindOf(picks[0], picks)])], "", "tier");
    const best = (tiers: ("high" | "mid" | "low")[]) => contactPartsBySupport(partitionContactRows(listed, tiers), tiers, "", "tier").main[0].best.bucketKey;
    expect([best(["high"]), best(["high", "low"]), best(["high", "mid", "low"])]).toEqual(["high-non", "low-shared", "mid-free"]);
  });

  it("대표가 바뀐 뒤에도 같은 지원 형태 안에서는 지금 보이는 대표의 맞을 확률 순이다", () => {
    // 가나상사는 바꾸기 전 대표(높음)로 먼저 왔지만, 보이는 대표는 「보통」이라 「높음」 대표인 사아상사 뒤에 앉는다.
    const SAA = company("사아상사", 5, [kindOf(bestOf("high-free", { supportType: "cashFree", checkCount: 1 }))]);
    const listed = contactRowsFor([GANA, SAA], "", "tier");
    expect(listed.map((r) => r.row.companyName)).toEqual(["가나상사", "사아상사"]);
    const main = contactPartsBySupport(partitionContactRows(listed, ["high", "mid"]), ["high", "mid"], "", "tier").main;
    expect(main.map((r) => [r.row.companyName, r.best.bucketKey, r.best.tier])).toEqual([["사아상사", "high-free", "high"], ["가나상사", "mid-free", "mid"]]);
  });

  it("마감 순은 여러 분야를 함께 볼 때 업체 자리를 바꾸지 않고, 무상지원금만 볼 때만 지원 형태로 앉힌다", () => {
    const names = (kind: string) => {
      const listed = contactRowsFor([MABA, DARA, GANA], kind, "deadline");
      return contactPartsBySupport(partitionContactRows(listed, ["high", "mid"]), ["high", "mid"], kind, "deadline").main.map((r) => r.row.companyName);
    };
    expect(names("")).toEqual(["마바상사", "다라상사", "가나상사"]);
    expect(names("무상지원금")).toEqual(["가나상사", "마바상사"]);
    expect(names("정책자금")).toEqual(["다라상사"]);
  });

  it("무상지원금만 마감 순으로 볼 때 같은 지원 형태 안에서는 마감 순이 그대로다 — 맞을 확률로 다시 줄 세우지 않는다", () => {
    const near = company("가까운상사", 2, [kindOf(bestOf("near", { supportType: "cashFree", tier: "low" }))]);
    const far = company("먼상사", 9, [kindOf(bestOf("far", { supportType: "cashFree", tier: "high" }))]);
    const listed = contactRowsFor([near, far], "무상지원금", "deadline");
    const main = contactPartsBySupport(partitionContactRows(listed, ["high", "low"]), ["high", "low"], "무상지원금", "deadline").main;
    expect(main.map((r) => r.row.companyName)).toEqual(["가까운상사", "먼상사"]);
  });

  it("다시 센 업체 줄도 같은 supportPicks 를 만든다 — 해당 없음 처리 뒤에도 같은 대표", () => {
    const announcements = [
      line("high-shared", "무상지원금", "cashShared"),
      line("mid-free", "무상지원금", "cashFree", { tier: "mid" }),
      line("fund", "정책자금", null, { tier: "low" }),
    ];
    const rebuilt = rebuildContactRow(GANA, announcements)!;
    const grant = rebuilt.kinds.find((k) => k.category === "무상지원금")!;
    expect([rebuilt.best.bucketKey, rebuilt.best.supportType]).toEqual(["high-shared", "cashShared"]);
    expect(grant.supportPicks?.map((p) => [p.bucketKey, p.supportType])).toEqual([["high-shared", "cashShared"], ["mid-free", "cashFree"]]);
    expect(rebuilt.kinds.find((k) => k.category === "정책자금")).not.toHaveProperty("supportPicks");
    const dismissed = rebuildContactRow(GANA, [announcements[0], { ...announcements[1], dismissed: { reason: "이미 신청함", byName: "김", at: "" } }])!;
    expect(dismissed.kinds[0]).not.toHaveProperty("supportPicks");
  });

  it("목록 — 배지와 대표가 단계 단추를 따르고 단추 숫자는 그대로다", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ success: true, data: { companies: [MABA, DARA, GANA] } })));
    mounted = mountTree(<ContactsBoard scope="all" endpoints={DEADLINE_ENDPOINTS} />, { opaque: OPAQUE });
    await mounted.settle();
    const card = () => findAll(root(), (n) => "aria-busy" in n.props)[0];
    const order = () => NAMES.filter((n) => flat(card()).includes(n)).sort((a, b) => flat(card()).indexOf(a) - flat(card()).indexOf(b));
    const companyRow = (name: string) => byTag(root(), "button").find((b) => "aria-expanded" in b.props && flat(b).includes(name));
    const tierTexts = () => byTag(groupOf("맞을 확률") ?? root(), "button").map((b) => flat(b));
    await openMore();
    const before = tierTexts();
    expect(before).toHaveLength(3);
    expect(order()).toEqual(["가나상사", "다라상사", "마바상사"]);
    expect(flat(companyRow("가나상사") ?? [])).toContain("공고 mid-free");
    expect(flat(companyRow("가나상사") ?? [])).toContain("자부담 없는 현금 지원");
    expect(hasSupportLabel(companyRow("다라상사"))).toBe(false);
    await mounted.click(byTag(groupOf("맞을 확률") ?? root(), "button").find((b) => flat(b).includes("보통")));
    expect(flat(companyRow("가나상사") ?? [])).toContain("공고 high-shared");
    expect(flat(companyRow("가나상사") ?? [])).toContain("자부담 있는 현금 지원");
    expect(order()).toEqual(["가나상사", "다라상사", "마바상사"]);
    expect(tierTexts()).toEqual(before);
  });
});

describe("업체를 펼친 공고 표", () => {
  const LINES = [
    line("shared", "무상지원금", "cashShared", { applyEnd: "2026-11-15" }),
    line("fund", "정책자금", null, { applyEnd: "2026-11-16" }),
    line("free", "무상지원금", "cashFree", { applyEnd: "2026-11-17" }),
  ];
  const keys = (rows: CompanyAnnouncementRow[]) => rows.map((r) => r.bucketKey);
  // 링크 뒤의 「원문」 표시는 뺀다.
  const titles = () => byTag(byTag(byTag(root(), "table")[0], "tbody")[0], "a").map((a) => flat(a).replace(/원문$/, ""));

  it("지원 형태는 정책 칸의 제목 아래에 보이고, 무상지원금이 아니면 지원 형태 대신 분야 이름을 보인다", () => {
    mounted = mountTree(<ContactAnnouncementTable rows={LINES} customerKey="cA" busyKey="" onProgress={() => {}} />);
    const table = byTag(root(), "table")[0];
    expect(headsOf(table).slice(0, 2)).toEqual(["정책", "마감"]);
    expect(flat(cellOf(table, "공고 free", "정책") ?? [])).toContain("자부담 없는 현금 지원");
    expect(flat(cellOf(table, "공고 shared", "정책") ?? [])).toContain("자부담 있는 현금 지원");
    expect(flat(cellOf(table, "공고 fund", "정책") ?? [])).toContain("정책자금");
    expect(hasSupportLabel(cellOf(table, "공고 fund", "정책") ?? undefined)).toBe(false);
  });

  it("순서 — 종류가 무상지원금이면 마감 순에서도, 그 밖에는 맞을 확률 순에서만 형태 순", () => {
    expect(keys(companyLinesBySupport(LINES, "", "tier"))).toEqual(["free", "fund", "shared"]);
    expect(keys(companyLinesBySupport(LINES, "", "deadline"))).toEqual(["shared", "fund", "free"]);
    expect(keys(companyLinesBySupport([LINES[0], LINES[2]], "무상지원금", "deadline"))).toEqual(["free", "shared"]);
  });

  it("펼친 안쪽이 그 순서로 그린다", () => {
    mounted = mountTree(
      <CompanyAnnouncementsPanel
        state={{ status: "ok", rows: LINES, dismissed: [] }}
        kind="무상지원금"
        sort="deadline"
        customerKey="cA"
        busyKey=""
        tiers={["high"]}
        onProgress={() => {}}
        onRetry={() => {}}
      />,
    );
    expect(titles()).toEqual(["공고 free", "공고 shared"]);
  });
});

describe("엑셀", () => {
  it("「분야」 바로 다음 「지원 형태」 열에 화면 이름표를 적고 무상지원금이 아니면 빈 칸", () => {
    const at = EXPORT_HEADERS.indexOf("지원 형태");
    expect(at).toBe(EXPORT_HEADERS.indexOf("분야") + 1);
    const row: ExportRow = {
      applyEnd: null, dDay: null, title: "공고", agency: "기관", category: "무상지원금", supportType: "cashFree", url: "", companyName: "가나",
      consultant: "", statusText: "", verdict: "fit", fitLabels: [], toCheck: [], gaps: [], inProgress: false,
      tier: "high", tierReason: "", nextAction: "", unstructured: false, dismissedReason: "",
    };
    const body = exportBody([...SUPPORT_TYPES.map((supportType) => ({ ...row, supportType })), { ...row, category: "정책자금", supportType: null }]);
    expect(body.map((cells) => cells[at])).toEqual([...LABELS, ""]);
    for (const cells of body) expect(cells).toHaveLength(EXPORT_HEADERS.length);
  });
});
