// 고객에게 보낼 글 — 「부탁 글 복사」 「카톡 글 복사」가 쓴다. 글은 할 일 도움 자료 한 벌에서 온다.
import { dutyMessage } from "../../serve/policy-case/duty-help";
import type { DutyLine } from "../../serve/policy-work/duty";

export const CONTACT_LABEL: Record<NonNullable<DutyLine["contact"]>, string> = { phone: "전화", talk: "카톡 글 복사", docs: "부탁 글 복사" };

/** 보낼 글. 부탁할 자료가 남지 않았거나 전화로 할 일이면 null. */
export function sayText(line: DutyLine): string | null {
  if (line.contact !== "docs" && line.contact !== "talk") return null;
  // 승인 문서를 다시 부탁하는 글은 승인된 시안에 없다.
  if (line.kind === "proof") return null;
  return dutyMessage(line);
}
