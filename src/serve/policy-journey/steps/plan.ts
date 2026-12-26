/** 동작마다 쓰는 앞머리 — 되는 이동인지 묻고, 단계 줄에 쓸 칸을 정한다. */
import { badInput, type JourneyCase, type JourneyContext } from "../action-types";
import { changeAfter, NEW_FIELDS, type JourneyFields, type StageFill } from "../fields";
import { movesFor, type JourneyRequest, type StageMove } from "../rules";

/** 규칙이 허락한 이동. 이미 그 상태면 빈 목록이고, 안 되는 이동이면 까닭을 400 으로 알린다. */
export function planned(found: JourneyCase, request: JourneyRequest): StageMove[] {
  const plan = movesFor(found.state, request);
  if (!plan.ok) throw badInput(plan.message);
  return plan.moves;
}

/** 이동 뒤에 단계 줄에 쓸 칸. 저장한 때와 사람은 여기서 채운다. */
export function changeFor(found: JourneyCase, moves: readonly StageMove[], ctx: JourneyContext, fill: Omit<StageFill, "at" | "by"> = {}): Partial<JourneyFields> {
  return changeAfter(found.row ?? { ...NEW_FIELDS, goneAt: null }, moves, { ...fill, at: ctx.now, by: ctx.actor.name });
}
