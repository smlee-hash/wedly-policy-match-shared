import { describe, expect, it, vi } from "vitest";
import { readContactLines, type ContactLineDb } from "./contact-lines";

const audit = (id: string, action: string, at: string, metadata: Record<string, unknown> = {}) => ({
  id,
  action: `consulting-duty-${action}`,
  createdAt: new Date(at),
  metadata: { customerKey: "b:1111111111", ...metadata },
});

const dbOf = (rows: ReturnType<typeof audit>[]) => {
  const findMany = vi.fn<ContactLineDb["auditLog"]["findMany"]>(async () => rows);
  return { db: { auditLog: { findMany } }, findMany };
};
const customer = { customerKey: "b:1111111111", aliases: ["p:01000000000"], companyName: "한빛테크" };
const mine = { customer, seesMemo: true };

describe("할 일에서 적은 연락", () => {
  it("통화한 것과 안 받은 것을 한국 날짜로 새것부터 보인다", async () => {
    const { db } = dbOf([
      audit("a1", "missed", "2026-03-02T01:00:00Z"),
      audit("a2", "save", "2026-03-03T15:30:00Z", { said: "다음 달에 서류를 준다고 함" }),
    ]);
    expect(await readContactLines(db, mine)).toEqual([
      { on: "2026-03-04", result: "통화함", line: "다음 달에 서류를 준다고 함" },
      { on: "2026-03-02", result: "안 받음", line: "" },
    ]);
  });

  it("말을 비운 연락도 통화함으로 보이고, 연락이 아닌 저장은 뺀다", async () => {
    const { db } = dbOf([
      audit("a1", "save", "2026-03-02T01:00:00Z", { said: "" }),
      audit("a2", "save", "2026-03-03T01:00:00Z"),
    ]);
    expect(await readContactLines(db, mine)).toEqual([{ on: "2026-03-02", result: "통화함", line: "" }]);
  });

  it("다시 걸어 달라고 한 전화와 talked 기록은 통화함으로 보이고, 일반 미루기와 서류 다시 부탁은 뺀다", async () => {
    const callbackTalk = { how: "phone" as const, text: "다시 통화하기로 했습니다.", promise: "1월 5일(화) 14:00 다시 전화하기" };
    const interviewTalk = { how: "phone" as const, text: "인터뷰 답을 다시 부탁했습니다.", promise: "12월 28일(월)까지 답 보내기" };
    const resultOnly = { how: "phone" as const, text: "선정 결과를 확인했습니다.", promise: null };
    const docsAgain = { how: "talk" as const, text: "서류를 다시 부탁했습니다.", promise: "12월 28일(월)까지 답과 서류 보내기" };
    const { db } = dbOf([
      audit("a1", "callback", "2026-03-02T01:00:00Z", { said: "다시 걸어 달라고 함", talked: callbackTalk }),
      audit("a2", "delay", "2026-03-02T02:00:00Z", { kind: "check_in" }),
      audit("a3", "delay", "2026-03-02T03:00:00Z", { kind: "docs", outcome: "asked_again", talked: docsAgain }),
      audit("a4", "delay", "2026-03-02T04:00:00Z", { kind: "interview", outcome: "asked_again", said: "", talked: interviewTalk }),
      audit("a5", "save", "2026-03-02T05:00:00Z", { kind: "review", talked: resultOnly }),
    ]);
    expect(await readContactLines(db, mine)).toEqual([
      { on: "2026-03-02", result: "통화함", line: "", talked: resultOnly },
      { on: "2026-03-02", result: "통화함", line: "", talked: interviewTalk },
      { on: "2026-03-02", result: "통화함", line: "다시 걸어 달라고 함", talked: callbackTalk },
    ]);
  });

  it("되돌린 저장은 보이지 않는다", async () => {
    const { db } = dbOf([
      audit("a1", "save", "2026-03-02T01:00:00Z", { said: "통화" }),
      audit("a2", "undo", "2026-03-02T01:01:00Z", { undoes: "a1" }),
    ]);
    expect(await readContactLines(db, mine)).toEqual([]);
  });

  it("담당이 아닌 사람에게는 고객이 말한 것을 비운다", async () => {
    const { db } = dbOf([audit("a1", "save", "2026-03-02T01:00:00Z", { said: "사정 이야기" })]);
    expect(await readContactLines(db, { ...mine, seesMemo: false })).toEqual([{ on: "2026-03-02", result: "통화함", line: "" }]);
  });

  it("본 열쇠와 별칭으로 찾고, 전화번호를 같이 쓰는 다른 업체의 연락은 뺀다", async () => {
    const phone = { customerKey: "p:01000000000", said: "통화" };
    const { db, findMany } = dbOf([
      audit("a1", "save", "2026-03-02T01:00:00Z", { ...phone, ownerName: "한빛테크" }),
      audit("a2", "save", "2026-03-03T01:00:00Z", { ...phone, ownerName: "다른상사" }),
    ]);
    expect((await readContactLines(db, mine)).map((line) => line.on)).toEqual(["2026-03-02"]);
    expect(findMany.mock.calls[0]![0].where.OR).toEqual([
      { metadata: { path: ["customerKey"], equals: "b:1111111111" } },
      { metadata: { path: ["customerKey"], equals: "p:01000000000" } },
    ]);
  });
});
