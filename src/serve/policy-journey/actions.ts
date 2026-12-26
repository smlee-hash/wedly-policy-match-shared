/**
 * 작업판 저장 통로의 본체(NO.1092). 두 앱의 통로가 담당 확인을 마친 뒤 한 거래 안에서 부른다.
 *
 * 고객사 줄을 먼저 잠근다. 같은 고객사의 두 저장이 겹치면 뒤의 것이 앞의 결과를 보고 셈한다.
 * `saveGuide` 도 고객사 → 단계 차례로 써서 서로 기다리다 멈추지 않는다.
 */
import { changedFirst, refuse, type ActionStep, type JourneyAction, type JourneyCase, type JourneyContext, type JourneySaved, type JourneySaveRequest } from "./action-types";
import { isProductKey } from "./codes";
import { lockCompany, settleCompany, type CompanyDb } from "./company-after";
import { loadCase, type CaseReadDb } from "./load-case";
import { backStep, type BackDb } from "./steps/back";
import { contactStep, type ContactDb } from "./steps/contact";
import { outcomeStep, type OutcomeStepDb } from "./steps/outcome";
import { sideStep, type SideDb } from "./steps/side";
import { writeStageMoves, type JourneyWriteDb } from "./write";

export type JourneyActionDb = JourneyWriteDb & CaseReadDb & CompanyDb & ContactDb & OutcomeStepDb & BackDb & SideDb;

/** 커밋 뒤에 앱이 `progress` 를 업무 현황에 쓰고 `outcomeIds` 를 정산에 반영한다. 둘이 실패해도 이 저장은 남는다. */
export async function runJourneyAction(tx: JourneyActionDb, request: Omit<JourneySaveRequest, "customerKey">, ctx: JourneyContext): Promise<JourneySaved> {
  const { bucketKey, version, action } = request;
  const company = await lockCompany(tx, ctx);
  const found = await loadCase(tx, ctx.customer, bucketKey, ctx.now);
  if ((found.row?.version ?? 0) !== version) throw changedFirst();
  if (found.row === null && !(found.bucket?.startable ?? (await ctx.may.startPolicy(bucketKey)))) throw refuse(404, "NOT_FOUND", "정책을 찾을 수 없습니다.");

  const step = await stepOf(tx, found, action, ctx);
  // 업무 현황은 공고 묶음의 정책만 받는다. 상품은 단계 줄로만 이어진다.
  const progress = isProductKey(bucketKey) ? undefined : step.progress;
  requireMarks(ctx, { ...step, progress });
  const { moves, change, sides, basis, outcomeIds } = step;
  const [saved] = await writeStageMoves(tx, [{ journey: found.journey, moves, change, along: { company: company.stored, sides, basis } }], {
    actor: ctx.actor,
    at: ctx.now,
    stale: changedFirst,
  });
  return {
    journeyId: saved?.id ?? found.row?.id ?? null,
    version: saved?.version ?? version,
    companyVersion: saved ? (await settleCompany(tx, company, found.row, ctx)).version : company.version,
    eventIds: saved?.eventIds ?? [],
    outcomeIds,
    progress,
  };
}

/** 동작 이름이 아니라 실제로 바꾼 것을 본다. 다시 열기와 되돌리기도 그 화면의 표시를 바꾼다. */
function requireMarks({ may }: JourneyContext, { sides, undone = [], progress }: ActionStep): void {
  const dismissed = [...sides, ...undone].some((side) => side.on === "dismiss");
  if ((!dismissed || may.mark("dismiss")) && (!progress || may.mark("progress"))) return;
  throw refuse(403, "EDIT_FORBIDDEN", "「정책별 고객사」 화면을 고칠 권한이 없어 저장할 수 없습니다. 관리자에게 권한을 요청하세요.");
}

function stepOf(tx: JourneyActionDb, found: JourneyCase, action: JourneyAction, ctx: JourneyContext): Promise<ActionStep> {
  switch (action.action) {
    case "guide":
    case "decide":
    case "reopen":
    case "later":
      return contactStep(tx, found, action, ctx);
    case "apply":
    case "result":
    case "link-outcome":
      return outcomeStep(tx, found, action, ctx);
    case "retry":
    case "rewind":
    case "undo":
      return backStep(tx, found, action, ctx);
    case "review":
    case "link":
    case "unlink":
    case "dismiss-suggestion":
      return sideStep(tx, found, action, ctx);
  }
}
