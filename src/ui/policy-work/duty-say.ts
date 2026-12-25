// 고객에게 보낼 글 — 「부탁 글 복사」 「카톡 글 복사」가 쓴다. 정책 설명이나 금액은 넣지 않고 부탁할 것만 짧게 적는다.
import type { DutyLine } from "../../serve/policy-work/duty";

export const CONTACT_LABEL: Record<NonNullable<DutyLine["contact"]>, string> = { phone: "전화", talk: "카톡 글 복사", docs: "부탁 글 복사" };

/** 보낼 글. 부탁할 자료가 남지 않았거나 전화로 할 일이면 null. */
export function sayText(line: DutyLine): string | null {
  const hello = `안녕하세요, 대표님. WEDLY ${line.ownerName?.trim() || "담당자"}입니다.`;
  if (line.contact === "docs") {
    const left = line.asks.filter((ask) => !ask.got);
    if (left.length === 0) return null;
    return [
      hello,
      "신청 준비에 아래 자료가 필요합니다.",
      // 서류 없이 말로 답하면 되는 것은 물어볼 말을 적는다.
      ...left.map((ask, i) => `${i + 1}. ${ask.doc || ask.ask || ask.label}`),
      "사진으로 찍어 보내 주셔도 됩니다. 언제쯤 보내 주실 수 있을까요?",
    ].join("\n");
  }
  if (line.contact !== "talk") return null;
  if (line.kind === "invoice") {
    return `${hello}\n자금이 잘 들어온 것을 축하드립니다.\n약속드린 성공보수 청구서를 보내 드리려고 합니다. 받으실 이메일과 담당자 이름을 알려 주시겠어요?`;
  }
  return `${hello}\n그동안 회사에 달라진 것이 있는지 여쭙니다.\n매출, 직원, 대출, 주소 가운데 바뀐 것이 있으면 알려 주세요. 새로 받을 수 있는 지원을 찾아 드리겠습니다.`;
}
