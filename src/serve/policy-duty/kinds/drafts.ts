/** 두 종류가 나눠 갖는 초안 — 안내 줄(처음 · 그 뒤)과 받을 자료(기본 · 그 밖). */
import { parseRequiredDocs } from "../../../engine/required-docs";
import { addBusinessDays, addDays } from "../../policy-deadline/business-days";
import { docsDueOf } from "../../policy-deadline/docs-due";
import { squash } from "../../policy-journey/linked";
import { placeOf } from "../../policy-journey/rules";
import type { CustomerFacts, DutyClock, JourneyFact, MaterialFact, Ready } from "../facts";
import { DUTY_LIMITS } from "../limits";
import { needsOf, prepOf } from "../prep";
import { commonAskKey, type NeedDoc } from "../today-types";
import type { DutyAsk } from "../types";
import { md } from "../words";
import { beforeClose, firstContactOn, followUpOf, isApplying, isLive, kstOn, ofPolicy, waitOf, type DutyDraft } from "./define";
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

/** 통화에서 들은 이름만으로는 무엇을 받을지 알 수 없는 서류. 어느 통화에서 한 말인지 대신 적는다. */
const VAGUE_DOC =
  /^(필요|신청|관련|기타|추가|제출|보완|구비|준비|기본|필수|해당|증빙|첨부|나머지|부족|요청|안내|부탁|말씀|보내|그|이|드린|드릴|주신|주실|하신|하실|한|할|된|될|받은|받을)*(서류|자료|문서|서식|양식|확인서|증명서|인증서|계약서)$/;
/** 이름에 적힌 해(끝 두 자리). 「25년 재무제표」는 해가 없는 「재무제표」나 다른 해의 것으로 대신하지 못한다. */
const yearsIn = (name: string): string[] => (name.match(/\d{2,}/g) ?? []).map((year) => year.slice(-2));
/** 끝말로 어떤 서류인지 알 수 있는 이름. 「연구소」 · 「신용점수」처럼 서류가 아닌 말도 통화에서 서류로 읽힌다. */
const NAMED_DOC =
  /(서|증|표|증빙|증명|(증명|확인|신고|접수|신청)원|(통|대|원|위임|상|표창|임명|위촉|추천)장|(등|초|사|원|부)본|(조직|배치|평면|설계|공정|약|지적|흐름)도|도면|등기부|원부|명부|명단|명함|장부|명세|내역|목록|회의록|녹취록|카탈로그|카달로그|브로슈어|팸플릿|포트폴리오|정관|사진|공문|파일|캡처|화면|카드|현판|계획|등기|자료|서류)$/;
/** 끝 글자만 서류와 같은 말. 「납부서」는 서류다. */
const NOT_DOC = /((?<!납)부서|순서|비서|에서|세무서|관공서|경찰서|소방서|인증|보증|검증|실증|대표|목표|지표|상표|발표|투표)$/;
/** 「기금 들어가실 서류」처럼 언제 낼지만 말한 이름. */
const DESCRIBED_DOC = /([실할는던된될한린릴낸낼]|주신|하신|가신|받은|받을|보낼)(서류|자료)$/;
/** 「사업계획서 (초안)」 · 「도면 1부」 · 「사업자등록증 등」에서 이름만 남긴다. */
const bareDoc = (name: string): string => squash(name).replace(/(\([^()]*\)|\d+[부통장매건권]씩?|등|들)+$/, "");
const isNamedDoc = (name: string): boolean => NAMED_DOC.test(name) && ![NOT_DOC, VAGUE_DOC, DESCRIBED_DOC].some((other) => other.test(name));

const BIZ_CERT = "사업자등록증";
const BIZ_KEY = "bizReg";

const commonAsk = ({ key, name, source }: NeedDoc): DutyAsk => ({
  factKey: commonAskKey(key),
  label: name,
  doc: name,
  ask: "",
  policyCount: 0,
  got: false,
  ...(source && { source }),
});

type DocsHeld = Pick<CustomerFacts, "customer" | "journeys" | "outcomes" | "policyDocs" | "commonDocs">;

/** 신청하기로 한 정책의 서류. 그 정책의 신청 줄이 결정한 날부터 받는다. */
const applyDocsOf = ({ journeys, outcomes, policyDocs }: DocsHeld, today: string) => {
  if (outcomes === null) return [];
  const going = new Set((journeys ?? []).filter((journey) => isApplying(journey, outcomes, today)).map(({ bucketKey }) => bucketKey));
  return (policyDocs ?? []).filter(({ bucketKey }) => going.has(bucketKey));
};

/** 어느 정책에서든 받은 서류 종류. */
const kindsReceived = ({ policyDocs }: DocsHeld): string[] =>
  (policyDocs ?? []).flatMap(({ docs, unneeded = [] }) => docs.flatMap(({ key, got }) => (got && key && !unneeded.includes(key) ? [key] : [])));

/** 신청 줄이 지금 받고 있는 서류 종류. */
const kindsAsked = (facts: DocsHeld, today: string): string[] =>
  applyDocsOf(facts, today).flatMap(({ docs }) => docs.flatMap(({ key, got }) => (got || !key ? [] : [key])));

/**
 * 착수할 때 받을 공통 서류. 정책에서 이미 챙기는 것은 다시 부탁하지 않는다.
 * 사업자번호를 모르는 고객은 판정이 돌지 않는다. 받았다고 표시했어도 번호가 들어올 때까지 사업자등록증부터 받는다.
 */
export function openCommonDocs(facts: DocsHeld, today: string): NeedDoc[] {
  const taken = new Set([...kindsAsked(facts, today), ...kindsReceived(facts)]);
  return (facts.commonDocs ?? []).filter(({ key, got }) => (key === BIZ_KEY && facts.customer.needsBizCert) || !(got || taken.has(key)));
}

/**
 * 받을 것 하나에 초안 하나. 모두 마디가 빈 글자라 한 줄로 합쳐진다. `basic` = 기본 자료가 섞여 있다.
 * 판정 자료는 기본 자료와 신청하기로 한 정책에 걸린 것만 낸다. 정책마다 따로 묻는 것까지 내면 한 줄이 수백 가지가 된다.
 * 나머지는 그 정책을 신청하기로 한 뒤에 받는다. 그 수를 `others` 로 싣는다.
 */
export function materialDrafts(facts: MaterialReady, { today, isDayOff }: DutyClock): { drafts: DutyDraft[]; basic: boolean } {
  if (facts.customer.finished) return { drafts: [], basic: false };
  const firstOn = firstContactOn(facts);
  const judged = facts.materials.state === "ready" && firstOn !== null ? facts.materials : null;
  const going = new Set(facts.journeys.filter((journey) => isApplying(journey, facts.outcomes ?? [], today)).map((journey) => journey.bucketKey));
  // 신청하기로 한 정책에 걸린 것은 그 정책의 신청 줄이 받는다. 신청 줄을 세울 수 없을 때만 여기서 받는다.
  const isGoing = (row: MaterialFact): boolean => row.bucketKeys.some((key) => going.has(key));
  const onApply = new Set(facts.outcomes === null ? [] : (judged?.rows ?? []).filter(isGoing));
  const all = (judged?.rows ?? []).filter((row) => !onApply.has(row));
  const rows = all.filter((row) => (row.first && isBasicFact(row.factKey)) || isGoing(row));
  const others = all.length - rows.length;

  const common = firstOn === null ? [] : openCommonDocs(facts, today);
  // 판정이 묻는 자료나 통화에서 들은 서류가 공통 서류와 같은 종류면 공통 서류의 이름으로 한 번만 부탁한다.
  const commonOf = (name: string): NeedDoc[] => {
    if (common.length === 0) return [];
    // 「국세·지방세 납세증명서」처럼 한 이름이 둘을 뜻하면 둘 다 공통 서류로 부탁할 때만 합친다.
    const papers = parseRequiredDocs(name).map(({ keys }) => (keys.length === 1 ? common.find(({ key }) => key === keys[0]) : undefined));
    const found = papers.flatMap((paper) => paper ?? []);
    return found.length === papers.length ? found : [];
  };
  // 그 서류를 이미 받았거나 따로 부탁하고 있으면 서류를 또 부탁하지 않고, 아직 모르는 것만 말로 묻는다.
  const gotKinds = new Set(kindsReceived(facts));
  const askOf = (row: MaterialFact): DutyAsk => {
    const ask = materialAsk(row);
    const papers = parseRequiredDocs(row.doc).map(({ keys }) => (keys.length === 1 ? facts.commonDocs?.find(({ key }) => key === keys[0]) : undefined));
    // 오래되어 새로 받을 서류는 받아 둔 것이 있어도 서류를 다시 부탁한다.
    if (row.reason === "stale" || !row.ask || papers.length === 0 || papers.includes(undefined)) return ask;
    const held = papers.flatMap((paper) => (paper && (paper.got || gotKinds.has(paper.key)) ? [paper.name] : []));
    return { ...ask, doc: "", paper: row.doc, ...(held.length > 0 && { held: held.join(", ") }) };
  };

  const asked = rows.map((row): DutyDraft => {
    const wanting = facts.journeys.filter((journey) => row.bucketKeys.includes(journey.bucketKey));
    // 단계 줄이 없는 정책(손대지 않은 상품)만 물으면 판정이 처음 물은 날부터 센다.
    const seen = [...wanting.map((journey) => journey.firstSeenOn), ...(row.since ? [row.since] : [])].sort()[0];
    const [first] = wanting.sort((a, b) => (a.applyEnd ?? "9999").localeCompare(b.applyEnd ?? "9999"));
    const from = seen ?? judged!.judgedOn;
    const since = from > firstOn! ? from : firstOn!;
    const soft = addBusinessDays(since, DUTY_LIMITS.materialWorkdays, isDayOff);
    const hard = docsDueOf(row.closesOn, isDayOff);
    const closing = hard !== null && hard < soft;
    const due = closing ? hard : soft;
    const papers = commonOf(row.doc);
    return {
      target: "",
      since,
      reason: closing ? "materials_closing" : row.reason === "stale" ? "materials_stale" : "materials_missing",
      dueOn: due < since ? since : due,
      applyEnd: row.closesOn,
      spread: row.closesOn === null,
      facts: { closesOn: row.closesOn, policy: first?.title ?? null, firstOn, others, docsDue: hard },
      asks: papers.length > 0 ? papers.map(commonAsk) : [askOf(row)],
    };
  });

  const docAsk = (name: string, got: boolean, calledOn = ""): DutyAsk => {
    const base = { factKey: `doc:${name}`, label: name, doc: name, ask: "", policyCount: 0, got };
    const day = md(calledOn);
    if (!day) return base;
    const bare = bareDoc(name);
    if (VAGUE_DOC.test(squash(name).replace(/[등들]+$/, ""))) return { ...base, label: `${day} 통화에서 부탁한 서류(통화 기록에서 이름 확인)`, doc: `${day} 통화에서 말씀드린 서류` };
    if (isNamedDoc(bare)) return base;
    // 들은 말을 지우면 무엇을 부탁했는지 찾을 길이 없다. 그 말을 통화한 날과 함께 적는다.
    const doc = `${day} 통화에서 말씀드린 ${/(서류|자료)$/.test(bare) ? name : `「${name}」 서류`}`;
    return { ...base, label: `${doc}(통화 기록에서 이름 확인)`, doc };
  };
  // 공통 서류를 못 읽는 자리에서도 사업자등록증은 판정표 없이 받는다.
  const basicAsks = common.length > 0 ? common.map(commonAsk) : !facts.commonDocs && facts.customer.needsBizCert && firstOn !== null ? [docAsk(BIZ_CERT, false)] : [];
  const unjudged = basicAsks.map((ask): DutyDraft => ({
    target: "",
    since: firstOn!,
    reason: common.length > 0 ? "common_docs" : "materials_missing",
    dueOn: addBusinessDays(firstOn!, DUTY_LIMITS.materialWorkdays, isDayOff),
    spread: true,
    facts: { closesOn: null, policy: null, firstOn, others, docsDue: null },
    asks: [ask],
  }));

  // 이미 같은 서류를 부탁하고 있으면 통화에서 읽은 것은 겹친다. 이 줄이든 신청 줄이든 말로만 묻는 자료는 그 서류를 부탁하지 않는다.
  const byPaper = rows.filter((_, i) => asked[i]!.asks!.some(({ doc }) => doc)).map((row) => row.doc);
  const byApply = facts.outcomes === null ? [] : [...going].flatMap((key) => needsOf(key, facts).docs.filter((doc) => !doc.got).map(({ name }) => name));
  const askedNames = [...byPaper, ...byApply, ...basicAsks.map(({ doc }) => doc)];
  const askedDocs = new Set(askedNames.map(squash));
  // 통화에서는 「국세 완납증명서」처럼 다른 이름으로 부르기도 한다. 이름이 뜻하는 서류를 모두 부탁하고 있을 때만 뺀다.
  // 전에 받은 것으로는 빼지 않는다. 통화한 뒤에 받았으면 그 서류가 이미 `got` 이다.
  const papersAsked = [
    ...applyDocsOf(facts, today).flatMap(({ docs }) => docs.filter(({ got }) => !got)),
    ...common,
    ...askedNames.flatMap((name) => parseRequiredDocs(name).flatMap(({ keys }) => (keys.length === 1 ? { key: keys[0]!, name } : []))),
  ];
  const isTaken = (name: string): boolean => {
    const papers = parseRequiredDocs(name);
    return papers.length > 0 && papers.every(({ keys }) => {
      const same = papersAsked.filter(({ key }) => keys.length === 1 && key === keys[0]);
      return same.length > 0 && yearsIn(name).every((year) => same.some((paper) => yearsIn(paper.name).includes(year)));
    });
  };
  const called = facts.callDocs
    .filter((doc) => !doc.got && !askedDocs.has(squash(doc.name)) && !isTaken(doc.name))
    .map((doc): DutyDraft => ({
      target: "",
      since: doc.calledOn,
      reason: "call_docs",
      dueOn: addBusinessDays(doc.calledOn, DUTY_LIMITS.materialWorkdays, isDayOff),
      spread: true,
      oldMarks: [doc.key],
      facts: { calledOn: doc.calledOn, firstOn, others },
      asks: [docAsk(doc.name, false, doc.calledOn)],
    }));

  const drafts = [...asked, ...unjudged, ...called];
  if (drafts.length > 0) {
    const from = drafts.map((draft) => draft.since).sort()[0]!;
    // 아직 묻는 서류는 전에 받은 적이 있어도 「받음」이 아니다. 같은 이름이 겹치면 줄에는 앞의 것만 남는다.
    const missing = new Set([...drafts.flatMap((draft) => draft.asks!.map((ask) => ask.doc)), ...called.flatMap((draft) => draft.asks!.map((ask) => ask.factKey))].map(squash));
    const isMissing = (name: string): boolean => missing.has(squash(name)) || missing.has(squash(`doc:${name}`));
    const received = facts.callDocs.filter((doc) => doc.got && doc.calledOn >= from && !isMissing(doc.name) && commonOf(doc.name).length === 0);
    drafts[0]!.asks!.push(...received.map((doc) => docAsk(doc.name, true, doc.calledOn)));
  }
  return { drafts, basic: basicAsks.length > 0 || rows.some((row) => isBasicFact(row.factKey)) };
}
