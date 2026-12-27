/** 금액이 걸린 할 일 하나의 금액 읽기(NO.1092) — 저장과 같은 사람만 볼 수 있다. */
import { type DutyMoney, dutyMoneyOf, MONEY_KINDS } from "./fee-money";
import { isDutyId } from "./id";
import type { DutyFound } from "./load-context";
import { badRequest, type DutyDoor, openDuty } from "./open";
import type { DutyActor } from "./save-mark";

export interface DutyMoneyDeps extends DutyDoor {
  /** `dutyReader(…).find`. */
  find(id: string): Promise<DutyFound | null>;
  /** 성공보수를 보이지 않는 사람인가. 들어올 지원금은 그대로 준다. */
  hideFee: boolean;
}

const UNKNOWN: DutyMoney = { grant: null, rate: null, fee: null, paid: null };

const wrongDuty = () => badRequest("금액을 볼 할 일을 다시 골라 주세요.");

/** 본문은 `{ id }` 하나다. 할 일 번호에는 고객 열쇠가 들어 있어 주소 줄로 받지 않는다. */
export function readDutyMoneyBody(body: unknown): string {
  if (typeof body !== "object" || body === null || Object.keys(body).join() !== "id") throw wrongDuty();
  const { id } = body as { id: unknown };
  if (!isDutyId(id)) throw wrongDuty();
  return id;
}

export async function readDutyMoney(id: string, actor: DutyActor, deps: DutyMoneyDeps): Promise<DutyMoney> {
  if (!isDutyId(id)) throw wrongDuty();
  const { check } = await openDuty(id, actor, deps);
  const found = check(await deps.find(id));
  if (!MONEY_KINDS.includes(found.line.kind)) throw wrongDuty();
  const money = dutyMoneyOf(found) ?? UNKNOWN;
  return deps.hideFee ? { ...UNKNOWN, grant: money.grant } : money;
}
