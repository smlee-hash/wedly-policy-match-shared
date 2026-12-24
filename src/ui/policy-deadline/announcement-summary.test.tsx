// 정책별 고객사 정책 줄의 칸과 머리줄, 그리고 요약 한 문장이 놓이는 자리.
// NO.1061 에서 줄의 「핵심 내용」 칸은 없어졌다 — 요약은 펼친 「정책 내용」에서 지원 내용을 읽지 못했을 때만 보인다.
// 요약 글은 서버가 정책 묶음의 summary 로 내려 준다(읽기 계산은 serve/policy-deadline/read.test.ts).
import { Checkbox, Toast } from "@wedly/ui-shared/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PolicyBrief } from "../../serve/policy-deadline/brief-types";
import CustomSelect from "../CustomSelect";
import AnnouncementBoard from "./AnnouncementBoard";
import { DeadlineToast } from "./DeadlineBits";
import { DEADLINE_ENDPOINTS } from "./endpoints";
import { LISTCARD_COPY } from "./guide-copy";
import { buttonsWith, byTag, findAll, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "./test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./test-kit")).hooks,
}));

const OPAQUE = [Checkbox, Toast, CustomSelect, DeadlineToast];
const fetchMock = vi.fn();
const never = () => new Promise<Response>(() => {});
let mounted: ReturnType<typeof mountTree> | null = null;

const SUMMARY = "운전자금 최대 5억 원을 연 2% 대 금리로 빌려 줍니다";
const MD_GRID = "md:grid-cols-[92px_minmax(0,1fr)_176px_124px_20px]";

const bucketOf = (bucketKey: string, title: string, summary: string, applyEnd: string | null = "2026-11-20") => ({
  bucketKey, repAnnouncementId: bucketKey, title, agency: "기관", category: "정책자금", url: "",
  applyEnd, dDay: applyEnd ? 4 : null, fit: 1, unverified: 0, summary,
  tiers: { high: 1, mid: 0, low: 0 }, unstructured: 0, bestTier: "high",
});
const datedList = {
  lastRun: null, companyCount: 3, bucketCount: 3, categories: ["정책자금"],
  dated: [bucketOf("b1", "요약 있는 공고", SUMMARY), bucketOf("b2", "요약 전 공고", "")],
  always: [bucketOf("b3", "상시 공고", "", null)],
};
const alwaysOnlyList = { ...datedList, bucketCount: 1, dated: [], always: [bucketOf("b3", "상시 공고", "", null)] };
const briefOf = (over: Partial<PolicyBrief> = {}): PolicyBrief => ({
  bucketKey: "b1", title: "요약 있는 공고", agency: "기관", category: "정책자금", url: "", applyEnd: "2026-11-20", dDay: 4,
  applyPeriod: "", benefit: "", amount: "", purpose: "", target: "", scaleItems: [], conditions: [], humanCheck: [], applyMethod: "", contact: "",
  receiptUrl: "", attachments: [], docs: [], docsFrom: "announcement", supportType: "", docsDue: "2026-11-13", burden: "", ...over,
});

const root = (): HostNode => {
  if (!mounted) throw new Error("먼저 화면을 그려야 합니다.");
  return mounted.tree;
};
const rowButton = (title: string) => {
  const button = buttonsWith(root(), new RegExp(title))[0];
  if (!button) throw new Error(`「${title}」 줄이 없습니다.`);
  return button;
};
const classOf = (node: HostNode | undefined) => String(node?.props.className ?? "");
/** aria-hidden 머리줄 — 「▶」 같은 장식 칸이 아니라 머리 글자가 든 것만. */
const headerRows = () => findAll(root(), (n) => n.props["aria-hidden"] === true && textOf(n).includes(LISTCARD_COPY.tabs.who));
/** 펼친 자리의 셋 가운데 「정책 내용」. */
const whatTab = () => byTag(root(), "button").find((b) => "aria-pressed" in b.props && textOf(b).trim().startsWith(LISTCARD_COPY.tabs.what));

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

async function draw(list: unknown, brief: PolicyBrief | null = null) {
  fetchMock.mockImplementation((input: string) => {
    const view = new URL(String(input), "http://localhost").searchParams.get("view");
    if (view === "list") return Promise.resolve(jsonResponse({ success: true, data: list }));
    if (view === "brief" && brief) return Promise.resolve(jsonResponse({ success: true, data: { brief, companies: [], company: null, plan: null } }));
    return never();
  });
  mounted = mountTree(<AnnouncementBoard scope="all" defaultDays={14} endpoints={DEADLINE_ENDPOINTS} />, { opaque: OPAQUE });
  await mounted.settle();
}
/** 정책 줄을 펼치고 「정책 내용」을 고른다. */
async function openWhat(title: string) {
  await mounted?.click(rowButton(title));
  await mounted?.click(whatTab());
}

describe("정책별 고객사 — 정책 요약 한 문장", () => {
  it("정책 줄에는 요약을 적지 않는다", async () => {
    await draw(datedList);
    expect(textOf(root())).not.toContain(SUMMARY);
    expect(textOf(root())).not.toContain("아직 요약 전");
  });

  it("지원 내용을 읽지 못한 정책은 「정책 내용」에 요약 한 문장이 보인다", async () => {
    await draw(datedList, briefOf());
    await openWhat("요약 있는 공고");
    const shown = findAll(root(), (n) => n.tag === "p" && textOf(n) === SUMMARY);
    expect(shown).toHaveLength(1);
    expect(classOf(shown[0])).toContain("text-wedly-sub text-wedly-t1");
  });

  it("지원 내용·목적을 읽은 정책은 요약을 겹쳐 보이지 않는다", async () => {
    await draw(datedList, briefOf({ benefit: "설비 비용 지원" }));
    await openWhat("요약 있는 공고");
    expect(textOf(root())).toContain("설비 비용 지원");
    expect(textOf(root())).not.toContain(SUMMARY);
    mounted?.unmount();
    await draw(datedList, briefOf({ purpose: "설비를 늘리는 기업 돕기" }));
    await openWhat("요약 있는 공고");
    expect(textOf(root())).toContain("설비를 늘리는 기업 돕기");
    expect(textOf(root())).not.toContain(SUMMARY);
  });

  it("요약이 빈 글이면 「정책 내용」에 빈 문단을 만들지 않는다", async () => {
    await draw(datedList, briefOf({ bucketKey: "b2", title: "요약 전 공고" }));
    await openWhat("요약 전 공고");
    expect(whatTab()?.props["aria-pressed"]).toBe(true);
    expect(findAll(root(), (n) => n.tag === "p" && textOf(n).trim() === "")).toHaveLength(0);
  });
});

describe("정책별 고객사 — 정책 줄 칸", () => {
  it("마감·정책·종류·연락할 고객사·펼침 다섯 칸 — 좁은 화면은 가운데 셋이 아랫줄, 넓은 화면은 한 칸씩", async () => {
    await draw(datedList);
    const row = rowButton("요약 있는 공고");
    expect(classOf(row)).toContain(MD_GRID);
    expect(classOf(row)).toContain("grid-cols-[minmax(0,1fr)_20px]");
    const kids = row.kids.filter((k): k is HostNode => typeof k !== "string");
    expect(kids).toHaveLength(5);
    expect(textOf(kids[1])).toContain("요약 있는 공고");
    expect(textOf(kids[2])).toContain("정책자금");
    expect(textOf(kids[3])).toContain(`${LISTCARD_COPY.tabs.who} 1곳`);
    for (const cell of [kids[1], kids[2], kids[3]]) {
      expect(classOf(cell)).toContain("col-span-2");
      expect(classOf(cell)).toContain("md:col-span-1");
    }
  });
});

describe("정책별 고객사 — 목록 머리줄", () => {
  it("공고가 있으면 넓은 화면에서만 보이는 머리줄 하나가 「마감」「정책」「종류」「연락할 고객사」를 보인다", async () => {
    await draw(datedList);
    const headers = headerRows();
    expect(headers).toHaveLength(1);
    const [head] = headers;
    expect(head.kids.filter((k): k is HostNode => typeof k !== "string").map((k) => textOf(k))).toEqual(["마감", "정책", "종류", LISTCARD_COPY.tabs.who, ""]);
    expect(classOf(head)).toContain("hidden");
    expect(classOf(head)).toContain("md:grid");
    expect(classOf(head)).toContain(MD_GRID);
    // 줄 단추와 같은 왼쪽 여백 + 원문 단추 자리만큼의 오른쪽 여백 — 머리 글자가 칸에서 어긋나지 않는다.
    expect(classOf(head)).toContain("px-4");
    expect(classOf(head)).toContain("md:pr-20");
    expect(classOf(rowButton("요약 있는 공고"))).toContain("px-4");
  });

  it("머리줄은 공고 줄들 앞에 하나, 「상시 모집」 열기 단추 줄에는 다시 넣지 않는다", async () => {
    await draw(datedList);
    const toggle = buttonsWith(root(), /마감일이 없는 상시 모집/)[0];
    await mounted?.click(toggle);
    expect(textOf(root())).toContain("상시 공고");
    expect(headerRows()).toHaveLength(1);
  });

  it("보이는 공고 줄이 없으면(상시만, 접힘) 머리줄도 없고, 상시를 열면 하나 나온다", async () => {
    await draw(alwaysOnlyList);
    expect(headerRows()).toHaveLength(0);
    await mounted?.click(buttonsWith(root(), /마감일이 없는 상시 모집/)[0]);
    expect(headerRows()).toHaveLength(1);
  });

  it("계약 고객사 수·모집 중 정책 수에 쉼표가 들면 아이폰에서 숫자 가운데가 끊기지 않게 keep-number 로 묶는다", async () => {
    await draw({ ...datedList, companyCount: 1234, bucketCount: 2680 });
    // 마지막 대조 줄은 「필터 더 보기」 안에 있다.
    await mounted?.click(buttonsWith(root(), new RegExp(LISTCARD_COPY.more))[0]);
    const kept = findAll(root(), (n) => n.tag === "span" && classOf(n) === "keep-number").map((n) => textOf(n));
    expect(kept).toEqual(["1,234곳", "2,680건"]);
    expect(textOf(root())).toContain("계약 고객사 1,234곳 × 모집 중 정책 2,680건");
  });
});
