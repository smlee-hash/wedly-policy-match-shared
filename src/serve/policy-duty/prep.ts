/** 정책 한 건에 모자란 것과 서류 준비 시작일 — 할 일의 날짜(`kinds/`)와 단계 · 글 재료(`steps.ts`)가 함께 쓴다. */
import { daysBeforeClose, subBusinessDays } from "../policy-deadline/business-days";
import { docsDueOf } from "../policy-deadline/docs-due";
import { squash } from "../policy-journey/linked";
import type { CustomerFacts, DutyClock, MaterialFact } from "./facts";
import { DUTY_LIMITS } from "./limits";
import { docSourceOf } from "./script/doc-source";
import type { NeedAnswer, NeedDoc, PolicyPrep } from "./today-types";

export interface Needs {
  /** 아직 못 들은 답. */
  answers: NeedAnswer[];
  /** 고객이 낼 서류. 받은 것도 함께 있다. */
  docs: NeedDoc[];
}

/** 고객 한 곳의 자료가 수백 줄이고 정책마다 여러 번 찾아서, 정책별로 한 번만 나눠 둔다. */
const byBucket = new WeakMap<readonly MaterialFact[], Map<string, MaterialFact[]>>();
function splitByBucket(rows: readonly MaterialFact[]): Map<string, MaterialFact[]> {
  const split = new Map<string, MaterialFact[]>();
  for (const row of rows) {
    for (const key of new Set(row.bucketKeys)) {
      const mine = split.get(key);
      if (mine) mine.push(row);
      else split.set(key, [row]);
    }
  }
  byBucket.set(rows, split);
  return split;
}

/** 판정이 그 정책 때문에 묻는 것. 판정하지 않았거나 못 읽었으면 없다. */
export const rowsOf = (bucketKey: string, { materials }: Pick<CustomerFacts, "materials">): readonly MaterialFact[] =>
  materials?.state === "ready" ? ((byBucket.get(materials.rows) ?? splitByBucket(materials.rows)).get(bucketKey) ?? []) : [];

/** 물을 말이 있으면 답이고, 없으면 서류다. 이미 들은 답(`terms.heard`)은 모자란 목록에서 뺀다. */
export function needsOf(bucketKey: string, facts: Pick<CustomerFacts, "materials" | "policyDocs" | "terms">): Needs {
  const rows = rowsOf(bucketKey, facts);
  const heard = new Set((facts.terms?.find((one) => one.bucketKey === bucketKey)?.heard ?? []).map((one) => one.key));
  const read = facts.policyDocs?.find((one) => one.bucketKey === bucketKey)?.docs ?? [];
  const known = new Set(read.map(({ name }) => squash(name)));
  const asked = rows.filter((row) => row.ask === "" && !known.has(squash(row.doc)));
  return {
    answers: rows
      .filter((row) => row.ask !== "" && !heard.has(row.factKey))
      .map(({ factKey, label, ask, more = null, why = null, good = null, bad = null }) => ({ key: factKey, name: label, ask, more, why, good, bad })),
    docs: [
      ...read.map(({ key, name, got, source, how = [], look = [], tell = null, why = null, workdays = null }) => ({
        key: key ?? `doc:${name}`,
        name,
        got,
        source: source ?? docSourceOf(name),
        how: [...how],
        look: [...look],
        tell,
        why,
        workdays,
      })),
      ...asked.map(({ factKey, doc, why = null }) => ({
        key: factKey,
        name: doc,
        got: heard.has(factKey),
        source: docSourceOf(doc),
        how: [],
        look: [],
        tell: null,
        why,
        workdays: null,
      })),
    ],
  };
}

export const lacksAny = ({ answers, docs }: Needs): boolean => answers.length > 0 || docs.some((doc) => !doc.got);

/** 준비 시작일. 접수 마감이 없거나 지났으면 셀 수 없다. `on` = 이미 지났어도 센 그대로의 날. */
export function prepOf(
  applyEnd: string | null,
  docs: readonly Pick<NeedDoc, "got" | "workdays">[],
  { today, isDayOff }: Pick<DutyClock, "today" | "isDayOff">,
): { on: string; prep: PolicyPrep } | null {
  if (applyEnd === null || applyEnd < today) return null;
  const left = docs.filter((doc) => !doc.got);
  const known = left.flatMap(({ workdays }) => (workdays !== null && workdays >= 0 ? [workdays] : []));
  // 아직 어떤 서류가 필요한지 모르면 다 받은 것이 아니다.
  const allGot = docs.length > 0 && left.length === 0;
  const guessed = !allGot && known.length < left.length + (docs.length === 0 ? 1 : 0);
  const docsWorkdays = allGot ? 0 : Math.max(...known, ...(guessed ? [DUTY_LIMITS.docsWorkdays] : []));
  const reviewWorkdays = DUTY_LIMITS.applyBeforeCloseWorkdays;
  // 받을 서류가 있으면 마감 14일 전까지 다 받게 시작하고, 다 받았으면 검토할 날만 남긴다.
  const on = allGot ? daysBeforeClose(applyEnd, reviewWorkdays, isDayOff) : subBusinessDays(docsDueOf(applyEnd, isDayOff)!, docsWorkdays, isDayOff);
  return { on, prep: { startOn: on < today ? today : on, docsWorkdays, reviewWorkdays, guessed, late: on < today } };
}
