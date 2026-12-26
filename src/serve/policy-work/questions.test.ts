// 「강사 질문함」 읽기 — 누가 무엇을 보는지와, ERP 의 「답을 기다림」과 같은 뜻으로 세는지.
import { afterEach, describe, expect, it, vi } from "vitest";
import { keysOf } from "../policy-deadline/guide-load";
import type { GuideCompanyRow } from "../policy-deadline/guide-types";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import { DeadlineReadError, type DeadlineScope } from "../policy-deadline/scope";
import { card, companyRow, questionDb, questionSource, track, type FixtureCard, type FixtureTrack } from "./questions.fixture";
import { handleQuestionsGet, readWaitingQuestions, type WaitingQuestionDb } from "./questions";

const NOW = new Date("2026-12-25T16:00:00Z");
const A = companyRow("b:1112233333", "가나다식품", ["p:0212345678"]);
const B = companyRow("b:2223344444", "라마바테크");
const PHONE = companyRow("p:01011112222", "사아자푸드");
const OTHER = companyRow("p:0212345678", "남의상사", ["b:9998877777"], "박담당");
const EVERYONE = [A, B, PHONE, OTHER];
const MINE: DeadlineScope = { kind: "keys", customerKeys: [A, B, PHONE].map((company) => company.customerKey) };

/** 읽는 자리를 몇 번 불렀는지 센다. */
function spied(db: WaitingQuestionDb) {
  const cards = vi.fn(db.consultingCard.findMany);
  const tracks = vi.fn(db.policyTrack.findMany);
  return { db: { consultingCard: { findMany: cards }, policyTrack: { findMany: tracks } }, cards, tracks };
}

const read = (cards: FixtureCard[], tracks: FixtureTrack[] = [], scope: DeadlineScope = MINE, companies: GuideCompanyRow[] = EVERYONE) =>
  readWaitingQuestions(scope, { now: NOW, src: { guide: questionSource(companies) }, db: questionDb(cards, tracks) });

const idsOf = async (...args: Parameters<typeof read>) => (await read(...args)).rows.map((row) => row.id);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readWaitingQuestions", () => {
  it.each<[string, DeadlineScope]>([
    ["맡은 열쇠가 없음", { kind: "keys", customerKeys: [] }],
    ["볼 고객사가 0곳", { kind: "reader", readerId: "u1" }],
  ])("%s — DB 를 더 부르지 않고 0건이다", async (_name, scope) => {
    const { db, cards, tracks } = spied(questionDb([card("c1", "todo:b:1112233333:t1", { company: "가나다식품" })]));

    const result = await readWaitingQuestions(scope, { now: NOW, src: { guide: questionSource([]) }, db });

    expect(result).toEqual({ today: "2026-12-26", rows: [] });
    expect(cards).not.toHaveBeenCalled();
    expect(tracks).not.toHaveBeenCalled();
  });

  it("업무 · 정책 · 절차 단계 질문을 오래 기다린 것부터 정한 칸만 담는다", async () => {
    const { rows } = await read(
      [
        card("c-todo", "todo:b:1112233333:t1", { company: "가나다식품", title: "스마트공장 구축", text: "양식을 어디서 받나요", day: "2026-12-22" }),
        card("c-policy", "policy:b:2223344444|fund:1", { company: "적을 때 상호", title: "창업 자금", text: "서류가 무엇인가요", tried: "", day: "2026-12-20" }),
        card("c-step", "step:tr-1:s2", { company: "가나다식품", title: "신청서 내기", text: "", day: "2026-12-24" }),
      ],
      [track("tr-1", "b:1112233333", "정책자금 신청")],
    );

    expect(rows).toEqual([
      {
        id: "c-policy",
        customerKey: "b:2223344444",
        companyName: "라마바테크",
        bucketKey: "fund:1",
        policyTitle: "창업 자금",
        text: "서류가 무엇인가요",
        tried: "",
        askedAt: "2026-12-20T01:00:00.000Z",
      },
      {
        id: "c-todo",
        customerKey: "b:1112233333",
        companyName: "가나다식품",
        bucketKey: null,
        policyTitle: "스마트공장 구축",
        text: "양식을 어디서 받나요",
        tried: "전화를 해 봤습니다",
        askedAt: "2026-12-22T01:00:00.000Z",
      },
      {
        id: "c-step",
        customerKey: "b:1112233333",
        companyName: "가나다식품",
        bucketKey: null,
        policyTitle: "정책자금 신청",
        // 막힌 것 줄이 없으면 ERP 와 같이 카드 제목을 보인다.
        text: "[질문] 가나다식품 — 신청서 내기",
        tried: "전화를 해 봤습니다",
        askedAt: "2026-12-24T01:00:00.000Z",
      },
    ]);
  });

  it("다른 담당 고객의 상호 · 질문 · 열쇠는 응답 어디에도 없다 — 전화번호를 같이 쓰는 업체까지", async () => {
    const theirs = { company: "남의상사", title: "남의 업무", text: "남의 비밀 질문" };
    const result = await read(
      [
        card("mine", "todo:p:0212345678:t1", { company: "가나다식품" }),
        card("x-todo", "todo:p:0212345678:t2", theirs),
        card("x-policy", "policy:p:0212345678|fund:9", theirs),
        card("x-step", "step:tr-9:s1", theirs),
        card("x-other-todo", "todo:b:9998877777:t3", theirs),
        card("x-other-step", "step:tr-8:s1", theirs),
        card("x-phone", "todo:p:01011112222:t4", theirs),
        card("own-phone", "todo:p:01011112222:t5", { company: "(주) 사아자푸드", day: "2026-12-21" }),
      ],
      [track("tr-9", "p:0212345678", "남의 정책"), track("tr-8", "b:9998877777", "남의 정책")],
    );

    expect(result.rows.map((row) => [row.id, row.customerKey, row.companyName])).toEqual([
      ["mine", "b:1112233333", "가나다식품"],
      ["own-phone", "p:01011112222", "사아자푸드"],
    ]);
    expect(JSON.stringify(result)).not.toMatch(/남의|x-|9998877777|p:0212345678/);
  });

  it("상호가 바뀐 업체의 질문은 관리자에게만 적힌 상호로 보인다", async () => {
    const renamed = [
      card("own-key", "todo:p:01011112222:t1", { company: "바뀌기전상사", day: "2026-12-21" }),
      card("alias", "policy:p:0212345678|fund:1", { company: "옛이름식품", day: "2026-12-22" }),
      card("no-name", "todo:p:01011112222:t2", { company: "", day: "2026-12-23" }),
      card("same", "todo:p:0212345678:t3", { company: "가나다식품", day: "2026-12-24" }),
    ];
    const seen = async (scope: DeadlineScope) => (await read(renamed, [], scope)).rows.map((row) => [row.id, row.customerKey, row.companyName]);

    expect(await seen({ kind: "all" })).toEqual([
      ["own-key", "p:01011112222", "바뀌기전상사"],
      // 번호를 같이 쓰는 두 곳 가운데 그 번호가 본 열쇠인 업체로 연다.
      ["alias", "p:0212345678", "옛이름식품"],
      ["no-name", "p:01011112222", "사아자푸드"],
      ["same", "b:1112233333", "가나다식품"],
    ]);
    expect(await seen(MINE)).toEqual([["same", "b:1112233333", "가나다식품"]]);
  });

  it("앞머리가 겹치는 열쇠와 절차 줄은 섞이지 않는다", async () => {
    const short = companyRow("b:111", "짧은상사");
    const long = companyRow("b:1112", "긴상사", [], "박담당");
    const cards = [
      card("short", "todo:b:111:t1", { company: "짧은상사" }),
      card("long", "todo:b:1112:t1", { company: "긴상사" }),
      card("short-policy", "policy:b:111|fund:1", { company: "짧은상사" }),
      card("long-policy", "policy:b:1112|fund:1", { company: "긴상사" }),
      card("short-step", "step:tr-1:s1", { company: "짧은상사" }),
      card("long-step", "step:tr-12:s1", { company: "긴상사" }),
    ];
    const tracks = [track("tr-1", "b:111", "짧은 정책"), track("tr-12", "b:1112", "긴 정책")];

    const ids = await idsOf(cards, tracks, { kind: "keys", customerKeys: ["b:111"] }, [short, long]);

    expect(ids.sort()).toEqual(["short", "short-policy", "short-step"]);
  });

  it("정책 열쇠에 세로줄이 들어 있어도 통째로 준다", async () => {
    const { rows } = await read([card("bar", "policy:b:2223344444|canon:운전|시설", { company: "라마바테크" })]);

    expect(rows.map((row) => [row.customerKey, row.bucketKey])).toEqual([["b:2223344444", "canon:운전|시설"]]);
  });

  it("빈칸만 적힌 줄은 없는 줄과 같다 — 제목 · 상호 · 정책 이름이 비어 보이지 않는다", async () => {
    const blank = [
      card("todo", "todo:p:01011112222:t1", { company: "  ", title: "신청서 내기", text: "  ", tried: "  ", day: "2026-12-20" }),
      card("step", "step:tr-1:s1", { company: "가나다식품", title: "서류 모으기", day: "2026-12-21" }),
    ];
    const { rows } = await read(blank, [track("tr-1", "b:1112233333", "  ")], { kind: "all" });

    expect(rows.map((row) => [row.companyName, row.policyTitle, row.text, row.tried])).toEqual([
      ["사아자푸드", "신청서 내기", "[질문]    — 신청서 내기", ""],
      ["가나다식품", "서류 모으기", "step 질문", "전화를 해 봤습니다"],
    ]);
  });

  it("답이 달린 것과 내린 것은 빠지고, 빈칸만 든 답은 아직 기다림이다", async () => {
    const asked = (id: string, extra: { answer?: string; archived?: boolean }) =>
      card(id, `todo:b:1112233333:${id}`, { company: "가나다식품", ...extra });
    const blanks = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code)).filter((char) => char.trim() === "");

    const ids = await idsOf([
      asked("empty", {}),
      asked("answered", { answer: "이렇게 하세요" }),
      asked("spaced-answer", { answer: "  답입니다" }),
      asked("newline-answer", { answer: "\n답입니다" }),
      asked("archived", { archived: true }),
      ...blanks.map((char, i) => asked(`blank-${i}`, { answer: `${char}  ` })),
    ]);

    expect(blanks.length).toBeGreaterThan(20);
    expect(ids.sort()).toEqual(["empty", ...blanks.map((_, i) => `blank-${i}`)].sort());
  });

  it("고객사가 700곳이어도 고객마다 읽지 않고, 같은 질문은 한 번만 나온다", async () => {
    const many = Array.from({ length: 700 }, (_, i) => companyRow(`b:${1000000000 + i}`, `업체${i}`));
    // 맨 앞과 맨 뒤 고객사가 같은 옛 열쇠를 가진다 — 나눠 읽어도 한 번이어야 한다.
    many[0] = companyRow("b:1000000000", "쌍둥이", ["p:0555555555"]);
    many[699] = companyRow("b:1000000699", "쌍둥이", ["p:0555555555"]);
    const cards = [
      card("shared", "todo:p:0555555555:t1", { company: "쌍둥이", day: "2026-12-19" }),
      ...many.map((company, i) => card(`c${i}`, `step:tr${i}:s1`, { company: company.companyName })),
      card("last", `policy:${many[698].customerKey}|fund:1`, { company: "업체698", day: "2026-12-25" }),
    ];
    const { db, cards: cardReads, tracks: trackReads } = spied(
      questionDb(cards, many.map((company, i) => track(`tr${i}`, company.customerKey, "정책"))),
    );
    const companies = vi.fn(questionSource(many).companies);

    const { rows } = await readWaitingQuestions({ kind: "all" }, { now: NOW, src: { guide: { ...questionSource(many), companies } }, db });

    expect(companies).toHaveBeenCalledTimes(1);
    expect(trackReads).toHaveBeenCalledTimes(1);
    expect(cardReads.mock.calls.length).toBeLessThanOrEqual(12);
    expect(rows).toHaveLength(702);
    expect(new Set(rows.map((row) => row.id)).size).toBe(702);
    expect([rows[0].id, rows[rows.length - 1].id]).toEqual(["shared", "last"]);
  });

  it("500건이 넘어도 말없이 자르지 않는다", async () => {
    const cards = Array.from({ length: 1200 }, (_, i) => card(`c${i}`, `todo:b:1112233333:${i}`, { company: "가나다식품" }));

    expect((await read(cards)).rows).toHaveLength(1200);
  });
});

/**
 * ERP 가 세는 규칙을 글로 옮긴 것 — `consulting-question.service.ts` 의 `listTaskQuestions` · `matchesFilter` 와
 * `guard-view.ts` 의 「답을 기다림」(답을 다듬어 빈 것). 절차 줄은 `policy-track-board.ts` 가 고르는 무상지원금 줄이다.
 */
function erpWaitingIds(companies: GuideCompanyRow[], tracks: FixtureTrack[], cards: FixtureCard[]): string[] {
  const keys = companies.flatMap(keysOf);
  const trackIds = tracks.filter((row) => row.section === "government-subsidy" && keys.includes(row.customerKey)).map((row) => row.id);
  return cards
    .filter((row) => row.archivedAt === null && row.answer.trim() === "")
    .filter((row) => {
      const ref = row.taskRef ?? "";
      if (ref.startsWith("step:")) return trackIds.includes(ref.slice("step:".length, ref.lastIndexOf(":")));
      if (ref.startsWith("todo:")) {
        const key = ref.slice("todo:".length, ref.lastIndexOf(":"));
        return companies.some((company) => keysOf(company).includes(key));
      }
      if (!ref.startsWith("policy:")) return false;
      const key = ref.slice("policy:".length, ref.indexOf("|"));
      const askedName = /^업체: (.*)$/m.exec(row.body)?.[1] ?? "";
      return companies.some(
        (company) => keysOf(company).includes(key) && isOwnRow({ customerKey: key, ownerName: journeyOwnerName(key, askedName) }, company),
      );
    })
    .map((row) => row.id);
}

describe("두 앱의 숫자", () => {
  const companies = [A, B, PHONE];
  const tracks = [
    track("tr-1", "b:1112233333", "정책자금 신청"),
    track("tr-2", "p:0212345678", "옛 열쇠 줄"),
    track("tr-labor", "b:2223344444", "고용지원금 업무", "labor-subsidy"),
    track("tr-other", "b:9998877777", "남의 정책"),
  ];
  const cards = [
    card("todo-1", "todo:b:1112233333:t1", { company: "가나다식품" }),
    card("todo-alias", "todo:p:0212345678:t2", { company: "가나다식품" }),
    card("policy-1", "policy:b:2223344444|fund:1", { company: "라마바테크" }),
    card("policy-phone", "policy:p:01011112222|fund:2", { company: "사아자푸드" }),
    card("step-1", "step:tr-1:s1", { company: "가나다식품" }),
    card("step-alias", "step:tr-2:s1", { company: "가나다식품" }),
    card("step-labor", "step:tr-labor:s1", { company: "라마바테크" }),
    card("step-other", "step:tr-other:s1", { company: "남의상사" }),
    card("done", "todo:b:1112233333:t3", { company: "가나다식품", answer: "답" }),
    card("blank", "todo:b:2223344444:t4", { company: "라마바테크", answer: " \n " }),
    card("gone", "todo:b:1112233333:t5", { company: "가나다식품", archived: true }),
    card("broken", "todo:b:1112233333", { company: "가나다식품" }),
    card("theirs", "todo:b:9998877777:t6", { company: "남의상사" }),
  ];

  it("같은 고객사 · 같은 카드면 ERP 와 같은 질문을 센다", async () => {
    const ids = await idsOf(cards, tracks);

    expect(ids.sort()).toEqual(erpWaitingIds(companies, tracks, cards).sort());
    expect(ids.sort()).toEqual(["blank", "policy-1", "policy-phone", "step-1", "step-alias", "todo-1", "todo-alias"]);
  });
});

const get = (query: string, scopeOf: () => DeadlineScope = () => MINE, db: WaitingQuestionDb = questionDb([])) =>
  handleQuestionsGet(new URLSearchParams(query), scopeOf, { now: NOW, src: { guide: questionSource(EVERYONE) }, db });

describe("handleQuestionsGet", () => {
  it("읽으면 200 과 오늘 · 줄을 낸다", async () => {
    const scopeOf = vi.fn((): DeadlineScope => MINE);
    const res = await get("scope=mine", scopeOf);

    expect(scopeOf).toHaveBeenCalledWith("mine");
    expect(res).toEqual({ status: 200, body: { success: true, data: { today: "2026-12-26", rows: [] } } });
  });

  it("보기 범위 값이 틀리면 400 이다", async () => {
    expect(await get("scope=everyone")).toEqual({
      status: 400,
      body: { success: false, error: { code: "BAD_REQUEST", message: "보기 범위가 올바르지 않습니다." } },
    });
  });

  it("앱이 막으면 그 상태와 글을 그대로 낸다", async () => {
    const res = await get("", () => {
      throw new DeadlineReadError(403, "FORBIDDEN", "볼 수 있는 권한이 없습니다.");
    });

    expect(res).toEqual({ status: 403, body: { success: false, error: { code: "FORBIDDEN", message: "볼 수 있는 권한이 없습니다." } } });
  });

  it("읽기에 실패하면 0건이 아니라 500 이고, 기록에는 오류 이름만 남긴다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = questionDb([]);
    broken.consultingCard.findMany = async () => Promise.reject(new RangeError("가나다식품 010-1234-5678"));

    const res = await get("", undefined, broken);

    expect(res).toEqual({
      status: 500,
      body: { success: false, error: { code: "INTERNAL", message: "강사 질문함을 읽지 못했습니다. 잠시 후 다시 시도해 주세요." } },
    });
    expect(log.mock.calls).toEqual([["[policy-work] 강사 질문함 읽기 실패", "RangeError"]]);
  });
});
