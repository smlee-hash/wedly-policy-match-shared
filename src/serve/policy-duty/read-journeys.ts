/** 할 일의 정책 사실(NO.1092) — 읽어 둔 단계 줄에 돌아보기와 잇지 않은 신청 기록을 붙인다. */
import { byCustomerKey, keysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow } from "../policy-deadline/owner-name";
import type { PartReader } from "./load-context";
import type { SavedOutcome, outcomeRows } from "./read-money";

interface ReviewRecord {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  attempt: number;
}

export interface JourneyReadDb {
  consultingPolicyReview: {
    findMany(args: {
      where: { customerKey: { in: string[] } };
      select: { customerKey: true; ownerName: true; bucketKey: true; attempt: true };
    }): PromiseLike<ReviewRecord[]>;
  };
}

const squash = (name: string): string => name.replace(/\s/g, "");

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

export function journeyReader(db: JourneyReadDb, outcomes: ReturnType<typeof outcomeRows>): PartReader<"journeys"> {
  return async (ctx) => {
    const keys = [...new Set(ctx.companies.flatMap((company) => keysOf(company.row)))];
    const [saved, reviews] = await Promise.all([
      outcomes(ctx),
      keys.length === 0
        ? []
        : db.consultingPolicyReview.findMany({
            where: { customerKey: { in: keys } },
            select: { customerKey: true, ownerName: true, bucketKey: true, attempt: true },
          }),
    ]);
    const reviewsBy = byCustomerKey(reviews);
    return new Map(
      ctx.companies.map((company) => {
        const reviewed = keysOf(company.row)
          .flatMap((key) => reviewsBy.get(key) ?? [])
          .filter((review) => isOwnRow(review, company.row));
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
            followUpOn: row.followUpAt && kstDateKey(row.followUpAt),
            firstSeenOn: kstDateKey(row.firstSeenAt),
            closedOn: row.closedAt && kstDateKey(row.closedAt),
            linkHint: linkHintOf(row.bucketKey, row.attempt, title, saved.get(company.key)!),
          };
        });
        return [company.key, facts];
      }),
    );
  };
}
