/**
 * 「강사 질문함」 — 볼 수 있는 고객사의 답을 기다리는 질문.
 * 세는 뜻은 ERP `consulting-question.service` 의 `listTaskQuestions` 와 같다: 업무 · 정책 · 절차 단계 질문 가운데 내리지 않았고 답이 빈 것.
 */
import { companiesInScope, keysOf } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideSource } from "../policy-deadline/guide-types";
import type { DeadlineGetResult } from "../policy-deadline/handler";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, journeyOwnerName, shownCompanyName } from "../policy-deadline/owner-name";
import { BadDeadlineQuery, scopeOf as requestedScopeOf, type RequestedScope } from "../policy-deadline/query";
import { DeadlineReadError, type DeadlineScope } from "../policy-deadline/scope";
import { COMPANY_LABEL, lineOf, questionRefOf, readQuestionRef, TEXT_LABEL, TITLE_LABEL, TRIED_LABEL } from "../policy-journey/question";
import type { WaitingQuestion, WaitingQuestions } from "./types";

/** 한 번에 묻는 앞머리 수. 관리자는 고객사가 수백 곳이라 나눠 읽는다. */
const CHUNK = 200;

/**
 * 답이 비었을 수 있는 줄만 DB 에서 고른다. 빈칸만 든 답도 기다림이라 `trim()` 이 지우는 글자로 시작하는 답까지 받고,
 * 정말 빈 답인지는 읽은 뒤에 가린다.
 */
const BLANK_STARTS = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
const BLANK_ANSWER = ["", ...[...BLANK_STARTS].map((char) => ({ startsWith: char }))].map((answer) => ({ answer }));

interface QuestionRow {
  id: string;
  title: string;
  body: string;
  answer: string;
  taskRef: string | null;
  createdAt: Date;
}

interface TrackRow {
  id: string;
  customerKey: string;
  policyName: string;
}

export interface WaitingQuestionDb {
  consultingCard: {
    findMany(args: {
      where: {
        archivedAt: null;
        AND: [{ OR: { answer: string | { startsWith: string } }[] }, { OR: { taskRef: { startsWith: string } }[] }];
      };
      select: { [Field in keyof QuestionRow]: true };
    }): Promise<QuestionRow[]>;
  };
  policyTrack: {
    findMany(args: {
      where: { customerKey: { in: string[] }; section: "government-subsidy" };
      select: { [Field in keyof TrackRow]: true };
    }): Promise<TrackRow[]>;
  };
}

export interface WaitingQuestionDeps {
  now: Date;
  src: { guide: GuideSource };
  db: WaitingQuestionDb;
}

interface Asked {
  customerKey: string;
  bucketKey: string | null;
  /** 절차 단계 질문만 — 절차 줄의 정책 이름. */
  policyName?: string;
}

/** `todo:<고객 열쇠>:<할 일>` · `policy:<고객 열쇠>|<정책>` · `step:<절차 줄>:<단계>`. 열쇠에 쌍점이 들어 있어 뒤에서 자른다. */
function askedOf(ref: string | null, tracks: ReadonlyMap<string, TrackRow>): Asked | null {
  const policy = readQuestionRef(ref);
  if (policy) return policy;
  const cut = ref?.lastIndexOf(":") ?? -1;
  if (!ref || cut === ref.length - 1) return null;
  if (ref.startsWith("todo:")) {
    const customerKey = ref.slice("todo:".length, cut);
    return customerKey ? { customerKey, bucketKey: null } : null;
  }
  const track = ref.startsWith("step:") ? tracks.get(ref.slice("step:".length, cut)) : undefined;
  return track ? { customerKey: track.customerKey, bucketKey: null, policyName: track.policyName } : null;
}

export async function readWaitingQuestions(scope: DeadlineScope, deps: WaitingQuestionDeps): Promise<WaitingQuestions> {
  const today = kstDateKey(deps.now);
  const companies = await companiesInScope(scope, deps.src.guide);
  if (companies.length === 0) return { today, rows: [] };

  const holders = new Map<string, GuideCompanyRow[]>();
  for (const company of companies) {
    for (const key of keysOf(company)) holders.set(key, [...(holders.get(key) ?? []), company]);
  }
  // ERP 업무판과 같이 무상지원금 절차 줄만 센다 — 고용지원금 업무가 섞이면 두 앱의 숫자가 달라진다.
  const tracks = await deps.db.policyTrack.findMany({
    where: { customerKey: { in: [...holders.keys()] }, section: "government-subsidy" },
    select: { id: true, customerKey: true, policyName: true },
  });
  const trackById = new Map(tracks.map((track) => [track.id, track]));
  const prefixes = [
    ...[...holders.keys()].flatMap((key) => [`todo:${key}:`, questionRefOf(key, "")]),
    ...tracks.map((track) => `step:${track.id}:`),
  ];

  const reads: Promise<QuestionRow[]>[] = [];
  for (let at = 0; at < prefixes.length; at += CHUNK) {
    const refs = prefixes.slice(at, at + CHUNK).map((startsWith) => ({ taskRef: { startsWith } }));
    reads.push(
      deps.db.consultingCard.findMany({
        where: { archivedAt: null, AND: [{ OR: BLANK_ANSWER }, { OR: refs }] },
        select: { id: true, title: true, body: true, answer: true, taskRef: true, createdAt: true },
      }),
    );
  }
  const cards = new Map((await Promise.all(reads)).flat().map((card) => [card.id, card]));

  const rows = [...cards.values()].flatMap((card): WaitingQuestion[] => {
    if (card.answer.trim() !== "") return [];
    const asked = askedOf(card.taskRef, trackById);
    if (!asked) return [];
    // 전화번호 열쇠는 다른 업체와 같이 쓸 수 있다. 세 종류 모두 질문에 적힌 상호로 가른다.
    const written = lineOf(card.body, COMPANY_LABEL);
    const ownerName = journeyOwnerName(asked.customerKey, written);
    const sharing = holders.get(asked.customerKey) ?? [];
    const owned = sharing.filter((company) => isOwnRow({ customerKey: asked.customerKey, ownerName }, company));
    // 상호가 바뀐 업체의 질문은 어느 업체와도 맞지 않는다. 담당자에게는 남의 질문일 수 있어 빼고,
    // 전체를 보는 관리자에게는 적힌 상호 그대로 보인다. 여기서도 빼면 답할 사람이 없다.
    const renamed = owned.length === 0 && scope.kind === "all";
    const candidates = renamed ? sharing : owned;
    const company = candidates.find((found) => found.customerKey === asked.customerKey) ?? candidates[0];
    if (!company) return [];
    return [{
      id: card.id,
      customerKey: company.customerKey,
      companyName: (renamed && written) || shownCompanyName(company.customerKey, company.companyName),
      bucketKey: asked.bucketKey,
      policyTitle: asked.policyName?.trim() || lineOf(card.body, TITLE_LABEL),
      text: lineOf(card.body, TEXT_LABEL) || card.title,
      tried: lineOf(card.body, TRIED_LABEL),
      askedAt: card.createdAt.toISOString(),
    }];
  });
  return { today, rows: rows.sort((a, b) => a.askedAt.localeCompare(b.askedAt) || a.id.localeCompare(b.id)) };
}

function fail(status: number, code: string, message: string): DeadlineGetResult {
  return { status, body: { success: false, error: { code, message } } };
}

/** `GET …?scope=mine|all`. 앱은 `scopeOf` 로 보는 범위만 정해 넘긴다. */
export async function handleQuestionsGet(
  params: URLSearchParams,
  scopeOf: (requested: RequestedScope) => DeadlineScope | Promise<DeadlineScope>,
  deps: WaitingQuestionDeps,
): Promise<DeadlineGetResult> {
  try {
    const scope = await scopeOf(requestedScopeOf(params.get("scope")));
    return { status: 200, body: { success: true, data: await readWaitingQuestions(scope, deps) } };
  } catch (error) {
    if (error instanceof BadDeadlineQuery) return fail(400, "BAD_REQUEST", error.message);
    if (error instanceof DeadlineReadError) return fail(error.status, error.code, error.message);
    console.error("[policy-work] 강사 질문함 읽기 실패", error instanceof Error ? error.name : "unknown");
    return fail(500, "INTERNAL", "강사 질문함을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}
