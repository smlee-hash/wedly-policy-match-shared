"use client";
// 1~3단계 맨 위의 잇기 물음. 물음이 있을 때만 자리를 차지한다.
import type { SlotProps } from "../../policy-work/screen-types";
import { Settling } from "../parts";
import type { JourneyUrls } from "../types";
import { useCase } from "../use-case";
import { LinkBand } from "./Bands";

export function TopSlot({ slot, urls }: { slot: SlotProps; urls: JourneyUrls }) {
  const ctx = useCase(slot, urls);
  if (ctx.read.status !== "ready") return null;
  if (ctx.saver.left) return <Settling ctx={ctx} />;
  return <LinkBand ctx={ctx} />;
}
