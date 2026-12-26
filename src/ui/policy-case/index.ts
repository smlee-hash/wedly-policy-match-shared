// 노하우 화면 조각(시안 C1~C4) — ERP 와 컨설턴트 앱이 같이 쓴다. 카드는 부르는 쪽이 두른다.
export { default as CaseHelp, type CaseHelpProps } from "./CaseHelp";
export { default as NewcomerEffect, type NewcomerEffectProps } from "./NewcomerEffect";
export { default as PolicyKnowhow, type PolicyKnowhowProps } from "./PolicyKnowhow";
export { default as StageHelp, type StageHelpProps } from "./StageHelp";
export { useWorkKnowhow, usePolicyKnowhow, recordUse, type Knowhow, type ReadState, type UseRecord } from "./use-knowhow";
export { workSummary, policySummary, KNOWHOW_ROW_NAME } from "./summary";
export type { CaseGo, CaseLinks } from "./parts";
export type { ScreenStage } from "./copy";
