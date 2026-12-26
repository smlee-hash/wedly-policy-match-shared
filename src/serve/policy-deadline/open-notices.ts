/**
 * 접수 중인 공고가 하나도 남지 않은 정책 묶음 찾기 — 묶음 표는 전체 대조 때만 정리돼, 그사이 닫힌 공고의 묶음이 남아 있을 수 있다.
 * 새로 고를 정책에서만 뺀다. 이미 안내했거나 진행 중인 건은 부르는 쪽이 그대로 둔다.
 */
import type { DeadlineBucket, ReadSource } from "./types";

type NoticeBucket = Pick<DeadlineBucket, "bucketKey" | "repAnnouncementId" | "announcementIds">;

/** 공고 없이 상시로 받는 상품의 열쇠 머리말. */
const PRODUCT_KEY = "canon:";

const noticeIdsOf = ({ bucketKey, repAnnouncementId, announcementIds }: NoticeBucket): string[] =>
  bucketKey.startsWith(PRODUCT_KEY) ? [] : [repAnnouncementId, ...announcementIds].filter(Boolean);

/** 공고가 모두 닫힌 묶음의 열쇠. 공고가 없는 상품은 닫힌 것으로 치지 않고, 공고 상태를 읽지 못하면 던진다. */
export async function closedBucketKeys(
  buckets: readonly NoticeBucket[],
  read: Pick<ReadSource, "openNoticeIds">,
  now: Date,
): Promise<ReadonlySet<string>> {
  if (!read.openNoticeIds) return new Set();
  const noticed = buckets.map((bucket) => ({ key: bucket.bucketKey, ids: noticeIdsOf(bucket) })).filter(({ ids }) => ids.length > 0);
  const open = new Set(await read.openNoticeIds([...new Set(noticed.flatMap(({ ids }) => ids))], now));
  return new Set(noticed.filter(({ ids }) => !ids.some((id) => open.has(id))).map(({ key }) => key));
}
