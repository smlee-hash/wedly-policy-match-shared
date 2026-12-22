import { afterEach, describe, expect, it, vi } from "vitest";
import { handleKpiGet, handleKpiTodoGet, type KpiHandlerResult } from "./handler";
import { sampleRows } from "./test-fixture";
import type { KpiDailyRow, KpiPeerNames, KpiTodoViewer, KpiViewer, TodoRow } from "./types";

const NOW = new Date("2026-12-22T01:00:00Z");
const ME: KpiViewer = { name: "한서윤", isAdmin: false };
const ADMIN: KpiViewer = { name: "대표", isAdmin: true };
const STRANGER: KpiViewer = { name: "회계담당", isAdmin: false };

const get = (query: string, viewer: KpiViewer = ME, rows: KpiDailyRow[] = sampleRows(), peerNames: KpiPeerNames = "real") =>
  handleKpiGet(new URLSearchParams(query), viewer, { now: NOW, readDaily: async () => rows, readPeerNames: async () => peerNames });

const todoRow = (over: Partial<TodoRow> = {}): TodoRow => ({
  customerKey: "b:1", companyName: "가온정밀", lastContactDate: "2026-12-11", contractDate: "2026-09-01",
  feeState: "approved", feeFiled: 1, light: "risk", reasons: ["promise_missed"],
  reasonDetail: { promise_missed: { date: "2026-12-18", time: "14:00", channel: "전화" } }, ...over,
});
const OTHER = todoRow({ customerKey: "b:999", companyName: "남의회사XYZ" });

const todo = (query: string, viewer: Partial<KpiTodoViewer> = {}, rows: TodoRow[] = [todoRow(), OTHER]) =>
  handleKpiTodoGet(new URLSearchParams(query), { ...ME, allowedKeys: ["b:1"], ...viewer }, { now: NOW, readTodoRows: async () => rows });

function data(result: KpiHandlerResult<unknown>): unknown {
  if (!result.body.success) throw new Error(`성공 응답이어야 한다: ${result.body.error.message}`);
  return result.body.data;
}

function failure(result: KpiHandlerResult<unknown>): { status: number; code: string; message: string } {
  if (result.body.success) throw new Error("실패 응답이어야 한다");
  return { status: result.status, ...result.body.error };
}

afterEach(() => vi.restoreAllMocks());

describe("지표 읽기", () => {
  it("본인은 200 — 기본 기간 30일·범위 전체", async () => {
    const result = await get("");
    expect(result.status).toBe(200);
    expect(data(result)).toMatchObject({ period: "30d", group: "all", me: { name: "한서윤" } });
  });

  it("담당도 관리자도 아니면 403, 이름이 빈 계정도 403", async () => {
    expect(failure(await get("", STRANGER))).toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(failure(await get("", { name: "  ", isAdmin: false }))).toMatchObject({ status: 403 });
    expect(failure(await get("", { name: "*all", isAdmin: false }))).toMatchObject({ status: 403 });
  });

  it("집계 시각을 읽지 못해도 담당이 아니면 403", async () => {
    const broken = sampleRows().map((row) => ({ ...row, computedAt: "깨진 시각" }));
    expect(failure(await get("", STRANGER, broken))).toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(data(await get("", ME, broken))).toMatchObject({ asOf: null, me: { name: "한서윤" } });
  });

  it("관리자는 자기 줄이 없어도 200(me=null)", async () => {
    expect(data(await get("", ADMIN))).toMatchObject({ me: null, standing: null });
  });

  it("아직 집계한 줄이 없으면 누구에게나 빈 응답 200", async () => {
    const result = await get("", STRANGER, []);
    expect(result.status).toBe(200);
    expect(data(result)).toMatchObject({ asOf: null, me: null, peers: [] });
  });

  it("잘못된 기간·범위는 400", async () => {
    expect(failure(await get("period=1y"))).toMatchObject({ status: 400, code: "BAD_REQUEST" });
    expect(failure(await get("group=out"))).toMatchObject({ status: 400 });
    expect(data(await get("period=quarter&group=ex"))).toMatchObject({ period: "quarter", group: "ex" });
  });

  it("요청이 보낸 이름·열쇠는 무시한다", async () => {
    const result = await get("name=오지훈&consultantKey=오지훈&viewer=대표&isAdmin=1");
    expect(data(result)).toMatchObject({ me: { name: "한서윤" } });
    expect(JSON.stringify(result.body)).not.toContain("222000000");
    expect(failure(await get("name=한서윤", STRANGER))).toMatchObject({ status: 403 });
  });

  it("별칭 설정이면 남의 실명 0건", async () => {
    const text = JSON.stringify((await get("", ME, sampleRows(), "alias")).body);
    for (const name of ["오지훈", "문태오", "강도현", "백시우", "임나경"]) expect(text).not.toContain(name);
    expect(text).toContain("한서윤");
  });

  it("읽기가 실패하면 500 — 안쪽 사정을 글에 싣지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await handleKpiGet(new URLSearchParams(""), ME, {
      now: NOW,
      readDaily: async () => { throw new Error("relation ConsultingKpiDaily does not exist"); },
      readPeerNames: async () => "real",
    });
    expect(failure(result)).toEqual({ status: 500, code: "INTERNAL", message: "성과 자료를 읽지 못했습니다. 잠시 후 다시 시도해 주세요." });
  });
});

describe("본인 할 일", () => {
  it("본인 열쇠 안의 고객만, 업체·글·열쇠 세 칸만 돌려준다", async () => {
    const result = await todo("metric=promise");
    expect(data(result)).toEqual({
      metric: "promise",
      items: [{ customerKey: "b:1", companyName: "가온정밀", text: "12/18 14:00 전화 약속을 지키지 않음" }],
    });
    const text = JSON.stringify(result.body);
    expect(text).not.toContain("남의회사XYZ");
    expect(text).not.toContain("b:999");
  });

  it("관리자도 남의 고객은 할 일에 섞이지 않는다", async () => {
    const result = await todo("metric=fee60", { ...ADMIN, allowedKeys: [] });
    expect(data(result)).toEqual({ metric: "fee60", items: [] });
  });

  it("맡은 고객이 없고 관리자도 아니면 403", async () => {
    expect(failure(await todo("metric=fee60", { allowedKeys: [] }))).toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("같은 고객이 두 번 와도 한 줄, 해당 없는 고객은 뺀다", async () => {
    const rows = [todoRow(), todoRow(), todoRow({ customerKey: "b:2", feeState: "received" })];
    const result = await todo("metric=fee60", { allowedKeys: ["b:1", "b:2"] }, rows);
    expect(data(result)).toMatchObject({ items: [{ customerKey: "b:1" }] });
    expect(JSON.stringify(result.body)).not.toContain("b:2");
  });

  it("모르는 지표는 400, 읽기 실패는 500", async () => {
    expect(failure(await todo("metric=salary"))).toMatchObject({ status: 400 });
    expect(failure(await todo(""))).toMatchObject({ status: 400 });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await handleKpiTodoGet(new URLSearchParams("metric=risk"), { ...ME, allowedKeys: ["b:1"] }, {
      now: NOW,
      readTodoRows: async () => { throw new Error("boom"); },
    });
    expect(failure(result)).toMatchObject({ status: 500, message: "할 일을 읽지 못했습니다. 잠시 후 다시 시도해 주세요." });
  });
});
