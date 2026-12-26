import { describe, expect, it, vi } from "vitest";
import { closedBucketKeys } from "./open-notices";

const NOW = new Date("2026-03-02T01:00:00Z");
const bucket = (bucketKey: string, ...ids: string[]) => ({ bucketKey, repAnnouncementId: ids[0] ?? "", announcementIds: ids });
const reading = (open: string[]) => ({ openNoticeIds: vi.fn(async (ids: string[]) => ids.filter((id) => open.includes(id))) });

describe("closedBucketKeys", () => {
  it("공고가 모두 닫힌 묶음만 돌려준다 — 대표 공고만 닫혔으면 아직 접수 중이다", async () => {
    const read = reading(["a3"]);
    const found = await closedBucketKeys([bucket("gone", "a1"), bucket("half", "a2", "a3")], read, NOW);
    expect([...found]).toEqual(["gone"]);
    expect(read.openNoticeIds).toHaveBeenCalledExactlyOnceWith(["a1", "a2", "a3"], NOW);
  });

  it("공고 목록에 대표 공고가 빠져 있어도 함께 본다", async () => {
    const found = await closedBucketKeys([{ bucketKey: "A", repAnnouncementId: "a1", announcementIds: ["a2"] }], reading(["a1"]), NOW);
    expect([...found]).toEqual([]);
  });

  it("공고가 없는 상품과 공고 번호가 없는 묶음은 닫힌 것으로 치지 않는다", async () => {
    const read = reading([]);
    const found = await closedBucketKeys([bucket("canon:fund", "a1"), bucket("empty"), bucket("gone", "a2")], read, NOW);
    expect([...found]).toEqual(["gone"]);
    expect(read.openNoticeIds).toHaveBeenCalledExactlyOnceWith(["a2"], NOW);
  });

  it("읽지 못하면 그대로 던지고, 읽는 자리가 없는 앱이면 아무것도 닫힌 것으로 치지 않는다", async () => {
    const broken = { openNoticeIds: async () => Promise.reject(new Error("db")) };
    await expect(closedBucketKeys([bucket("A", "a1")], broken, NOW)).rejects.toThrow("db");
    expect((await closedBucketKeys([bucket("A", "a1")], {}, NOW)).size).toBe(0);
  });
});
