/**
 * 할 일 읽기의 문(NO.1092) — 두 앱은 DB 와 앱마다 다른 자리만 꽂는다. 화면 · 숫자 · 알림이 모두 이 문으로 읽는다.
 */
import type { OutcomeKind } from "../../customer-outcome/judgment";
import type { IsDayOff } from "../policy-deadline/business-days";
import type { GuideSource } from "../policy-deadline/guide-types";
import { kstDateKey } from "../policy-deadline/kst";
import { fitReader, type PolicyFitsDb } from "../policy-fits";
import { externalNamesReader } from "./external-names";
import { commonDocReader } from "./common-docs";
import type { DutyStake } from "./fee-money";
import { dutyLoader, ownedCompanies } from "./load";
import { perLoad, type AddedOnReader, type ExtraReaders, type LoadContext, type PartReader } from "./load-context";
import { forbidden } from "./open";
import {
  biznosOf,
  contactReaders,
  looseMarkReader,
  loosePromiseReader,
  markReader,
  saveReader,
  signalReader,
  type ContactApp,
  type DutyContactDb,
  type DutySignalDb,
  type DutyViewer,
} from "./read-contact";
import { policyDocReader, type DocGuideOf } from "./read-docs";
import { journeyReader, type JourneyReadDb } from "./read-journeys";
import { notJudged } from "./read-materials";
import { contractTerms, moneyReaders, outcomeRows, type MoneyReadDb } from "./read-money";
import { looseReader, proofReader, publishedFacts, type PublishedFactsDb } from "./read-published";
import { ADMIN_ONLY_MESSAGE } from "./save-mark";

export type DutyReadDb = DutyContactDb & DutySignalDb & MoneyReadDb & JourneyReadDb & PublishedFactsDb & PolicyFitsDb;

export interface DutyReadApp extends Pick<ContactApp, "companyFiles"> {
  source: GuideSource;
  /** `materialReader(db)`. 판정표를 읽을 수 없는 앱은 꽂지 않는다 — 받을 자료가 모두 「판정 전」이 된다. */
  materials?: PartReader<"materials">;
  /** 기업상태표 · 피드백 · 공고 값을 읽는 함수. 꽂은 것만 할 일이 생긴다. */
  extras?: ExtraReaders;
  /** 서류 열쇠마다 받는 곳 · 차례 · 볼 글자 · 부탁하는 말 · 까닭 · 걸리는 날을 채우는 함수. */
  docGuide?: DocGuideOf;
  /** 고객마다 「할 일로 만들기」로 올린 정책과 그 날짜(YYYY-MM-DD). 한 번 읽어 단계 줄과 서류 읽기가 함께 쓴다. */
  addedOn?: AddedOnReader;
  /** 어느 고객의 것인지 모르는 통화 · 약속을 볼 사람인가(관리자). */
  seesUnknownCalls: boolean;
  /** 보는 사람. 없으면 「오늘 끝낸 일」에 되돌리기가 없다. */
  viewer?: DutyViewer;
  /** 볼 수 없는 지원 종류의 성과는 읽지 않은 것으로 친다. 없으면 모두 보인다. */
  mayUseKind?: (customerKey: string, kind: OutcomeKind) => boolean;
  isDayOff: IsDayOff;
  now?: () => Date;
}

export function dutyReader(db: DutyReadDb, app: DutyReadApp): ReturnType<typeof dutyLoader> {
  const outcomes = outcomeRows(db, app.mayUseKind);
  const terms = contractTerms(db);
  const saves = saveReader(db);
  const published = publishedFacts(db);
  const addedOn = app.addedOn ? perLoad(app.addedOn) : undefined;
  const extraDocKeys = addedOn
    ? async (ctx: LoadContext) => {
        const all = await addedOn(ctx);
        return new Map([...all].map(([customerKey, byBucket]) => [customerKey, new Set(byBucket.keys())]));
      }
    : undefined;
  // 끝난 고객의 첨부는 볼 일이 없다.
  const heldFiles = async ({ companies }: LoadContext) => {
    const biznos = [...new Set(companies.flatMap((company) => (company.signal?.completed ? [] : biznosOf(company))))];
    return biznos.length > 0 ? app.companyFiles(biznos) : new Map();
  };
  const { read } = app.source;
  const commonMarks = read.commonMarks && perLoad(async ({ companies }: LoadContext) => read.commonMarks!(companies.map(({ row }) => row)));
  return dutyLoader({
    source: app.source,
    signals: signalReader(db),
    readers: {
      ...contactReaders(db, { companyFiles: app.companyFiles, commonMarks, days: app.source.days, viewer: app.viewer }, { saves, outcomes, terms }),
      ...moneyReaders(db, outcomes, terms),
      journeys: journeyReader(db, outcomes, markReader(db), fitReader(db, app.now).fits, addedOn),
      policyDocs: policyDocReader(app.source.read, app.docGuide, extraDocKeys),
      materials: app.materials ?? notJudged,
      proofs: proofReader(published, outcomes),
      commonDocs: commonDocReader(heldFiles, app.docGuide, commonMarks),
      ...app.extras,
    },
    externalNames: externalNamesReader(db),
    loose: app.seesUnknownCalls ? { calls: looseReader(published), promises: loosePromiseReader(db) } : undefined,
    looseMarks: looseMarkReader(db),
    storedMarks: markReader(db),
    dutySaves: saves,
    viewer: app.viewer,
    isDayOff: app.isDayOff,
    now: app.now,
  });
}

/** 고객마다 걸린 성공보수 — 관리자만 본다. 정책 자료는 읽지 않는다. */
export async function readDutyStakes(
  db: DutySignalDb & MoneyReadDb,
  { source, isAdmin, now = () => new Date() }: { source: Pick<GuideSource, "companies">; isAdmin: boolean; now?: () => Date },
): Promise<{ customers: Record<string, DutyStake> }> {
  if (!isAdmin) throw forbidden(ADMIN_ONLY_MESSAGE);
  const companies = await ownedCompanies(await source.companies({}), signalReader(db));
  const at = now();
  return { customers: Object.fromEntries(await moneyReaders(db).stakes({ companies, now: at, today: kstDateKey(at) })) };
}
