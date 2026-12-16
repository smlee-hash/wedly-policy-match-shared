// 고객사 성과·환불 판단 화면(NO.919) — 같은 화면을 직원 설정(관리자·보기 전용)과 파트너 설정으로 그려
// 통로 주소·저장 단추·감출 칸·탭·거르기가 설정대로 갈리는지 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

// 아이콘은 Context 소비자라 test-kit 이 풀지 못한다 — 글자·속성 시험에는 빈 그림이면 된다.
vi.mock("react-icons/io5", async (importOriginal) =>
  Object.fromEntries(Object.keys(await importOriginal<typeof import("react-icons/io5")>()).map((name) => [name, () => null])),
);

import type { ReactNode } from "react";
import { EmptyState, SegmentedControl, Skeleton, StatusBox, Toast } from "@wedly/ui-shared/ui";
import { customerTermsOf, effectiveOutcomesOf } from "../../customer-outcome/dashboard-view";
import { judgeCustomer } from "../../customer-outcome/judgment";
import CustomSelect from "../CustomSelect";
import { SidePanel } from "../SidePanel";
import { buttonsWith, byTag, findAll, headsOf, jsonResponse, mountTree, propOf, textOf, type HostNode, type Root } from "../policy-deadline/test-kit";
import { CustomerOutcomesScreen } from "./index";
import { certCustomer, dashboard, fullCustomer } from "./test-fixture";

const STAFF = { read: "/t/read", terms: "/t/terms", feeRates: "/t/fee-rates" };
const PARTNER = { read: "/p/read" };
const SCOPE = "○○ 영업 고객사만 · 보기 전용";
const OPAQUE = { opaque: [CustomSelect, SidePanel, SegmentedControl, StatusBox, Skeleton, EmptyState, Toast] };

type Mode = "admin" | "view" | "partner";
let data = dashboard();
const calls: Array<{ url: string; method: string; body: unknown }> = [];

beforeEach(() => {
  data = dashboard();
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url === STAFF.terms) return jsonResponse({ success: true, data: { ...fullCustomer.terms, version: 4 } });
      if (url === STAFF.feeRates) return jsonResponse({ success: true, data: data.defaults });
      return jsonResponse({ success: true, data });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function open(mode: Mode): Promise<Root> {
  const root = mountTree(
    mode === "partner" ? (
      <CustomerOutcomesScreen partnerView endpoints={PARTNER} scopeLabel={SCOPE} />
    ) : mode === "view" ? (
      <CustomerOutcomesScreen endpoints={STAFF} access="view" />
    ) : (
      <CustomerOutcomesScreen endpoints={STAFF} />
    ),
    OPAQUE,
  );
  await root.settle();
  return root;
}

const named = (root: Root, tag: string): HostNode[] => findAll(root.tree, (n) => n.tag === tag);
const labels = (nodes: HostNode[]): unknown[] => nodes.map((n) => propOf(n, "aria-label"));
const viewOptions = (root: Root): string[] =>
  (propOf(named(root, "SegmentedControl")[0], "options") as Array<{ label: string }>).map((o) => o.label);
const changeView = (root: Root, value: string): Promise<void> =>
  root.act(() => (propOf(named(root, "SegmentedControl")[0], "onChange") as (v: string) => void)(value));

/** 한 업체 줄을 눌러 옆 창을 열고 창 안쪽을 따로 그린다. */
async function openDrawer(root: Root, name: string): Promise<Root> {
  const row = byTag(root.tree, "tr").find((tr) => byTag(tr, "td").length > 1 && textOf(tr).includes(name));
  await root.click(row);
  const body = mountTree(propOf(named(root, "SidePanel")[0], "children") as ReactNode, OPAQUE);
  await body.settle();
  return body;
}

/** 요소 속성까지 훑은 글 — 글자로는 안 보여도 속성에 남은 값을 잡는다. */
const everything = (root: Root): string =>
  JSON.stringify(root.tree, (_key, value: unknown) => (typeof value === "function" || typeof value === "symbol" ? undefined : value));

describe("통로 주소는 받은 값만 쓴다", () => {
  it.each<[Mode, string]>([
    ["admin", STAFF.read],
    ["view", STAFF.read],
    ["partner", PARTNER.read],
  ])("%s — 읽기 주소 하나만 부른다", async (mode, url) => {
    await open(mode);
    expect(calls).toEqual([{ url, method: "GET", body: null }]);
  });

  it("관리자 — 계약 조건 저장은 terms 주소로 version 을 실어 보낸다", async () => {
    const body = await openDrawer(await open("admin"), "업체 01");
    await body.click(buttonsWith(body.tree, "확정 풀기")[0]);
    expect(calls.at(-1)).toEqual({ url: STAFF.terms, method: "PUT", body: { customerKey: "b:1", version: 3, refundExempt: [] } });
  });

  it("관리자 — 요율 저장은 feeRates 주소로 보낸다", async () => {
    const root = await open("admin");
    await changeView(root, "rate");
    await root.act(() => (propOf(byTag(root.tree, "input")[0], "onChange") as (e: unknown) => void)({ target: { value: "7" } }));
    await root.click(buttonsWith(root.tree, /저장/)[0]);
    expect(calls.find((c) => c.method !== "GET")?.url).toBe(STAFF.feeRates);
  });
});

describe("직원 설정은 글자까지 예전과 같다", () => {
  it("관리자 — 탭 셋·딱지·거르기 셋·안내 글·기업인증 칩", async () => {
    const root = await open("admin");
    expect(viewOptions(root)).toEqual(["고객사별 판단", "성과 모아 보기", "요율 설정"]);
    const text = textOf(root.tree);
    expect(text).toContain("대표·관리자 전용 · 오늘 2026-11-12 기준");
    expect(text).toContain("행을 누르면 오른쪽 상세창에서 계약·정산·청구 기록을 관리할 수 있습니다");
    expect(text).toContain("기업인증 계약 확인 필요");
    expect(labels(named(root, "CustomSelect"))).toEqual(["담당", "DB 구분", "영업담당"]);
    expect(named(root, "StatusBox")).toEqual([]);
  });

  it("관리자 옆 창 — 확정·귀책·청구·환불 단추와 메모 칸이 그대로 있다", async () => {
    const body = await openDrawer(await open("admin"), "업체 01");
    expect(byTag(body.tree, "button").map((b) => textOf(b).trim())).toEqual([
      "받음 표시",
      "청구 기록 추가",
      "귀책 저장",
      "확정 풀기",
      "환불 대상 아님으로 확정",
      "환불 요청 기록 추가",
    ]);
    const text = textOf(body.tree);
    for (const word of ["비밀-확정메모", "비밀-확정자", "비밀-환불내용", "→ 「성과」 탭에 확인 필요 후보로 들어가 있습니다."]) expect(text).toContain(word);
    expect(propOf(byTag(body.tree, "textarea")[0], "value")).toBe("비밀-귀책메모");
    expect(headsOf(byTag(body.tree, "table").at(-1)!)).toEqual(["요청일", "경로", "내용", "결과"]);
  });

  it("관리자 옆 창 — 기업인증 후보 상자와 확정 단추가 그대로 있다", async () => {
    const body = await openDrawer(await open("admin"), "업체 02");
    expect(textOf(body.tree)).toContain("비밀-인증근거");
    expect(buttonsWith(body.tree, "기업인증제도 계약으로 확정")).toHaveLength(1);
  });

  it("보기 직원 — 안내 상자·딱지가 그대로고, 메모는 읽되 단추가 없고 저장을 보내지 않는다", async () => {
    const root = await open("view");
    expect(propOf(named(root, "StatusBox")[0], "title")).toBe("보기 권한만 있습니다");
    const text = textOf(root.tree);
    expect(text).toContain("보기 전용 · 오늘 2026-11-12 기준");
    expect(text).toContain("행을 누르면 오른쪽 상세창에서 계약·정산·청구 기록을 볼 수 있습니다");
    expect(viewOptions(root)).toEqual(["고객사별 판단", "성과 모아 보기", "요율 설정"]);
    expect(labels(named(root, "CustomSelect"))).toEqual(["담당", "DB 구분", "영업담당"]);
    const body = await openDrawer(root, "업체 01");
    expect(byTag(body.tree, "button")).toEqual([]);
    expect(textOf(body.tree)).toContain("비밀-확정메모");
    expect(labels(named(body, "CustomSelect"))).toEqual(["계약서 판", "환불 처리 결과"]);
    expect(calls.map((c) => c.method)).toEqual(["GET"]);
  });
});

describe("파트너 설정", () => {
  it("탭 둘·범위 딱지·영업담당 거르기 없음·기업인증 칩 없음·직원용 안내 상자 없음", async () => {
    const root = await open("partner");
    expect(viewOptions(root)).toEqual(["고객사별 판단", "성과 모아 보기"]);
    const text = textOf(root.tree);
    expect(text).toContain(`${SCOPE} · 오늘 2026-11-12 기준`);
    expect(text).toContain("행을 누르면 오른쪽 옆 창에서 판단 근거·계약·성과·청구 기록을 볼 수 있습니다(보기 전용)");
    expect(text).not.toContain("기업인증 계약 확인 필요");
    expect(labels(named(root, "CustomSelect"))).toEqual(["담당", "DB 구분"]);
    expect(named(root, "StatusBox")).toEqual([]);
  });

  it("「필터 초기화」는 늘 보이고 거른 것이 있을 때만 눌린다(직원 화면은 거른 때만 나온다)", async () => {
    const root = await open("partner");
    const reset = () => buttonsWith(root.tree, "필터 초기화")[0];
    expect(propOf(reset(), "disabled")).toBe(true);
    const search = byTag(root.tree, "input").find((n) => propOf(n, "aria-label") === "업체명 찾기")!;
    await root.act(() => (propOf(search, "onChange") as (e: unknown) => void)({ target: { value: "업체 01" } }));
    expect(propOf(reset(), "disabled")).toBe(false);
    expect(textOf(root.tree)).toContain(`1 / ${data.customers.length}곳`);
    await root.click(reset());
    expect(propOf(reset(), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain(`전체 ${data.customers.length}곳`);
    expect(buttonsWith((await open("admin")).tree, "필터 초기화")).toEqual([]);
  });

  it("옆 창의 초점 옮기기·밀려 나가기·단추 이름은 파트너만 바뀐다(직원 화면은 예전 그대로)", async () => {
    for (const [mode, on] of [["admin", false], ["view", false], ["partner", true]] as const) {
      const root = await open(mode);
      const body = await openDrawer(root, "업체 01");
      const [drawer] = named(root, "SidePanel");
      expect(["manageFocus", "slide", "closeLabel"].map((name) => propOf(drawer, name))).toEqual([on, on, on ? "옆 창 닫기" : undefined]);
      const claims = byTag(body.tree, "table").find((t) => headsOf(t)[0] === "청구일")!;
      expect(headsOf(claims).at(-1)).toBe(on ? "구분" : "구분·받음 표시");
    }
  });

  it("고르기 상자를 고른 항목부터 여는 것은 파트너만 켠다", async () => {
    for (const [mode, on] of [["admin", false], ["view", false], ["partner", true]] as const) {
      const root = await open(mode);
      const inList = named(root, "CustomSelect").filter((n) => propOf(n, "aria-label") !== "영업담당");
      await changeView(root, "sum");
      const inSummary = named(root, "CustomSelect");
      expect([inList.length, inSummary.length]).toEqual([2, 3]);
      for (const select of [...inList, ...inSummary]) expect(propOf(select, "openAtSelected")).toBe(on);
    }
  });

  it("「업체명 지우기」 뒤 초점은 파트너만 찾기 칸으로 돌아간다", async () => {
    for (const [mode, times] of [["admin", 0], ["partner", 1]] as const) {
      const root = await open(mode);
      const search = () => byTag(root.tree, "input").find((n) => propOf(n, "aria-label") === "업체명 찾기")!;
      await root.act(() => (propOf(search(), "onChange") as (e: unknown) => void)({ target: { value: "업체" } }));
      const focus = vi.fn();
      (propOf(search(), "ref") as { current: unknown }).current = { focus };
      await root.click(byTag(root.tree, "button").find((b) => propOf(b, "aria-label") === "업체명 지우기"));
      expect(propOf(search(), "value")).toBe("");
      expect(focus).toHaveBeenCalledTimes(times);
    }
  });

  it("인증 근거 칸이 아예 빠진 자료가 와도 목록이 열린다", async () => {
    const bare: Partial<typeof certCustomer> = { ...certCustomer };
    delete bare.certEvidence;
    data = dashboard([bare as typeof certCustomer]);
    const text = textOf((await open("partner")).tree);
    expect(text).toContain(certCustomer.companyName);
    expect(text).toContain("전체 1곳");
  });

  it("표의 칸은 직원 화면과 같다", async () => {
    const heads = async (mode: Mode) => headsOf(byTag((await open(mode)).tree, "table")[0]);
    expect(await heads("partner")).toEqual(await heads("admin"));
  });

  it("요율 갈래 값을 억지로 넣어도 요율 화면이 나오지 않는다", async () => {
    const root = await open("partner");
    await changeView(root, "rate");
    expect(byTag(root.tree, "input")).toEqual([]);
    expect(buttonsWith(root.tree, /저장/)).toEqual([]);
  });

  it("옆 창 — 단추·입력칸·고르는 칸이 없고, 서버가 비우지 못한 값이 와도 그리지 않는다", async () => {
    const body = await openDrawer(await open("partner"), "업체 01");
    for (const tag of ["button", "input", "textarea", "CustomSelect"]) expect(named(body, tag)).toEqual([]);
    // 판단 근거 글은 서버가 감출 값을 비운 뒤 계산해 보낸다 — 여기서는 그 글 밖의 자리만 본다.
    const { reason } = judgeCustomer(customerTermsOf(fullCustomer), effectiveOutcomesOf(fullCustomer), data.today, data.defaults);
    expect(everything(body).replaceAll(reason, "")).not.toContain("비밀-");
    const text = textOf(body.tree);
    expect(text).toContain("대표 확정기준일 2026-10-05");
    expect(text).toContain("나. 새 대출을 알리지 않음");
    expect(text).not.toContain("가. 신용점수 하락 사유를 알리지 않음");
    expect(text).not.toContain("근거 메모");
    expect(text).not.toContain("「성과」 탭");
    expect(text).toContain("4%합의 요율");
    expect(text).toContain("기본 요율");
    const refund = byTag(body.tree, "table").at(-1)!;
    expect(headsOf(refund)).toEqual(["요청일", "경로", "결과"]);
    expect(textOf(refund)).toContain("2026-10-01전화환불 안 함");
  });

  it("옆 창 — 기업인증 후보 상자가 없고 빈 글이 나온다", async () => {
    const body = await openDrawer(await open("partner"), "업체 02");
    const text = textOf(body.tree);
    expect(everything(body)).not.toContain("비밀-");
    expect(text).toContain("확정된 기록이 없습니다.");
    expect(text).toContain("체크된 귀책 없음");
    expect(text).toContain("환불 요청이 없습니다.");
    expect(text).not.toContain("기업인증제도 계약으로 보이는");
  });

  it("성과 모아 보기 — 「담당별」 표가 없다(직원 화면에는 있다)", async () => {
    const show = async (mode: Mode) => {
      const root = await open(mode);
      await changeView(root, "sum");
      return textOf(root.tree);
    };
    expect(await show("admin")).toContain("담당별");
    expect(await show("partner")).not.toContain("담당별");
  });

  it.each<[Mode, boolean]>([
    ["partner", true],
    ["admin", false],
    ["view", false],
  ])("성과 모아 보기 — %s 화면에서 갈래를 떠났다 돌아오면 거르기가 남는가: %s", async (mode, kept) => {
    const root = await open(mode);
    await changeView(root, "sum");
    const shown = () => {
      const pick = (label: string) => findAll(root.tree, (n) => propOf(n, "aria-label") === label)[0];
      return ["기간 시작", "기간 끝", "담당 컨설턴트", "소속", "종류"].map((label) => propOf(pick(label), "value"));
    };
    const set = (label: string, value: unknown) =>
      root.act(() => (propOf(findAll(root.tree, (n) => propOf(n, "aria-label") === label)[0], "onChange") as (v: unknown) => void)(value));
    const first = shown();
    expect(first).toEqual([`${data.today.slice(0, 4)}-01-01`, data.today, "", "", ""]);

    await set("기간 시작", { target: { value: "2026-03-01" } });
    await set("기간 끝", { target: { value: "2026-09-30" } });
    await set("담당 컨설턴트", "아무개");
    await set("소속", "위들리");
    await set("종류", "fund");
    const picked = ["2026-03-01", "2026-09-30", "아무개", "위들리", "fund"];
    expect(shown()).toEqual(picked);

    await changeView(root, "judge");
    await changeView(root, "sum");
    expect(shown()).toEqual(kept ? picked : first);
  });

  it("서버가 실어 보낸 판정을 그대로 쓰고, 없으면 같은 함수로 계산한다", async () => {
    const own = judgeCustomer(customerTermsOf(certCustomer), effectiveOutcomesOf(certCustomer), data.today, data.defaults);
    const judged = { ...certCustomer, judgment: { ...own, reason: "서버가 계산한 근거" } };
    data = dashboard([judged]);
    expect(textOf((await open("partner")).tree)).toContain("서버가 계산한 근거");
    data = dashboard([certCustomer]);
    expect(textOf((await open("partner")).tree)).toContain(own.reason);
  });
});
