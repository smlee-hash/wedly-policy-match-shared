// 4 · 5 · 6단계에 무엇이 어떤 차례로 놓이는가, 언제 적는 칸을 감추는가.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

import { createElement, type FunctionComponent } from "react";
import type { JourneyView, Suggestion } from "../../serve/policy-journey/read";
import type { WorkCase } from "../../serve/policy-work/types";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import { buttonsWith, byTag, find, findAll, jsonResponse, mountTree, textOf } from "../policy-deadline/test-kit";
import type { SlotProps, WorkMain } from "../policy-work/screen-types";
import { journeyView, outcomeView, slotOf, unlinked, URLS, viewRow } from "./case.fixture";
import { doc, tracked } from "./docs/docs.fixture";
import { policyJourneySlots } from "./index";

afterEach(() => vi.unstubAllGlobals());

const slots = policyJourneySlots(URLS);
const LINK: Suggestion = { kind: "link", key: "outcome:o9", outcome: unlinked({ id: "o9" }) };
const FILE: Suggestion = { kind: "evidence", key: "files:u1", fileId: "u1", fileName: "통보서_예시.pdf", uploadedOn: "2026-12-24" };
const REVIEW = { version: 1, blockerKinds: ["docs"], tip: "미리 받아 둔다" };
const APPLIED = { stage: "applied" as const, appliedAt: new Date("2026-12-18T10:00:00+09:00"), outcome: outcomeView() };
const LOST = { ...APPLIED, stage: "closed" as const, result: "rejected" as const, closedAt: new Date("2026-12-24T10:00:00+09:00") };

/** 이 고객의 서류 — 받아야 할 것 하나. */
const DOCS: BriefCompanyDocs = {
  customerKey: "c1",
  companyName: "한빛테크",
  files: "ok",
  items: tracked([doc("b", "재무제표")]),
  unknownFiles: 0,
  ready: { due: null, pace: "open", total: 0, done: 0, left: 0 },
};

async function open(stage: 4 | 5 | 6, view: JourneyView | Response, item: Partial<WorkCase> = {}, answers: Response[] = []) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return answers.shift() ?? jsonResponse({ success: true, data: { version: 2, eventIds: ["e1"] } });
    }
    if (!url.startsWith(URLS.journey)) return jsonResponse({ success: true, data: { brief: {}, companies: [], company: DOCS, plan: null } });
    return view instanceof Response ? view.clone() : jsonResponse({ success: true, data: view });
  });
  const mains: (WorkMain | null)[] = [];
  const slot = slotOf({ stage, version: 1, ...item }, { stage, onMain: (main) => void mains.push(main), onOpenList: () => {} });
  const root = mountTree(createElement(slots.stages?.[stage] as FunctionComponent<SlotProps>, slot));
  await root.settle();
  return { root, sent, text: () => textOf(root.tree), main: () => mains.at(-1) ?? null };
}

/** 글이 이 차례로 놓였는가. */
function inOrder(text: string, ...parts: string[]) {
  const places = parts.map((part) => text.indexOf(part));
  expect(places.every((at) => at >= 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
}

const deny = (status: number) => jsonResponse({ success: false, error: { code: "X", message: "없음" } }, status);

describe("놓는 차례", () => {
  it("신청: 잇기 물음 → 적는 칸", async () => {
    const { text, main } = await open(4, journeyView(viewRow({ suggestion: LINK })));
    inOrder(text(), "이 신청 기록이 이 정책의 것인가요?", "신청했나요?");
    expect(main()?.why).toBe("접수증 파일이나 접수 번호를 넣어야 신청으로 바뀝니다.");
  });

  it("결과: 파일 물음 → 「신청함」 줄 → 결과 물음", async () => {
    const { text } = await open(5, journeyView(viewRow({ ...APPLIED, suggestion: FILE })));
    inOrder(text(), "새로 올라온 파일이 선정 통보서인가요?", "결과 통보를 받으면 아래에 남깁니다.", "결과가 나왔나요?");
  });

  it("돌아보기: 결과 줄 → 적는 칸", async () => {
    const { text, main } = await open(6, journeyView(viewRow(LOST)), { place: "lost", result: "rejected" });
    inOrder(text(), "탈락", "다음에는 어떻게 하면 좋을까요?");
    expect(main()?.label).toBe("저장하고 끝내기");
  });

  it("결과를 이미 고르고 있으면 파일 물음을 거둔다", async () => {
    const { root, text } = await open(5, journeyView(viewRow({ ...APPLIED, suggestion: FILE })));
    await root.click(buttonsWith(root.tree, "탈락")[0]);
    expect(text()).not.toContain("선정 통보서인가요?");
  });

  it("앞 단계를 미리 볼 때는 잇기 물음을 되풀이하지 않는다", async () => {
    const { text } = await open(4, journeyView(viewRow({ suggestion: LINK })), { stage: 3 });
    expect(text()).not.toContain("이 정책의 것인가요?");
    expect(text()).toContain("신청했나요?");
  });
});

describe("적을 수 없는 사람", () => {
  it.each([
    [4, "이 건에 신청을 적을 권한이 없습니다."],
    [5, "이 건의 결과를 적을 권한이 없습니다."],
    [6, "이 건의 돌아보기를 적을 권한이 없습니다."],
  ] as const)("볼 수도 없는 건 — %i단계", async (stage, why) => {
    const { root, text, main } = await open(stage, deny(403));
    expect(text()).toContain(`보기만 할 수 있음${why}`);
    expect(buttonsWith(root.tree, "내 고객사 목록 보기")).toHaveLength(1);
    expect(find(root.tree, (one) => one.tag === "textarea" || one.tag === "input")).toBeUndefined();
    expect(main()).toBe(null);
  });

  it("볼 수만 있는 계정에는 신청과 돌아보기 칸을 그리지 않는다", async () => {
    const only = { saves: false, savesOutcome: false };
    const apply = await open(4, journeyView(viewRow(), only));
    expect(apply.text()).toContain("이 건에 신청을 적을 권한이 없습니다.");
    expect([apply.text().includes("신청했나요?"), apply.main()]).toEqual([false, null]);
    const review = await open(6, journeyView(viewRow({ ...LOST, review: REVIEW }), only), { place: "lost", result: "rejected" });
    expect(review.text()).toContain("탈락");
    expect(review.text()).toContain("이 건의 돌아보기를 적을 권한이 없습니다.");
    expect(buttonsWith(review.root.tree, "다시 도전")).toEqual([]);
  });

  it.each([
    [4, "이 건에 신청을 적을 권한이 없습니다."],
    [5, "이 건의 결과를 적을 권한이 없습니다."],
  ] as const)("성과를 못 적는 계정에는 %i단계 적는 칸을 그리지 않는다", async (stage, why) => {
    const { text, main } = await open(stage, journeyView(viewRow(), { savesOutcome: false }));
    expect(text()).toContain(why);
    expect(main()).toBe(null);
  });

  it("성과를 못 적어도 돌아보기는 적는다", async () => {
    const { text } = await open(6, journeyView(viewRow(LOST), { savesOutcome: false }), { place: "lost", result: "rejected" });
    expect(text()).toContain("다음에는 어떻게 하면 좋을까요?");
  });
});

describe("읽지 못했을 때와 저장한 뒤", () => {
  it.each([
    [4, "신청했나요?"],
    [5, "결과가 나왔나요?"],
    [6, "다음에는 어떻게 하면 좋을까요?"],
  ] as const)("%i단계 — 못 읽었다고 알리고 적는 칸은 그대로 둔다", async (stage, head) => {
    const { root, text } = await open(stage, deny(500), stage === 6 ? { place: "won", result: "approved" } : {});
    inOrder(text(), head, "이 건의 내용을 불러오지 못했습니다.");
    expect(buttonsWith(root.tree, "다시 불러오기").length).toBeGreaterThan(0);
  });

  it("신청을 저장하면 새 단계가 올 때까지 적는 칸과 파란 단추를 거둔다", async () => {
    const { root, text, main } = await open(4, journeyView());
    const number = find(root.tree, (one) => one.tag === "input" && one.props.type === "text");
    await root.act(() => (number?.props.onChange as (event: unknown) => void)({ target: { value: "A-1" } }));
    const kind = find(root.tree, (one) => one.tag === "select");
    if (kind) await root.act(() => (kind.props.onChange as (event: unknown) => void)({ target: { value: "fund" } }));
    expect(main()?.on).toBe(true);
    await root.act(() => main()?.run());
    expect(text()).toBe("저장했습니다. 새 내용을 불러오는 중입니다.");
    expect(main()).toBe(null);
  });
});

// 「다시 저장」은 실패한 때의 값을 보낸다. 고친 뒤에도 남아 있으면 고친 것이 버려진다.
describe("저장하지 못한 뒤 고쳐서 다시 저장한다", () => {
  const type = (root: Awaited<ReturnType<typeof open>>["root"], value: string) =>
    root.act(() => (byTag(root.tree, "textarea")[0].props.onChange as (event: unknown) => void)({ target: { value } }));

  it("결과: 다시 고른 이유가 간다", async () => {
    const { root, sent, text, main } = await open(5, journeyView(viewRow(APPLIED)), {}, [deny(500)]);
    await root.click(buttonsWith(root.tree, "탈락")[0]);
    await root.click(buttonsWith(root.tree, "점수가 모자람")[0]);
    await root.act(() => main()?.run());
    expect(text()).toContain("없음다시 저장");
    await root.click(buttonsWith(root.tree, "예산이 먼저 끝남")[0]);
    expect(buttonsWith(root.tree, "다시 저장")).toEqual([]);
    await root.act(() => main()?.run());
    expect(sent.map((body) => (body.reason as { category: string }).category)).toEqual(["score", "budget"]);
  });

  it("돌아보기: 고쳐 적은 요령이 간다", async () => {
    const { root, sent, text, main } = await open(6, journeyView(viewRow(LOST)), { place: "lost", result: "rejected" }, [deny(500)]);
    await type(root, "서류를 먼저 받는다");
    await root.act(() => main()?.run());
    expect(text()).toContain("없음다시 저장");
    await type(root, "서류를 접수 전 주에 받는다");
    expect(buttonsWith(root.tree, "다시 저장")).toEqual([]);
    await root.act(() => main()?.run());
    expect(sent.map((body) => body.tip)).toEqual(["서류를 먼저 받는다", "서류를 접수 전 주에 받는다"]);
  });
});

describe("서류 목록의 단추", () => {
  const docButtons = async (view: JourneyView | Response) => {
    const { root } = await open(4, view);
    const row = byTag(root.tree, "li").find((one) => textOf(one).includes("재무제표"));
    return [row !== undefined, row ? byTag(row, "button").length : 0];
  };

  it("적을 수 있는 사람에게는 있다", async () => {
    expect(await docButtons(journeyView())).toEqual([true, 1]);
  });

  it("이 건을 못 읽었으면 적을 수 있는지 모르므로 보여 주기만 한다", async () => {
    expect(await docButtons(deny(500))).toEqual([true, 0]);
  });

  it("볼 수만 있는 사람에게는 보여 주기만 한다", async () => {
    expect(await docButtons(journeyView(viewRow(), { saves: false, savesOutcome: false }))).toEqual([true, 0]);
  });
});

describe("빠진 칸이 있는 채로 파란 단추를 눌렀을 때", () => {
  it.each([
    [4, journeyView(), {}],
    [5, journeyView(viewRow(APPLIED)), {}],
    [6, journeyView(viewRow(LOST)), { place: "lost", result: "rejected" }],
  ] as const)("%i단계 — 누르기 전에는 표시가 없고, 누르면 빠진 칸이 붉어진다", async (stage, view, item) => {
    const { root, main } = await open(stage, view, item);
    const marked = () => findAll(root.tree, (one) => one.props["aria-invalid"] === true || String(one.props.className ?? "").includes(" border-wedly-red-ink"));
    const empty = () => findAll(root.tree, (one) => one.props["data-empty"] === true);
    expect(empty().length).toBeGreaterThan(0);
    expect(marked()).toEqual([]);
    await root.act(() => (main() as (WorkMain & { onMissed?: () => void }) | null)?.onMissed?.());
    expect(marked()).toEqual(empty());
  });
});

describe("다시 시작하는 단추", () => {
  // 화면 틀은 이 표시가 있는 단추를 누르면 「방금 저장함」 줄을 걷고 적는 중으로 바꾼다.
  const starters = (root: Awaited<ReturnType<typeof open>>["root"]) => findAll(root.tree, (one) => Boolean(one.props["data-starts"])).map(textOf);

  it("돌아보기에서는 「고치기」와 「다시 도전」에만 있다", async () => {
    const { root } = await open(6, journeyView(viewRow({ ...LOST, review: REVIEW })), { place: "lost", result: "rejected" });
    expect(starters(root)).toEqual(["고치기", "다시 도전"]);
  });

  it("파일 물음은 적는 칸을 채우는 「네, 선정입니다」에만, 잇기 물음에는 없다", async () => {
    expect(starters((await open(5, journeyView(viewRow({ ...APPLIED, suggestion: FILE })))).root)).toEqual(["네, 선정입니다"]);
    expect(starters((await open(4, journeyView(viewRow({ suggestion: LINK })))).root)).toEqual([]);
  });
});

describe("끼우는 문", () => {
  it("통합 화면이 부르는 자리를 모두 채운다", () => {
    expect(Object.keys(slots).sort()).toEqual(["log", "quote", "stages", "top"]);
    expect(Object.keys(slots.stages ?? {})).toEqual(["4", "5", "6"]);
  });
});
