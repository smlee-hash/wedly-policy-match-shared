/** 고객 × 정책 한 건을 저장하기 직전의 모습으로 읽는다(NO.1092). 이 고객의 줄이 아니면 없는 것으로 본다. */
import type { OutcomeStoredRow } from "../customer-outcome/store";
import { keysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import { refuse, type CaseBucket, type JourneyCase, type JourneyCaseRow, type JourneyCustomer, type ReviewRow } from "./action-types";

type OfCustomer = { customerKey: { in: string[] }; bucketKey: string };

export interface CaseReadDb {
  consultingPolicyJourney: { findMany(args: { where: OfCustomer }): PromiseLike<JourneyCaseRow[]> };
  policyDeadlineBucket: {
    findUnique(args: {
      where: { bucketKey: string };
      select: { bucketKey: true; title: true; agency: true; category: true; applyEnd: true };
    }): PromiseLike<CaseBucket | null>;
  };
  customerOutcome: { findMany(args: { where: OfCustomer; orderBy: { createdAt: "asc" } }): PromiseLike<OutcomeStoredRow[]> };
  consultingPolicyReview: { findMany(args: { where: OfCustomer }): PromiseLike<ReviewRow[]> };
}

export async function loadCase(db: CaseReadDb, customer: JourneyCustomer, bucketKey: string, now: Date): Promise<JourneyCase> {
  const keys = keysOf(customer);
  const where = { customerKey: { in: keys }, bucketKey };
  const [rows, bucket, outcomes, reviews] = await Promise.all([
    db.consultingPolicyJourney.findMany({ where }),
    db.policyDeadlineBucket.findUnique({ where: { bucketKey }, select: { bucketKey: true, title: true, agency: true, category: true, applyEnd: true } }),
    db.customerOutcome.findMany({ where, orderBy: { createdAt: "asc" } }),
    db.consultingPolicyReview.findMany({ where }),
  ]);
  // 옛 열쇠로 적힌 줄이 함께 나오면 본 열쇠로 적힌 줄을 쓴다.
  const own = <Row extends { customerKey: string; ownerName: string }>(list: readonly Row[]): Row | null =>
    list.filter((row) => isOwnRow(row, customer)).sort((a, b) => keys.indexOf(a.customerKey) - keys.indexOf(b.customerKey))[0] ?? null;

  const row = own(rows);
  const attempt = row?.attempt ?? 1;
  const review = own(reviews.filter((one) => one.attempt === attempt));
  return {
    row,
    journey: row ?? newJourney(customer, bucket, now),
    state: row && { ...row, reviewed: review !== null },
    bucket,
    outcomes: outcomes.filter((one) => isOwnRow({ customerKey: one.customerKey, ownerName: journeyOwnerName(one.customerKey, one.companyName) }, customer)),
    review,
  };
}

function newJourney({ customerKey, companyName }: JourneyCustomer, bucket: CaseBucket | null, now: Date) {
  if (bucket === null) throw refuse(404, "NOT_FOUND", "정책을 찾을 수 없습니다.");
  const { bucketKey, title, agency, applyEnd } = bucket;
  return {
    customerKey,
    ownerName: journeyOwnerName(customerKey, companyName),
    bucketKey,
    title,
    agency,
    applyEnd: applyEnd && kstDateKey(applyEnd),
    firstSeenAt: now,
  };
}
