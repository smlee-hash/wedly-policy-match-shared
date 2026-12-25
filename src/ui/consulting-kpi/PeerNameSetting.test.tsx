import { afterEach, describe, expect, it, vi } from "vitest";
import type { KpiPeerNames } from "../../serve/consulting-kpi/types";
import { buttonsWith, jsonResponse, mountTree, textOf, type HostNode } from "../policy-deadline/test-kit";
import PeerNameSetting from "./PeerNameSetting";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

const refuse = (message: string) => jsonResponse({ success: false, error: { message } }, 409);

/** 설정은 제외 이름과 한 줄에 함께 저장된다 — 읽을 때마다 판 번호가 오른다. */
function settings(over: { read?: () => Response | null; save?: () => Response | null } = {}) {
  let stored: KpiPeerNames = "real";
  let reads = 0;
  const saved: unknown[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { peerNames: KpiPeerNames };
      saved.push(body);
      const refused = over.save?.();
      if (refused) return refused;
      stored = body.peerNames;
    } else {
      reads += 1;
      const refused = over.read?.();
      if (refused) return refused;
    }
    return jsonResponse({ success: true, data: { names: ["가짜제외"], version: `v${reads}`, peerNames: stored } });
  });
  return saved;
}

async function draw() {
  const root = mountTree(<PeerNameSetting endpoint="/api/settings" />);
  await root.settle();
  return root;
}
const pressed = (tree: HostNode, name: string) => buttonsWith(tree, name)[0]?.props["aria-pressed"];

describe("다른 사람 이름 설정", () => {
  it("지금 값을 보이고, 고르면 다른 설정은 그대로 둔 채 저장한다", async () => {
    const saved = settings();
    const root = await draw();
    expect(pressed(root.tree, "실명")).toBe(true);
    await root.click(buttonsWith(root.tree, "실명")[0]);
    expect(saved).toEqual([]);

    await root.click(buttonsWith(root.tree, "별칭")[0]);
    await root.settle();
    expect(saved).toEqual([{ names: ["가짜제외"], baseVersion: "v2", peerNames: "alias" }]);
    expect(pressed(root.tree, "별칭")).toBe(true);
    expect(textOf(root.tree)).toContain("이름 표시를 바꿨습니다");
  });

  it("저장하지 못하면 고른 값은 그대로 두고 까닭을 보인다", async () => {
    settings({ save: () => refuse("다른 사람이 먼저 저장했습니다.") });
    const root = await draw();
    await root.click(buttonsWith(root.tree, "별칭")[0]);
    await root.settle();
    expect(pressed(root.tree, "실명")).toBe(true);
    expect(textOf(root.tree)).toContain("다른 사람이 먼저 저장했습니다.");
  });

  it("지금 값을 읽지 못하면 고를 수 없고, 다시 불러오면 보인다", async () => {
    let broken = true;
    settings({ read: () => (broken ? refuse("읽지 못함") : null) });
    const root = await draw();
    expect(buttonsWith(root.tree, "별칭")).toEqual([]);
    broken = false;
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    await root.settle();
    expect(pressed(root.tree, "실명")).toBe(true);
  });
});
