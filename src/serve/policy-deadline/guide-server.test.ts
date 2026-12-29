// 「오늘 안내할 고객사」(NO.1061) 서버 쪽 — 메모리 가짜 자리로 아침 목록·화면 읽기·통화 결과 저장·읽기 통로.
import { afterEach, describe, expect, it, vi } from "vitest";
import { NEW_FIELDS } from "../policy-journey/fields";
import { buildGuideDays } from "./guide-build";
import { EMPTY_GUIDE_STATE, mergeGuideStates, type GuideState } from "./guide-day";
import { handleGuideGet } from "./guide-handler";
import { loadGuideCompanies } from "./guide-load";
import { matchLineOf } from "./match-lines";
import { listedBucketKeys, readGuideOwners, readGuideRound, readGuideToday } from "./guide-read";
import { GUIDE_BAD_BODY_MESSAGE, GUIDE_BAD_DATE_MESSAGE, GUIDE_CONFLICT_MESSAGE, readGuideSaveBody, saveGuide } from "./guide-save";
import type {
  GuideAnswerInput,
  GuideCommit,
  GuideCompanyRow,
  GuideDayRow,
  GuideDayStore,
  GuideSaveDeps,
  GuideSaveInput,
  GuideSource,
  GuideStageRow,
} from "./guide-types";
import { DeadlineProgressError, NOT_ASSIGNED_MESSAGE, type ProgressActor } from "./progress";
import { DeadlineReadError, type DeadlineScope } from "./scope";
import type { DeadlineBucket, ReadMatch, ReadSource, StoredDismissal, StoredProgress } from "./types";

/** KST 그날 오전 10시. */
const at = (dateKey: string): Date => new Date(`${dateKey}T01:00:00Z`);
const TODAY = "2026-03-02"; // 월요일
const NOW = at(TODAY);
const isDayOff = (dateKey: string): boolean => [0, 6].includes(new Date(`${dateKey}T00:00:00Z`).getUTCDay());
const CONSULTANT: ProgressActor = { id: "u1", name: "김컨설", email: "kim@example.com", role: "SALES_REP" };
const OTHER: ProgressActor = { id: "u9", name: "박컨설", email: "park@example.com", role: "SALES_REP" };

type Company = GuideCompanyRow & { readers: string[] };

const company = (n: number, over: Partial<Company> = {}): Company => ({
  customerKey: `b:${n}`,
  aliases: [],
  companyName: `업체${n}`,
  owner: "김담당",
  region: "서울",
  industry: "제조",
  ownerHasAccount: true,
  readers: ["u1"],
  ...over,
});
const bucket = (bucketKey: string, over: Partial<DeadlineBucket> = {}): DeadlineBucket => ({
  bucketKey,
  repAnnouncementId: "a1",
  announcementIds: ["a1"],
  title: `공고 ${bucketKey}`,
  agency: "중진공",
  category: "정책자금",
  url: "https://example.com",
  applyEnd: null,
  amountText: "1억 원",
  ...over,
});
const match = (customerKey: string, bucketKey: string): ReadMatch => ({
  customerKey,
  bucketKey,
  repAnnouncementId: "a1",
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
  stage: "guided",
  decision: null,
  version: 1,
  ...over,
});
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
const listRow = (key: string, bucketKeys: string[] = ["A"]): GuideDayRow["rows"][number] => ({ key, reason: "turn", bucketKeys });

interface World {
  companies: Company[];
  buckets: DeadlineBucket[];
  matches: ReadMatch[];
  progress: StoredProgress[];
  dismissals: StoredDismissal[];
  stages: GuideStageRow[];
  states: Map<string, { state: GuideState; version: number }>;
  days: GuideDayRow[];
  /** 접수 중인 공고 번호. 비우면 공고 상태를 읽는 자리가 없는 앱이다. */
  openNotices?: string[];
}

const stateOf = (over: Partial<GuideState>, version = 1) => ({ state: { ...EMPTY_GUIDE_STATE, ...over }, version });

function fake(over: Partial<World> = {}) {
  const w: World = {
    companies: [company(1)],
    buckets: [bucket("A"), bucket("B")],
    matches: [match("b:1", "A"), match("b:1", "B")],
    progress: [],
    dismissals: [],
    stages: [],
    states: new Map(),
    days: [],
    ...over,
  };
  const { openNotices } = w;
  type Filter = { customerKeys: string[] | null; bucketKeys?: string[] };
  const picked = <T extends { customerKey: string; bucketKey: string }>(rows: T[], f: Filter): T[] =>
    rows.filter(
      (r) => (f.customerKeys === null || f.customerKeys.includes(r.customerKey)) && (!f.bucketKeys || f.bucketKeys.includes(r.bucketKey)),
    );
  const read = {
    companies: async () => [],
    buckets: vi.fn(async (keys?: string[]) => w.buckets.filter((b) => !keys || keys.includes(b.bucketKey))),
    matchCounts: async () => [],
    matches: vi.fn(async (f: Filter) => picked(w.matches, f)),
    matchKeys: vi.fn(async (f: Filter) => picked(w.matches, f)),
    progress: async (f: Filter) => picked(w.progress, f),
    dismissals: async (f: Filter) => picked(w.dismissals, f),
    lastRun: async () => null,
    ...(openNotices && { openNoticeIds: vi.fn(async (ids: string[]) => ids.filter((id) => openNotices.includes(id))) }),
  } satisfies ReadSource;
  const src = {
    read,
    companies: vi.fn(async (f: { readerId?: string; customerKeys?: string[] }) =>
      w.companies
        .filter((c) => !f.readerId || c.readers.includes(f.readerId))
        .filter((c) => !f.customerKeys || f.customerKeys.includes(c.customerKey))
        .map(({ customerKey, aliases, companyName, owner, ownerHasAccount, region, industry }): GuideCompanyRow => ({ customerKey, aliases, companyName, owner, ownerHasAccount, region, industry })),
    ),
    states: vi.fn(async (companies: readonly Pick<GuideCompanyRow, "customerKey" | "aliases">[]) =>
      companies.map((c) => {
        const found = [c.customerKey, ...c.aliases].flatMap((key) => {
          const row = w.states.get(key);
          return row ? [{ key, state: row.state }] : [];
        });
        return {
          customerKey: c.customerKey,
          state: found.reduce<GuideState>((acc, row) => mergeGuideStates(acc, row.state), EMPTY_GUIDE_STATE),
          version: w.states.get(c.customerKey)?.version ?? 0,
          staleKeys: found.filter((row) => row.key !== c.customerKey).map((row) => ({ customerKey: row.key, ownerName: "" })),
        };
      }),
    ),
    stages: vi.fn(async (keys: string[]) => w.stages.filter((s) => keys.includes(s.customerKey))),
    days: vi.fn(async (dateKey: string) => w.days.filter((d) => d.dateKey === dateKey)),
    lastRounds: vi.fn(async (before: string) => {
      const latest = new Map<string, GuideDayRow>();
      for (const d of [...w.days].sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1))) if (d.dateKey < before) latest.set(d.owner, d);
      return [...latest.values()].map(({ owner, roundStartedOn }) => ({ owner, roundStartedOn }));
    }),
  } satisfies GuideSource;
  const store = {
    saveDays: vi.fn(async (dateKey: string, days: readonly GuideDayRow[]) => {
      for (const day of days) if (!w.days.some((d) => d.owner === day.owner && d.dateKey === dateKey)) w.days.push(day);
      for (const key of w.days.filter((d) => d.dateKey === dateKey).flatMap((d) => d.rows.filter((r) => r.reason !== "docs").map((r) => r.key))) {
        const row = w.states.get(key) ?? stateOf({}, 0);
        const { openSince, lastContact } = row.state;
        const open = openSince === null && (lastContact === null || lastContact < dateKey);
        w.states.set(key, open ? { ...row, state: { ...row.state, openSince: dateKey } } : row);
      }
    }),
  } satisfies GuideDayStore;
  const calls: string[] = [];
  const save = {
    src,
    isDayOff,
    readCompany: vi.fn(async (key: string) => {
      const c = w.companies.find((row) => row.customerKey === key || row.aliases.includes(key));
      return c
        ? { customerKey: c.customerKey, aliases: [c.customerKey, ...c.aliases], companyName: c.companyName, readConsultantIds: c.readers }
        : null;
    }),
    isAssigned: vi.fn((actor: ProgressActor, c: { readConsultantIds: string[] } | null) => c !== null && c.readConsultantIds.includes(actor.id)),
    startProgress: vi.fn(async ({ customerKey, bucketKey }: { customerKey: string; bucketKey: string }) => {
      calls.push(`start ${bucketKey}`);
      w.progress.push({ customerKey, bucketKey, trackId: "t", byUserId: "u1", byName: "김컨설", via: "web", createdAt: NOW });
    }),
    commit: vi.fn(async (input: GuideCommit) => {
      calls.push("commit");
      for (const { customerKey } of input.staleKeys) w.states.delete(customerKey);
      w.states.set(input.customerKey, { state: input.state, version: input.version + 1 });
      for (const a of input.answers) {
        const moved =
          a.answer === "hold" ? { stage: "guided", decision: null } : { stage: "decided", decision: a.answer === "go" ? "go" : "exclude" };
        const row = stageRow(input.customerKey, a.bucketKey, { ...moved, version: (a.stage?.version ?? 0) + 1 });
        const index = w.stages.findIndex((s) => s.customerKey === row.customerKey && s.bucketKey === row.bucketKey);
        if (index >= 0) w.stages[index] = row;
        else w.stages.push(row);
      }
    }),
  } satisfies GuideSaveDeps;
  return { w, src, store, save, calls, deps: { src, isDayOff } };
}

const answer = (bucketKey: string, word: GuideAnswerInput["answer"], version = 0): GuideAnswerInput => ({
  bucketKey,
  answer: word,
  reason: word === "no" ? "기타" : null,
  version,
});
const input = (over: Partial<GuideSaveInput> = {}): GuideSaveInput => ({
  customerKey: "b:1",
  version: 0,
  reached: true,
  answers: [answer("A", "hold")],
  nextContact: null,
  ...over,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildGuideDays — 아침 목록", () => {
  it("쉬는 날에는 아무것도 읽지 않고 만들지 않는다", async () => {
    const f = fake();
    const result = await buildGuideDays(at("2026-03-01"), { src: f.src, store: f.store, isDayOff });
    expect(result).toEqual({ dateKey: "2026-03-01", owners: [] });
    expect(f.src.days).not.toHaveBeenCalled();
    expect(f.src.companies).not.toHaveBeenCalled();
    expect(f.store.saveDays).not.toHaveBeenCalled();
  });

  it("담당자 없는 업체와 이미 목록이 있는 담당은 빼고, 담당 이름 순으로 한 번 저장한다 — 두 번 불러도 그대로", async () => {
    const f = fake({
      companies: [
        company(1, { owner: "나담당" }),
        company(2, { owner: "가담당" }),
        company(3, { owner: "" }),
        company(4, { owner: "다담당" }),
      ],
      matches: [match("b:1", "A"), match("b:2", "A"), match("b:3", "A"), match("b:4", "A")],
      days: [sheet("다담당")],
    });
    const result = await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
    expect(result).toEqual({ dateKey: TODAY, owners: ["가담당", "나담당"] });
    expect(f.store.saveDays).toHaveBeenCalledTimes(1);
    const saved = f.store.saveDays.mock.calls[0][1];
    expect(saved.map((d) => [d.owner, d.rows.map((r) => r.key)])).toEqual([
      ["가담당", ["b:2"]],
      ["나담당", ["b:1"]],
    ]);

    const again = await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
    expect(again.owners).toEqual([]);
    expect(f.store.saveDays).toHaveBeenCalledTimes(1);
  });

  it("담당마다 가장 최근 목록의 바퀴 시작일을 이어 쓴다", async () => {
    const f = fake({
      companies: [company(1, { owner: "가담당" }), company(2, { owner: "나담당" })],
      matches: [match("b:1", "A"), match("b:2", "A")],
      days: [
        sheet("가담당", { dateKey: "2026-02-26", roundStartedOn: "2026-02-09" }),
        sheet("가담당", { dateKey: "2026-02-27", roundStartedOn: "2026-02-20" }),
        sheet("나담당", { dateKey: "2026-02-27", roundStartedOn: "2026-02-25" }),
      ],
    });
    await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
    expect(f.store.saveDays.mock.calls[0][1].map((d) => d.roundStartedOn)).toEqual(["2026-02-20", "2026-02-25"]);
  });

  it("판정에서 확인된 조건이 있는 정책을, 확인된 조건이 없는 지원금보다 먼저 목록에 싣는다", async () => {
    const f = fake({
      companies: [company(1)],
      buckets: [bucket("grant", { category: "무상지원금", supportType: "cashShared", applyEnd: at("2026-04-30") }), bucket("fund")],
      matches: [match("b:1", "grant"), { ...match("b:1", "fund"), tier: "mid", fitLabels: ["업종"] }],
    });
    await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
    expect(f.store.saveDays.mock.calls[0][1][0].rows).toEqual([{ key: "b:1", reason: "turn", bucketKeys: ["fund"] }]);
  });

  it.each(["소재지 확인", "소재지 입력", "시군구 확인"])("판정에 「%s」이 남은 지역 한정 현금은 확인된 정책 앞에 싣지 않는다", async (label) => {
    const f = fake({
      companies: [company(1)],
      buckets: [bucket("local", { category: "무상지원금", supportType: "cashFree", applyEnd: at("2026-04-30") }), bucket("fund")],
      matches: [{ ...match("b:1", "local"), verdict: "unverified", tier: "mid", toCheck: ["업력 확인", label] }, { ...match("b:1", "fund"), tier: "mid", fitLabels: ["업종"] }],
    });
    await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
    expect(f.store.saveDays.mock.calls[0][1][0].rows).toEqual([{ key: "b:1", reason: "turn", bucketKeys: ["fund"] }]);
  });

  describe("접수가 끝난 공고", () => {
    const notices = (bucketKey: string, ...ids: string[]) => bucket(bucketKey, { repAnnouncementId: ids[0] ?? "", announcementIds: ids });
    const listed = (f: ReturnType<typeof fake>) =>
      f.store.saveDays.mock.calls[0][1].flatMap((day) => day.rows.map((row) => [row.key, row.bucketKeys]));

    it("쉬는 날에 닫힌 정책은 월요일 목록에 새로 싣지 않고, 공고가 하나라도 접수 중이면 싣는다", async () => {
      const f = fake({
        buckets: [notices("gone", "a1"), notices("half", "a2", "a3"), notices("live", "a4")],
        matches: ["gone", "half", "live"].map((key) => match("b:1", key)),
        openNotices: ["a3", "a4"],
      });
      await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
      expect(listed(f)).toEqual([["b:1", ["half", "live"]]]);
      expect(f.src.read.openNoticeIds).toHaveBeenCalledExactlyOnceWith(["a1", "a2", "a3", "a4"], NOW);
    });

    it("이미 안내한 정책은 공고가 닫혀도 그대로 싣는다", async () => {
      const f = fake({
        buckets: [notices("gone", "a1"), notices("asked", "a2")],
        matches: [match("b:1", "gone"), match("b:1", "asked")],
        stages: [stageRow("b:1", "asked")],
        openNotices: [],
      });
      await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
      expect(listed(f)).toEqual([["b:1", ["asked"]]]);
    });

    it("공고 상태를 읽지 못하면 던지고 목록을 저장하지 않는다", async () => {
      const f = fake({ openNotices: ["a1"] });
      f.src.read.openNoticeIds?.mockRejectedValueOnce(new Error("db"));
      await expect(buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff })).rejects.toThrow("db");
      expect(f.store.saveDays).not.toHaveBeenCalled();
    });

    it("공고 상태를 읽는 자리가 없는 앱은 예전처럼 모두 싣는다", async () => {
      const f = fake({ buckets: [notices("gone", "a1")], matches: [match("b:1", "gone")] });
      await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
      expect(listed(f)).toEqual([["b:1", ["gone"]]]);
    });

    it("화면 읽기와 저장은 공고 상태를 보지 않는다 — 낮에 닫힌 정책도 오늘 목록에 남고 답을 저장할 수 있다", async () => {
      const f = fake({ days: [sheet("김담당", { rows: [listRow("b:1")] })], openNotices: [] });
      const today = await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps);
      expect(today.rows.flatMap((row) => row.policies.map((p) => p.bucketKey))).toEqual(["A"]);
      await saveGuide(input(), CONSULTANT, NOW, f.save);
      expect(f.calls).toEqual(["commit"]);
      expect(f.src.read.openNoticeIds).not.toHaveBeenCalled();
    });
  });

  it("옛 열쇠로 남은 해당 없음·진행 줄도 새 목록에 반영한다", async () => {
    const alias = "b:9";
    const f = fake({
      companies: [company(1, { aliases: [alias] })],
      buckets: [bucket("A"), bucket("B"), bucket("C")],
      matches: [match("b:1", "A"), match("b:1", "B"), match("b:1", "C")],
      dismissals: [{ customerKey: alias, bucketKey: "A", reason: "기타", byUserId: "u1", byName: "김컨설", createdAt: NOW }],
      progress: [{ customerKey: alias, bucketKey: "B", trackId: "t", byUserId: "u1", byName: "김컨설", via: "web", createdAt: NOW }],
    });
    await buildGuideDays(NOW, { src: f.src, store: f.store, isDayOff });
    expect(f.store.saveDays.mock.calls[0][1][0].rows).toEqual([{ key: "b:1", reason: "turn", bucketKeys: ["C"] }]);
  });

  it("전화번호를 같이 쓰는 다른 업체의 해당 없음·진행 줄은 섞지 않는다", async () => {
    const phone = "p:01011112222";
    const f = fake({
      companies: [company(1, { aliases: [phone] }), { ...company(2), customerKey: phone }],
      buckets: [bucket("A"), bucket("B"), bucket("C")],
      matches: ["b:1", phone].flatMap((key) => ["A", "B", "C"].map((bucketKey) => match(key, bucketKey))),
      dismissals: [{ customerKey: phone, bucketKey: "A", reason: "기타", byUserId: "u1", byName: "김컨설", createdAt: NOW }],
      progress: [{ customerKey: phone, bucketKey: "B", trackId: "t", byUserId: "u1", byName: "김컨설", via: "web", createdAt: NOW }],
    });
    const [own, other] = await loadGuideCompanies(f.w.companies, f.src);
    const marks = (loaded: typeof own) => loaded.company.matches.map((m) => [m.bucket.bucketKey, m.dismissed, m.inProgress]);
    expect(marks(own)).toEqual([["A", false, false], ["B", false, false], ["C", false, false]]);
    expect(marks(other)).toEqual([["A", true, false], ["B", false, true], ["C", false, false]]);
  });
});

describe("loadGuideCompanies — 판정 줄 읽기", () => {
  it("거르기 칸만 읽고, 등급 · 금액 · 장소 모름 · 단계는 그대로 싣는다", async () => {
    const f = fake({
      matches: [
        { ...match("b:1", "A"), tier: "mid", amountMaxWon: 300_000_000, fitLabels: ["업종", "업력"] },
        { ...match("b:1", "B"), verdict: "unverified", toCheck: ["소재지 확인"] },
      ],
      stages: [stageRow("b:1", "A")],
      progress: [{ customerKey: "b:1", bucketKey: "B", trackId: "t", byUserId: "u1", byName: "김컨설", via: "web", createdAt: NOW }],
    });
    const [{ company: guide }] = await loadGuideCompanies(f.w.companies, f.src);
    expect(guide.matches).toMatchObject([
      { tier: "mid", amountMaxWon: 300_000_000, fitCount: 2, placeUnknown: false, stage: { stage: "guided" }, inProgress: false },
      { tier: "high", amountMaxWon: null, fitCount: 0, placeUnknown: true, stage: null, inProgress: true },
    ]);
    // 모든 칸을 읽으면 확인 항목까지 딸려 와, 고객 300곳이면 이 읽기에만 20초가 넘게 걸린다.
    expect(f.src.read.matches).not.toHaveBeenCalled();
  });

  it("고객이 많으면 40곳씩 네 조각까지 겹쳐 읽고, 늦게 온 조각이 있어도 들어온 순서로 돌려준다", async () => {
    const companies = Array.from({ length: 245 }, (_, n) => company(n));
    const f = fake({ companies, matches: companies.map((c) => match(c.customerKey, "A")) });
    const sizes: number[] = [];
    let now = 0;
    let most = 0;
    f.src.read.matchKeys.mockImplementation(async ({ customerKeys }) => {
      const at = sizes.push(customerKeys?.length ?? 0);
      now += 1;
      most = Math.max(most, now);
      await new Promise((done) => setTimeout(done, at === 1 ? 20 : 1));
      now -= 1;
      return f.w.matches.filter((m) => customerKeys?.includes(m.customerKey));
    });
    const loaded = await loadGuideCompanies(companies, f.src);
    expect(loaded.map((row) => row.company.key)).toEqual(companies.map((c) => c.customerKey));
    expect(loaded.every((row) => row.company.matches.length === 1)).toBe(true);
    expect(sizes).toEqual([40, 40, 40, 40, 40, 40, 5]);
    expect(most).toBe(4);
  });

  it("앱이 모아 읽는 길을 주면 판정 줄을 하나씩 읽지 않는다 — 답은 같다", async () => {
    const f = fake({
      companies: [company(1), company(2)],
      matches: [
        { ...match("b:1", "A"), tier: "mid", amountMaxWon: 300_000_000 },
        { ...match("b:2", "A"), toCheck: ["소재지 입력"] },
      ],
    });
    const plain = await loadGuideCompanies(f.w.companies, f.src);
    f.src.read.matchKeys.mockClear();
    const matchLines = vi.fn<NonNullable<ReadSource["matchLines"]>>(async ({ customerKeys }, config) =>
      f.w.matches.filter((m) => customerKeys.includes(m.customerKey)).map((m) => matchLineOf(m, config)),
    );
    const loaded = await loadGuideCompanies(f.w.companies, { ...f.src, read: { ...f.src.read, matchLines } }, ["A"]);
    expect(loaded.map((row) => row.company.matches)).toEqual(plain.map((row) => row.company.matches));
    expect(matchLines.mock.calls.map(([filter]) => filter)).toEqual([{ customerKeys: ["b:1", "b:2"], bucketKeys: ["A"] }]);
    expect(f.src.read.matchKeys).not.toHaveBeenCalled();
  });
});

describe("readGuideToday·readGuideRound·readGuideOwners — 화면 읽기", () => {
  it("담당 범위 밖 업체는 오늘 목록과 바퀴 표에 나오지 않는다", async () => {
    const f = fake({
      companies: [company(1), company(2, { readers: ["u2"] })],
      matches: [match("b:1", "A"), match("b:2", "A")],
      days: [sheet("김담당", { rows: [listRow("b:1"), listRow("b:2")] })],
    });
    const scope = { kind: "reader", readerId: "u1" } as const;
    const today = await readGuideToday(scope, { owner: null }, NOW, f.deps);
    expect(today.rows.map((r) => r.customerKey)).toEqual(["b:1"]);
    expect(today.round).toMatchObject({ total: 1 });
    const round = await readGuideRound(scope, { owner: null }, NOW, f.deps);
    expect(round.rows.map((r) => r.customerKey)).toEqual(["b:1"]);
    expect(round.round).toMatchObject({ total: 1 });
  });

  it("옛 열쇠로 적힌 줄은 지금 업체로 한 번만 보이고, 전화번호는 p: 열쇠에서 읽는다", async () => {
    const alias = "b:9";
    const f = fake({
      companies: [company(1, { aliases: [alias, "p:01011112222"] }), company(2)],
      matches: [match("b:1", "A"), match("b:2", "A")],
      days: [sheet("김담당", { rows: [listRow(alias), listRow("b:404"), listRow("b:1"), listRow("b:2")] })],
    });
    const view = await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(view.rows.map((r) => [r.customerKey, r.phone])).toEqual([
      ["b:1", "01011112222"],
      ["b:2", null],
    ]);
  });

  it("본 열쇠의 줄이 있으면 먼저 나온 옛 열쇠의 줄보다 그 줄을 보인다", async () => {
    const alias = "b:9";
    const f = fake({
      companies: [company(1, { aliases: [alias], owner: "나담당" })],
      matches: [match("b:1", "A"), match("b:1", "B")],
      days: [
        sheet("가담당", { rows: [listRow(alias, ["B"])], later: [{ key: alias, on: "2026-03-10" }] }),
        sheet("나담당", { rows: [listRow("b:1", ["A"])], later: [{ key: "b:1", on: "2026-03-05" }] }),
      ],
    });
    const view = await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(view.rows.map((r) => [r.customerKey, r.policies.map((p) => p.bucketKey)])).toEqual([["b:1", ["A"]]]);
  });

  it("전화번호를 같이 쓰는 다른 업체의 오늘 줄·예정일·빈 줄은 이 업체에 붙지 않는다", async () => {
    const phone = "p:01011112222";
    const own = company(1, { aliases: [phone], owner: "나담당" });
    const other = company(2, { customerKey: phone, companyName: "다른상사", owner: "가담당", readers: ["u2"] });
    const read = async (days: GuideDayRow[], companies: Company[], scope: DeadlineScope) => {
      const f = fake({ companies, matches: [match("b:1", "A"), match(phone, "B"), match("b:2", "B")], days });
      return {
        today: (await readGuideToday(scope, { owner: null }, NOW, f.deps)).rows.map((r) => r.customerKey),
        round: (await readGuideRound(scope, { owner: null }, NOW, f.deps)).rows.map((r) => [r.customerKey, r.status, r.nextOn]),
      };
    };
    const reader: DeadlineScope = { kind: "reader", readerId: "u1" };
    const mine = sheet("나담당", { later: [{ key: "b:1", on: "2026-03-10" }] });
    // 남의 업체는 읽는 범위 밖이라 번호의 주인을 알 수 없다.
    expect(await read([sheet("가담당", { rows: [listRow(phone, ["B"])] }), mine], [own, other], reader)).toEqual({
      today: [],
      round: [["b:1", "waiting", "2026-03-10"]],
    });
    expect(await read([sheet("가담당", { later: [{ key: phone, on: "2026-03-05" }] }), sheet("나담당")], [own, other], reader)).toEqual({
      today: [],
      round: [["b:1", "waiting", null]],
    });
    expect(await read([sheet("가담당", { empty: [phone] }), mine], [own, other], reader)).toMatchObject({ round: [["b:1", "waiting", "2026-03-10"]] });
    // 전체를 볼 때도 번호의 주인이 낮에 사업자번호로 바뀌었으면 먼저 나온 업체가 가져가지 않는다.
    const moved = { ...other, customerKey: "b:2", aliases: [phone] };
    expect(await read([sheet("가담당", { rows: [listRow(phone, ["B"])] }), mine], [own, moved], { kind: "all" })).toEqual({
      today: [],
      round: [["b:2", "waiting", null], ["b:1", "waiting", "2026-03-10"]],
    });
  });

  it("업체 상태 여섯 갈래와 바퀴 숫자", async () => {
    const companies = [1, 2, 3, 4, 5, 6, 7, 9].map((n) => company(n)).concat(company(8, { owner: "" }));
    const f = fake({
      companies,
      matches: companies.map((c) => match(c.customerKey, "A")),
      days: [
        sheet("김담당", {
          rows: [listRow("b:1"), listRow("b:7"), listRow("b:9")],
          later: [{ key: "b:4", on: "2026-03-10" }],
          empty: ["b:5"],
        }),
      ],
      states: new Map([
        ["b:1", stateOf({ openSince: "2026-02-27" })],
        ["b:2", stateOf({ guidedOn: "2026-02-24", lastContact: "2026-02-24" })],
        ["b:3", stateOf({ nextContact: "2026-03-05" })],
        ["b:7", stateOf({ guidedOn: TODAY, lastContact: TODAY, nextContact: "2026-03-05" })],
        ["b:9", stateOf({ guidedOn: "2026-02-25", lastContact: "2026-02-25", nextContact: TODAY })],
      ]),
    });
    const expected = { startedOn: "2026-02-23", endsOn: "2026-03-20", total: 7, done: 3, waiting: 3, empty: 1, late: 1, lateDays: 0 };
    const view = await readGuideRound({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(view.round).toEqual(expected);
    expect(view.rows.map((r) => [r.customerKey, r.status, r.nextOn])).toEqual([
      ["b:1", "today", TODAY],
      ["b:9", "today", TODAY],
      ["b:3", "waiting", "2026-03-05"],
      ["b:4", "waiting", "2026-03-10"],
      ["b:6", "waiting", null],
      ["b:7", "done", "2026-03-05"],
      ["b:2", "done", null],
      ["b:5", "empty", null],
    ]);
    const today = await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(today.round).toEqual(expected);
    expect(today.rows.map((r) => [r.customerKey, r.handledToday])).toEqual([
      ["b:1", false],
      ["b:7", true],
      ["b:9", false],
    ]);
  });

  it("안내한 정책 이름 — 안내 전(found)은 빼고, 본 열쇠와 별칭의 같은 정책은 한 번", async () => {
    const alias = "p:01011112222";
    const f = fake({
      companies: [company(1, { aliases: [alias] })],
      stages: [
        stageRow(alias, "B", { title: "옛 열쇠 B", ownerName: "업체1" }),
        stageRow("b:1", "A"),
        stageRow("b:1", "B"),
        stageRow("b:1", "C", { stage: "found" }),
      ],
      days: [sheet("김담당")],
    });
    const view = await readGuideRound({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(view.rows[0].guided).toEqual(["공고 A", "공고 B"]);
    expect(f.src.read.matchKeys).not.toHaveBeenCalled();
  });

  it("번호 주인이 바뀐 옛 줄과 상호가 비슷한 다른 업체의 줄은 이 업체의 안내로 치지 않는다", async () => {
    const alias = "p:01011112222";
    const f = fake({
      companies: [company(1, { aliases: [alias], companyName: "㈜한빛테크" })],
      stages: [
        stageRow(alias, "A", { title: "남의 안내", ownerName: "다른상사" }),
        stageRow(alias, "B", { title: "비슷한 상호", ownerName: "한빛" }),
        stageRow(alias, "B", { title: "지금 상호", ownerName: "한빛테크" }),
        stageRow(alias, "C", { title: "지점 안내", ownerName: "한빛테크부산지점" }),
      ],
      days: [sheet("김담당")],
    });
    const view = await readGuideRound({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(view.rows[0].guided).toEqual(["지금 상호"]);
  });

  it("쉬는 날은 목록을 읽지 않고 다음 영업일을, 목록을 만들기 전 영업일은 오늘을 알려 준다", async () => {
    const f = fake();
    const off = await readGuideToday({ kind: "all" }, { owner: null }, at("2026-03-01"), f.deps);
    expect(off).toEqual({ dateKey: "2026-03-01", dayOff: true, ready: false, nextListOn: TODAY, owners: ["김담당"], offDays: [], rows: [], round: null });
    const offRound = await readGuideRound({ kind: "all" }, { owner: null }, at("2026-03-01"), f.deps);
    expect(offRound).toEqual({ dateKey: "2026-03-01", owners: ["김담당"], round: null, rows: [] });
    expect(f.src.days).not.toHaveBeenCalled();

    const before = await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(before).toEqual({ dateKey: TODAY, dayOff: false, ready: false, nextListOn: TODAY, owners: ["김담당"], offDays: [], rows: [], round: null });
  });

  it("평일 공휴일은 offDays 로 내려가 화면이 서버와 같은 달력을 쓴다 — 주말은 싣지 않는다", async () => {
    const holiday = (dateKey: string) => isDayOff(dateKey) || ["2026-03-06", "2026-03-07"].includes(dateKey);
    const view = await readGuideToday({ kind: "all" }, { owner: null }, NOW, { src: fake().src, isDayOff: holiday });
    expect(view.offDays).toEqual(["2026-03-06"]);
  });

  it("판정이 사라진 정책은 빠지고, 정책 칸은 지금 단계를 싣는다", async () => {
    const f = fake({
      stages: [stageRow("b:1", "B", { version: 3 })],
      days: [sheet("김담당", { rows: [listRow("b:1", ["B", "Z", "A"])] })],
    });
    const view = await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(view).toMatchObject({ ready: true, nextListOn: "2026-03-03" });
    expect(view.rows[0].policies.map((p) => [p.bucketKey, p.state, p.stage, p.decision, p.version])).toEqual([
      ["B", "follow", "guided", null, 3],
      ["A", "new", null, null, 0],
    ]);
    expect(view.rows[0].policies[0]).toMatchObject({ title: "공고 B", amountText: "1억 원", tier: "high", applyEnd: null, dDay: null });
    expect(view.rows[0].policies[0]).not.toHaveProperty("repAnnouncementId");
    expect(f.src.read.buckets).toHaveBeenCalledWith(["B", "Z", "A"]);
  });

  it("다시 도전한 정책만 까닭과 담당자를 싣는다 — 그 뒤에 고객이 답한 줄에는 싣지 않는다", async () => {
    const answered = new Date("2026-02-27T02:00:00Z");
    const decided = { stage: "decided", decision: "go", decisionReason: "서류를 보완하면 됩니다", decidedBy: "김컨설", decidedAt: answered };
    const f = fake({
      stages: [
        stageRow("b:1", "A", { ...decided, retriedAt: new Date(answered) }),
        stageRow("b:1", "B", { ...decided, retriedAt: new Date("2026-02-20T02:00:00Z") }),
      ],
      days: [sheet("김담당", { rows: [listRow("b:1", ["A", "B"])] })],
    });
    const [retried, told] = (await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps)).rows[0].policies;
    expect(retried.retry).toEqual({ reason: "서류를 보완하면 됩니다", by: "김컨설" });
    expect(told.retry).toBeNull();
    expect(retried).not.toHaveProperty("decisionReason");
    expect(told).not.toHaveProperty("decisionReason");
  });

  it("담당 거르기 — 고른 담당의 줄과 숫자만 보이고 담당 목록은 그대로", async () => {
    const f = fake({
      companies: [company(1, { owner: "가담당" }), company(2, { owner: "나담당" })],
      matches: [match("b:1", "A"), match("b:2", "A")],
      days: [sheet("나담당", { rows: [listRow("b:2")] }), sheet("가담당", { rows: [listRow("b:1")] })],
    });
    const all = await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(all.rows.map((r) => r.customerKey)).toEqual(["b:1", "b:2"]);
    const one = await readGuideToday({ kind: "all" }, { owner: "나담당" }, NOW, f.deps);
    expect(one.rows.map((r) => r.customerKey)).toEqual(["b:2"]);
    expect(one.round).toMatchObject({ total: 1 });
    expect(one.owners).toEqual(["가담당", "나담당"]);
    const none = await readGuideToday({ kind: "all" }, { owner: "없는담당" }, NOW, f.deps);
    expect(none).toMatchObject({ ready: false, rows: [], round: null, nextListOn: TODAY });
  });

  it("범위 밖 담당 이름을 고르면 그 담당의 목록이 있는지도 알리지 않는다", async () => {
    const f = fake({
      companies: [company(1, { owner: "가담당" }), company(2, { owner: "나담당", readers: ["u2"] })],
      days: [sheet("가담당", { rows: [listRow("b:1")] }), sheet("나담당", { rows: [listRow("b:2")] })],
    });
    const view = await readGuideToday({ kind: "reader", readerId: "u1" }, { owner: "나담당" }, NOW, f.deps);
    expect(view).toMatchObject({ ready: false, owners: ["가담당"], rows: [], round: null });
  });

  it("낮에 담당이 없어지거나 목록이 없는 담당으로 옮긴 업체는 오늘 목록과 숫자 양쪽에서 함께 빠진다", async () => {
    const f = fake({
      companies: [company(1), company(2, { owner: "" }), company(3, { owner: "새담당" })],
      matches: ["b:1", "b:2", "b:3"].map((key) => match(key, "A")),
      days: [sheet("김담당", { rows: [listRow("b:1"), listRow("b:2"), listRow("b:3")] })],
    });
    const today = await readGuideToday({ kind: "all" }, { owner: null }, NOW, f.deps);
    expect(today.rows.map((r) => r.customerKey)).toEqual(["b:1"]);
    expect(today.round).toMatchObject({ total: 1 });
    const owners = await readGuideOwners({ kind: "all" }, NOW, f.deps);
    expect(owners.rows).toMatchObject([{ owner: "김담당", today: 1, companies: 1 }]);
    expect(owners.unassigned).toEqual([{ customerKey: "b:2", companyName: expect.any(String) }]);
  });

  it("담당자별 현황은 모두 볼 수 있는 사람만 — 담당자 없는 업체는 따로", async () => {
    const f = fake({
      companies: [company(1), company(2), company(3, { owner: "", companyName: "하늘" }), company(4, { owner: "", companyName: "가람" })],
      days: [sheet("김담당", { rows: [listRow("b:1"), listRow("b:2")] })],
      states: new Map([["b:2", stateOf({ lastContact: TODAY, guidedOn: TODAY })]]),
    });
    await expect(readGuideOwners({ kind: "reader", readerId: "u1" }, NOW, f.deps)).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
      message: "담당자별 현황은 관리자만 볼 수 있습니다.",
    });
    const view = await readGuideOwners({ kind: "all" }, NOW, f.deps);
    expect(view.rows).toHaveLength(1);
    expect(view.rows[0]).toMatchObject({ owner: "김담당", companies: 2, today: 2, handledToday: 1, round: { total: 2, done: 1 } });
    expect(view.unassigned).toEqual([
      { customerKey: "b:4", companyName: "가람" },
      { customerKey: "b:3", companyName: "하늘" },
    ]);
    expect(f.src.stages).not.toHaveBeenCalled();
    expect(f.src.read.matchKeys).not.toHaveBeenCalled();
  });
});

describe("readGuideSaveBody — 본문 해석", () => {
  const body = { customerKey: "b:1", version: 0, reached: true, answers: [{ bucketKey: " A ", answer: "hold", version: 0 }] };

  it("바른 본문 — 공고 열쇠는 다듬고, 신청 안 함이 아니면 까닭은 비운다", () => {
    expect(readGuideSaveBody({ ...body, answers: [{ ...body.answers[0], reason: "기타" }] })).toEqual({
      customerKey: "b:1",
      version: 0,
      reached: true,
      answers: [{ bucketKey: "A", answer: "hold", reason: null, version: 0 }],
      nextContact: null,
    });
  });

  it("틀린 본문은 400", () => {
    const one = body.answers[0];
    const wrong: [unknown, string][] = [
      [null, GUIDE_BAD_BODY_MESSAGE],
      [{ ...body, customerKey: "x" }, GUIDE_BAD_BODY_MESSAGE],
      [{ ...body, version: -1 }, GUIDE_BAD_BODY_MESSAGE],
      [{ ...body, reached: "true" }, GUIDE_BAD_BODY_MESSAGE],
      [{ ...body, reached: false }, GUIDE_BAD_BODY_MESSAGE],
      [{ ...body, answers: [one, { ...one, bucketKey: "A" }] }, GUIDE_BAD_BODY_MESSAGE],
      [{ ...body, answers: Array.from({ length: 21 }, (_, i) => ({ ...one, bucketKey: `k${i}` })) }, GUIDE_BAD_BODY_MESSAGE],
      [{ ...body, answers: [{ ...one, answer: "maybe" }] }, GUIDE_BAD_BODY_MESSAGE],
      [{ ...body, answers: [{ ...one, answer: "no" }] }, "신청하지 않는 까닭을 골라 주세요."],
      [{ ...body, nextContact: "2026-02-30" }, GUIDE_BAD_DATE_MESSAGE],
    ];
    for (const [value, message] of wrong) {
      expect(() => readGuideSaveBody(value)).toThrowError(expect.objectContaining({ status: 400, code: "BAD_REQUEST", message }));
    }
  });
});

describe("saveGuide — 통화 결과 저장", () => {
  it("담당이 아니면 403(없는 업체도 같은 403), 담당 확인을 지났는데 업체가 없으면 404", async () => {
    const f = fake();
    for (const customerKey of ["b:1", "b:404"]) {
      await expect(saveGuide(input({ customerKey }), OTHER, NOW, f.save)).rejects.toMatchObject({
        status: 403,
        code: "FORBIDDEN",
        message: NOT_ASSIGNED_MESSAGE,
      });
    }
    f.save.isAssigned.mockReturnValue(true);
    await expect(saveGuide(input({ customerKey: "b:404" }), OTHER, NOW, f.save)).rejects.toMatchObject({
      status: 404,
      message: "고객사를 찾지 못했습니다.",
    });
    expect(f.save.commit).not.toHaveBeenCalled();
  });

  it("이 업체에 맞지 않는 공고는 404", async () => {
    const f = fake();
    await expect(saveGuide(input({ answers: [answer("Z", "hold")] }), CONSULTANT, NOW, f.save)).rejects.toMatchObject({
      status: 404,
      message: "이 고객사에 맞는 정책이 아닙니다.",
    });
    expect(f.save.commit).not.toHaveBeenCalled();
  });

  it("연락 상태 판·단계 판이 다르거나 이미 끝난 정책이면 409", async () => {
    const conflict = { status: 409, code: "CONFLICT", message: GUIDE_CONFLICT_MESSAGE };
    const moved = fake({ states: new Map([["b:1", stateOf({}, 2)]]) });
    await expect(saveGuide(input({ version: 1 }), CONSULTANT, NOW, moved.save)).rejects.toMatchObject(conflict);

    const staged = fake({ stages: [stageRow("b:1", "A", { version: 2 })] });
    await expect(saveGuide(input({ answers: [answer("A", "hold", 1)] }), CONSULTANT, NOW, staged.save)).rejects.toMatchObject(conflict);

    const excluded = fake({ stages: [stageRow("b:1", "A", { stage: "decided", decision: "exclude" })] });
    await expect(saveGuide(input({ answers: [answer("A", "hold", 1)] }), CONSULTANT, NOW, excluded.save)).rejects.toMatchObject(conflict);

    const applied = fake({ stages: [stageRow("b:1", "A", { stage: "submitted" })] });
    await expect(saveGuide(input({ answers: [answer("A", "hold", 1)] }), CONSULTANT, NOW, applied.save)).rejects.toMatchObject(conflict);

    const dismissed = fake({
      dismissals: [{ customerKey: "b:1", bucketKey: "A", reason: "기타", byUserId: null, byName: "김컨설", createdAt: NOW }],
    });
    await expect(saveGuide(input(), CONSULTANT, NOW, dismissed.save)).rejects.toMatchObject(conflict);

    for (const f of [moved, staged, excluded, applied, dismissed]) expect(f.save.commit).not.toHaveBeenCalled();
  });

  it("통화했는데 답이 하나도 없으면 400", async () => {
    const f = fake();
    await expect(saveGuide(input({ answers: [] }), CONSULTANT, NOW, f.save)).rejects.toMatchObject({
      status: 400,
      message: "알려 준 정책의 고객 답을 하나 이상 고르세요.",
    });
    expect(f.save.commit).not.toHaveBeenCalled();
  });

  it("안내할 정책이 없으면 답 없이 저장된다", async () => {
    const f = fake({ matches: [] });
    const result = await saveGuide(input({ answers: [] }), CONSULTANT, NOW, f.save);
    expect(result).toEqual({
      customerKey: "b:1",
      version: 1,
      state: { nextContact: null, lastContact: TODAY, guidedOn: TODAY, openSince: null, missed: 0 },
      progressFailed: [],
    });
    expect(f.save.commit).toHaveBeenCalledWith(expect.objectContaining({ answers: [], version: 0 }));
  });

  it("답하지 않은 답 대기 정책이 있으면 「신청 안 함」만 남겨도 다시 연락일이 잡힌다", async () => {
    const f = fake({ stages: [stageRow("b:1", "B")] });
    const result = await saveGuide(input({ answers: [answer("A", "no")] }), CONSULTANT, NOW, f.save);
    expect(result.state.nextContact).toBe("2026-03-05");
    expect(f.save.commit.mock.calls[0][0].answers).toEqual([{ ...answer("A", "no"), stage: null }]);
  });

  it("답을 기다리는 정책의 마감이 다음 연락일보다 이르면 마감 전 영업일로 당긴다 — 「신청 안 함」 정책의 마감은 보지 않는다", async () => {
    const buckets = [bucket("A", { applyEnd: new Date("2026-03-04T05:00:00Z") }), bucket("B")];
    const save = async (answers: GuideAnswerInput[], over: Parameters<typeof fake>[0] = {}) =>
      (await saveGuide(input({ answers }), CONSULTANT, NOW, fake({ buckets, ...over }).save)).state.nextContact;
    expect(await save([answer("A", "hold"), answer("B", "hold")])).toBe("2026-03-03");
    expect(await save([answer("A", "no"), answer("B", "hold")])).toBe("2026-03-05");
    // 오늘 묻지 않은 답 대기 정책의 마감도 지킨다.
    expect(await save([answer("B", "no")], { stages: [stageRow("b:1", "A")] })).toBe("2026-03-03");
  });

  describe("미룬 정책이 있는 고객사", () => {
    const later = (bucketKey: string, dateKey: string, over: Partial<GuideStageRow> = {}) =>
      stageRow("b:1", bucketKey, { followUpAt: at(dateKey), ...over });
    const nextOf = async (stages: GuideStageRow[], over: Partial<GuideSaveInput> = {}, world: Parameters<typeof fake>[0] = {}) =>
      (await saveGuide(input({ answers: [answer("A", "no")], ...over }), CONSULTANT, NOW, fake({ stages, ...world }).save)).state;

    it("다른 정책만 답해도 정해 둔 「다시 볼 날」이 고객사 날짜로 남는다", async () => {
      // 아직 안내하지 않은 정책을 미뤘다 — 날짜가 사라지면 이 고객사를 다시 볼 날이 없다.
      expect(await nextOf([later("B", "2026-03-16", { stage: "found" })])).toMatchObject({ nextContact: "2026-03-16", guidedOn: TODAY });
      // 답을 기다리는 정책을 미뤘다 — 3영업일 뒤로 당기지 않는다.
      expect((await nextOf([later("B", "2026-03-16")])).nextContact).toBe("2026-03-16");
    });

    it("고객이 답한 정책의 다음 연락일과 미룬 날 가운데 이른 날로 잡는다", async () => {
      const hold = { answers: [answer("A", "hold")] };
      expect((await nextOf([later("B", "2026-03-16")], hold)).nextContact).toBe("2026-03-05");
      expect((await nextOf([later("B", "2026-03-04")], hold)).nextContact).toBe("2026-03-04");
      expect((await nextOf([later("B", "2026-03-04")], { reached: false, answers: [] }, { states: new Map([["b:1", stateOf({ missed: 2 }, 0)]]) })).nextContact).toBe("2026-03-04");
    });

    it("담당자가 직접 고른 날이 먼저다", async () => {
      expect((await nextOf([later("B", "2026-03-16")], { nextContact: "2026-03-20" })).nextContact).toBe("2026-03-20");
    });

    it("오늘 답한 정책·지난 날·끝났거나 마감이 지난 정책의 날짜는 쓰지 않는다", async () => {
      expect((await nextOf([later("A", "2026-03-04", { version: 1 })], { answers: [{ ...answer("A", "no"), version: 1 }] })).nextContact).toBeNull();
      expect((await nextOf([later("B", "2026-02-27", { stage: "found" })])).nextContact).toBeNull();
      expect((await nextOf([later("B", "2026-03-16", { stage: "applied" })])).nextContact).toBeNull();
      const buckets = [bucket("A"), bucket("B", { applyEnd: new Date("2026-02-27T05:00:00Z") })];
      expect((await nextOf([later("B", "2026-03-16")], {}, { buckets })).nextContact).toBeNull();
    });
  });

  it("저장하기 전 연락 상태는 통화에서 읽은 약속을 합치기 전 값으로 넘기고, 고객사의 열쇠를 함께 넘긴다", async () => {
    const alias = "p:01011112222";
    const f = fake({ companies: [company(1, { aliases: [alias] })] });
    const stored = { ...EMPTY_GUIDE_STATE, lastContact: "2026-02-20", missed: 1 };
    const merged = { customerKey: "b:1", state: { ...stored, nextContact: "2026-03-10" }, version: 0, staleKeys: [] };
    f.src.states.mockResolvedValueOnce([Object.assign(merged, { stored })]);
    await saveGuide(input(), CONSULTANT, NOW, f.save);
    expect(f.save.commit.mock.calls[0][0]).toMatchObject({ before: stored, aliases: ["b:1", alias] });
  });

  it("옛 열쇠로 저장해도 본 열쇠로 쓰고, 합쳐 읽은 옛 줄을 지우라고 넘긴다", async () => {
    const alias = "p:01011112222";
    const f = fake({
      companies: [company(1, { aliases: [alias] })],
      states: new Map([[alias, stateOf({ openSince: "2026-02-27" })]]),
    });
    const result = await saveGuide(input({ customerKey: alias }), CONSULTANT, NOW, f.save);
    expect(result.customerKey).toBe("b:1");
    expect(f.save.commit).toHaveBeenCalledWith(expect.objectContaining({ customerKey: "b:1", companyName: "업체1", staleKeys: [{ customerKey: alias, ownerName: "" }], actor: CONSULTANT, now: NOW }));
  });

  it("오늘 목록에 오른 정책이 낮에 모두 끝나면 답 없이 저장된다 — 목록 밖 정책은 묻지 않는다", async () => {
    const dismissals = [{ customerKey: "b:1", bucketKey: "A", reason: "기타", byUserId: null, byName: "김컨설", createdAt: NOW }];
    const alias = "b:9";
    for (const over of [{ dismissals }, { matches: [match("b:1", "B")] }]) {
      for (const key of ["b:1", alias]) {
        const f = fake({ companies: [company(1, { aliases: [alias] })], days: [sheet("김담당", { rows: [listRow(key, ["A"])] })], ...over });
        const result = await saveGuide(input({ answers: [] }), CONSULTANT, NOW, f.save);
        expect(result.state).toMatchObject({ guidedOn: TODAY, lastContact: TODAY });
      }
    }
  });

  it("오늘 목록에서 본 열쇠의 줄을 옛 열쇠의 줄보다 먼저 쓰고, 전화번호로 적힌 줄은 그 번호가 본 열쇠인 업체만 쓴다", () => {
    const phone = "p:01011112222";
    const days = [sheet("가담당", { rows: [listRow("b:9", ["B"]), listRow(phone, ["C"])] }), sheet("나담당", { rows: [listRow("b:1", ["A"])] })];
    expect(listedBucketKeys(days, { customerKey: "b:1", aliases: ["b:9"] })).toEqual(["A"]);
    expect(listedBucketKeys(days.slice(0, 1), { customerKey: "b:1", aliases: ["b:9"] })).toEqual(["B"]);
    expect(listedBucketKeys(days.slice(0, 1), { customerKey: "b:1", aliases: [phone] })).toBeNull();
    expect(listedBucketKeys(days, { customerKey: phone, aliases: [] })).toEqual(["C"]);
    expect(listedBucketKeys(days, { customerKey: "b:3", aliases: [] })).toBeNull();
  });

  it("전화번호를 같이 쓰는 다른 업체만 오늘 목록에 있으면, 이 업체는 답 없이 끝낼 수 없다", async () => {
    const phone = "p:01011112222";
    const f = fake({ companies: [company(1, { aliases: [phone] })], days: [sheet("가담당", { rows: [listRow(phone, ["Z"])] })] });
    await expect(saveGuide(input({ answers: [] }), CONSULTANT, NOW, f.save)).rejects.toMatchObject({ status: 400 });
    expect(f.save.commit).not.toHaveBeenCalled();
  });

  it("오늘 목록에 열린 정책이 남아 있거나 오늘 목록에 없는 업체면 답이 있어야 한다", async () => {
    const open = fake({ days: [sheet("김담당", { rows: [listRow("b:1", ["A"])] })] });
    const unlisted = fake({ days: [sheet("김담당", { rows: [listRow("b:2", ["Z"])] })] });
    for (const f of [open, unlisted]) {
      await expect(saveGuide(input({ answers: [] }), CONSULTANT, NOW, f.save)).rejects.toMatchObject({ status: 400 });
      expect(f.save.commit).not.toHaveBeenCalled();
    }
  });

  it("신청하기로 함은 결과를 저장한 뒤 업무 현황에 올리고, 이미 올린 정책은 다시 부르지 않는다", async () => {
    const f = fake({
      progress: [{ customerKey: "b:1", bucketKey: "B", trackId: "t", byUserId: "u1", byName: "김컨설", via: "web", createdAt: NOW }],
      stages: [stageRow("b:1", "B")],
    });
    await saveGuide(input({ answers: [answer("A", "go"), answer("B", "go", 1)] }), CONSULTANT, NOW, f.save);
    expect(f.calls).toEqual(["commit", "start A"]);
    expect(f.save.startProgress).toHaveBeenCalledWith({ customerKey: "b:1", bucketKey: "A", actor: CONSULTANT });
  });

  it("전화번호를 같이 쓰는 다른 업체가 이미 올렸거나 해당 없음으로 둔 정책도 이 업체 것으로 저장하고 올린다", async () => {
    const phone = "p:01011112222";
    const f = fake({
      companies: [company(1, { aliases: [phone] })],
      progress: [{ customerKey: phone, bucketKey: "A", trackId: "t", byUserId: "u1", byName: "김컨설", via: "web", createdAt: NOW }],
      dismissals: [{ customerKey: phone, bucketKey: "A", reason: "기타", byUserId: "u1", byName: "김컨설", createdAt: NOW }],
    });
    await saveGuide(input({ answers: [answer("A", "go")] }), CONSULTANT, NOW, f.save);
    expect(f.save.startProgress).toHaveBeenCalledWith({ customerKey: "b:1", bucketKey: "A", actor: CONSULTANT });
  });

  it("전화번호를 같이 쓰는 지점의 단계 줄은 상호가 서로를 품어도 보지도 덮지도 않는다", async () => {
    const phone = "p:01011112222";
    const main = company(1, { customerKey: phone, companyName: "가나상사" });
    const branch = company(2, { aliases: [phone], companyName: "가나상사 부산지점" });
    const f = fake({
      companies: [main, branch],
      matches: [match(phone, "A"), match("b:2", "A")],
      stages: [stageRow(phone, "A", { ownerName: "가나상사", version: 3 })],
    });
    await saveGuide(input({ customerKey: "b:2" }), CONSULTANT, NOW, f.save);
    expect(f.save.commit.mock.calls[0][0]).toMatchObject({ customerKey: "b:2", answers: [{ bucketKey: "A", stage: null }] });

    await saveGuide(input({ customerKey: phone, answers: [answer("A", "hold", 3)] }), CONSULTANT, NOW, f.save);
    expect(f.save.commit.mock.calls[1][0].answers[0].stage).toMatchObject({ ownerName: "가나상사", version: 3 });
  });

  it("상호가 없는 전화번호 업체도 제가 남긴 단계 줄을 다시 읽어 이어 저장한다", async () => {
    const phone = "p:01011112222";
    const f = fake({ companies: [company(1, { customerKey: phone, companyName: "" })], matches: [match(phone, "A")] });
    await saveGuide(input({ customerKey: phone }), CONSULTANT, NOW, f.save);
    await saveGuide(input({ customerKey: phone, version: 1, answers: [answer("A", "hold", 1)] }), CONSULTANT, NOW, f.save);
    expect(f.save.commit.mock.calls[1][0].answers[0].stage).toMatchObject({ customerKey: phone, version: 1 });
  });

  it("저장이 판 번호로 거절되면 업무 현황에 아무것도 올리지 않는다", async () => {
    const f = fake();
    f.save.commit.mockRejectedValueOnce(new DeadlineProgressError(409, "CONFLICT", GUIDE_CONFLICT_MESSAGE));
    await expect(saveGuide(input({ answers: [answer("A", "go")] }), CONSULTANT, NOW, f.save)).rejects.toMatchObject({ status: 409 });
    expect(f.save.startProgress).not.toHaveBeenCalled();
  });

  it("업무 현황에 올리지 못한 정책은 알려 주고, 나머지는 올리며, 다시 저장하면 그 정책만 다시 올린다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const f = fake();
    f.save.startProgress.mockRejectedValueOnce(new Error("비밀 값이 든 오류"));
    const first = await saveGuide(input({ answers: [answer("A", "go"), answer("B", "go")] }), CONSULTANT, NOW, f.save);
    expect(first).toMatchObject({ version: 1, progressFailed: ["A"] });
    expect(f.calls).toEqual(["commit", "start B"]);
    expect(JSON.stringify(log.mock.calls)).not.toContain("비밀");

    const again = await saveGuide(input({ version: 1, answers: [answer("A", "go", 1), answer("B", "go", 1)] }), CONSULTANT, NOW, f.save);
    expect(again.progressFailed).toEqual([]);
    expect(f.calls).toEqual(["commit", "start B", "commit", "start A"]);
  });

  it("전화를 안 받으면 1·2·3·4번째마다 다시 잡고, 같은 날 두 번 눌러도 한 번으로 센다", async () => {
    const f = fake();
    const missedOn = (dateKey: string, version: number) =>
      saveGuide(input({ reached: false, answers: [], version }), CONSULTANT, at(dateKey), f.save);
    expect((await missedOn("2026-03-02", 0)).state).toMatchObject({ missed: 1, nextContact: "2026-03-03", guidedOn: null });
    expect((await missedOn("2026-03-02", 1)).state).toMatchObject({ missed: 1, nextContact: "2026-03-03" });
    expect((await missedOn("2026-03-03", 2)).state).toMatchObject({ missed: 2, nextContact: "2026-03-05" });
    expect((await missedOn("2026-03-05", 3)).state).toMatchObject({ missed: 3, nextContact: "2026-03-12" });
    expect((await missedOn("2026-03-12", 4)).state).toMatchObject({ missed: 4, nextContact: "2026-03-19", lastContact: "2026-03-12" });
  });

  it("오늘 통화한 결과를 저장한 뒤 「안 받음」으로 바꾸면 409", async () => {
    const f = fake();
    await saveGuide(input(), CONSULTANT, NOW, f.save);
    await expect(saveGuide(input({ reached: false, answers: [], version: 1 }), CONSULTANT, NOW, f.save)).rejects.toMatchObject({
      status: 409,
      message: "오늘 통화에서 들은 고객 답이 이미 저장돼 있습니다.",
    });
    expect(f.save.commit).toHaveBeenCalledTimes(1);
  });

  it("직접 고른 날은 내일부터 1년(366일) 안의 영업일만 받는다", async () => {
    for (const nextContact of ["2026-03-07", TODAY, "2026-02-27", "2027-03-04"]) {
      const f = fake();
      await expect(saveGuide(input({ nextContact }), CONSULTANT, NOW, f.save)).rejects.toMatchObject({
        status: 400,
        message: GUIDE_BAD_DATE_MESSAGE,
      });
      expect(f.save.commit).not.toHaveBeenCalled();
    }
    for (const nextContact of ["2026-03-03", "2027-03-03"]) {
      const result = await saveGuide(input({ nextContact }), CONSULTANT, NOW, fake().save);
      expect(result.state.nextContact).toBe(nextContact);
    }
  });
});

describe("handleGuideGet — 읽기 통로", () => {
  const all = () => ({ kind: "all" }) as const;
  const get = (query: string, f = fake(), scopeOf: Parameters<typeof handleGuideGet>[1] = all) =>
    handleGuideGet(new URLSearchParams(query), scopeOf, { now: NOW, src: f.src, isDayOff });

  it("보기 셋과 요청한 범위를 넘긴다", async () => {
    const scopeOf = vi.fn(all);
    expect(await get("", fake(), scopeOf)).toMatchObject({ status: 200, body: { success: true, data: { ready: false } } });
    expect(await get("view=round&scope=mine", fake(), scopeOf)).toMatchObject({ status: 200, body: { data: { rows: [] } } });
    expect(await get("view=owners&scope=all", fake(), scopeOf)).toMatchObject({ status: 200, body: { data: { unassigned: [] } } });
    expect(scopeOf.mock.calls.map((c) => c)).toEqual([[null], ["mine"], ["all"]]);
  });

  it("모르는 view·scope, 너무 긴 담당 이름은 400", async () => {
    for (const query of ["view=list", "scope=team", `owner=${"가".repeat(61)}`]) {
      expect(await get(query)).toMatchObject({ status: 400, body: { success: false, error: { code: "BAD_REQUEST" } } });
    }
  });

  it("DeadlineReadError 는 그대로, 그 밖은 500 — 로그에는 오류 이름만", async () => {
    const denied = () => {
      throw new DeadlineReadError(403, "FORBIDDEN", "권한이 없습니다.");
    };
    expect(await get("", fake(), denied)).toEqual({
      status: 403,
      body: { success: false, error: { code: "FORBIDDEN", message: "권한이 없습니다." } },
    });

    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const f = fake();
    f.src.companies.mockRejectedValueOnce(new TypeError("업체1 연결 실패"));
    expect(await get("", f)).toEqual({
      status: 500,
      body: { success: false, error: { code: "INTERNAL", message: "오늘 연락할 고객사를 불러오지 못했습니다. 잠시 후 다시 시도하세요." } },
    });
    expect(log).toHaveBeenCalledWith("[policy-guide] 읽기 실패", "TypeError");
  });
});

describe("긴 돌림", () => {
  // 한 번에 3건까지 말하니 1건은 모두 거절하면 안내할 정책이 남지 않고, 4건은 남는다.
  it.each([1, 4])("업체 80곳(담당 1명·업체마다 정책 %i건)을 20영업일 동안 날마다 만들고 저장하면 모두 한 번씩 안내한다", async (count) => {
    const keys = ["A", "B", "C", "D"].slice(0, count);
    const companies = Array.from({ length: 80 }, (_, i) => company(i + 1));
    const f = fake({
      companies,
      buckets: keys.map((k) => bucket(k)),
      matches: companies.flatMap((c) => keys.map((k) => match(c.customerKey, k))),
    });
    let dateKey = TODAY;
    for (let day = 0; day < 20; day++) {
      const now = at(dateKey);
      await buildGuideDays(now, { src: f.src, store: f.store, isDayOff });
      const view = await readGuideToday({ kind: "all" }, { owner: null }, now, f.deps);
      for (const row of view.rows) {
        const answers = row.policies.map((p) => answer(p.bucketKey, "no", p.version));
        await saveGuide(input({ customerKey: row.customerKey, version: row.version, answers }), CONSULTANT, now, f.save);
      }
      do dateKey = new Date(Date.parse(`${dateKey}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      while (isDayOff(dateKey));
    }
    expect(companies.filter((c) => f.w.states.get(c.customerKey)?.state.guidedOn != null)).toHaveLength(80);
    expect(f.save.commit).toHaveBeenCalledTimes(80);
  });
});
