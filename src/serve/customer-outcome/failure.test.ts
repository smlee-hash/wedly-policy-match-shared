// 탈락 사유 줄 쓰기. 다시 요청한 기록(보낸 날·기관 답)과 되돌리기가 읽는 이력 꼴을 지킨다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { categoryLabel } from "../../customer-outcome/failure";
import { toFailureDto, writeFailure, type FailureStoredRow } from "./failure";

const AT = new Date("2026-12-25T01:00:00.000Z");
const OUTCOME = "o1";
const actor = { id: "u1", name: "담당자 1", app: "erp" as const };
const FILE = { uploadId: "file-0001", fileName: "통보.pdf" };
const REASON = { category: "docs" as const, said: "서류가 모자랍니다.", channel: "phone" as const };
const M_CONFLICT = "다른 화면에서 먼저 저장했습니다. 새로 고친 뒤 다시 저장해 주세요.";

const rows = new Map<string, Record<string, unknown>>();
const db = { customerOutcomeFailure: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() } };

function install() {
  db.customerOutcomeFailure.findUnique.mockImplementation(async ({ where }: { where: { outcomeId: string } }) => {
    const row = rows.get(where.outcomeId);
    return row ? structuredClone(row) : null;
  });
  db.customerOutcomeFailure.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    // 실제 표는 성과 한 건에 사유 한 줄만 받는다.
    if (rows.has(String(data.outcomeId))) throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    const row = { id: "f1", whySentAt: null, replyAt: null, againSentAt: null, version: 1, ...data };
    rows.set(String(data.outcomeId), row);
    return row;
  });
  db.customerOutcomeFailure.updateMany.mockImplementation(
    async ({ where, data }: { where: { id: string; version?: number }; data: Record<string, unknown> }) => {
      const row = [...rows.values()].find((r) => r.id === where.id && (where.version === undefined || r.version === where.version));
      if (!row) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  );
}

/** 이미 있는 사유 줄 — 근거를 묻고 답을 받은 뒤의 모습 */
function seed(over: Record<string, unknown> = {}) {
  const row = {
    id: "f1",
    outcomeId: OUTCOME,
    category: "score",
    said: "점수가 낮습니다.",
    channel: "text",
    files: [],
    notifiedAt: "2026-12-01",
    recordedById: "u0",
    recordedByName: "담당자 0",
    whySentAt: "2026-12-02",
    replyText: "기관 답",
    replyFiles: [FILE],
    replyAt: "2026-12-03",
    againSentAt: "2026-12-04",
    version: 3,
    history: [],
    ...over,
  };
  rows.set(OUTCOME, row);
  return row;
}

const write = (over: Partial<Parameters<typeof writeFailure>[1]> = {}) =>
  writeFailure(db, {
    outcomeId: OUTCOME,
    reason: REASON,
    notified: { date: "2026-12-20", renew: false },
    files: [FILE],
    actor,
    at: AT,
    requestId: "r1",
    ...over,
  });
const stored = () => rows.get(OUTCOME) as unknown as FailureStoredRow;
const entry = (action: string, prev?: Record<string, string>) => ({
  at: AT.toISOString(),
  byId: "u1",
  byName: "담당자 1",
  action,
  requestId: "r1",
  ...(prev ? { prev } : {}),
});

beforeEach(() => {
  vi.resetAllMocks();
  rows.clear();
  install();
});

describe("writeFailure", () => {
  it("없으면 만든다", async () => {
    expect(await write()).toStrictEqual({ created: true });
    expect(db.customerOutcomeFailure.create.mock.calls[0][0].data).toStrictEqual({
      ...REASON,
      files: [FILE],
      recordedById: "u1",
      recordedByName: "담당자 1",
      outcomeId: OUTCOME,
      notifiedAt: "2026-12-20",
      replyText: "",
      replyFiles: [],
      history: [entry("create")],
    });
    expect(db.customerOutcomeFailure.updateMany).not.toHaveBeenCalled();
  });

  it("있으면 고친다 — 보낸 날·기관 답·적힌 날은 남고 앞 값이 이력에 남는다", async () => {
    seed();
    expect(await write()).toStrictEqual({ created: false });
    const [{ where, data }] = db.customerOutcomeFailure.updateMany.mock.calls[0];
    expect(where).toStrictEqual({ id: "f1", version: 3 });
    expect(data).toStrictEqual({
      ...REASON,
      files: [FILE],
      recordedById: "u1",
      recordedByName: "담당자 1",
      version: 4,
      history: [entry("update", { category: "score", said: "점수가 낮습니다.", notifiedAt: "2026-12-01" })],
    });
    expect(stored()).toMatchObject({
      notifiedAt: "2026-12-01",
      whySentAt: "2026-12-02",
      replyText: "기관 답",
      replyFiles: [FILE],
      replyAt: "2026-12-03",
      againSentAt: "2026-12-04",
    });
    expect(db.customerOutcomeFailure.create).not.toHaveBeenCalled();
  });

  it("새로 통보받은 결과면 적힌 날도 바꾼다", async () => {
    seed();
    await write({ notified: { date: "2026-12-20", renew: true } });
    expect(stored().notifiedAt).toBe("2026-12-20");
  });

  it("읽은 뒤 그사이 다른 저장이 있었으면 409", async () => {
    const row = seed();
    db.customerOutcomeFailure.findUnique.mockResolvedValueOnce({ ...structuredClone(row), version: 2 });
    await expect(write()).rejects.toMatchObject({ name: "CustomerOutcomeError", status: 409, code: "CONFLICT", message: M_CONFLICT });
    expect(stored().said).toBe("점수가 낮습니다.");
  });

  it("읽은 뒤 그사이 다른 저장이 사유를 먼저 만들었으면 덮어쓰지 않고 오류를 그대로 넘긴다", async () => {
    seed();
    db.customerOutcomeFailure.findUnique.mockResolvedValueOnce(null);
    await expect(write()).rejects.toMatchObject({ code: "P2002" });
    expect(stored().said).toBe("점수가 낮습니다.");
  });

  it("저장된 이력은 지금 꼴로 다듬고 50개까지만 남긴다", async () => {
    const old = { at: "a", byId: "b", byName: "c", action: "update", requestId: "q", prev: { said: "x", n: 1 }, nextFundingId: "n1", extra: 1 };
    seed({ history: [...Array.from({ length: 50 }, () => ({ at: "old" })), "쓰레기", old] });
    await write();
    const history = db.customerOutcomeFailure.updateMany.mock.calls[0][0].data.history;
    expect(history).toHaveLength(50);
    expect(history[0]).toStrictEqual({ at: "old", byId: "", byName: "", action: "", requestId: "" });
    expect(history[48]).toStrictEqual({
      at: "a",
      byId: "b",
      byName: "c",
      action: "update",
      requestId: "q",
      prev: { said: "x", n: null },
      nextFundingId: "n1",
    });
  });

  it("requirement 를 저장했다가 다시 읽어도 「그 밖」이 되지 않는다", async () => {
    await write({ reason: { category: "requirement", said: "", channel: null } });
    const dto = toFailureDto(stored());
    expect(dto.category).toBe("requirement");
    expect(categoryLabel(dto.category)).toBe("요건이 안 맞음");
  });
});

describe("toFailureDto", () => {
  it("저장한 줄을 화면 모양으로 옮긴다", () => {
    expect(toFailureDto(seed() as unknown as FailureStoredRow)).toStrictEqual({
      outcomeId: OUTCOME,
      category: "score",
      said: "점수가 낮습니다.",
      channel: "text",
      files: [],
      notifiedAt: "2026-12-01",
      recordedByName: "담당자 0",
      whySentAt: "2026-12-02",
      replyText: "기관 답",
      replyFiles: [FILE],
      replyAt: "2026-12-03",
      againSentAt: "2026-12-04",
      version: 3,
    });
  });

  it("모르는 분류는 other, 모르는 경로는 null, 틀린 파일 칸은 비운다", () => {
    const dto = toFailureDto(seed({ category: "zzz", channel: "fax", files: "x", replyFiles: [null, { uploadId: 1 }] }) as unknown as FailureStoredRow);
    expect(dto).toMatchObject({ category: "other", channel: null, files: [], replyFiles: [{ uploadId: "", fileName: "" }] });
  });
});
