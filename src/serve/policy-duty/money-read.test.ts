/** 금액이 걸린 할 일의 금액 읽기(NO.1092). */
import { describe, expect, it, vi } from "vitest";
import { NOT_ASSIGNED_MESSAGE, type ProgressCompany } from "../policy-deadline/progress";
import { customerFacts, isDayOff, outcome, TODAY, CLOCK } from "./every-state.fixture";
import type { ClaimFact, CustomerFacts } from "./facts";
import type { DutyMoney } from "./fee-money";
import { dutyId } from "./id";
import type { DutyFound } from "./load-context";
import { readDutyMoney, readDutyMoneyBody, type DutyMoneyDeps } from "./money-read";
import { buildDuties } from "./rules";
import { ADMIN_ONLY_MESSAGE, type DutyActor } from "./save-mark";
import type { DutyLine } from "./types";

const KEY = "b:1234567890";
const MONEY: DutyMoney = { grant: 50_000_000, rate: 10, fee: 5_000_000, paid: null };
const PART_PAID: DutyMoney = { grant: 50_000_000, rate: 10, fee: 5_000_000, paid: 2_000_000 };
const NOTHING: DutyMoney = { grant: null, rate: null, fee: null, paid: null };

const actor = (id: string, role: string): DutyActor => ({ id, name: `직원 ${id}`, email: `${id}@test.invalid`, role });
const OWNER = actor("u1", "MEMBER");
const OTHER = actor("u2", "MEMBER");
const ADMIN = actor("a1", "ADMIN");

const CLAIM: ClaimFact = { id: "c1", name: "정책자금", claimedOn: "2026-12-10", since: "2026-12-10", dueOn: null, paidOn: null, version: 3, money: PART_PAID };

function foundOf(over: Partial<CustomerFacts>, kind: string): DutyFound {
  const base = customerFacts(over);
  const facts = { ...base, customer: { ...base.customer, key: KEY } };
  const line = buildDuties({ customers: [facts], loose: null }, { ...CLOCK, today: TODAY, isDayOff }).duties.find((one) => one.kind === kind);
  if (!line) throw new Error(`시험 재료에 ${kind} 줄이 없습니다`);
  return { line, company: null, facts, mark: null };
}

const billing = () => foundOf({ outcomes: [outcome({ id: "o1", stage: "received", receivedOn: TODAY, needsClaim: true, money: MONEY })] }, "invoice");
const paying = () => foundOf({ claims: [CLAIM] }, "paid");

function depsOf(found: DutyFound | null, over: Partial<DutyMoneyDeps> = {}) {
  const find = vi.fn(async () => found);
  const deps: DutyMoneyDeps = {
    readCompany: async (customerKey) => (customerKey === KEY ? ({ customerKey } as ProgressCompany) : null),
    isAssigned: (actor, company) => actor.role === "ADMIN" || (company !== null && actor.id === OWNER.id),
    isAdmin: (actor) => actor.role === "ADMIN",
    find,
    hideFee: false,
    ...over,
  };
  return { deps, find };
}

const denied = (message: string) => expect.objectContaining({ status: 403, code: "FORBIDDEN", message });

describe("금액 읽기", () => {
  it("담당과 관리자는 청구할 금액과 이미 들어온 금액을 안다", async () => {
    const [bill, pay] = [billing(), paying()];
    expect(await readDutyMoney(bill.line.id, OWNER, depsOf(bill).deps)).toEqual(MONEY);
    expect(await readDutyMoney(pay.line.id, ADMIN, depsOf(pay).deps)).toEqual(PART_PAID);
  });

  it("다른 담당의 할 일 번호로 부르면 할 일이 있는지도 알려 주지 않는다", async () => {
    for (const found of [billing(), null]) {
      const { deps, find } = depsOf(found);
      await expect(readDutyMoney(billing().line.id, OTHER, deps)).rejects.toEqual(denied(NOT_ASSIGNED_MESSAGE));
      expect(find).not.toHaveBeenCalled();
    }
  });

  it("고객을 모르는 번호는 관리자만 부를 수 있다", async () => {
    const id = dutyId({ customerKey: "", kind: "paid", target: "claim:c1", attempt: 1 });
    const { deps, find } = depsOf(null, { isAssigned: () => true });
    await expect(readDutyMoney(id, OWNER, deps)).rejects.toEqual(denied(NOT_ASSIGNED_MESSAGE));
    expect(find).not.toHaveBeenCalled();
  });

  it("관리자 몫인 줄은 담당에게 금액을 주지 않는다", async () => {
    const found = billing();
    const line: DutyLine = { ...found.line, ownerRole: "admin" };
    await expect(readDutyMoney(line.id, OWNER, depsOf({ ...found, line }).deps)).rejects.toEqual(denied(ADMIN_ONLY_MESSAGE));
    expect(await readDutyMoney(line.id, ADMIN, depsOf({ ...found, line }).deps)).toEqual(MONEY);
  });

  it("이미 끝난 줄과 다른 고객의 줄은 새로 불러오게 한다", async () => {
    const found = billing();
    const elsewhere = { ...found, line: { ...found.line, customerKey: "b:2222222222" } };
    const renamed = { ...found, line: { ...found.line, id: `${found.line.id}0` } };
    for (const one of [null, elsewhere, renamed]) {
      await expect(readDutyMoney(found.line.id, ADMIN, depsOf(one).deps)).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
    }
  });

  it("돈이 걸리지 않은 할 일은 묻지 못한다", async () => {
    const found = foundOf({ outcomes: [outcome({ id: "o1", stage: "applied", money: MONEY })] }, "review");
    await expect(readDutyMoney(found.line.id, OWNER, depsOf(found).deps)).rejects.toMatchObject({ status: 400, code: "BAD_REQUEST" });
  });

  it("금액을 모르면 모든 칸이 비고 0원으로 적지 않는다", async () => {
    const found = foundOf({ outcomes: [outcome({ id: "o1", stage: "received", receivedOn: TODAY, needsClaim: true })] }, "invoice");
    expect(await readDutyMoney(found.line.id, OWNER, depsOf(found).deps)).toEqual(NOTHING);
  });

  it("성공보수를 보이지 않는 사람에게는 지원금만 준다", async () => {
    for (const found of [billing(), paying()]) {
      expect(await readDutyMoney(found.line.id, OWNER, depsOf(found, { hideFee: true }).deps)).toEqual({ ...NOTHING, grant: 50_000_000 });
    }
  });
});

describe("금액 읽기의 본문", () => {
  const id = `${KEY}|paid|claim:c1|1`;

  it("할 일 번호 하나만 받는다", () => {
    expect(readDutyMoneyBody({ id })).toBe(id);
    const wrong = [null, [], "x", {}, { id, more: 1 }, { id: 1 }, { id: "" }, { id: "a|b" }, { id: `${KEY}|paid|c1|0` }, { id: `${KEY}|paid|${"가".repeat(1000)}|1` }];
    for (const body of wrong) expect(() => readDutyMoneyBody(body)).toThrow(expect.objectContaining({ status: 400, code: "BAD_REQUEST" }) as Error);
  });

  it("본문을 거치지 않고 불러도 모양이 다른 번호는 읽지 않는다", async () => {
    const { deps, find } = depsOf(null);
    await expect(readDutyMoney("a|b", ADMIN, deps)).rejects.toMatchObject({ status: 400 });
    expect(find).not.toHaveBeenCalled();
  });
});
