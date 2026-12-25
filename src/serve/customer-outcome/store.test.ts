// 성과 줄 저장 한 벌(NO.1092). 입력 표는 ERP 의 「지금 답」 계약 시험을 옮긴 것이다(일부러 바꾼 답만 다르다).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as store from "./store";

const APP = "erp" as const;

type Body = Record<string, unknown>;
type Row = Body & { id: string; customerKey: string; version: number; deletedAt: Date | null; createdAt: Date };

const NOW = "2026-12-25T01:00:00.000Z";
const SEEDED = "2026-12-01T00:00:00.000Z";
const CUSTOMER = "b:1111111111";
const COMPANY = "업체 01";
const actor = { id: "u1", name: "담당자 1", app: APP };
const UPDATED_BY = { updatedById: "u1", updatedByName: "담당자 1", updatedApp: APP };
const UPLOADED = ["file-0001", "file-0002"];
const LINK = { bucketKey: "B1", bucketAttempt: 2 };

const M_KIND = "종류를 골라 주세요.";
const M_STAGE = "단계를 골라 주세요.";
const M_GUARANTEE = "「보증 완료」는 정책자금·보증 종류에만 있습니다.";
const M_RECEIVED = "「수령 완료」는 수령 날짜와 금액을 넣어야 저장됩니다.";
const M_BAD_VALUE = "날짜·금액 값이 올바르지 않습니다.";
const M_AMOUNT = "금액은 0 이상의 원 단위 숫자여야 합니다.";
const M_FILE_COUNT = "증빙 파일은 20개까지 붙일 수 있습니다.";
const M_FILE_SHAPE = "증빙 파일 정보가 올바르지 않습니다.";
const M_NOT_UPLOADED = "올리지 않은 증빙 파일이 섞여 있습니다. 파일을 다시 올려 주세요.";
const M_VERSION = "version 값이 필요합니다.";
const M_CONFLICT = "다른 사람이 먼저 고쳤습니다. 새로 고친 뒤 다시 저장해 주세요.";
const M_NOT_FOUND = "성과 줄을 찾을 수 없습니다.";
const M_MOVE = "다른 업체로 옮길 수 없습니다.";

/** 메모리에 줄을 담는 가짜 DB. 판 번호·지운 시각 조건은 실제처럼 견준다. */
const rows = new Map<string, Row>();
let seq = 0;

const db = {
  customerOutcome: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  upload: { count: vi.fn() },
};

function install() {
  db.customerOutcome.create.mockImplementation(async ({ data }: { data: Body }) => {
    const row = {
      needsReview: false,
      source: "manual",
      sourceRef: null,
      version: 1,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
      id: `o${++seq}`,
    } as unknown as Row;
    rows.set(row.id, row);
    return structuredClone(row);
  });
  db.customerOutcome.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
    const row = rows.get(where.id);
    return row ? structuredClone(row) : null;
  });
  db.customerOutcome.findUniqueOrThrow.mockImplementation(async ({ where }: { where: { id: string } }) => {
    const row = rows.get(where.id);
    if (!row) throw new Error("없는 줄");
    return structuredClone(row);
  });
  db.customerOutcome.findMany.mockImplementation(async ({ where }: { where: { customerKey: { in: string[] } } }) =>
    [...rows.values()]
      .filter((r) => where.customerKey.in.includes(r.customerKey) && r.deletedAt === null)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .map((r) => structuredClone(r)),
  );
  db.customerOutcome.updateMany.mockImplementation(
    async ({ where, data }: { where: { id: string; customerKey: string; version: number; deletedAt?: null | { not: null } }; data: Body }) => {
      const row = rows.get(where.id);
      // Prisma 는 없는 조건을 건너뛴다. 가짜도 똑같이 해야 지움·판 번호 조건이 빠진 것을 잡는다.
      const deletedOk = row && (where.deletedAt === undefined || (where.deletedAt === null) === (row.deletedAt === null));
      const versionOk = row && (where.version === undefined || row.version === where.version);
      if (!row || row.customerKey !== where.customerKey || !versionOk || !deletedOk) return { count: 0 };
      const { version, ...rest } = data as Body & { version: { increment: number } };
      Object.assign(row, rest, { version: row.version + version.increment, updatedAt: new Date() });
      return { count: 1 };
    },
  );
  db.upload.count.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
    // 실제 표는 같은 번호를 두 번 물어도 한 줄로 센다.
    UPLOADED.filter((id) => where.id.in.includes(id)).length,
  );
}

const EMPTY = {
  policyName: "",
  appliedAt: null,
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  files: [],
  memo: "",
};

/** 고치기 시험의 출발 줄. */
const APPLIED = { ...EMPTY, kind: "fund", stage: "applied", policyName: "창업자금", appliedAt: "2026-10-01" };

function seed(over: Body = {}): Row {
  const row = {
    id: "o1",
    customerKey: CUSTOMER,
    companyName: COMPANY,
    ...APPLIED,
    needsReview: false,
    source: "manual",
    sourceRef: null,
    createdById: "u0",
    createdByName: "담당자 0",
    createdApp: "seed",
    updatedById: "u0",
    updatedByName: "담당자 0",
    updatedApp: "seed",
    history: [],
    version: 1,
    deletedAt: null,
    bucketKey: null,
    bucketAttempt: null,
    createdAt: new Date(SEEDED),
    updatedAt: new Date(SEEDED),
    ...over,
  } as unknown as Row;
  rows.set(row.id, row);
  return row;
}

const historyEntry = (action: string, changes?: Body) => ({
  at: NOW,
  byId: "u1",
  byName: "담당자 1",
  app: APP,
  action,
  ...(changes ? { changes } : {}),
});

const create = (body: Body, companyName = COMPANY) => store.createOutcome(db, { customerKey: CUSTOMER, companyName, body, actor });
const update = (body: Body, link?: store.OutcomeLink | null) => store.updateOutcome(db, "o1", { version: 1, ...body }, actor, link);
const written = () => db.customerOutcome.updateMany.mock.calls[0][0].data;
const queries = () => [...Object.values(db.customerOutcome), db.upload.count].reduce((n, fn) => n + fn.mock.calls.length, 0);

async function expectFail(promise: Promise<unknown>, status: number, code: string, message: string) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(store.CustomerOutcomeError);
  expect(err).toMatchObject({ name: "CustomerOutcomeError", status, code, message });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
  rows.clear();
  seq = 0;
  install();
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── 새로 만들기 ─────────────────────────────────────────────

const CREATE_OK: { name: string; body: Body; saved: Body & { amount: bigint | null } }[] = [
  {
    name: "신청 — 정책명 앞뒤 빈칸을 지운다",
    body: { kind: "fund", stage: "applied", policyName: " 창업자금 ", appliedAt: "2026-10-01" },
    saved: { ...EMPTY, kind: "fund", stage: "applied", policyName: "창업자금", appliedAt: "2026-10-01" },
  },
  {
    name: "선정 — 쉼표 든 금액 글자를 숫자로 저장한다",
    body: { kind: "grant", stage: "selected", policyName: "바우처", appliedAt: "2026-10-01", selectedAt: "2026-10-20", amount: "30,000,000" },
    saved: {
      ...EMPTY,
      kind: "grant",
      stage: "selected",
      policyName: "바우처",
      appliedAt: "2026-10-01",
      selectedAt: "2026-10-20",
      amount: BigInt(30000000),
    },
  },
  {
    name: "보증 완료",
    body: { kind: "guarantee", stage: "guaranteed", guaranteedAt: "2026-11-01", amount: 100000000 },
    saved: { ...EMPTY, kind: "guarantee", stage: "guaranteed", guaranteedAt: "2026-11-01", amount: BigInt(100000000) },
  },
  {
    name: "수령 — 파일 이름·메모 앞뒤 빈칸을 지우고 파일의 다른 값은 버린다",
    body: {
      kind: "fund",
      stage: "received",
      receivedAt: "2026-11-20",
      amount: "100000000",
      files: [{ id: "file-0001", name: " 증빙.pdf ", extra: "버림" }],
      memo: "  메모  ",
    },
    saved: {
      ...EMPTY,
      kind: "fund",
      stage: "received",
      receivedAt: "2026-11-20",
      amount: BigInt(100000000),
      files: [{ id: "file-0001", name: "증빙.pdf" }],
      memo: "메모",
    },
  },
  {
    name: "안 됨",
    body: { kind: "fund", stage: "failed", failedAt: "2026-11-05" },
    saved: { ...EMPTY, kind: "fund", stage: "failed", failedAt: "2026-11-05" },
  },
  { name: "신청 날짜 없는 신청도 저장한다", body: { kind: "fund", stage: "applied" }, saved: { ...EMPTY, kind: "fund", stage: "applied" } },
  { name: "선정 날짜 없는 선정도 저장한다", body: { kind: "fund", stage: "selected" }, saved: { ...EMPTY, kind: "fund", stage: "selected" } },
  {
    name: "보증 날짜 없는 보증 완료도 저장한다",
    body: { kind: "fund", stage: "guaranteed" },
    saved: { ...EMPTY, kind: "fund", stage: "guaranteed" },
  },
  { name: "안 됨 날짜 없는 안 됨도 저장한다", body: { kind: "fund", stage: "failed" }, saved: { ...EMPTY, kind: "fund", stage: "failed" } },
  {
    name: "인증 수령은 금액 없이 저장한다",
    body: { kind: "cert", stage: "received", receivedAt: "2026-11-20" },
    saved: { ...EMPTY, kind: "cert", stage: "received", receivedAt: "2026-11-20" },
  },
  {
    name: "빈 날짜 글자·빈 금액 글자·빈 파일·빈 정책명은 빈 값이다",
    body: { kind: "fund", stage: "applied", appliedAt: "", amount: "", files: null, policyName: null, memo: null },
    saved: { ...EMPTY, kind: "fund", stage: "applied" },
  },
  {
    name: "지금 값: 빈칸뿐인 금액 글자는 0 으로 저장한다",
    body: { kind: "fund", stage: "applied", amount: "   " },
    saved: { ...EMPTY, kind: "fund", stage: "applied", amount: BigInt(0) },
  },
  {
    name: "지금 값: 쉼표뿐인 금액 글자는 0 으로 저장한다",
    body: { kind: "fund", stage: "applied", amount: "," },
    saved: { ...EMPTY, kind: "fund", stage: "applied", amount: BigInt(0) },
  },
  {
    name: "지금 값: 16진수 꼴 금액 글자도 받는다",
    body: { kind: "fund", stage: "applied", amount: "0x10" },
    saved: { ...EMPTY, kind: "fund", stage: "applied", amount: BigInt(16) },
  },
  {
    name: "아주 큰 금액도 안전한 정수 끝까지 받는다",
    body: { kind: "fund", stage: "applied", amount: Number.MAX_SAFE_INTEGER },
    saved: { ...EMPTY, kind: "fund", stage: "applied", amount: BigInt("9007199254740991") },
  },
  {
    name: "이름이 빈칸인 파일은 「파일」로 저장한다",
    body: { kind: "fund", stage: "applied", files: [{ id: "file-0001", name: "  " }] },
    saved: { ...EMPTY, kind: "fund", stage: "applied", files: [{ id: "file-0001", name: "파일" }] },
  },
  {
    name: "정책명 200자·메모 2000자까지 받는다",
    body: { kind: "other", stage: "applied", policyName: "가".repeat(200), memo: "나".repeat(2000) },
    saved: { ...EMPTY, kind: "other", stage: "applied", policyName: "가".repeat(200), memo: "나".repeat(2000) },
  },
  {
    name: "확인 필요·출처·만든 사람·지운 시각·업체 열쇠 같은 칸은 요청 몸에서 받지 않는다",
    body: {
      kind: "fund",
      stage: "applied",
      needsReview: true,
      source: "backfill",
      createdByName: "남",
      deletedAt: "2026-01-01",
      customerKey: "b:9999999999",
      companyName: "다른 업체",
      version: 9,
      history: [],
    },
    saved: { ...EMPTY, kind: "fund", stage: "applied" },
  },
];

const invalid = (name: string, body: Body, message: string) => ({ name, body, status: 400, code: "VALIDATION", message });
const base = { kind: "fund", stage: "applied" };
const received = { kind: "fund", stage: "received", receivedAt: "2026-11-20", amount: 1000 };

const INVALID_BODIES = [
  invalid("모르는 종류", { ...base, kind: "card" }, M_KIND),
  invalid("빈 종류", { ...base, kind: "" }, M_KIND),
  invalid("종류 없음", { stage: "applied" }, M_KIND),
  invalid("모르는 단계", { ...base, stage: "done" }, M_STAGE),
  invalid("단계 없음", { kind: "fund" }, M_STAGE),
  invalid("종류·단계가 다 틀리면 종류부터 말한다", { kind: "card", stage: "done" }, M_KIND),
  invalid("무상지원금의 보증 완료", { kind: "grant", stage: "guaranteed" }, M_GUARANTEE),
  invalid("수령 날짜 없는 수령", { kind: "fund", stage: "received", amount: 1000 }, M_RECEIVED),
  invalid("금액 없는 수령", { kind: "fund", stage: "received", receivedAt: "2026-11-20" }, M_RECEIVED),
  invalid("금액 0 인 수령", { ...received, amount: 0 }, M_RECEIVED),
  invalid("빗금 날짜", { ...base, appliedAt: "2026/10/01" }, "신청 날짜는 YYYY-MM-DD 날짜여야 합니다."),
  invalid("없는 날짜", { ...base, selectedAt: "2026-02-30" }, "선정·승인 날짜는 YYYY-MM-DD 날짜여야 합니다."),
  invalid("숫자 날짜", { ...base, guaranteedAt: 20261001 }, "보증 완료 날짜는 YYYY-MM-DD 날짜여야 합니다."),
  invalid("글자 날짜", { ...base, receivedAt: "어제" }, "수령 날짜는 YYYY-MM-DD 날짜여야 합니다."),
  invalid("13월", { ...base, failedAt: "2026-13-01" }, "안 됨 날짜는 YYYY-MM-DD 날짜여야 합니다."),
  invalid("음수 금액", { ...base, amount: -1 }, M_AMOUNT),
  invalid("음수 금액 글자", { ...base, amount: "-1" }, M_AMOUNT),
  invalid("글자 금액", { ...base, amount: "1억" }, M_AMOUNT),
  invalid("소수 금액", { ...base, amount: 1.5 }, M_AMOUNT),
  invalid("참거짓 금액", { ...base, amount: true }, M_AMOUNT),
  invalid("안전한 정수보다 큰 금액", { ...base, amount: 9007199254740992 }, M_AMOUNT),
  invalid("끝없는 수", { ...base, amount: Number.POSITIVE_INFINITY }, M_AMOUNT),
  invalid("지금 값: 파일이 목록이 아니어도 「20개까지」라고 말한다", { ...base, files: "file-0001" }, M_FILE_COUNT),
  invalid("파일 21개", { ...base, files: Array.from({ length: 21 }, () => ({ id: "file-0001", name: "a" })) }, M_FILE_COUNT),
  invalid("짧은 파일 번호", { ...base, files: [{ id: "short", name: "a" }] }, M_FILE_SHAPE),
  invalid("파일 이름 없음", { ...base, files: [{ id: "file-0001" }] }, M_FILE_SHAPE),
  invalid("파일 이름 256자", { ...base, files: [{ id: "file-0001", name: "a".repeat(256) }] }, M_FILE_SHAPE),
  invalid("빈 파일 칸", { ...base, files: [null] }, M_FILE_SHAPE),
  invalid("올리지 않은 파일", { ...base, files: [{ id: "file-9999", name: "a" }] }, M_NOT_UPLOADED),
  invalid("정책명 201자", { ...base, policyName: "가".repeat(201) }, "정책명은(는) 200자까지 넣을 수 있습니다."),
  invalid("글자가 아닌 정책명", { ...base, policyName: 5 }, "정책명 값이 올바르지 않습니다."),
  invalid("메모 2001자", { ...base, memo: "나".repeat(2001) }, "메모은(는) 2000자까지 넣을 수 있습니다."),
  invalid("글자가 아닌 메모", { ...base, memo: {} }, "메모 값이 올바르지 않습니다."),
];

describe("새로 만들기", () => {
  it.each(CREATE_OK)("$name", async ({ body, saved }) => {
    const dto = await create(body);
    expect(db.customerOutcome.create).toHaveBeenCalledTimes(1);
    expect(db.customerOutcome.create.mock.calls[0][0].data).toStrictEqual({
      ...saved,
      customerKey: CUSTOMER,
      companyName: COMPANY,
      createdById: "u1",
      createdByName: "담당자 1",
      createdApp: APP,
      ...UPDATED_BY,
      history: [historyEntry("create")],
    });
    expect(dto).toStrictEqual({
      ...saved,
      amount: saved.amount === null ? null : Number(saved.amount),
      id: "o1",
      customerKey: CUSTOMER,
      companyName: COMPANY,
      needsReview: false,
      source: "manual",
      createdAt: NOW,
      updatedAt: NOW,
      createdByName: "담당자 1",
      createdApp: APP,
      updatedByName: "담당자 1",
      updatedApp: APP,
      version: 1,
    });
  });

  it.each(INVALID_BODIES)("저장하지 않는다: $name", async ({ body, status, code, message }) => {
    await expectFail(create(body), status, code, message);
    expect(db.customerOutcome.create).not.toHaveBeenCalled();
  });

  it("업체 이름은 앞뒤 빈칸을 지우고 200자에서 자른다", async () => {
    const dto = await create(base, `  ${"가".repeat(201)}  `);
    expect(dto.companyName).toBe("가".repeat(200));
  });
});

// ─── 고치기 ──────────────────────────────────────────────────

const UPDATE_OK: { name: string; start: Body; body: Body; patch: Body; changes: Body }[] = [
  {
    name: "신청 → 안 됨",
    start: {},
    body: { stage: "failed", failedAt: "2026-11-05" },
    patch: { stage: "failed", failedAt: "2026-11-05" },
    changes: { stage: { from: "applied", to: "failed" }, failedAt: { from: null, to: "2026-11-05" } },
  },
  {
    name: "신청 → 안 됨(날짜 없이)",
    start: {},
    body: { stage: "failed" },
    patch: { stage: "failed" },
    changes: { stage: { from: "applied", to: "failed" } },
  },
  {
    name: "안 됨 → 선정에서 failedAt 에 빈 글자를 보내면 비운다",
    start: { stage: "failed", failedAt: "2026-11-05" },
    body: { stage: "selected", selectedAt: "2026-12-20", failedAt: "" },
    patch: { stage: "selected", selectedAt: "2026-12-20", failedAt: null },
    changes: {
      stage: { from: "failed", to: "selected" },
      selectedAt: { from: null, to: "2026-12-20" },
      failedAt: { from: "2026-11-05", to: null },
    },
  },
  {
    name: "안 됨 → 선정에서 failedAt 에 null 을 보내면 비운다",
    start: { stage: "failed", failedAt: "2026-11-05" },
    body: { stage: "selected", failedAt: null },
    patch: { stage: "selected", failedAt: null },
    changes: { stage: { from: "failed", to: "selected" }, failedAt: { from: "2026-11-05", to: null } },
  },
  {
    name: "선정 → 수령",
    start: { stage: "selected", selectedAt: "2026-10-20" },
    body: { stage: "received", receivedAt: "2026-11-20", amount: "100,000,000" },
    patch: { stage: "received", receivedAt: "2026-11-20", amount: BigInt(100000000) },
    changes: {
      stage: { from: "selected", to: "received" },
      receivedAt: { from: null, to: "2026-11-20" },
      amount: { from: null, to: 100000000 },
    },
  },
  {
    name: "수령 → 안 됨 — 수령 날짜와 금액은 남는다",
    start: { stage: "received", receivedAt: "2026-11-20", amount: BigInt(100000000) },
    body: { stage: "failed", failedAt: "2026-12-01" },
    patch: { stage: "failed", failedAt: "2026-12-01" },
    changes: { stage: { from: "received", to: "failed" }, failedAt: { from: null, to: "2026-12-01" } },
  },
  {
    name: "금액 지우기",
    start: { stage: "selected", amount: BigInt(5000) },
    body: { amount: "" },
    patch: { amount: null },
    changes: { amount: { from: 5000, to: null } },
  },
  {
    name: "파일 붙이기",
    start: {},
    body: { files: [{ id: "file-0002", name: "b.pdf" }] },
    patch: { files: [{ id: "file-0002", name: "b.pdf" }] },
    changes: { files: { from: [], to: [{ id: "file-0002", name: "b.pdf" }] } },
  },
  {
    name: "종류 바꾸기",
    start: {},
    body: { kind: "grant" },
    patch: { kind: "grant" },
    changes: { kind: { from: "fund", to: "grant" } },
  },
  {
    name: "지금 값: 저장된 신청 날짜 꼴이 틀려도 그 칸을 안 보내면 다른 칸은 고친다",
    start: { appliedAt: "2026/10/01" },
    body: { memo: "메모" },
    patch: { memo: "메모" },
    changes: { memo: { from: "", to: "메모" } },
  },
];

const NO_CHANGE: { name: string; body: Body }[] = [
  { name: "보낸 칸 없음", body: {} },
  { name: "같은 단계", body: { stage: "applied" } },
  { name: "빈칸만 다른 정책명", body: { policyName: " 창업자금 " } },
  { name: "같은 업체 열쇠", body: { customerKey: CUSTOMER } },
  { name: "받지 않는 칸만 보냄", body: { needsReview: true, source: "backfill", companyName: "다른 업체" } },
  { name: "빈 값을 다시 비움", body: { amount: "", selectedAt: "", memo: "", files: [] } },
];

const UPDATE_FAIL: { name: string; start: Body; body: Body; status: number; code: string; message: string }[] = [
  { name: "판 번호 없음", start: {}, body: { memo: "x", version: undefined }, status: 400, code: "VALIDATION", message: M_VERSION },
  { name: "글자 판 번호", start: {}, body: { memo: "x", version: "1" }, status: 400, code: "VALIDATION", message: M_VERSION },
  { name: "판 번호 0", start: {}, body: { memo: "x", version: 0 }, status: 400, code: "VALIDATION", message: M_VERSION },
  { name: "소수 판 번호", start: {}, body: { memo: "x", version: 1.5 }, status: 400, code: "VALIDATION", message: M_VERSION },
  { name: "어긋난 판 번호", start: {}, body: { memo: "x", version: 2 }, status: 409, code: "CONFLICT", message: M_CONFLICT },
  {
    name: "판 번호가 어긋나면 틀린 값보다 먼저 말한다",
    start: {},
    body: { kind: "card", version: 2 },
    status: 409,
    code: "CONFLICT",
    message: M_CONFLICT,
  },
  { name: "지운 줄", start: { deletedAt: new Date(SEEDED) }, body: { memo: "x" }, status: 404, code: "NOT_FOUND", message: M_NOT_FOUND },
  { name: "없는 줄", start: { id: "o9" }, body: { memo: "x" }, status: 404, code: "NOT_FOUND", message: M_NOT_FOUND },
  { name: "다른 업체로 옮기기", start: {}, body: { customerKey: "b:9999999999" }, status: 400, code: "VALIDATION", message: M_MOVE },
  { name: "금액 없이 수령", start: {}, body: { stage: "received", receivedAt: "2026-11-20" }, status: 400, code: "VALIDATION", message: M_RECEIVED },
  {
    name: "보증 완료 줄의 종류를 무상지원금으로",
    start: { stage: "guaranteed" },
    body: { kind: "grant" },
    status: 400,
    code: "VALIDATION",
    message: M_GUARANTEE,
  },
  {
    name: "틀린 날짜",
    start: {},
    body: { selectedAt: "2026-02-30" },
    status: 400,
    code: "VALIDATION",
    message: "선정·승인 날짜는 YYYY-MM-DD 날짜여야 합니다.",
  },
  {
    name: "올리지 않은 파일 붙이기",
    start: {},
    body: { files: [{ id: "file-9999", name: "a" }] },
    status: 400,
    code: "VALIDATION",
    message: M_NOT_UPLOADED,
  },
  {
    name: "지금 값: 저장된 종류를 모르면 메모도 못 고친다",
    start: { kind: "card" },
    body: { memo: "x" },
    status: 400,
    code: "VALIDATION",
    message: M_KIND,
  },
  {
    name: "지금 값: 저장된 수령 날짜 꼴이 틀리면 메모도 못 고친다",
    start: { receivedAt: "2026/11/20" },
    body: { memo: "x" },
    status: 400,
    code: "VALIDATION",
    message: M_BAD_VALUE,
  },
];

describe("고치기", () => {
  it.each(UPDATE_OK)("$name", async ({ start, body, patch, changes }) => {
    seed(start);
    const dto = await update(body);
    expect(db.customerOutcome.updateMany).toHaveBeenCalledTimes(1);
    const [{ where, data }] = db.customerOutcome.updateMany.mock.calls[0];
    expect(where).toStrictEqual({ id: "o1", customerKey: CUSTOMER, version: 1, deletedAt: null });
    expect(data).toStrictEqual({
      ...APPLIED,
      ...start,
      ...patch,
      ...UPDATED_BY,
      history: [historyEntry("update", changes)],
      version: { increment: 1 },
    });
    expect(dto.version).toBe(2);
    expect(dto.failedAt).toBe(rows.get("o1")!.failedAt);
    expect(dto.createdApp).toBe("seed");
    expect(dto.updatedApp).toBe(APP);
  });

  it.each(NO_CHANGE)("바뀐 것이 없으면 쓰지 않고 기록도 남기지 않는다: $name", async ({ body }) => {
    const row = seed();
    const dto = await update(body);
    expect(db.customerOutcome.updateMany).not.toHaveBeenCalled();
    expect(dto.version).toBe(1);
    expect(dto.updatedApp).toBe("seed");
    expect(row.history).toStrictEqual([]);
  });

  it.each(UPDATE_FAIL)("저장하지 않는다: $name", async ({ start, body, status, code, message }) => {
    seed(start);
    await expectFail(update(body), status, code, message);
    expect(db.customerOutcome.updateMany).not.toHaveBeenCalled();
  });

  it("읽은 뒤 그사이 다른 사람이 고쳤으면 409", async () => {
    seed({ version: 2 });
    db.customerOutcome.findUnique.mockResolvedValueOnce({ ...structuredClone(rows.get("o1")!), version: 1 });
    await expectFail(update({ memo: "x" }), 409, "CONFLICT", M_CONFLICT);
    expect(rows.get("o1")!.memo).toBe("");
  });

  it("이미 붙어 있던 파일은 올린 기록을 다시 확인하지 않는다", async () => {
    seed({ files: [{ id: "file-9999", name: "옛 파일" }] });
    await update({ memo: "x" });
    expect(db.upload.count).not.toHaveBeenCalled();
    expect(db.customerOutcome.updateMany).toHaveBeenCalledTimes(1);
  });

  it("기록은 200개까지만 남기고 오래된 것부터 버린다", async () => {
    seed({ history: Array.from({ length: 200 }, (_, n) => ({ n })) });
    await update({ memo: "x" });
    const history = written().history;
    expect(history).toHaveLength(200);
    expect(history[0]).toStrictEqual({ n: 1 });
    expect(history[199]).toStrictEqual(historyEntry("update", { memo: { from: "", to: "x" } }));
  });

  it("저장된 기록이 목록이 아니면 새 기록 하나로 시작한다", async () => {
    seed({ history: null });
    await update({ memo: "x" });
    expect(written().history).toStrictEqual([historyEntry("update", { memo: { from: "", to: "x" } })]);
  });
});

// ─── 안 됨에서 벗어나기 ──────────────────────────────────────

const OUT_OF_FAILED: { stage: string; body: Body }[] = [
  { stage: "applied", body: {} },
  { stage: "selected", body: {} },
  { stage: "guaranteed", body: {} },
  { stage: "received", body: { receivedAt: "2026-12-20", amount: 1000 } },
];

describe("안 됨 줄의 안 됨 날짜", () => {
  const failed = () => seed({ stage: "failed", failedAt: "2026-11-05" });

  it.each(OUT_OF_FAILED)("$stage 로 바꾸면 failedAt 을 안 보내도 비우고 기록에 앞 날짜를 남긴다", async ({ stage, body }) => {
    failed();
    const dto = await update({ stage, ...body });
    expect(written().failedAt).toBeNull();
    expect(written().history[0].changes.failedAt).toStrictEqual({ from: "2026-11-05", to: null });
    expect(dto.failedAt).toBeNull();
  });

  it("안 됨 그대로인 저장은 날짜를 건드리지 않는다", async () => {
    failed();
    await update({ memo: "x" });
    expect(written().failedAt).toBe("2026-11-05");
  });

  it("안 됨을 다시 보내기만 하면 바뀐 것이 없다", async () => {
    failed();
    await update({ stage: "failed" });
    expect(db.customerOutcome.updateMany).not.toHaveBeenCalled();
  });

  it("벗어나면서 날짜를 함께 보내면 보낸 값을 둔다", async () => {
    failed();
    await update({ stage: "applied", failedAt: "2026-10-30" });
    expect(written().failedAt).toBe("2026-10-30");
  });
});

// ─── 정책 줄 잇기 ────────────────────────────────────────────

describe("정책 줄 잇기(link)", () => {
  const createData = () => db.customerOutcome.create.mock.calls[0][0].data;

  it("만들 때 넘기면 두 칸을 쓴다", async () => {
    await store.createOutcome(db, { customerKey: CUSTOMER, companyName: COMPANY, body: base, actor, link: LINK });
    expect(createData()).toMatchObject(LINK);
  });

  it.each([undefined, null])("만들 때 link 가 %s 이면 본문에 있어도 쓰지 않는다", async (link) => {
    await store.createOutcome(db, { customerKey: CUSTOMER, companyName: COMPANY, body: { ...base, ...LINK }, actor, link });
    expect(createData()).not.toHaveProperty("bucketKey");
    expect(createData()).not.toHaveProperty("bucketAttempt");
  });

  it("고칠 때 넘기면 두 칸을 쓰고 기록에 남긴다", async () => {
    seed();
    await update({}, LINK);
    expect(written()).toStrictEqual({
      ...APPLIED,
      ...LINK,
      ...UPDATED_BY,
      history: [historyEntry("update", { bucketKey: { from: null, to: "B1" }, bucketAttempt: { from: null, to: 2 } })],
      version: { increment: 1 },
    });
  });

  it.each([undefined, null])("고칠 때 link 가 %s 이면 본문의 두 칸은 무시한다", async (link) => {
    seed();
    await update({ ...LINK }, link);
    expect(db.customerOutcome.updateMany).not.toHaveBeenCalled();
    await update({ ...LINK, memo: "x" }, link);
    expect(written()).not.toHaveProperty("bucketKey");
    expect(written()).not.toHaveProperty("bucketAttempt");
  });

  it("이미 같은 줄에 이어져 있으면 쓰지 않는다", async () => {
    seed(LINK);
    await update({}, LINK);
    expect(db.customerOutcome.updateMany).not.toHaveBeenCalled();
  });
});

// ─── 확인 필요 ───────────────────────────────────────────────

const confirm = (body: Body) => store.confirmOutcome(db, "o1", body, actor);

describe("확인 필요 표시", () => {
  it("고치기로는 풀리지 않는다", async () => {
    seed({ needsReview: true });
    const dto = await update({ memo: "x", needsReview: false });
    expect(dto.needsReview).toBe(true);
    expect(written()).not.toHaveProperty("needsReview");
  });

  it("확인하면 풀리고 값은 다시 쓰지 않으며 기록에는 changes 가 없다", async () => {
    seed({ needsReview: true });
    const dto = await confirm({ version: 1 });
    expect(written()).toStrictEqual({
      needsReview: false,
      ...UPDATED_BY,
      history: [historyEntry("confirm")],
      version: { increment: 1 },
    });
    expect(dto.needsReview).toBe(false);
    expect(dto.version).toBe(2);
  });

  it("금액 없는 수령 줄은 확인할 수 없고 표시가 남는다", async () => {
    const row = seed({ needsReview: true, stage: "received", receivedAt: "2026-11-20" });
    await expectFail(confirm({ version: 1 }), 400, "VALIDATION", M_RECEIVED);
    expect(row.needsReview).toBe(true);
    expect(db.customerOutcome.updateMany).not.toHaveBeenCalled();
  });

  it("어긋난 판 번호로 확인하면 409", async () => {
    seed({ needsReview: true });
    await expectFail(confirm({ version: 2 }), 409, "CONFLICT", M_CONFLICT);
  });

  it("지금 값: 확인 필요가 아닌 줄은 판 번호가 어긋나도 그대로 성공한다", async () => {
    seed();
    const dto = await confirm({ version: 99 });
    expect(dto.version).toBe(1);
    expect(db.customerOutcome.updateMany).not.toHaveBeenCalled();
  });

  it("판 번호 없이 확인하면 400", async () => {
    seed({ needsReview: true });
    await expectFail(confirm({}), 400, "VALIDATION", M_VERSION);
  });
});

// ─── 지우기·되살리기 ─────────────────────────────────────────

const remove = (body: Body) => store.deleteOutcome(db, "o1", body, actor);
const restore = (version: number) => store.restoreOutcome(db, "o1", version, actor);

describe("지우기", () => {
  it("지우기는 숨김이다 — 줄과 기록이 남는다", async () => {
    seed({ history: [{ n: 0 }] });
    await expect(remove({ version: 1 })).resolves.toBeUndefined();
    expect(written()).toStrictEqual({
      deletedAt: new Date(NOW),
      ...UPDATED_BY,
      history: [{ n: 0 }, historyEntry("delete")],
      version: { increment: 1 },
    });
    expect(rows.size).toBe(1);
  });

  it("어긋난 판 번호로는 지우지 않는다", async () => {
    const row = seed();
    await expectFail(remove({ version: 2 }), 409, "CONFLICT", M_CONFLICT);
    expect(row.deletedAt).toBeNull();
  });

  it("없는 줄·판 번호 없음", async () => {
    await expectFail(remove({ version: 1 }), 404, "NOT_FOUND", M_NOT_FOUND);
    await expectFail(remove({}), 400, "VALIDATION", M_VERSION);
  });

  it("지운 줄은 고치기·확인·지우기로는 살아나지 않는다", async () => {
    const row = seed();
    await remove({ version: 1 });
    await expectFail(update({ version: 2, deletedAt: null }), 404, "NOT_FOUND", M_NOT_FOUND);
    await expectFail(confirm({ version: 2 }), 404, "NOT_FOUND", M_NOT_FOUND);
    await expectFail(remove({ version: 2 }), 404, "NOT_FOUND", M_NOT_FOUND);
    expect(await store.listOutcomes(db, [CUSTOMER])).toStrictEqual([]);
    expect(await store.findOutcomeOwner(db, "o1")).toBeNull();
    expect(row.deletedAt).toStrictEqual(new Date(NOW));
  });
});

describe("되살리기", () => {
  const deleted = () => seed({ deletedAt: new Date(SEEDED), version: 2, history: [{ n: 0 }] });

  it("지운 줄을 판 번호를 확인해 되살리고 기록을 남긴다", async () => {
    deleted();
    const dto = await restore(2);
    expect(db.customerOutcome.updateMany.mock.calls[0][0].where).toStrictEqual({
      id: "o1",
      customerKey: CUSTOMER,
      version: 2,
      deletedAt: { not: null },
    });
    expect(written()).toStrictEqual({
      deletedAt: null,
      ...UPDATED_BY,
      history: [{ n: 0 }, historyEntry("restore")],
      version: { increment: 1 },
    });
    expect(dto.version).toBe(3);
    expect((await store.listOutcomes(db, [CUSTOMER])).map((o) => o.id)).toStrictEqual(["o1"]);
  });

  it("지우지 않은 줄이면 409", async () => {
    seed();
    await expectFail(restore(1), 409, "CONFLICT", M_CONFLICT);
    expect(rows.get("o1")!.version).toBe(1);
  });

  it("없는 줄이면 404", async () => {
    await expectFail(restore(1), 404, "NOT_FOUND", M_NOT_FOUND);
  });

  it("판 번호가 다르면 409", async () => {
    const row = deleted();
    await expectFail(restore(1), 409, "CONFLICT", M_CONFLICT);
    expect(row.deletedAt).toStrictEqual(new Date(SEEDED));
  });

  it("읽은 뒤 그사이 바뀌었으면 409", async () => {
    deleted();
    db.customerOutcome.updateMany.mockResolvedValueOnce({ count: 0 });
    await expectFail(restore(2), 409, "CONFLICT", M_CONFLICT);
  });

  it("판 번호가 틀린 꼴이면 400", async () => {
    deleted();
    await expectFail(restore(0), 400, "VALIDATION", M_VERSION);
  });
});

// ─── 목록·찾기 ───────────────────────────────────────────────

describe("목록·찾기", () => {
  it("업체 열쇠가 없으면 읽지 않고 빈 목록", async () => {
    expect(await store.listOutcomes(db, [])).toStrictEqual([]);
    expect(db.customerOutcome.findMany).not.toHaveBeenCalled();
  });

  it("그 업체의 안 지운 줄만, 만든 순서대로", async () => {
    seed({ id: "o3", createdAt: new Date("2026-12-03T00:00:00Z") });
    seed({ id: "o2", createdAt: new Date("2026-12-02T00:00:00Z") });
    seed({ id: "o4", deletedAt: new Date(SEEDED) });
    seed({ id: "o5", customerKey: "b:2222222222" });
    const list = await store.listOutcomes(db, [CUSTOMER]);
    expect(list.map((o) => o.id)).toStrictEqual(["o2", "o3"]);
    expect(db.customerOutcome.findMany.mock.calls[0][0]).toStrictEqual({
      where: { customerKey: { in: [CUSTOMER] }, deletedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  });

  it("주인 찾기 — 업체 열쇠·종류·단계를 돌려준다", async () => {
    seed();
    expect(await store.findOutcomeOwner(db, "o1")).toStrictEqual({ customerKey: CUSTOMER, kind: "fund", stage: "applied" });
    expect(db.customerOutcome.findUnique.mock.calls[0][0]).toStrictEqual({
      where: { id: "o1" },
      select: { customerKey: true, kind: true, stage: true, deletedAt: true },
    });
  });

  it("주인 찾기 — 없는 줄과 지운 줄은 null", async () => {
    seed({ deletedAt: new Date(SEEDED) });
    expect(await store.findOutcomeOwner(db, "o1")).toBeNull();
    expect(await store.findOutcomeOwner(db, "o9")).toBeNull();
  });
});

// ─── 질의 수 ─────────────────────────────────────────────────

describe("질의 수", () => {
  const file = { files: [{ id: "file-0001", name: "a" }] };

  it("만들기는 2번", async () => {
    await store.createOutcome(db, { customerKey: CUSTOMER, companyName: COMPANY, body: { ...base, ...file }, actor, link: LINK });
    expect(queries()).toBe(2);
  });

  it("고치기는 4번을 넘지 않는다", async () => {
    seed();
    await update(file, LINK);
    expect(queries()).toBe(4);
  });
});

// ─── 되돌리기 ────────────────────────────────────────────────

describe("앞 값으로 되돌리기", () => {
  const selected = () => seed({ stage: "selected", selectedAt: "2026-12-20", amount: BigInt(500), version: 2 });

  it("저장 직후 판 번호면 앞 값을 적고, 글자 금액은 숫자 칸으로 돌리며 이력을 남긴다", async () => {
    selected();
    const dto = await store.restoreOutcomeFields(db, "o1", 2, { stage: "applied", selectedAt: null, amount: "300" }, actor);

    expect(rows.get("o1")).toMatchObject({ stage: "applied", selectedAt: null, amount: BigInt(300), version: 3, ...UPDATED_BY });
    expect(dto).toMatchObject({ stage: "applied", selectedAt: null, amount: 300, version: 3 });
    expect(rows.get("o1")?.history).toStrictEqual([
      historyEntry("update", { stage: { from: "selected", to: "applied" }, selectedAt: { from: "2026-12-20", to: null }, amount: { from: 500, to: 300 } }),
    ]);
  });

  it("금액이 없던 줄은 비운다", async () => {
    selected();
    await store.restoreOutcomeFields(db, "o1", 2, { amount: null }, actor);
    expect(rows.get("o1")?.amount).toBeNull();
  });

  it.each([
    ["그 뒤에 고친 줄", { version: 3 }],
    ["그 뒤에 지운 줄", { deletedAt: new Date(SEEDED) }],
  ])("%s 은 409 이고 그대로 둔다", async (_name, over) => {
    seed({ stage: "selected", version: 2, ...over });
    const before = structuredClone(rows.get("o1"));
    await expectFail(store.restoreOutcomeFields(db, "o1", 2, { stage: "applied" }, actor), 409, "CONFLICT", M_CONFLICT);
    expect(rows.get("o1")).toStrictEqual(before);
  });
});

describe("이은 두 칸 비우기", () => {
  it("두 칸만 비우고 이력을 남긴다", async () => {
    seed(LINK);
    const dto = await store.unlinkOutcome(db, "o1", 1, actor);

    expect(rows.get("o1")).toMatchObject({ bucketKey: null, bucketAttempt: null, stage: "applied", version: 2 });
    expect(dto.version).toBe(2);
    expect(rows.get("o1")?.history).toStrictEqual([
      historyEntry("update", { bucketKey: { from: "B1", to: null }, bucketAttempt: { from: 2, to: null } }),
    ]);
  });

  it("판 번호가 어긋나면 409", async () => {
    seed({ ...LINK, version: 4 });
    await expectFail(store.unlinkOutcome(db, "o1", 3, actor), 409, "CONFLICT", M_CONFLICT);
    expect(rows.get("o1")).toMatchObject(LINK);
  });
});

describe("이은 두 칸 쓰기", () => {
  it("덜 채워진 옛 줄도 두 칸만 쓰고 이력을 남긴다", async () => {
    seed({ stage: "received", receivedAt: null, amount: null });
    const dto = await store.linkOutcome(db, "o1", 1, LINK, actor);

    expect(rows.get("o1")).toMatchObject({ ...LINK, stage: "received", amount: null, version: 2 });
    expect(dto.version).toBe(2);
    expect(rows.get("o1")?.history).toStrictEqual([
      historyEntry("update", { bucketKey: { from: null, to: "B1" }, bucketAttempt: { from: null, to: 2 } }),
    ]);
  });

  it("판 번호가 어긋나면 409", async () => {
    seed({ version: 4 });
    await expectFail(store.linkOutcome(db, "o1", 3, LINK, actor), 409, "CONFLICT", M_CONFLICT);
    expect(rows.get("o1")).toMatchObject({ bucketKey: null, bucketAttempt: null });
  });
});

describe("탈락 사유 되돌리기", () => {
  type Reason = { id: string; outcomeId: string; version: number; category: string; said: string; history: unknown };
  const reasons = new Map<string, Reason>();
  const failureDb: store.FailureUndoDb = {
    customerOutcomeFailure: {
      findUnique: async ({ where }) => structuredClone(reasons.get(where.outcomeId) ?? null),
      updateMany: async ({ where, data }) => {
        const row = [...reasons.values()].find((r) => r.id === where.id && r.version === where.version);
        if (row) Object.assign(row, data);
        return { count: row ? 1 : 0 };
      },
      deleteMany: async ({ where }) => ({ count: reasons.get(where.outcomeId)?.version === where.version && reasons.delete(where.outcomeId) ? 1 : 0 }),
    },
  };
  const reason = (): Reason => ({ id: "f1", outcomeId: "o1", version: 2, category: "gaveup", said: "", history: [{ action: "create" }] });

  beforeEach(() => {
    reasons.clear();
    reasons.set("o1", reason());
  });

  it("처음 남긴 사유는 거둔다", async () => {
    await store.undoFailure(failureDb, { outcomeId: "o1", version: 2, before: null }, actor);
    expect(reasons.has("o1")).toBe(false);
  });

  it("고친 사유는 앞 글로 돌리고 이력 한 줄을 더한다", async () => {
    await store.undoFailure(failureDb, { outcomeId: "o1", version: 2, before: { category: "budget", said: "예산이 끝남" } }, actor);
    expect(reasons.get("o1")).toStrictEqual({
      ...reason(),
      category: "budget",
      said: "예산이 끝남",
      version: 3,
      history: [{ action: "create" }, { at: NOW, byId: "u1", byName: "담당자 1", action: "undo", requestId: "" }],
    });
  });

  it.each([null, { category: "budget" }])("그 뒤에 고친 사유는 409 이고 그대로 둔다 (%o)", async (before) => {
    await expectFail(store.undoFailure(failureDb, { outcomeId: "o1", version: 1, before }, actor), 409, "CONFLICT", M_CONFLICT);
    expect(reasons.get("o1")).toStrictEqual(reason());
  });
});
