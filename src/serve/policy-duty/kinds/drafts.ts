/** 두 종류가 나눠 갖는 초안 — 안내 줄(처음 · 그 뒤)과 받을 자료(기본 · 그 밖). */
import { addBusinessDays, addDays } from "../../policy-deadline/business-days";
import { squash } from "../../policy-journey/linked";
import { placeOf } from "../../policy-journey/rules";
import type { CustomerFacts, DutyClock, JourneyFact, MaterialFact, Ready } from "../facts";
import { DUTY_LIMITS } from "../limits";
import { needsOf, prepOf } from "../prep";
import type { DutyAsk } from "../types";
import { beforeClose, daysBeforeClose, firstContactOn, followUpOf, isApplying, isLive, kstOn, ofPolicy, waitOf, type DutyDraft } from "./define";
import { settledOn } from "./meet";
import { sameTry } from "./money";

/** 아직 안내하지 않은 정책 가운데 지금 안내해도 되는 것. 다시 볼 날은 사람이 정한 것이라 판정과 상관없이 지킨다. */
const mayGuide = (row: JourneyFact): boolean => row.followUpOn !== null || row.fit === "can-apply" || row.fit === "need-materials";

const foundOf = (journeys: readonly JourneyFact[], today: string): JourneyFact[] => journeys.filter((row) => isLive(row, today) && placeOf(row) === "found");

/** 지금 안내해도 되는 정책. 마감이 가까운 것부터다. */
export const guidable = (journeys: readonly JourneyFact[], today: string): JourneyFact[] =>
  foundOf(journeys, today)
    .filter(mayGuide)
    .sort((a, b) => (a.applyEnd ?? "9999").localeCompare(b.applyEnd ?? "9999"));

/** 성공보수를 다 받은 날. */
const paidDays = ({ claims }: Pick<CustomerFacts, "claims">): string[] => (claims ?? []).flatMap(({ paidOn }) => paidOn ?? []);

/** 고객이 거절했거나 떨어진 정책. */
const isEnded = (row: JourneyFact): boolean => ["declined", "lost"].includes(placeOf(row));

/** 담당의 차례보다 먼저 안내할 날 — 서류 준비를 시작할 날(`prep`), 피드백을 마친 날과 다른 정책이 끝난 다음 날(`other`). */
function earlierOn(
  rest: readonly JourneyFact[],
  guidedOn: string | undefined,
  facts: Ready<"journeys">,
  clock: DutyClock,
): { prep: string[]; other: string[] } {
  // 한 번도 이야기하지 못한 고객은 첫 인사가 먼저다.
  if (facts.contacts && firstContactOn({ ...facts, contacts: facts.contacts }) === null) return { prep: [], other: [] };
  const { today, isDayOff } = clock;
  const prep = rest.flatMap((row) => prepOf(row.applyEnd, needsOf(row.bucketKey, facts).docs, clock)?.on ?? []);
  const settledDay = guidedOn === undefined && facts.feedback ? settledOn({ feedback: facts.feedback, marks: facts.marks }) : null;
  const settled = settledDay === null ? [] : [settledDay];
  // 고객이 거절했거나, 떨어졌거나, 성공보수까지 받은 날이다. 그 뒤에 다른 정책을 안내했으면 이미 이어 간 것이다.
  const lost = facts.journeys.flatMap((row) => {
    const place = placeOf(row);
    const on =
      place === "declined"
        ? kstOn(row.decidedAt)
        : place === "lost"
          ? (row.closedOn ?? facts.outcomes?.find((o) => sameTry(row, o))?.failedOn)
          : null;
    // 그날이나 그 뒤에 안내한 다른 정책이 아직 살아 있으면 다음 정책은 그것이다.
    const wentOn = facts.journeys.some((other) => other !== row && !isEnded(other) && on && (kstOn(other.guidedAt) ?? "") >= on);
    return on && !wentOn ? [on] : [];
  });
  const ended = [
    // 안내한 날 바로 거절한 것은 그 정책의 답이다.
    ...lost.filter((on) => guidedOn === undefined || on >= guidedOn),
    ...paidDays(facts).filter((on) => guidedOn === undefined || on > guidedOn),
  ];
  // 오래전에 끝난 고객까지 한꺼번에 당기지 않는다.
  const recent = ended.filter((on) => on >= addDays(today, -DUTY_LIMITS.silentDays)).map((on) => addBusinessDays(on, 1, isDayOff));
  return { prep: prep.sort(), other: [...recent, ...settled] };
}

export function guideDrafts(facts: Ready<"journeys" | "turn">, clock: DutyClock): DutyDraft[] {
  if (facts.customer.finished) return [];
  const { today, isDayOff } = clock;
  const waiting = guidable(facts.journeys, today);
  const own = waiting.flatMap((row): DutyDraft[] => {
    const { followUpOn, applyEnd, guideDue } = row;
    const base = { ...ofPolicy(row), since: row.firstSeenOn, applyEnd, facts: { foundOn: row.firstSeenOn } };
    if (followUpOn) {
      const { reason, facts: why } = waitOf(row);
      return [
        {
          ...base,
          ...followUpOf(row),
          reason,
          facts: { ...base.facts, ...why },
          dueOn: beforeClose(followUpOn, applyEnd, isDayOff),
          dueAt: null,
          ...(row.laterAt && { stageAt: row.laterAt }),
        },
      ];
    }
    if (guideDue === null) return [];
    return [{ ...base, reason: guideDue.at ? "guide_closing" : "guide_due", dueOn: guideDue.on, dueAt: guideDue.at }];
  });
  // 기한이 있는 안내가 이번 차례를 겸한다. 다시 볼 날을 미룬 정책은 다른 새 정책의 차례를 대신하지 못한다.
  const rest = waiting.filter((row) => !row.followUpOn && row.guideDue === null);
  if (rest.length === 0 || waiting.some((row) => !row.followUpOn && row.guideDue !== null)) return own;
  // 이번 차례는 마지막 안내 뒤에 시작했다. 안내한 적이 없으면 정책을 처음 본 날부터다.
  const guidedOn = facts.journeys.flatMap((row) => kstOn(row.guidedAt) ?? []).sort().at(-1);
  const found = rest.map((row) => row.firstSeenOn).sort();
  const since = guidedOn ?? found[0]!;
  const turnOn = facts.turn.on;
  const { prep, other } = earlierOn(rest, guidedOn, facts, clock);
  const [early] = [...prep, ...other].sort();
  if (early === undefined && !turnOn) return own;
  const isEarly = early !== undefined && (!turnOn || early < turnOn);
  // 거절했거나 떨어졌거나 성공보수까지 받은 정책이 있으면 「다음 정책」을 안내하는 차례다.
  const isNext = paidDays(facts).length > 0 || facts.journeys.some(isEnded);
  const dueOn = isEarly ? early : turnOn!;
  return [
    ...own,
    {
      target: "",
      since,
      reason: "turn",
      dueOn: isEarly && dueOn < since ? since : dueOn,
      applyEnd: rest[0]!.applyEnd,
      facts: {
        foundOn: found.at(-1)!,
        found: rest.length,
        closesOn: rest[0]!.applyEnd,
        ...(prep[0] !== undefined && { startOn: prep[0] }),
        ...(isNext && { next: 1 }),
      },
      backlog: isEarly || facts.turn.ours,
    },
  ];
}

/** AI 가 아직 확인하는 정책의 안내를 숨겨, 안내 할 일이 하나도 서지 않은 고객인가. */
export function isChecking(facts: CustomerFacts, clock: DutyClock): boolean {
  const { customer, journeys, turn } = facts;
  if (customer.finished || journeys === null) return false;
  const hidden = foundOf(journeys, clock.today).some((row) => row.fit === "reading" && !mayGuide(row));
  return hidden && (turn === null || guideDrafts({ ...facts, journeys, turn }, clock).length === 0);
}

const BASIC_FACTS = new Set([
  "region",
  "place",
  "industry",
  "opened",
  "businessAge",
  "revenue",
  "lastYearRevenue",
  "employees",
  "companyScale",
  "isCorporation",
  "taxDelinquent",
  "representativeBirth",
  "representativeAge",
  "creditNice",
  "creditKcb",
  "creditScore",
]);

/** 판정 엔진의 열쇠(`flag:taxDelinquent` · `industry:47`)가 기본 자료인가. */
export const isBasicFact = (factKey: string): boolean => factKey.split(":", 2).some((part) => BASIC_FACTS.has(part));

export const materialAsk = (row: MaterialFact): DutyAsk => ({
  factKey: row.factKey,
  label: row.label,
  doc: row.doc,
  ask: row.ask,
  policyCount: row.bucketKeys.length,
  got: false,
});

export type MaterialReady = Ready<"contacts" | "materials" | "callDocs" | "journeys">;

const BIZ_CERT = "사업자등록증";

/**
 * 받을 것 하나에 초안 하나. 모두 마디가 빈 글자라 한 줄로 합쳐진다. `basic` = 기본 자료가 섞여 있다.
 * 판정 자료는 먼저 받을 것과 신청하기로 한 정책에 걸린 것만 내고, 안 낸 수를 `others` 로 싣는다.
 */
export function materialDrafts(facts: MaterialReady, { today, isDayOff }: DutyClock): { drafts: DutyDraft[]; basic: boolean } {
  if (facts.customer.finished) return { drafts: [], basic: false };
  const firstOn = firstContactOn(facts);
  const judged = facts.materials.state === "ready" && firstOn !== null ? facts.materials : null;
  const going = new Set(facts.journeys.filter((journey) => isApplying(journey, facts.outcomes ?? [], today)).map((journey) => journey.bucketKey));
  // 신청하기로 한 정책에 걸린 것은 그 정책의 신청 줄이 받는다. 신청 줄을 세울 수 없을 때만 여기서 받는다.
  const isGoing = (row: MaterialFact): boolean => row.bucketKeys.some((key) => going.has(key));
  const carried = facts.outcomes === null ? [] : (judged?.rows ?? []).filter(isGoing);
  const all = (judged?.rows ?? []).filter((row) => !carried.includes(row));
  const rows = all.filter((row) => row.first || isGoing(row));
  const others = all.length - rows.length;

  const asked = rows.map((row): DutyDraft => {
    const wanting = facts.journeys.filter((journey) => row.bucketKeys.includes(journey.bucketKey));
    // 단계 줄이 없는 정책(손대지 않은 상품)만 물으면 판정이 처음 물은 날부터 센다.
    const seen = [...wanting.map((journey) => journey.firstSeenOn), ...(row.since ? [row.since] : [])].sort()[0];
    const [first] = wanting.sort((a, b) => (a.applyEnd ?? "9999").localeCompare(b.applyEnd ?? "9999"));
    const from = seen ?? judged!.judgedOn;
    const since = from > firstOn! ? from : firstOn!;
    const soft = addBusinessDays(since, DUTY_LIMITS.materialWorkdays, isDayOff);
    const hard = row.closesOn === null ? null : daysBeforeClose(row.closesOn, DUTY_LIMITS.materialBeforeCloseWorkdays, isDayOff);
    const closing = hard !== null && hard < soft;
    const due = closing ? hard : soft;
    return {
      target: "",
      since,
      reason: closing ? "materials_closing" : row.reason === "stale" ? "materials_stale" : "materials_missing",
      dueOn: due < since ? since : due,
      applyEnd: row.closesOn,
      spread: row.closesOn === null,
      facts: { closesOn: row.closesOn, policy: first?.title ?? null, firstOn, others },
      asks: [materialAsk(row)],
    };
  });

  const docAsk = (name: string, got: boolean): DutyAsk => ({ factKey: `doc:${name}`, label: name, doc: name, ask: "", policyCount: 0, got });
  // 사업자번호를 모르는 고객은 판정이 돌지 않는다. 판정표가 없어도 이것부터 받는다.
  const basicDocs = facts.customer.needsBizCert && firstOn !== null ? [BIZ_CERT] : [];
  const unjudged = basicDocs.map((name): DutyDraft => ({
    target: "",
    since: firstOn!,
    reason: "materials_missing",
    dueOn: addBusinessDays(firstOn!, DUTY_LIMITS.materialWorkdays, isDayOff),
    spread: true,
    facts: { closesOn: null, policy: null, firstOn, others },
    asks: [docAsk(name, false)],
  }));

  // 이미 같은 서류를 묻고 있으면 통화에서 읽은 것은 겹친다.
  const applyDocs = (facts.outcomes === null ? [] : (facts.policyDocs ?? [])).filter(({ bucketKey }) => going.has(bucketKey));
  const askedDocs = new Set([
    ...[...rows, ...carried].map((row) => squash(row.doc)),
    ...basicDocs.map(squash),
    ...applyDocs.flatMap(({ docs }) => docs.filter((doc) => !doc.got).map(({ name }) => squash(name))),
  ]);
  const called = facts.callDocs
    .filter((doc) => !doc.got && !askedDocs.has(squash(doc.name)))
    .map((doc): DutyDraft => ({
      target: "",
      since: doc.calledOn,
      reason: "call_docs",
      dueOn: addBusinessDays(doc.calledOn, DUTY_LIMITS.materialWorkdays, isDayOff),
      spread: true,
      oldMarks: [doc.key],
      facts: { calledOn: doc.calledOn, firstOn, others },
      asks: [docAsk(doc.name, false)],
    }));

  const drafts = [...asked, ...unjudged, ...called];
  if (drafts.length > 0) {
    const from = drafts.map((draft) => draft.since).sort()[0]!;
    // 아직 묻는 서류는 전에 받은 적이 있어도 「받음」이 아니다. 같은 이름이 겹치면 줄에는 앞의 것만 남는다.
    const missing = new Set(drafts.flatMap((draft) => draft.asks!.map((ask) => squash(ask.doc))));
    const received = facts.callDocs.filter((doc) => doc.got && doc.calledOn >= from && !missing.has(squash(doc.name)));
    drafts[0]!.asks!.push(...received.map((doc) => docAsk(doc.name, true)));
  }
  return { drafts, basic: basicDocs.length > 0 || rows.some((row) => isBasicFact(row.factKey)) };
}
