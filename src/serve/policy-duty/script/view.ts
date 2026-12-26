// 할 일 한 줄의 전화 할 말·보낼 글. 저장 글이 모두 지나면 그 글, 아니면 문장 틀을 채운다.
import { readScriptBody, scriptProblems } from "./check";
import { fillScript } from "./fill";
import { hasScript, scriptKeyOf } from "./key";
import type { ScriptLine, SlotValues } from "./slots";
import { templateOf } from "./templates";
import { SCRIPT_CALL_LABELS, type DutyScriptView, type ScriptBody, type ScriptKey } from "./types";

function savedScript(saved: unknown, key: ScriptKey, values: SlotValues): ScriptBody | null {
  const body = readScriptBody(saved);
  return body && scriptProblems(body, key).length === 0 ? fillScript(body, values) : null;
}

/** 서류 이름이 길어 넘치면 서류를 늘어놓지 않는 글로 낮춘다. */
function templateScript(key: ScriptKey, values: SlotValues): ScriptBody | null {
  return fillScript(templateOf(key), values) ?? fillScript(templateOf({ ...key, slots: "담당자,상호" }), values);
}

export function scriptViewOf(line: ScriptLine, values: SlotValues, saved: unknown): DutyScriptView | null {
  if (!hasScript(line.kind, line.reason)) return null;
  const key = scriptKeyOf(line, values);
  const made = savedScript(saved, key, values);
  const body = made ?? templateScript(key, values);
  if (!body) return null;
  return {
    call: body.call.map((text, i) => ({ label: SCRIPT_CALL_LABELS[i] ?? "", text })),
    asks: body.asks,
    sms: body.sms,
    missed: body.missed,
    made: made !== null,
  };
}
