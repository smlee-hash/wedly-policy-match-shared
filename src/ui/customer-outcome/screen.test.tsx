// 고객사 성과·환불 판단 화면(NO.919) — 같은 화면을 직원 설정(관리자·보기 전용)과 파트너 설정으로 그려
// 통로 주소·저장 단추·감출 칸·탭·거르기가 설정대로 갈리는지 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

// 아이콘은 Context 소비자라 test-kit 이 풀지 못한다 — 이름과 클래스만 남긴 빈 그림으로 바꾼다.
vi.mock("react-icons/io5", async (importOriginal) =>
  Object.fromEntries(
    Object.keys(await importOriginal<typeof import("react-icons/io5")>()).map((name) => [
      name,
      ({ className }: { className?: string }) => <svg data-icon={name} className={className} />,
    ]),
  ),
);

import type { ReactNode } from "react";
import { EmptyState, SegmentedControl, Skeleton, StatusBox, Toast } from "@wedly/ui-shared/ui";
import { cn } from "@wedly/ui-shared/ui/cn";
import { certEvidenceKey } from "../../customer-outcome/cert-evidence-key";
import { customerTermsOf, effectiveOutcomesOf } from "../../customer-outcome/dashboard-view";
import { formatWon, judgeCustomer } from "../../customer-outcome/judgment";
import CustomSelect from "../CustomSelect";
import { SidePanel } from "../SidePanel";
import { buttonsWith, byTag, findAll, headsOf, jsonResponse, mountTree, propOf, textOf, type HostNode, type Root } from "../policy-deadline/test-kit";
import { CustomerOutcomesScreen } from "./index";
import { certCustomer, customer, dashboard, fullCustomer, outcome, terms } from "./test-fixture";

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

describe("기업인증제도 계약 자동 확정(NO.838)", () => {
  const basis = { source: "comment" as const, date: "2026-10-05", text: "벤처인증 계약 완료", author: "담당자 2" };
  const also = { source: "cert-tab" as const, date: "2026-10-20", text: "기업인증 탭 계약 2차", author: "" };
  const after = { source: "comment" as const, date: "2026-12-01", text: "메인비즈 진행", author: "담당자 3" };

  /** 서버가 자동 확정 줄을 써 둔 업체 02. */
  const autoCustomer = (over: Partial<typeof certCustomer> = {}): typeof certCustomer => ({
    ...certCustomer,
    certEvidence: [basis],
    terms: terms("b:2", {
      version: 1,
      refundExempt: [
        {
          id: "a1",
          code: "cert-contract",
          date: "2026-10-05",
          memo: "",
          createdAt: "2026-12-08T05:00:00.000Z",
          createdByName: "자동 확정",
          auto: { evidence: basis, keys: [certEvidenceKey(basis), certEvidenceKey(also)] },
        },
      ],
    }),
    ...over,
  });

  it.each<Mode>(["admin", "view"])("%s — 「자동 확정」 칩과 근거 줄이 보이고 후보 칩·확정 단추는 없다", async (mode) => {
    data = dashboard([autoCustomer()]);
    const root = await open(mode);
    expect(textOf(root.tree)).toContain("환불 대상 아님 확정 — 기업인증제도 계약(자동) 2026-10-05");
    expect(textOf(root.tree)).not.toContain("기업인증 계약 확인 필요");
    const body = await openDrawer(root, "업체 02");
    const [item] = byTag(body.tree, "li").filter((li) => textOf(li).includes("근거 · "));
    const text = textOf(item);
    expect(text).toContain("근거 · 고객 카드 글 · 담당자 2 · 2026-10-05");
    expect(text).toContain("벤처인증 계약 완료");
    // 칩 한 번만 — 누가·언제 줄에는 이름을 또 쓰지 않는다.
    expect(text.split("자동 확정")).toHaveLength(2);
    expect(buttonsWith(body.tree, "기업인증제도 계약으로 확정")).toEqual([]);
    expect(buttonsWith(body.tree, "확정 풀기")).toHaveLength(mode === "admin" ? 1 : 0);
  });

  it("확정할 때 함께 본 근거를 모두 보이고, 확정 뒤 새 근거는 보이지 않는다", async () => {
    data = dashboard([autoCustomer({ certEvidence: [after, also, basis] })]);
    const text = textOf((await openDrawer(await open("admin"), "업체 02")).tree);
    expect(text).toContain("근거 · 고객 카드 글 · 담당자 2 · 2026-10-05");
    expect(text).toContain("근거 · 통합 DB 기업인증 탭 · 2026-10-20");
    expect(text).toContain("기업인증 탭 계약 2차");
    expect(text).not.toContain("메인비즈 진행");
  });

  it("「확정 풀기」는 그 줄을 뺀 목록만 보낸다 — 기억할 근거(certAutoSkip)는 서버가 정한다", async () => {
    data = dashboard([autoCustomer()]);
    const body = await openDrawer(await open("admin"), "업체 02");
    await body.click(buttonsWith(body.tree, "확정 풀기")[0]);
    expect(calls.at(-1)).toEqual({ url: STAFF.terms, method: "PUT", body: { customerKey: "b:2", version: 1, refundExempt: [] } });
  });

  it("사람이 푼 근거는 후보에서 빼고, 남은 근거의 날짜로 확정한다", async () => {
    const gone = { source: "cert-tab" as const, date: "2026-09-01", text: "기업인증 탭 계약 1차", author: "" };
    const skipped = terms("b:2", { version: 1, certAutoSkip: [certEvidenceKey(gone)] });
    // 푼 근거 하나뿐이면 칩도 후보 상자도 없다.
    data = dashboard([{ ...certCustomer, certEvidence: [gone], terms: skipped }]);
    const quiet = await open("admin");
    expect(textOf(quiet.tree)).not.toContain("기업인증 계약 확인 필요");
    expect(buttonsWith((await openDrawer(quiet, "업체 02")).tree, "기업인증제도 계약으로 확정")).toEqual([]);

    data = dashboard([{ ...certCustomer, certEvidence: [after, gone], terms: skipped }]);
    const root = await open("admin");
    expect(textOf(root.tree)).toContain("기업인증 계약 확인 필요");
    const body = await openDrawer(root, "업체 02");
    expect(textOf(body.tree)).toContain("메인비즈 진행");
    expect(textOf(body.tree)).not.toContain("기업인증 탭 계약 1차");
    await body.click(buttonsWith(body.tree, "기업인증제도 계약으로 확정")[0]);
    expect(calls.at(-1)?.body).toMatchObject({ refundExempt: [{ code: "cert-contract", date: "2026-12-01" }] });
  });

  it("파트너 — 서버가 비우지 못한 자동 근거가 와도 옆 창 확정 목록에 칩·글·쓴 사람을 그리지 않는다", async () => {
    data = dashboard([autoCustomer()]);
    const body = await openDrawer(await open("partner"), "업체 02");
    const text = textOf(body.tree);
    expect(text).toContain("기업인증제도 계약기준일 2026-10-05");
    for (const hidden of ["자동 확정", "벤처인증 계약 완료", "담당자 2", "고객 카드 글"]) expect(text).not.toContain(hidden);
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

  it("갈래 단추 묶음은 파트너만 「보기 고르기」 로 읽힌다(직원 화면은 예전 그대로)", async () => {
    const groups = (root: Root) =>
      findAll(root.tree, (n) => propOf(n, "role") === "group" && findAll(n, (c) => c.tag === "SegmentedControl").length === 1);
    const wrappers = (root: Root) =>
      findAll(root.tree, (n) => n.kids.some((c) => typeof c !== "string" && c.tag === "SegmentedControl")).map((n) => propOf(n, "className"));
    for (const mode of ["admin", "view"] as const) {
      const root = await open(mode);
      expect(groups(root)).toEqual([]);
      // 감싸는 칸이 하나 더 생기면 줄 높이가 바뀐다 — 머리 줄 바로 아래에 있어야 예전 모양이다.
      expect(wrappers(root)).toEqual(["flex flex-wrap items-center gap-3"]);
    }
    expect(labels(groups(await open("partner")))).toEqual(["보기 고르기"]);
  });

  it("고르기 상자를 고른 항목부터 열고 목록을 긴 항목에 맞춰 넓히는 것은 파트너만 켠다", async () => {
    for (const [mode, on] of [["admin", false], ["view", false], ["partner", true]] as const) {
      const root = await open(mode);
      const inList = named(root, "CustomSelect").filter((n) => propOf(n, "aria-label") !== "영업담당");
      await changeView(root, "sum");
      const inSummary = named(root, "CustomSelect");
      expect([inList.length, inSummary.length]).toEqual([2, 3]);
      for (const select of [...inList, ...inSummary]) {
        expect([propOf(select, "openAtSelected"), propOf(select, "listFitsContent")]).toEqual([on, on]);
      }
    }
  });

  it("승인 시안의 칸 폭·모서리·빈 글 색은 파트너만 바뀐다(직원 화면은 예전 그대로)", async () => {
    const classOf = (node: HostNode | undefined) => (node ? String(propOf(node, "className") ?? "") : "");
    for (const [mode, on] of [["admin", false], ["view", false], ["partner", true]] as const) {
      data = dashboard();
      const root = await open(mode);
      const cells = byTag(root.tree, "tr").filter((tr) => textOf(tr).includes("업체 01") && byTag(tr, "td").length > 1).slice(0, 1).flatMap((tr) => byTag(tr, "td"));
      expect(classOf(cells[11]).includes("min-w-[168px]")).toBe(on);
      expect(classOf(cells[7]).includes("leading-[18px]")).toBe(on);
      expect(classOf(cells[7]).includes("leading-snug")).toBe(!on);

      // 고르기 상자 — `cn` 이 부품 기본 모서리(rounded-xl)를 실제로 지우는지까지 본다.
      const inList = named(root, "CustomSelect");
      const search = byTag(root.tree, "input").find((n) => propOf(n, "aria-label") === "업체명 찾기")!;
      await root.act(() => (propOf(search, "onChange") as (e: unknown) => void)({ target: { value: "없는 업체" } }));
      expect(String(propOf(named(root, "EmptyState")[0], "className") ?? "").includes("text-wedly-t2")).toBe(on);
      await changeView(root, "sum");
      for (const select of [...inList, ...named(root, "CustomSelect")]) {
        // 올림·초점 테두리도 부품 기본(accent 계열)이 남지 않고 시안 값으로 바뀐다.
        const base = "h-10 rounded-xl focus:ring-2 focus:border-wedly-accent hover:border-wedly-accent/50";
        const control = cn(base, String(propOf(select, "controlClassName"))).split(" ");
        for (const old of base.split(" ").slice(1)) expect(control.includes(old)).toBe(!on);
        for (const name of ["rounded-[var(--radius-wedly-input)]", "hover:border-wedly-bd-blue", "focus-visible:ring-2", "focus-visible:ring-offset-2"]) {
          expect(control.includes(name)).toBe(on);
        }
      }
      const total = byTag(root.tree, "tr").find((tr) => textOf(tr).startsWith("합계"));
      expect(classOf(total)).toBe(`${on ? "bg-wedly-bg-page/70" : "bg-wedly-bg-gray/70"} font-bold`);
    }
  });

  it("업체명 찾기 칸은 파트너만 브라우저 자동 완성을 끈다(직원 화면은 예전 그대로)", async () => {
    for (const [mode, on] of [["admin", false], ["view", false], ["partner", true]] as const) {
      data = dashboard();
      const root = await open(mode);
      const search = byTag(root.tree, "input").find((n) => propOf(n, "aria-label") === "업체명 찾기")!;
      expect(propOf(search, "autoComplete")).toBe(on ? "off" : undefined);
    }
  });

  it("성과 모아 보기의 합계 금액·지난 일수 색과 고른 값 굵기·제목 아이콘은 파트너만 시안 값이다", async () => {
    const classOf = (node: HostNode | undefined) => String((node && propOf(node, "className")) ?? "");
    const td = "border-b border-wedly-bd/60 px-3 py-2.5 align-top text-wedly-sub";
    const num = "text-right tabular-nums whitespace-nowrap";
    for (const [mode, on] of [["admin", false], ["view", false], ["partner", true]] as const) {
      const stuck = outcome({ id: "o2", stage: "selected", receivedAt: null, selectedAt: "2026-08-01" });
      data = dashboard([{ ...fullCustomer, outcomes: [...fullCustomer.outcomes, stuck] }, certCustomer]);
      const root = await open(mode);
      await changeView(root, "sum");
      const total = byTag(byTag(root.tree, "tr").find((tr) => textOf(tr).startsWith("합계"))!, "td");
      const late = byTag(root.tree, "td").filter((cell) => /^\d+일$/.test(textOf(cell).trim()));
      expect(late.length).toBeGreaterThan(0);
      // 한 칸에 글자색이 둘이면 검정이 이겨 강조색이 안 보인다 — 파트너 칸은 색을 하나만 둔다.
      expect(classOf(total[2])).toBe(on ? `${td} text-wedly-accent-ink ${num}` : `${td} text-wedly-t1 ${num} text-wedly-accent-ink`);
      for (const cell of late) {
        expect(classOf(cell)).toBe(on ? `${td} text-wedly-gold-ink ${num} font-bold` : `${td} text-wedly-t1 ${num} font-bold text-wedly-gold-ink`);
      }
      for (const select of named(root, "CustomSelect")) {
        const control = cn("text-wedly-input", String(propOf(select, "controlClassName"))).split(" ");
        expect([control.includes("font-semibold"), control.includes("font-normal")]).toEqual([on, !on]);
      }
      for (const title of ["종류별", "30일 넘게 「수령 완료」로 안 바뀐 건"]) {
        const head = findAll(root.tree, (n) => n.tag === "div" && byTag(n, "h2").length === 1 && textOf(n).includes(title)).at(-1)!;
        expect(classOf(byTag(head, "svg")[0])).toBe(on ? "h-3.5 w-3.5" : "h-4 w-4");
      }
    }
  });

  it("옆 창의 성공보수 요율은 파트너만 테두리 칸에 이름·큰 비율·출처 순서로 나온다", async () => {
    const RATE_BOX = "rounded-xl border border-wedly-bd/60 px-3 py-2";
    for (const mode of ["admin", "view", "partner"] as const) {
      data = dashboard();
      const body = await openDrawer(await open(mode), "업체 01");
      const boxes = byTag(body.tree, "div").filter((d) => propOf(d, "className") === RATE_BOX);
      if (mode !== "partner") {
        expect(boxes).toEqual([]);
        continue;
      }
      expect(boxes.length).toBeGreaterThan(0);
      for (const box of boxes) {
        const lines = byTag(box, "p");
        expect(lines.map((p) => propOf(p, "className"))).toEqual([
          "text-wedly-hint font-medium text-wedly-t2",
          "mt-0.5 text-wedly-value font-bold tabular-nums text-wedly-t1",
          "text-wedly-hint text-wedly-muted",
        ]);
        expect(textOf(lines[1])).toMatch(/^\d+(\.\d+)?%$/);
        expect(textOf(lines[2])).toMatch(/요율/);
      }
    }
  });

  it("옆 창 닫기 그림과 계약서 판 간격은 파트너만 시안 모양이다", async () => {
    for (const [mode, on] of [["admin", false], ["view", false], ["partner", true]] as const) {
      data = dashboard();
      const root = await open(mode);
      const body = await openDrawer(root, "업체 01");
      const panel = named(root, "SidePanel")[0];
      expect([propOf(panel, "closeIcon") != null, propOf(panel, "closeClassName")]).toEqual([on, on ? "text-wedly-t2" : undefined]);
      const edition = findAll(body.tree, (n) => n.tag === "dd" && String(propOf(n, "className")).startsWith("flex flex-wrap items-center"));
      expect(edition.map((n) => propOf(n, "className"))).toContain(`flex flex-wrap items-center ${on ? "gap-1" : "gap-2"}`);
    }
  });

  it("옆 창의 빈 글은 파트너만 흐린 색 하나로 나온다(직원 화면은 예전 클래스 그대로)", async () => {
    for (const [mode, on] of [["admin", false], ["view", false], ["partner", true]] as const) {
      data = dashboard([{ ...certCustomer, outcomes: [], laborSettlements: [] }]);
      const body = await openDrawer(await open(mode), "업체 02");
      const empty = byTag(body.tree, "td").filter((td) => /(성과 줄|청구 기록|환불 요청)이 없습니다/.test(textOf(td)));
      expect(empty).toHaveLength(3);
      for (const td of empty) {
        const name = String(propOf(td, "className"));
        expect(name).toContain("text-wedly-muted");
        expect(name.includes("text-wedly-t1")).toBe(!on);
      }
    }
  });

  it("고객 귀책은 파트너만 파란 네모 안 흰 체크로, 직원은 예전 체크칸으로 보인다", async () => {
    for (const mode of ["admin", "view"] as const) {
      const staff = await openDrawer(await open(mode), "업체 01");
      const row = byTag(staff.tree, "label").find((label) => textOf(label).includes("나. 새 대출을 알리지 않음"))!;
      expect(byTag(row, "input").map((n) => [propOf(n, "type"), propOf(n, "checked")])).toEqual([["checkbox", true]]);
      expect(byTag(row, "svg")).toHaveLength(0);
      expect(byTag(staff.tree, "li").filter((li) => textOf(li).includes("나. 새 대출을 알리지 않음"))).toHaveLength(0);
    }
    const body = await openDrawer(await open("partner"), "업체 01");
    const fault = byTag(body.tree, "li").find((li) => textOf(li).includes("나. 새 대출을 알리지 않음"))!;
    const [box] = byTag(fault, "span");
    expect(propOf(box, "aria-hidden")).toBe("true");
    for (const name of ["h-4", "w-4", "rounded", "bg-wedly-accent", "text-white"]) expect(String(propOf(box, "className")).split(" ")).toContain(name);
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

  it("열 순서 — 계약일 뒤에 환불 판단·판단 근거·세부 내용이 오고, 「환불 대상 아님」 보기는 4칸만 빠진다. 빈 목록 안내는 그 폭을 덮는다(NO.918)", async () => {
    const full = [
      "업체명", "DB 구분", "영업담당", "담당", "계약일", "환불 판단", "판단 근거", "세부 내용",
      "1년 끝", "남은 일수", "계약금", "성과금액", "수령일", "진행 중", "성공보수", "성공보수 수금일",
    ];
    const compact = full.filter((h) => !["1년 끝", "남은 일수", "계약금", "진행 중"].includes(h));
    for (const mode of ["admin", "partner"] as const) {
      data = dashboard();
      const root = await open(mode);
      const table = () => byTag(root.tree, "table")[0];
      const rowCells = () => byTag(table(), "tr").filter((tr) => byTag(tr, "td").length > 1).map((tr) => byTag(tr, "td").length);
      const search = () => byTag(root.tree, "input").find((n) => propOf(n, "aria-label") === "업체명 찾기")!;
      const type = (value: string) => root.act(() => (propOf(search(), "onChange") as (e: unknown) => void)({ target: { value } }));
      const emptySpan = () => propOf(byTag(table(), "td")[0], "colSpan");

      expect(headsOf(table())).toEqual(full);
      expect(rowCells()).toEqual([full.length, full.length]);
      await type("없는 업체");
      expect(emptySpan()).toBe(full.length);
      await type("");

      await root.click(byTag(root.tree, "button").find((b) => textOf(b).startsWith("환불 대상 아님")));
      expect(headsOf(table())).toEqual(compact);
      expect(rowCells()).toEqual([compact.length]);
      await type("없는 업체");
      expect(emptySpan()).toBe(compact.length);
    }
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
    // 세부 내용 글은 서버가 감출 값을 비운 뒤 계산해 보낸다 — 그 묶음에는 판정 줄만 있는지 보고, 나머지 자리를 본다.
    const { details } = judgeCustomer(customerTermsOf(fullCustomer), effectiveOutcomesOf(fullCustomer), data.today, data.defaults);
    const [list] = findAll(body.tree, (n) => propOf(n, "data-testid") === "judgment-details");
    expect(textOf(list)).toBe(details.join(""));
    const rest = JSON.stringify(body.tree, (_key, value) =>
      typeof value === "function" || typeof value === "symbol" || (value as HostNode | null)?.props?.["data-testid"] === "judgment-details"
        ? undefined
        : value,
    );
    expect(rest).not.toContain("비밀-");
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
    const judged = { ...certCustomer, judgment: { ...own, details: ["서버가 계산한 근거"] } };
    data = dashboard([judged]);
    expect(textOf((await open("partner")).tree)).toContain("서버가 계산한 근거");
    data = dashboard([certCustomer]);
    expect(textOf((await open("partner")).tree)).toContain(own.details[0]);
  });

  it("옛 판 서버가 보낸 판정(칩·세부 줄 없음)은 화면에서 같은 함수로 다시 계산한다(NO.918)", async () => {
    const own = judgeCustomer(customerTermsOf(certCustomer), effectiveOutcomesOf(certCustomer), data.today, data.defaults);
    const old: Record<string, unknown> = { ...own, reason: "옛 서버 근거" };
    delete old.chips;
    delete old.details;
    data = dashboard([{ ...certCustomer, judgment: old } as unknown as typeof certCustomer]);
    const text = textOf((await open("partner")).tree);
    expect(text).toContain(own.details[0]);
    expect(text).not.toContain("옛 서버 근거");
  });

  it("성과 내역·판단 근거의 쉼표 금액을 아이폰에서 끊기지 않게 keep-number 로 묶는다", async () => {
    const own = judgeCustomer(customerTermsOf(certCustomer), effectiveOutcomesOf(certCustomer), data.today, data.defaults);
    const judged = {
      ...certCustomer,
      outcomes: [outcome({ amount: 50_000_000 })],
      judgment: {
        ...own,
        perfTotal: 50_000_000,
        perfByBucket: { ...own.perfByBucket, policy: 50_000_000 },
        details: ["확인 필요 1건(1,636,364원)은 확인 전"],
      },
    };
    data = dashboard([judged]);
    const tree = (await open("partner")).tree;
    const kept = findAll(tree, (n) => n.tag === "span" && propOf(n, "className") === "keep-number").map((n) => textOf(n));
    // 세부 내용 칸이 성과금액 칸보다 앞에 있다(NO.918).
    expect(kept).toEqual(["1,636,364원", "5,000만원"]);
  });
});

describe("환불이 끝난 업체의 안내(화면 검토 11/23)", () => {
  const FAULT_HINT = "하나라도 체크하면 「판단 보류(고객 귀책)」가 됩니다.";
  const claimAmount = (body: Root) => propOf(byTag(body.tree, "input").find((n) => propOf(n, "aria-label") === "청구 금액")!, "value");
  // 1년 안 성과 200만원(성공보수 있음), 청구 기록 없음 — 환불 여부만 다르다.
  const unpaid = (over: Parameters<typeof customer>[1] = {}) => customer("b:9", { companyName: "업체 09", outcomes: [outcome({ customerKey: "b:9" })], ...over });
  const claimed = { feeClaims: [{ id: "c9", claimedAt: "2026-09-01", amount: 10_000, paidAt: null, paidAmount: null, memo: "" }] };

  it("환불 전 업체 — 청구 전 칩·미리 채운 청구 금액·귀책 안내가 지금과 같다", async () => {
    data = dashboard([unpaid()]);
    const root = await open("admin");
    const fee = judgeCustomer(customerTermsOf(unpaid()), effectiveOutcomesOf(unpaid()), data.today, data.defaults).successFee;
    expect(fee).toBeGreaterThan(0);
    expect(textOf(root.tree)).toContain("청구 전");
    const body = await openDrawer(root, "업체 09");
    expect(claimAmount(body)).toBe(String(fee));
    expect(textOf(body.tree)).toContain(FAULT_HINT);
  });

  it("환불 완료 업체 — 청구 전 칩을 보이지 않고 청구 금액을 미리 채우지 않는다. 계산한 성공보수 금액은 남는다", async () => {
    data = dashboard([unpaid({ refundRecorded: true })]);
    const root = await open("admin");
    const text = textOf(root.tree);
    expect(text).toContain("환불 완료");
    expect(text).not.toContain("청구 전");
    const j = judgeCustomer(customerTermsOf(unpaid()), effectiveOutcomesOf(unpaid()), data.today, data.defaults);
    const row = byTag(root.tree, "tr").find((tr) => byTag(tr, "td").length > 1 && textOf(tr).includes("업체 09"))!;
    expect(textOf(row)).toContain(formatWon(j.successFee));
    const body = await openDrawer(root, "업체 09");
    expect(claimAmount(body)).toBe("");
  });

  it("환불 완료 업체라도 이미 청구한 기록은 「청구함」으로 그대로 보인다", async () => {
    data = dashboard([unpaid({ refundRecorded: true, terms: terms("b:9", claimed) })]);
    expect(textOf((await open("admin")).tree)).toContain("청구함");
  });

  it.each([
    ["환불 완료", unpaid({ refundRecorded: true }), "환불 완료"],
    ["환불 대상 아님", unpaid({ contractFee: 1_000_000 }), "환불 대상 아님"],
    ["계약금 없음", unpaid({ contractFee: null }), "판단 보류"],
  ])("귀책을 체크해도 판단이 안 바뀌는 업체(%s)는 안내문이 그렇게 말한다", async (_name, target, label) => {
    data = dashboard([target]);
    const text = textOf((await openDrawer(await open("admin"), "업체 09")).tree);
    expect(text).not.toContain(FAULT_HINT);
    expect(text).toContain(`귀책을 체크해도 지금 판단(${label})은 바뀌지 않습니다.`);
  });

  it("귀책을 이미 체크해 보류인 업체는 지금 안내 그대로다", async () => {
    data = dashboard([unpaid({ terms: terms("b:9", { faultChecked: true, faultReasons: ["na"] }) })]);
    expect(textOf((await openDrawer(await open("admin"), "업체 09")).tree)).toContain(FAULT_HINT);
  });
});
