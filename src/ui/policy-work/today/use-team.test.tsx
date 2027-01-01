import { afterEach, describe, expect, it, vi } from "vitest";
import { find, jsonResponse, mountTree, type Root } from "../../policy-deadline/test-kit";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { state, work } from "../work.fixture";
import type { WorkState } from "../work-state";
import { useTeamMoney, type TeamMoney } from "./use-team";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

const FEES = {
  month: "2026-12",
  mine: null,
  share: null,
  // 손문기 · 배보라가 함께 맡은 고객 한 곳(10)은 두 줄에 모두 든다.
  admin: { total: 30, undated: 7, rows: [{ name: "김외부", amount: 20 }, { name: "손문기", amount: 10 }, { name: "배보라", amount: 10 }] },
};
const SIDES = { wedly: { amount: 10, undated: 3 }, external: { amount: 20, undated: 4 } };

function Money({ view }: { view: WorkView }) {
  return <output data-money={useTeamMoney(view)} />;
}
const money = (root: Root) => find(root.tree, (node) => node.tag === "output")!.props["data-money"] as TeamMoney;

const view = (patch: Partial<WorkState> = {}, readAt?: string) =>
  viewOf({ endpoints: { work: "/api/work", kpi: { read: "/api/kpi", todo: "/api/kpi/todo" } }, data: work(readAt ? { readAt } : {}), state: state(patch) });

async function mount(first: WorkView, sides: typeof SIDES | null = SIDES) {
  const feeMonth = { ...FEES, admin: { ...FEES.admin, ...(sides && { sides }) } };
  const fetchMock = vi.fn(async () => jsonResponse({ success: true, data: { feeMonth, peers: [] } }));
  vi.stubGlobal("fetch", fetchMock);
  const root = mountTree(<Money view={first} />);
  await root.settle();
  const show = async (next: WorkView) => {
    root.update(<Money view={next} />);
    await root.settle();
  };
  return { root, show, fetchMock };
}

describe("useTeamMoney — 컨설턴트 소속", () => {
  it("고른 소속의 줄만 남기고, 합계는 담당이 둘인 고객을 한 번만 센 값을 쓴다", async () => {
    const { root, show } = await mount(view({ side: "external" }));
    expect(money(root).fees).toEqual({ total: 20, undated: 4, rows: [{ name: "김외부", amount: 20 }] });
    await show(view({ side: "wedly" }));
    expect(money(root).fees).toEqual({ total: 10, undated: 3, rows: [{ name: "손문기", amount: 10 }, { name: "배보라", amount: 10 }] });
    await show(view({ side: "all" }));
    expect(money(root).fees).toEqual(FEES.admin);
    await show(view({ side: "external", owner: "손문기" }));
    expect(money(root).fees).toEqual(FEES.admin);
  });

  it("소속별 합계가 아직 안 모였으면 줄을 더하지 않고 모른다고 둔다", async () => {
    const { root } = await mount(view({ side: "wedly" }), null);
    expect(money(root).fees).toMatchObject({ total: null, undated: 0 });
    expect(money(root).fees!.rows).toHaveLength(2);
  });

  it("소속만 바꾸면 다시 읽지 않고, 자료를 새로 읽으면 다시 읽는다", async () => {
    const { show, fetchMock } = await mount(view({ side: "wedly" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await show(view({ side: "external" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await show(view({ side: "external" }, "2026-12-24T01:00:00.000Z"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
