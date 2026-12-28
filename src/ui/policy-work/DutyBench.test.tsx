import { afterEach, describe, expect, it, vi } from "vitest";
import type { DutyDone, DutyField, DutyLine } from "../../serve/policy-work/duty";
import { buttonsWith, byTag, find, findAll, type HostNode, jsonResponse, mountTree, type Root, textOf } from "../policy-deadline/test-kit";
import { DutyBench } from "./DutyBench";
import type { BenchProps, WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { createDrafts } from "./work-drafts";
import { duties, duty, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
// 지난 통화의 읽기는 LastCalls.test 가 본다. 여기의 fetch 흉내는 저장 통로만 받는다.
vi.mock("./LastCalls", () => ({ WithLastCalls: ({ children }: { children: unknown }) => children }));
const help = vi.hoisted(() => ({ value: [] as { label: string; text: string }[] }));
vi.mock("./duty/duty-help-slot", () => ({ dutyHelp: () => help.value }));

afterEach(() => {
  vi.unstubAllGlobals();
  help.value = [];
});

const URL = "/api/duty";
const view = (over: Partial<WorkView> = {}) => viewOf({ endpoints: { work: "/api/work", duty: URL }, ...over });
const props = (over: Partial<BenchProps> = {}): BenchProps => ({ view: view(), item: null, duty: null, done: null, after: null, nav: null, back: null, start: null, ...over });
const mount = (over: Partial<BenchProps> = {}) => mountTree(<DutyBench {...props(over)} />);

const contact = (over: Partial<DutyLine> = {}) => duty("d1", { kind: "first_contact", reason: "newly_assigned", fields: ["memo", "date"], contact: "phone", ...over });
const finished: DutyDone = { id: "d1", kind: "invoice", customerKey: "c1", companyName: "가나다식품", ownerName: null, bucketKey: null, againOn: null, undo: null, at: "2026-12-24T01:00:00.000Z" };

function server(body: unknown = { success: true, data: {} }, status = 200) {
  const sent: Record<string, unknown>[] = [];
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return jsonResponse(body, status);
  });
  vi.stubGlobal("fetch", fetch);
  return { sent, fetch };
}

const node = (root: Root, tag: string) => find(root.tree, (n) => n.tag === tag);
const input = (root: Root, type: string) => find(root.tree, (n) => n.tag === "input" && n.props.type === type);
const type = (root: Root, target: HostNode | undefined, value: string) => root.act(() => (target!.props.onChange as (e: unknown) => void)({ target: { value } }));
const button = (root: Root, text: string | RegExp) => buttonsWith(root.tree, text)[0];
const text = (root: Root) => textOf(root.tree);

describe("적는 칸과 저장", () => {
  it("휴대폰에서 파란 단추는 한 줄을 다 쓰고, 높이는 옆 단추보다 높은 값 하나만 남는다", () => {
    const root = mount({ view: view({ wide: false }), duty: contact() });
    const names = String(button(root, "저장하고 기본 자료로")!.props.className).split(" ");
    expect(names).toContain("max-[861px]:min-h-12");
    expect(names).toContain("max-[861px]:basis-full");
    expect(names).not.toContain("max-[861px]:min-h-10");
  });

  it("줄의 칸대로 그리고, 적은 값과 판 번호를 보낸 뒤 알리고 다시 읽는다. 되돌리기도 보낸다", async () => {
    const { sent } = server();
    const notify = vi.fn();
    const reload = vi.fn();
    const root = mount({ view: view({ notify, reload }), duty: contact({ version: 3 }) });

    expect(findAll(root.tree, (n) => n.tag === "textarea" || n.tag === "input")).toHaveLength(2);
    await type(root, node(root, "textarea"), "대출이 필요함");
    await type(root, input(root, "date"), "2026-12-28");
    await root.click(button(root, "저장하고 기본 자료로"));

    expect(sent).toEqual([{ id: "d1", version: 3, action: "save", values: { memo: "대출이 필요함", date: "2026-12-28" } }]);
    expect(notify).toHaveBeenCalledWith({ text: "첫 연락 하기 저장했습니다.", undo: expect.any(Function) });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(node(root, "textarea")?.props.value).toBe("");

    await root.act(() => notify.mock.calls[0]![0].undo());
    expect(sent[1]).toEqual({ id: "d1", version: 3, action: "undo", values: {} });
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("담당 · 때 칸도 고른 값을 보낸다", async () => {
    const { sent } = server();
    const owner = mount({ duty: duty("o", { kind: "owner", fields: ["owner"] }) });
    await owner.click(button(owner, /이담당/));
    expect(button(owner, /이담당/)?.props["aria-pressed"]).toBe(true);
    await owner.click(button(owner, "담당 정하기"));

    const when = mount({ duty: duty("w", { kind: "set_date", fields: ["when"] }) });
    await when.click(button(when, /다음 달쯤/));
    await when.click(button(when, "저장하고 그날 다시 보기"));

    expect(sent.map((body) => body.values)).toEqual([{ owner: "이담당" }, { when: "next_month" }]);
  });

  it("꼭 적을 칸이 비면 단추가 회색이고 까닭이 옆에 있다", async () => {
    const { fetch } = server();
    const root = mount({ duty: contact() });
    expect(button(root, "저장하고 기본 자료로")?.props["aria-disabled"]).toBe(true);
    expect(text(root)).toContain("고객이 말한 것을 적어 주세요");
    await root.click(button(root, "저장하고 기본 자료로"));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("접수 마감까지 남은 근무일이 없으면 자료를 받기로 한 뒤 날짜를 보내지 않고 까닭을 말한다", async () => {
    const { fetch } = server();
    // 오늘은 12월 24일(목), 25일은 공휴일이다. 27일 마감이면 오늘이 마지막 근무일이다.
    for (const [applyEnd, sent] of [["2026-12-27", 0], ["2026-12-28", 1]] as const) {
      const root = mount({ duty: duty("d1", { kind: "docs", fields: ["date"], contact: "docs", applyEnd }) });
      await type(root, input(root, "date"), "2026-12-28");
      await root.click(button(root, "저장하고 그날 다시 보기"));
      expect(fetch, applyEnd).toHaveBeenCalledTimes(sent);
      expect(text(root).includes("오늘 받을 수 있는지 고객에게 물어보세요."), applyEnd).toBe(sent === 0);
    }
  });

  it("두 번 눌러도 한 번만 보낸다", async () => {
    const fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetch);
    const root = mount({ duty: duty("d1", { kind: "first_guide", fields: ["memo"] }) });
    const save = button(root, "안내한 것으로 저장");
    await root.click(save);
    await root.click(save);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(button(root, "저장하는 중")?.props.disabled).toBe(true);
  });

  it("저장이 안 되면 알림이 뜨고 적은 값이 남고 다시 누를 수 있다", async () => {
    const fetch = vi.fn(async () => Promise.reject(new Error("offline")));
    vi.stubGlobal("fetch", fetch);
    const notify = vi.fn();
    const root = mount({ view: view({ notify }), duty: contact() });
    await type(root, node(root, "textarea"), "적던 말");
    await root.click(button(root, "저장하고 기본 자료로"));

    expect(notify).toHaveBeenCalledWith({ text: "저장하지 못했습니다. 적은 내용은 그대로 있습니다. 다시 눌러 주세요.", tone: "error" });
    expect(node(root, "textarea")?.props.value).toBe("적던 말");
    await root.click(button(root, "저장하고 기본 자료로"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("저장한 뒤 다시 읽기가 실패하면 「저장하는 중」에 갇히지 않고 다시 불러올 수 있다. 저장은 다시 보내지 않는다", async () => {
    const { fetch } = server();
    const reload = vi.fn();
    const old = view({ reload });
    const line = contact();
    const root = mount({ view: old, duty: line });
    await type(root, node(root, "textarea"), "통화함");
    await root.click(button(root, "저장하고 기본 자료로"));
    expect(button(root, "저장하는 중")?.props.disabled).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    root.update(<DutyBench {...props({ view: { ...old, stale: true }, duty: line })} />);
    await root.settle();
    expect(buttonsWith(root.tree, "저장하는 중")).toHaveLength(0);
    expect(text(root)).toContain("저장은 됐습니다. 화면을 새로 읽지 못했습니다.");
    await root.click(button(root, "다시 불러오기"));
    expect(reload).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("남이 먼저 바꾼 것이면 서버 글과 「다시 불러오기」", async () => {
    server({ success: false, error: { message: "다른 사람이 먼저 바꿨습니다." } }, 409);
    const reload = vi.fn();
    const notify = vi.fn();
    const drafts = createDrafts();
    const root = mount({ view: view({ reload, notify, drafts }), duty: contact() });
    await type(root, node(root, "textarea"), "적던 말");
    await root.click(button(root, "저장하고 기본 자료로"));

    expect(text(root)).toContain("다른 사람이 먼저 바꿨습니다.");
    expect(node(root, "textarea")?.props.value).toBe("적던 말");
    expect(notify).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    await root.click(button(root, "다시 불러오기"));
    expect(reload).toHaveBeenCalledTimes(1);
    root.update(<DutyBench {...props({ view: view({ reload, notify, drafts }), duty: contact({ version: 2 }) })} />);
    expect(text(root)).not.toContain("다른 사람이 먼저 바꿨습니다.");
    expect(node(root, "textarea")?.props.value).toBe("적던 말");
  });

  it("저장 주소가 없으면 적는 칸 · 미루기 · 파란 단추가 없다", () => {
    const root = mount({ view: view({ endpoints: { work: "/api/work" } }), duty: contact() });
    expect(node(root, "textarea")).toBeUndefined();
    expect(button(root, "미루기")).toBeUndefined();
    expect(button(root, "저장하고 기본 자료로")).toBeUndefined();
    expect(text(root)).toContain("해야 할 일");
  });

  it("모르는 칸만 있으면 그리지 않고 까닭을 말한다", () => {
    const root = mount({ duty: duty("d1", { kind: "new_kind", fields: ["photo" as DutyField] }) });
    expect(node(root, "input")).toBeUndefined();
    expect(button(root, "저장하기")?.props["aria-disabled"]).toBe(true);
    expect(text(root)).toContain("적을 수 없는 칸만 있어");
  });

  it("칸이 없는 줄은 저장 단추 없이 미루기만 있다", () => {
    const root = mount({ duty: duty("d1", { kind: "plan", fields: [] }) });
    expect(button(root, "계획 확정하기")).toBeUndefined();
    expect(button(root, "미루기")?.tag).toBe("button");
  });
});

describe("미루기와 저장 뒤", () => {
  it("고른 날을 보내고, 줄이 뒤로 가면 「다시」 꼬리표와 다음 고객을 보인다", async () => {
    const { sent } = server();
    const notify = vi.fn();
    const open = vi.fn();
    const base = { view: view({ notify }), after: { left: 2, saved: 1, open } };
    const root = mount({ ...base, duty: contact() });
    expect(text(root)).toContain("오늘 4건 중 1건 끝냄");

    await root.click(button(root, "미루기"));
    await root.click(button(root, /다음 근무일/));
    expect(sent).toEqual([{ id: "d1", version: 1, action: "delay", values: { date: "2026-12-28" } }]);
    expect(notify.mock.calls[0]![0].text).toBe("12/28에 다시 나옵니다. 할 일은 그대로 있습니다.");

    // 서버는 오늘 미룬 일도 「오늘 끝낸 일」에 다시 볼 날과 함께 준다.
    root.update(<DutyBench {...props({ ...base, duty: contact({ version: 2, dueOn: "2026-12-28" }), done: { ...finished, kind: "first_contact", againOn: "2026-12-28" } })} />);
    await root.settle();
    expect(findAll(root.tree, (n) => "data-tag" in n.props).map(textOf)).toContain("12/28에 다시");
    expect(text(root)).toContain("12/28(월)에 다시 나옵니다.");
    expect(node(root, "textarea")).toBeUndefined();
    expect(button(root, "미루기")).toBeUndefined();
    await root.click(button(root, "다음 고객(남은 2건)"));
    expect(open).toHaveBeenCalled();
  });

  it("미룬 자료 줄에는 받을 자료가 남고, 끝낸 줄에는 남지 않는다", async () => {
    server();
    const asks = [{ factKey: "a", label: "사업자등록증명", doc: "사업자등록증명", ask: "", policyCount: 1, got: false }];
    const line = (over: object) => duty("d1", { kind: "docs", fields: ["date"], contact: "docs", asks, ...over });
    const base = { view: view() };
    const root = mount({ ...base, duty: line({}) });
    await root.click(button(root, "미루기"));
    await root.click(button(root, /다음 근무일/));
    root.update(<DutyBench {...props({ ...base, duty: line({ version: 2, dueOn: "2026-12-28" }), done: { ...finished, kind: "docs", againOn: "2026-12-28" } })} />);
    await root.settle();
    expect(text(root)).toContain("12/28에 다시");
    expect(text(root)).toContain("받을 자료 1개");
    expect(text(mount({ done: finished }))).not.toContain("받을 자료");
  });

  it("끝난 줄만 와도 열린다", async () => {
    const open = vi.fn();
    const root = mount({ done: finished, after: { left: 1, saved: 3, open } });
    expect(text(root)).toContain("끝냄");
    expect(text(root)).toContain("성공보수 청구");
    expect(text(root)).toContain("오늘 4건 중 3건 끝냄");
    expect(node(root, "input")).toBeUndefined();
    await root.click(button(root, "다음 고객(남은 1건)"));
    expect(open).toHaveBeenCalled();
  });

  it("화면을 다시 열어 저장한 기억이 없어도, 미룬 일은 서버가 준 날로 「다시」라고 보인다", () => {
    const done: DutyDone = { ...finished, kind: "first_contact", againOn: "2026-12-28" };
    const line = contact({ version: 2, dueOn: "2026-12-28" });
    const next = duty("d9", { kind: "guide", bucketKey: "b1", policyTitle: "가 정책" });
    const data = work({ duties: duties([line, next]) });
    // 거르기에 걸려 줄이 오지 않을 때도 같다.
    for (const given of [line, null]) {
      const root = mount({ view: view({ data }), duty: given, done });
      expect(findAll(root.tree, (n) => "data-tag" in n.props).map(textOf)).toContain("12/28에 다시");
      expect(text(root)).toContain("12/28(월)에 다시 나옵니다.");
      expect(text(root)).toContain("해야 할 일");
      expect(textOf(find(root.tree, (n) => n.props["aria-current"] === "step")!)).toContain("첫 연락");
      expect(node(root, "textarea")).toBeUndefined();
      expect(buttonsWith(root.tree, /다시 열기|지금 열기/)).toHaveLength(0);
    }
  });

  it("끝낸 줄은 「해야 할 일」 아래에 결과만 보이고, 그 고객의 다음 정책 일을 연다", () => {
    const next = duty("d9", { kind: "guide", bucketKey: "b1", policyTitle: "가 정책" });
    const root = mount({ view: view({ data: work({ duties: duties([next]) }) }), duty: contact(), done: { ...finished, kind: "first_contact" } });
    expect(text(root)).toContain("해야 할 일");
    expect(findAll(root.tree, (n) => "data-tag" in n.props).map(textOf)).toContain("끝냄");
    expect(find(root.tree, (n) => n.props["aria-current"] === "step")).toBeUndefined();
    expect(buttonsWith(root.tree, "다시 열기")).toHaveLength(0);
    expect(buttonsWith(root.tree, "지금 열기")).toHaveLength(1);
  });

  it("끝낸 뒤 오늘까지로 다시 나온 일은 양식이 스스로 열리고, 목록에서 빠진 옛 줄은 열리지 않는다", async () => {
    const { sent } = server();
    const line = contact({ version: 2 });
    const done: DutyDone = { ...finished, kind: "first_contact" };
    const root = mount({ view: view({ data: work({ duties: duties([line]) }) }), duty: line, done });
    await type(root, node(root, "textarea"), "고객이 다시 전화함");
    await root.click(button(root, "저장하고 기본 자료로"));
    expect(sent[0]).toMatchObject({ id: "d1", version: 2, action: "save", values: { memo: "고객이 다시 전화함" } });
    expect(node(mount({ duty: line, done }), "textarea")).toBeUndefined();
  });

  it("접수가 끝나지 않은 정책의 일은 마감 전 근무일까지만 미루고, 남은 날이 없으면 미루기가 없다", async () => {
    const root = mount({ duty: contact({ applyEnd: "2026-12-29" }) });
    await root.click(button(root, "미루기"));
    expect(text(root)).toContain("12/28까지만 미룰 수 있습니다");
    expect(button(mount({ duty: contact({ applyEnd: "2026-12-24" }) }), "미루기")).toBeUndefined();
    expect(buttonsWith(mount({ duty: contact({ applyEnd: "2026-12-01" }) }).tree, "미루기")).toHaveLength(1);
  });

  it("남은 것이 없으면 「오늘 할 일 보기」", async () => {
    const go = vi.fn();
    const root = mount({ view: view({ go }), done: finished, after: null });
    // 남은 일이 없는 화면에는 파란 단추를 두지 않는다.
    expect(String(button(root, "오늘 할 일 보기")!.props.className)).not.toContain("bg-wedly-accent ");
    await root.click(button(root, "오늘 할 일 보기"));
    expect(go).toHaveBeenCalledWith({ tab: "today", dutyId: null });
  });

  it("다른 줄로 넘기면 적던 값이 남지 않는다", async () => {
    const root = mount({ duty: contact() });
    await type(root, node(root, "textarea"), "가나다식품 이야기");
    root.update(<DutyBench {...props({ duty: contact({ id: "d2", customerKey: "c2", companyName: "라마바테크" }) })} />);
    await root.settle();
    expect(node(root, "textarea")?.props.value).toBe("");
  });
});

describe("보이는 것", () => {
  it("금액은 그리지 않는다", () => {
    const root = mount({ duty: duty("d1", { kind: "invoice", fields: ["date"], contact: "talk", facts: { amount: 12345678, fee: "1,234만원", policy: "가나다 자금" } }) });
    expect(text(root)).not.toMatch(/12345678|1,234|만원/);
    expect(text(root)).toContain("청구할 금액은 관리자가 확인합니다. 이 화면에는 나오지 않습니다.");
  });

  it("네 칸 길 — 지금 칸과 휴대폰 접기", async () => {
    const root = mount({ duty: contact() });
    const current = () => findAll(root.tree, (n) => n.props["aria-current"] === "step").map(textOf);
    expect(current()).toEqual(["2 첫 연락지금 할 일"]);
    await root.click(button(root, /2\/4 첫 연락/));
    expect(button(root, /2\/4 첫 연락/)?.props["aria-expanded"]).toBe(true);

    const done = mount({ done: finished });
    expect(findAll(done.tree, (n) => n.props["aria-current"] === "step")).toHaveLength(0);
    expect(byTag(done.tree, "li").map(textOf)[2]).toBe("✓ 성공보수 청구끝냄");
  });

  it("고객 열쇠가 빈 줄은 고객사 머리 없이 할 일 이름만", () => {
    const root = mount({ duty: duty("d1", { kind: "call_note", customerKey: "", companyName: "", fields: ["memo"] }) });
    expect(byTag(root.tree, "h2").map(textOf)).toEqual(["통화 내용 적기"]);
    expect(text(root)).not.toContain("고객사 상세");
  });

  it("목록에 없는 고객은 「읽지 못했습니다」", async () => {
    const reload = vi.fn();
    const root = mount({ view: view({ reload }), duty: contact({ customerKey: "c9" }) });
    expect(text(root)).toContain("고객사 정보를 읽지 못했습니다.");
    expect(text(root)).not.toContain("아직 연락한 기록 없음");
    await root.click(button(root, "다시 불러오기"));
    expect(reload).toHaveBeenCalled();
  });

  it("받을 자료 — 받음 · 정책 수 · 파일 올리기는 고객사를 열 수 있을 때만", async () => {
    const asks = [
      { factKey: "a", label: "사업자등록증명", doc: "사업자등록증명", ask: "", policyCount: 2, got: false },
      { factKey: "b", label: "공장등록증명", doc: "공장등록증명", ask: "공장을 등록했나요?", policyCount: 1, got: true },
      { factKey: "c", label: "직원 수", doc: "", ask: "", policyCount: 1, got: false },
    ];
    const line = duty("d1", { kind: "docs", fields: ["date"], contact: "docs", asks });
    expect(button(mount({ duty: line }), "파일 올리기")).toBeUndefined();

    const openCompany = vi.fn();
    const root = mount({ view: view({ openCompany }), duty: line });
    expect(text(root)).toContain("받을 자료 3개");
    expect(text(root)).toContain("정책 2건이 이 자료를 기다립니다");
    expect(text(root).match(/물어볼 말: /g)).toHaveLength(1);
    expect(text(root)).toContain("물어볼 말: 공장을 등록했나요?");
    expect(text(root)).toContain("받음");
    expect(buttonsWith(root.tree, "파일 올리기").map((n) => n.props["aria-label"])).toEqual(["사업자등록증명 파일 올리기"]);
    await root.click(button(root, "파일 올리기"));
    expect(openCompany).toHaveBeenCalledWith(expect.objectContaining({ customerKey: "c1" }), "files");
  });

  it.each([
    ["deal", "계약 정보 적으러 가기", "contract"],
    ["plan", "계획 확정하러 가기", "plan"],
    ["proof", "승인 문서 올리러 가기", "files"],
  ])("%s 은 고객사 창의 그 자리로 보낸다", async (kind, label, place) => {
    const openCompany = vi.fn();
    const root = mount({ view: view({ openCompany }), duty: duty("d1", { kind }) });
    await root.click(button(root, label));
    expect(openCompany).toHaveBeenCalledWith(expect.objectContaining({ customerKey: "c1" }), place);
  });

  it("첫 연락에서 전화를 안 받으면 적은 말 없이 다음 근무일로 옮긴다", async () => {
    const { sent } = server();
    const notify = vi.fn();
    const root = mount({ view: view({ notify }), duty: contact({ version: 3 }) });
    await root.click(button(root, "전화를 안 받음"));
    expect(sent).toEqual([{ id: "d1", version: 3, action: "missed", values: {} }]);
    expect(notify).toHaveBeenCalledWith({ text: "12/28에 다시 나옵니다. 첫 연락은 그대로 남아 있습니다.", undo: expect.any(Function) });
    expect(button(mount({ duty: duty("d2", { kind: "basics", fields: ["date"] }) }), "전화를 안 받음")).toBeUndefined();
  });

  it("신청 기록 맞추기는 그 정책 건의 저장 통로로 보내고 되돌릴 수 있다", async () => {
    const { sent, fetch } = server({ success: true, data: { version: 8, eventIds: ["e9"] } });
    const notify = vi.fn();
    const data = work({ cases: [workCase("c1", "k:1", 5, "applied", { version: 7 })] });
    const line = duty("d1", { kind: "link", bucketKey: "k:1", ref: { kind: "outcome", id: "o1" } });
    const root = mount({ view: view({ data, notify, endpoints: { work: "/api/work", duty: URL, journey: "/api/journey" } }), duty: line });
    await root.click(button(root, "기록 연결하기"));
    expect(fetch).toHaveBeenLastCalledWith("/api/journey", expect.anything());
    expect(sent[0]).toEqual({ customerKey: "c1", bucketKey: "k:1", version: 7, action: "link-outcome", outcomeId: "o1" });
    await root.act(() => notify.mock.calls[0]![0].undo());
    expect(sent[1]).toEqual({ customerKey: "c1", bucketKey: "k:1", version: 8, action: "undo", eventId: "e9" });
  });

  it("끝내면 그 고객의 다음 할 일과 기한이 보이고, 같은 정책의 일이 먼저다", async () => {
    const go = vi.fn();
    const lines = [
      duty("other", { kind: "check_in", dueOn: "2026-12-24" }),
      duty("next", { kind: "guide", bucketKey: "k:1", policyTitle: "스마트공장", dueOn: "2026-12-30" }),
      duty("away", { customerKey: "c2", dueOn: "2026-12-24" }),
    ];
    const data = work({ duties: { duties: lines, doneToday: [], failed: [], noDuty: [], noOwner: [], notJudged: [], checking: [] } });
    const root = mount({ view: view({ data, go }), done: { ...finished, kind: "docs", bucketKey: "k:1" } });
    expect(text(root)).toContain("다음은 「스마트공장」 안내하기입니다");
    await root.click(button(root, "지금 열기"));
    expect(go).toHaveBeenCalledWith({ tab: "today", dutyId: "next" });
  });

  it("이어질 일이 고객 할 일이면 언제 나오는지 글로 알리고 단추는 없다", () => {
    const after = (dueOn: string, manager = false) => {
      const data = work({ duties: { duties: [duty("next", { kind: "promise", dueOn })], doneToday: [], failed: [], noDuty: [], noOwner: [], notJudged: [], checking: [] } });
      const root = mount({ view: view({ data, viewer: { name: "김담당", manager } }), done: finished });
      expect(button(root, "지금 열기")).toBeUndefined();
      return text(root);
    };
    expect(after("2026-12-30")).toContain("12/30(수)까지입니다. 그날이 되면 「오늘 할 일」에 스스로 나옵니다.");
    expect(after("2026-12-24")).toContain("오늘까지입니다. 「오늘 할 일」에 들어갔습니다.");
    expect(after("2026-12-22", true)).toContain("12/22(화)까지였습니다. 김담당의 「오늘 할 일」에 들어갔습니다.");
  });

  it("끝낸 판에는 방금 적은 것이 남고, 되돌리면 사라진다", async () => {
    server();
    const notify = vi.fn();
    const base = { view: view({ notify }) };
    const line = duty("d1", { kind: "owner", fields: ["owner"] });
    const root = mount({ ...base, duty: line });
    await root.click(button(root, /이담당/));
    await root.click(button(root, "담당 정하기"));
    const ended = props({ ...base, done: { ...finished, kind: "owner" } });
    root.update(<DutyBench {...ended} />);
    expect(text(root)).toContain("이담당에게 맡겼습니다.");
    await root.act(() => notify.mock.calls[0]![0].undo());
    root.update(<DutyBench {...ended} />);
    expect(text(root)).not.toContain("이담당에게 맡겼습니다.");
  });

  it("다른 줄로 옮긴 뒤 되돌리면 저장하던 자리가 다시 열린다", async () => {
    server();
    const line = duty("d1", { kind: "owner", fields: ["owner"] });
    const places = [
      { state: { tab: "today", dutyId: null }, back: { tab: "today", dutyId: "d1" } },
      { state: { tab: "company", company: "c1", bucket: "k:1" }, back: { tab: "company", company: "c1", bucket: "k:1" } },
    ] as const;
    for (const { state, back } of places) {
      const [notify, go] = [vi.fn(), vi.fn()];
      const base = view({ notify, go });
      const root = mount({ view: { ...base, state: { ...base.state, ...state } }, duty: line });
      await root.click(button(root, /이담당/));
      await root.click(button(root, "담당 정하기"));
      expect(go).not.toHaveBeenCalled();
      await root.act(() => notify.mock.calls[0]![0].undo());
      expect(notify.mock.calls[1]![0]).toEqual({ text: "가나다식품 되돌렸어요. 기록에는 「되돌림」으로 남습니다" });
      expect(go).toHaveBeenCalledExactlyOnceWith(back);
    }
  });

  it("보낼 글 복사와 미리 보기", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const notify = vi.fn();
    const root = mount({ view: view({ notify }), duty: duty("d1", { kind: "check_in", fields: ["memo", "date"], contact: "talk" }) });
    expect(text(root)).not.toContain("달라진 것이 있는지 여쭙니다");
    await root.click(button(root, "보낼 글 미리 보기"));
    expect(text(root)).toContain("달라진 것이 있는지 여쭙니다");
    await root.click(button(root, "카톡 글 복사"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("대표님. WEDLY 김담당입니다."));
    expect(notify).toHaveBeenCalledWith({ text: "보낼 글을 복사했습니다. 카톡에 붙여 넣으세요." });
  });

  it("도움은 있을 때만", () => {
    expect(text(mount({ duty: contact() }))).not.toContain("말할 것");
    help.value = [
      { label: "말할 것", text: "담당자라고 알립니다." },
      { label: "받을 것", text: "사업자등록증" },
    ];
    const root = mount({ duty: contact() });
    expect(byTag(root.tree, "dt").map(textOf)).toEqual(["말할 것", "받을 것"]);
    expect(byTag(root.tree, "dd").map(textOf)).toEqual(["담당자라고 알립니다.", "사업자등록증"]);
  });
});

describe("목록에서 「기록하기」 · 「미루기」로 열었을 때", () => {
  it("record 는 첫 칸에 초점, 누를 때마다", async () => {
    const focus = vi.fn();
    const getElementById = vi.fn<(id: string) => { focus: () => void }>(() => ({ focus }));
    vi.stubGlobal("document", { getElementById });
    const root = mount({ duty: contact(), start: { kind: "record", at: 1 } });
    await root.settle();
    expect(getElementById.mock.calls[0]![0]).toBe(node(root, "textarea")?.props.id);
    root.update(<DutyBench {...props({ duty: contact(), start: { kind: "record", at: 2 } })} />);
    await root.settle();
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it("delay 는 미루기 칸을 편다", async () => {
    const root = mount({ duty: contact(), start: { kind: "delay", at: 1 } });
    await root.settle();
    expect(text(root)).toContain("언제 다시 볼까요?");
  });
});
