// 미리 받아 둔 공통 서류를 정책 서류에서도 받은 것으로 읽는가(NO.1092) — 같은 종이를 두 번 부탁하지 않는다.
import { describe, expect, it, vi } from "vitest";
import type { DocKey, RequiredDoc } from "../../engine/required-docs";
import { companyDocsOf, type DocsTarget } from "./company-docs";
import type { ReadSource, StoredDocMark } from "./types";

const NOW = new Date("2026-12-30T01:00:00Z");
const A = { customerKey: "b:1234567891", companyName: "가나상사" };
const B = { customerKey: "b:2234567892", companyName: "다라상사" };
const isDayOff = (): boolean => false;

const doc = (label: string, ...keys: DocKey[]): RequiredDoc => ({ label, keys, by: "customer", when: "" });
const target = (company: typeof A, bucketKey: string, docs: RequiredDoc[]): DocsTarget => ({ company, bucketKey, applyEnd: null, required: { docs, from: "announcement" } });
const stored = (bucketKey: string, docKey: string, state: StoredDocMark["state"]): StoredDocMark => ({
  customerKey: A.customerKey,
  ownerName: "",
  bucketKey,
  docKey,
  state,
  updatedBy: "김컨설",
  updatedAt: NOW,
});

const PAPERS = [doc("사업자등록증", "bizReg"), doc("국세 완납증명서", "taxNat")];

async function read(over: { targets?: DocsTarget[]; common?: Record<string, Record<string, string>>; marks?: StoredDocMark[] }) {
  const commonMarks = vi.fn(async () => new Map(Object.entries(over.common ?? {}).map(([key, got]) => [key, new Map(Object.entries(got))])));
  const src: Partial<ReadSource> = { docMarks: async () => over.marks ?? [], commonMarks };
  const found = await companyDocsOf(over.targets ?? [target(A, "p1", PAPERS)], src as ReadSource, NOW, isDayOff);
  return { found, commonMarks, marks: found.map(({ items }) => Object.fromEntries(items.map((item) => [item.docKey, item.mark]))) };
}

describe("공통 서류 이어 쓰기", () => {
  it("한 번 받은 공통 서류는 그 고객의 모든 정책에서 받은 것이고, 다른 고객에게는 넘어가지 않는다", async () => {
    const targets = [target(A, "p1", PAPERS), target(A, "p2", PAPERS), target(B, "p1", PAPERS)];
    const { found, marks, commonMarks } = await read({ targets, common: { [A.customerKey]: { bizReg: "2026-12-29" } } });
    expect(marks).toEqual([
      { bizReg: "ready", taxNat: null },
      { bizReg: "ready", taxNat: null },
      { bizReg: null, taxNat: null },
    ]);
    expect(found.map(({ ready }) => ready.left)).toEqual([1, 1, 2]);
    expect(commonMarks.mock.calls).toEqual([[[A, B]]]);
  });

  it("낼 수 있는 기간이 지난 증명서는 그 정책에서 다시 받고, 기한이 없는 서류는 그대로 받은 것이다", async () => {
    const on = async (gotOn: string) => (await read({ common: { [A.customerKey]: { taxNat: gotOn, bizReg: gotOn } } })).marks;
    expect(await on("2026-11-30")).toEqual([{ bizReg: "ready", taxNat: "ready" }]);
    expect(await on("2026-11-29")).toEqual([{ bizReg: "ready", taxNat: null }]);
  });

  it("「부탁함」은 받은 것으로 바뀌고, 「필요 없음」으로 정한 것은 그대로 둔다", async () => {
    const marks = [stored("p1", "bizReg", "asked"), stored("p1", "taxNat", "skip")];
    const common = { [A.customerKey]: { bizReg: "2026-12-29", taxNat: "2026-12-29" } };
    expect((await read({ marks, common })).marks).toEqual([{ bizReg: "ready", taxNat: "skip" }]);
  });

  it("여러 서류를 한 줄에 묶은 것은 하나를 받았다고 끝난 것으로 보지 않는다", async () => {
    const targets = [target(A, "p1", [doc("국세·지방세 완납증명서", "taxNat", "taxLocal")])];
    const { found } = await read({ targets, common: { [A.customerKey]: { taxNat: "2026-12-29" } } });
    expect(found[0]!.items.map(({ mark, done }) => ({ mark, done }))).toEqual([{ mark: null, done: false }]);
  });

  it("표시를 꽂지 않은 앱은 정책마다 적은 표시만 읽는다", async () => {
    const src: Partial<ReadSource> = { docMarks: async () => [stored("p1", "taxNat", "ready")] };
    const [found] = await companyDocsOf([target(A, "p1", PAPERS)], src as ReadSource, NOW, isDayOff);
    expect(found!.items.map(({ mark }) => mark)).toEqual([null, "ready"]);
  });
});
