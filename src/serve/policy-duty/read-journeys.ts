/** 할 일의 정책 사실(NO.1092) — 읽어 둔 단계 줄에 돌아보기와 잇지 않은 신청 기록을 붙인다. */
import { promisedDayOf } from "../policy-deadline/daily-plan";
import { planPolicyOf } from "../policy-deadline/guide-day";
import { byCustomerKey, keysOf } from "../policy-deadline/guide-load";
import type { GuideStageRow } from "../policy-deadline/guide-types";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow } from "../policy-deadline/owner-name";
import { movesOf, type LoggedEvent } from "../policy-journey/event-log";
import { squash, stuckText } from "../policy-journey/read";
import { openPlaceOf } from "../policy-journey/rules";
import type { JourneyFact } from "./facts";
import type { PartReader } from "./load-context";
import type { SavedOutcome, outcomeRows } from "./read-money";

interface ReviewRecord {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  attempt: number;
}

type LaterEvent = LoggedEvent & { memo: string };

export interface JourneyReadDb {
  consultingPolicyJourneyEvent: {
    findMany(args: {
      where: { customerKey: { in: string[] }; bucketKey: { in: string[] }; journeyId: { in: string[] } };
      select: { [K in keyof LaterEvent]: true };
    }): PromiseLike<LaterEvent[]>;
  };
  consultingPolicyReview: {
    findMany(args: {
      where: { customerKey: { in: string[] } };
      select: { customerKey: true; ownerName: true; bucketKey: true; attempt: true };
    }): PromiseLike<ReviewRecord[]>;
  };
}

/** 이번 도전에 이어진 기록이 없을 때만, 아직 잇지 않은 같은 이름의 기록을 고른다. 비슷한 이름은 짐작하지 않는다. */
function linkHintOf(bucketKey: string, attempt: number, title: string, saved: readonly SavedOutcome[]): string | null {
  if (saved.some((o) => o.bucketKey === bucketKey && o.bucketAttempt === attempt)) return null;
  const wanted = squash(title);
  if (wanted === "") return null;
  const [latest] = saved
    .filter((o) => o.bucketKey === null && squash(o.policyName) === wanted)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  return latest?.id ?? null;
}

/** 따로 정한 날이 없는 답 대기 줄은 고객과 잡은 날에 답을 받는다. 그 뒤에 안내했거나 답을 들었으면 지난 약속이다. */
function followUpOnOf(row: GuideStageRow, promised: string | null): string | null {
  if (row.followUpAt) return kstDateKey(row.followUpAt);
  const place = openPlaceOf(row);
  if (promised === null || (place !== "guided" && place !== "hold")) return null;
  const spokenAt = row.decidedAt ?? row.guidedAt;
  return spokenAt && kstDateKey(spokenAt) > promised ? null : promised;
}

/** 다시 볼 날을 정한 줄의 기록만, 줄마다 모아 읽는다. */
async function laterEvents(db: JourneyReadDb, rows: readonly GuideStageRow[]): Promise<Map<string, LaterEvent[]>> {
  const waiting = rows.filter((row) => row.followUpAt !== null);
  if (waiting.length === 0) return new Map();
  const inOnly = (values: string[]) => ({ in: [...new Set(values)] });
  const events = await db.consultingPolicyJourneyEvent.findMany({
    // 줄 번호에는 색인이 없어 고객과 정책으로 먼저 좁힌다.
    where: {
      customerKey: inOnly(waiting.map((row) => row.customerKey)),
      bucketKey: inOnly(waiting.map((row) => row.bucketKey)),
      journeyId: inOnly(waiting.map((row) => row.id)),
    },
    select: {
      id: true,
      journeyId: true,
      bucketKey: true,
      attempt: true,
      at: true,
      seq: true,
      action: true,
      fromStage: true,
      toStage: true,
      decision: true,
      before: true,
      via: true,
      byUserId: true,
      byName: true,
      refKind: true,
      refId: true,
      memo: true,
    },
  });
  const grouped = new Map<string, LaterEvent[]>();
  for (const event of events) {
    const own = grouped.get(event.journeyId);
    if (own) own.push(event);
    else grouped.set(event.journeyId, [event]);
  }
  return grouped;
}

/** 다시 볼 날이 왜 생겼나 — 마지막 이동이 「전화를 안 받음」이나 「막힘」일 때만 안다. 덧붙인 메모는 싣지 않는다. */
function waitOf(events: readonly LaterEvent[]): JourneyFact["wait"] {
  const last = movesOf(events).at(-1);
  if (last?.action !== "missed" && last?.action !== "stuck") return null;
  return { kind: last.action, on: kstDateKey(last.at), why: last.action === "stuck" ? stuckText(last.memo, false).why : "" };
}

export function journeyReader(db: JourneyReadDb, outcomes: ReturnType<typeof outcomeRows>): PartReader<"journeys"> {
  return async (ctx) => {
    const keys = [...new Set(ctx.companies.flatMap((company) => keysOf(company.row)))];
    const [saved, reviews, later] = await Promise.all([
      outcomes(ctx),
      keys.length === 0
        ? []
        : db.consultingPolicyReview.findMany({
            where: { customerKey: { in: keys } },
            select: { customerKey: true, ownerName: true, bucketKey: true, attempt: true },
          }),
      laterEvents(db, ctx.companies.flatMap((company) => [...company.loaded.stages.values()])),
    ]);
    const reviewsBy = byCustomerKey(reviews);
    return new Map(
      ctx.companies.map((company) => {
        const reviewed = keysOf(company.row)
          .flatMap((key) => reviewsBy.get(key) ?? [])
          .filter((review) => isOwnRow(review, company.row));
        const { stateRow, company: judged } = company.loaded;
        const promised = promisedDayOf((stateRow.stored ?? stateRow.state).nextContact, judged.matches.map(planPolicyOf));
        const facts = [...company.loaded.stages.values()].map((row) => {
          const bucket = company.loaded.buckets.get(row.bucketKey);
          const title = bucket ? bucket.title : row.title;
          return {
            id: row.id,
            bucketKey: row.bucketKey,
            title,
            attempt: row.attempt,
            version: row.version,
            stage: row.stage,
            decision: row.decision,
            result: row.result,
            guidedAt: row.guidedAt,
            decidedAt: row.decidedAt,
            retriedAt: row.retriedAt,
            appliedAt: row.appliedAt,
            reviewed: reviewed.some((r) => r.bucketKey === row.bucketKey && r.attempt === row.attempt),
            applyEnd: bucket ? bucket.applyEnd && kstDateKey(bucket.applyEnd) : row.applyEnd,
            gone: row.goneAt !== null,
            guideDue:
              row.dutySince && row.dueAt
                ? { on: kstDateKey(row.dueAt), at: row.urgentSince ? row.dueAt.toISOString() : null }
                : null,
            followUpOn: followUpOnOf(row, promised),
            firstSeenOn: kstDateKey(row.firstSeenAt),
            closedOn: row.closedAt && kstDateKey(row.closedAt),
            linkHint: linkHintOf(row.bucketKey, row.attempt, title, saved.get(company.key)!),
            wait: waitOf(later.get(row.id) ?? []),
          };
        });
        return [company.key, facts];
      }),
    );
  };
}
