// 「처음 맡은 사람에게 도움이 되나」(시안 perf-06) — 시안 글 · 빈 줄과 찬 줄 · 읽는 중 · 오류 · 권한 없음.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NewcomerEffect from "./NewcomerEffect";
import type { NewcomerReport } from "../../serve/policy-case/newcomer";
import { buttonsWith, byTag, find, findAll, jsonResponse, mountTree, textOf, type Root } from "../policy-deadline/test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

const ENDPOINT = "/api/newcomer";
const FEW = "아직 5건이 안 됩니다";
let asked: string[] = [];
let answer: () => Response | Promise<Response>;
const ok = (data: unknown) => () => jsonResponse({ success: true, data });
const report = (over: Partial<NewcomerReport> = {}): NewcomerReport => ({
  speed: [],
  speedSkipped: 0,
  applied: null,
  stuckAgain: null,
  used: { opened: 3, taken: 7 },
  ...over,
});

beforeEach(() => {
  asked = [];
  answer = ok(report());
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      return answer();
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const show = async () => {
  const root = mountTree(<NewcomerEffect endpoint={ENDPOINT} />);
  await root.settle();
  return root;
};
const screen = (root: Root) => textOf(root.tree);
const terms = (root: Root) => byTag(root.tree, "dt").map(textOf);
const values = (root: Root) => byTag(root.tree, "dd").map(textOf);

describe("perf-06 처음 맡은 사람", () => {
  it("시안의 글 전부 — 숫자가 없으면 「아직 5건이 안 됩니다」", async () => {
    const root = await show();
    expect(asked).toEqual([ENDPOINT]);
    expect(textOf(byTag(root.tree, "h2")[0])).toBe("처음 맡은 사람에게 도움이 되나");
    expect(screen(root)).toContain("처음 맡은 사람과 그 밖의 사람을 나란히 봅니다. 묶음마다 5건이 안 되면 숫자를 내지 않습니다.");
    expect(findAll(root.tree, (n) => n.tag === "span" && String(n.props.className).includes("bg-wedly-gold"))).toHaveLength(1);
    expect(terms(root)).toEqual(["단계 진행 속도", "신청으로 이어진 비율", "같은 곳에서 다시 막힘", "노하우가 쓰이나"]);
    expect(values(root)).toEqual([FEW, FEW, FEW, "비슷한 사례를 연 건 3건, 「푼 방법 가져오기」 7번"]);
    expect(screen(root)).toContain("「처음 맡은 사람」은 첫 건이 생긴 날부터 90일로 어림잡은 값입니다.");
    expect(screen(root)).not.toContain("영업일");
  });

  it("왼쪽 160px, 480px 아래면 한 칸", async () => {
    const root = await show();
    const list = String(byTag(root.tree, "dl")[0].props.className);
    expect(list).toContain("grid-cols-[160px_minmax(0,1fr)]");
    expect(list).toContain("max-[480px]:grid-cols-1");
  });

  it("숫자가 찬 줄 — 속도는 구간마다, 비율은 반올림", async () => {
    answer = ok(
      report({
        speed: [
          { from: "guided", to: "decided", newcomer: 3, others: 2 },
          { from: "decided", to: "applied", newcomer: 4.5, others: 4 },
          { from: "applied", to: "closed", newcomer: 20, others: 18 },
        ],
        speedSkipped: 2,
        applied: { newcomer: { count: 5, of: 12 }, others: { count: 18, of: 30 } },
        stuckAgain: { newcomer: { count: 3, of: 7 }, others: { count: 0, of: 5 } },
      }),
    );
    const root = await show();
    const [speed, applied, stuck] = byTag(root.tree, "dd");
    expect(byTag(speed, "p").map(textOf)).toEqual([
      "안내부터 고객 답까지: 처음 맡은 사람 3일, 그 밖 2일",
      "고객 답부터 신청까지: 처음 맡은 사람 4.5일, 그 밖 4일",
      "신청부터 결과까지: 처음 맡은 사람 20일, 그 밖 18일",
      "영업일로 센 가운데 값입니다. 날짜가 비거나 맞지 않아 2건은 뺐습니다.",
    ]);
    expect(textOf(applied)).toBe("처음 맡은 사람 12건 가운데 5건(42%), 그 밖 30건 가운데 18건(60%)");
    expect(textOf(stuck)).toBe("처음 맡은 사람 7건 가운데 3건(43%), 그 밖 5건 가운데 0건(0%)");
    expect(screen(root)).not.toContain(FEW);
  });

  it("뺀 건이 없으면 그 말이 없고, 구간이 없으면 영업일 말도 없다", async () => {
    answer = ok(report({ speed: [{ from: "guided", to: "decided", newcomer: 1, others: 1 }] }));
    const some = await show();
    expect(screen(some)).toContain("영업일로 센 가운데 값입니다.");
    expect(screen(some)).not.toContain("뺐습니다");
    answer = ok(report({ speedSkipped: 4 }));
    const none = await show();
    expect(values(none)[0]).toBe(FEW);
  });

  it("읽는 중에는 숫자 자리를 그리지 않는다", async () => {
    answer = () => new Promise<Response>(() => {});
    const root = await show();
    expect(screen(root)).toContain("불러오는 중입니다.");
    expect(screen(root)).not.toContain(FEW);
    expect(byTag(root.tree, "dl")).toHaveLength(0);
  });

  it("오류는 다시 불러오기 — 읽지 못한 것을 5건 미달로 보이지 않는다", async () => {
    const broken = [
      () => jsonResponse({ success: false, error: { code: "SERVER", message: "내부" } }, 500),
      ok({ speed: [] }),
      ok({ ...report(), applied: {} }),
      ok({ ...report(), used: {} }),
      ok({ ...report(), used: { opened: 1 } }),
      ok({ ...report(), speed: [{ from: "guided", to: "decided" }] }),
      ok({ ...report(), speed: [{ from: "guided", to: "없는 단계", newcomer: 1, others: 1 }] }),
      ok({ ...report(), applied: { newcomer: { count: 1, of: 0 }, others: { count: 1, of: 5 } } }),
      ok({ ...report(), stuckAgain: { newcomer: { count: 1, of: 5 }, others: {} } }),
      () => Promise.reject(new Error("끊김")),
    ];
    for (const reply of broken) {
      answer = reply;
      const root = await show();
      expect(screen(root)).toContain("자료를 불러오지 못했습니다");
      expect(screen(root)).not.toContain(FEW);
      answer = ok(report());
      const focused: string[] = [];
      vi.stubGlobal("document", { getElementById: (id: string) => ({ focus: () => focused.push(id) }) });
      await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
      const box = find(root.tree, (n) => n.props.id === focused[0]);
      expect(box?.props.tabIndex).toBe(-1);
      expect(focused).toHaveLength(1);
      expect(values(root)).toHaveLength(4);
      expect(screen(root)).not.toContain("자료를 불러오지 못했습니다");
    }
  });

  it("권한이 없으면 아무것도 그리지 않는다", async () => {
    for (const status of [403, 404]) {
      answer = () => jsonResponse({ success: false, error: { code: "FORBIDDEN", message: "안 됨" } }, status);
      const root = await show();
      expect(screen(root)).toBe("");
      expect(byTag(root.tree, "div")).toHaveLength(0);
    }
  });
});
