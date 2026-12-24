// 「내 컨설팅 성과」 화면 — 서버의 실제 처리 함수(handler)를 가짜 통신에 물려, 화면이 응답 모양 그대로를 읽는지까지 본다.
// 사람·회사 이름과 숫자는 지어낸 값이다.
import { Toast } from "@wedly/ui-shared/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleKpiGet, handleKpiTodoGet } from "../../serve/consulting-kpi/handler";
import { row, sampleRows } from "../../serve/consulting-kpi/test-fixture";
import type { KpiDailyRow, KpiPeerNames, KpiTodoViewer, TodoRow } from "../../serve/consulting-kpi/types";
import { buttonsWith, find, findAll, jsonResponse, mountTree, textOf, type HostNode } from "../policy-deadline/test-kit";
import ConsultingMyScreen from "./ConsultingMyScreen";
import { KPI_ENDPOINTS, KPI_SETTINGS_ENDPOINT, type KpiEndpoints } from "./endpoints";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));
// react-icons 는 문맥(Context.Consumer)으로 그려 시험 실행기가 풀지 못한다 — 아이콘만 비운다.
vi.mock("react-icons/io5", () => ({
  IoCheckmarkCircle: () => null,
  IoCloseCircle: () => null,
  IoInformationCircle: () => null,
  IoWarning: () => null,
}));

const NOW = new Date("2026-12-22T01:00:00Z");
const ENDPOINTS: KpiEndpoints = { ...KPI_ENDPOINTS, settings: KPI_SETTINGS_ENDPOINT };

const todoRow = (customerKey: string, companyName: string, over: Partial<TodoRow>): TodoRow => ({
  customerKey, companyName, lastContactDate: "2026-12-21", contractDate: "2026-09-01",
  feeState: "", feeFiled: 0, light: "ok", reasons: [], reasonDetail: {}, ...over,
});
const TODO_ROWS = [
  todoRow("b:1", "가온정밀", { feeState: "approved" }),
  todoRow("b:2", "다온테크", { feeState: "waiting", feeFiled: 1 }),
  todoRow("b:3", "초록농산", { lastContactDate: "2026-12-14", reasons: ["no_next_promise"] }),
  todoRow("b:9", "남의회사XYZ", { feeState: "approved" }),
];

let server: {
  rows: KpiDailyRow[];
  viewer: KpiTodoViewer;
  peerNames: KpiPeerNames;
  readStatus: number;
  todoStatus: number;
  saveStatus: number;
  saved: unknown[];
};

const fetchMock = vi.fn();
const onOpen = vi.fn();
let mounted: ReturnType<typeof mountTree> | null = null;
const fail = (status: number, message: string) => jsonResponse({ success: false, error: { code: "X", message } }, status);

async function respond(input: string, init?: RequestInit): Promise<Response> {
  const url = new URL(input, "http://localhost");
  if (url.pathname === ENDPOINTS.read) {
    if (server.readStatus !== 200) return fail(server.readStatus, "서버가 낸 오류 글");
    const result = await handleKpiGet(url.searchParams, server.viewer, {
      now: NOW,
      readDaily: async () => server.rows,
      readPeerNames: async () => server.peerNames,
    });
    return jsonResponse(result.body, result.status);
  }
  if (url.pathname === ENDPOINTS.todo) {
    if (server.todoStatus !== 200) return fail(server.todoStatus, "할 일을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
    const result = await handleKpiTodoGet(url.searchParams, server.viewer, { now: NOW, readTodoRows: async () => TODO_ROWS });
    return jsonResponse(result.body, result.status);
  }
  if (url.pathname === ENDPOINTS.settings) {
    if (init?.method !== "PUT") {
      return jsonResponse({ success: true, data: { names: ["가짜제외"], version: "v7", peerNames: server.peerNames } });
    }
    const body = JSON.parse(String(init.body)) as { peerNames: KpiPeerNames };
    server.saved.push(body);
    if (server.saveStatus !== 200) return fail(server.saveStatus, "다른 사람이 먼저 저장했습니다. 다시 확인해 주세요.");
    server.peerNames = body.peerNames;
    return jsonResponse({ success: true, data: { names: ["가짜제외"], version: "v8", peerNames: server.peerNames } });
  }
  return fail(404, "없는 주소");
}

beforeEach(() => {
  server = {
    rows: sampleRows(),
    viewer: { name: "한서윤", isAdmin: false, allowedKeys: ["b:1", "b:2", "b:3"] },
    peerNames: "real",
    readStatus: 200,
    todoStatus: 200,
    saveStatus: 200,
    saved: [],
  };
  fetchMock.mockReset();
  fetchMock.mockImplementation(respond);
  onOpen.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

const root = (): HostNode => {
  if (!mounted) throw new Error("먼저 화면을 그려야 합니다.");
  return mounted.tree;
};
const screen = () => textOf(root());

async function draw(over: { canSetNames?: boolean; endpoints?: KpiEndpoints } = {}) {
  mounted = mountTree(
    <ConsultingMyScreen endpoints={over.endpoints ?? ENDPOINTS} canSetNames={over.canSetNames ?? false} onOpenCompany={onOpen} />,
    { opaque: [Toast] },
  );
  await mounted.settle();
}
const press = async (text: string) => mounted?.click(buttonsWith(root(), text)[0]);
const card = (key: string) => find(root(), (n) => n.props["data-kpi"] === key);
const cardText = (key: string) => textOf(card(key) ?? []);
const peerRows = () => findAll(root(), (n) => n.props["data-peer-row"] !== undefined).map((n) => textOf(n));
const todoRows = () => findAll(root(), (n) => n.props["data-todo"] !== undefined);
const classesIn = (node: HostNode | undefined) => (node ? findAll(node, () => true) : []).map((n) => `${String(n.props.className ?? "")} `).join("");
const toast = () => find(root(), (n) => n.tag === "Toast");
const urls = () => fetchMock.mock.calls.map(([url]) => String(url));
const reads = () => urls().filter((url) => url.startsWith(`${ENDPOINTS.read}?`));

const ADMIN: KpiTodoViewer = { name: "대표", isAdmin: true, allowedKeys: [] };
const OTHERS = ["오지훈", "문태오", "강도현", "백시우", "임나경"];

describe("머리·거르기·카드", () => {
  it("불러오는 중 — 뼈대 막대 셋과 안내 글, 머리와 알약은 그대로", () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    mounted = mountTree(<ConsultingMyScreen endpoints={ENDPOINTS} canSetNames={false} />, { opaque: [Toast] });
    expect(screen()).toContain("성과를 불러오는 중입니다");
    // 화면 이름은 앱 위 띠가 그린다 — 본문에 또 적으면 제목이 두 번 보인다.
    expect(screen()).not.toContain("내 컨설팅 성과");
    expect(findAll(root(), (n) => n.tag === "h1")).toHaveLength(0);
    expect(findAll(root(), (n) => String(n.props.className ?? "").includes("h-[52px]"))).toHaveLength(3);
    for (const label of ["30일", "90일", "이번 분기", "누적", "전체와 비교", "내부만", "외부만"]) {
      expect(buttonsWith(root(), label)).toHaveLength(1);
    }
  });

  it("이름·기준 시각, 기본 30일·전체, 카드 여섯의 순서와 첫 카드 선택", async () => {
    await draw();
    expect(screen()).toContain("한서윤 · 2026-12-22 09:10 기준");
    expect(reads()).toEqual([`${ENDPOINTS.read}?period=30d&group=all`]);
    expect(buttonsWith(root(), "30일")[0].props["aria-pressed"]).toBe(true);
    expect(buttonsWith(root(), "전체와 비교")[0].props["aria-pressed"]).toBe(true);
    const cards = findAll(root(), (n) => n.props["data-kpi"] !== undefined);
    expect(cards.map((n) => n.props["data-kpi"])).toEqual(["fee60", "contact14", "guide", "followup", "promise", "risk"]);
    expect(cards.map((n) => n.props["aria-pressed"])).toEqual([true, false, false, false, false, false]);
    expect(cards.map((n) => textOf(n))).toEqual([
      expect.stringContaining("성공보수 수령 비율"), expect.stringContaining("고객 연락 비율"),
      expect.stringContaining("정책 안내 실행률"), expect.stringContaining("팔로업 준수율"),
      expect.stringContaining("후속 약속 이행률"), expect.stringContaining("위험 고객 비율"),
    ]);
  });

  it("카드의 값·평균 대비·순위·세로선 글자·설명", async () => {
    await draw();
    for (const piece of ["34%", "평균보다 2%p 낮음", "6명 중 4위", "평균 36", "1위 55", "계약 뒤 60일 지난 100곳 가운데 34곳 · 승인 1억 1,100만 원"]) {
      expect(cardText("fee60")).toContain(piece);
    }
    for (const piece of ["85%", "평균보다 9%p 높음", "3명 중 1위", "14일 안에 실제로 연락한 고객 100곳 가운데 85곳 · 7일 안 75곳"]) {
      expect(cardText("contact14")).toContain(piece);
    }
    expect(cardText("guide")).toContain("찾은 정책 100건 가운데 94건 안내");
    expect(cardText("followup")).toContain("기한 있는 할 일 100건 가운데 94건을 제때 처리");
    expect(cardText("promise")).toContain("고객과 한 약속 100건 가운데 85건을 지킴");
    expect(cardText("risk")).toContain("담당 100곳 가운데 8곳 · “연락 못 받음” 신고 0건 · 낮을수록 좋습니다");
    expect(cardText("risk")).toContain("6명 중 2위");
  });

  it("색 — 평균보다 조금 낮으면 노랑, 높으면 초록, 위험 비율은 낮아서 초록, 크게 낮으면 빨강", async () => {
    await draw();
    expect(classesIn(card("fee60"))).toContain("bg-wedly-gold ");
    expect(classesIn(card("fee60"))).toContain("text-wedly-gold-ink");
    expect(classesIn(card("contact14"))).toContain("bg-wedly-green ");
    expect(classesIn(card("risk"))).toContain("text-wedly-green-ink");
    mounted?.unmount();
    server.viewer = { name: "임나경", isAdmin: false, allowedKeys: [] };
    await draw();
    expect(classesIn(card("fee60"))).toContain("bg-wedly-red ");
    expect(classesIn(card("risk"))).toContain("text-wedly-red-ink");
  });

  it("기간·범위를 바꾸면 다시 읽고, 외부만에서는 순위 자리가 「참고」", async () => {
    await draw();
    await press("90일");
    await press("외부만");
    expect(reads().at(-1)).toBe(`${ENDPOINTS.read}?period=90d&group=ex`);
    expect(cardText("fee60")).toContain("참고");
    expect(cardText("fee60")).not.toContain("명 중");
    expect(cardText("fee60")).toContain("34%");
  });

  it("외부 담당 본인도 외부만에서는 등수 대신 「참고」, 전체에서는 등수가 보인다", async () => {
    server.viewer = { ...server.viewer, name: "백시우" };
    await draw();
    expect(cardText("fee60")).toContain("6명 중 3위");
    await press("외부만");
    expect(cardText("fee60")).toContain("참고");
    expect(cardText("fee60")).not.toContain("명 중");
  });

  it("통화를 모으지 않는 담당의 연락·약속 카드는 안내만 보이고 눌리지 않는다", async () => {
    server.viewer = { name: "강도현", isAdmin: false, allowedKeys: [] };
    await draw();
    for (const key of ["contact14", "promise"]) {
      expect(cardText(key)).toContain("외부 컨설턴트의 통화 기록은 아직 모이지 않아 비교하지 않습니다.");
      expect(card(key)?.tag).toBe("div");
      expect(card(key)?.props.onClick).toBeUndefined();
      expect(cardText(key)).not.toContain("%");
    }
  });

  it("「외부만」은 비교할 통화 기록이 없어 연락·약속 카드가 눌리지 않는다(내부 담당이 봐도)", async () => {
    await draw();
    await press("외부만");
    for (const key of ["contact14", "promise"]) {
      expect(cardText(key)).toContain("외부 컨설턴트의 통화 기록은 아직 모이지 않아 비교하지 않습니다.");
      expect(card(key)?.tag).toBe("div");
      expect(cardText(key)).not.toContain("%");
    }
    expect(card("guide")?.tag).toBe("button");
  });

  it("다시 읽는 동안에도 머리의 이름·기준 시각은 남는다", async () => {
    await draw();
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    await press("90일");
    expect(screen()).toContain("성과를 불러오는 중입니다");
    expect(screen()).toContain("한서윤 · 2026-12-22 09:10 기준");
  });

  it("분모가 0인 지표는 0% 라고 적지 않는다", async () => {
    server.rows = [row("한서윤", false, { fee60: { n: 0, d: 0 } })];
    await draw();
    expect(cardText("fee60")).toContain("—");
    expect(cardText("fee60")).not.toContain("0%");
    expect(cardText("fee60")).not.toContain("평균보다");
  });

  it("여러 날을 합친 상태값은 하루 평균 곳 수로 적고, 비율은 합계 그대로다", async () => {
    server.rows = [row("한서윤", false, { contact14: { n: 171, d: 200, days: 2 }, risk: { n: 16, d: 200, count: 3, days: 2 } })];
    await draw();
    expect(cardText("contact14")).toContain("86%");
    expect(cardText("contact14")).toContain("100곳 가운데 86곳");
    expect(cardText("risk")).toContain("8%");
    expect(cardText("risk")).toContain("담당 100곳 가운데 8곳 · “연락 못 받음” 신고 3건 · 낮을수록 좋습니다");
    expect(screen()).not.toContain("합친 비율");
  });

  it("본인 줄이 없는 관리자가 보는 전체 평균도 하루 평균 곳 수로 적는다", async () => {
    server.viewer = ADMIN;
    server.rows = [
      row("오지훈", false, { contact14: { n: 170, d: 200, days: 2 }, risk: { n: 16, d: 200, days: 2 } }),
      row("*all", false, { contact14: { n: 170, d: 200, days: 2 }, contact7: { n: 130, d: 200, days: 2 }, risk: { n: 16, d: 200, count: 3, days: 2 } }),
    ];
    await draw();
    expect(cardText("contact14")).toContain("전체 평균");
    expect(cardText("contact14")).toContain("100곳 가운데 85곳 · 7일 안 65곳");
    expect(cardText("risk")).toContain("담당 100곳 가운데 8곳 · “연락 못 받음” 신고 3건 · 낮을수록 좋습니다");
  });

  it("하루 평균 5곳이 안 되는 사람은 카드 등수와 동료 막대에서 함께 빠진다", async () => {
    server.rows = [
      row("한서윤", false, { contact14: { n: 6, d: 6, days: 2 } }),
      row("오지훈", false, { contact14: { n: 5, d: 10, days: 2 } }),
      row("*all", false, { contact14: { n: 11, d: 16, days: 2 } }),
    ];
    await draw();
    expect(cardText("contact14")).toContain("참고");
    expect(cardText("contact14")).not.toContain("명 중");
    await mounted?.click(card("contact14"));
    await press("동료 지표 비교");
    expect(peerRows()).toEqual([expect.stringContaining("50%1위"), expect.stringContaining("100%순위에서 뺌")]);
  });
});

describe("내가 할 일", () => {
  it("첫 탭 — 고른 지표의 내 고객만, 줄을 누르면 고객을 연다", async () => {
    await draw();
    expect(buttonsWith(root(), "내가 할 일")[0].props["aria-pressed"]).toBe(true);
    expect(screen()).toContain("성공보수 수령 비율 — 내가 지금 할 일 2건");
    expect(todoRows().map((n) => textOf(n))).toEqual([
      "가온정밀승인 났지만 성공보수를 아직 받지 않음열기 ›",
      "다온테크60일 지났는데 접수 1건뿐열기 ›",
    ]);
    expect(screen()).not.toContain("남의회사XYZ");
    await mounted?.click(todoRows()[0]);
    expect(onOpen).toHaveBeenLastCalledWith("b:1");
  });

  it("연락 카드를 고르면 7일 알람 기준의 할 일을 읽는다", async () => {
    await draw();
    await mounted?.click(card("contact14"));
    expect(urls()).toContain(`${ENDPOINTS.todo}?metric=contact7`);
    expect(screen()).toContain("고객 연락 비율 — 내가 지금 할 일 1건");
    expect(screen()).toContain("8일째 다음 약속 없음");
  });

  it("할 일이 없으면 「지금 할 일이 없습니다」", async () => {
    await draw();
    await mounted?.click(card("guide"));
    expect(screen()).toContain("정책 안내 실행률 — 내가 지금 할 일 0건");
    expect(screen()).toContain("지금 할 일이 없습니다");
  });

  it("할 일만 못 읽으면 그 칸에서 다시 불러온다", async () => {
    server.todoStatus = 500;
    await draw();
    expect(screen()).toContain("할 일을 읽지 못했습니다");
    expect(cardText("fee60")).toContain("34%");
    server.todoStatus = 200;
    await press("다시 불러오기");
    expect(todoRows()).toHaveLength(2);
  });
});

describe("동료 지표 비교", () => {
  it("좋은 값부터, 내 줄은 「나」, 다른 사람은 비율과 순위만", async () => {
    await draw();
    await press("동료 지표 비교");
    expect(screen()).toContain("성공보수 수령 비율 — 동료와 비교");
    expect(peerRows()).toEqual(["문태오55%1위", "오지훈41%2위", "백시우37%3위", "나34%4위", "강도현28%5위", "임나경19%6위"]);
    expect(screen()).toContain("세로줄은 전체 평균 36%입니다. 다른 사람은 비율만 보이고, 그 사람의 고객사·통화·정산은 보이지 않습니다.");
    expect(findAll(root(), (n) => n.props["data-peer-row"] !== undefined && n.tag === "button")).toHaveLength(0);
    expect(buttonsWith(root(), "실명")).toHaveLength(0);
    expect(screen()).not.toContain("다른 사람 이름");
  });

  it("지표 알약을 바꾸면 카드 선택도 같이 바뀌고, 탭을 오가도 유지된다", async () => {
    await draw();
    await press("동료 지표 비교");
    await press("고객 연락 비율");
    expect(card("contact14")?.props["aria-pressed"]).toBe(true);
    expect(peerRows().slice(0, 3)).toEqual(["나85%1위", "문태오78%2위", "오지훈64%3위"]);
    const externals = peerRows().slice(3);
    expect(externals).toHaveLength(3);
    for (const text of externals) expect(text).toContain("수집 미연동순위에서 뺌");
    await press("내부만");
    expect(peerRows()).toHaveLength(3);
    expect(screen()).not.toContain("수집 미연동");
    await press("내가 할 일");
    expect(screen()).toContain("고객 연락 비율 — 내가 지금 할 일");
  });

  it("별칭 설정이면 화면에 남의 실명이 없다", async () => {
    server.peerNames = "alias";
    await draw();
    await press("동료 지표 비교");
    for (const name of OTHERS) expect(screen()).not.toContain(name);
    // 내 줄도 자리를 하나 차지한다 — 별칭은 보이는 순서대로 가·나·다다.
    const names = peerRows().map((text) => text.match(/^(나|컨설턴트 [가-힣])/)?.[0]);
    expect(names).toEqual(["컨설턴트 가", "컨설턴트 나", "컨설턴트 다", "나", "컨설턴트 마", "컨설턴트 바"]);
  });
});

describe("관리자", () => {
  beforeEach(() => {
    server.viewer = ADMIN;
  });

  it("자기 줄이 없으면 비교 탭으로 열고 카드는 전체 평균만 보인다", async () => {
    await draw();
    expect(screen()).toContain("관리자 전체 현황 · 2026-12-22 09:10 기준");
    expect(screen()).toContain("성공보수 수령 비율 — 동료와 비교");
    expect(cardText("fee60")).toContain("36%");
    expect(cardText("fee60")).toContain("전체 평균");
    expect(cardText("fee60")).toContain("계약 뒤 60일 지난 100곳 가운데 36곳 · 승인 4억 2,000만 원");
    expect(cardText("fee60")).not.toMatch(/명 중|평균보다|참고/);
    await press("내가 할 일");
    expect(screen()).toContain("지금 할 일이 없습니다");
    expect(urls().filter((url) => url.startsWith(ENDPOINTS.todo))).toHaveLength(0);
  });

  it("「다른 사람 이름」을 별칭으로 바꾸면 설정을 저장하고 짧게 알린다", async () => {
    await draw({ canSetNames: true });
    expect(screen()).toContain("다른 사람 이름");
    expect(buttonsWith(root(), "실명")[0].props["aria-pressed"]).toBe(true);
    await press("별칭");
    expect(server.saved).toEqual([{ names: ["가짜제외"], baseVersion: "v7", peerNames: "alias" }]);
    expect(toast()?.props.children).toBe("이름 표시를 바꿨습니다");
    expect(toast()?.props.variant).toBe("dark");
    expect(buttonsWith(root(), "별칭")[0].props["aria-pressed"]).toBe(true);
    for (const name of [...OTHERS, "한서윤"]) expect(screen()).not.toContain(name);
    expect(peerRows()).toHaveLength(6);
    expect(peerRows().every((text) => text.startsWith("컨설턴트 "))).toBe(true);
  });

  it("저장이 실패하면 서버 글을 알리고 선택은 그대로", async () => {
    server.saveStatus = 409;
    await draw({ canSetNames: true });
    await press("별칭");
    expect(toast()?.props.children).toBe("다른 사람이 먼저 저장했습니다. 다시 확인해 주세요.");
    expect(toast()?.props.tone).toBe("error");
    expect(buttonsWith(root(), "실명")[0].props["aria-pressed"]).toBe(true);
  });

  it("권한 값이 꺼졌거나 설정 주소가 없으면 전환을 그리지 않는다", async () => {
    await draw({ canSetNames: false });
    expect(screen()).not.toContain("다른 사람 이름");
    mounted?.unmount();
    await draw({ canSetNames: true, endpoints: KPI_ENDPOINTS });
    expect(screen()).not.toContain("다른 사람 이름");
  });

  it("거른 결과가 비면 안내와 「필터 풀기」", async () => {
    server.rows = sampleRows().filter((r) => !r.external && r.consultantKey !== "*ex");
    await draw();
    await press("90일");
    await press("외부만");
    expect(screen()).toContain("조건에 맞는 고객사가 없습니다");
    expect(screen()).toContain("필터를 풀면 전체 고객사가 보입니다.");
    expect(card("fee60")).toBeUndefined();
    await press("필터 풀기");
    expect(reads().at(-1)).toBe(`${ENDPOINTS.read}?period=30d&group=all`);
    expect(cardText("fee60")).toContain("36%");
  });
});

describe("빈 화면·오류·늦게 온 응답", () => {
  it("아직 집계한 줄이 없으면 「아직 집계 전입니다」", async () => {
    server.rows = [];
    await draw();
    expect(screen()).toContain("아직 집계 전입니다");
    expect(card("fee60")).toBeUndefined();
    expect(screen()).not.toContain("내가 할 일");
  });

  it("읽지 못하면 안내와 「다시 불러오기」, 누르면 다시 읽는다", async () => {
    server.readStatus = 500;
    await draw();
    expect(screen()).toContain("자료를 불러오지 못했습니다");
    expect(screen()).toContain("저장된 내용은 그대로 있습니다. 잠시 뒤 다시 눌러 주세요.");
    server.readStatus = 200;
    await press("다시 불러오기");
    expect(cardText("fee60")).toContain("34%");
  });

  it("담당이 아니면(403) 서버가 낸 글을 보이고 카드는 없다", async () => {
    server.viewer = { name: "회계담당", isAdmin: false, allowedKeys: [] };
    await draw();
    expect(screen()).toContain("담당 고객이 있는 컨설턴트와 관리자만 볼 수 있습니다.");
    expect(card("fee60")).toBeUndefined();
  });

  it("기간을 빨리 바꿔도 늦게 온 옛 응답이 덮지 않는다", async () => {
    server.rows[0].values["90d"] = { fee60: { n: 77, d: 100 } };
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let oldSignal: AbortSignal | null | undefined;
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      if (input.includes("period=30d")) {
        oldSignal = init?.signal;
        await held;
      }
      return respond(input, init);
    });
    await draw();
    await press("90일");
    expect(cardText("fee60")).toContain("77%");
    release();
    await mounted?.settle();
    expect(cardText("fee60")).toContain("77%");
    expect(cardText("fee60")).not.toContain("34%");
    expect(oldSignal?.aborted).toBe(true);
  });
});
