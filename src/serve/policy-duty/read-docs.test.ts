// 신청하기로 한 정책의 남은 서류 — 「오늘 안내」의 서류 목록과 같은 셈인지, 고객에게 부탁할 것만 담는지.
import { expect, it, vi } from "vitest";

import type { GuideMatch } from "../policy-deadline/guide-day";
import type { BriefAnnouncementRow, DeadlineBucket, ReadSource, StoredDocMark } from "../policy-deadline/types";
import { CLOCK, isDayOff, TODAY } from "./every-state.fixture";
import type { DutyCompany, LoadContext } from "./load-context";
import { policyDocReader } from "./read-docs";

const bucket = (bucketKey: string, applyEnd = "2027-02-26"): DeadlineBucket => ({
  bucketKey,
  repAnnouncementId: `a-${bucketKey}`,
  announcementIds: [`a-${bucketKey}`],
  title: "",
  agency: "",
  category: "정책자금",
  url: "",
  applyEnd: new Date(`${applyEnd}T05:00:00Z`),
});

const notice = (id: string): BriefAnnouncementRow => ({
  id,
  summary: "",
  targetText: "",
  applyPeriodText: "",
  amountText: "",
  attachments: [],
  raw: {},
  // 사업계획서는 우리가 쓰는 서류다.
  structure: { documents: id === "a-none" ? [] : ["근로계약서 사본", "통장 사본", "사업계획서"] },
  structureStatus: "done",
});

const GO: GuideMatch["stage"] = { stage: "decided", decision: "go" };
const HOLD: GuideMatch["stage"] = { stage: "decided", decision: "hold" };

function company(key: string, matches: [DeadlineBucket, Partial<GuideMatch>][]): DutyCompany {
  return {
    key,
    row: { customerKey: key, companyName: "가나상사" },
    loaded: {
      company: { matches: matches.map(([own, over]) => ({ bucket: own, stage: GO, inProgress: false, dismissed: false, ...over })) },
      buckets: new Map(matches.map(([own]) => [own.bucketKey, own])),
    },
  } as unknown as DutyCompany;
}

const mark = (customerKey: string, bucketKey: string, docKey: string): StoredDocMark => ({
  customerKey,
  ownerName: "",
  bucketKey,
  docKey,
  state: "ready",
  updatedBy: "김담당",
  updatedAt: CLOCK.now,
});

async function read(companies: DutyCompany[], marks: StoredDocMark[] = []) {
  const announcements = vi.fn(async (ids: string[]) => ids.map(notice));
  const source = { announcements, companyFiles: async () => new Map(), docMarks: async () => marks } as unknown as ReadSource;
  const ctx: LoadContext = { companies, now: CLOCK.now, today: TODAY, isDayOff };
  return { found: await policyDocReader(source)(ctx), announcements };
}

it("고객에게 받을 서류만, 받은 것은 받았다고 담는다", async () => {
  const { found } = await read([company("c1", [[bucket("b1"), {}]])], [mark("c1", "b1", "labor")]);
  const [fact] = found.get("c1")!;
  expect(fact!.docs).toEqual([
    { name: expect.stringContaining("근로계약서"), got: true },
    { name: expect.stringContaining("통장"), got: false },
  ]);
});

it("신청하기로 한 접수 중인 정책만 읽는다", async () => {
  const { found, announcements } = await read([
    company("c1", [
      [bucket("b1"), {}],
      [bucket("held"), { stage: HOLD }],
      [bucket("shown"), { stage: null, inProgress: true }],
      [bucket("out"), { dismissed: true }],
      [bucket("over", "2026-12-22"), {}],
    ]),
    company("c2", []),
  ]);
  expect(found.get("c1")!.map((fact) => fact.bucketKey)).toEqual(["b1"]);
  expect(found.get("c2")).toEqual([]);
  expect(announcements.mock.calls).toEqual([[["a-b1"]]]);
});

it("읽을 정책이 없으면 표를 열지 않는다", async () => {
  const { found, announcements } = await read([company("c1", [[bucket("b1"), { stage: HOLD }]])]);
  expect(found).toEqual(new Map([["c1", []]]));
  expect(announcements).not.toHaveBeenCalled();
});

it("업체마다 자기 정책의 서류를 받는다", async () => {
  const { found } = await read([company("c1", [[bucket("b1"), {}]]), company("c2", [[bucket("b1"), {}]])], [mark("c2", "b1", "labor")]);
  expect([...found].map(([key, facts]) => [key, facts[0]!.docs.map((doc) => doc.got)])).toEqual([
    ["c1", [false, false]],
    ["c2", [true, false]],
  ]);
});
