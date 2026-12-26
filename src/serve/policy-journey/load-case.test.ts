// 저장 직전의 한 건 — 어느 줄이 이 고객의 것인가(NO.1092).
import { describe, expect, it } from "vitest";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import type { CaseBucket, JourneyCaseRow, JourneyCustomer, ReviewRow } from "./action-types";
import { NEW_FIELDS } from "./fields";
import { loadCase, outcomeKindOf, type CaseReadDb } from "./load-case";
import { productDb, productRecord, type ProductSeed } from "./product.fixture";

const NOW = new Date("2026-03-02T01:00:00.000Z");
const PHONE = "p:01000000000";
const BIZ: JourneyCustomer = { customerKey: "b:1234567890", aliases: ["b:0000000000", PHONE], companyName: "주식회사 한빛테크" };
const BUCKET: CaseBucket = {
  bucketKey: "B1",
  title: "수출바우처",
  agency: "중소벤처기업부",
  category: "수출",
  // 한국시간으로는 다음 날 0시다.
  applyEnd: new Date("2026-03-10T15:00:00.000Z"),
};

const row = (id: string, over: Partial<JourneyCaseRow> = {}): JourneyCaseRow => ({
  ...NEW_FIELDS,
  id,
  customerKey: BIZ.customerKey,
  ownerName: "",
  bucketKey: "B1",
  version: 2,
  title: "수출바우처",
  agency: "중소벤처기업부",
  applyEnd: null,
  firstSeenAt: NOW,
  goneAt: null,
  suggestDismissed: "",
  ...over,
});

const review = (id: string, over: Partial<ReviewRow> = {}): ReviewRow => ({
  id,
  customerKey: BIZ.customerKey,
  ownerName: "",
  bucketKey: "B1",
  attempt: 1,
  outcomeId: null,
  blockerKinds: [],
  blockerNote: "",
  solvedNote: "",
  tip: "미리 받기",
  authorId: "u1",
  authorName: "김담당",
  version: 1,
  updatedAt: NOW,
  ...over,
});

const outcome = (id: string, over: Partial<OutcomeStoredRow> = {}): OutcomeStoredRow => ({
  id,
  customerKey: BIZ.customerKey,
  companyName: "한빛테크",
  kind: "grant",
  policyName: "수출바우처",
  stage: "applied",
  appliedAt: "2026-02-01",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  files: [],
  memo: "",
  needsReview: false,
  source: "manual",
  createdAt: NOW,
  updatedAt: NOW,
  createdByName: "김담당",
  createdApp: "erp",
  updatedByName: "김담당",
  updatedApp: "erp",
  version: 1,
  deletedAt: null,
  history: [],
  bucketKey: "B1",
  bucketAttempt: 1,
  ...over,
});

interface Seed {
  rows?: JourneyCaseRow[];
  buckets?: CaseBucket[];
  outcomes?: OutcomeStoredRow[];
  reviews?: ReviewRow[];
  products?: ProductSeed[];
}

function fake({ rows = [], buckets = [BUCKET], outcomes = [], reviews = [], products }: Seed): CaseReadDb {
  const of = <T extends { customerKey: string; bucketKey: string | null }>(list: T[], where: { customerKey: { in: string[] }; bucketKey: string }) =>
    list.filter((one) => where.customerKey.in.includes(one.customerKey) && one.bucketKey === where.bucketKey);
  return {
    ...productDb(products),
    consultingPolicyJourney: { findMany: async ({ where }) => of(rows, where) },
    policyDeadlineBucket: { findUnique: async ({ where }) => buckets.find((one) => one.bucketKey === where.bucketKey) ?? null },
    customerOutcome: { findMany: async ({ where }) => of(outcomes, where).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()) },
    consultingPolicyReview: { findMany: async ({ where }) => of(reviews, where) },
  };
}

const load = (seed: Seed, customer = BIZ) => loadCase(fake(seed), customer, "B1", NOW);
const ids = (list: { id: string }[]) => list.map((one) => one.id);

describe("loadCase — 어느 줄을 쓰나", () => {
  it("본 열쇠 줄과 별칭 줄이 함께 있으면 DB 가 주는 차례와 상관없이 본 열쇠 줄이다", async () => {
    const main = row("main");
    const alias = row("alias", { customerKey: "b:0000000000" });
    for (const rows of [[main, alias], [alias, main]]) {
      const found = await load({ rows });
      expect(found.row).toEqual(main);
      expect(found.journey).toEqual(main);
    }
  });

  it("별칭 줄만 있으면 그 줄을 쓴다", async () => {
    const alias = row("alias", { customerKey: "b:0000000000" });
    expect((await load({ rows: [alias] })).row).toEqual(alias);
  });

  it("다른 고객 열쇠와 다른 정책의 줄은 읽지 않는다", async () => {
    const rows = [row("x", { customerKey: "b:9999999999" }), row("y", { bucketKey: "B2" })];
    expect((await load({ rows })).row).toBeNull();
  });

  it("전화번호 별칭 줄은 적힌 상호가 같을 때만 이 고객 것이다", async () => {
    const mine = row("mine", { customerKey: PHONE, ownerName: "한빛테크" });
    const other = row("other", { customerKey: PHONE, ownerName: "두리상사" });
    expect((await load({ rows: [other] })).row).toBeNull();
    expect((await load({ rows: [other, mine] })).row).toEqual(mine);
  });

  it("전화번호가 본 열쇠인 고객은 같은 번호를 쓰는 다른 상호의 줄 · 성과 · 돌아보기를 쓰지 않는다", async () => {
    const customer = { customerKey: PHONE, aliases: [], companyName: "주식회사 한빛테크" };
    const found = await load(
      {
        rows: [row("other", { customerKey: PHONE, ownerName: "두리상사" })],
        outcomes: [outcome("o-mine", { customerKey: PHONE }), outcome("o-other", { customerKey: PHONE, companyName: "두리상사" })],
        reviews: [review("r-other", { customerKey: PHONE, ownerName: "두리상사" })],
      },
      customer,
    );
    expect({ row: found.row, state: found.state, review: found.review }).toEqual({ row: null, state: null, review: null });
    expect(ids(found.outcomes)).toEqual(["o-mine"]);
    expect(found.journey).toMatchObject({ customerKey: PHONE, ownerName: "한빛테크" });
  });
});

describe("loadCase — 줄이 없는 정책", () => {
  it("공고에서 새 줄 값을 만든다. 마감일은 한국시간 날짜다", async () => {
    const found = await load({});
    expect(found).toEqual({
      row: null,
      state: null,
      bucket: BUCKET,
      outcomes: [],
      review: null,
      journey: {
        customerKey: BIZ.customerKey,
        ownerName: "",
        bucketKey: "B1",
        title: "수출바우처",
        agency: "중소벤처기업부",
        applyEnd: "2026-03-11",
        firstSeenAt: NOW,
      },
    });
  });

  it("마감일이 없는 공고는 비운다", async () => {
    const found = await load({ buckets: [{ ...BUCKET, applyEnd: null }] });
    expect(found.journey).toMatchObject({ applyEnd: null });
  });

  it("공고까지 지워졌으면 404", async () => {
    await expect(load({ buckets: [] })).rejects.toMatchObject({ status: 404, code: "NOT_FOUND", message: "정책을 찾을 수 없습니다." });
  });
});

describe("loadCase — 함께 읽는 것", () => {
  it("공고가 지워진 건도 줄이 있으면 읽고 bucket 은 null 이다", async () => {
    const mine = row("j1", { stage: "guided" });
    const found = await load({ rows: [mine], buckets: [] });
    expect({ bucket: found.bucket, journey: found.journey, state: found.state }).toEqual({
      bucket: null,
      journey: mine,
      state: { ...mine, reviewed: false },
    });
  });

  it("성과 줄은 지운 것 · 앞 도전 것 · 별칭 것까지 만든 차례로 온다", async () => {
    const day = (d: number) => new Date(Date.UTC(2026, 0, d));
    const found = await load({
      rows: [row("j1", { attempt: 2 })],
      outcomes: [
        outcome("now", { createdAt: day(3), bucketAttempt: 2 }),
        outcome("deleted", { createdAt: day(2), deletedAt: day(2) }),
        outcome("alias", { createdAt: day(1), customerKey: "b:0000000000" }),
        outcome("elsewhere", { bucketKey: "B2" }),
      ],
    });
    expect(ids(found.outcomes)).toEqual(["alias", "deleted", "now"]);
  });

  it("돌아보기는 이번 도전의 것만 읽는다", async () => {
    const reviews = [review("first", { attempt: 1 }), review("second", { attempt: 2 })];
    const found = await load({ rows: [row("j1", { attempt: 2 })], reviews });
    expect(found.review).toEqual(reviews[1]);
    expect(found.state).toMatchObject({ reviewed: true });

    const next = await load({ rows: [row("j1", { attempt: 3 })], reviews });
    expect(next.review).toBeNull();
    expect(next.state).toMatchObject({ reviewed: false });
  });
});

describe("loadCase — 상품", () => {
  const KEY = "canon:kodit-startup";
  const find = (products: ProductSeed[], buckets: CaseBucket[] = []) => loadCase(fake({ products, buckets }), BIZ, KEY, NOW);

  it("공고 묶음이 아니라 상품 표에서 이름과 종류를 읽는다", async () => {
    const found = await find([productRecord({ customerKey: BIZ.customerKey })], [{ ...BUCKET, bucketKey: KEY }]);
    expect(found.bucket).toMatchObject({ title: "창업기업 보증", kind: "guarantee", startable: true });
    expect(found.journey).toMatchObject({ bucketKey: KEY, title: "창업기업 보증", applyEnd: null });
  });

  it("옛 사업자 열쇠의 판정은 쓰고, 번호를 같이 쓰는 업체의 것일 수 있는 전화번호 열쇠의 판정은 쓰지 않는다", async () => {
    expect((await find([productRecord({ customerKey: "b:0000000000" })])).bucket).toMatchObject({ startable: true });
    expect((await find([productRecord({ customerKey: PHONE })])).bucket).toMatchObject({ startable: false });
  });

  it("상품 표에 없는 열쇠면 없는 정책이다", async () => {
    await expect(find([])).rejects.toMatchObject({ status: 404 });
  });
});

describe("성과 종류", () => {
  it("상품은 정해진 종류, 공고는 분야, 둘 다 없으면 사람이 고른 것이다", () => {
    expect(outcomeKindOf({ ...BUCKET, category: "정책자금", kind: "guarantee" }, "fund")).toBe("guarantee");
    expect(outcomeKindOf({ ...BUCKET, category: "정책자금" }, "guarantee")).toBe("fund");
    expect(outcomeKindOf(BUCKET, "grant")).toBe("grant");
    expect(outcomeKindOf(null, null)).toBeNull();
  });
});
