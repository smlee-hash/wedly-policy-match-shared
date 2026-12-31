/**
 * 할 일 읽기를 모아 규칙에 넘긴다(NO.1092). 묶음 읽기의 오류는 여기 한 곳에서만 잡아 「못 읽음」으로 바꾼다.
 * 신호 줄 · 외부 명단 · 업체 목록은 못 읽으면 누구 일인지 알 수 없어 통째로 던진다.
 */
import type { IsDayOff } from "../policy-deadline/business-days";
import { byCustomerKey, loadGuideCompanies, ownKeysOf, type GuideLoaded } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideSource } from "../policy-deadline/guide-types";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, normalizeOwnerName } from "../policy-deadline/owner-name";
import type { JudgedFits } from "../policy-work/no-fits";
import { EXTRA_PARTS, FACT_PARTS, type CallFact, type CustomerFacts, type DoneFact, type DutyCustomer, type DutyInput, type DutyIntake, type PromiseFact } from "./facts";
import { customerKeyOfDuty } from "./id";
import { DUTY_KINDS } from "./kinds";
import type { LooseFacts } from "./kinds/define";
import {
  companyVersion,
  type DutyCompany,
  type DutyFound,
  type FactReaders,
  type LoadContext,
  type OwnedCompany,
  type StoredMark,
} from "./load-context";
import { looseUndo, markFactOf, startedOnOf, type DutyViewer, type SaveRecord, type SignalRecord, type StoredMarkRow } from "./read-contact";
import { buildDuties } from "./rules";
import type { DutyRead } from "./types";

export interface DutyLoadDeps {
  source: GuideSource;
  /** `signalReader(db)` — 전화번호 열쇠의 주인을 가리려고 상호까지 받는다. */
  signals(keys: string[]): Promise<readonly SignalRecord[]>;
  readers: FactReaders;
  externalNames(): Promise<ReadonlySet<string>>;
  /** 어느 고객의 것인지 모르는 통화 · 약속. 관리자가 아니거나 그런 것이 없는 앱은 꽂지 않는다. */
  loose?: {
    calls(ctx: LoadContext): Promise<readonly CallFact[]>;
    promises(ctx: LoadContext): Promise<readonly PromiseFact[]>;
  };
  /** customerKey 가 빈 글자인 표시. 오늘 적은 것을 가리려고 고친 때까지 받는다. */
  looseMarks(ctx: LoadContext): Promise<readonly StoredMarkRow[]>;
  /** `markReader(db)` — `find` 가 저장된 표시를 돌려줄 때 쓴다. */
  storedMarks(ctx: LoadContext): Promise<ReadonlyMap<string, readonly StoredMark[]>>;
  /** `saveReader(db)` — 주인 모르는 통화를 되돌릴 판 번호를 여기서 센다. */
  dutySaves(ctx: LoadContext): Promise<readonly SaveRecord[]>;
  /** 보는 사람. 저장할 때 적히는 계정 번호로 자기 저장을 가린다. */
  viewer?: DutyViewer;
  isDayOff: IsDayOff;
  now?: () => Date;
}

const UNREAD = "할 일을 다시 읽지 못했습니다. 잠시 뒤 다시 해 주세요.";

const logFailure = (part: string, error: unknown): void => {
  // 오류 글에는 통화 원문이 섞일 수 있어 이름만 남긴다.
  console.error(`[policy-duty] ${part} 읽기 실패`, error instanceof Error ? error.name : typeof error);
};

function pairOf(companies: readonly GuideCompanyRow[], loaded: readonly GuideLoaded[]) {
  const found = new Map(loaded.map((item) => [item.company.key, item]));
  const wanted = new Set(companies.map((row) => row.customerKey));
  const paired = companies.flatMap((row) => {
    const item = found.get(row.customerKey);
    return item ? [{ row, loaded: item }] : [];
  });
  if (paired.length !== companies.length || found.size !== wanted.size) {
    throw new Error("고객 목록과 불러온 자료가 서로 맞지 않습니다.");
  }
  return paired;
}

/** 배정한 날과, 앱이 꽂았을 때만 있는 계약금 입금 · 해피콜. */
type Extra = Pick<DutyCustomer, "assignedAt" | "intake">;
const NOT_YET: DutyIntake = { paid: false, happycall: false };

function customerOf({ key, name, row, signal, loaded }: DutyCompany, external: ReadonlySet<string>, extra: Extra): DutyCustomer {
  const ownerName = row.owner || null;
  return {
    key,
    name,
    ownerName,
    ownerHasAccount: row.ownerHasAccount,
    needsBizCert: row.needsBizCert ?? false,
    external:
      ownerName !== null && !row.ownerHasAccount && external.has(ownerName)
        ? { reviewerName: signal?.managers.find((manager) => !external.has(manager)) ?? null }
        : null,
    finished: signal?.completed ?? false,
    finishedOn: null,
    startedOn: startedOnOf(signal),
    contractOn: signal?.contractDate ?? null,
    ...extra,
    version: companyVersion(loaded.stateRow),
  };
}

/** 고객마다 신호 줄을 잇는다. 차례는 받은 줄 그대로다. */
export async function ownedCompanies(rows: readonly GuideCompanyRow[], signals: DutyLoadDeps["signals"]): Promise<OwnedCompany[]> {
  const signalsOf = byCustomerKey(await signals([...new Set(rows.flatMap(ownKeysOf))]));
  return rows.map((row) => {
    const keys = ownKeysOf(row);
    // 본 열쇠의 줄부터 본다. 전화번호 열쇠는 상호까지 같아야 이 업체의 줄이다.
    const signal = keys
      .flatMap((key) => signalsOf.get(key) ?? [])
      .find((found) => isOwnRow({ customerKey: found.customerKey, ownerName: normalizeOwnerName(found.companyName) }, row));
    return { key: row.customerKey, name: row.companyName, keys, row, signal: signal ?? null };
  });
}

export function dutyLoader(deps: DutyLoadDeps) {
  function contextOf(companies: readonly DutyCompany[], fits?: LoadContext["fits"]): LoadContext {
    const now = deps.now?.() ?? new Date();
    return { companies, now, today: kstDateKey(now), isDayOff: deps.isDayOff, fits };
  }

  async function open(rows: readonly GuideCompanyRow[], loaded: readonly GuideLoaded[], fits?: LoadContext["fits"]) {
    const paired = pairOf(rows, loaded);
    const [owned, external] = await Promise.all([ownedCompanies(rows, deps.signals), deps.externalNames()]);
    return { ctx: contextOf(owned.map((company, i) => ({ ...company, loaded: paired[i]!.loaded })), fits), external };
  }

  async function factsOf(ctx: LoadContext, external: ReadonlySet<string>): Promise<CustomerFacts[]> {
    const parts = [...FACT_PARTS, ...EXTRA_PARTS.filter((part) => deps.readers[part] !== undefined)];
    /** 못 읽어도 줄을 막지 않는 읽기. 꽂지 않았거나 못 읽었으면 null. */
    const soft = <T,>(name: string, read: ((ctx: LoadContext) => Promise<T>) | undefined): Promise<T | null> =>
      Promise.resolve(read?.(ctx) ?? null).catch((error) => {
        logFailure(name, error);
        return null;
      });
    const [answers, assigned, intake] = await Promise.all([
      Promise.all(
        parts.map(async (part) => {
          try {
            return { part, answer: await deps.readers[part]!(ctx) };
          } catch (error) {
            logFailure(part, error);
            return { part, answer: null };
          }
        }),
      ),
      soft("assigned", deps.readers.assigned),
      soft("intake", deps.readers.intake),
    ]);
    return ctx.companies.map((company) => {
      const read = Object.fromEntries(answers.map(({ part, answer }) => [part, answer?.get(company.key) ?? null]));
      const extra: Extra = {
        assignedAt: assigned?.get(company.key)?.at ?? null,
        ...(deps.readers.intake && { intake: intake && (intake.get(company.key) ?? NOT_YET) }),
      };
      return { customer: customerOf(company, external, extra), ...(read as Omit<CustomerFacts, "customer">) };
    });
  }

  /** 주인 모르는 통화 · 약속 — 처리한 것은 빼고, 오늘 적거나 미룬 것은 끝낸 일로도 센다. */
  async function looseOf(ctx: LoadContext): Promise<{ input: DutyInput["loose"]; marks: readonly StoredMarkRow[] }> {
    if (!deps.loose) return { input: { calls: [], promises: [], doneToday: [], marks: [] }, marks: [] };
    try {
      const [calls, promises, marks, saves] = await Promise.all([
        deps.loose.calls(ctx),
        deps.loose.promises(ctx),
        deps.looseMarks(ctx),
        deps.dutySaves(ctx),
      ]);
      const marked = new Map(marks.map((mark) => [mark.itemKey, mark]));
      const doneToday: DoneFact[] = [];
      /** 원본 하나가 줄로 남는가. */
      const waits = (only: LooseFacts): boolean => {
        // 줄 번호와 표시 열쇠는 규칙이 만든 그대로 쓴다. 끝난 약속은 줄이 없다.
        const [line] = buildDuties({ customers: [], loose: { ...only, doneToday: [], marks: [] } }, ctx).duties;
        if (!line) return false;
        const mark = marked.get(line.markKey);
        if (mark?.state !== "done" && mark?.state !== "later") return true;
        if (kstDateKey(mark.updatedAt) === ctx.today) {
          const { id, kind, customerKey, companyName, bucketKey } = line;
          const againOn = mark.state === "later" ? mark.until : null;
          const undo = looseUndo(saves, id, mark, deps.viewer);
          doneToday.push({ id, kind, customerKey, companyName, bucketKey, againOn, at: mark.updatedAt.toISOString(), undo });
        }
        return mark.state === "later";
      };
      const input = {
        calls: calls.filter((call) => waits({ calls: [call], promises: [] })),
        promises: promises.filter((promise) => waits({ calls: [], promises: [promise] })),
        doneToday,
        marks: marks.map(markFactOf),
      };
      return { input, marks };
    } catch (error) {
      logFailure("loose", error);
      return { input: null, marks: [] };
    }
  }

  async function findLoose(id: string): Promise<DutyFound | null> {
    const ctx = contextOf([]);
    const { input, marks } = await looseOf(ctx);
    if (!input) throw new Error(UNREAD);
    const line = buildDuties({ customers: [], loose: input }, ctx).duties.find((duty) => duty.id === id);
    if (!line) return null;
    return { line, company: null, facts: null, mark: marks.find((mark) => mark.itemKey === line.markKey) ?? null };
  }

  return {
    /** `fits` 는 화면이 함께 읽은 판정이다. 넘기면 판정표를 두 번 읽지 않는다. */
    async read(input: { companies: readonly GuideCompanyRow[]; loaded: readonly GuideLoaded[]; fits?: ReadonlyMap<string, JudgedFits> }): Promise<DutyRead> {
      const { ctx, external } = await open(input.companies, input.loaded, input.fits);
      const [customers, loose] = await Promise.all([factsOf(ctx, external), looseOf(ctx)]);
      const lastContacts = Object.fromEntries(
        customers.flatMap(({ customer, contacts }) => (contacts?.lastOn ? [[customer.key, contacts.lastOn]] : [])),
      );
      return { ...buildDuties({ customers, loose: loose.input }, ctx), lastContacts };
    },

    /** 저장하기 전에 그 한 줄을 다시 읽는다. 끝났거나 없는 줄은 null, 못 읽었으면 던진다. */
    async find(id: string): Promise<DutyFound | null> {
      const key = customerKeyOfDuty(id);
      if (key === "") return findLoose(id);
      const rows = (await deps.source.companies({ customerKeys: [key] })).filter((row) => row.customerKey === key);
      if (rows.length === 0) return null;
      const { ctx, external } = await open(rows, await loadGuideCompanies(rows, deps.source));
      const [facts] = await factsOf(ctx, external);
      const result = buildDuties({ customers: [facts!], loose: { calls: [], promises: [], doneToday: [], marks: [] } }, ctx);
      const line = result.duties.find((duty) => duty.id === id);
      const unread = new Set(result.failed.map((failure) => failure.part));
      const kind = DUTY_KINDS.find((one) => one.kind === id.split("|")[1]);
      const needs = (kind?.last ? DUTY_KINDS : DUTY_KINDS.filter((one) => one === kind)).flatMap((one) => one.needs);
      // 표시를 못 읽으면 줄의 날짜와 판 번호가 틀리고, 필요한 묶음을 못 읽으면 줄이 없는지 알 수 없다.
      if (unread.has("marks") || (!line && needs.some((part) => unread.has(part)))) throw new Error(UNREAD);
      if (!line) return null;
      const marks = (await deps.storedMarks(ctx)).get(key) ?? [];
      return { line, company: ctx.companies[0]!, facts: facts!, mark: marks.find((mark) => mark.itemKey === line.markKey) ?? null };
    },
  };
}
