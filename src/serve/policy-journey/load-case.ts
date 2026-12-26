/** 고객 × 정책 한 건을 저장하기 직전의 모습으로 읽는다(NO.1092). 이 고객의 줄이 아니면 없는 것으로 본다. */
import type { OutcomeKind } from "../../customer-outcome/judgment";
import { kindOf } from "../../customer-outcome/kind-of";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import { keysOf, ownKeysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import { refuse, type CaseBucket, type JourneyCase, type JourneyCaseRow, type JourneyCustomer, type ReviewRow } from "./action-types";
import { isProductKey } from "./codes";
import { loadProducts, type ProductReadDb } from "./product";

type OfCustomer = { customerKey: { in: string[] }; bucketKey: string };

export interface BucketReadDb extends ProductReadDb {
  policyDeadlineBucket: {
    findUnique(args: {
      where: { bucketKey: string };
      select: { bucketKey: true; title: true; agency: true; category: true; applyEnd: true };
    }): PromiseLike<CaseBucket | null>;
  };
}

export interface CaseReadDb extends BucketReadDb {
  consultingPolicyJourney: { findMany(args: { where: OfCustomer }): PromiseLike<JourneyCaseRow[]> };
  customerOutcome: { findMany(args: { where: OfCustomer; orderBy: { createdAt: "asc" } }): PromiseLike<OutcomeStoredRow[]> };
  consultingPolicyReview: { findMany(args: { where: OfCustomer }): PromiseLike<ReviewRow[]> };
}

/** 정책 하나의 이름 · 마감 · 종류. 목록에서 지워진 공고와 상품 표에 없는 상품이면 null. */
export async function loadBucket(db: BucketReadDb, customer: JourneyCustomer, bucketKey: string, now: Date): Promise<CaseBucket | null> {
  // 전화번호 열쇠의 판정은 번호를 같이 쓰는 다른 업체의 것일 수 있다.
  if (isProductKey(bucketKey)) return (await loadProducts(db, ownKeysOf(customer), [bucketKey], now)).get(bucketKey) ?? null;
  return db.policyDeadlineBucket.findUnique({ where: { bucketKey }, select: { bucketKey: true, title: true, agency: true, category: true, applyEnd: true } });
}

/** 이 정책으로 적을 성과의 종류. 분야만으로 정해지지 않으면 사람이 고른 `chosen`. */
export const outcomeKindOf = (bucket: CaseBucket | null, chosen: OutcomeKind | null): OutcomeKind | null =>
  bucket?.kind ?? kindOf(bucket?.category ?? "", chosen);

export async function loadCase(db: CaseReadDb, customer: JourneyCustomer, bucketKey: string, now: Date): Promise<JourneyCase> {
  const keys = keysOf(customer);
  const where = { customerKey: { in: keys }, bucketKey };
  const [rows, bucket, outcomes, reviews] = await Promise.all([
    db.consultingPolicyJourney.findMany({ where }),
    loadBucket(db, customer, bucketKey, now),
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
