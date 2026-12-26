import { describe, expect, it, vi } from "vitest";

import { CLOCK, isDayOff, TODAY } from "./every-state.fixture";
import type { DutyCompany, LoadContext } from "./load-context";
import { looseReader, publishedFacts, PUBLISHED_FACTS_KEY, proofReader, type PublishedFactsDb } from "./read-published";
import type { SavedOutcome } from "./read-money";

const company = (key: string): DutyCompany => ({ key, name: key, keys: [key], row: {}, loaded: {}, signal: null }) as unknown as DutyCompany;
const context = (...keys: string[]): LoadContext => ({ companies: keys.map(company), now: CLOCK.now, today: TODAY, isDayOff });

const proof = { outcomeId: "o1", key: "proof:o1:abc", readOn: "2026-12-20", redo: true };
const call = { key: "tiro:s1", on: "2026-12-21", trouble: "no_customer" as const };
const fresh = { at: new Date(CLOCK.now.getTime() - 60_000).toISOString(), proofs: [proof], calls: [call] };

function dbOf(value: unknown) {
  const findUnique = vi.fn<PublishedFactsDb["jsonCache"]["findUnique"]>(async () => (value === undefined ? null : { value }));
  return { db: { jsonCache: { findUnique } }, findUnique };
}
const saved = (over: Partial<SavedOutcome> = {}) => ({ id: "o1", policyName: "성장 자금", version: 4, ...over }) as SavedOutcome;
const outcomes = (byKey: Record<string, SavedOutcome[]>) => async () => new Map(Object.entries(byKey));

describe("시계가 적어 둔 사실", () => {
  it("한 번 불러올 때 기록을 한 번만 읽고 승인서와 통화가 나눠 쓴다", async () => {
    const { db, findUnique } = dbOf(fresh);
    const facts = publishedFacts(db);
    const ctx = context("c1");
    await Promise.all([proofReader(facts, outcomes({ c1: [saved()] }))(ctx), looseReader(facts)(ctx)]);
    expect(findUnique.mock.calls).toEqual([[{ where: { key: PUBLISHED_FACTS_KEY }, select: { value: true } }]]);
  });

  it("승인서는 그 성과를 가진 고객에게만 붙고 이름과 판 번호는 지금 성과 기록에서 온다", async () => {
    const read = proofReader(publishedFacts(dbOf(fresh).db), outcomes({ c1: [saved()], c2: [saved({ id: "o2" })] }));
    expect(await read(context("c1", "c2"))).toEqual(
      new Map([
        ["c1", [{ key: "proof:o1:abc", name: "성장 자금", readOn: "2026-12-20", redo: true, version: 4 }]],
        ["c2", []],
      ]),
    );
  });

  it("주인 모르는 통화는 적힌 그대로 준다", async () => {
    expect(await looseReader(publishedFacts(dbOf(fresh).db))(context())).toEqual([call]);
  });

  it.each([
    ["아직 적은 적이 없음", undefined],
    ["하루보다 오래됨", { ...fresh, at: new Date(CLOCK.now.getTime() - 24 * 3_600_000 - 1).toISOString() }],
    ["적은 때가 없음", { ...fresh, at: undefined }],
    ["적은 때를 읽을 수 없음", { ...fresh, at: "어제" }],
    ["그 부분이 없음", { at: fresh.at }],
    ["줄 모양이 깨짐", { ...fresh, proofs: [{ ...proof, readOn: 3 }], calls: [{ ...call, trouble: "other" }] }],
    ["값이 목록이 아님", "글자"],
  ])("%s — 빈 목록으로 보이지 않게 던진다", async (_name, value) => {
    const facts = publishedFacts(dbOf(value).db);
    await expect(proofReader(facts, outcomes({ c1: [] }))(context("c1"))).rejects.toThrow("할 일 사실");
    await expect(looseReader(facts)(context())).rejects.toThrow("할 일 사실");
  });

  it("한쪽 모양만 깨졌으면 다른 쪽은 읽는다", async () => {
    const facts = publishedFacts(dbOf({ ...fresh, proofs: null }).db);
    const ctx = context("c1");
    await expect(proofReader(facts, outcomes({ c1: [] }))(ctx)).rejects.toThrow("할 일 사실");
    expect(await looseReader(facts)(ctx)).toEqual([call]);
  });
});
