// 「정책」 탭의 종류 고르기 — 목록과 정책 수.
import { SUPPORT_TYPE_CATEGORY, SUPPORT_TYPE_LABEL, SUPPORT_TYPES } from "../../engine/support-type";
import { isPolicyKind, policyRows, type WorkIndex } from "./work-rows";
import type { WorkState } from "./work-state";

export interface PolicyKindOption {
  /** 빈 글자는 「전체」. 그 밖은 `WorkState.policyKind` 에 그대로 넣는 값. */
  value: string;
  label: string;
  count: number;
  /** 「무상지원금 전체」 아래의 지원 형태. */
  indent: boolean;
}

const FUND = "정책자금";
/** 「지원 방식 확인 필요」는 맨 끝에 둔다. */
const SHAPES = [...SUPPORT_TYPES].sort((a, b) => Number(a === "unknown") - Number(b === "unknown"));

export function policyKinds(index: WorkIndex, state: WorkState): PolicyKindOption[] {
  // 찾는 말이나 지금 고른 종류로 수가 줄면 다른 종류로 옮겨 갈 수 없어, 그 둘은 빼고 센다.
  const listed = policyRows(index, { ...state, policyKind: null, q: "", noReview: false }, index.data.today).flatMap((group) =>
    group.rows.map((row) => row.policy),
  );
  const option = (value: string, label: string, indent = false): PolicyKindOption => ({
    value,
    label,
    indent,
    count: listed.filter((policy) => isPolicyKind(policy, value)).length,
  });
  // 접수 목록에서 빠진 정책은 분야가 빈 글자라 「전체」에만 든다.
  const others = [...new Set(listed.map((policy) => policy.category))]
    .filter((category) => category && category !== FUND && category !== SUPPORT_TYPE_CATEGORY)
    .sort((a, b) => a.localeCompare(b, "ko"));
  return [
    option("", "전체"),
    option(FUND, FUND),
    option(SUPPORT_TYPE_CATEGORY, `${SUPPORT_TYPE_CATEGORY} 전체`),
    ...SHAPES.map((type) => option(type, SUPPORT_TYPE_LABEL[type], true)),
    ...others.map((category) => option(category, category)),
  ].filter((item) => !item.value || item.count > 0 || item.value === state.policyKind);
}
