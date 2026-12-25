/**
 * 「오늘 안내할 고객사」 통화 결과 저장(NO.1061) — 담당 확인·오류는 「해당 없음」(`./dismiss`)과 같다.
 * 업체 연락 상태와 정책 단계 이동은 앱의 `commit` 한 번이 함께 쓰고, 업무 현황에는 그 뒤에 올린다 —
 * 판 번호로 거절된 저장이 업무 현황에 줄을 남기지 않게.
 */
import { openPlaceOf } from "../policy-journey/rules";
import { addDays } from "./business-days";
import { afterCall, GUIDE_AHEAD_DAYS, isOpenOn, isPostponed, pickPolicies, type GuideAnswer } from "./daily-plan";
import { planPolicyOf, type GuideMatch, type GuideState } from "./guide-day";
import { loadGuideCompanies } from "./guide-load";
import { listedBucketKeys } from "./guide-read";
import type { GuideAnswerInput, GuideSaveDeps, GuideSaveInput, GuideSaveResult } from "./guide-types";
import { kstDateKey } from "./kst";
import { DeadlineProgressError, NOT_ASSIGNED_MESSAGE, type ProgressActor } from "./progress";
import { isCustomerKey } from "./query";
import { DISMISS_REASONS } from "./types";

export const GUIDE_BAD_BODY_MESSAGE = "고객 답을 다시 고르세요.";
export const GUIDE_BAD_DATE_MESSAGE = "다음 연락일은 내일부터 1년 안의 영업일로 골라 주세요.";
export const GUIDE_CONFLICT_MESSAGE = "다른 사람이 먼저 저장했습니다. 바뀐 내용을 확인한 뒤 다시 저장해 주세요.";

const MAX_ANSWERS = 20;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isVersion = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** 실제로 있는 날짜의 YYYY-MM-DD 인가. */
function isDateKey(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const time = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(v);
}

const bad = (message = GUIDE_BAD_BODY_MESSAGE) => new DeadlineProgressError(400, "BAD_REQUEST", message);

export function readGuideSaveBody(body: unknown): GuideSaveInput {
  if (!isRecord(body)) throw bad();
  const { customerKey, version, reached, answers, nextContact } = body;
  if (typeof customerKey !== "string" || !isCustomerKey(customerKey)) throw bad();
  if (!isVersion(version) || typeof reached !== "boolean") throw bad();
  if (!Array.isArray(answers) || answers.length > MAX_ANSWERS || (!reached && answers.length > 0)) throw bad();

  const seen = new Set<string>();
  const parsed = answers.map((item: unknown): GuideAnswerInput => {
    if (!isRecord(item) || typeof item.bucketKey !== "string" || !isVersion(item.version)) throw bad();
    const bucketKey = item.bucketKey.trim();
    if (!bucketKey || bucketKey.length > 300 || seen.has(bucketKey)) throw bad();
    seen.add(bucketKey);
    const { answer } = item;
    if (answer !== "go" && answer !== "hold" && answer !== "no") throw bad();
    if (answer !== "no") return { bucketKey, answer, reason: null, version: item.version };
    const reason = DISMISS_REASONS.find((r) => r === item.reason);
    if (!reason) throw bad("신청하지 않는 까닭을 골라 주세요.");
    return { bucketKey, answer, reason, version: item.version };
  });

  const picked = nextContact ?? null;
  if (picked !== null && !isDateKey(picked)) throw bad(GUIDE_BAD_DATE_MESSAGE);
  return { customerKey, version, reached, answers: parsed, nextContact: picked };
}

/** 이미 끝나 결과를 더 남길 수 없는 정책인가. */
function isOver({ stage, dismissed }: GuideMatch): boolean {
  return dismissed || openPlaceOf(stage) === null;
}

export async function saveGuide(input: GuideSaveInput, actor: ProgressActor, now: Date, deps: GuideSaveDeps): Promise<GuideSaveResult> {
  const today = kstDateKey(now);
  const company = await deps.readCompany(input.customerKey);
  // 담당이 아니면 업체가 있는지도 알리지 않는다.
  if (!(await deps.isAssigned(actor, company))) throw new DeadlineProgressError(403, "FORBIDDEN", NOT_ASSIGNED_MESSAGE);
  if (!company) throw new DeadlineProgressError(404, "NOT_FOUND", "고객사를 찾지 못했습니다.");

  const picked = input.nextContact;
  if (picked !== null && (picked <= today || picked > addDays(today, GUIDE_AHEAD_DAYS) || deps.isDayOff(picked))) {
    throw bad(GUIDE_BAD_DATE_MESSAGE);
  }

  const [{ company: guide, stateRow, stages }] = await loadGuideCompanies([company], deps.src);
  const conflict = (message = GUIDE_CONFLICT_MESSAGE) => new DeadlineProgressError(409, "CONFLICT", message);
  if (stateRow.version !== input.version) throw conflict();
  const before = stateRow.state;
  if (!input.reached && before.guidedOn === today) throw conflict("오늘 통화에서 들은 고객 답이 이미 저장돼 있습니다.");

  const matches = new Map(guide.matches.map((m) => [m.bucket.bucketKey, m]));
  const answered = input.answers.map((answer) => {
    const match = matches.get(answer.bucketKey);
    if (!match) throw new DeadlineProgressError(404, "NOT_FOUND", "이 고객사에 맞는 정책이 아닙니다.");
    const stage = stages.get(answer.bucketKey) ?? null;
    if ((stage?.version ?? 0) !== answer.version || isOver(match)) throw conflict();
    return { answer, match, stage };
  });

  const policies = guide.matches.map(planPolicyOf);
  if (input.reached && answered.length === 0) {
    // 담당이 본 것은 아침에 고정된 목록이다 — 그 정책이 낮에 모두 끝났으면 물을 답이 없다.
    const listed = listedBucketKeys(await deps.src.days(today), company);
    const shown = listed === null ? policies : policies.filter((p) => listed.includes(p.bucketKey));
    if (pickPolicies(shown, today).length > 0) throw bad("알려 준 정책의 고객 답을 하나 이상 고르세요.");
  }

  // 오늘 묻지 못한 답 대기 정책은 「생각해 봄」으로 쳐 다시 연락할 날이 남게 한다. 다시 볼 날을 정해 둔 정책은 그 날을 지킨다.
  const spoken = new Set(input.answers.map((a) => a.bucketKey));
  const silent = policies.filter((p) => !spoken.has(p.bucketKey) && isOpenOn(p, today));
  const postponed = silent.flatMap((p) => (isPostponed(p, today) ? [p.followUpOn] : []));
  const unasked = silent.filter((p) => p.state === "follow" && !isPostponed(p, today));
  // 같은 날 「안 받음」을 다시 눌러도 한 번으로 센다.
  const missed = input.reached ? 0 : before.lastContact === today ? Math.max(before.missed, 1) : before.missed + 1;
  const { nextContact, done } = afterCall({
    today,
    reached: input.reached,
    answers: [...input.answers.map((a) => a.answer), ...unasked.map((): GuideAnswer => "hold")],
    missed,
    closing: [...answered.filter(({ answer }) => answer.answer !== "no").map(({ match }) => planPolicyOf(match)), ...unasked].map((p) => p.applyEnd),
    isDayOff: deps.isDayOff,
  });
  const state: GuideState = {
    nextContact: picked ?? [...postponed, ...(nextContact === null ? [] : [nextContact])].sort()[0] ?? null,
    lastContact: today,
    guidedOn: done ? today : before.guidedOn,
    openSince: null,
    missed,
  };

  const { customerKey, companyName } = company;
  await deps.commit({
    customerKey,
    companyName,
    staleKeys: stateRow.staleKeys,
    version: input.version,
    state,
    before: stateRow.stored ?? stateRow.state,
    aliases: company.aliases,
    answers: answered.map(({ answer, stage }) => ({ ...answer, stage })),
    actor,
    now,
  });

  const progressFailed: string[] = [];
  for (const { answer, match } of answered) {
    if (answer.answer !== "go" || match.inProgress) continue;
    try {
      await deps.startProgress({ customerKey, bucketKey: answer.bucketKey, actor });
    } catch (error) {
      console.error("[policy-guide] 업무 현황 추가 실패", error instanceof Error ? error.name : "unknown");
      progressFailed.push(answer.bucketKey);
    }
  }
  return { customerKey, state, version: input.version + 1, progressFailed };
}
