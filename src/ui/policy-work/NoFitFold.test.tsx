// 접힌 「안 맞는 …」 줄 — 0 이면 없고, 펼칠 때만 읽고, 실패를 빈 목록으로 보이지 않는다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

import { buttonsWith, jsonResponse, mountTree, textOf } from "../policy-deadline/test-kit";
import type { NoFitCounts, NoFitRow } from "../../serve/policy-work/types";
import { CaseBench } from "./CaseBench";
import { DutyBench } from "./DutyBench";
import { NoFitFold } from "./NoFitFold";
import { PolicyPanel } from "./PolicyPanel";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import type { NoFitTarget } from "./work-api";
import { policyRows } from "./work-rows";
import { company, duties, duty, policy, state, TODAY, work, workCase } from "./work.fixture";

const noFits: NoFitCounts = { companies: { c1: 2 }, policies: { b1: { 김담당: 1, 이담당: 2 } } };
const row = (over: Partial<NoFitRow> = {}): NoFitRow => ({
  customerKey: "c1",
  companyName: "가나다식품",
  owner: "김담당",
  bucketKey: "b1",
  title: "정책 하나",
  why: "직원 수가 기준보다 많습니다.",
  ...over,
});

const call = vi.fn<(url: string) => Promise<Response>>();
beforeEach(() => {
  call.mockReset();
  vi.stubGlobal("fetch", call);
});
afterEach(() => vi.unstubAllGlobals());

const answer = (rows: NoFitRow[]) => call.mockImplementation(async () => jsonResponse({ success: true, data: rows }));
const mount = (target: NoFitTarget, over: Partial<WorkView> = {}) =>
  mountTree(<NoFitFold view={viewOf({ endpoints: { work: "/api/work", noFits: "/api/no-fits" }, data: work({ noFits }), ...over })} target={target} />);

describe("NoFitFold", () => {
  it("접혀 있을 때는 숫자만 보이고 읽지 않는다", () => {
    const root = mount({ customer: "c1" });

    expect(textOf(root.tree)).toBe("안 맞는 정책 2건펼치기");
    expect(call).not.toHaveBeenCalled();
  });

  it("0건이거나 읽을 주소가 없는 앱이면 줄이 없다", () => {
    expect(textOf(mount({ customer: "c9" }).tree)).toBe("");
    expect(textOf(mount({ bucket: "b9" }).tree)).toBe("");
    expect(textOf(mount({ customer: "c1" }, { endpoints: { work: "/api/work" } }).tree)).toBe("");
  });

  it("고객사에서 펴면 정책 이름과 까닭이 나오고, 까닭을 못 찾은 줄도 남는다", async () => {
    answer([row(), row({ bucketKey: "b2", title: "정책 둘", why: null })]);
    const root = mount({ customer: "c1" });
    await root.click(buttonsWith(root.tree, /안 맞는 정책/)[0]);

    expect(call.mock.calls.map(([url]) => url)).toEqual(["/api/no-fits?customer=c1&scope=mine"]);
    expect(textOf(root.tree)).toBe("안 맞는 정책 2건접기정책 하나직원 수가 기준보다 많습니다.정책 둘까닭을 아직 불러오지 못했습니다.");
  });

  it("관리자가 담당자를 고르면 그 사람의 고객사만 세고 보인다", async () => {
    answer([row(), row({ customerKey: "c2", companyName: "라마바테크", owner: "이담당" })]);
    const viewer = { name: "박관리", manager: true };
    expect(textOf(mount({ bucket: "b1" }, { viewer }).tree)).toBe("안 맞는 고객사 3곳펼치기");

    const root = mount({ bucket: "b1" }, { viewer, state: state({ owner: "김담당" }) });
    await root.click(buttonsWith(root.tree, /안 맞는 고객사 1곳/)[0]);

    expect(call.mock.calls.map(([url]) => url)).toEqual(["/api/no-fits?bucket=b1&scope=all"]);
    expect(textOf(root.tree)).toContain("가나다식품");
    expect(textOf(root.tree)).not.toContain("라마바테크");
  });

  it("담당을 고르지 않았으면 고른 소속의 고객사만 펼친다", async () => {
    answer([row({ companyName: "위상사", owner: "손문기" }), row({ customerKey: "c2", companyName: "외상사", owner: "김외부" })]);
    const viewer = { name: "박관리", manager: true };
    const root = mount({ bucket: "b1" }, { viewer, state: state({ side: "external" }) });
    await root.click(buttonsWith(root.tree, /안 맞는 고객사/)[0]);
    expect(textOf(root.tree)).toContain("외상사");
    expect(textOf(root.tree)).not.toContain("위상사");
  });

  it("읽지 못하면 서버가 알려 준 까닭과 다시 불러오기가 나온다", async () => {
    call.mockImplementationOnce(async () => jsonResponse({ success: false, error: { message: "안 맞는 까닭을 읽지 못했습니다." } }, 500));
    const root = mount({ customer: "c1" });
    await root.click(buttonsWith(root.tree, /안 맞는 정책/)[0]);
    expect(textOf(root.tree)).toContain("안 맞는 까닭을 읽지 못했습니다.");

    answer([row()]);
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(textOf(root.tree)).toContain("정책 하나");
    expect(textOf(root.tree)).not.toContain("읽지 못했습니다");
  });
});

describe("펼쳐 둔 채 화면이 새로 읽힐 때", () => {
  const foldAt = (readAt: string) => (
    <NoFitFold view={viewOf({ endpoints: { work: "/api/work", noFits: "/api/no-fits" }, data: { ...work({ noFits }), readAt } })} target={{ customer: "c1" }} />
  );

  it("목록도 다시 읽고, 그사이 비었으면 빈칸 대신 까닭을 적는다", async () => {
    answer([row()]);
    const root = mountTree(foldAt("2026-12-24T00:00:00.000Z"));
    await root.click(buttonsWith(root.tree, /안 맞는 정책/)[0]);
    expect(textOf(root.tree)).toContain("정책 하나");

    answer([]);
    root.update(foldAt("2026-12-24T01:00:00.000Z"));
    await root.settle();
    expect(textOf(root.tree)).toContain("그사이 목록이 바뀌었습니다.");
    expect(call).toHaveBeenCalledTimes(2);
    expect(textOf(root.tree)).not.toContain("정책 하나");
  });
});

describe("안 맞는 줄이 놓이는 자리", () => {
  const item = workCase("c1", "b1", 3, "guided");
  const line = duty("d1", { kind: "basics", customerKey: "c1", bucketKey: null, dueOn: TODAY });
  const data = work({
    noFits,
    policies: [policy("b1"), policy("b2")],
    companies: [company("c1", "가나다식품", "김담당")],
    cases: [item, workCase("c1", "b2", 1, "found")],
    duties: duties([line]),
  });
  const view = (wide: boolean) => viewOf({ endpoints: { work: "/api/work", noFits: "/api/no-fits", duty: "/api/duty", journey: "/api/journey" }, data, wide });
  const bench = { done: null, after: null, nav: null, back: null, start: null };
  const steps = (text: string) => text.indexOf("3/6");

  it("정책 한 건 화면은 PC 에서 단계 앞, 휴대폰에서 단계와 적는 칸 뒤에 한 번만 나온다", () => {
    const at = (wide: boolean) => {
      const text = textOf(mountTree(<CaseBench view={view(wide)} item={item} duty={null} {...bench} />).tree);
      expect(text.split("안 맞는 정책 2건")).toHaveLength(2);
      return { fold: text.indexOf("안 맞는 정책 2건"), steps: steps(text), chooser: text.indexOf("이 고객사의 정책 2건") };
    };
    const pc = at(true);
    expect(pc.chooser).toBeGreaterThan(-1);
    expect(pc.chooser).toBeLessThan(pc.fold);
    expect(pc.fold).toBeLessThan(pc.steps);

    const phone = at(false);
    expect(phone.steps).toBeLessThan(phone.chooser);
    expect(phone.chooser).toBeLessThan(phone.fold);
  });

  it("할 일 화면은 해야 할 일 아래에 나온다", () => {
    const text = textOf(mountTree(<DutyBench view={view(true)} item={null} duty={line} {...bench} />).tree);
    expect(text.indexOf("해야 할 일")).toBeGreaterThan(-1);
    expect(text.indexOf("안 맞는 정책 2건")).toBeGreaterThan(text.indexOf("해야 할 일"));
  });

  it("정책 화면은 고객사 목록 아래에 나온다", () => {
    const shown = view(true);
    const row = policyRows(shown.index, shown.state, TODAY).flatMap((group) => group.rows).find(({ policy: shownPolicy }) => shownPolicy.bucketKey === "b1");
    const text = textOf(mountTree(<PolicyPanel view={shown} row={row!} nav={null} back={null} />).tree);
    expect(text.indexOf("가나다식품")).toBeGreaterThan(-1);
    expect(text.indexOf("안 맞는 고객사 3곳")).toBeGreaterThan(text.indexOf("가나다식품"));
  });
});
