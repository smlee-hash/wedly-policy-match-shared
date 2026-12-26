// 저장 열쇠와 AI 에 보낼 재료. 재료를 만드는 함수는 고객 값을 아예 받지 않는다.
import { createHash } from "node:crypto";
import { isValidDate } from "../../../customer-outcome/judgment";
import { dutyHelpOf } from "../../policy-case/duty-help";
import type { PolicyBrief } from "../../policy-deadline/brief-types";
import { factsOf } from "./facts";
import { cleanValue, SCRIPT_SLOTS, type ScriptLine, type SlotName, type SlotValues } from "./slots";
import { AGAIN_KINDS, MUST_USE, mustUse, type ScriptKey, type ScriptMaterial } from "./types";

type Brief = Pick<PolicyBrief, "title" | "purpose" | "benefit" | "target">;

const ABOUT_LIMIT = 600;

export function hasScript(kind: string, reason: string): boolean {
  return Boolean(dutyHelpOf(kind, reason)?.say);
}

export function scriptKeyOf(line: ScriptLine, values: SlotValues): ScriptKey {
  const { bucketKey, kind, reason, facts } = line;
  const askedOn = typeof facts.askedOn === "string" && isValidDate(facts.askedOn);
  return {
    bucketKey: bucketKey ?? "",
    kind,
    reason,
    slots: [...values.keys()].sort().join(","),
    again: askedOn && AGAIN_KINDS.includes(kind),
  };
}

/** 금액·날짜를 AI 가 옮겨 적지 않게 숫자를 가린다. */
const masked = (text: string): string => cleanValue(text).replace(/\p{N}/gu, "○");

function policyOf(brief: Brief | null): ScriptMaterial["policy"] {
  if (!brief) return null;
  const title = masked(brief.title);
  const parts = [brief.purpose, brief.benefit, brief.target].map(masked).filter(Boolean).join("\n");
  const about = [...parts].slice(0, ABOUT_LIMIT).join("");
  return title || about ? { title, about } : null;
}

export function materialOf(key: ScriptKey, brief: Brief | null): ScriptMaterial | null {
  const help = dutyHelpOf(key.kind, key.reason);
  if (!help?.say) return null;
  const names = key.slots.split(",").filter((name): name is SlotName => Object.hasOwn(SCRIPT_SLOTS, name));
  return {
    kind: key.kind,
    reason: key.reason,
    say: help.say,
    get: help.get,
    facts: factsOf(key.kind, key.reason, names),
    policy: policyOf(brief),
    slots: names.map((name) => ({ name, mean: SCRIPT_SLOTS[name].mean, callOnly: SCRIPT_SLOTS[name].callOnly === true })),
    mustUse: MUST_USE.filter((must) => mustUse(must, key.kind, names)).map(({ name }) => name),
    again: key.again,
  };
}

export function materialHash(material: ScriptMaterial): string {
  return createHash("sha256").update(JSON.stringify(material)).digest("hex").slice(0, 32);
}
