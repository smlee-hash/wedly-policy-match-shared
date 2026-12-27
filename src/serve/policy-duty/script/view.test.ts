import { describe, expect, it } from "vitest";
import { DUTY_HELP_KINDS } from "../../policy-case/duty-help";
import { DUTY_KINDS } from "../kinds";
import { scriptProblems } from "./check";
import { fillScript } from "./fill";
import { hasScript, scriptKeyOf } from "./key";
import { ask, good, key, line, values } from "./line.fixture";
import { SCRIPT_SLOTS, slotValuesOf, type ScriptLine } from "./slots";
import { templateOf } from "./templates";
import { SCRIPT_TEMPLATES } from "./templates.data";
import { AGAIN_KINDS, SCRIPT_CALL_LABELS, type ScriptKey } from "./types";
import { scriptViewOf } from "./view";

const reasonsOf = (kind: (typeof DUTY_KINDS)[number]): string[] => [
  ...new Set([...kind.reasons, ...(kind.retries ? ["not_answered"] : [])]),
];
const PAIRS = DUTY_KINDS.flatMap((kind) => reasonsOf(kind).map((reason) => [kind.kind, reason] as const));
const SPOKEN = PAIRS.filter(([kind, reason]) => hasScript(kind, reason));
const ALL_NAMES = Object.keys(SCRIPT_SLOTS) as (keyof typeof SCRIPT_SLOTS)[];
const ALL_VALUES = values(Object.fromEntries(ALL_NAMES.map((name) => [name, name === "담당자" ? "김담당" : "가나"])));
const agains = (kind: string): boolean[] => ((AGAIN_KINDS as readonly string[]).includes(kind) ? [false, true] : [false]);
const slotsOf = (names: Iterable<string>) => [...names].sort().join(",");

describe("문장 틀", () => {
  it("할 일 규칙의 모든 종류는 도움말에 있다", () => {
    expect(DUTY_KINDS.every((kind) => (DUTY_HELP_KINDS as readonly string[]).includes(kind.kind))).toBe(true);
    expect(SPOKEN.length).toBeGreaterThan(30);
  });

  it.each(SPOKEN)("%s.%s 는 상호·담당자만 있어도 틀림없이 채워진다", (kind, reason) => {
    for (const again of agains(kind)) {
      const scriptKey = key({ kind, reason, again, slots: "담당자,상호" });
      const body = templateOf(scriptKey);
      expect(fillScript(body, values({ 상호: "가나상사", 담당자: "김담당" }))?.call).toHaveLength(4);
      expect(scriptProblems(body, scriptKey)).toEqual([]);
    }
  });

  it.each(SPOKEN)("%s.%s 는 값이 모두 있어도 채워지고, 걸리는 것은 빠진 자리표시뿐이다", (kind, reason) => {
    for (const again of agains(kind)) {
      const scriptKey = key({ kind, reason, again, slots: slotsOf(ALL_NAMES) });
      const body = templateOf(scriptKey);
      expect(fillScript(body, ALL_VALUES)?.call).toHaveLength(4);
      expect(scriptProblems(body, scriptKey).filter((code) => code !== "missing")).toEqual([]);
    }
  });

  const KNOWN = new Set(
    PAIRS.flatMap(([kind, reason]) => [kind, `${kind}.${reason}`, ...(agains(kind).length > 1 ? [`${kind}.again`, `${kind}.${reason}.again`] : [])]),
  );

  it("글 자료의 열쇠는 바탕이거나 있는 종류·까닭이다", () => {
    expect(Object.keys(SCRIPT_TEMPLATES).filter((name) => name !== "바탕" && !KNOWN.has(name))).toEqual([]);
    expect(SCRIPT_TEMPLATES["바탕"]?.length).toBeGreaterThan(0);
  });

  const BODIES = Object.entries(SCRIPT_TEMPLATES).flatMap(([name, bodies]) => bodies.map((body, i) => [name, i, body] as const));

  it.each(BODIES)("글 자료 %s[%i] 는 자기가 쓰는 자리표시로 검사를 지난다", (name, _, body) => {
    const used = [...JSON.stringify(body).matchAll(/\{\{([^{}]*)\}\}/g)].map((found) => found[1]!);
    const slots = slotsOf(new Set([...used, "담당자", "상호"]));
    // 바탕 글은 모든 종류에 쓰이므로 모든 종류의 규칙을 지나야 한다.
    const targets: ScriptKey[] =
      name === "바탕"
        ? SPOKEN.map(([kind, reason]) => key({ kind, reason, slots }))
        : [key({ kind: name.split(".")[0]!, reason: name.split(".")[1] ?? "", slots })];
    // 물음 후보가 넷인 글은 앞의 셋이나 뒤의 셋이 쓰인다.
    const picked = [body.asks.slice(0, 3), body.asks.slice(-3)].map((asks) => ({ ...body, asks }));
    for (const target of targets) for (const one of picked) expect(scriptProblems(one, target)).toEqual([]);
    if (name === "바탕") expect(slots).toBe("담당자,상호");
  });
});

describe("한 건의 글", () => {
  const made: ScriptLine = line({
    bucketKey: "b1",
    policyTitle: "창업 자금",
    asks: [ask("초본", "주민등록초본")],
  });
  const at = () => slotValuesOf(made, null);
  const view = (saved: unknown) => scriptViewOf(made, at(), saved)!;

  it("저장 글이 모두 지나면 그 글을 채워 준다", () => {
    const seen = view(good());
    expect(seen.made).toBe(true);
    expect(seen.call.map((chunk) => chunk.label)).toEqual([...SCRIPT_CALL_LABELS]);
    expect(seen.call[0]!.text).toContain("가나상사");
    expect(seen.call[2]!.text).toContain("초본을");
    expect(seen.asks).toHaveLength(3);
    expect(seen.sms).toContain("\n\n- 주민등록초본\n  받는 곳: 정부24 누리집\n\n");
    expect(seen.missed).toContain("김담당");
  });

  it.each([
    ["없음", null],
    ["모양이 다름", { call: "글" }],
    ["검사에 걸림", { ...good(), missed: "내일 연락드리겠습니다." }],
    ["값이 없는 자리표시", { ...good(), missed: "{{신청 마감일}}까지입니다. {{담당자}}" }],
    ["채운 뒤 너무 김", { ...good(), sms: `${"{{받을 서류}}".repeat(40)} {{담당자}}` }],
  ])("저장 글이 %s이면 문장 틀로 채운다", (_, saved) => {
    const seen = view(saved);
    expect(seen.made).toBe(false);
    expect(seen.call).toHaveLength(4);
    expect(JSON.stringify(seen)).not.toContain("{{");
  });

  it("서류 이름이 아주 길어도 글은 나온다", () => {
    const long = line({ asks: Array.from({ length: 12 }, (_, i) => ask(`k${i}`, `${"긴".repeat(200)}${i}`)) });
    const seen = scriptViewOf(long, slotValuesOf(long, null), null);
    expect(seen?.made).toBe(false);
    expect(seen?.call).toHaveLength(4);
  });

  it("말할 것이 없는 일은 null", () => {
    const owner = line({ kind: "owner", reason: "no_owner" });
    expect(scriptViewOf(owner, slotValuesOf(owner, null), good())).toBeNull();
    expect(scriptKeyOf(owner, slotValuesOf(owner, null)).kind).toBe("owner");
  });
});
