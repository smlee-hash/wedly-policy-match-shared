import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FailureStoredRow } from "../../customer-outcome/failure";
import type { OutcomeStoredRow } from "../../customer-outcome/store";
import type { BriefAnnouncementRow, DeadlineBucket, StoredDocMark } from "../../policy-deadline/types";
import { readJourneyBody } from "../action-body";
import type { ActionOf, JourneyCaseRow, JourneyContext } from "../action-types";
import { NEW_FIELDS } from "../fields";
import { followPlan } from "../follow";
import type { FundingRow } from "../funding";
import { loadCase } from "../load-case";
import { productDb, productRecord, type ProductSeed } from "../product.fixture";
import { outcomeStep } from "./outcome";

vi.mock("../follow", { spy: true });

const NOW = new Date("2026-12-24T03:00:00.000Z");
const EARLIER = new Date("2026-12-01T03:00:00.000Z");
const KEY = "b:1234567890";
const CUSTOMER = { customerKey: KEY, aliases: [], companyName: "한빛테크" };
const RECEIPT = { id: "up-00000001", name: "접수증.pdf" };
const NOTICE_FILE = { id: "up-00000002", name: "결과 통지.pdf" };
const midnight = (date: string) => new Date(`${date}T00:00:00+09:00`);

const context = (over: Partial<JourneyContext> = {}): JourneyContext => ({
  customer: CUSTOMER,
  actor: { via: "track", name: "김담당", erpUserId: "u-kim" },
  accountId: "u-kim",
  app: "erp",
  now: NOW,
  isDayOff: () => false,
  may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true },
  ...over,
});
const without = (may: Partial<JourneyContext["may"]>) => context({ may: { ...context().may, ...may } });

const copy = <Value>(value: Value): Value => structuredClone(value);

function matches(row: object, where: object): boolean {
  return Object.entries(where).every(([key, want]) => {
    const value: unknown = Reflect.get(row, key);
    if (typeof want !== "object" || want === null) return value === want;
    return "in" in want ? (want.in as unknown[]).includes(value) : value !== Reflect.get(want, "not");
  });
}

function table<Row extends object>(blank: (count: number) => Row) {
  const rows: Row[] = [];
  const find = (where: object) => rows.filter((row) => matches(row, where));
  const insert = (data: object): Row => {
    const row = Object.assign(blank(rows.length + 1), data);
    rows.push(row);
    return row;
  };
  return {
    rows,
    insert,
    async findMany({ where }: { where: object }) {
      return copy(find(where));
    },
    async findUnique({ where }: { where: object }) {
      return copy(find(where)[0] ?? null);
    },
    async findUniqueOrThrow({ where }: { where: object }) {
      return copy(find(where)[0]);
    },
    async create({ data }: { data: object }) {
      return copy(insert(data));
    },
    async updateMany({ where, data }: { where: object; data: object }) {
      const hit = find(where);
      for (const row of hit) {
        // Prisma 의 `{ increment: 1 }`
        const counted = typeof Reflect.get(data, "version") === "object" ? { version: Number(Reflect.get(row, "version")) + 1 } : {};
        Object.assign(row, data, counted);
      }
      return { count: hit.length };
    },
    async deleteMany({ where }: { where: object }) {
      const hit = find(where);
      for (const row of hit) rows.splice(rows.indexOf(row), 1);
      return { count: hit.length };
    },
  };
}

const journeyRow = (over: Partial<JourneyCaseRow> = {}): JourneyCaseRow => ({
  ...NEW_FIELDS,
  id: "j1",
  customerKey: KEY,
  ownerName: "",
  bucketKey: "B1",
  version: 3,
  title: "수출바우처",
  agency: "중소벤처기업부",
  applyEnd: "2026-12-31",
  firstSeenAt: EARLIER,
  goneAt: null,
  suggestDismissed: "",
  ...over,
});

const ANSWERED = { stage: "decided", guidedAt: EARLIER, guidedKind: "manual", guidedBy: "김담당", decision: "go", decidedAt: EARLIER, decidedBy: "김담당" };
const APPLIED = { ...ANSWERED, stage: "applied", appliedAt: EARLIER, appliedRef: RECEIPT.id, appliedBy: "김담당" };
const LOST = { ...APPLIED, stage: "closed", result: "rejected", closedAt: EARLIER, closedNote: "서류 부족" };
const WON = { ...APPLIED, stage: "closed", result: "approved", closedAt: EARLIER };

const outcomeRow = (over: Partial<OutcomeStoredRow> = {}): OutcomeStoredRow => ({
  id: "o1",
  customerKey: KEY,
  companyName: "한빛테크",
  kind: "grant",
  policyName: "수출바우처",
  stage: "applied",
  appliedAt: "2026-12-01",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  files: [],
  memo: "",
  needsReview: false,
  source: "manual",
  createdAt: EARLIER,
  updatedAt: EARLIER,
  createdByName: "",
  createdApp: "erp",
  updatedByName: "",
  updatedApp: "erp",
  version: 1,
  deletedAt: null,
  history: [],
  bucketKey: "B1",
  bucketAttempt: 1,
  ...over,
});

const NOTICE: BriefAnnouncementRow = {
  id: "a1",
  summary: "",
  targetText: "",
  applyPeriodText: "",
  amountText: "",
  attachments: [],
  raw: {},
  structure: { documents: ["사업자등록증", "근로계약서 사본", "통장 사본"] },
  structureStatus: "done",
};

function world(start: JourneyCaseRow | null, category = "무상지원금", products: ProductSeed[] = []) {
  const bucket: DeadlineBucket = {
    bucketKey: "B1",
    repAnnouncementId: "a1",
    announcementIds: ["a1"],
    title: "수출바우처",
    agency: "중소벤처기업부",
    category,
    url: "",
    applyEnd: null,
    amountText: "",
  };
  const uploads = table<{ id: string; fileName: string }>(() => ({ id: "", fileName: "" }));
  for (const file of [RECEIPT, NOTICE_FILE]) uploads.insert({ id: file.id, fileName: file.name });
  const docs = table<StoredDocMark>(() => ({ customerKey: KEY, ownerName: "", bucketKey: "B1", docKey: "", state: "none", updatedBy: "", updatedAt: EARLIER }));
  const db = {
    ...productDb(products),
    consultingPolicyJourney: table<JourneyCaseRow>(() => journeyRow()),
    consultingPolicyReview: { async findMany() { return []; } },
    policyDeadlineBucket: {
      async findUnique() {
        return bucket;
      },
      async findMany() {
        return [bucket];
      },
    },
    policyAnnouncement: {
      async findMany() {
        return [NOTICE];
      },
    },
    customerOutcome: table<OutcomeStoredRow>((count) => outcomeRow({ id: `o${count}` })),
    upload: {
      findMany: uploads.findMany,
      async count({ where }: { where: object }) {
        return (await uploads.findMany({ where })).length;
      },
    },
    consultingFunding: table<FundingRow & { closedAt: Date | null }>((count) => ({ id: `f${count}`, customerKey: KEY, name: "", outcomeId: null, receiptNo: "", docs: [], version: 1, history: [], closedAt: null })),
    customerOutcomeFailure: table<FailureStoredRow & { recordedById: string }>((count) => ({
      id: `x${count}`,
      outcomeId: "o1",
      category: "docs",
      said: "",
      channel: null,
      files: [],
      notifiedAt: "",
      recordedById: "u-old",
      recordedByName: "박컨설",
      whySentAt: null,
      replyText: "",
      replyFiles: [],
      replyAt: null,
      againSentAt: null,
      version: 1,
      history: [],
    })),
    policyDeadlineDismiss: table<{ customerKey: string; bucketKey: string; reason: string; byUserId: string | null; byName: string; createdAt: Date }>(
      () => ({ customerKey: KEY, bucketKey: "B1", reason: "자격이 안 됨", byUserId: null, byName: "김담당", createdAt: EARLIER }),
    ),
    policyGuideDoc: {
      ...docs,
      async createMany({ data }: { data: StoredDocMark[] }) {
        for (const one of data) if (!docs.rows.some((row) => row.docKey === one.docKey)) docs.insert(one);
      },
    },
  };
  if (start) db.consultingPolicyJourney.insert(start);

  const run = async (action: ActionOf<"apply" | "result" | "link-outcome">, ctx = context()) =>
    outcomeStep(db, await loadCase(db, CUSTOMER, start?.bucketKey ?? "B1", NOW), action, ctx);
  return { db, run };
}

const applyWith = (over: Partial<ActionOf<"apply">> = {}): ActionOf<"apply"> => ({
  action: "apply",
  uploadId: RECEIPT.id,
  receiptNo: "",
  appliedOn: null,
  kind: null,
  ...over,
});
const resultWith = (over: Partial<ActionOf<"result">> = {}): ActionOf<"result"> => ({
  action: "result",
  result: "approved",
  on: null,
  amount: null,
  uploadIds: [],
  reason: null,
  note: "",
  ...over,
});
const link = (outcomeId = "o1"): ActionOf<"link-outcome"> => ({ action: "link-outcome", outcomeId });

const follow = vi.mocked(followPlan);
beforeEach(() => {
  follow.mockReset();
});

describe("신청함", () => {
  it("파일과 접수 번호로 신청하면 성과 줄과 신청 줄을 만들고 단계 줄에 쓸 것을 돌려준다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));

    const step = await run(applyWith({ receiptNo: "R-100" }));

    expect(db.customerOutcome.rows).toMatchObject([
      {
        customerKey: KEY,
        companyName: "한빛테크",
        kind: "grant",
        stage: "applied",
        policyName: "수출바우처",
        appliedAt: "2026-12-24",
        files: [RECEIPT],
        memo: "",
        bucketKey: "B1",
        bucketAttempt: 1,
      },
    ]);
    expect(db.consultingFunding.rows).toMatchObject([
      {
        customerKey: KEY,
        name: "수출바우처",
        agency: "중소벤처기업부",
        source: "manual",
        receiptNo: "R-100",
        outcomeId: "o1",
        docsDoneAt: NOW,
        pickedById: "u-kim",
        pickedByName: "김담당",
      },
    ]);
    expect(step).toEqual({
      moves: [{ action: "apply", from: "decided", to: "applied", ref: { kind: "outcome", id: "o1" }, note: "신청함" }],
      change: { stage: "applied", appliedAt: NOW, appliedRef: RECEIPT.id, appliedBy: "김담당", followUpAt: null },
      sides: [
        { on: "outcome", id: "o1", version: 1, did: "create" },
        { on: "funding", id: "f1", version: 1, before: null },
      ],
      outcomeIds: ["o1"],
      basis: { files: [RECEIPT.id], receiptNo: "R-100" },
    });
  });

  it.each([
    ["guarantee", "guarantee"],
    ["grant", "grant"],
    ["loan", "fund"],
  ])("상품(%s)은 「안 맞음」으로 바뀐 뒤에도 종류를 묻지 않고 %s 성과로 적는다", async (written, kind) => {
    const bucketKey = "canon:kodit-startup";
    const { db, run } = world(journeyRow({ ...ANSWERED, bucketKey }), "기타", [productRecord({ customerKey: KEY, kind: written, outcome: "not-fit", url: null })]);

    await run(applyWith());

    expect(db.customerOutcome.rows).toMatchObject([{ kind, stage: "applied", bucketKey }]);
  });

  it("접수 번호만 넣으면 신청 줄을 근거로 적고 번호를 성과 줄 메모에 옮기지 않는다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));

    const step = await run(applyWith({ uploadId: null, receiptNo: "R-100" }));

    expect(step.change.appliedRef).toBe("funding:f1");
    expect(db.customerOutcome.rows).toMatchObject([{ memo: "", files: [] }]);
  });

  it("파일만 넣으면 신청 줄을 만들지 않는다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));

    const step = await run(applyWith());

    expect(db.consultingFunding.rows).toEqual([]);
    expect(step.sides).toEqual([{ on: "outcome", id: "o1", version: 1, did: "create" }]);
  });

  it("파일만 넣어도 카드에서 고른 같은 정책의 신청 줄을 잇는다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.consultingFunding.insert({ name: "수출 바우처" });

    const step = await run(applyWith());

    expect(db.consultingFunding.rows).toMatchObject([{ id: "f1", outcomeId: "o1", receiptNo: "", version: 2 }]);
    expect(step.sides).toContainEqual({ on: "funding", id: "f1", version: 2, before: { receiptNo: "", outcomeId: null } });
    expect(step.change.appliedRef).toBe(RECEIPT.id);
  });

  it("안내한 적 없는 정책에서 바로 눌러도 신청 기록 한 줄만 남긴다", async () => {
    const { run } = world(null);

    const step = await run(applyWith());

    expect(step.moves.map((move) => [move.action, move.from, move.to])).toEqual([["apply", "found", "applied"]]);
    expect(Object.keys(step.change).sort()).toEqual(["appliedAt", "appliedBy", "appliedRef", "followUpAt", "stage"]);
  });

  it("지난 날짜를 고르면 그날 0시(한국 시각)로 적는다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));

    const step = await run(applyWith({ appliedOn: "2026-12-20" }));

    expect(step.change.appliedAt).toEqual(midnight("2026-12-20"));
    expect(db.customerOutcome.rows[0].appliedAt).toBe("2026-12-20");
  });

  it("근거 없이 이어진 「신청」 줄이 있으면 새로 만들지 않고 그 줄에 더한다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ kind: "cert", appliedAt: "2026-12-10", version: 2 });

    const step = await run(applyWith());

    expect(db.customerOutcome.rows).toMatchObject([{ id: "o1", kind: "cert", appliedAt: "2026-12-10", files: [RECEIPT], version: 3 }]);
    expect(step.sides).toEqual([{ on: "outcome", id: "o1", version: 3, did: "update", before: { files: [] } }]);
    expect(step.change).toMatchObject({ appliedAt: midnight("2026-12-10"), appliedRef: RECEIPT.id });
    expect(step.outcomeIds).toEqual(["o1"]);
  });

  it.each([
    ["정책자금", "cert", "fund"],
    ["인증제도", null, "cert"],
    ["수출", "grant", "grant"],
  ] as const)("분야 %s 에서 화면이 %s 를 보내면 종류는 %s 다", async (category, chosen, kind) => {
    const { db, run } = world(journeyRow(ANSWERED), category);

    await run(applyWith({ kind: chosen }));

    expect(db.customerOutcome.rows[0].kind).toBe(kind);
  });

  it.each([
    ["내일 날짜", ANSWERED, "무상지원금", { appliedOn: "2026-12-25" }, context(), 400, "신청 날짜는 오늘까지만 고를 수 있습니다."],
    ["성과 저장 권한 없음", ANSWERED, "무상지원금", {}, without({ saveOutcome: false }), 403, "성과를 저장할 권한이 없습니다."],
    ["붙일 수 없는 파일", ANSWERED, "무상지원금", {}, without({ attach: async () => false }), 400, "붙일 수 없는 파일입니다. 파일을 다시 올려 주세요."],
    ["못 쓰는 종류", ANSWERED, "무상지원금", {}, without({ useKind: () => false }), 403, "이 종류는 지정된 계정만 저장할 수 있습니다."],
    ["종류를 안 고름", ANSWERED, "수출", {}, context(), 400, "종류를 골라 주세요."],
    ["이미 신청함", APPLIED, "무상지원금", {}, context(), 400, "이미 신청한 정책입니다"],
  ] as const)("%s 이면 아무것도 쓰지 않는다", async (_name, row, category, over, ctx, status, message) => {
    const { db, run } = world(journeyRow(row), category);

    await expect(run(applyWith({ receiptNo: "R-100", ...over }), ctx)).rejects.toMatchObject({ status, message });
    expect(db.customerOutcome.rows).toEqual([]);
    expect(db.consultingFunding.rows).toEqual([]);
  });

  it("근거 없이 이어진 줄이 못 쓰는 종류면 고치지 않는다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ kind: "cert" });

    await expect(run(applyWith(), without({ useKind: (kind) => kind !== "cert" }))).rejects.toMatchObject({ status: 403 });
    expect(db.customerOutcome.rows).toEqual([outcomeRow({ kind: "cert" })]);
  });
});

describe("결과", () => {
  it("성과 줄 없이 신청만 적힌 보증 상품은 보증 성과로 결과를 남긴다", async () => {
    const bucketKey = "canon:kodit-startup";
    const { db, run } = world(journeyRow({ ...APPLIED, bucketKey }), "기타", [productRecord({ customerKey: KEY })]);

    await run(resultWith());

    expect(db.customerOutcome.rows).toMatchObject([{ kind: "guarantee", stage: "selected", bucketKey }]);
  });

  const revenue = { category: "revenue", said: "매출이 모자란다고 함. 내년에 다시 넣으라고 함", channel: "phone" } as const;

  it("선정이면 이어진 성과 줄에 날짜 · 금액 · 파일을 더하고 단계 줄을 끝낸다", async () => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ files: [RECEIPT] });

    const step = await run(resultWith({ on: "2026-12-20", amount: "3,000,000", uploadIds: [NOTICE_FILE.id], note: "승인서 받음" }));

    expect(db.customerOutcome.rows).toMatchObject([
      { stage: "selected", selectedAt: "2026-12-20", amount: BigInt(3_000_000), files: [RECEIPT, NOTICE_FILE], version: 2 },
    ]);
    expect(db.customerOutcomeFailure.rows).toEqual([]);
    expect(step).toEqual({
      moves: [
        { action: "result", from: "applied", to: "closed", result: "approved", ref: { kind: "outcome", id: "o1" }, note: "선정", memo: "승인서 받음" },
      ],
      change: { stage: "closed", result: "approved", closedAt: midnight("2026-12-20"), closedNote: "", followUpAt: null },
      sides: [
        { on: "outcome", id: "o1", version: 2, did: "update", before: { stage: "applied", selectedAt: null, amount: null, files: [RECEIPT] } },
      ],
      outcomeIds: ["o1"],
      basis: { files: [NOTICE_FILE.id] },
    });
  });

  it.each([
    ["approved", "선정 · 올라온 파일을 확인하고 남김"],
    ["dropped", "포기 · 올라온 파일을 확인하고 남김"],
  ] as const)("이미 올라와 있던 파일을 골라 %s 를 남기면 확인하고 남겼다고 적는다", async (result, note) => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ files: [RECEIPT] });

    const step = await run(resultWith({ result, uploadIds: [RECEIPT.id] }));

    expect(step.moves.map((move) => move.note)).toEqual([note]);
    expect(step.basis).toStrictEqual({ files: [RECEIPT.id], confirmed: true });
  });

  it("탈락이면 이유를 남기고, 기록 한 줄에는 고객 쪽 말을 넣지 않는다", async () => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({});

    const step = await run(resultWith({ result: "rejected", reason: revenue }));

    expect(db.customerOutcome.rows).toMatchObject([{ stage: "failed", failedAt: "2026-12-24" }]);
    expect(db.customerOutcomeFailure.rows).toMatchObject([
      { outcomeId: "o1", ...revenue, files: [], notifiedAt: "2026-12-24", recordedById: "u-kim", recordedByName: "김담당" },
    ]);
    expect(step.change).toMatchObject({ result: "rejected", closedAt: NOW, closedNote: "매출 조건 · 매출이 모자란다고 함." });
    expect(step.moves).toMatchObject([{ note: "탈락 · 매출 조건", memo: "" }]);
    expect(step.sides).toContainEqual({ on: "failure", outcomeId: "o1", version: 1, before: null });
  });

  it("포기는 분류 「포기」로 남긴다", async () => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({});

    const step = await run(resultWith({ result: "dropped" }));

    expect(db.customerOutcome.rows).toMatchObject([{ stage: "failed", failedAt: "2026-12-24" }]);
    expect(db.customerOutcomeFailure.rows).toMatchObject([{ category: "gaveup", said: "", channel: null }]);
    expect(step.change).toMatchObject({ result: "dropped", closedNote: "포기 (신청한 뒤 그만둠)" });
    expect(step.moves).toMatchObject([{ note: "포기" }]);
  });

  it("탈락을 선정으로 고치면 도전 번호는 그대로이고 안 됨 날짜가 비워진다", async () => {
    const { db, run } = world(journeyRow(LOST));
    db.customerOutcome.insert({ stage: "failed", failedAt: "2026-12-05" });

    const step = await run(resultWith({ on: "2026-12-20" }));

    expect(db.customerOutcome.rows).toMatchObject([{ stage: "selected", selectedAt: "2026-12-20", failedAt: null }]);
    expect(step.moves).toMatchObject([{ action: "result", from: "closed", to: "closed", result: "approved" }]);
    expect(step.change).not.toHaveProperty("attempt");
    expect(step.sides).toMatchObject([{ did: "update", before: { stage: "failed", selectedAt: null, failedAt: "2026-12-05" } }]);
  });

  it("선정을 탈락으로 고칠 수 있다", async () => {
    const { db, run } = world(journeyRow(WON));
    db.customerOutcome.insert({ stage: "selected", selectedAt: "2026-12-05" });

    const step = await run(resultWith({ result: "rejected", reason: revenue }));

    expect(db.customerOutcome.rows).toMatchObject([{ stage: "failed", failedAt: "2026-12-24" }]);
    expect(step.moves).toMatchObject([{ from: "closed", to: "closed", result: "rejected" }]);
  });

  it("이유만 고치면 안 됨 날짜 · 통보받은 날 · 붙인 파일은 둔다", async () => {
    const { db, run } = world(journeyRow(LOST));
    db.customerOutcome.insert({ stage: "failed", failedAt: "2026-12-05" });
    const files = [{ uploadId: "up-00000003", fileName: "통지서.pdf" }];
    db.customerOutcomeFailure.insert({ notifiedAt: "2026-12-05", files });

    const step = await run(resultWith({ result: "rejected", reason: { category: "score", said: "", channel: null } }));

    expect(db.customerOutcome.rows).toMatchObject([{ failedAt: "2026-12-05", version: 1 }]);
    expect(db.customerOutcomeFailure.rows).toMatchObject([{ category: "score", notifiedAt: "2026-12-05", files, version: 2 }]);
    expect(step.change).toMatchObject({ closedAt: midnight("2026-12-05"), closedNote: "점수가 모자람" });
    expect(step.sides).toEqual([
      {
        on: "failure",
        outcomeId: "o1",
        version: 2,
        before: { category: "docs", said: "", channel: null, files, recordedById: "u-old", recordedByName: "박컨설", notifiedAt: "2026-12-05" },
      },
    ]);
  });

  it("포기를 다시 저장해도 적어 둔 말과 통로는 남는다", async () => {
    const { db, run } = world(journeyRow({ ...LOST, result: "dropped" }));
    db.customerOutcome.insert({ stage: "failed", failedAt: "2026-12-05" });
    db.customerOutcomeFailure.insert({ category: "gaveup", said: "사정이 생김", channel: "text", notifiedAt: "2026-12-05" });

    await run(resultWith({ result: "dropped" }));

    expect(db.customerOutcomeFailure.rows).toMatchObject([{ category: "gaveup", said: "사정이 생김", channel: "text" }]);
  });

  it.each([
    ["내일 날짜", APPLIED, { on: "2026-12-25" }, context(), 400, "결과 날짜는 오늘까지만 고를 수 있습니다."],
    ["신청일보다 앞선 날짜", APPLIED, { on: "2026-11-30" }, context(), 400, "결과 날짜는 신청 날짜보다 앞설 수 없습니다."],
    ["신청 전", ANSWERED, {}, context(), 400, "신청한 기록을 먼저 남겨 주세요"],
    ["성과 저장 권한 없음", APPLIED, {}, without({ saveOutcome: false }), 403, "성과를 저장할 권한이 없습니다."],
  ] as const)("%s 이면 아무것도 쓰지 않는다", async (_name, row, over, ctx, status, message) => {
    const { db, run } = world(journeyRow(row));
    db.customerOutcome.insert({});

    await expect(run(resultWith(over), ctx)).rejects.toMatchObject({ status, message });
    expect(db.customerOutcome.rows).toEqual([outcomeRow()]);
  });

  it("못 쓰는 종류의 성과 줄은 결과를 고치지 않는다", async () => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ kind: "cert" });

    await expect(run(resultWith({ result: "rejected", reason: revenue }), without({ useKind: (kind) => kind !== "cert" }))).rejects.toMatchObject({
      status: 403,
      message: "이 종류는 지정된 계정만 저장할 수 있습니다.",
    });
    expect(db.customerOutcome.rows).toEqual([outcomeRow({ kind: "cert" })]);
    expect(db.customerOutcomeFailure.rows).toEqual([]);
  });

  it("도전 번호 없이 이은 옛 성과 줄은 첫 도전의 결과로 고친다", async () => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ bucketAttempt: null });

    await run(resultWith({}));

    expect(db.customerOutcome.rows).toMatchObject([{ stage: "selected", selectedAt: "2026-12-24" }]);
  });

  it("읽은 파일이 고른 것보다 적으면 아무것도 쓰지 않는다", async () => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({});

    await expect(run(resultWith({ uploadIds: [NOTICE_FILE.id, "up-00000009"] }))).rejects.toMatchObject({
      status: 400,
      message: "붙일 수 없는 파일입니다. 파일을 다시 올려 주세요.",
    });
    expect(db.customerOutcome.rows).toEqual([outcomeRow()]);
  });

  it("사유에 이미 붙은 파일은 다시 넣지 않는다", async () => {
    const { db, run } = world(journeyRow(LOST));
    db.customerOutcome.insert({ stage: "failed", failedAt: "2026-12-05" });
    const kept = { uploadId: NOTICE_FILE.id, fileName: NOTICE_FILE.name };
    db.customerOutcomeFailure.insert({ notifiedAt: "2026-12-05", files: [kept] });

    await run(resultWith({ result: "rejected", reason: revenue, uploadIds: [NOTICE_FILE.id, RECEIPT.id] }));

    expect(db.customerOutcomeFailure.rows[0].files).toEqual([kept, { uploadId: RECEIPT.id, fileName: RECEIPT.name }]);
  });

  it("사유를 읽은 뒤 다른 화면이 먼저 고쳤으면 409 이고 사유를 덮지 않는다", async () => {
    const { db, run } = world(journeyRow(LOST));
    db.customerOutcome.insert({ stage: "failed", failedAt: "2026-12-05" });
    db.customerOutcomeFailure.insert({ said: "먼저 읽은 말" });
    const stale = copy(db.customerOutcomeFailure.rows[0]);
    Object.assign(db.customerOutcomeFailure.rows[0], { said: "남이 고친 말", version: 2 });
    vi.spyOn(db.customerOutcomeFailure, "findUnique").mockResolvedValueOnce(stale);
    const before = copy(db.customerOutcomeFailure.rows);

    await expect(run(resultWith({ result: "rejected", reason: revenue }))).rejects.toMatchObject({ status: 409 });
    expect(db.customerOutcomeFailure.rows).toEqual(before);
  });
});

describe("결과를 받을 성과 줄", () => {
  const applied = { ...APPLIED, appliedAt: midnight("2026-12-03") };
  const revenue = { category: "revenue", said: "매출이 모자란다고 함", channel: "phone" } as const;

  it("성과 줄을 지정하면 더 나중에 만든 줄이 있어도 그 줄에 적는다", async () => {
    const { db, run } = world(journeyRow(applied));
    db.customerOutcome.insert({});
    db.customerOutcome.insert({ id: "o2" });

    const step = await run(resultWith({ outcomeId: "o1" }));

    expect(db.customerOutcome.rows.map(({ id, stage }) => [id, stage])).toEqual([["o1", "selected"], ["o2", "applied"]]);
    expect(step.outcomeIds).toEqual(["o1"]);
  });

  it.each([
    ["이 건에 없는 줄", {}, "o9"],
    ["앞 도전의 줄", { attempt: 2 }, "o1"],
  ])("%s 을 지정하면 409 이고 아무것도 쓰지 않는다", async (_name, over, outcomeId) => {
    const { db, run } = world(journeyRow({ ...applied, ...over }));
    db.customerOutcome.insert({});

    await expect(run(resultWith({ outcomeId }))).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
    expect(db.customerOutcome.rows).toEqual([outcomeRow()]);
  });

  it("지운 줄을 지정하면 409 다", async () => {
    const { db, run } = world(journeyRow(applied));
    db.customerOutcome.insert({ deletedAt: NOW });

    await expect(run(resultWith({ outcomeId: "o1" }))).rejects.toMatchObject({ status: 409 });
    expect(db.customerOutcome.rows).toEqual([outcomeRow({ deletedAt: NOW })]);
  });

  it("이어진 성과 줄이 없으면 결과까지 담은 줄을 만든다", async () => {
    const { db, run } = world(journeyRow(applied));

    const step = await run(resultWith({ on: "2026-12-20", amount: "3,000,000", uploadIds: [NOTICE_FILE.id] }));

    expect(db.customerOutcome.rows).toMatchObject([
      {
        kind: "grant",
        policyName: "수출바우처",
        stage: "selected",
        appliedAt: "2026-12-03",
        selectedAt: "2026-12-20",
        failedAt: null,
        amount: BigInt(3_000_000),
        files: [NOTICE_FILE],
        bucketKey: "B1",
        bucketAttempt: 1,
      },
    ]);
    const [made] = db.customerOutcome.rows;
    expect(step.moves).toMatchObject([{ action: "result", from: "applied", to: "closed", result: "approved", ref: { kind: "outcome", id: made.id } }]);
    expect(step.sides).toEqual([{ on: "outcome", id: made.id, version: made.version, did: "create" }]);
    expect(step.outcomeIds).toEqual([made.id]);
  });

  it.each([
    ["rejected", revenue, "revenue"],
    ["dropped", null, "gaveup"],
  ] as const)("이어진 줄 없이 %s 결과면 안 됨 줄과 이유를 함께 만든다", async (result, reason, category) => {
    const { db, run } = world(journeyRow(applied), "정책자금");

    const step = await run(resultWith({ result, reason }));

    const [made] = db.customerOutcome.rows;
    expect(db.customerOutcome.rows).toMatchObject([{ kind: "fund", stage: "failed", appliedAt: "2026-12-03", failedAt: "2026-12-24" }]);
    expect(db.customerOutcomeFailure.rows).toMatchObject([{ outcomeId: made.id, category, notifiedAt: "2026-12-24" }]);
    expect(step.sides).toEqual([
      { on: "outcome", id: made.id, version: made.version, did: "create" },
      { on: "failure", outcomeId: made.id, version: 1, before: null },
    ]);
    expect(step.change).toMatchObject({ stage: "closed", result });
  });

  it("앞 도전의 성과 줄은 두고 이번 도전의 줄을 새로 만든다", async () => {
    const { db, run } = world(journeyRow({ ...applied, attempt: 2 }));
    db.customerOutcome.insert({});

    await run(resultWith({}));

    expect(db.customerOutcome.rows[0]).toEqual(outcomeRow());
    expect(db.customerOutcome.rows[1]).toMatchObject({ stage: "selected", bucketAttempt: 2 });
  });

  it("신청일 기록이 없는 건은 결과 날을 신청일로 적는다", async () => {
    const { db, run } = world(journeyRow({ ...applied, appliedAt: null }));

    await run(resultWith({ on: "2026-12-20" }));

    expect(db.customerOutcome.rows).toMatchObject([{ appliedAt: "2026-12-20", selectedAt: "2026-12-20" }]);
  });

  it.each([
    ["종류를 모르는 분야", "창업교육", context(), 400, "지원 종류를 알 수 없습니다. 고객사 상세의 성과 탭에서 결과를 먼저 적어 주세요."],
    ["못 만드는 종류", "인증제도", without({ useKind: (kind) => kind !== "cert" }), 403, "이 종류는 지정된 계정만 저장할 수 있습니다."],
  ] as const)("이어진 줄이 없고 %s 면 아무것도 쓰지 않는다", async (_name, category, ctx, status, message) => {
    const { db, run } = world(journeyRow(applied), category);

    await expect(run(resultWith({}), ctx)).rejects.toMatchObject({ status, message });
    expect(db.customerOutcome.rows).toEqual([]);
  });

  it.each([
    ["선정", WON],
    ["탈락", LOST],
  ])("이미 %s 으로 끝난 건에 이어진 줄이 없으면 새로 만들지 않는다", async (_name, row) => {
    const { db, run } = world(journeyRow(row));

    await expect(run(resultWith({}))).rejects.toMatchObject({ status: 400, message: "신청한 기록을 먼저 이어 주세요." });
    expect(db.customerOutcome.rows).toEqual([]);
  });

  it("화면이 보낸 성과 줄 번호는 받지 않는다", () => {
    const body = { customerKey: KEY, bucketKey: "B1", version: 3, action: "result", result: "approved", outcomeId: "o9" };

    expect(readJourneyBody(body).action).toStrictEqual({ action: "result", result: "approved", on: null, amount: null, uploadIds: [], reason: null, note: "" });
  });
});

describe("신청 기록 잇기", () => {
  const unlinked = { bucketKey: null, bucketAttempt: null };

  it.each([
    ["없는 줄", { ...unlinked }, "none"],
    ["다른 고객의 줄", { ...unlinked, customerKey: "b:9999999999" }, "o1"],
    ["번호만 같은 다른 상호의 줄", { ...unlinked, customerKey: "p:0212345678", companyName: "다른상사" }, "o1"],
  ])("%s 은 404", async (_name, over, outcomeId) => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert(over);
    const ctx = context({ customer: { ...CUSTOMER, aliases: ["p:0212345678"] } });

    await expect(run(link(outcomeId), ctx)).rejects.toMatchObject({ status: 404, message: "성과 줄을 찾을 수 없습니다." });
    expect(db.customerOutcome.rows).toMatchObject([{ bucketKey: null }]);
  });

  it.each([
    ["이미 이은 줄", { bucketKey: "B2" }],
    ["지운 줄", { ...unlinked, deletedAt: EARLIER }],
  ])("%s 은 409", async (_name, over) => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert(over);

    await expect(run(link())).rejects.toMatchObject({ status: 409 });
    expect(db.customerOutcome.rows).toMatchObject([{ version: 1 }]);
  });

  const OWN_FUNDING = "신청 기록 이음 · 「AI 피드백」에 적힌 신청 기록을 이 건에 이었습니다";
  const OWN_OUTCOME = "신청 기록 이음 · 이미 적혀 있던 신청 기록을 이 건에 이었습니다";

  it("성과 줄의 두 칸만 쓰고 followPlan 이 정한 이동과 칸을 「신청 기록 이음」 글과 함께 넘긴다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ ...unlinked, policyName: "다른 이름", files: [RECEIPT] });
    const plan = {
      moves: [{ action: "apply" as const, from: "decided" as const, to: "applied" as const }],
      change: { stage: "applied", appliedRef: RECEIPT.id },
      note: "",
    };
    follow.mockReturnValue(plan);

    const step = await run(link());

    expect(db.customerOutcome.rows).toMatchObject([{ stage: "applied", policyName: "다른 이름", bucketKey: "B1", bucketAttempt: 1, version: 2 }]);
    expect(follow).toHaveBeenCalledWith(
      expect.objectContaining({
        found: expect.objectContaining({ row: journeyRow(ANSWERED) }),
        outcomes: [expect.objectContaining({ id: "o1", bucketKey: "B1", bucketAttempt: 1 })],
        fundings: [],
        failures: [],
        outcomeId: "o1",
        now: NOW,
      }),
    );
    expect(step).toEqual({
      moves: plan.moves.map((move) => ({ ...move, note: OWN_OUTCOME })),
      change: plan.change,
      sides: [{ on: "outcome", id: "o1", version: 2, did: "link", before: unlinked }],
      outcomeIds: ["o1"],
    });
  });

  it("접수증이 있는 「신청」 기록을 이으면 단계도 「신청」으로 옮긴다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ ...unlinked, files: [RECEIPT], createdByName: "이컨설" });

    const step = await run(link());

    expect(step.moves).toEqual([{ action: "apply", from: "decided", to: "applied", ref: { kind: "outcome", id: "o1" }, note: OWN_OUTCOME }]);
    expect(step.change).toEqual({ appliedAt: midnight("2026-12-01"), appliedRef: RECEIPT.id, appliedBy: "이컨설", followUpAt: null });
  });

  it("접수 번호가 있는 「선정」 기록을 이으면 신청과 결과를 함께 남긴다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ ...unlinked, stage: "selected", selectedAt: "2026-12-20" });
    db.consultingFunding.insert({ outcomeId: "o1", receiptNo: "R-100" });

    const step = await run(link());

    expect(step.moves.map((move) => [move.action, move.to])).toEqual([
      ["apply", "applied"],
      ["result", "closed"],
    ]);
    expect(step.moves.map((move) => move.note)).toEqual([OWN_FUNDING, OWN_FUNDING]);
    expect(step.change).toMatchObject({ appliedRef: "funding:f1", result: "approved", closedAt: midnight("2026-12-20") });
  });

  it.each([
    ["답을 받은 건", journeyRow(ANSWERED), "decided"],
    ["단계 줄이 없는 건", null, "found"],
  ] as const)("%s 에서 옮길 단계가 없으면 「신청 기록 이음」 한 줄만 남긴다", async (_name, row, stage) => {
    const { db, run } = world(row && { ...row });
    db.customerOutcome.insert(unlinked);

    const step = await run(link());

    expect(step.moves).toEqual([{ action: "link", from: stage, to: stage, ref: { kind: "outcome", id: "o1" }, note: `${OWN_OUTCOME} · 접수증이나 접수 번호를 기다림` }]);
    expect(step.change).toEqual({});
  });

  it.each([
    ["접수증 파일", [RECEIPT], ""],
    ["접수 번호", [], "R-100"],
  ])("이은 줄에 %s 이 있으면 기다린다는 말을 붙이지 않는다", async (_name, files, receiptNo) => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ ...unlinked, files });
    db.consultingFunding.insert({ outcomeId: "o1", receiptNo });

    const step = await run(link());

    expect(step.moves.map((move) => move.note)).toEqual([OWN_FUNDING]);
  });

  it.each([
    ["2026-12-09", 1],
    ["2026-12-10", 2],
    ["2026-12-11", 2],
  ])("12월 10일에 탈락한 건에 %s 신청 줄을 이으면 도전 번호는 %i", async (appliedAt, attempt) => {
    const { db, run } = world(journeyRow({ ...LOST, closedAt: midnight("2026-12-10") }));
    db.customerOutcome.insert({ ...unlinked, appliedAt });

    await run(link());

    expect(db.customerOutcome.rows[0].bucketAttempt).toBe(attempt);
  });

  it("「신청 안 함」이던 건은 답을 비우고 「해당 없음」 표시도 거둔다", async () => {
    const { db, run } = world(journeyRow({ ...ANSWERED, decision: "exclude" }));
    db.policyDeadlineDismiss.insert({});
    db.customerOutcome.insert(unlinked);

    const step = await run(link());

    expect(step.moves).toMatchObject([
      { action: "reopen", from: "decided", to: "guided", note: "다시 열기" },
      { action: "link", from: "guided", to: "guided" },
    ]);
    expect(step.change).toMatchObject({ stage: "guided", decision: null, decidedAt: null });
    expect(step.sides.map((side) => side.on)).toEqual(["outcome", "dismiss"]);
    expect(db.policyDeadlineDismiss.rows).toEqual([]);
    expect(follow.mock.calls[0][0].found.row).toMatchObject({ stage: "guided", decision: null });
  });

  it("카드에서 「있음」인 서류를 「준비됨」으로 옮기고 바꾼 것만 앞 값과 함께 적는다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert(unlinked);
    const held = [
      { name: "사업자등록증", have: true },
      { name: "근로계약서", have: true },
      { name: "통장 사본", have: false },
    ];
    db.consultingFunding.insert({ outcomeId: "o1", docs: held });
    db.policyGuideDoc.insert({ docKey: "labor", state: "skip" });

    const step = await run(link());

    expect(step.sides).toContainEqual({ on: "docs", before: [{ docKey: "bizReg", state: null, updatedBy: "", updatedAt: NOW.toISOString() }] });
    expect(db.policyGuideDoc.rows.map((row) => [row.docKey, row.state, row.updatedBy])).toEqual([
      ["labor", "skip", ""],
      ["bizReg", "ready", "김담당"],
    ]);
    expect(db.consultingFunding.rows[0].docs).toEqual(held);
  });

  it("성과 저장 권한이 없으면 잇지 않는다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert(unlinked);

    await expect(run(link(), without({ saveOutcome: false }))).rejects.toMatchObject({ status: 403 });
    expect(db.customerOutcome.rows).toMatchObject([{ bucketKey: null }]);
  });

  it("못 쓰는 종류의 기록은 잇지 않는다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ ...unlinked, kind: "cert" });

    await expect(run(link(), without({ useKind: (kind) => kind !== "cert" }))).rejects.toMatchObject({
      status: 403,
      message: "이 종류는 지정된 계정만 저장할 수 있습니다.",
    });
    expect(db.customerOutcome.rows).toMatchObject([{ bucketKey: null, version: 1 }]);
  });

  it("남의 기록은 못 쓰는 종류여도 404 다", async () => {
    const { db, run } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ ...unlinked, customerKey: "b:9999999999" });

    await expect(run(link(), without({ useKind: () => false }))).rejects.toMatchObject({ status: 404 });
  });

  it.each(["applied", "failed"])("선정된 건에는 %s 기록을 잇지 않는다", async (stage) => {
    const { db, run } = world(journeyRow(WON));
    db.customerOutcome.insert({ ...unlinked, stage });

    await expect(run(link())).rejects.toMatchObject({ status: 400, message: "선정된 건에는 신청이나 탈락 기록을 이을 수 없습니다." });
    expect(db.customerOutcome.rows).toMatchObject([{ bucketKey: null, version: 1 }]);
  });

  it.each(["selected", "guaranteed", "received"])("성과 줄 없이 끝난 옛 선정 건에 %s 기록을 잇는다", async (stage) => {
    const { db, run } = world(journeyRow(WON));
    db.customerOutcome.insert({ ...unlinked, stage, selectedAt: "2026-12-20" });

    await run(link());

    expect(db.customerOutcome.rows).toMatchObject([{ bucketKey: "B1", bucketAttempt: 1 }]);
  });
});
