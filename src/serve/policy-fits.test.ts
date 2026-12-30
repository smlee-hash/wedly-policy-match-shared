import { beforeEach, describe, expect, it, vi } from "vitest";
import { bucketKeyOf, bucketKeyOfRow, CANON_CHECK_TEXT, fitReader, LIMIT_TEXT, MATRIX_VERSION, noticeRowKey, rowKeyOf } from "./policy-fits";

const newDb = () => ({ $queryRaw: vi.fn(), policyAnnouncement: { findMany: vi.fn() } });

const NOW = new Date("2026-12-26T03:00:00.000Z");
const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 3_600_000);
/** 결과를 DB 마다 들고 있어, 시험마다 새 DB 로 읽는다. */
let db = newDb();
let reader = fitReader(db, () => NOW);

// 판정표가 저장하는 모양 그대로: 공고는 `ann:` 머리, 상품은 `canon:` 머리가 붙는다.
/** 저장된 표 한 줄. judged = 몇 시간 전에 맞춰 봤나, marked = 몇 시간 전에 낡음 표시가 찍혔나. */
const saved = (judged: number, marked?: number) => ({
  judgedAt: hoursAgo(judged).toISOString(), computedAt: hoursAgo(marked ?? judged), asOf: marked === undefined ? "2026-12-26" : "",
});
const FITS = { "can-apply": ["canon:x", "ann:a"], "need-materials": ["ann:b"], reading: ["ann:c"], admin: ["ann:d", "canon:y"] };

beforeEach(() => {
  db = newDb();
  reader = fitReader(db, () => NOW);
  db.$queryRaw.mockResolvedValue([{ customerKey: "k1", ...saved(1), fits: FITS }]);
  db.policyAnnouncement.findMany.mockResolvedValue([]);
});

describe("열쇠 규칙", () => {
  it("묶음 열쇠는 앞뒤 공백을 뺀 dedupKey 이고, 비면 공고 번호로 만든다", () => {
    expect(bucketKeyOf({ id: "n1", dedupKey: " 가나|기관 " })).toBe("가나|기관");
    expect([bucketKeyOf({ id: "n1", dedupKey: "  " }), bucketKeyOf({ id: "n2", dedupKey: null }), bucketKeyOf({ id: "n3" })])
      .toEqual(["a:n1", "a:n2", "a:n3"]);
  });

  it("공고 줄 열쇠에서만 묶음 열쇠를 되찾는다 — 상품 줄은 null 이다", () => {
    expect([bucketKeyOfRow(noticeRowKey("a:n1")), bucketKeyOfRow("canon:x")]).toEqual(["a:n1", null]);
  });

  it("상품은 판정표와 화면의 열쇠가 같다", () => {
    expect([rowKeyOf("a:n1"), rowKeyOf("canon:x")]).toEqual(["ann:a:n1", "canon:x"]);
  });

  it("저장된 판 번호와 까닭 15가지", () => {
    expect(MATRIX_VERSION).toBe(2);
    expect(Object.keys(LIMIT_TEXT)).toHaveLength(15);
  });

  it("까닭 글은 하지 않는 일을 한다고 적지 않는다 — 관리자가 상품 조건을 확인하거나 채우는 화면은 없다", () => {
    for (const [code, text] of Object.entries(LIMIT_TEXT)) {
      expect(text, code).not.toMatch(/관리자가/);
      if (code.startsWith("canon")) expect(text, code).not.toContain("관리자");
    }
    // 상품은 「아직」 못 정했다는 사실만, 못 읽은 공고는 넘겼다는 사실만 적는다. 보는 사람에게 시키는 말은 쓰지 않는다.
    expect(LIMIT_TEXT).toMatchObject({
      canon: "기관 안내문과 조건을 아직 맞춰 보지 못한 상품입니다.",
      "canon-gap": "상품 조건에 빠진 내용이 있어 아직 정하지 못했습니다.",
      stuck: "읽은 조건에 정하지 못한 것이 있어 관리자에게 넘겼습니다.",
      "gave-up": "여러 번 읽어도 조건을 다 읽지 못해 관리자에게 넘겼습니다.",
      elsewhere: "조건이 다른 문서에 있어 관리자에게 넘겼습니다.",
    });
    expect(CANON_CHECK_TEXT).toEqual({
      unchecked: "기관 안내문과 조건을 아직 맞춰 보지 못했습니다.",
      "no-source": "기관 안내문을 찾지 못해 조건을 확인하지 못했습니다.",
      expired: "확인한 지 오래돼 조건을 다시 확인해야 합니다.",
    });
  });
});

describe("fits", () => {
  it("갈래마다 모아 둔 열쇠를 화면의 열쇠로 편다 — 상품도 내고, 관리자 몫은 「다시 읽는 중」이다", async () => {
    const fits = await reader.fits(["k1"]);
    expect([...(fits.get("k1") ?? [])]).toEqual([
      ["canon:x", "can-apply"], ["a", "can-apply"], ["b", "need-materials"], ["c", "reading"], ["d", "reading"], ["canon:y", "reading"],
    ]);
  });

  it("판정이 없는 고객은 넣지 않는다", async () => {
    expect([...(await reader.fits(["k1", "k2"])).keys()]).toEqual(["k1"]);
  });

  it("지금 판정기로 만든 표만 읽는다", async () => {
    await reader.fits(["k1"]);
    expect(db.$queryRaw.mock.calls.map((call) => call.slice(1))).toEqual([[["k1"], MATRIX_VERSION], [["k1"], MATRIX_VERSION]]);
  });

  it.each([null, "x", [], { "can-apply": "a" }, { ...FITS, "can-apply": [1] }, { "can-apply": ["a"] }])(
    "모아 둔 칸이 없거나 모양이 틀리면(%j) 판정이 없는 고객으로 본다", async (fits) => {
      db.$queryRaw.mockResolvedValue([{ customerKey: "k1", ...saved(1), fits }]);
      expect((await reader.fits(["k1"])).size).toBe(0);
    });

  it("이틀 넘게 다시 계산하지 못한 판정은 믿지 않는다", async () => {
    db.$queryRaw.mockResolvedValue([
      { customerKey: "old", ...saved(49), fits: FITS },
      { customerKey: "ok", ...saved(47), fits: FITS },
    ]);
    expect([...(await reader.fits(["old", "ok"])).keys()]).toEqual(["ok"]);
  });

  it("낡음 표시는 계산 시각을 올리지만 맞춰 본 때는 그대로다 — 표시 뒤 한 시간까지만 앞 결과를 믿는다", async () => {
    db.$queryRaw.mockResolvedValue([
      { customerKey: "marked-old", ...saved(49, 0.1), fits: FITS },
      { customerKey: "stuck", ...saved(3, 1.1), fits: FITS },
      { customerKey: "ok", ...saved(3, 0.1), fits: FITS },
      { customerKey: "no-time", ...saved(1), judgedAt: null, fits: FITS },
    ]);
    db.policyAnnouncement.findMany.mockResolvedValue([{ id: "n1", dedupKey: "new", createdAt: hoursAgo(2) }]);
    const fits = await reader.fits(["marked-old", "stuck", "ok", "no-time"]);
    expect([...fits.keys()]).toEqual(["ok"]);
    expect(fits.get("ok")?.get("new")).toBe("reading");
  });

  it("공고 목록은 7분까지 묵은 것을 쓴다 — 맞춰 보기 바로 전에 들어온 공고도 「다시 읽는 중」이다", async () => {
    const at = (seconds: number) => new Date(hoursAgo(1).getTime() - seconds * 1000);
    db.policyAnnouncement.findMany.mockResolvedValue([
      { id: "n1", dedupKey: "just-before", createdAt: at(419) }, { id: "n2", dedupKey: "before", createdAt: at(421) },
    ]);
    const fits = (await reader.fits(["k1"])).get("k1");
    expect([fits?.get("just-before"), fits?.has("before")]).toEqual(["reading", false]);
  });

  it("판정 뒤에 들어온 공고는 「안 맞음」이 아니라 「다시 읽는 중」이다", async () => {
    db.$queryRaw.mockResolvedValue([
      { customerKey: "k1", ...saved(5), fits: FITS },
      { customerKey: "k2", ...saved(1), fits: FITS },
    ]);
    db.policyAnnouncement.findMany.mockResolvedValue([
      { id: "n1", dedupKey: " new ", createdAt: hoursAgo(3) },
      { id: "n2", dedupKey: "", createdAt: hoursAgo(3) },
      { id: "n3", dedupKey: "a", createdAt: hoursAgo(3) },
    ]);
    const fits = await reader.fits(["k1", "k2"]);
    expect(fits.get("k1")?.get("new")).toBe("reading");
    expect(fits.get("k1")?.get("a:n2")).toBe("reading");
    // 이미 판정한 사업의 사본이 하나 늘었을 뿐이면 있던 결과를 둔다.
    expect(fits.get("k1")?.get("a")).toBe("can-apply");
    expect(fits.get("k2")?.has("new")).toBe(false);
    expect(db.policyAnnouncement.findMany.mock.calls[0][0].where).toEqual({ createdAt: { gt: new Date(hoursAgo(5).getTime() - 7 * 60_000) } });
  });

  it("고쳐 다시 올린 공고가 뒤늦게 들어오면 이미 판정한 사업도 「다시 읽는 중」이다", async () => {
    db.policyAnnouncement.findMany.mockResolvedValue([
      { id: "n1", dedupKey: "a", title: "가나 지원사업 수정 공고", createdAt: hoursAgo(0.5) },
      { id: "n2", dedupKey: "b", title: "가나 수정란 지원사업 공고", createdAt: hoursAgo(0.5) },
      { id: "n3", dedupKey: "c", title: "가나 지원사업 (연장공고)", createdAt: hoursAgo(5) },
    ]);
    const fits = (await reader.fits(["k1"])).get("k1");
    expect([fits?.get("a"), fits?.get("b")]).toEqual(["reading", "need-materials"]);
  });

  it("고객이 없으면 DB 를 부르지 않는다", async () => {
    expect((await reader.fits([])).size).toBe(0);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("읽기가 실패하면 빈 결과로 덮지 않고 던진다", async () => {
    db.$queryRaw.mockRejectedValue(new Error("db"));
    await expect(reader.fits(["k1"])).rejects.toThrow("db");
  });

  it("때를 넘기지 않으면 지금 시각으로 믿을 수 있는지 가른다", async () => {
    const judgedAt = new Date().toISOString();
    db.$queryRaw.mockResolvedValue([{ customerKey: "k1", judgedAt, computedAt: new Date(), asOf: "2026-12-26", fits: FITS }]);
    expect((await fitReader(db).fits(["k1"])).has("k1")).toBe(true);
  });
});

describe("fits — 다시 판정할 때까지 들고 있기", () => {
  type Row = ReturnType<typeof saved> & { customerKey: string; fits: unknown };
  let table: Row[] = [];
  /** 판정 결과 칸까지 달라고 한 고객들. 부른 차례대로 한 묶음씩. */
  const opened = () => db.$queryRaw.mock.calls.flatMap(([sql, keys]) => (sql.join("?").includes(`"summary"->'fits'`) ? [keys] : []));
  const row = (customerKey: string, more: Partial<Row> = {}): Row => ({ customerKey, ...saved(1), fits: FITS, ...more });

  beforeEach(() => {
    db.$queryRaw.mockImplementation(async (sql: TemplateStringsArray, keys: string[]) =>
      table.filter((one) => keys.includes(one.customerKey)).map(({ fits, judgedAt, ...head }) =>
        (sql.join("?").includes(`"summary"->'fits'`) ? { ...head, judgedAt, fits } : head)));
  });

  it("바뀐 것이 없으면 두 번째부터는 때만 묻고 결과 칸을 다시 열지 않는다", async () => {
    table = [row("k1"), row("k2")];
    const first = await reader.fits(["k1", "k2"]);
    expect(await fitReader(db, () => NOW).fits(["k1", "k2"])).toEqual(first);
    expect(opened()).toEqual([["k1", "k2"]]);
    expect(db.$queryRaw.mock.calls.at(-1)?.[0].join("?")).not.toContain("summary");
  });

  it("다시 판정한 고객만 새로 연다", async () => {
    table = [row("k1"), row("k2")];
    await reader.fits(["k1", "k2"]);
    table = [row("k1"), row("k2", { ...saved(0.5), fits: { ...FITS, "can-apply": ["ann:new"] } })];
    const fits = await reader.fits(["k1", "k2"]);
    expect([fits.get("k1")?.get("a"), fits.get("k2")?.get("a"), fits.get("k2")?.get("new")]).toEqual(["can-apply", undefined, "can-apply"]);
    expect(opened()).toEqual([["k1", "k2"], ["k2"]]);
  });

  it("들고 있는 결과도 믿을 수 있는 때는 부를 때마다 다시 가린다", async () => {
    let now = NOW;
    const moving = fitReader(db, () => now);
    table = [row("k1"), row("marked", saved(3, 0.1))];
    expect([...(await moving.fits(["k1", "marked"])).keys()]).toEqual(["k1", "marked"]);
    now = new Date(NOW.getTime() + 3_600_000);
    expect([...(await moving.fits(["k1", "marked"])).keys()]).toEqual(["k1"]);
    now = new Date(NOW.getTime() + 47.1 * 3_600_000);
    expect((await moving.fits(["k1", "marked"])).size).toBe(0);
    expect(opened()).toHaveLength(1);
  });

  it("낡음 표시가 붙으면 앞에 들고 있던 결과를 쓰지 않는다", async () => {
    table = [row("k1")];
    await reader.fits(["k1"]);
    table = [row("k1", { ...saved(3, 0.1), fits: { ...FITS, "can-apply": [] } })];
    expect((await reader.fits(["k1"])).get("k1")?.has("a")).toBe(false);
  });

  it("때가 같아도 기준일이 다르면 앞에 들고 있던 결과를 쓰지 않는다", async () => {
    table = [row("k1", saved(0.5))];
    await reader.fits(["k1"]);
    table = [row("k1", { ...saved(3, 0.5), fits: { ...FITS, "can-apply": [] } })];
    expect((await reader.fits(["k1"])).get("k1")?.has("a")).toBe(false);
  });

  it("뒤에 들어온 공고나 부른 쪽이 고친 것이 들고 있는 결과에 남지 않는다", async () => {
    table = [row("k1")];
    db.policyAnnouncement.findMany.mockResolvedValueOnce([{ id: "n1", dedupKey: "new", createdAt: hoursAgo(0.5) }]);
    const first = (await reader.fits(["k1"])).get("k1");
    expect(first?.get("new")).toBe("reading");
    first?.clear();
    const second = (await reader.fits(["k1"])).get("k1");
    expect([second?.size, second?.has("new")]).toEqual([6, false]);
  });

  it("모양이 틀린 표는 판정이 없는 고객으로 두고, 다시 판정할 때까지 거듭 열지 않는다", async () => {
    table = [row("k1", { fits: null })];
    expect([(await reader.fits(["k1"])).size, (await reader.fits(["k1"])).size]).toEqual([0, 0]);
    expect(opened()).toHaveLength(1);
  });

  it("고객이 많으면 40곳씩 나눠 열고, 결과는 달라고 한 고객이 다 있다", async () => {
    table = Array.from({ length: 95 }, (_, n) => row(`k${n}`));
    const fits = await reader.fits(table.map((one) => one.customerKey));
    expect([...fits.keys()]).toEqual(table.map((one) => one.customerKey));
    expect(opened().map((keys) => keys.length)).toEqual([40, 40, 15]);
  });

  it("들고 있는 고객은 1,000곳까지다 — 넘으면 먼저 넣은 고객부터 버린다", async () => {
    table = Array.from({ length: 1_001 }, (_, n) => row(`k${n}`));
    expect((await reader.fits(table.map((one) => one.customerKey))).size).toBe(1_001);
    db.$queryRaw.mockClear();
    await reader.fits(["k0", "k1000"]);
    expect(opened()).toEqual([["k0"]]);
  });

  it("나눠 여는 가운데 하나가 실패해도 1,000곳을 넘겨 들고 있지 않고, 다시 부르면 다 나온다", async () => {
    const many = Array.from({ length: 1_080 }, (_, n) => row(`k${n}`));
    const keys = many.map((one) => one.customerKey);
    table = many;
    await reader.fits(keys.slice(0, 1_000));
    const read = db.$queryRaw.getMockImplementation();
    db.$queryRaw.mockImplementation(async (sql: TemplateStringsArray, asked: string[]) => {
      if (asked[0] === "k1040" && asked.length === 40) throw new Error("db");
      return read?.(sql, asked);
    });
    await expect(reader.fits(keys.slice(1_000))).rejects.toThrow("db");
    if (read) db.$queryRaw.mockImplementation(read);
    db.$queryRaw.mockClear();
    // 성공한 40곳이 들어온 만큼 가장 먼저 넣은 40곳이 나갔다.
    await reader.fits(["k39", "k40", "k1000"]);
    expect(opened()).toEqual([["k39"]]);
    expect((await reader.fits(keys.slice(1_000))).size).toBe(80);
  });

  it("표가 지워진 고객은 들고 있던 결과로 되살리지 않는다", async () => {
    table = [row("k1")];
    await reader.fits(["k1"]);
    table = [];
    expect((await reader.fits(["k1"])).size).toBe(0);
  });

  it("다른 DB 의 결과를 쓰지 않는다", async () => {
    table = [row("k1")];
    await reader.fits(["k1"]);
    const other = newDb();
    other.$queryRaw.mockResolvedValue([{ ...row("k1"), fits: { ...FITS, "can-apply": [] } }]);
    other.policyAnnouncement.findMany.mockResolvedValue([]);
    expect((await fitReader(other, () => NOW).fits(["k1"])).get("k1")?.has("a")).toBe(false);
  });
});

describe("whys", () => {
  const row = (customerKey: string, key: string | null, more = {}) =>
    ({ customerKey, ...saved(1), key, name: `${key} 사업`, why: "지역 — 부산 기업만", ...more });

  it("고객마다 안 맞는 정책과 까닭 한 줄을 저장된 차례로 모은다", async () => {
    db.$queryRaw.mockResolvedValue([row("k1", "ann:b"), row("k2", "ann:a"), row("k1", "ann:a")]);
    const found = await reader.whys(["k1", "k2"], null);
    expect(found.get("k1")).toEqual([
      { bucketKey: "b", name: "ann:b 사업", why: "지역 — 부산 기업만" }, { bucketKey: "a", name: "ann:a 사업", why: "지역 — 부산 기업만" },
    ]);
    expect(found.get("k2")).toHaveLength(1);
  });

  it("판정은 됐는데 안 맞는 정책이 없으면 빈 목록이고, 판정 전이거나 이틀이 지났으면 고객이 없다", async () => {
    db.$queryRaw.mockResolvedValue([
      row("none", null, { name: null, why: null }), row("old", "ann:a", saved(49)), row("marked-old", "ann:a", saved(49, 0.1)),
    ]);
    const found = await reader.whys(["none", "old", "marked-old", "never"], null);
    expect([...found]).toEqual([["none", []]]);
  });

  it("판정 뒤에 새 공고가 들어온 정책은 결과와 똑같이 안 맞는 정책에서 뺀다", async () => {
    db.$queryRaw.mockResolvedValue([row("k1", "ann:a", saved(5)), row("k1", "ann:b", saved(5)), row("k2", "ann:a")]);
    db.policyAnnouncement.findMany.mockResolvedValue([{ id: "n1", dedupKey: "a", title: "가나 공고", createdAt: hoursAgo(3) }]);
    const found = await reader.whys(["k1", "k2"], null);
    expect([...found].map(([key, list]) => [key, list.map((one) => one.bucketKey)])).toEqual([["k1", ["b"]], ["k2", ["a"]]]);
  });

  it("고객과 안 맞는 정책이 아주 많아도 멈추지 않는다", async () => {
    db.$queryRaw.mockResolvedValue([...Array(300_000).fill(row("k1", "ann:a", saved(1))), row("k2", "ann:b", saved(5))]);
    expect((await reader.whys(["k1", "k2"], null)).get("k1")).toHaveLength(300_000);
    const oldest = new Date(hoursAgo(5).getTime() - 7 * 60_000);
    expect(db.policyAnnouncement.findMany.mock.calls[0][0].where).toEqual({ createdAt: { gt: oldest } });
  });

  it("정책을 정해 주면 그 정책만 찾는다", async () => {
    db.$queryRaw.mockResolvedValue([row("k1", "ann:a")]);
    await reader.whys(["k1"], ["a"]);
    expect(db.$queryRaw.mock.calls[0].slice(1)).toEqual([["ann:a"], ["ann:a"], ["k1"], MATRIX_VERSION]);
  });

  it("까닭이 비어 있으면 지어내지 않고 정한 글로 적는다", async () => {
    db.$queryRaw.mockResolvedValue([row("k1", "ann:a", { why: null, name: null })]);
    expect((await reader.whys(["k1"], null)).get("k1")).toEqual([{ bucketKey: "a", name: "", why: "조건에 맞지 않습니다." }]);
  });

  it("고객이나 정책이 비면 DB 를 부르지 않고, 읽기가 실패하면 던진다", async () => {
    expect((await reader.whys([], null)).size).toBe(0);
    expect((await reader.whys(["k1"], [])).size).toBe(0);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    db.$queryRaw.mockRejectedValue(new Error("db"));
    await expect(reader.whys(["k1"], null)).rejects.toThrow("db");
  });
});

describe("readingWhys", () => {
  beforeEach(() => {
    db.$queryRaw.mockResolvedValue([]);
  });

  it("정책마다 못 읽은 까닭과 맞춰 본 때를 낸다", async () => {
    db.$queryRaw.mockResolvedValue([{ key: "ann:a", because: "file", judgedAt: hoursAgo(2).toISOString() }]);
    const out = await reader.readingWhys(["b:1", "b:2"], ["a"]);
    expect(out.get("a")).toEqual({ why: "못 읽은 첨부가 있어 AI가 다시 읽고 있습니다.", at: hoursAgo(2) });
    expect(db.$queryRaw.mock.calls[0]).toEqual(expect.arrayContaining([["b:1", "b:2"], MATRIX_VERSION, hoursAgo(48).toISOString(), ["ann:a"]]));
  });

  it("까닭을 못 찾은 정책도 빠뜨리지 않는다", async () => {
    db.$queryRaw.mockResolvedValue([{ key: "ann:b", because: "모르는 값", judgedAt: hoursAgo(2).toISOString() }]);
    const out = await reader.readingWhys(["b:1"], ["a", "b"]);
    expect([...out]).toEqual([
      ["a", { why: "공고를 AI가 읽고 있습니다.", at: null }],
      ["b", { why: "공고를 AI가 읽고 있습니다.", at: null }],
    ]);
  });

  it("볼 정책이 없으면 읽지 않는다. 고객이 없으면 까닭만 낸다", async () => {
    expect((await reader.readingWhys(["b:1"], [])).size).toBe(0);
    expect((await reader.readingWhys([], ["a"])).get("a")?.at).toBe(null);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("읽기가 실패하면 던진다", async () => {
    db.$queryRaw.mockRejectedValue(new Error("db"));
    await expect(reader.readingWhys(["b:1"], ["a"])).rejects.toThrow("db");
  });
});

describe("received", () => {
  const table = (received: unknown, judged = 1) => [{ customerKey: "k1", ...saved(judged), fits: FITS, received }];
  const receivedOfK1 = async () => [...((await reader.received(["k1"])).get("k1") ?? [])];

  it("신청할 수 있거나 자료가 필요한 정책의 받은 것 / 받아야 할 것을 낸다", async () => {
    db.$queryRaw.mockResolvedValue(table({ "ann:a": { m: 3, n: 3 }, "ann:b": { m: 0, n: 1 } }));
    expect(await receivedOfK1()).toEqual([["a", { m: 3, n: 3 }], ["b", { m: 0, n: 1 }]]);
  });

  it("저장된 표의 받은 자료 칸을 결과와 같은 읽기 한 번으로 읽는다", async () => {
    await reader.received(["k1"]);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw.mock.calls[0][0].join("?")).toContain(`"summary"->'received' AS "received"`);
    expect(db.$queryRaw.mock.calls[0].slice(1)).toEqual([["k1"], MATRIX_VERSION]);
  });

  it.each([undefined, null, "x", 3, [], {}])("칸이 없거나(옛 저장분) 모양이 틀리면(%j) 아무 정책도 내지 않는다", async (received) => {
    db.$queryRaw.mockResolvedValue(table(received));
    expect(await receivedOfK1()).toEqual([]);
  });

  it.each([
    { m: "1", n: 3 }, { m: 1, n: "3" }, { m: -1, n: 3 }, { m: 4, n: 3 }, { m: 0, n: 0 }, { m: 1.5, n: 3 }, { m: 1, n: 2.5 },
    { m: 1 }, { n: 3 }, {}, [1, 3], null, "1/3",
  ])("값의 꼴이 틀리면(%j) 그 정책만 내지 않는다", async (wrong) => {
    db.$queryRaw.mockResolvedValue(table({ "ann:a": wrong, "ann:b": { m: 1, n: 2 } }));
    expect(await receivedOfK1()).toEqual([["b", { m: 1, n: 2 }]]);
  });

  it("상품의 숫자도 낸다. 「다시 읽는 중」인 정책과 결과에 없는 정책은 내지 않는다", async () => {
    const one = { m: 1, n: 2 };
    db.$queryRaw.mockResolvedValue(table({ "canon:x": one, "canon:y": one, "ann:c": one, "ann:d": one, "ann:z": one, "ann:a": one }));
    expect(await receivedOfK1()).toEqual([["canon:x", one], ["a", one]]);
  });

  it("판정 뒤에 고친 공고가 들어온 정책은 내지 않는다", async () => {
    db.$queryRaw.mockResolvedValue(table({ "ann:a": { m: 1, n: 2 }, "ann:b": { m: 1, n: 2 } }));
    db.policyAnnouncement.findMany.mockResolvedValue([{ id: "n1", dedupKey: "a", title: "가나 지원사업 수정 공고", createdAt: hoursAgo(0.5) }]);
    expect((await receivedOfK1()).map(([key]) => key)).toEqual(["b"]);
  });

  it("이틀 넘게 다시 계산하지 못한 판정의 숫자는 내지 않는다", async () => {
    db.$queryRaw.mockResolvedValue(table({ "ann:a": { m: 1, n: 2 } }, 49));
    expect((await reader.received(["k1"])).size).toBe(0);
  });

  it("고객이 없으면 DB 를 부르지 않고, 읽기가 실패하면 던진다", async () => {
    expect((await reader.received([])).size).toBe(0);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    db.$queryRaw.mockRejectedValue(new Error("db"));
    await expect(reader.received(["k1"])).rejects.toThrow("db");
  });
});
