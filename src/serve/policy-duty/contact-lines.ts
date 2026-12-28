/**
 * 할 일에서 적은 연락(NO.1092) — 고객사 화면의 「지난 통화」에 통화 기록과 함께 보인다.
 * 표시 줄은 다음 저장이 덮어써서, 저장마다 한 줄씩 남는 감사 기록에서 읽는다.
 */
import { keysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow } from "../policy-deadline/owner-name";
import { DUTY_ACTION } from "./save-mark";
import type { DutyTalked } from "./today-types";

export interface ContactLine {
  on: string;
  result: "통화함" | "안 받음";
  /** 고객이 말한 것. 볼 수 없는 사람에게는 빈 글자다. */
  line: string;
  /** 「지금까지 나눈 이야기」 한 줄과 바뀐 약속. 예전 기록에는 없다. */
  talked?: Pick<DutyTalked, "how" | "text" | "promise">;
}

interface ContactAudit {
  id: string;
  action: string;
  createdAt: Date;
  metadata: unknown;
}

export interface ContactLineDb {
  auditLog: {
    findMany(args: {
      where: { action: { in: string[] }; OR: Array<{ metadata: { path: string[]; equals: string } }> };
      select: { id: true; action: true; createdAt: true; metadata: true };
    }): PromiseLike<ContactAudit[]>;
  };
}

const ACTIONS: string[] = [DUTY_ACTION.save, DUTY_ACTION.delay, DUTY_ACTION.missed, DUTY_ACTION.callback, DUTY_ACTION.undo];

const textOf = (metadata: unknown, key: "customerKey" | "ownerName" | "said" | "undoes" | "outcome" | "kind"): string | null => {
  const value = typeof metadata === "object" && metadata !== null ? (metadata as Partial<Record<string, unknown>>)[key] : null;
  return typeof value === "string" ? value : null;
};

function talkedOf(metadata: unknown): ContactLine["talked"] {
  if (typeof metadata !== "object" || metadata === null) return undefined;
  const raw = (metadata as { talked?: unknown }).talked;
  if (typeof raw !== "object" || raw === null) return undefined;
  const { how, text, promise } = raw as Record<string, unknown>;
  if ((how !== "phone" && how !== "talk") || typeof text !== "string") return undefined;
  return {
    how,
    text,
    ...(promise === null || typeof promise === "string" ? { promise } : {}),
  };
}

/** 새것부터. 되돌린 저장과 연락이 아닌 저장은 뺀다. */
export async function readContactLines(
  db: ContactLineDb,
  { customer, seesMemo }: { customer: { customerKey: string; aliases: string[]; companyName: string }; seesMemo: boolean },
): Promise<ContactLine[]> {
  // 차례와 개수를 DB 에 맡기면 다른 기록까지 최신 순으로 훑을 수 있어 여기서 줄 세운다.
  const rows = await db.auditLog.findMany({
    where: { action: { in: ACTIONS }, OR: keysOf(customer).map((equals) => ({ metadata: { path: ["customerKey"], equals } })) },
    select: { id: true, action: true, createdAt: true, metadata: true },
  });
  const own = rows.filter(({ metadata }) =>
    isOwnRow({ customerKey: textOf(metadata, "customerKey") ?? "", ownerName: textOf(metadata, "ownerName") ?? "" }, customer),
  );
  const undone = new Set(own.flatMap((row) => textOf(row.metadata, "undoes") ?? []));
  return own
    .filter((row) => !undone.has(row.id))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .flatMap((row): ContactLine[] => {
      if (row.action === DUTY_ACTION.undo) return [];
      const on = kstDateKey(row.createdAt);
      if (row.action === DUTY_ACTION.missed) return [{ on, result: "안 받음", line: "" }];
      // 서류 다시 부탁(asked_again)은 카톡 글 기록이라 이야기가 아니다. 인터뷰 다시 부탁만 통화 이야기다.
      if (textOf(row.metadata, "outcome") === "asked_again" && textOf(row.metadata, "kind") !== "interview") return [];
      const said = textOf(row.metadata, "said");
      const talked = talkedOf(row.metadata);
      if (said === null && !talked) return [];
      return [{ on, result: "통화함", line: seesMemo ? (said ?? "") : "", ...(talked && { talked }) }];
    });
}
