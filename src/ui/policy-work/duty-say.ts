// 고객에게 보낼 글 — 「부탁 글 복사」 「카톡 글 복사」가 쓴다. 글은 할 일 도움 자료 한 벌에서 온다.
import { dutyMessage } from "../../serve/policy-case/duty-help";
import type { TalkKind } from "../../serve/policy-duty/today-types";
import type { DutyLine } from "../../serve/policy-work/duty";

// 화면은 전화 말 · 카톡 글 · 결과 카드를 여기서 가져간다. 문장은 서버 쪽 순수 함수 한 벌에 있다.
export { dutyWords, lostWords, outcomeCards, policyStepWords, talkedOf, withFee } from "../../serve/policy-duty/words";

export const CONTACT_LABEL: Record<NonNullable<DutyLine["contact"]>, string> = { phone: "전화", talk: "카톡 글 복사", docs: "부탁 글 복사" };

/** 카카오톡 칸의 두 갈래 — 고르는 이름, 칸 제목, 언제 보내는 글인가. */
export const TALK_TEXT: Record<TalkKind, { pick: string; title: string; note: string }> = {
  after: {
    pick: "통화한 뒤",
    title: "카카오톡으로 정리해서 보내세요",
    note: "전화로 설명한 다음에 보내는 글입니다. 말로 한 것을 글로 한 번 더 정리해 드립니다.",
  },
  missed: {
    pick: "전화를 안 받을 때",
    title: "통화할 시각을 카카오톡으로 물어보세요",
    note: "전화를 안 받을 때 먼저 보내는 글입니다. 통화할 시각을 잡으려고 보냅니다.",
  },
};
export const NO_TALK_NOTE = "지금 바로 인터뷰를 하면 보낼 글이 없습니다. 인터뷰를 마친 뒤에 보냅니다.";

/** 보낼 글. 부탁할 자료가 남지 않았거나 전화로 할 일이면 null. */
export function sayText(line: DutyLine): string | null {
  if (line.contact !== "docs" && line.contact !== "talk") return null;
  // 승인 문서를 다시 부탁하는 글은 승인된 시안에 없다.
  if (line.kind === "proof") return null;
  return dutyMessage(line);
}
