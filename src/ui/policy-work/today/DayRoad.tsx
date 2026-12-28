"use client";

// 카드 본문의 여덟 단계 길과 지금 단계의 그림. 길을 못 읽어도 일을 끝내는 단추는 남긴다.
import type { ReactNode } from "react";
import type { StepNo } from "../guide/guide-types";
import { Road } from "../guide/Road";
import { Waiting } from "../guide/Split";
import { StepWork } from "../guide/StepWork";
import { Sheet } from "../kit";
import type { DayRoad } from "./day-types";

export function RoadTop({ road, now }: { road: DayRoad; now: StepNo | null }) {
  if (now === null || road.state === "none") return null;
  if (road.state === "loading") return <Waiting text="여덟 단계를 읽는 중입니다." />;
  if (road.state === "failed") return <Waiting text="여덟 단계를 읽지 못했습니다. 아래 일은 그대로 할 수 있습니다." retry={road.retry ?? undefined} />;
  return road.steps && <Road steps={[...road.steps]} now={now} onPick={road.onOpen} />;
}

export function StepBox({ road, n, foot }: { road: DayRoad; n: StepNo | null; foot?: ReactNode }) {
  const step = n === null ? undefined : road.steps?.[n - 1];
  if (n !== null && step) return <StepWork step={step} n={n} foot={foot} />;
  return foot ? <Sheet className="flex flex-wrap items-center gap-2">{foot}</Sheet> : null;
}
