/** 신청 · 결과 · 신청 기록 잇기(NO.1092). 결과의 원본은 성과 줄이라 성과 줄부터 쓰고 단계 줄에 쓸 칸을 돌려준다. */
import { failureSummary, reasonName } from "../../../customer-outcome/failure";
import { kindOf } from "../../../customer-outcome/kind-of";
import type { OutcomeDto, OutcomeFile } from "../../../customer-outcome/types";
import { toFailureDto, writeFailure, type FailureDb, type FailureStoredRow } from "../../customer-outcome/failure";
import {
  createOutcome,
  linkOutcome,
  toOutcomeDto,
  updateOutcome,
  type OutcomeActor,
  type OutcomeDb,
  type OutcomeStoredRow,
} from "../../customer-outcome/store";
import { writeGuideDocMarks, type GuideDocsWriteDb } from "../../policy-deadline/guide-db";
import { moveHeldDocMarks, type HeldDocsDb } from "../../policy-deadline/guide-docs";
import { keysOf } from "../../policy-deadline/guide-load";
import { kstDateKey } from "../../policy-deadline/kst";
import { isOwnRow, journeyOwnerName } from "../../policy-deadline/owner-name";
import { badInput, changedFirst, refuse, type ActionOf, type ActionStep, type JourneyCase, type JourneyContext, type JourneyCustomer, type SideEffect } from "../action-types";
import type { Json } from "../fields";
import { followPlan } from "../follow";
import { fundingsOf, saveReceipt, type FundingDb } from "../funding";
import { linkedTo, requireKinds } from "../linked";
import { pickProof, type ProofFunding } from "../proof";
import { placeOf, type JourneyStage, type StageMove } from "../rules";
import type { LoggedMove } from "../write";
import { setDismissal, type DismissDb } from "./dismissal";
import { changeFor, planned } from "./plan";

type FailureRow = FailureStoredRow & { recordedById: string };

interface FailureReadDb {
  customerOutcomeFailure: Omit<FailureDb["customerOutcomeFailure"], "findUnique"> & {
    findUnique(args: { where: { outcomeId: string } }): PromiseLike<FailureRow | null>;
    findMany(args: { where: { outcomeId: { in: string[] } } }): PromiseLike<FailureRow[]>;
  };
}

interface UploadNamesDb {
  upload: { findMany(args: { where: { id: { in: string[] } }; select: { id: true; fileName: true } }): PromiseLike<{ id: string; fileName: string }[]> };
}

export type OutcomeStepDb = OutcomeDb & UploadNamesDb & FailureReadDb & FundingDb & DismissDb & HeldDocsDb & GuideDocsWriteDb;

export async function outcomeStep(
  tx: OutcomeStepDb,
  found: JourneyCase,
  action: ActionOf<"apply" | "result" | "link-outcome">,
  ctx: JourneyContext,
): Promise<ActionStep> {
  if (!ctx.may.saveOutcome) throw refuse(403, "FORBIDDEN", "성과를 저장할 권한이 없습니다.");
  switch (action.action) {
    case "apply":
      return apply(tx, found, action, ctx);
    case "result":
      return result(tx, found, action, ctx);
    case "link-outcome":
      return link(tx, found, action.outcomeId, ctx);
  }
}

const actorOf = (ctx: JourneyContext): OutcomeActor => ({ id: ctx.accountId, name: ctx.actor.name, app: ctx.app });

/** 오늘이면 저장한 때, 지난 날이면 그날 0시(한국 시각). */
const dayAt = (date: string, now: Date): Date => (date === kstDateKey(now) ? now : new Date(`${date}T00:00:00+09:00`));

const liveOutcomes = (found: JourneyCase): OutcomeStoredRow[] => linkedTo(found.outcomes, found.row?.attempt ?? 1);

const WON_STAGES = ["selected", "guaranteed", "received"];
const NOT_ATTACHABLE = "붙일 수 없는 파일입니다. 파일을 다시 올려 주세요.";

async function attached(tx: UploadNamesDb, ids: string[], ctx: JourneyContext): Promise<OutcomeFile[]> {
  if (ids.length === 0) return [];
  if (!(await ctx.may.attach(ids))) throw badInput(NOT_ATTACHABLE);
  const rows = await tx.upload.findMany({ where: { id: { in: ids } }, select: { id: true, fileName: true } });
  if (rows.length < ids.length) throw badInput(NOT_ATTACHABLE);
  return rows.map(({ id, fileName }) => ({ id, name: fileName.slice(0, 255) }));
}

const withAdded = (kept: OutcomeFile[], files: OutcomeFile[]): OutcomeFile[] => [
  ...kept,
  ...files.filter((file) => !kept.some((one) => one.id === file.id)),
];

/** 되돌릴 때 다시 적을 칸. 기록 줄의 Json 칸에 들어가므로 금액은 글자다. */
const undoValues = ({ stage, appliedAt, selectedAt, failedAt, amount, files }: OutcomeDto): { [field: string]: Json } => ({
  stage,
  appliedAt,
  selectedAt,
  failedAt,
  amount: amount === null ? null : String(amount),
  files: files.map(({ id, name }) => ({ id, name })),
});

/** 바뀐 칸이 있으면 저장하고, 그 칸의 앞 값을 되돌릴 거리로 돌려준다. */
async function changeOutcome(
  tx: OutcomeDb,
  row: OutcomeStoredRow,
  body: Record<string, unknown>,
  ctx: JourneyContext,
): Promise<{ saved: OutcomeDto; sides: SideEffect[] }> {
  const saved = await updateOutcome(tx, row.id, { ...body, version: row.version }, actorOf(ctx));
  if (saved.version === row.version) return { saved, sides: [] };
  const after = undoValues(saved);
  const changed = Object.entries(undoValues(toOutcomeDto(row))).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(after[field]));
  return { saved, sides: [{ on: "outcome", id: row.id, version: saved.version, did: "update", before: Object.fromEntries(changed) }] };
}

const titleOf = (found: JourneyCase): string => (found.row?.title || found.bucket?.title || "").slice(0, 200);

/** 이 건 · 이번 도전에 이은 성과 줄을 만든다. */
async function createLinked(
  tx: OutcomeDb,
  found: JourneyCase,
  body: { kind: string; policyName: string; appliedAt: string; stage: string; [field: string]: unknown },
  ctx: JourneyContext,
): Promise<{ saved: OutcomeDto; sides: SideEffect[] }> {
  const saved = await createOutcome(tx, {
    customerKey: ctx.customer.customerKey,
    companyName: ctx.customer.companyName,
    body,
    actor: actorOf(ctx),
    link: { bucketKey: found.journey.bucketKey, bucketAttempt: found.row?.attempt ?? 1 },
  });
  return { saved, sides: [{ on: "outcome", id: saved.id, version: saved.version, did: "create" }] };
}

async function apply(tx: OutcomeStepDb, found: JourneyCase, action: ActionOf<"apply">, ctx: JourneyContext): Promise<ActionStep> {
  const moves = planned(found, { action: "apply" });
  const today = kstDateKey(ctx.now);
  if (action.appliedOn !== null && action.appliedOn > today) throw badInput("신청 날짜는 오늘까지만 고를 수 있습니다.");
  // 근거 없이 이어진 「신청」 줄은 새로 만들지 않고 채운다.
  const linked = liveOutcomes(found)
    .filter((row) => row.stage === "applied")
    .at(-1);
  const old = linked && toOutcomeDto(linked);
  const kind = old ? old.kind : kindOf(found.bucket?.category ?? "", action.kind);
  if (kind === null) throw badInput("종류를 골라 주세요.");
  requireKinds(ctx, [{ kind }]);
  const files = await attached(tx, action.uploadId === null ? [] : [action.uploadId], ctx);
  const title = titleOf(found);
  const appliedOn = action.appliedOn ?? old?.appliedAt ?? today;
  const { saved, sides } =
    linked && old
      ? await changeOutcome(tx, linked, { appliedAt: appliedOn, files: withAdded(old.files, files) }, ctx)
      : await createLinked(tx, found, { kind, policyName: title, stage: "applied", appliedAt: appliedOn, files }, ctx);

  const { receiptNo } = action;
  const agency = found.row?.agency || found.bucket?.agency || "";
  const receipt = await saveReceipt(tx, { outcomeId: saved.id, receiptNo, title, agency }, ctx);
  sides.push(...receipt.sides);
  const funding: ProofFunding | null = receipt.fundingId ? { id: receipt.fundingId, outcomeId: saved.id, receiptNo } : null;

  const ref = pickProof(saved, funding) ?? "";
  return {
    moves: moves.map((move) => ({ ...move, ref: { kind: "outcome", id: saved.id }, note: "신청함" })),
    change: changeFor(found, moves, ctx, { applied: { at: dayAt(appliedOn, ctx.now), ref } }),
    sides,
    basis: { files: files.map(({ id }) => id), receiptNo },
    outcomeIds: [saved.id],
  };
}

/** 안 된 이유를 남긴다. 포기는 이유를 고르지 않으므로 「포기」 분류로 적는다. */
async function saveReason(
  tx: FailureReadDb,
  outcome: Pick<OutcomeStoredRow, "id" | "stage">,
  chosen: ActionOf<"result">["reason"],
  on: string,
  added: OutcomeFile[],
  ctx: JourneyContext,
) {
  const old = await tx.customerOutcomeFailure.findUnique({ where: { outcomeId: outcome.id } });
  const kept = old && toFailureDto(old);
  const gaveUp = kept?.category === "gaveup" ? kept : null;
  const reason = chosen ?? { category: "gaveup", said: gaveUp?.said ?? "", channel: gaveUp?.channel ?? null };
  const keptFiles = kept?.files ?? [];
  const newFiles = added.filter(({ id }) => !keptFiles.some((file) => file.uploadId === id));
  const { version } = await writeFailure(tx, {
    outcomeId: outcome.id,
    reason,
    // 처음 안 됨이 되는 저장만 통보받은 날을 새로 적는다.
    notified: { date: on, renew: outcome.stage !== "failed" },
    files: [...keptFiles, ...newFiles.map(({ id, name }) => ({ uploadId: id, fileName: name }))],
    actor: actorOf(ctx),
    at: ctx.now,
    requestId: "",
    expected: old?.version ?? 0,
  });
  const side: SideEffect = {
    on: "failure",
    outcomeId: outcome.id,
    version,
    before: old && {
      category: old.category,
      said: old.said,
      channel: old.channel,
      files: toFailureDto(old).files,
      recordedById: old.recordedById,
      recordedByName: old.recordedByName,
      notifiedAt: old.notifiedAt,
    },
  };
  return { side, category: reason.category, closedNote: failureSummary(reason.category, reason.said, reasonName) };
}

async function result(tx: OutcomeStepDb, found: JourneyCase, action: ActionOf<"result">, ctx: JourneyContext): Promise<ActionStep> {
  const place = placeOf(found.state);
  // 규칙은 끝난 건에 이동을 주지 않는다. 결과 고침은 끝난 자리에 그대로 적는다.
  const moves: StageMove[] =
    place === "won" || place === "lost"
      ? [{ action: "result", from: "closed", to: "closed", result: action.result }]
      : planned(found, { action: "result", result: action.result });
  const today = kstDateKey(ctx.now);
  if (action.on !== null && action.on > today) throw badInput("결과 날짜는 오늘까지만 고를 수 있습니다.");
  const holds = (stage: string) => (place === "won" ? WON_STAGES.includes(stage) : stage === (place === "lost" ? "failed" : "applied"));
  const live = liveOutcomes(found);
  const target =
    action.outcomeId === undefined ? (live.filter((row) => holds(row.stage)).at(-1) ?? live.at(-1)) : live.find((row) => row.id === action.outcomeId);
  if (!target && action.outcomeId !== undefined) throw changedFirst();
  // 신청한 기록이 단계 줄에만 있는 건은 결과까지 담은 성과 줄을 새로 만든다.
  if (!target && place !== "applied") throw badInput("신청한 기록을 먼저 이어 주세요.");
  const kind = target?.kind ?? kindOf(found.bucket?.category ?? "", null);
  if (kind === null) throw badInput("지원 종류를 알 수 없습니다. 고객사 상세의 성과 탭에서 결과를 먼저 적어 주세요.");
  requireKinds(ctx, [{ kind }]);
  const old = target && toOutcomeDto(target);
  const approved = action.result === "approved";
  // 날짜 없이 같은 결과를 다시 저장하면 적어 둔 날을 그대로 쓴다.
  const on = action.on ?? (approved ? old?.selectedAt : old?.failedAt) ?? today;
  if (found.row?.appliedAt && on < kstDateKey(found.row.appliedAt)) throw badInput("결과 날짜는 신청 날짜보다 앞설 수 없습니다.");
  const files = await attached(tx, action.uploadIds, ctx);

  const ended = approved
    ? {
        stage: old?.stage === "guaranteed" || old?.stage === "received" ? old.stage : "selected",
        selectedAt: on,
        ...(action.amount === null ? {} : { amount: action.amount }),
        files: withAdded(old?.files ?? [], files),
      }
    : { stage: "failed", failedAt: on };
  const appliedAt = found.row?.appliedAt ? kstDateKey(found.row.appliedAt) : on;
  const { saved, sides } = target
    ? await changeOutcome(tx, target, ended, ctx)
    : await createLinked(tx, found, { kind, policyName: titleOf(found), appliedAt, ...ended }, ctx);

  // 새로 만든 줄의 안 됨은 처음 통보받은 것이다.
  const failed = approved ? null : await saveReason(tx, { id: saved.id, stage: target?.stage ?? "applied" }, action.reason, on, files, ctx);
  if (failed) sides.push(failed.side);
  const rejected = failed && action.result === "rejected" ? `탈락 · ${reasonName(failed.category)}` : "포기";
  const confirmed = files.some((file) => old?.files.some((kept) => kept.id === file.id));
  const note = [approved ? "선정" : rejected, confirmed && "올라온 파일을 확인하고 남김"].filter(Boolean).join(" · ");
  return {
    moves: moves.map((move) => ({ ...move, ref: { kind: "outcome", id: saved.id }, note, memo: action.note })),
    change: changeFor(found, moves, ctx, { closed: { at: dayAt(on, ctx.now), note: failed?.closedNote ?? "" } }),
    sides,
    basis: { files: files.map(({ id }) => id), ...(confirmed && { confirmed }) },
    outcomeIds: [saved.id],
  };
}

/** 전화번호 열쇠는 다른 업체와 같이 쓸 수 있어 상호까지 본다. */
const isCustomers = ({ customerKey, companyName }: OutcomeStoredRow, customer: JourneyCustomer): boolean =>
  keysOf(customer).includes(customerKey) && isOwnRow({ customerKey, ownerName: journeyOwnerName(customerKey, companyName) }, customer);

/** 카드의 서류 목록에서 「있음」인 이름. 저장된 JSON 이라 모양을 확인하며 읽는다. */
function heldNames(docs: unknown): string[] {
  if (!Array.isArray(docs)) return [];
  return docs.flatMap((doc) => (doc?.have === true && typeof doc.name === "string" ? [doc.name] : []));
}

async function link(tx: OutcomeStepDb, found: JourneyCase, outcomeId: string, ctx: JourneyContext): Promise<ActionStep> {
  const target = await tx.customerOutcome.findUnique({ where: { id: outcomeId } });
  if (!target || !isCustomers(target, ctx.customer)) throw refuse(404, "NOT_FOUND", "성과 줄을 찾을 수 없습니다.");
  requireKinds(ctx, [target]);
  if (target.deletedAt !== null || target.bucketKey) throw refuse(409, "CONFLICT", "이미 이었거나 지운 기록입니다. 새로 고친 뒤 확인해 주세요.");
  if (placeOf(found.state) === "won" && !WON_STAGES.includes(target.stage)) throw badInput("선정된 건에는 신청이나 탈락 기록을 이을 수 없습니다.");

  const attempt = found.row?.attempt ?? 1;
  const closedAt = found.row?.closedAt;
  // 탈락 · 포기로 끝난 날부터 신청한 기록은 다음 도전이다.
  const again = placeOf(found.state) === "lost" && !!closedAt && (target.appliedAt ?? "") >= kstDateKey(closedAt);
  const to = { bucketKey: found.journey.bucketKey, bucketAttempt: again ? attempt + 1 : attempt };
  const saved = await linkOutcome(tx, target.id, target.version, to, actorOf(ctx));
  const before = { bucketKey: target.bucketKey, bucketAttempt: target.bucketAttempt };
  const sides: SideEffect[] = [{ on: "outcome", id: target.id, version: saved.version, did: "link", before }];

  const reopen = placeOf(found.state) === "declined" ? planned(found, { action: "reopen" }) : [];
  const reopened = changeFor(found, reopen, ctx);
  if (reopen.length > 0) sides.push(...(await setDismissal(tx, found, null, ctx)));

  const row = found.row && { ...found.row, ...reopened };
  const outcomes = [...found.outcomes, await tx.customerOutcome.findUniqueOrThrow({ where: { id: target.id } })];
  const ids = outcomes.map((one) => one.id);
  const fundings = await fundingsOf(tx, ids);
  const failures = await tx.customerOutcomeFailure.findMany({ where: { outcomeId: { in: ids } } });
  const followed = followPlan({ found: { row, journey: row ?? found.journey }, outcomes, fundings, failures, outcomeId: target.id, now: ctx.now });

  const ref = { kind: "outcome", id: target.id } as const;
  const stage = (row?.stage ?? "found") as JourneyStage;
  const funding = fundings.find((one) => one.outcomeId === target.id);
  const linkNote = [
    "신청 기록 이음",
    funding ? "「AI 피드백」에 적힌 신청 기록을 이 건에 이었습니다" : "이미 적혀 있던 신청 기록을 이 건에 이었습니다",
    pickProof(target, funding) === null && "접수증이나 접수 번호를 기다림",
  ]
    .filter(Boolean)
    .join(" · ");
  const moves: LoggedMove[] = [
    ...reopen.map((move) => ({ ...move, ref, note: "다시 열기" })),
    ...(followed?.moves.length ? followed.moves.map((move) => ({ ...move, note: linkNote })) : [{ action: "link" as const, from: stage, to: stage, ref, note: linkNote }]),
  ];

  const marks = await moveHeldDocMarks(tx, {
    company: ctx.customer,
    bucketKey: found.journey.bucketKey,
    names: fundings.filter((one) => one.outcomeId === target.id).flatMap((one) => heldNames(one.docs)),
    by: ctx.actor.name,
    now: ctx.now,
    write: (rows) => writeGuideDocMarks(tx, rows),
  });
  if (marks.length > 0) sides.push({ on: "docs", before: marks });

  return { moves, change: { ...reopened, ...followed?.change }, sides, outcomeIds: [target.id] };
}
