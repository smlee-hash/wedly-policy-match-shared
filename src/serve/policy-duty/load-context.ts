/**
 * 할 일 사실을 읽는 파일들의 약속(NO.1092). 묶음마다 읽는 함수가 따로 있고 `load.ts` 가 모아서 부른다.
 * 읽는 함수는 못 읽으면 던진다 — `load.ts` 가 그 묶음만 「못 읽음」으로 바꾼다. 빈 결과로 삼키지 않는다.
 */
import type { IsDayOff } from "../policy-deadline/business-days";
import type { GuideLoaded } from "../policy-deadline/guide-load";
import type { GuideCompanyRow } from "../policy-deadline/guide-types";
import type { CustomerFacts, FactPart } from "./facts";
import type { DutyLine } from "./types";

/** 관제실 신호 줄에서 할 일이 보는 칸. 날짜는 KST YYYY-MM-DD. */
export interface SignalRow {
  customerKey: string;
  consultants: string[];
  managers: string[];
  readConsultantIds: string[];
  completed: boolean;
  contractDate: string | null;
  startDate: string | null;
  firstCallDate: string | null;
  lastContactDate: string | null;
  collectSince: string | null;
}

export interface DutyCompany {
  key: string;
  name: string;
  /** 상호 없이 저장된 줄을 읽을 열쇠(`ownKeysOf`). 본 열쇠가 맨 앞이다. */
  keys: readonly string[];
  row: GuideCompanyRow;
  loaded: GuideLoaded;
  /** 신호 줄이 아직 없는 새 고객이면 null. */
  signal: SignalRow | null;
}

export interface LoadContext {
  companies: readonly DutyCompany[];
  now: Date;
  today: string;
  isDayOff: IsDayOff;
}

type Fact<P extends FactPart> = NonNullable<CustomerFacts[P]>;

/** 답에 없는 고객은 「못 읽음」이 된다. 읽었는데 없으면 빈 목록을 넣는다. */
export type PartReader<P extends FactPart> = (ctx: LoadContext) => Promise<ReadonlyMap<string, Fact<P>>>;
export type FactReaders = { [P in FactPart]: PartReader<P> };

/** 여러 묶음이 나눠 쓰는 읽기 — 한 번 불러올 때 한 번만 읽는다. 실패하면 나눠 쓰는 묶음이 모두 「못 읽음」이다. */
export function perLoad<T>(read: (ctx: LoadContext) => Promise<T>): (ctx: LoadContext) => Promise<T> {
  const started = new WeakMap<LoadContext, Promise<T>>();
  return (ctx) => {
    const running = started.get(ctx) ?? read(ctx);
    started.set(ctx, running);
    return running;
  };
}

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
