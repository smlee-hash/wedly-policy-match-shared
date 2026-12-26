// 두 앱이 부르는 문. 앱은 모듈 상수로 한 번만 만든다 — 그릴 때마다 만들면 조각이 처음부터 다시 그려진다.
import { createElement } from "react";
import type { SlotProps, WorkSlots } from "../policy-work/screen-types";
import { Quote } from "./ask/Quote";
import { TopSlot } from "./ask/TopSlot";
import { CaseLog } from "./log/CaseLog";
import { ApplyStage, ResultStage, ReviewStage } from "./stages";
import type { JourneyUrls } from "./types";

export type { JourneyUrls } from "./types";
export { useSolvedField } from "./review/solved-field";
// 「AI 피드백」 카드도 같은 칸과 같은 판정을 쓴다.
export { ApplyFields, type ApplyValue } from "./apply/ApplyFields";
export { applyCheck } from "./apply/apply-check";
export { ResultFields } from "./result/ResultFields";
export { checkResult } from "./result/result-check";
export { freshApply, freshResult, type ApplyDraft, type ResultDraft } from "./drafts";

/** 통합 화면에 끼우는 조각 — 신청 · 결과 · 돌아보기, 단계 맨 위의 확인 물음, 고객이 한 말, 이 건의 기록. */
export function policyJourneySlots(urls: JourneyUrls): Pick<WorkSlots, "stages" | "top" | "quote" | "log"> {
  return {
    stages: {
      4: (slot: SlotProps) => createElement(ApplyStage, { slot, urls }),
      5: (slot: SlotProps) => createElement(ResultStage, { slot, urls }),
      6: (slot: SlotProps) => createElement(ReviewStage, { slot, urls }),
    },
    top: (slot: SlotProps) => createElement(TopSlot, { slot, urls }),
    quote: (slot: SlotProps) => createElement(Quote, { slot, urls }),
    log: (slot: SlotProps) => createElement(CaseLog, { slot, urls }),
  };
}
