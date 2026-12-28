/** 고객이 글을 쓴 카카오톡 날(2026-12-28 대표 결정) — 우리 글만 있는 날은 고객과 주고받은 날이 아니다. */
import { isValidDate } from "../../customer-outcome/judgment";

/** 앱의 PrismaClient 를 그대로 넘긴다. */
export interface TalksDb {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<T>;
}

/** 카카오톡 하루치의 원천 번호 — ERP `linktalkSourceId` 의 `방:YYYY-MM-DD`. */
const DAY_ID = /:\d{4}-\d{2}-\d{2}$/;

/** 하루치 가운데 고객이 글을 쓴 것. 누구 글인지 정해지지 않은 상대 글은 고객 글이다. */
export async function customerTalks(db: TalksDb, sourceIds: readonly string[]): Promise<ReadonlySet<string>> {
  const asked = [...new Set(sourceIds)].filter((id) => DAY_ID.test(id) && isValidDate(id.slice(-10)));
  if (asked.length === 0) return new Set();
  // sentAt 은 UTC 라 한국 하루는 전날 15시부터다.
  const rows = await db.$queryRaw<{ sourceId: string }[]>`
    SELECT t."sourceId" FROM unnest(${asked}::text[]) AS t("sourceId")
     WHERE EXISTS (
       SELECT 1 FROM "LinktalkMessage" m
         LEFT JOIN "LinktalkSender" s ON s."threadId" = m."threadId" AND s."senderName" = m."senderName"
        WHERE m."threadId" = left(t."sourceId", -11)
          AND m."sentAt" >= right(t."sourceId", 10)::date - interval '9 hours'
          AND m."sentAt" < right(t."sourceId", 10)::date + interval '15 hours'
          AND m."direction" <> 'out' AND COALESCE(s."role", '') NOT IN ('consultant', 'office'))`;
  return new Set(rows.map((row) => row.sourceId));
}
