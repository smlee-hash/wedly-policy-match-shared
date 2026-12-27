/**
 * 할 일 하나를 여는 문(NO.1092) — 저장과 금액 읽기가 같은 순서로 확인한다.
 * 할 일이 있는지 알려지기 전에 권한부터 본다.
 */
import { DeadlineProgressError, NOT_ASSIGNED_MESSAGE, type ProgressCompany } from "../policy-deadline/progress";
import { customerKeyOfDuty } from "./id";
import type { DutyFound } from "./load-context";
import { ADMIN_ONLY_MESSAGE, type DutyActor } from "./save-mark";

export interface DutyDoor {
  readCompany(customerKey: string): Promise<ProgressCompany | null>;
  /** 관리자도 true 를 돌려주는 앱의 함수. */
  isAssigned(actor: DutyActor, company: ProgressCompany | null): boolean | Promise<boolean>;
  isAdmin(actor: DutyActor): boolean;
}

export const badRequest = (message: string) => new DeadlineProgressError(400, "BAD_REQUEST", message);
export const forbidden = (message: string) => new DeadlineProgressError(403, "FORBIDDEN", message);
export const conflict = (message: string) => new DeadlineProgressError(409, "CONFLICT", message);
export const GONE_MESSAGE = "이미 끝난 할 일입니다. 목록을 새로 불러와 주세요.";

export async function openDuty(id: string, actor: DutyActor, door: DutyDoor) {
  const customerKey = customerKeyOfDuty(id);
  const company = customerKey === "" ? null : await door.readCompany(customerKey);
  // 주인 모르는 통화는 관리자만.
  const allowed = door.isAdmin(actor) || (customerKey !== "" && (await door.isAssigned(actor, company)));
  if (!allowed) throw forbidden(NOT_ASSIGNED_MESSAGE);
  return {
    company,
    /** 다시 읽은 줄이 그 할 일이고 이 사람의 몫인지 본다. */
    check(found: DutyFound | null): DutyFound {
      if (!found || found.line.id !== id || found.line.customerKey !== customerKey) throw conflict(GONE_MESSAGE);
      if (found.line.ownerRole === "admin" && !door.isAdmin(actor)) throw forbidden(ADMIN_ONLY_MESSAGE);
      return found;
    },
  };
}
