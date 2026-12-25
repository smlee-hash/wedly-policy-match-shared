"use client";

// 오른쪽 작업판 하나 — 정책 한 건이면 여섯 단계, 고객 할 일이면 할 일 판. 고르는 규칙은 여기 한 곳에만 둔다.
import { CaseBench } from "./CaseBench";
import { DutyBench } from "./DutyBench";
import type { BenchProps } from "./screen-types";
import { isStageDuty } from "./work-rows";

export function Bench(props: BenchProps) {
  const { item, duty, done } = props;
  const kind = duty?.kind ?? done?.kind;
  if (item && (kind === undefined || isStageDuty(kind))) return <CaseBench {...props} item={item} />;
  if (duty || done) return <DutyBench {...props} />;
  return null;
}
