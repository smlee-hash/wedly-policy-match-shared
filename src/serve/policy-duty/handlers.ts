/**
 * 오늘 할 일 한 줄의 저장 — 종류마다 단계 줄 · 성과 줄 · 청구 줄 가운데 하나를 바꾸고 되돌릴 값을 돌려준다.
 * 돌려주는 값은 감사 기록에 남았다가 `undo` 의 `before` 로 온다.
 */
import { kstDateKey } from "../policy-deadline/kst";
import { DISMISS_REASONS } from "../policy-deadline/types";
import { badInput, changedFirst, refuse, type JourneyAction, type JourneyContext, type ProgressChange } from "../policy-journey/action-types";
import { runJourneyAction, type JourneyActionDb } from "../policy-journey/actions";
import { BLOCK_WHYS } from "../policy-journey/codes";
import { followOutcome, type FollowDb } from "../policy-journey/follow";
import { requireKinds } from "../policy-journey/linked";
import { loadBucket, outcomeKindOf } from "../policy-journey/load-case";
import { placeOf } from "../policy-journey/rules";
import { addFeeClaim, addFeePaid, payFeeClaim, restoreFeeClaims, type FeeClaimDb, type FeeClaimSave } from "../customer-outcome/fee-claim";
import { toFailureDto, writeFailure } from "../customer-outcome/failure";
import { isFailureCategory, type FailureCategory } from "../../customer-outcome/failure";
import { GUARANTEE_STAGE_KINDS, type OutcomeStage } from "../../customer-outcome/judgment";
import {
  createOutcome,
  deleteOutcome,
  restoreOutcomeFields,
  undoFailure,
  updateOutcome,
  type OutcomeActor,
} from "../customer-outcome/store";
import { dutyMoneyOf } from "./fee-money";
import type { DutyFound } from "./load-context";
import { pickedAt } from "./next-at";
import type { DutyAction, DutyActor, DutyHandler, DutyValues, DutyWriteDb } from "./save-mark";
import type { DutySaveDeps } from "./save";
import type { BlockReason } from "./types";

export type DutyHandlerDb = JourneyActionDb & FeeClaimDb & DutyWriteDb & FollowDb;

export type DutyAfter = { bucketKey: string | null; outcomeIds: string[]; progress?: ProgressChange };

export interface DutyHandlerApp<Tx> {
  contextOf(customerKey: string, actor: DutyActor, now: Date): Promise<JourneyContext>;
  owner: DutyHandler<Tx>;
  after(saved: DutyAfter): void;
}

type Undo =
  | { on: "journey"; bucketKey: string; version: number; eventId: string | null }
  | {
      on: "outcome";
      id: string;
      bucketKey: string | null;
      version: number;
      /** 새로 만든 줄이면 `null`, 아니면 바뀐 칸의 앞 값. */
      before: Record<string, string | null> | null;
      failure: { version: number; before: Record<string, unknown> | null } | null;
      /** 덜 들어온 지원금에서 나눠 만든 남은 줄. */
      rest?: { id: string; version: number };
    }
  | ({ on: "claims" } & FeeClaimSave);

type OutcomeUndo = Extract<Undo, { on: "outcome" }>;

interface Saving<Tx> {
  tx: Tx;
  action: DutyAction;
  found: DutyFound;
  values: DutyValues;
  ctx: JourneyContext;
  actor: DutyActor;
  now: Date;
}

const STAGE_DATE = {
  applied: "appliedAt",
  selected: "selectedAt",
  guaranteed: "guaranteedAt",
  received: "receivedAt",
  failed: "failedAt",
} as const satisfies Record<OutcomeStage, string>;
type StageDate = (typeof STAGE_DATE)[OutcomeStage];

const PICK_IN_TAB = "고객사 상세의 성과 탭에서 단계를 골라 주세요.";

const amountOf = ({ amount }: DutyValues) => (amount === undefined ? null : Number(amount));

const actorOf = (ctx: JourneyContext): OutcomeActor => ({ id: ctx.accountId, name: ctx.actor.name, app: ctx.app });

export function dutyHandlers<Tx extends DutyHandlerDb>(app: DutyHandlerApp<Tx>): Pick<DutySaveDeps<Tx>, "handlers" | "followUp"> {
  async function moveStage(tx: Tx, ctx: JourneyContext, bucketKey: string, version: number, action: JourneyAction): Promise<Undo> {
    const saved = await runJourneyAction(tx, { bucketKey, version, action }, ctx);
    app.after({ bucketKey, outcomeIds: saved.outcomeIds, progress: saved.progress });
    return { on: "journey", bucketKey, version: saved.version, eventId: saved.eventIds.at(-1) ?? null };
  }

  function stageAction({ tx, found, ctx }: Saving<Tx>, action: JourneyAction): Promise<Undo> {
    const bucketKey = found.line.bucketKey ?? found.line.brief?.policy?.bucketKey ?? null;
    if (!bucketKey) throw badInput("저장할 정책을 찾을 수 없습니다.");
    const latest = found.facts?.journeys
      ?.filter((row) => row.bucketKey === bucketKey)
      .sort((a, b) => b.attempt - a.attempt)[0];
    const version = latest?.version ?? 0;
    return moveStage(tx, ctx, bucketKey, version, action);
  }

  async function outcomeOf({ tx, found, ctx }: Saving<Tx>) {
    const fact = found.facts?.outcomes?.find((one) => one.id === found.line.ref?.id);
    const row = fact && (await tx.customerOutcome.findUnique({ where: { id: fact.id } }));
    if (!fact || !row) throw changedFirst();
    requireKinds(ctx, [row]);
    return { fact, row };
  }

  /** 성과 줄을 `stage` 로 옮기고 그 단계의 날짜 칸을 적는다. `amount` 를 주면 금액도 고친다. */
  async function writeStage(saving: Saving<Tx>, stage: OutcomeStage, date: string, amount: number | null = null): Promise<OutcomeUndo> {
    const { tx, found, ctx } = saving;
    const { fact, row } = await outcomeOf(saving);
    if (stage === "received" && row.kind !== "cert" && !(amount ?? row.amount)) {
      const noMoney = row.kind === "other" ? " 돈이 나오지 않는 지원이면 단계는 그대로 두고 금액에 0 을 적어 주세요." : "";
      throw badInput(`받은 금액이 없습니다. 고객사 상세의 성과 탭에서 금액과 수령일을 함께 적어 주세요.${noMoney}`);
    }
    const patch = { version: fact.version, stage, [STAGE_DATE[stage]]: date, ...(amount !== null && { amount }) };
    const saved = await updateOutcome(tx, fact.id, patch, actorOf(ctx));
    const before: Record<string, string | null> = {};
    for (const column of ["stage", ...Object.values(STAGE_DATE)] as ("stage" | StageDate)[]) {
      if (row[column] !== saved[column]) before[column] = row[column];
    }
    const oldAmount = row.amount?.toString() ?? null;
    if (oldAmount !== (saved.amount?.toString() ?? null)) before.amount = oldAmount;
    app.after({ bucketKey: found.line.bucketKey, outcomeIds: [fact.id] });
    return { on: "outcome", id: fact.id, bucketKey: found.line.bucketKey, version: saved.version, before, failure: null };
  }

  /**
   * 덜 들어왔으면 남은 금액을 새 줄로 나눠 「입금 확인」이 다시 나오게 한다.
   * 한 줄로 두고 기다리게 하면 들어온 돈의 성공보수를 청구하지 못한다.
   */
  async function received(saving: Saving<Tx>): Promise<Undo> {
    const { tx, found, values, ctx } = saving;
    const { row } = await outcomeOf(saving);
    const got = amountOf(values);
    const saved = await writeStage(saving, "received", values.date!, got);
    const left = got === null || row.amount === null ? 0 : Number(row.amount) - got;
    if (left <= 0) return saved;
    const { customerKey, companyName, kind, policyName, stage, appliedAt, selectedAt, guaranteedAt, bucketKey, bucketAttempt } = row;
    const { id, version } = await createOutcome(tx, {
      customerKey,
      companyName,
      body: { kind, policyName, stage, appliedAt, selectedAt, guaranteedAt, amount: left, memo: "나눠 들어오는 지원금의 남은 금액" },
      actor: actorOf(ctx),
      link: bucketKey === null || bucketAttempt === null ? null : { bucketKey, bucketAttempt },
    });
    app.after({ bucketKey: found.line.bucketKey, outcomeIds: [id] });
    return { ...saved, rest: { id, version } };
  }

  /** 성과 줄의 탈락·그만둠 사유를 남긴다 — 앞에 적은 파일은 보존한다. */
  async function recordFailure(
    { tx, ctx, now }: Saving<Tx>,
    outcomeId: string,
    category: FailureCategory,
    said?: string,
  ): Promise<OutcomeUndo["failure"]> {
    const old = await tx.customerOutcomeFailure.findUnique({ where: { outcomeId } });
    const kept = old && toFailureDto(old);
    const same = kept?.category === category ? kept : null;
    const { version } = await writeFailure(tx, {
      outcomeId,
      reason: { category, said: said ?? same?.said ?? "", channel: same?.channel ?? null },
      notified: { date: kstDateKey(now), renew: true },
      files: (kept?.files ?? []).map((file) => ({ uploadId: file.uploadId, fileName: file.fileName })),
      actor: actorOf(ctx),
      at: now,
      requestId: "",
      expected: old?.version ?? 0,
    });
    return {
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
  }

  /** 정책이 없는 성과 줄의 「그만둠」 — 앞에 적은 고객 말과 파일은 남긴다. */
  const gaveUp = (saving: Saving<Tx>, outcomeId: string) => recordFailure(saving, outcomeId, "gaveup");

  async function review(saving: Saving<Tx>): Promise<Undo> {
    const { found, values, now } = saving;
    const result = values.result;
    if (result !== "approved" && result !== "rejected" && result !== "dropped") throw badInput("저장할 내용을 다시 확인해 주세요.");
    const won = result === "approved" ? amountOf(values) : null;
    const reason = values.reason !== undefined ? (isFailureCategory(values.reason) && values.reason !== "gaveup" ? values.reason : null) : undefined;
    if (result === "rejected" && reason === null) throw badInput("탈락한 이유를 하나 골라 주세요.");
    const said = (values.memo ?? "").trim();
    const { bucketKey, ref } = found.line;
    if (bucketKey !== null) {
      if (result === "rejected" && !reason) throw badInput("탈락한 이유는 정책 작업판에서 적어 주세요.");
      // 단계 줄이 뒤처졌거나 이미 닫힌 건은 옮길 단계가 없어 성과 줄만 고친다.
      const journey = found.facts?.journeys?.find((row) => row.bucketKey === bucketKey);
      if (journey && placeOf(journey) === "applied") {
        const outcome = ref && { outcomeId: ref.id };
        return stageAction(saving, {
          action: "result",
          result,
          on: null,
          amount: won === null ? null : String(won),
          uploadIds: [],
          reason: result === "rejected" && reason ? { category: reason, said, channel: null } : null,
          note: "",
          ...outcome,
        });
      }
    }
    const saved = await writeStage(saving, result === "approved" ? "selected" : "failed", kstDateKey(now), won);
    if (result === "dropped") return { ...saved, failure: await gaveUp(saving, saved.id) };
    if (result === "rejected" && reason) return { ...saved, failure: await recordFailure(saving, saved.id, reason, said) };
    return saved;
  }

  async function newOutcome({ tx, found, ctx }: Saving<Tx>, date: string): Promise<Undo> {
    const bucketKey = found.line.bucketKey!;
    const kind = outcomeKindOf(await loadBucket(tx, ctx.customer, bucketKey, ctx.now), null);
    if (!kind) throw badInput("지원 종류를 알 수 없습니다. 고객사 상세의 성과 탭에서 결과를 먼저 적어 주세요.");
    requireKinds(ctx, [{ kind }]);
    const stage: OutcomeStage = GUARANTEE_STAGE_KINDS.includes(kind) ? "guaranteed" : "selected";
    const made = await createOutcome(tx, {
      customerKey: ctx.customer.customerKey,
      companyName: ctx.customer.companyName,
      body: { kind, stage, policyName: (found.line.policyTitle ?? "").slice(0, 200), [STAGE_DATE[stage]]: date },
      actor: actorOf(ctx),
      link: { bucketKey, bucketAttempt: found.line.attempt },
    });
    app.after({ bucketKey, outcomeIds: [made.id] });
    return { on: "outcome", id: made.id, bucketKey, version: made.version, before: null, failure: null };
  }

  function contract(saving: Saving<Tx>): Promise<Undo> {
    const date = saving.values.date!;
    return saving.found.line.ref ? writeStage(saving, "guaranteed", date) : newOutcome(saving, date);
  }

  async function fill(saving: Saving<Tx>): Promise<Undo> {
    const date = saving.values.date!;
    const { row } = await outcomeOf(saving);
    if (saving.found.line.reason === "no_date") return writeStage(saving, row.stage as OutcomeStage, date);
    const reached = (["received", "failed", "guaranteed", "selected"] as const).find((stage) => row[STAGE_DATE[stage]]);
    if (!reached) throw badInput(PICK_IN_TAB);
    return writeStage(saving, reached, date);
  }

  async function invoice({ tx, found, values, ctx }: Saving<Tx>): Promise<Undo> {
    const outcomeId = found.line.ref!.id;
    const fact = found.facts?.outcomes?.find((one) => one.id === outcomeId);
    const saved = await addFeeClaim(
      tx,
      {
        customerKeys: found.company!.keys,
        claimedAt: values.date!,
        amount: amountOf(values),
        memo: found.line.policyTitle ?? fact?.name ?? "",
        outcomeId,
      },
      actorOf(ctx),
    );
    return { on: "claims", ...saved };
  }

  async function paid({ tx, found, values, ctx }: Saving<Tx>): Promise<Undo> {
    const { kind, id } = found.line.ref!;
    const amount = amountOf(values);
    const money = dutyMoneyOf(found);
    const fact = kind === "claim" ? found.facts?.claims?.find((one) => one.id === id) : undefined;
    const arrival = amount === null ? null : { amount, before: money?.paid ?? 0, due: money?.fee ?? null };
    const input = { customerKeys: found.company!.keys, paidAt: values.date!, arrival };
    const saved =
      kind === "outcome"
        ? await addFeePaid(tx, { ...input, outcomeId: id, memo: found.line.policyTitle ?? String(found.line.facts.policy ?? "") }, actorOf(ctx))
        : await payFeeClaim(
            tx,
            { ...input, claimId: id, mergeIntoId: fact?.mergedClaimId, invoiceId: fact?.invoiceId, due: money?.fee ?? null },
            actorOf(ctx),
          );
    return { on: "claims", ...saved };
  }

  const undo: NonNullable<DutyHandler<Tx>["undo"]> = async (tx, { entry, before, actor, now }) => {
    const saved = before as Undo;
    if (saved.on === "journey" && saved.eventId === null) return;
    const ctx = await app.contextOf(entry.customerKey, actor, now);
    if (saved.on === "journey") {
      await moveStage(tx, ctx, saved.bucketKey, saved.version, { action: "undo", eventId: saved.eventId! });
      return;
    }
    if (!ctx.may.saveOutcome) throw refuse(403, "FORBIDDEN", "성과를 저장할 권한이 없어 되돌릴 수 없습니다.");
    if (saved.on === "claims") {
      await restoreFeeClaims(tx, saved, actorOf(ctx));
      return;
    }
    const { id, version, rest } = saved;
    const row = await tx.customerOutcome.findUnique({ where: { id } });
    if (row) requireKinds(ctx, [row]);
    if (rest) await deleteOutcome(tx, rest.id, { version: rest.version }, actorOf(ctx));
    if (saved.failure) await undoFailure(tx, { outcomeId: id, ...saved.failure }, actorOf(ctx));
    if (saved.before) {
      await restoreOutcomeFields(tx, id, version, saved.before, actorOf(ctx));
      await followOutcome(tx, id, { actor: ctx.actor, now });
      // 새로 만든 줄은 선정으로 닫힌 건에만 생긴다. 지운 뒤 따라가면 저장 전부터 선정이던 단계가 뒤로 간다.
    } else await deleteOutcome(tx, id, { version }, actorOf(ctx));
    app.after({ bucketKey: saved.bucketKey, outcomeIds: rest ? [id, rest.id] : [id] });
  };

  const handler = (save: (saving: Saving<Tx>) => Promise<Undo>): DutyHandler<Tx> => ({
    async save(tx, { action, found, values, actor, now }) {
      const ctx = await app.contextOf(found.line.customerKey, actor, now);
      return save({ tx, action, found, values, ctx, actor, now });
    },
    undo,
  });

  const money = (save: (saving: Saving<Tx>) => Promise<Undo>) =>
    handler(async (saving) => {
      const { tx, ctx, now } = saving;
      if (!ctx.may.saveOutcome) throw refuse(403, "FORBIDDEN", "성과를 저장할 권한이 없습니다.");
      const saved = await save(saving);
      // 단계 줄은 성과 줄의 요약이라 같은 거래에서 맞춘다.
      if (saved.on === "outcome") await followOutcome(tx, saved.id, { actor: ctx.actor, now });
      return saved;
    });

  return {
    handlers: {
      guide: handler((saving) => stageAction(saving, { action: "guide", memo: (saving.values.memo ?? "").trim() })),
      answer: handler(async (saving) => {
        const decision = saving.values.result;
        if (decision === "exclude") {
          const dismissReason = DISMISS_REASONS.find((one) => one === saving.values.reason) ?? null;
          if (!dismissReason) throw badInput("신청하지 않는 까닭은 정책 작업판에서 적어 주세요.");
          return stageAction(saving, { action: "decide", decision: "exclude", dismissReason, followUpAt: null, memo: "" });
        }
        if (decision !== "go" && decision !== "hold") throw badInput("신청하지 않는 까닭은 정책 작업판에서 적어 주세요.");
        const { date, time } = saving.values;
        const followUpAt =
          decision === "hold" && date ? (time ? pickedAt(date, time) : new Date(`${date}T09:00:00+09:00`)) : null;
        return stageAction(saving, { action: "decide", decision, dismissReason: null, followUpAt, memo: "" });
      }),
      review: money(review),
      contract: money(contract),
      received: money(received),
      invoice: money(invoice),
      paid: money(paid),
      fill: money(fill),
      owner: app.owner,
    },
    followUp: handler((saving) => {
      const { date, time, reason, memo = "" } = saving.values;
      const followUpAt = time ? pickedAt(date!, time) : new Date(`${date}T09:00:00+09:00`);
      const later = { action: "later" as const, followUpAt, memo };
      if (saving.action === "missed") return stageAction(saving, { ...later, kind: "missed", why: null });
      if (saving.action === "blocked") return stageAction(saving, { ...later, kind: "stuck", why: BLOCK_WHYS[reason as BlockReason] });
      return stageAction(saving, { ...later, kind: "delay", why: null });
    }),
  };
}
