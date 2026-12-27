// 확인 띠에 쓰는 글. 신청 조각도 적은 곳과 적은 사람을 여기서 가져간다.
import type { UnlinkedOutcome } from "../../../serve/policy-journey/read";
import type { JourneyResult } from "../../../serve/policy-journey/rules";
import { RESULT_TEXT, shortDay } from "../../policy-work/work-format";

const AS_RESULT: Record<JourneyResult, string> = { approved: "「선정」으로", rejected: "「탈락」으로", dropped: "「포기」로" };

/** 다른 자료에서 옮겨 온 기록은 적은 사람 자리에 「정산정보에서 가져옴」이 들어 있다. */
const MOVED = "에서 가져옴";

/** 누가 어디에 적은 신청인지. `short` 는 목록 줄, `long` 은 물음의 첫마디. */
export function sourceText({ byName, card }: Pick<UnlinkedOutcome, "byName" | "card">): { short: string; long: string } {
  if (byName.endsWith(MOVED)) return { short: byName, long: `${byName.slice(0, -1)}온 신청입니다` };
  const code = byName.charCodeAt(byName.length - 1) - 0xac00;
  const who = byName && `${byName}${code >= 0 && code <= 11171 && code % 28 > 0 ? "이" : "가"} `;
  const start = `${who}${card ? "「AI 피드백」" : "고객사 상세의 「성과」 탭"}에 적`;
  return { short: `${start}음`, long: `${start}은 신청입니다` };
}

export function linkText(outcome: UnlinkedOutcome): { who: string; effect: string } {
  const { appliedAt, ended, proof } = outcome;
  const facts = [
    appliedAt && `${shortDay(appliedAt)} 신청`,
    ended ? [ended.on && shortDay(ended.on), RESULT_TEXT[ended.result].text].filter(Boolean).join(" ") : "심사 중",
    !ended && !proof && "접수증도 접수 번호도 없음",
  ];
  const then = ended ? `이 건이 ${AS_RESULT[ended.result]} 끝나고` : proof ? "이 건이 「신청함」으로 바뀌고" : "이 건에 잇고";
  return {
    who: `${sourceText(outcome).long}: ${facts.filter(Boolean).join(" · ")}`,
    effect: `정책 이름이 똑같습니다. 맞으면 ${then}, 아니면 그대로입니다.`,
  };
}

export const fileWhen = (uploadedOn: string, today: string): string =>
  `${uploadedOn === today ? "오늘" : shortDay(uploadedOn)} 올림 · 신청한 뒤에 올라온 파일입니다`;
