/**
 * 「막혔어요 → 방법을 모르겠음」에 적은 글을 강사 질문함에 넣는다.
 * ERP 의 업무 질문 카드와 같은 표·같은 글 모양이라 관리자는 한곳에서 답하고, 두 앱이 같은 함수로 남긴다.
 */
import { keysOf } from "../policy-deadline/guide-load";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import type { JourneyCustomer } from "./action-types";

const TITLE_MAX = 120;
const PREFIX = "policy:";
export const TEXT_LABEL = "막힌 것: ";
/** ERP 업무 질문만 적는 줄. 공용 「막혔어요」는 묻지 않는다. */
export const TRIED_LABEL = "직접 해 본 것: ";
export const TITLE_LABEL = "대상 업무: ";
export const COMPANY_LABEL = "업체: ";

export interface QuestionCard {
  id: string;
  title: string;
  body: string;
  answer: string;
  taskRef: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewQuestionCard {
  domain: string;
  kind: string;
  title: string;
  body: string;
  answer: string;
  tags: string[];
  confidence: string;
  sourceType: string;
  authorId: string;
  reviewedAt: Date;
  taskRef: string;
}

export interface QuestionWriteDb {
  consultingCard: {
    create(args: { data: NewQuestionCard }): Promise<{ id: string }>;
    updateMany(args: { where: { id: string; answer: string; archivedAt: null }; data: { archivedAt: Date } }): Promise<{ count: number }>;
  };
}

export interface QuestionReadDb {
  consultingCard: {
    findMany(args: {
      where: { archivedAt: null; OR: { taskRef: { startsWith: string } }[] };
      orderBy: { createdAt: "desc" };
      take: number;
      select: { [Field in keyof QuestionCard]: true };
    }): Promise<QuestionCard[]>;
  };
}

export type QuestionDb = QuestionWriteDb & QuestionReadDb;

export interface NewQuestion {
  customerKey: string;
  companyName: string;
  bucketKey: string;
  title: string;
  category: string;
  text: string;
  authorId: string;
  now: Date;
}

export interface PolicyQuestion {
  id: string;
  customerKey: string;
  bucketKey: string;
  title: string;
  text: string;
  answer: string;
  askedAt: string;
  answeredAt: string | null;
}

/** 고객 열쇠와 정책 열쇠에 모두 쌍점이 들어갈 수 있어 「|」로 나눈다. */
export const questionRefOf = (customerKey: string, bucketKey: string): string => `${PREFIX}${customerKey}|${bucketKey}`;

export function readQuestionRef(ref: string | null): { customerKey: string; bucketKey: string } | null {
  if (!ref?.startsWith(PREFIX)) return null;
  const rest = ref.slice(PREFIX.length);
  const cut = rest.indexOf("|");
  const customerKey = rest.slice(0, cut);
  const bucketKey = rest.slice(cut + 1);
  return cut > 0 && bucketKey ? { customerKey, bucketKey } : null;
}

const domainOf = (category: string): string => (category === "정책자금" ? "policy-fund" : category === "인증제도" ? "cert" : "sojt");

export async function writeQuestion(tx: QuestionWriteDb, asked: NewQuestion): Promise<{ id: string }> {
  // 질문함은 이름표가 붙은 줄 하나를 읽어 보여 준다. 줄이 나뉘면 뒤가 사라진다.
  const text = asked.text.replace(/\s*\n\s*/g, " ").trim() || `「${asked.title}」을 진행하다가 막혔습니다. 무엇부터 하면 될까요?`;
  const { id } = await tx.consultingCard.create({
    data: {
      domain: domainOf(asked.category),
      kind: "process",
      title: `[질문] ${asked.companyName} — ${asked.title}`.slice(0, TITLE_MAX),
      body: ["[업무 질문]", `${TITLE_LABEL}${asked.title}`, `${COMPANY_LABEL}${asked.companyName}`, `${TEXT_LABEL}${text}`, "", "이 업무를 진행하려면 어떻게 해야 하는지 알려 주세요."].join("\n"),
      answer: "",
      tags: ["업무 질문"],
      confidence: "needs-check",
      sourceType: "guess",
      authorId: asked.authorId,
      reviewedAt: asked.now,
      taskRef: questionRefOf(asked.customerKey, asked.bucketKey),
    },
  });
  return { id };
}

/** 저장을 되돌릴 때 질문도 내린다. 그사이 답이 달렸으면 답을 볼 수 있게 둔다. */
export async function takeBackQuestion(tx: QuestionWriteDb, id: string, now: Date): Promise<void> {
  await tx.consultingCard.updateMany({ where: { id, answer: "", archivedAt: null }, data: { archivedAt: now } });
}

export const lineOf = (body: string, label: string): string =>
  body.split("\n").find((line) => line.startsWith(label))?.slice(label.length).trim() ?? "";

export async function readQuestions(db: QuestionReadDb, customer: JourneyCustomer): Promise<PolicyQuestion[]> {
  const cards = await db.consultingCard.findMany({
    where: { archivedAt: null, OR: keysOf(customer).map((key) => ({ taskRef: { startsWith: questionRefOf(key, "") } })) },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { id: true, title: true, body: true, answer: true, taskRef: true, createdAt: true, updatedAt: true },
  });
  return cards.flatMap((card) => {
    const ref = readQuestionRef(card.taskRef);
    if (!ref) return [];
    // 전화번호 열쇠는 다른 업체와 같이 쓸 수 있다. 질문에 적힌 상호로 가른다.
    const ownerName = journeyOwnerName(ref.customerKey, lineOf(card.body, COMPANY_LABEL));
    if (!isOwnRow({ customerKey: ref.customerKey, ownerName }, customer)) return [];
    return [{
      id: card.id,
      ...ref,
      title: lineOf(card.body, TITLE_LABEL),
      text: lineOf(card.body, TEXT_LABEL),
      answer: card.answer,
      askedAt: card.createdAt.toISOString(),
      answeredAt: card.answer.trim() ? card.updatedAt.toISOString() : null,
    }];
  });
}
