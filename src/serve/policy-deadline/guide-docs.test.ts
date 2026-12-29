// 「오늘 안내할 고객사」 서류 준비(NO.1061) — 메모리 가짜 자리로 서류 보기·표시 저장·아침 목록·「처리함」·읽기 통로.
import { describe, expect, it, vi } from "vitest";
import { NEW_FIELDS } from "../policy-journey/fields";
import { todoDocKey, type StoredActionPlan } from "../../engine/action-plan";
import type { HeldFile } from "../../engine/required-docs";
import { deadlineReadSource, type DeadlineDb, type DeadlineDocsDb } from "./db";
import { mergeDocMarks } from "./docs-status";
import { buildGuideDays } from "./guide-build";
import { EMPTY_GUIDE_STATE, type GuideState } from "./guide-day";
import {
  GUIDE_DOCS_BAD_BODY_MESSAGE,
  GUIDE_DOCS_CHANGED_MESSAGE,
  isGuideDocsBody,
  moveHeldDocMarks,
  readGuideDocs,
  readGuideDocsBody,
  saveGuideDocs,
  type HeldDocsDb,
} from "./guide-docs";
import { handleGuideGet } from "./guide-handler";
import { readGuideOwners, readGuideRound, readGuideToday } from "./guide-read";
import type { GuideCompanyRow, GuideDayRow, GuideDayStore, GuideDocsSaveDeps, GuideSource, GuideStageRow } from "./guide-types";
import { NOT_ASSIGNED_MESSAGE, type ProgressActor } from "./progress";
import type { BriefAnnouncementRow, DeadlineBucket, ReadMatch, ReadSource, StoredDismissal, StoredDocMark, StoredProgress } from "./types";

/** KST 그날 오전 10시. */
const at = (dateKey: string): Date => new Date(`${dateKey}T01:00:00Z`);
const TODAY = "2026-03-02"; // 월요일
const NOW = at(TODAY);
const isDayOff = (dateKey: string): boolean => [0, 6].includes(new Date(`${dateKey}T00:00:00Z`).getUTCDay());
const CONSULTANT: ProgressActor = { id: "u1", name: "김컨설", email: "kim@example.com", role: "SALES_REP" };
const OTHER: ProgressActor = { id: "u9", name: "박컨설", email: "park@example.com", role: "SALES_REP" };
const ALL = { kind: "all" } as const;
const A = "b:1234567891";
const B = "b:2234567892";
const DOC_KEYS = ["bizReg", "labor", "bank"];

type Company = GuideCompanyRow & { readers: string[] };

const company = (customerKey: string, companyName: string, over: Partial<Company> = {}): Company => ({
  customerKey,
  aliases: [],
  companyName,
  owner: "김담당",
  region: "서울",
  industry: "제조",
  ownerHasAccount: true,
  readers: ["u1"],
  ...over,
});

/** 서류 마감은 공고 마감 7일 전 — soon 은 03-04 가 서류 마감이라 02-27 부터 챙긴다. 적지 않은 열쇠는 soon 과 같다. */
const APPLY_END: Record<string, string | null> = { late: "2026-03-13", ok: "2026-05-07", open: null, past: "2026-02-27" };
const bucket = (bucketKey: string): DeadlineBucket => {
  const applyEnd = bucketKey in APPLY_END ? APPLY_END[bucketKey] : "2026-03-18";
  return {
    bucketKey,
    repAnnouncementId: `a-${bucketKey}`,
    announcementIds: [`a-${bucketKey}`],
    title: `공고 ${bucketKey}`,
    agency: "중진공",
    category: "정책자금",
    url: "https://example.com",
    applyEnd: applyEnd === null ? null : new Date(`${applyEnd}T05:00:00Z`),
    amountText: "",
  };
};
const notice = (id: string): BriefAnnouncementRow => ({
  id,
  summary: "",
  targetText: "",
  applyPeriodText: "",
  amountText: "",
  attachments: [],
  raw: {},
  structure: { documents: ["사업자등록증", "근로계약서 사본", "통장 사본"] },
  structureStatus: "done",
});
const match = (customerKey: string, bucketKey: string): ReadMatch => ({
  customerKey,
  bucketKey,
  repAnnouncementId: `a-${bucketKey}`,
  verdict: "fit",
  fitLabels: [],
  toCheck: [],
  gaps: [],
  tier: "high",
  amountMaxWon: null,
});
const stageRow = (customerKey: string, bucketKey: string, over: Partial<GuideStageRow> = {}): GuideStageRow => ({
  id: `${customerKey}/${bucketKey}`,
  customerKey,
  ownerName: "",
  bucketKey,
  ...NEW_FIELDS,
  applyEnd: null,
  firstSeenAt: NOW,
  goneAt: null,
  title: `공고 ${bucketKey}`,
  stage: "decided",
  decision: "go",
  version: 1,
  ...over,
});
const started = (customerKey: string, bucketKey: string): StoredProgress => ({
  customerKey,
  bucketKey,
  trackId: "t",
  byUserId: "u1",
  byName: "김컨설",
  via: "web",
  createdAt: NOW,
});
const allReady = (customerKey: string, bucketKey: string): StoredDocMark[] =>
  DOC_KEYS.map((docKey) => ({ customerKey, ownerName: "", bucketKey, docKey, state: "ready", updatedBy: "김컨설", updatedAt: NOW }));
const sheet = (owner: string, over: Partial<GuideDayRow> = {}): GuideDayRow => ({
  owner,
  dateKey: TODAY,
  roundStartedOn: "2026-02-23",
  rows: [],
  later: [],
  empty: [],
  endsOn: "2026-03-20",
  ...over,
});
const docsRow = (key: string, bucketKey: string): GuideDayRow["rows"][number] => ({ key, reason: "docs", bucketKeys: [bucketKey] });

interface World {
  companies: Company[];
  matches: ReadMatch[];
  progress: StoredProgress[];
  dismissals: StoredDismissal[];
  stages: GuideStageRow[];
  marks: StoredDocMark[];
  states: Map<string, Partial<GuideState>>;
  days: GuideDayRow[];
  plan: StoredActionPlan | "hidden" | null;
}

function fake(over: Partial<World> = {}) {
  const w: World = {
    companies: [company(A, "가나상사")],
    matches: [match(A, "soon")],
    progress: [],
    dismissals: [],
    stages: [stageRow(A, "soon")],
    marks: [],
    states: new Map(),
    days: [],
    plan: null,
    ...over,
  };
  type Filter = { customerKeys: string[] | null; bucketKeys?: string[] };
  const picked = <T extends { customerKey: string; bucketKey: string }>(rows: T[], f: Filter): T[] =>
    rows.filter(
      (r) => (f.customerKeys === null || f.customerKeys.includes(r.customerKey)) && (!f.bucketKeys || f.bucketKeys.includes(r.bucketKey)),
    );
  const read = {
    companies: async () => [],
    buckets: async (keys?: string[]) => [...new Set(w.matches.map((m) => m.bucketKey))].filter((key) => !keys || keys.includes(key)).map(bucket),
    matchCounts: async () => [],
    matches: async (f: Filter) => picked(w.matches, f),
    matchKeys: async (f: Filter) => picked(w.matches, f),
    progress: async (f: Filter) => picked(w.progress, f),
    dismissals: async (f: Filter) => picked(w.dismissals, f),
    announcements: vi.fn(async (ids: string[]) => ids.map(notice)),
    companyFiles: async () => new Map<string, HeldFile[]>(),
    docMarks: async (companies: readonly { customerKey: string; companyName: string }[], bucketKeys?: string[]) =>
      mergeDocMarks(
        companies.map((c) => ({ ...c, aliases: w.companies.find((row) => row.customerKey === c.customerKey)?.aliases ?? [] })),
        w.marks.filter((r) => !bucketKeys || bucketKeys.includes(r.bucketKey)),
      ),
    actionPlan: async () => w.plan,
    lastRun: async () => null,
  } satisfies ReadSource;
  const src = {
    read,
    companies: async (f: { readerId?: string; customerKeys?: string[] }) =>
      w.companies
        .filter((c) => !f.readerId || c.readers.includes(f.readerId))
        .filter((c) => !f.customerKeys || f.customerKeys.includes(c.customerKey))
        .map(({ customerKey, aliases, companyName, owner, ownerHasAccount, region, industry }): GuideCompanyRow => ({ customerKey, aliases, companyName, owner, ownerHasAccount, region, industry })),
    states: async (companies: readonly Pick<GuideCompanyRow, "customerKey">[]) =>
      companies.map(({ customerKey }) => ({ customerKey, state: { ...EMPTY_GUIDE_STATE, ...w.states.get(customerKey) }, version: 0, staleKeys: [] })),
    stages: async (keys: string[]) => w.stages.filter((s) => keys.includes(s.customerKey)),
    days: async (dateKey: string) => w.days.filter((d) => d.dateKey === dateKey),
    lastRounds: async (before: string) =>
      w.days.filter((d) => d.dateKey < before).map(({ owner, roundStartedOn }) => ({ owner, roundStartedOn })),
  } satisfies GuideSource;
  const store = {
    saveDays: vi.fn(async (_dateKey: string, days: readonly GuideDayRow[]) => {
      w.days.push(...days);
    }),
  } satisfies GuideDayStore;
  const save = {
    src,
    isDayOff,
    readCompany: async (key: string) => {
      const c = w.companies.find((row) => row.customerKey === key);
      return c ? { customerKey: c.customerKey, aliases: [c.customerKey, ...c.aliases], companyName: c.companyName, readConsultantIds: c.readers } : null;
    },
    isAssigned: (actor: ProgressActor, c: { readConsultantIds: string[] } | null) => c !== null && c.readConsultantIds.includes(actor.id),
    writeDocMarks: vi.fn(async (rows: readonly StoredDocMark[]) => {
      for (const row of rows) {
        w.marks = w.marks.filter((m) => !(m.customerKey === row.customerKey && m.bucketKey === row.bucketKey && m.docKey === row.docKey));
        w.marks.push(row);
      }
    }),
  } satisfies GuideDocsSaveDeps;
  return { w, src, store, save, deps: { src, isDayOff } };
}

describe("readGuideDocs — 서류 보기", () => {
  it("담당 범위 밖 업체의 서류는 나오지 않는다", async () => {
    const f = fake({
      companies: [company(A, "가나상사"), company(B, "다라상사", { readers: ["u2"] })],
      matches: [match(A, "soon"), match(B, "soon")],
      stages: [stageRow(A, "soon"), stageRow(B, "soon")],
    });
    const view = await readGuideDocs({ kind: "reader", readerId: "u1" }, { owner: null }, NOW, f.deps);
    expect(view.rows.map((r) => r.customerKey)).toEqual([A]);
    expect((await readGuideDocs({ kind: "keys", customerKeys: [] }, { owner: null }, NOW, f.deps)).rows).toEqual([]);
  });

  it("신청하기로 했거나 업무 현황에 올린, 마감 전 정책만 나온다", async () => {
    const keys = ["soon", "late", "guided", "excluded", "dismissed", "applied", "closed", "past"];
    const f = fake({
      matches: keys.map((key) => match(A, key)),
      stages: [
        stageRow(A, "soon"),
        stageRow(A, "guided", { stage: "guided", decision: null }),
        stageRow(A, "excluded", { decision: "exclude" }),
        stageRow(A, "dismissed"),
        stageRow(A, "applied", { stage: "applied" }),
        stageRow(A, "closed", { stage: "closed" }),
        stageRow(A, "past"),
      ],
      progress: ["late", "excluded", "dismissed", "applied", "closed"].map((key) => started(A, key)),
      dismissals: [{ customerKey: A, bucketKey: "dismissed", reason: "기타", byUserId: "u1", byName: "김컨설", createdAt: NOW }],
    });
    const view = await readGuideDocs(ALL, { owner: null }, NOW, f.deps);
    expect(view.rows.map((r) => r.bucketKey)).toEqual(["late", "soon"]);
  });

  it("전화번호를 같이 쓰는 다른 업체가 업무 현황에 올린 정책은 섞지 않는다", async () => {
    const phone = "p:01011112222";
    const f = fake({
      companies: [company(A, "가나상사", { aliases: [phone, B] }), company(phone, "다라상사")],
      matches: [A, phone].flatMap((key) => ["soon", "late", "ok"].map((bucketKey) => match(key, bucketKey))),
      stages: [],
      progress: [started(phone, "soon"), started(B, "late")],
    });
    const view = await readGuideDocs(ALL, { owner: null }, NOW, f.deps);
    expect(view.rows.map((r) => [r.customerKey, r.bucketKey])).toEqual([[A, "late"], [phone, "soon"]]);
  });

  it("지남 → 임박 → 여유 → 상시 → 다 모임 순이고, 줄에는 아직 못 모은 서류만 담는다", async () => {
    const list: [string, string, string][] = [
      ["b:1", "가", "done"],
      ["b:2", "나", "open"],
      ["b:3", "다", "ok"],
      ["b:4", "라", "soon"],
      ["p:01011112222", "마바", "late"],
    ];
    const f = fake({
      companies: list.map(([key, name]) => company(key, name)),
      matches: list.map(([key, , bucketKey]) => match(key, bucketKey)),
      stages: list.map(([key, , bucketKey]) => stageRow(key, bucketKey, { ownerName: key.startsWith("p:") ? "마바" : "" })),
      marks: allReady("b:1", "done"),
    });
    const view = await readGuideDocs(ALL, { owner: null }, NOW, f.deps);
    expect(view.rows.map((r) => [r.bucketKey, r.ready.pace, r.ready.due, r.items.map((d) => d.docKey)])).toEqual([
      ["late", "late", "2026-02-27", DOC_KEYS],
      ["soon", "soon", "2026-03-04", DOC_KEYS],
      ["ok", "ok", "2026-04-23", DOC_KEYS],
      ["open", "open", null, DOC_KEYS],
      ["done", "ready", "2026-03-04", []],
    ]);
    expect(view.rows[0]).toMatchObject({ companyName: "마바", owner: "김담당", phone: "01011112222", title: "공고 late", applyEnd: "2026-03-13" });
    expect(view).toMatchObject({ dateKey: TODAY, owners: ["김담당"] });

    const other = await readGuideDocs(ALL, { owner: "박담당" }, NOW, f.deps);
    expect(other).toEqual({ dateKey: TODAY, owners: ["김담당"], rows: [] });
  });

  it("공고 글은 40개씩 나눠 읽는다", async () => {
    const keys = Array.from({ length: 41 }, (_, i) => `k${i}`);
    const f = fake({ matches: keys.map((key) => match(A, key)), stages: keys.map((key) => stageRow(A, key)) });
    expect((await readGuideDocs(ALL, { owner: null }, NOW, f.deps)).rows).toHaveLength(41);
    expect(f.src.read.announcements.mock.calls.map(([ids]) => ids.length)).toEqual([40, 1]);
  });
});

describe("saveGuideDocs — 표시 저장", () => {
  const body = { customerKey: A, bucketKey: "soon", docKeys: ["bizReg"], mark: "ready" as const };

  it("준비됨·해당 없음은 남은 수를 줄이고, 요청함은 그대로, null 이면 되돌린다", async () => {
    const f = fake();
    const save = async (docKey: string, mark: "asked" | "ready" | "skip" | null) =>
      (await saveGuideDocs({ ...body, docKeys: [docKey], mark }, CONSULTANT, NOW, f.save)).docs;

    expect((await save("bizReg", "ready")).ready.left).toBe(2);
    expect(f.save.writeDocMarks).toHaveBeenLastCalledWith([
      { customerKey: A, ownerName: "", bucketKey: "soon", docKey: "bizReg", state: "ready", updatedBy: "김컨설", updatedAt: NOW },
    ]);
    expect((await save("labor", "skip")).ready.left).toBe(1);
    const asked = await save("bank", "asked");
    expect(asked.ready.left).toBe(1);
    expect(asked.items.find((d) => d.docKey === "bank")).toMatchObject({ mark: "asked", done: false });
    expect((await save("bizReg", null)).ready.left).toBe(2);
    expect(f.save.writeDocMarks).toHaveBeenLastCalledWith([expect.objectContaining({ docKey: "bizReg", state: "none" })]);
  });

  it("여러 장을 한꺼번에 요청함으로 바꿔도 이미 받은 서류와 필요 없는 서류는 그대로 둔다", async () => {
    const f = fake();
    const save = (docKeys: string[], mark: "asked" | "ready" | "skip") =>
      saveGuideDocs({ ...body, docKeys, mark, ...(mark === "asked" && { bulk: true }) }, CONSULTANT, NOW, f.save);
    await save(["bizReg"], "ready");
    await save(["labor"], "skip");
    const { docs } = await save(["bizReg", "labor", "bank"], "asked");
    expect(Object.fromEntries(docs.items.map((doc) => [doc.docKey, doc.mark]))).toMatchObject({ bizReg: "ready", labor: "skip", bank: "asked" });
    expect(f.save.writeDocMarks).toHaveBeenLastCalledWith([expect.objectContaining({ docKey: "bank", state: "asked" })]);

    f.save.writeDocMarks.mockClear();
    expect((await save(["bizReg", "labor"], "asked")).docs.ready.left).toBe(docs.ready.left);
    // 남은 서류가 한 장뿐이어도 「모두 요청함」이다.
    expect((await save(["bizReg"], "asked")).docs.ready.left).toBe(docs.ready.left);
    expect(f.save.writeDocMarks).not.toHaveBeenCalled();
  });

  it("모두 요청함은 화면을 열어 둔 사이에 첨부로 들어온 서류에 표시를 남기지 않는다", async () => {
    const f = fake();
    const held = new Map<string, HeldFile[]>([["1234567891", [{ url: "u", name: "가나상사 사업자등록증.pdf", category: "사업자등록증" }]]]);
    const read = { ...f.save.src.read, companyFiles: async () => held };
    const { docs } = await saveGuideDocs({ ...body, docKeys: ["bizReg", "bank"], mark: "asked", bulk: true }, CONSULTANT, NOW, { ...f.save, src: { ...f.save.src, read } });
    expect(docs.items.find((doc) => doc.docKey === "bizReg")).toMatchObject({ state: "have", mark: null });
    expect(f.save.writeDocMarks).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ docKey: "bank", state: "asked" })]);
  });

  it("한 장씩 요청함으로 바꾸면 잘못 누른 받음을 되돌린다", async () => {
    const f = fake();
    await saveGuideDocs(body, CONSULTANT, NOW, f.save);
    const { docs } = await saveGuideDocs({ ...body, mark: "asked" }, CONSULTANT, NOW, f.save);
    expect(docs.items.find((doc) => doc.docKey === "bizReg")?.mark).toBe("asked");
  });

  it("담당이 아니면 403, 맞지 않는 공고는 404, 목록에 없는 서류는 409 — 아무것도 쓰지 않는다", async () => {
    const f = fake();
    const save = (over: Partial<typeof body>, actor = CONSULTANT) => saveGuideDocs({ ...body, ...over }, actor, NOW, f.save);
    await expect(save({}, OTHER)).rejects.toMatchObject({ status: 403, message: NOT_ASSIGNED_MESSAGE });
    await expect(save({ customerKey: B })).rejects.toMatchObject({ status: 403 });
    await expect(save({ bucketKey: "nope" })).rejects.toMatchObject({ status: 404, message: "이 고객사에 맞는 정책이 아닙니다." });
    await expect(save({ docKeys: ["bizReg", "nope"] })).rejects.toMatchObject({ status: 409, code: "CONFLICT", message: GUIDE_DOCS_CHANGED_MESSAGE });
    expect(f.save.writeDocMarks).not.toHaveBeenCalled();
  });

  it("신청하기로 하기 전 정책에도 표시할 수 있다", async () => {
    const f = fake({ stages: [] });
    expect((await saveGuideDocs(body, CONSULTANT, NOW, f.save)).docs.ready.left).toBe(2);
  });

  it("실행 계획의 할 일도 같은 자리에서 끝냄으로 표시한다 — 계획에 없는 할 일은 409", async () => {
    const todo = { id: "consultant-ab", text: "전년도 매출 확인", why: "", source: "company" as const, quote: "매출 확인 필요" };
    const plan: StoredActionPlan = { customerKey: A, bucketKey: "soon", status: "ready", plan: { client: [], consultant: [todo] }, writtenAt: NOW };
    const f = fake({ plan });
    const save = (docKeys: string[], mark: "ready" | null = "ready") => saveGuideDocs({ ...body, docKeys, mark }, CONSULTANT, NOW, f.save);
    const saved = await save([todoDocKey(todo.id)]);
    expect(saved.plan?.consultant).toEqual([{ id: todo.id, text: todo.text, why: "", source: "company", done: true }]);
    expect(saved.docs.ready.left).toBe(3);
    expect((await save([todoDocKey(todo.id)], null)).plan?.consultant[0].done).toBe(false);
    await expect(save([todoDocKey("consultant-zz")])).rejects.toMatchObject({ status: 409, message: GUIDE_DOCS_CHANGED_MESSAGE });
    f.w.plan = "hidden";
    await expect(save([todoDocKey(todo.id)])).rejects.toMatchObject({ status: 409 });
  });

  it("바른 본문 — 공고 열쇠는 다듬는다", () => {
    expect(readGuideDocsBody({ ...body, bucketKey: " soon ", mark: null })).toEqual({ ...body, mark: null });
    expect(readGuideDocsBody({ ...body, mark: "asked", bulk: true })).toEqual({ ...body, mark: "asked", bulk: true });
    expect(readGuideDocsBody({ ...body, bulk: "yes" })).toEqual(body);
  });

  it.each([
    ["본문 없음", null],
    ["업체 열쇠", { ...body, customerKey: "x" }],
    ["빈 공고 열쇠", { ...body, bucketKey: "  " }],
    ["긴 공고 열쇠", { ...body, bucketKey: "a".repeat(301) }],
    ["빈 목록", { ...body, docKeys: [] }],
    ["61개", { ...body, docKeys: Array.from({ length: 61 }, (_, i) => `d${i}`) }],
    ["겹침", { ...body, docKeys: ["bizReg", "bizReg"] }],
    ["빈 서류 이름", { ...body, docKeys: [""] }],
    ["긴 서류 이름", { ...body, docKeys: ["a".repeat(201)] }],
    ["모르는 표시", { ...body, mark: "done" }],
    ["표시 없음", { ...body, mark: undefined }],
  ])("틀린 본문은 400 — %s", (_name, wrong) => {
    expect(() => readGuideDocsBody(wrong)).toThrow(expect.objectContaining({ status: 400, message: GUIDE_DOCS_BAD_BODY_MESSAGE }));
  });
});

describe("deadlineReadSource — 서류 표시 읽기", () => {
  const phone = "p:01011112222";
  const row = (customerKey: string, docKey: string, state: string, over: { ownerName?: string; updatedAt?: Date } = {}) => ({
    customerKey,
    ownerName: "",
    bucketKey: "soon",
    docKey,
    state,
    updatedBy: "김컨설",
    updatedAt: NOW,
    ...over,
  });
  const docsDb = () => {
    const db = {
      policyDeadlineCompany: { findMany: vi.fn(async () => [{ customerKey: B, aliases: [phone], companyName: "다라상사" }]) },
      policyGuideDoc: {
        findMany: vi.fn(async () => [
          row(B, "bizReg", "asked", { updatedAt: at("2026-02-24") }),
          row(phone, "bizReg", "ready", { ownerName: "다라상사" }),
          row(phone, "labor", "ready", { ownerName: "남의가게" }),
          row(B, "bank", "weird"),
          row(B, "lease", "none"),
        ]),
      },
    } satisfies DeadlineDocsDb;
    return { db, source: deadlineReadSource({} as DeadlineDb, { docs: db }) };
  };
  const target = [{ customerKey: B, companyName: "다라상사" }];

  it("별칭 열쇠의 표시도 본 열쇠로 읽고, 다른 상호의 전화번호 줄과 모르는 값은 버린다", async () => {
    const { db, source } = docsDb();
    expect((await source.docMarks!(target, ["soon"])).map((r) => [r.customerKey, r.docKey, r.state])).toEqual([[B, "bizReg", "ready"]]);
    expect(db.policyGuideDoc.findMany).toHaveBeenCalledWith({ where: { customerKey: { in: [B, phone] }, bucketKey: { in: ["soon"] } } });
  });

  it("업체나 정책 열쇠가 비면 DB 를 부르지 않고, docs 를 안 주면 키가 없다", async () => {
    const { db, source } = docsDb();
    expect(await source.docMarks!([])).toEqual([]);
    expect(await source.docMarks!(target, [])).toEqual([]);
    expect(db.policyDeadlineCompany.findMany).not.toHaveBeenCalled();
    expect(db.policyGuideDoc.findMany).not.toHaveBeenCalled();
    expect(deadlineReadSource({} as DeadlineDb).docMarks).toBeUndefined();
  });
});

describe("buildGuideDays — 서류 챙기기 줄", () => {
  const build = async (f: ReturnType<typeof fake>, dateKey = TODAY) => {
    await buildGuideDays(at(dateKey), { src: f.src, store: f.store, isDayOff });
    return f.store.saveDays.mock.calls[0][1][0].rows;
  };
  const docsKeys = (rows: GuideDayRow["rows"]) => rows.filter((r) => r.reason === "docs").map((r) => r.key);

  it("서류 마감 3영업일 전부터 오른다", async () => {
    expect(docsKeys(await build(fake(), "2026-02-26"))).toEqual([]);
    expect(await build(fake(), "2026-02-27")).toEqual([{ key: A, reason: "docs", bucketKeys: ["soon"] }]);
  });

  it("다 모였거나 상시 공고거나 아직 이른 곳은 안 오르고, 이번 바퀴 순서의 하루 몫은 그대로다", async () => {
    const turns = Array.from({ length: 30 }, (_, i) => `b:t${i}`);
    const done = { guidedOn: "2026-02-24", lastContact: "2026-02-24", nextContact: "2026-03-09" };
    const world = (marks: StoredDocMark[]) =>
      fake({
        companies: [company(A, "가나상사"), company(B, "다라상사"), company("b:9", "상시"), ...turns.map((key) => company(key, key))],
        matches: [match(A, "soon"), match(B, "ok"), match("b:9", "open"), ...turns.map((key) => match(key, "open"))],
        stages: [stageRow(A, "soon"), stageRow(B, "ok"), stageRow("b:9", "open")],
        states: new Map([A, B, "b:9"].map((key) => [key, done])),
        days: [sheet("김담당", { dateKey: "2026-02-27" })],
        marks,
      });
    const pending = await build(world([]));
    const ready = await build(world(allReady(A, "soon")));
    expect(docsKeys(pending)).toEqual([A]);
    expect(docsKeys(ready)).toEqual([]);
    expect(ready.length).toBeGreaterThan(0);
    expect(pending.filter((r) => r.reason !== "docs")).toEqual(ready);
  });
});

describe("서류 줄의 「처리함」 — 오늘·바퀴·담당자 보기", () => {
  const world = (over: Partial<World> = {}) =>
    fake({
      companies: [company(A, "가나상사"), company(B, "다라상사")],
      matches: [match(A, "soon"), match(B, "late")],
      stages: [stageRow(A, "soon"), stageRow(B, "late")],
      states: new Map([[A, { guidedOn: "2026-02-24" }]]),
      days: [sheet("김담당", { rows: [docsRow(A, "soon"), docsRow(B, "late")] })],
      ...over,
    });
  const views = async (f: ReturnType<typeof fake>) => {
    const today = await readGuideToday(ALL, { owner: null }, NOW, f.deps);
    const round = await readGuideRound(ALL, { owner: null }, NOW, f.deps);
    const owners = await readGuideOwners(ALL, NOW, f.deps);
    expect(round.round).toEqual(today.round);
    expect(owners.rows[0].round).toEqual(today.round);
    expect(owners.rows[0].handledToday).toBe(today.rows.filter((r) => r.handledToday).length);
    return {
      handled: today.rows.map((r) => r.handledToday),
      status: Object.fromEntries(round.rows.map((r) => [r.customerKey, r.status])),
      counts: [today.round?.done, today.round?.waiting],
    };
  };

  it("챙길 서류가 남으면 처리 전이고, 서류만 챙기러 오른 업체도 표에서는 「오늘」이되 앞으로 안내할 곳 수에는 남는다", async () => {
    expect(await views(world())).toEqual({ handled: [false, false], status: { [A]: "today", [B]: "today" }, counts: [1, 1] });
  });

  it("서류 때문에 오늘 오른 업체의 다음 연락일은 오늘이고, 다 챙기면 원래 순서로 돌아간다", async () => {
    const nextOn = async (f: ReturnType<typeof fake>) => {
      const { rows } = await readGuideRound(ALL, { owner: null }, NOW, f.deps);
      return rows.find((r) => r.customerKey === B)?.nextOn;
    };
    expect(await nextOn(world())).toBe(TODAY);
    expect(await nextOn(world({ marks: allReady(B, "late") }))).toBeNull();
  });

  it("서류가 다 모이거나 통화 결과를 저장하면 처리한 것이다", async () => {
    const states = new Map<string, Partial<GuideState>>([
      [A, { guidedOn: "2026-02-24" }],
      [B, { lastContact: TODAY }],
    ]);
    expect(await views(world({ states, marks: allReady(A, "soon") }))).toEqual({
      handled: [true, true],
      status: { [A]: "done", [B]: "waiting" },
      counts: [1, 1],
    });
  });

  it("낮에 신청 안 하기로 바뀌어 챙길 정책이 없으면 처리한 것이다", async () => {
    const stages = [stageRow(A, "soon"), stageRow(B, "late", { decision: "exclude" })];
    expect((await views(world({ stages }))).handled).toEqual([false, true]);
  });

  it("오늘 화면의 정책 카드에 서류 요약을 싣고, 해당 없음·신청 끝난 정책은 비운다", async () => {
    const f = fake({
      matches: [match(A, "soon"), match(A, "closed")],
      stages: [stageRow(A, "soon"), stageRow(A, "closed", { stage: "closed" })],
      days: [sheet("김담당", { rows: [{ key: A, reason: "turn", bucketKeys: ["soon", "closed"] }] })],
    });
    const view = await readGuideToday(ALL, { owner: null }, NOW, f.deps);
    expect(view.rows[0].policies.map((p) => p.docs)).toEqual([{ due: "2026-03-04", pace: "soon", total: 3, done: 0, left: 3 }, null]);
  });

  it("아직 안내 전인 정책은 서류 요약이 있어도 신청하기로 한 정책으로 내보내지 않는다", async () => {
    const f = fake({
      matches: [match(A, "soon"), match(A, "late")],
      stages: [stageRow(A, "soon")],
      days: [sheet("김담당", { rows: [{ key: A, reason: "turn", bucketKeys: ["soon", "late"] }] })],
    });
    const [soon, late] = (await readGuideToday(ALL, { owner: null }, NOW, f.deps)).rows[0].policies;
    expect([soon.applying, late.applying]).toEqual([true, false]);
    expect(late.docs?.left).toBeGreaterThan(0);
  });
});

describe("이번 바퀴가 밀린 날 수와 안내한 날", () => {
  it.each([
    ["2026-03-18", 0],
    ["2026-03-20", 0],
    ["2026-03-23", 1],
    ["2026-03-24", 2],
  ])("끝나는 날이 %s 이면 %i 영업일 밀렸다", async (endsOn, lateDays) => {
    const f = fake({ days: [sheet("김담당", { endsOn })] });
    expect((await readGuideRound(ALL, { owner: null }, NOW, f.deps)).round?.lateDays).toBe(lateDays);
  });

  it.each([
    ["둘 다 제때 끝난다", "2026-03-27", 0],
    ["늦게 시작한 담당만 하루 밀린다", "2026-03-30", 1],
  ])("담당마다 시작한 날이 다르면 자기 시작일로 센다 — %s", async (_label, endsOn, lateDays) => {
    const f = fake({
      companies: [company(A, "가나상사"), company(B, "다라상사", { owner: "박담당" })],
      matches: [match(A, "soon"), match(B, "soon")],
      stages: [],
      days: [sheet("김담당"), sheet("박담당", { roundStartedOn: "2026-03-02", endsOn })],
    });
    expect((await readGuideRound(ALL, { owner: null }, NOW, f.deps)).round?.lateDays).toBe(lateDays);
  });

  it("안내한 날은 전화를 안 받은 날과 따로 보인다", async () => {
    const f = fake({ days: [sheet("김담당")], states: new Map([[A, { guidedOn: "2026-02-24", lastContact: TODAY, missed: 1 }]]) });
    const view = await readGuideRound(ALL, { owner: null }, NOW, f.deps);
    expect(view.rows[0].guidedOn).toBe("2026-02-24");
  });
});

describe("isGuideDocsBody", () => {
  it.each([
    [{ customerKey: A, bucketKey: "soon", docKeys: ["bizReg"], mark: "asked" }, true],
    [{ docKeys: "잘못된 값" }, true], // 서류 저장으로 보고 내용 확인에서 400 으로 돌려준다
    [{ customerKey: A, answers: [] }, false],
    [null, false],
    ["docKeys", false],
  ])("%j → %s", (body, expected) => {
    expect(isGuideDocsBody(body)).toBe(expected);
  });
});

describe("handleGuideGet — 서류 보기", () => {
  it("view=docs 는 서류 줄을 주고, 모르는 보기는 400", async () => {
    const f = fake();
    const get = (query: string) => handleGuideGet(new URLSearchParams(query), () => ALL, { now: NOW, src: f.src, isDayOff });
    expect(await get("view=docs")).toMatchObject({ status: 200, body: { success: true, data: { rows: [{ customerKey: A, bucketKey: "soon" }] } } });
    expect((await get("view=doc")).status).toBe(400);
  });
});

describe("moveHeldDocMarks — 카드에서 「있음」인 서류를 「준비됨」으로", () => {
  const BEFORE = at("2026-02-27");
  const COMPANY = { customerKey: A, aliases: ["p:0212345678"], companyName: "가나상사" };
  const mark = (docKey: string, state: StoredDocMark["state"], over: Partial<StoredDocMark> = {}): StoredDocMark => ({
    customerKey: A,
    ownerName: "",
    bucketKey: "soon",
    docKey,
    state,
    updatedBy: "박컨설",
    updatedAt: BEFORE,
    ...over,
  });
  const moved = (docKey: string): StoredDocMark => mark(docKey, "ready", { updatedBy: "김컨설", updatedAt: NOW });
  const heldDb = (marks: StoredDocMark[], documents?: string[]) => {
    const rows = marks.map((row) => ({ ...row }));
    const written: StoredDocMark[] = [];
    const db: HeldDocsDb = {
      policyDeadlineBucket: { findMany: async ({ where }) => where.bucketKey.in.filter((key) => key !== "gone").map(bucket) },
      policyAnnouncement: {
        findMany: async ({ where }) => where.id.in.map((id) => (documents ? { ...notice(id), structure: { documents } } : notice(id))),
      },
      policyGuideDoc: {
        findMany: async ({ where }) =>
          rows.filter((r) => where.customerKey.in.includes(r.customerKey) && (where.bucketKey?.in.includes(r.bucketKey) ?? true)),
      },
    };
    const write = async (saved: readonly StoredDocMark[]) => {
      written.push(...saved);
    };
    return { db, write, written };
  };
  const move = ({ db, write }: ReturnType<typeof heldDb>, names: string[], bucketKey = "soon") =>
    moveHeldDocMarks(db, { company: COMPANY, bucketKey, names, by: "김컨설", now: NOW, write });

  it("표시가 없거나 「요청함」인 서류만 옮기고, 바꾼 것만 앞 값과 함께 돌려준다", async () => {
    const held = heldDb([mark("labor", "asked"), mark("bank", "skip")]);
    const before = await move(held, ["사업자등록증", "근로계약서", "통장 사본", "인감증명서"]);
    expect(before).toEqual([
      { docKey: "bizReg", state: null, updatedBy: "", updatedAt: NOW.toISOString() },
      { docKey: "labor", state: "asked", updatedBy: "박컨설", updatedAt: BEFORE.toISOString() },
    ]);
    expect(held.written).toEqual([moved("bizReg"), moved("labor")]);
  });

  it("별칭 열쇠에 이미 「준비됨」이면 그대로 두고, 같은 서류가 카드에 둘이어도 한 번만 옮긴다", async () => {
    const held = heldDb([mark("labor", "ready", { customerKey: "p:0212345678", ownerName: "가나상사" })]);
    const before = await move(held, ["근로계약서", "사업자등록증", "사업자등록증 사본"]);
    expect(before).toEqual([{ docKey: "bizReg", state: null, updatedBy: "", updatedAt: NOW.toISOString() }]);
    expect(held.written).toEqual([moved("bizReg")]);
  });

  it("오늘 안내의 둘 이상과 맞는 서류는 짝이 없는 것으로 본다", async () => {
    const twice = "근로계약서(근로계약서 원본, 근로계약서 사본)";
    const held = heldDb([], ["근로계약서", twice, "통장 사본"]);
    const before = await move(held, ["근로계약서", "통장 사본"]);
    expect(before.map((row) => row.docKey)).toEqual(["bank"]);
    expect(held.written).toEqual([moved("bank")]);
  });

  it("옮길 이름이 없거나 정책 묶음이 없으면 아무것도 쓰지 않는다", async () => {
    const held = heldDb([]);
    expect(await move(held, [])).toEqual([]);
    expect(await move(held, ["사업자등록증"], "gone")).toEqual([]);
    expect(held.written).toEqual([]);
  });
});
