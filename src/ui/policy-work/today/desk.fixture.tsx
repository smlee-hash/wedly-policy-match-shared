// 「오늘 할 일」 화면 한 벌을 띄워 눌러 보는 시험 틀. 쓰는 시험은 react 흉내(`vi.mock`)를 먼저 건다.
import { expect, vi } from "vitest";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { buttonsWith, find, jsonResponse, mountTree, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import type { WorkToast, WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, policy, TODAY, work, workCase } from "../work.fixture";
import { workIndex } from "../work-rows";
import { TodayScreen } from "./TodayScreen";

export const reply = vi.fn<(url: string, body: Record<string, unknown>) => Response | Promise<Response>>();
/** 저장하거나 보내려고 부른 것만. 읽기는 뺀다. */
const READS = /^GET |^\/api\/(money|script|conds|send\/status)$/;
export const sent = () => reply.mock.calls.filter(([url]) => !READS.test(url));
export const ok = (data: unknown = {}) => jsonResponse({ success: true, data });

/** 시각 · 창 · 통신을 가짜로 바꾼다. 읽기 통신은 「GET 주소」로 적힌다. */
const looks = new Set<() => void>();
/** 다른 창에 갔다가 이 화면으로 돌아온 것처럼 한다. */
export const comeBack = (): void => looks.forEach((look) => look());

/** 화면이 쓰는 만큼만 있는 `window` 와 `document`. */
export function stubPage(): void {
  looks.clear();
  vi.stubGlobal("window", { innerHeight: 800, setInterval: () => 1, clearInterval: () => {}, matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("document", {
    getElementById: () => null,
    visibilityState: "visible",
    addEventListener: (_name: string, look: () => void) => looks.add(look),
    removeEventListener: (_name: string, look: () => void) => looks.delete(look),
  });
}

export function stubDesk(): void {
  vi.useFakeTimers({ now: new Date(`${TODAY}T01:00:00.000Z`), toFake: ["Date"] });
  stubPage();
  reply.mockReset().mockImplementation(() => ok());
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => (init?.body ? reply(url, JSON.parse(String(init.body))) : reply(`GET ${url}`, {})));
}

export function unstubDesk(): void {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

export const ENDPOINTS = { work: "/api/work", duty: "/api/duty", journey: "/api/journey", dutyMoney: "/api/money" };
export const PLACES = { apply: [4, "go"], review: [5, "applied"], answer: [3, "guided"] } as const;

/** 눌러서 바뀐 주소가 다시 화면으로 들어오는 화면 한 벌. */
export async function open(lines: DutyLine[], over: Partial<WorkView> = {}, url: string | null = "https://apply.example.kr/1") {
  const toasts: WorkToast[] = [];
  const openCompany = vi.fn();
  const caseOf = (line: DutyLine) => {
    const [stage, place] = PLACES[line.kind as keyof typeof PLACES] ?? [6, "won"];
    return workCase(line.customerKey, line.bucketKey!, stage, place, { version: 7 });
  };
  const dataOf = (now: DutyLine[], more?: Parameters<typeof duties>[1]) =>
    work({
      companies: [company("c1", "가나다식품", "김담당", { phone: "010-0000-0000", industry: "제조" }), company("c2", "라마바테크", "김담당", { phone: "010-0000-0001" })],
      policies: [policy("p1", { title: "새싹 자금", url })],
      cases: now.filter((line) => line.bucketKey).map(caseOf),
      duties: duties(now, more),
    });
  let base = viewOf({ data: dataOf(lines), endpoints: ENDPOINTS, openCompany, notify: (toast) => void toasts.push(toast), ...over });
  let now = base.state;
  const el = () => <TodayScreen view={{ ...base, state: now, go: (patch) => void (now = { ...now, ...patch }) }} />;
  const root = mountTree(el(), { opaque: [Bench] });
  const show = async () => {
    await root.settle();
    root.update(el());
    await root.settle();
  };
  await show();
  const card = (): HostNode => find(root.tree, (node) => node.props["aria-label"] === "지금 할 일")!;
  return {
    root,
    toasts,
    openCompany,
    card,
    text: () => textOf(card()),
    press: async (name: string | RegExp) => {
      const found = buttonsWith(card(), name);
      expect(found.length, `「${String(name)}」 단추`).toBeGreaterThan(0);
      await root.click(found[0]);
      await show();
    },
    type: async (id: string, value: string) => {
      const field = find(card(), (node) => node.props.id === id)!;
      expect(field?.props.id, "적는 칸").toBe(id);
      await root.act(() => (field.props.onChange as (event: unknown) => void)({ target: { value } }));
      await show();
    },
    row: async (name: string) => {
      const list = find(root.tree, (node) => node.props["aria-label"] === "오늘 할 차례")!;
      const [button] = buttonsWith(list, new RegExp(name));
      await root.click(button);
      await show();
    },
    undo: async () => {
      await root.act(() => toasts[toasts.length - 1].undo!());
      await show();
    },
    show,
    /** 서버에서 다시 읽어 할 일이 바뀐 것처럼 한다. */
    reread: async (next: DutyLine[], more?: Parameters<typeof duties>[1]) => {
      const data = dataOf(next, more);
      base = { ...base, data, index: workIndex(data) };
      await show();
      // 다시 읽고 나서 다른 일로 옮겼으면 옮겨 간 화면까지 그린다.
      await show();
    },
    state: () => now,
    /** 다른 탭으로 옮긴 것처럼 한다. */
    move: (patch: Partial<WorkView["state"]>) => void (now = { ...now, ...patch }),
  };
}

export const first = duty("d1", { reason: "newly_assigned", fields: ["memo", "date"], version: 3 });
export const second = duty("d2", { reason: "newly_assigned", fields: ["memo", "date"], customerKey: "c2", companyName: "라마바테크" });
export const staged = (kind: DutyLine["kind"], over: Partial<DutyLine> = {}) => duty("s1", { kind, bucketKey: "p1", policyTitle: "새싹 자금", ...over });
