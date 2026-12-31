/**
 * 할 일 사실을 읽는 파일들의 약속(NO.1092). 묶음마다 읽는 함수가 따로 있고 `load.ts` 가 모아서 부른다.
 * 읽는 함수는 못 읽으면 던진다 — `load.ts` 가 그 묶음만 「못 읽음」으로 바꾼다. 빈 결과로 삼키지 않는다.
 */
import type { IsDayOff } from "../policy-deadline/business-days";
import { EMPTY_GUIDE_STATE, type GuideState } from "../policy-deadline/guide-day";
import type { GuideLoaded } from "../policy-deadline/guide-load";
import type { GuideCompanyRow } from "../policy-deadline/guide-types";
import type { JudgedFits } from "../policy-work/no-fits";
import type { CorePart, CustomerFacts, DutyIntake, ExtraPart, FactPart } from "./facts";
import type { DutyLine } from "./types";

/** 관제실 신호 줄에서 할 일이 보는 칸. 날짜는 KST YYYY-MM-DD. */
export interface SignalRow {
  customerKey: string;
  consultants: string[];
  managers: string[];
  completed: boolean;
  contractDate: string | null;
  startDate: string | null;
  firstCallDate: string | null;
  lastContactDate: string | null;
  collectSince: string | null;
  /** 통화가 모이는 고객인가. */
  collectable: boolean;
  /** 마지막 연락이 어디서 왔나 — `linktalk` 은 우리 글만 있어도 적힌다. */
  lastContactChannel: string;
}

/** 신호 줄까지 찾은 고객. */
export interface OwnedCompany {
  key: string;
  name: string;
  /** 상호 없이 저장된 줄을 읽을 열쇠(`ownKeysOf`). 본 열쇠가 맨 앞이다. */
  keys: readonly string[];
  row: GuideCompanyRow;
  /** 신호 줄이 아직 없는 새 고객이면 null. */
  signal: SignalRow | null;
}

export interface DutyCompany extends OwnedCompany {
  loaded: GuideLoaded;
}

/** 돈만 읽을 때의 문맥 — 정책 자료를 불러오지 않는다. */
export interface MoneyContext {
  companies: readonly OwnedCompany[];
  now: Date;
  today: string;
}

export interface LoadContext extends MoneyContext {
  companies: readonly DutyCompany[];
  isDayOff: IsDayOff;
  /** 부르는 쪽이 이미 읽은 고객마다의 판정. 없으면 판정표를 읽는다. */
  fits?: ReadonlyMap<string, JudgedFits>;
}

type Fact<P extends FactPart> = NonNullable<CustomerFacts[P]>;

/** 답에 없는 고객은 「못 읽음」이 된다. 읽었는데 없으면 빈 목록을 넣는다. */
export type PartReader<P extends FactPart> = (ctx: LoadContext) => Promise<ReadonlyMap<string, Fact<P>>>;
/** 고객마다 담당을 배정한 때. `null` 은 기록이 없다는 뜻이며 못 읽음이 아니다. */
export type AssignedReader = (ctx: LoadContext) => Promise<ReadonlyMap<string, { at: Date } | null>>;
/** 고객마다 「할 일로 만들기」로 올린 정책과 그 날짜(YYYY-MM-DD). */
export type AddedOnReader = (ctx: LoadContext) => Promise<ReadonlyMap<string, ReadonlyMap<string, string>>>;
/** 고객마다 계약금 입금과 해피콜. 답에 없는 고객은 둘 다 아직이다. */
export type IntakeReader = (ctx: LoadContext) => Promise<ReadonlyMap<string, DutyIntake>>;
export type ExtraReaders = { [P in ExtraPart]?: PartReader<P> } & { assigned?: AssignedReader; intake?: IntakeReader };
export type CoreReaders = { [P in CorePart]: PartReader<P> };
export type FactReaders = CoreReaders & ExtraReaders;

/** 여러 묶음이 나눠 쓰는 읽기 — 한 번 불러올 때 한 번만 읽는다. 실패하면 나눠 쓰는 묶음이 모두 「못 읽음」이다. */
export function perLoad<T, C extends object = LoadContext>(read: (ctx: C) => Promise<T>): (ctx: C) => Promise<T> {
  const started = new WeakMap<C, Promise<T>>();
  return (ctx) => {
    const running = started.get(ctx) ?? read(ctx);
    started.set(ctx, running);
    return running;
  };
}

/** 저장이 잠그며 만든 빈 고객사 줄(판 1)은 줄이 없던 것과 같은 판이다 — 그래야 처음 저장하는 고객도 화면이 본 판과 맞는다. */
export function companyVersion({ state, stored = state, version, staleKeys }: GuideLoaded["stateRow"]): number {
  // 옛 열쇠 줄의 값은 본 열쇠 줄이 빈 채여도 합쳐 읽힌다.
  const blank =
    staleKeys.length > 0 || (Object.keys(EMPTY_GUIDE_STATE) as (keyof GuideState)[]).every((field) => stored[field] === EMPTY_GUIDE_STATE[field]);
  return version === 1 && blank ? 0 : version;
}

/** 「전화를 안 받음」이 표시에 남기는 글 — 안 받은 표시는 이 글로 알아본다. */
export const MISSED_NOTE = "전화를 안 받음";
/** 「다시 걸어 달라고 함」이 표시와 단계 기록에 남기는 글 — 단계 기록에서는 이 글로 고객이 정한 날을 알아본다. */
export const CALLBACK_NOTE = "다시 걸어 달라고 함";
/** 답과 서류를 다시 부탁하고 받기로 한 날을 단계 기록에 남기는 글. */
export const ASKED_NOTE = "답과 서류를 다시 부탁함";

/** 저장된 표시 한 줄. */
export interface StoredMark {
  customerKey: string;
  itemKey: string;
  state: string;
  note: string;
  until: string | null;
  byUserId: string;
  byName: string;
  byAgent: string;
  version: number;
  updatedAt: Date;
  /** 다시 연락할 때(`next-at.ts`). 정하지 않았으면 빈 글자. */
  nextAt: string;
  /** 연락이 된 뒤로 전화를 안 받은 날 수. */
  missed: number;
  /** 막힌 까닭 코드(`BLOCK_REASONS`). 안 막혔으면 빈 글자. */
  blocked: string;
}

/** 저장하려고 다시 읽은 할 일 한 줄과 그 원본. */
export interface DutyFound {
  line: DutyLine;
  /** 어느 고객의 통화인지 모르는 줄이면 둘 다 null. */
  company: DutyCompany | null;
  facts: CustomerFacts | null;
  /** 이 줄의 표시(`line.customerKey` · `line.markKey`). 없으면 null. */
  mark: StoredMark | null;
}
