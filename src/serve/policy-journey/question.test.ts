import { describe, expect, it } from "vitest";
import { questionRefOf, readQuestionRef, readQuestions, takeBackQuestion, writeQuestion, type QuestionCard, type QuestionDb } from "./question";

const NOW = new Date("2026-12-28T01:00:00Z");
const ASKED = { customerKey: "b:1234567890", companyName: "한빛테크", bucketKey: "fund:2026-1", title: "시설 자금", category: "정책자금", authorId: "u1", now: NOW };

function fakeDb() {
  const cards: (QuestionCard & { archivedAt: Date | null; [field: string]: unknown })[] = [];
  const db: QuestionDb = {
    consultingCard: {
      create: async ({ data }) => {
        const card = { ...data, id: `c${cards.length + 1}`, createdAt: NOW, updatedAt: NOW, archivedAt: null };
        cards.push(card);
        return card;
      },
      updateMany: async ({ where, data }) => {
        const hit = cards.filter((card) => card.id === where.id && card.answer === where.answer && card.archivedAt === null);
        for (const card of hit) Object.assign(card, data);
        return { count: hit.length };
      },
      findMany: async ({ where }) =>
        cards.filter((card) => card.archivedAt === null && where.OR.some(({ taskRef }) => String(card.taskRef).startsWith(taskRef.startsWith))),
    },
  };
  return { db, cards };
}

describe("강사 질문함에 넣기", () => {
  it("업무 질문 카드와 같은 글 모양으로 남긴다", async () => {
    const { db, cards } = fakeDb();
    expect(await writeQuestion(db, { ...ASKED, text: "보증서를 먼저 받아야 하나요?\n기관은 다르게 말합니다." })).toEqual({ id: "c1" });
    expect(cards[0]).toMatchObject({
      domain: "policy-fund", kind: "process", title: "[질문] 한빛테크 — 시설 자금", tags: ["업무 질문"], confidence: "needs-check", sourceType: "guess",
      authorId: "u1", reviewedAt: NOW, taskRef: "policy:b:1234567890|fund:2026-1", answer: "",
      body: "[업무 질문]\n대상 업무: 시설 자금\n업체: 한빛테크\n막힌 것: 보증서를 먼저 받아야 하나요? 기관은 다르게 말합니다.\n\n이 업무를 진행하려면 어떻게 해야 하는지 알려 주세요.",
    });
  });

  it("질문을 비우면 무엇에 막혔는지로 대신 적는다", async () => {
    const { db, cards } = fakeDb();
    await writeQuestion(db, { ...ASKED, category: "수출", text: "  " });
    expect(cards[0]).toMatchObject({ domain: "sojt" });
    expect(cards[0]!.body).toContain("막힌 것: 「시설 자금」을 진행하다가 막혔습니다. 무엇부터 하면 될까요?");
  });

  it("제목은 120자까지만 적는다", async () => {
    const { db, cards } = fakeDb();
    await writeQuestion(db, { ...ASKED, title: "가".repeat(200), text: "?" });
    expect(cards[0]!.title).toHaveLength(120);
  });
});

describe("되돌리기", () => {
  it("답이 없는 질문은 내리고, 답이 달린 질문은 둔다", async () => {
    const { db, cards } = fakeDb();
    await writeQuestion(db, { ...ASKED, text: "하나" });
    await writeQuestion(db, { ...ASKED, text: "둘" });
    cards[1]!.answer = "먼저 받으세요.";
    await takeBackQuestion(db, "c1", NOW);
    await takeBackQuestion(db, "c2", NOW);
    expect(cards.map((card) => card.archivedAt)).toEqual([NOW, null]);
  });
});

describe("질문 읽기", () => {
  it("고른 고객사의 정책 질문만 답과 함께 준다", async () => {
    const { db, cards } = fakeDb();
    await writeQuestion(db, { ...ASKED, text: "하나" });
    await writeQuestion(db, { ...ASKED, customerKey: "b:12345678901", text: "다른 고객" });
    cards[0]!.answer = "먼저 받으세요.";
    expect(await readQuestions(db, { customerKey: "b:1234567890", aliases: [], companyName: "한빛테크" })).toEqual([
      { id: "c1", customerKey: "b:1234567890", bucketKey: "fund:2026-1", title: "시설 자금", text: "하나", answer: "먼저 받으세요.", askedAt: NOW.toISOString(), answeredAt: NOW.toISOString() },
    ]);
  });

  it("전화번호를 함께 쓰는 다른 업체의 질문은 읽지 않는다", async () => {
    const { db } = fakeDb();
    const phone = "p:01000000000";
    await writeQuestion(db, { ...ASKED, customerKey: phone, text: "우리 질문" });
    await writeQuestion(db, { ...ASKED, customerKey: phone, companyName: "다른상사", text: "남의 질문" });
    const mine = await readQuestions(db, { customerKey: "b:1234567890", aliases: [phone], companyName: "㈜한빛테크" });
    expect(mine.map((one) => one.text)).toEqual(["우리 질문"]);
  });

  it("다른 업무의 질문 열쇠는 정책 질문으로 읽지 않는다", () => {
    expect(readQuestionRef(questionRefOf("p:01000000000", "x:y|z"))).toEqual({ customerKey: "p:01000000000", bucketKey: "x:y|z" });
    for (const ref of ["todo:b:1:t1", "step:t:s", "policy:b:1", "policy:|x", "policy:b:1|", null]) expect(readQuestionRef(ref)).toBeNull();
  });
});
