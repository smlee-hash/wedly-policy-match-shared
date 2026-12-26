// 「이 정책 노하우」(조각 C2 · C3) — 머리 · 막히는 곳 · 요령 · 결과 수 · 사례.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PolicyKnowhow, { type PolicyKnowhowProps } from "./PolicyKnowhow";
import { BUCKET, ENDPOINT, LINKS, caseView, plainPolicyData, policyData, tip, tipProposal } from "./test-data";
import type { KnowhowForPolicy } from "../../serve/policy-case/answer";
import type { ReadState } from "./use-knowhow";
import { buttonsWith, byTag, find, findAll, jsonResponse, mountTree, textOf, type HostNode, type Root } from "../policy-deadline/test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

let posted: Record<string, unknown>[] = [];
let answer: (body: Record<string, unknown>) => Response;
let focused: string[] = [];
beforeEach(() => {
  posted = [];
  focused = [];
  answer = () => jsonResponse({ success: true, data: { recorded: true } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      posted.push(body);
      return answer(body);
    }),
  );
  vi.stubGlobal("document", { getElementById: (id: string) => ({ focus: () => focused.push(id) }) });
});
afterEach(() => vi.unstubAllGlobals());

const reload = vi.fn();
const more = vi.fn();
const element = (state: ReadState<KnowhowForPolicy>, over: Partial<PolicyKnowhowProps> = {}, moreBusy = false, moreFailed = false) => (
  <PolicyKnowhow
    knowhow={{ state, reload, more, moreBusy, moreFailed }}
    endpoint={ENDPOINT}
    bucketKey={BUCKET}
    links={LINKS}
    onGo={() => {}}
    {...over}
  />
);
const ready = (data: KnowhowForPolicy): ReadState<KnowhowForPolicy> => ({ status: "ready", data });
const show = async (data: KnowhowForPolicy, over: Partial<PolicyKnowhowProps> = {}) => {
  reload.mockClear();
  more.mockClear();
  const root = mountTree(element(ready(data), over));
  await root.settle();
  return root;
};
const screen = (root: Root) => textOf(root.tree);
const links = (root: Root, text: string) => byTag(root.tree, "a").filter((a) => textOf(a).trim() === text);
const byId = (root: Root, id: string) => find(root.tree, (n) => n.props.id === id);
const rowWith = (root: Root, text: string) => byTag(root.tree, "li").find((li) => textOf(li).includes(text)) as HostNode;
const nextActions = (root: Root) =>
  byTag(root.tree, "a").filter((a) => ["이 정책 자료 열기", "옛 건에 돌아보기 남기기"].includes(textOf(a).trim()));
const clickLink = async (root: Root, node: HostNode | undefined) => {
  if (!node) throw new Error("누를 링크가 있어야 합니다.");
  await root.act(() => (node.props.onClick as (e: unknown) => void)({ preventDefault() {} }));
};
const click = (root: Root, text: string, within: HostNode = root.tree) => root.click(buttonsWith(within, text)[0]);

const BLOCKERS: KnowhowForPolicy["blockers"] = [
  { kind: "docs", label: "서류가 늦거나 모자람", count: 5, stages: ["applied"], solutions: [{ caseId: "1", text: "목록을 먼저 보냈습니다." }, { caseId: "2", text: "둘째 방법" }] },
  { kind: "agency", label: "기관 답 · 심사가 늦음", count: 3, stages: ["applied", "closed"], solutions: [{ caseId: "3", text: "창구에 물었습니다." }] },
  { kind: "finance", label: "체납에 걸림", count: 2, stages: [], solutions: [] },
  { kind: "other", label: "넷째 막힘", count: 1, stages: ["found"], solutions: [] },
];
const CASES = [
  caseView("가"),
  caseView("나", { bands: { industry: "음식·숙박" }, result: "dropped" }),
  caseView("다", { bands: {}, result: "rejected" }),
];
const full = (over: Partial<KnowhowForPolicy> = {}) => policyData({ blockers: BLOCKERS, cases: CASES, total: 6, ...over });

describe("c2-01 머리", () => {
  it("c2-01 끝난 건 · 마지막 갱신(한국 날짜) · 확인", async () => {
    const root = await show(full());
    expect(screen(root)).toContain("이 정책 노하우");
    expect(screen(root)).toContain("끝난 12건 기준 · 마지막 갱신 12/22 · 확인 12/23 홍길동 강사");
    expect(byTag(root.tree, "section")[0].props["aria-label"]).toBe("이 정책 노하우");
  });
  it("c2-01 app-02 건수가 없으면 있는 것만 잇는다", async () => {
    const root = await show(plainPolicyData({ cases: CASES, total: 6 }));
    expect(screen(root)).toContain("마지막 갱신 12/22 · 확인 12/23 홍길동 강사");
    expect(screen(root)).not.toContain("끝난 ");
  });
  it("c2-01 확인한 사람 이름이 없으면 날짜만 적는다", async () => {
    for (const checkedByName of [null, "", "  "]) {
      const head = { cases: 12, updatedAt: "2026-12-21T15:30:00.000Z", checkedAt: "2026-12-23", checkedByName };
      const root = await show(full({ head }));
      expect(textOf(byTag(root.tree, "p")[0])).toBe("끝난 12건 기준 · 마지막 갱신 12/22 · 확인 12/23");
    }
  });
});

describe("제목 차례 — 큰 제목(h2) 다음은 h3, 건너뛰지 않는다", () => {
  const levels = (root: Root) =>
    findAll(root.tree, (n) => /^h[1-6]$/.test(n.tag)).map((n) => Number(n.tag.slice(1)));

  it("제안 · 막히는 곳 · 요령 · 결과 · 사례가 모두 있을 때", async () => {
    const root = await show({ ...full(), proposals: [tipProposal("t1")], tips: [tip("가")] });
    expect(byTag(root.tree, "h3").map(textOf)).toContain("새 제안 1건");
    const got = levels(root);
    expect(got[0]).toBe(2);
    expect(got.length).toBeGreaterThanOrEqual(6);
    expect(new Set(got.slice(1))).toEqual(new Set([3]));
  });

  it("사례가 0건이라 다른 정책 사례를 보일 때와 읽는 중일 때", async () => {
    const near = await show(plainPolicyData({ total: 0, cases: [], others: [caseView("라", { policyTitle: "다른 정책" })] }));
    expect(screen(near)).toContain("다른 정책의 비슷한 사례");
    expect(new Set(levels(near).slice(1))).toEqual(new Set([3]));
    const loading = mountTree(element({ status: "loading" }));
    expect(new Set(levels(loading))).toEqual(new Set([3]));
  });
});

describe("c2-02 · c2-03 막히는 곳과 요령", () => {
  it("c2-02 많아야 셋 · 건수 · 주로 단계 · 푼 방법 하나", async () => {
    const root = await show(full());
    const text = screen(root);
    expect(text).toContain("자주 막히는 곳");
    expect(text).toContain("서류가 늦거나 모자람 · 12건 가운데 5건 · 주로 「신청」 단계");
    expect(text).toContain("기관 답 · 심사가 늦음 · 12건 가운데 3건 · 주로 「신청」·「결과」 단계");
    expect(textOf(rowWith(root, "체납에 걸림"))).toBe("체납에 걸림 · 12건 가운데 2건");
    expect(text).toContain("푼 방법: 목록을 먼저 보냈습니다.");
    expect(text).not.toContain("둘째 방법");
    expect(text).not.toContain("넷째 막힘");
  });
  it("c2-02 app-02 건수 없는 답은 「주로 …」만", async () => {
    const bare = [{ kind: "docs" as const, label: "서류가 늦거나 모자람", stages: ["applied" as const], solutions: [] }];
    const root = await show(plainPolicyData({ blockers: bare, cases: CASES, total: 6 }));
    expect(screen(root)).toContain("서류가 늦거나 모자람 · 주로 「신청」 단계");
    expect(screen(root)).not.toContain("건 가운데");
  });
  it("c2-02 막히는 곳이 없으면 그 부분이 없다", async () => {
    for (const blockers of [null, []]) {
      const root = await show(full({ blockers }));
      expect(screen(root)).not.toContain("자주 막히는 곳");
    }
  });
  it("c2-03 요령 많아야 다섯 · 「확인됨」 · 「이 요령 안 맞아요」", async () => {
    const tips = ["1", "2", "3", "4", "5", "6"].map((n) => tip(`t${n}`));
    const root = await show(full({ tips }));
    expect(screen(root)).toContain("다음에 쓸 요령");
    expect(screen(root)).toContain("t5 요령 문장");
    expect(screen(root)).not.toContain("t6 요령 문장");
    expect(textOf(rowWith(root, "t1 요령 문장"))).toContain("확인됨");
    expect(buttonsWith(rowWith(root, "t1 요령 문장"), "이 요령 안 맞아요")).toHaveLength(1);
    expect(screen(root)).not.toContain("쓰지 마세요");
  });
});

describe("c2-04 · c2-05 이 요령 안 맞아요", () => {
  const flagged = tip("t1", { status: "recheck", flaggedByMe: true, flaggedAt: "2026-12-23T20:00:00.000Z", version: 2 });

  it("c2-04 누르면 「확인 중」 · 내 것은 되돌리기 · 담당자 안내 · 다시 읽기", async () => {
    const root = await show(plainPolicyData({ tips: [tip("t1")], cases: CASES, total: 6 }));
    answer = () => jsonResponse({ success: true, data: { tip: flagged } });
    await click(root, "이 요령 안 맞아요");
    expect(posted).toEqual([{ action: "flag", tipId: "t1", version: 1 }]);
    const row = rowWith(root, "t1 요령 문장");
    expect(textOf(row)).toContain("확인 중");
    expect(textOf(row)).toContain("관리자 · 강사가 다시 봅니다");
    expect(textOf(row)).not.toContain("부터");
    expect(textOf(row)).toContain("「확인됨」으로 바뀔 때까지 이 요령은 쓰지 마세요.");
    expect(find(row, (n) => n.props.role === "status")).toMatchObject({ tag: "span" });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(byId(root, focused.at(-1) as string)).toBe(buttonsWith(row, "되돌리기")[0]);
  });
  it("c2-04 되돌리면 「확인됨」", async () => {
    const root = await show(plainPolicyData({ tips: [flagged] }));
    answer = () => jsonResponse({ success: true, data: { tip: tip("t1", { version: 3 }) } });
    await click(root, "되돌리기");
    expect(posted).toEqual([{ action: "unflag", tipId: "t1" }]);
    expect(textOf(rowWith(root, "t1 요령 문장"))).toContain("확인됨");
    expect(screen(root)).not.toContain("확인 중");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(byId(root, focused.at(-1) as string)).toBe(buttonsWith(root.tree, "이 요령 안 맞아요")[0]);
  });
  it("c2-04 남이 먼저 누른 것으로 답이 오면 단추가 사라지므로 그 줄로 초점", async () => {
    const root = await show(plainPolicyData({ tips: [tip("t1")] }));
    const theirs = tip("t1", { status: "recheck", flaggedAt: "2026-12-23T20:00:00.000Z", version: 2 });
    answer = () => jsonResponse({ success: true, data: { tip: theirs } });
    await click(root, "이 요령 안 맞아요");
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(0);
    const row = byId(root, focused.at(-1) as string);
    expect(row).toBe(rowWith(root, "t1 요령 문장"));
    expect(row?.props.tabIndex).toBe(-1);
  });
  it("c2-04 남이 누른 것은 날짜부터(한국 날짜) · 되돌리기 없음", async () => {
    const theirs = tip("t1", { status: "recheck", flaggedAt: "2026-12-23T20:00:00.000Z" });
    const root = await show(plainPolicyData({ tips: [theirs] }));
    expect(screen(root)).toContain("관리자 · 강사가 다시 봅니다 · 12/24부터");
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(0);
    expect(buttonsWith(root.tree, "이 요령 안 맞아요")).toHaveLength(0);
  });
  it("c2-05 관리자(제안 칸이 있는 사람)에게는 정할 자리를 말한다", async () => {
    const root = await show(policyData({ tips: [flagged], proposals: [] }));
    expect(screen(root)).toContain("위 「새 제안」에서 「반영」이나 「버림」을 누르면 「확인됨」으로 바뀝니다. 그때까지 이 요령은 쓰지 마세요.");
    expect(screen(root)).not.toContain("「확인됨」으로 바뀔 때까지");
  });
  it("c2-05 app-01 제안 칸이 없으면 관리자 안내와 「새 제안」이 없다", async () => {
    const root = await show(plainPolicyData({ tips: [flagged] }));
    expect(screen(root)).toContain("「확인됨」으로 바뀔 때까지 이 요령은 쓰지 마세요.");
    expect(screen(root)).not.toContain("새 제안");
  });
  it("c2-04 누르지 못하면 서버 말을 그 줄에 보이고 409 면 다시 읽는다", async () => {
    const root = await show(plainPolicyData({ tips: [tip("t1")] }));
    answer = () => jsonResponse({ success: false, error: { code: "CONFLICT", message: "그사이 다른 사람이 고쳤습니다." } }, 409);
    await click(root, "이 요령 안 맞아요");
    const alert = find(rowWith(root, "t1 요령 문장"), (n) => n.props.role === "alert") as HostNode;
    expect(textOf(alert)).toBe("그사이 다른 사람이 고쳤습니다.");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(textOf(rowWith(root, "t1 요령 문장"))).toContain("확인됨");
  });
  it("c2-04 500 이면 다시 눌러 달라 하고 두 번 눌러도 한 번만 보낸다", async () => {
    const root = await show(plainPolicyData({ tips: [tip("t1")] }));
    answer = () => jsonResponse({ success: false, error: { code: "SERVER", message: "내부" } }, 500);
    const button = buttonsWith(root.tree, "이 요령 안 맞아요")[0];
    const press = button.props.onClick as () => void;
    await root.act(() => {
      press();
      press();
    });
    expect(posted).toHaveLength(1);
    expect(screen(root)).toContain("저장하지 못했습니다. 다시 눌러 주세요.");
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("c2-11 · c2-12 · c2-13 결과 수 · 사례 · 자료", () => {
  it("c2-11 끝난 건의 결과", async () => {
    const root = await show(full());
    const text = screen(root);
    expect(text).toContain("끝난 12건의 결과");
    expect(text).toContain("선정7건");
    expect(text).toContain("탈락3건. 요건이 안 맞음 2건, 예산이 먼저 끝남 1건");
    expect(text).toContain("포기1건");
    expect(text).toContain("신청 안 함1건");
  });
  it("c2-11 덧붙임 이유를 안 적은 탈락", async () => {
    const root = await show(full({ rejectUnknown: 2 }));
    expect(screen(root)).toContain("요건이 안 맞음 2건, 예산이 먼저 끝남 1건, 이유를 안 적음 2건");
  });
  it("c2-11 app-02 perm-06 건수가 없으면 결과 부분이 없다", async () => {
    const root = await show(plainPolicyData({ cases: CASES, total: 6 }));
    expect(screen(root)).not.toContain("의 결과");
    expect(screen(root)).not.toContain("신청 안 함");
    for (const word of ["건 가운데", "undefined", "NaN", "새 제안", "돌아보기 "]) expect(screen(root)).not.toContain(word);
  });
  it("c2-12 사례 N건 · 확인한 글만 · 접고 펼치기 · 업종", async () => {
    const root = await show(full());
    expect(screen(root)).toContain("사례 6건");
    expect(screen(root)).toContain("끝난 12건 가운데 관리자 · 강사가 확인한 글만 보입니다.");
    const toggle = () => buttonsWith(root.tree, /^사례 (보기|접기)$/)[0];
    const list = () => byId(root, toggle().props["aria-controls"] as string) as HostNode;
    expect(textOf(toggle())).toBe("사례 보기");
    expect(toggle().props["aria-expanded"]).toBe(false);
    expect(list().props.hidden).toBe(true);
    await root.click(toggle());
    expect(textOf(toggle())).toBe("사례 접기");
    expect(toggle().props["aria-expanded"]).toBe(true);
    expect(list().props.hidden).toBe(false);
    const rows = byTag(list(), "li").map(textOf);
    expect(rows[0]).toContain("선정제조업");
    expect(rows[1]).toContain("포기음식·숙박업");
    expect(rows[2]).toContain("탈락막힌 점");
    await root.click(toggle());
    expect(list().props.hidden).toBe(true);
  });
  it("c2-12 app-02 컨설턴트 앱 글", async () => {
    const root = await show(plainPolicyData({ cases: CASES, total: 6 }));
    expect(screen(root)).toContain("관리자 · 강사가 확인한 글만 보입니다.");
    expect(screen(root)).not.toContain("가운데");
  });
  it("c2-12 「사례 더 보기 · N건」은 more 를 부르고, 읽는 동안 막힌다", async () => {
    const root = await show(full({ total: 23 }), { openCases: true });
    await click(root, "사례 더 보기 · 20건");
    expect(more).toHaveBeenCalledTimes(1);
    root.update(element(ready(full({ total: 23 })), { openCases: true }, true));
    await root.settle();
    expect(buttonsWith(root.tree, "사례 더 보기 · 20건")[0].props.disabled).toBe(true);
  });
  it("사례를 더 읽지 못하면 단추 옆에 말한다", async () => {
    const root = await show(full({ total: 23 }), { openCases: true });
    expect(screen(root)).not.toContain("사례를 더 불러오지 못했습니다.");
    root.update(element(ready(full({ total: 23 })), { openCases: true }, false, true));
    await root.settle();
    const said = byTag(root.tree, "span").filter((n) => n.props.role === "alert").map(textOf);
    expect(said).toContain("사례를 더 불러오지 못했습니다. 다시 눌러 주세요.");
  });
  describe("「사례 더 보기」를 누른 뒤의 초점", () => {
    const many = (count: number) => full({ total: 23, cases: Array.from({ length: count }, (_, i) => caseView(`m${i}`)) });
    const frame = (count: number, busy = false, failed = false) => element(ready(many(count)), { openCases: true }, busy, failed);
    const press = async () => {
      const root = await show(many(3), { openCases: true });
      focused = [];
      await root.click(buttonsWith(root.tree, /^사례 더 보기/)[0]);
      expect(more).toHaveBeenCalledTimes(1);
      root.update(frame(3, true));
      await root.settle();
      expect(focused).toEqual([]);
      return root;
    };
    it("늘었으면 새로 붙은 첫 사례로", async () => {
      const root = await press();
      root.update(frame(6));
      await root.settle();
      expect(focused).toHaveLength(1);
      const row = byId(root, focused[0]) as HostNode;
      expect(row.tag).toBe("li");
      expect(row.props.tabIndex).toBe(-1);
      expect(textOf(row)).toBe(textOf(rowWith(root, "m3")));
      root.update(frame(9));
      await root.settle();
      expect(focused).toHaveLength(1);
    });
    it("못 읽었으면 다시 누를 수 있게 그 단추로", async () => {
      const root = await press();
      root.update(frame(3, false, true));
      await root.settle();
      expect(focused).toHaveLength(1);
      expect(byId(root, focused[0])).toBe(buttonsWith(root.tree, /^사례 더 보기/)[0]);
    });
    it("그사이 다른 칸으로 옮겨 갔으면 빼앗지 않는다", async () => {
      const root = await press();
      vi.stubGlobal("document", { activeElement: { id: "memo" }, getElementById: (id: string) => ({ focus: () => focused.push(id) }) });
      root.update(frame(6));
      await root.settle();
      expect(focused).toEqual([]);
    });
  });
  it("c1-06 openCases 면 펼친 채 시작하고 opened 를 한 번 보낸다", async () => {
    const root = await show(full(), { openCases: true });
    expect(textOf(buttonsWith(root.tree, /^사례 (보기|접기)$/)[0])).toBe("사례 접기");
    await click(root, "사례 접기");
    await click(root, "사례 보기");
    expect(posted).toEqual([{ action: "opened", bucket: BUCKET }]);
  });
  it("펼치기 전에는 opened 를 보내지 않는다", async () => {
    await show(full());
    expect(posted).toEqual([]);
  });
  it("c2-13 이 정책 자료 열기", async () => {
    const onGo = vi.fn();
    const root = await show(full(), { onGo });
    expect(screen(root)).toContain("요건과 절차를 처음부터 읽으려면");
    await clickLink(root, links(root, "이 정책 자료 열기")[0]);
    expect(onGo).toHaveBeenCalledWith({ slot: "C2", tab: "doc", bucket: BUCKET, href: LINKS.doc });
  });
  it("c2-13 app-01 자료를 이 화면 안에서 열면 주소 없는 단추 — 열 자료가 없으면 안내 줄째 없다", async () => {
    const onGo = vi.fn();
    const root = await show(full(), { onGo, links: { ...LINKS, doc: null, docHere: true } });
    expect(screen(root)).toContain("요건과 절차를 처음부터 읽으려면");
    await click(root, "이 정책 자료 열기");
    expect(onGo).toHaveBeenCalledWith({ slot: "C2", tab: "doc", bucket: BUCKET, href: null });
    const none = await show(full(), { links: { ...LINKS, doc: null } });
    expect(screen(none)).not.toContain("요건과 절차를 처음부터 읽으려면");
  });
});

describe("c3 사례 자리", () => {
  it("c3-01 c3-06 0건 · 돌아보기를 볼 수 있으면 단추는 「옛 건에 돌아보기 남기기」 하나", async () => {
    const onGo = vi.fn();
    const root = await show(policyData(), { onGo });
    expect(screen(root)).toContain("아직 이 정책의 사례가 없습니다");
    expect(screen(root)).toContain("끝난 건에 돌아보기를 남기면 여기에 첫 사례가 생깁니다.");
    expect(screen(root)).not.toContain("요건과 절차를");
    expect(nextActions(root).map((a) => textOf(a))).toEqual(["옛 건에 돌아보기 남기기"]);
    await clickLink(root, nextActions(root)[0]);
    expect(onGo).toHaveBeenCalledWith({ slot: "C3", tab: "policy", bucket: BUCKET, filter: "no-review", href: LINKS.noReview });
  });
  it("c3-06 app-01 볼 수 없으면 맨 아래 「이 정책 자료 열기」 하나", async () => {
    const root = await show(plainPolicyData(), { links: { ...LINKS, noReview: null } });
    expect(screen(root)).toContain("요건과 절차를 처음부터 읽으려면");
    expect(nextActions(root).map((a) => textOf(a))).toEqual(["이 정책 자료 열기"]);
  });
  it("c3-01 다른 정책 사례는 정책 이름과 함께, 잘리면 가운데 몇 건", async () => {
    const near = caseView("n", { policyTitle: "고용 장려금", same: ["분야", "기관"], result: "rejected", bands: { industry: "제조" } });
    const one = await show(policyData({ others: [near] }));
    for (const part of ["다른 정책의 비슷한 사례 1건", "탈락", "고용 장려금", "같은 점: 분야 · 기관", near.blocker, near.solution]) {
      expect(screen(one)).toContain(part);
    }
    // 업종을 「같은 점」 옆에 두면 업종도 같다는 뜻으로 읽힌다.
    expect(screen(one)).not.toContain("제조");
    // 서버가 아직 옛 판이면 같은 점이 비어 온다. 값 없는 「같은 점:」을 그리지 않는다.
    expect(screen(await show(policyData({ others: [{ ...near, same: [] }] })))).not.toContain("같은 점");
    // 분야나 기관을 모르는 정책은 서버가 빈 목록을 준다.
    expect(screen(await show(policyData({ others: [] })))).not.toContain("비슷한 사례");
    const cut = await show(policyData({ others: [near], othersMore: 4 }));
    expect(screen(cut)).toContain("다른 정책의 비슷한 사례 5건 가운데 1건");
  });
  it("c3-02 1~2건이면 글을 바로 보이고, 막히는 곳을 셀 수 없을 때만 3건 말", async () => {
    const few = await show(policyData({ blockers: null, cases: [CASES[0]], total: 1 }));
    expect(screen(few)).toContain("3건이 모이면 자주 막히는 곳을 셉니다");
    expect(screen(few)).toContain("가 막힌 글");
    expect(buttonsWith(few.tree, /^사례 (보기|접기)$/)).toHaveLength(0);
    expect(nextActions(few).map((a) => textOf(a))).toEqual(["이 정책 자료 열기"]);
    const counted = await show(policyData({ blockers: [], cases: [CASES[0]], total: 1 }));
    expect(screen(counted)).not.toContain("3건이 모이면");
  });
  it("c3-03 c3-04 c3-05 읽는 중 · 오류 · 권한 없음은 전체가 그 상태", async () => {
    reload.mockClear();
    const loading = mountTree(element({ status: "loading" }));
    await loading.settle();
    expect(screen(loading)).toContain("사례를 불러오는 중입니다. 다른 칸은 지금 쓸 수 있습니다.");
    const failed = mountTree(element({ status: "error" }));
    await failed.settle();
    expect(screen(failed)).toContain("사례를 불러오지 못했습니다");
    await click(failed, "다시 불러오기");
    expect(byId(failed, focused.at(-1) as string)).toBe(byTag(failed.tree, "section")[0]);
    expect(byTag(failed.tree, "section")[0].props.tabIndex).toBe(-1);
    expect(reload).toHaveBeenCalledTimes(1);
    const denied = mountTree(element({ status: "denied" }));
    await denied.settle();
    expect(screen(denied)).toContain("이 정책의 사례를 볼 권한이 없습니다");
    expect(links(denied, "내 고객사 목록 보기")).toHaveLength(1);
    for (const root of [loading, failed, denied]) {
      expect(screen(root)).not.toContain("요건과 절차를");
      expect(nextActions(root)).toHaveLength(0);
      expect(findAll(root.tree, (n) => n.tag === "h2")).toHaveLength(0);
    }
  });
});
