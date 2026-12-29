// 「고객이 준비할 것 / 컨설턴트가 준비할 것」 두 칸(NO.1061) — 나눔·계획 상태·복사·표시 저장·만들기·다시 읽기.
// 서버는 작은 흉내(fetch)다. 화면 글자는 guide-copy 를 불러 비교한다(글을 갈아 끼워도 안 깨지게).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionPlanView, ActionTodoView } from "../../engine/action-plan";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { TrackedDoc } from "../../serve/policy-deadline/docs-status";
import ActionBoard from "./ActionBoard";
import { DEADLINE_ENDPOINTS, DEADLINE_GUIDE_ENDPOINT } from "./endpoints";
import { ACTION_COPY, DOCS_COPY, STEP_COPY } from "./guide-copy";
import { buttonsWith, byTag, find, findAll, jsonResponse, mountTree, stubBrowser, textOf, type HostNode } from "./test-kit";
import { useDocMarks } from "./useDocMarks";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./test-kit")).hooks,
}));

const ENDPOINTS = { ...DEADLINE_ENDPOINTS, guide: DEADLINE_GUIDE_ENDPOINT };

const doc = (docKey: string, label: string, over: Partial<TrackedDoc> = {}): TrackedDoc => ({
  docKey, label, state: "need", when: "", note: "", mark: null, counted: true, done: false, ...over,
});
const baseItems = (): TrackedDoc[] => [
  doc("reg", "사업자등록증", { state: "have", done: true, file: { name: "등록증.pdf", url: "/api/files/1" } }),
  doc("tax", "국세 완납증명서"),
  doc("quote", "설치 견적서", { mark: "ready", done: true }),
  doc("fin", "재무제표", { state: "check", note: "발급일이 오래됐습니다", file: { name: "재무.pdf", url: "/api/files/2" } }),
  doc("apply", "사업 신청서", { state: "write" }),
  doc("after", "선정 안내문", { state: "notice", counted: false }),
];
const docsOf = (items: TrackedDoc[] = baseItems(), over: Partial<BriefCompanyDocs> = {}): BriefCompanyDocs => ({
  customerKey: "cA", companyName: "가나상사", files: "ok", unknownFiles: 0, items,
  ready: { due: "2026-12-31", pace: "ok", total: 5, done: 2, left: 3 }, ...over,
});

const todo = (id: string, text: string, over: Partial<ActionTodoView> = {}): ActionTodoView => ({
  id, text, why: "", source: "interview", done: false, ...over,
});
const planOf = (state: ActionPlanView["state"], client: ActionTodoView[] = [], consultant: ActionTodoView[] = []): ActionPlanView => ({
  state, client, consultant, writtenAt: state === "ready" ? "2026-12-23T00:00:00.000Z" : null,
});
const readyPlan = () =>
  planOf(
    "ready",
    [todo("t1", "견적 업체 두 곳 알아보기", { why: "설비를 바꾸려 함" })],
    [todo("t2", "작년 선정 업체 조건 확인하기", { source: "policy" })],
  );

interface Props {
  docs: BriefCompanyDocs | null;
  plan: ActionPlanView | null;
  onCopied?: () => void;
  side?: "client" | "consultant";
  canWrite?: boolean;
}

/** 화면이 하는 것과 같은 잇기 — 저장 상태(useDocMarks)를 얹어 두 칸에 넘긴다. */
function Harness({ docs, plan, onCopied, side, canWrite }: Props) {
  const marks = useDocMarks(ENDPOINTS, canWrite);
  return (
    <ActionBoard
      endpoints={ENDPOINTS}
      customerKey="cA"
      companyName="가나상사"
      bucketKey="b1"
      policyTitle="시설 개선 지원"
      docs={docs && marks.resolve("cA", "b1", docs, 0)}
      plan={marks.planOf("cA", "b1", plan, 0)}
      marks={marks.controls("cA", "b1")}
      stamp={marks.stamp}
      onPlan={(next, since) => marks.putPlan("cA", "b1", next, since)}
      onCopied={onCopied}
      side={side}
    />
  );
}

const fetchMock = vi.fn();
let mounted: ReturnType<typeof mountTree> | null = null;
let server: { docs: BriefCompanyDocs; plan: ActionPlanView | null; make: () => Response };
let timers: { run: () => void; ms: number; off: boolean }[];
let page: { getElementById: () => null; visibilityState: "visible" | "hidden" };

beforeEach(() => {
  server = { docs: docsOf(), plan: readyPlan(), make: () => jsonResponse({ success: true, data: { bucketKey: "b1", plan: planOf("making") } }) };
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { docKeys?: string[]; mark?: "asked" | "ready" | "skip" | null; makePlan?: boolean };
      if (body.makePlan) return Promise.resolve(server.make());
      const done = body.mark === "ready" || body.mark === "skip";
      const mark = (list: ActionTodoView[]) => list.map((t) => (body.docKeys!.includes(`todo:${t.id}`) ? { ...t, done } : t));
      server.docs = { ...server.docs, items: server.docs.items.map((i) => (body.docKeys!.includes(i.docKey) ? { ...i, mark: body.mark!, done } : i)) };
      server.plan = server.plan && { ...server.plan, client: mark(server.plan.client), consultant: mark(server.plan.consultant) };
      return Promise.resolve(jsonResponse({ success: true, data: { bucketKey: "b1", docs: server.docs, plan: server.plan } }));
    }
    const brief = { brief: {}, companies: [], company: server.docs, plan: server.plan };
    return Promise.resolve(jsonResponse({ success: true, data: brief }));
  });
  vi.stubGlobal("fetch", fetchMock);
  stubBrowser();
  timers = [];
  page = { getElementById: () => null, visibilityState: "visible" };
  vi.stubGlobal("window", {
    setTimeout: (run: () => void, ms: number) => timers.push({ run, ms, off: false }),
    clearTimeout: (id: number) => {
      if (timers[id - 1]) timers[id - 1].off = true;
    },
  });
  vi.stubGlobal("document", page);
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

async function draw(props: Partial<Props> = {}) {
  mounted = mountTree(<Harness docs={server.docs} plan={server.plan} {...props} />);
  await mounted.settle();
}

const root = (): HostNode => mounted!.tree;
const column = (label: string) => find(root(), (n) => n.tag === "section" && n.props["aria-label"] === label)!;
const client = () => column(ACTION_COPY.clientColumn);
const consultant = () => column(ACTION_COPY.consultantColumn);
const head = (node: HostNode) => textOf(byTag(node, "h2")[0]);
const rowsOf = (node: HostNode) => byTag(node, "li").map((li) => textOf(find(li, (n) => n.tag === "b")!));
const rowOf = (text: string) => byTag(root(), "li").find((li) => byTag(li, "b").some((b) => textOf(b) === text))!;
const press = (row: string, label: string) => mounted!.click(buttonsWith(rowOf(row), label)[0]);
/** 맞춤 할 일은 줄 전체가 체크 칸이다. */
const box = (row: string) => find(rowOf(row), (n) => n.tag === "button" && n.props.role === "checkbox")!;
const tick = (row: string) => mounted!.click(box(row));
const button = (label: string) => buttonsWith(root(), label)[0];
const alerts = () => findAll(root(), (n) => n.props.role === "alert").map((n) => textOf(n));
const posted = () =>
  fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST").map(([, init]) => JSON.parse(String((init as RequestInit).body)) as unknown);
const reads = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method !== "POST").length;
const pending = () => timers.filter((t) => !t.off);
/** 걸려 있는 마지막 타이머를 시간이 된 것처럼 돌린다. */
const fire = async () => {
  const next = pending().at(-1)!;
  next.off = true;
  await mounted!.act(() => next.run());
};

describe("두 칸 나눔", () => {
  it("단계에서 한 칸만 열면 그 단계의 할 일을 제목으로 — 체크할 줄이 없으면 체크하라고 하지 않는다", async () => {
    await draw({ side: "consultant" });
    expect(client()).toBeUndefined();
    expect(head(consultant())).toBe(STEP_COPY.leads[3]);
    mounted!.unmount();
    server.docs = docsOf([doc("after", "선정 안내문", { state: "notice", counted: false })]);
    server.plan = null;
    await draw({ side: "consultant" });
    expect(rowsOf(consultant())).toEqual(["선정 안내문"]);
    expect(head(consultant())).toBe(STEP_COPY.lookOnly);
  });

  it("고객 칸은 받을 서류와 고객 할 일, 컨설턴트 칸은 확인·작성 서류와 컨설턴트 할 일과 공고 안내. 제목은 할 일을 그대로 적는다", async () => {
    await draw();
    expect(rowsOf(client())).toEqual(["국세 완납증명서", "설치 견적서", "견적 업체 두 곳 알아보기"]);
    // 서류 무리(공고 안내는 그 끝) 다음에 할 일 무리. 둘 다 있으면 작은 제목이 붙는다.
    expect(rowsOf(consultant())).toEqual(["재무제표", "사업 신청서", "선정 안내문", "작년 선정 업체 조건 확인하기"]);
    expect(byTag(client(), "h3").map((n) => textOf(n))).toEqual([ACTION_COPY.groups.clientDocs, ACTION_COPY.groups.clientTodos]);
    expect(byTag(consultant(), "h3").map((n) => textOf(n))).toEqual([ACTION_COPY.groups.mineDocs, ACTION_COPY.groups.mineTodos]);
    expect(head(client())).toBe(STEP_COPY.client);
    expect(head(consultant())).toBe(STEP_COPY.mine);
    expect(textOf(rowOf("견적 업체 두 곳 알아보기"))).toContain("설비를 바꾸려 함 (인터뷰)");
    expect(textOf(rowOf("작년 선정 업체 조건 확인하기"))).toContain(ACTION_COPY.source.policy);
    expect(ACTION_COPY.source.knowhow).toBe("정책 노하우");
    expect(textOf(rowOf("재무제표"))).toContain("발급일이 오래됐습니다");
    expect(byTag(rowOf("재무제표"), "a")[0].props.href).toBe("/api/files/2");
    expect(textOf(root())).toContain(`${DOCS_COPY.dueHead}12월 31일 (목)${DOCS_COPY.dueWhy(14)}${DOCS_COPY.paces.ok}`);
    // 서류 마감 규칙과 저장 안내는 설명 줄로 되풀이하지 않는다.
    expect(textOf(root())).not.toContain(DOCS_COPY.saveNote);
  });

  it("표시 단추 — 서류는 셋(우리가 쓰는 서류는 「요청함」 없이 둘), 맞춤 할 일은 체크 칸 하나, 공고 안내에는 없다", async () => {
    await draw();
    expect(byTag(rowOf("국세 완납증명서"), "button").map((b) => textOf(b))).toEqual(Object.values(DOCS_COPY.marks));
    expect(byTag(rowOf("사업 신청서"), "button").map((b) => textOf(b))).toEqual([DOCS_COPY.marks.ready, DOCS_COPY.marks.skip]);
    expect(byTag(rowOf("견적 업체 두 곳 알아보기"), "button").map((b) => b.props.role)).toEqual(["checkbox"]);
    expect(box("견적 업체 두 곳 알아보기").props["aria-checked"]).toBe(false);
    expect(byTag(rowOf("선정 안내문"), "button")).toEqual([]);
  });

  it("우리가 쓰는 서류라도 이미 눌러 둔 「요청함」은 풀 수 있게 남긴다", async () => {
    server.docs = docsOf([doc("apply", "사업 신청서", { state: "write", mark: "asked" })]);
    await draw();
    expect(byTag(rowOf("사업 신청서"), "button").map((b) => textOf(b))).toEqual(Object.values(DOCS_COPY.marks));
    await press("사업 신청서", DOCS_COPY.marks.asked);
    expect(posted()[0]).toMatchObject({ docKeys: ["apply"], mark: null });
    expect(byTag(rowOf("사업 신청서"), "button").map((b) => textOf(b))).toEqual([DOCS_COPY.marks.ready, DOCS_COPY.marks.skip]);
  });

  it("가진 자료는 두 칸 아래 접힌 한 줄 — 누르면 파일 이름과 열기", async () => {
    await draw();
    const fold = button(ACTION_COPY.have(1));
    expect(fold.props["aria-expanded"]).toBe(false);
    expect(textOf(root())).not.toContain("사업자등록증");
    await mounted!.click(fold);
    expect(button(ACTION_COPY.have(1)).props["aria-expanded"]).toBe(true);
    const link = find(rowOf("사업자등록증"), (n) => n.tag === "a")!;
    expect(textOf(link)).toBe("등록증.pdf");
    expect(link.props).toMatchObject({ href: "/api/files/1", target: "_blank", rel: "noopener noreferrer" });
  });

  it("끝난 줄은 남아 되돌릴 수 있고, 줄이 없는 칸은 없다는 한 줄", async () => {
    server.docs = docsOf([doc("tax", "국세 완납증명서", { mark: "ready", done: true })]);
    server.plan = planOf("none");
    await draw();
    expect(rowsOf(client())).toEqual(["국세 완납증명서"]);
    expect(buttonsWith(rowOf("국세 완납증명서"), DOCS_COPY.marks.ready)[0].props["aria-pressed"]).toBe(true);
    expect(textOf(client())).not.toContain(ACTION_COPY.noRows);
    expect(textOf(consultant())).toContain(ACTION_COPY.noRows);
  });

  it("서류 마감 줄 — 상시 접수 공고는 날짜 대신 마감이 없다고 말한다", async () => {
    server.docs = docsOf(baseItems(), { ready: { due: null, pace: "open", total: 5, done: 2, left: 3 } });
    await draw();
    expect(textOf(client())).toContain(DOCS_COPY.noDue);
    expect(textOf(client())).not.toContain(DOCS_COPY.dueHead);
  });

  it("업체 자료를 못 읽었어도 할 일은 보이고, 자료를 못 읽었다고 알린다", async () => {
    await draw({ docs: null });
    expect(textOf(root())).toContain(DOCS_COPY.unknownCompany);
    expect(rowsOf(client())).toEqual(["견적 업체 두 곳 알아보기"]);
    expect(rowsOf(consultant())).toEqual(["작년 선정 업체 조건 확인하기"]);
  });
});

describe("저장할 권한이 없을 때", () => {
  it("할 일·서류·서류 마감은 그대로 보이고 표시·만들기 단추만 없다", async () => {
    await draw({ canWrite: false });
    expect(rowsOf(client())).toEqual(["국세 완납증명서", "설치 견적서", "견적 업체 두 곳 알아보기"]);
    expect(textOf(client())).toContain(DOCS_COPY.dueHead);
    expect(findAll(root(), (n) => n.props.role === "group" && String(n.props["aria-label"]).endsWith("준비 표시"))).toHaveLength(0);
    expect(findAll(root(), (n) => n.props.role === "checkbox")).toHaveLength(0);
    expect(head(client())).toBe(STEP_COPY.client);
    mounted!.unmount();
    server.plan = planOf("none");
    await draw({ canWrite: false });
    expect(button(ACTION_COPY.make)).toBeUndefined();
  });

  it("단계에서 한 칸만 열어도 표시하라고 하지 않는다", async () => {
    await draw({ canWrite: false, side: "client" });
    expect(head(client())).toBe(STEP_COPY.client);
  });
});

describe("계획 상태", () => {
  const rulesOnly = ["국세 완납증명서", "설치 견적서"];

  it("ready — 할 일 줄만, 안내와 만들기 단추는 없다", async () => {
    await draw();
    expect(textOf(root())).not.toContain(ACTION_COPY.making);
    expect(button(ACTION_COPY.make)).toBeUndefined();
    expect(pending()).toEqual([]);
  });

  it("making — 만들고 있다는 한 줄, 만들기 단추는 없다. 다 안 된 칸을 「준비할 것이 없습니다」로 보이지 않는다", async () => {
    server.docs = docsOf([]);
    server.plan = planOf("making");
    await draw();
    expect(textOf(root())).toContain(ACTION_COPY.making);
    expect(button(ACTION_COPY.make)).toBeUndefined();
    expect(textOf(client())).not.toContain(ACTION_COPY.noRows);
  });

  for (const state of ["none", "failed"] as const) {
    it(`${state} — 만들기 단추 하나`, async () => {
      server.plan = planOf(state);
      await draw();
      expect(buttonsWith(root(), ACTION_COPY.make)).toHaveLength(1);
      expect(rowsOf(client())).toEqual(rulesOnly);
    });
  }

  it("hidden — 아무 안내 없이 규칙 할 일만", async () => {
    server.plan = planOf("hidden");
    await draw();
    expect(rowsOf(client())).toEqual(rulesOnly);
    expect(textOf(root())).not.toContain(ACTION_COPY.making);
    expect(button(ACTION_COPY.make)).toBeUndefined();
    expect(button(ACTION_COPY.reread)).toBeUndefined();
    expect(alerts()).toEqual([]);
    expect(pending()).toEqual([]);
  });

  it("null(이 앱에 없는 기능) — 맞춤 할 일 자리를 그리지 않는다", async () => {
    await draw({ plan: null });
    expect(rowsOf(client())).toEqual(rulesOnly);
    expect(button(ACTION_COPY.make)).toBeUndefined();
  });
});

describe("복사", () => {
  const clipboard = (write: () => Promise<void>) => {
    const writeText = vi.fn(write);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    return writeText;
  };

  it("받을 서류(확인할 것 포함)와 안 끝난 고객 할 일을 함께 — 컨설턴트 일·끝난 것·가진 것은 뺀다", async () => {
    const writeText = clipboard(() => Promise.resolve());
    const onCopied = vi.fn();
    await draw({ onCopied });
    await mounted!.click(button(DOCS_COPY.copy));
    expect(String((writeText.mock.calls[0] as unknown[])[0])).toBe(
      ["가나상사 · 시설 개선 지원", "- 국세 완납증명서", "- 재무제표", "- 견적 업체 두 곳 알아보기"].join("\n"),
    );
    expect(onCopied).toHaveBeenCalledTimes(1);
  });

  it("알림을 띄우는 쪽이 없으면 그 자리에서 알리고, 실패도 알린다", async () => {
    clipboard(() => Promise.resolve());
    await draw();
    await mounted!.click(button(DOCS_COPY.copy));
    expect(textOf(root())).toContain(DOCS_COPY.copied);
    clipboard(() => Promise.reject(new Error("denied")));
    await mounted!.click(button(DOCS_COPY.copy));
    expect(alerts()).toContain(DOCS_COPY.copyFailed);
    expect(textOf(root())).not.toContain(DOCS_COPY.copied);
  });

  it("복사할 것이 없으면 단추가 없다", async () => {
    server.docs = docsOf([doc("apply", "사업 신청서", { state: "write" })]);
    server.plan = planOf("none");
    await draw();
    expect(button(DOCS_COPY.copy)).toBeUndefined();
  });
});

describe("표시 저장", () => {
  it("맞춤 할 일을 누르면 서류와 같은 통로로 저장하고, 다시 누르면 표시를 지운다(null)", async () => {
    await draw();
    await tick("견적 업체 두 곳 알아보기");
    expect(posted()).toEqual([{ customerKey: "cA", bucketKey: "b1", docKeys: ["todo:t1"], mark: "ready" }]);
    expect(box("견적 업체 두 곳 알아보기").props["aria-checked"]).toBe(true);
    await tick("견적 업체 두 곳 알아보기");
    expect(posted()[1]).toEqual({ customerKey: "cA", bucketKey: "b1", docKeys: ["todo:t1"], mark: null });
    expect(box("견적 업체 두 곳 알아보기").props["aria-checked"]).toBe(false);
  });

  it("저장에 실패하면 되돌리고 그 줄에서 알린다", async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
    await draw();
    await tick("견적 업체 두 곳 알아보기");
    expect(box("견적 업체 두 곳 알아보기").props["aria-checked"]).toBe(false);
    expect(alerts().length).toBe(1);
    expect(findAll(rowOf("견적 업체 두 곳 알아보기"), (n) => n.props.role === "alert")).toHaveLength(1);
    expect(textOf(root())).not.toContain("Failed to fetch");
  });

  it("서류 표시 뒤에도 할 일 줄은 남는다", async () => {
    await draw();
    await press("국세 완납증명서", DOCS_COPY.marks.ready);
    expect(rowsOf(client())).toEqual(["국세 완납증명서", "설치 견적서", "견적 업체 두 곳 알아보기"]);
    expect(buttonsWith(rowOf("국세 완납증명서"), DOCS_COPY.marks.ready)[0].props["aria-pressed"]).toBe(true);
  });
});

describe("맞춤 할 일 만들기", () => {
  it("단추를 누르면 요청하고 만들고 있다는 줄로 바뀐다", async () => {
    server.plan = planOf("none");
    await draw();
    await mounted!.click(button(ACTION_COPY.make));
    expect(posted()).toEqual([{ customerKey: "cA", bucketKey: "b1", makePlan: true }]);
    expect(textOf(root())).toContain(ACTION_COPY.making);
    expect(button(ACTION_COPY.make)).toBeUndefined();
    expect(pending().map((t) => t.ms)).toEqual([20_000]);
  });

  it("실패하면 서버 글을 알리고 단추를 남긴다", async () => {
    server.plan = planOf("none");
    server.make = () => jsonResponse({ success: false, error: { code: "FORBIDDEN", message: "볼 권한이 없습니다." } }, 403);
    await draw();
    await mounted!.click(button(ACTION_COPY.make));
    expect(alerts()).toEqual(["볼 권한이 없습니다."]);
    expect(button(ACTION_COPY.make).props.disabled).toBe(false);
  });
});

describe("다시 읽기", () => {
  beforeEach(() => {
    server.plan = planOf("making");
  });

  it("20초마다 읽어 다 되면 할 일을 보이고 멈춘다", async () => {
    await draw();
    expect(pending().map((t) => t.ms)).toEqual([20_000]);
    await fire();
    expect(reads()).toBe(1);
    expect(pending()).toHaveLength(1);
    server.plan = readyPlan();
    await fire();
    expect(rowsOf(client())).toContain("견적 업체 두 곳 알아보기");
    expect(textOf(root())).not.toContain(ACTION_COPY.making);
    expect(pending()).toEqual([]);
  });

  it("15번 읽고 나면 「다시 읽기」 단추만 남고, 누르면 한 번 읽는다", async () => {
    await draw();
    for (let i = 0; i < 15; i++) await fire();
    expect(reads()).toBe(15);
    expect(pending()).toEqual([]);
    expect(textOf(root())).not.toContain(ACTION_COPY.making);
    await mounted!.click(button(ACTION_COPY.reread));
    expect(reads()).toBe(16);
    expect(pending()).toEqual([]);
    expect(button(ACTION_COPY.reread).props.disabled).toBe(false);
  });

  it("화면이 가려져 있으면 읽지 않고 세지도 않는다", async () => {
    await draw();
    page.visibilityState = "hidden";
    for (let i = 0; i < 20; i++) await fire();
    expect(reads()).toBe(0);
    expect(pending()).toHaveLength(1);
    page.visibilityState = "visible";
    await fire();
    expect(reads()).toBe(1);
  });

  it("화면을 닫으면 타이머를 지운다", async () => {
    await draw();
    mounted!.unmount();
    mounted = null;
    expect(pending()).toEqual([]);
  });
});
