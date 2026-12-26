"use client";
// 3단계 물음 바로 아래의 「고객이 한 말」 한 줄. 답은 미리 고르지 않는다.
import { cn } from "@wedly/ui-shared/ui/cn";
import type { SlotProps } from "../../policy-work/screen-types";
import { shortDay } from "../../policy-work/work-format";
import { SUB } from "../parts";
import type { JourneyUrls } from "../types";
import { useCaseRead } from "../use-case";

export function Quote({ slot, urls }: { slot: SlotProps; urls: JourneyUrls }) {
  const said = useCaseRead(urls.journey, slot.item, slot.item.version).row?.said;
  if (!said) return null;
  return <p className={cn(SUB, "min-w-0 break-keep [overflow-wrap:anywhere]")}>{`${shortDay(said.on)} 통화에서 고객이 한 말: “${said.quote}”`}</p>;
}
