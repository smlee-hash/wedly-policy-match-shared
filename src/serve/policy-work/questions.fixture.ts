/**
 * 「강사 질문함」 시험 자료 — 고객사 · 절차 줄 · 업무 질문 카드와, 그 조건대로 골라 주는 가짜 DB.
 * 가짜 DB 는 넘겨받은 조건을 그대로 따져야 한다. 조건이 빠지면 시험이 잡아낸다.
 */
import type { GuideCompanyRow, GuideSource } from "../policy-deadline/guide-types";
import type { WaitingQuestionDb } from "./questions";

export const companyRow = (customerKey: string, companyName: string, aliases: string[] = [], owner = "김담당"): GuideCompanyRow => ({
  customerKey,
  aliases,
  companyName,
  owner,
  ownerHasAccount: true,
  region: "",
  industry: "",
});

export interface FixtureCard {
  id: string;
  title: string;
  body: string;
  answer: string;
  taskRef: string | null;
  createdAt: Date;
  archivedAt: Date | null;
  authorId: string;
}

export interface FixtureTrack {
  id: string;
  customerKey: string;
  section: string;
  policyName: string;
}

/** 두 앱이 질문 카드에 적는 글 모양(ERP `buildTaskQuestionBody` · 공용 `writeQuestion`). */
export const card = (
  id: string,
  taskRef: string,
  asked: { company: string; title?: string; text?: string; tried?: string; answer?: string; day?: string; archived?: boolean },
): FixtureCard => ({
  id,
  title: `[질문] ${asked.company} — ${asked.title ?? "업무"}`,
  body: [
    "[업무 질문]",
    `대상 업무: ${asked.title ?? "업무"}`,
    `업체: ${asked.company}`,
    ...(asked.text === "" ? [] : [`막힌 것: ${asked.text ?? `${id} 질문`}`]),
    ...(asked.tried === "" ? [] : [`직접 해 본 것: ${asked.tried ?? "전화를 해 봤습니다"}`]),
    "",
    "이 업무를 진행하려면 어떻게 해야 하는지 알려 주세요.",
  ].join("\n"),
  answer: asked.answer ?? "",
  taskRef,
  createdAt: new Date(`${asked.day ?? "2026-12-20"}T01:00:00Z`),
  archivedAt: asked.archived ? new Date("2026-12-21T01:00:00Z") : null,
  authorId: "author-1",
});

export const track = (id: string, customerKey: string, policyName: string, section = "government-subsidy"): FixtureTrack => ({
  id,
  customerKey,
  section,
  policyName,
});

export function questionSource(companies: readonly GuideCompanyRow[]): GuideSource {
  return {
    read: {
      companies: async () => [],
      buckets: async () => [],
      matchCounts: async () => [],
      matches: async () => [],
      matchKeys: async () => [],
      progress: async () => [],
      lastRun: async () => null,
    },
    companies: async ({ customerKeys }) => companies.filter((company) => !customerKeys || customerKeys.includes(company.customerKey)),
    states: async () => [],
    stages: async () => [],
    days: async () => [],
    lastRounds: async () => [],
  };
}

export function questionDb(cards: readonly FixtureCard[], tracks: readonly FixtureTrack[] = []): WaitingQuestionDb {
  return {
    consultingCard: {
      findMany: async ({ where }) => {
        const [answers, refs] = where.AND;
        return cards
          .filter((row) => row.archivedAt === where.archivedAt)
          .filter((row) => answers.OR.some(({ answer }) => (typeof answer === "string" ? row.answer === answer : row.answer.startsWith(answer.startsWith))))
          .filter((row) => refs.OR.some(({ taskRef }) => row.taskRef?.startsWith(taskRef.startsWith)))
          .map(({ id, title, body, answer, taskRef, createdAt }) => ({ id, title, body, answer, taskRef, createdAt }));
      },
    },
    policyTrack: {
      findMany: async ({ where }) =>
        tracks
          .filter((row) => where.customerKey.in.includes(row.customerKey) && row.section === where.section)
          .map(({ id, customerKey, policyName }) => ({ id, customerKey, policyName })),
    },
  };
}
