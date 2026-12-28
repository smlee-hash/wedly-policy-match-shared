// 실제 문장 틀 글이 모든 할 일에서 규칙대로 나오는지 본다.
import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../kinds";
import { scriptProblems } from "./check";
import { hasScript, scriptKeyOf } from "./key";
import { ask, line } from "./line.fixture";
import { slotValuesOf, type ScriptLine } from "./slots";
import { templateOf } from "./templates";
import { SCRIPT_TEMPLATES } from "./templates.data";
import { AGAIN_KINDS, PLACEHOLDER, type ScriptBody } from "./types";
import { scriptViewOf } from "./view";

const DAY = "2026-12-21";
const FACTS: Record<string, ScriptLine["facts"]> = {
  not_answered: { missedOn: DAY },
  asked_later: { answeredOn: DAY },
  call_docs: { calledOn: DAY },
  silent: { lastOn: DAY },
  promised_contact: { madeOn: DAY, dueTime: "15:00" },
  promised_work: { madeOn: DAY, what: "견적서 살펴보기" },
  applied_waiting: { appliedOn: DAY },
  selected_waiting: { selectedOn: DAY },
  guaranteed_waiting: { guaranteedOn: DAY },
  not_claimed: { receivedOn: DAY },
  not_paid: { claimedOn: DAY },
};
const POLICY_KINDS = ["first_guide", "guide", "apply", "answer", "review", "contract", "received", "invoice", "link"];
const OUTCOME_KINDS = ["review", "contract", "received", "invoice"];
const DOC_KINDS = ["basics", "docs", "apply"];
const CLOSING = ["materials_closing", "guide_closing", "apply_before_close", "apply_closed"];

const bodies = Object.entries(SCRIPT_TEMPLATES).flatMap(([name, list]) => list.map((body, i) => ({ name: `${name} ${i + 1}`, body })));
const usedBy = (body: ScriptBody): string[] =>
  [...new Set([...JSON.stringify(body).matchAll(PLACEHOLDER)].map(([, name]) => name!))].sort();

type Basis = Parameters<typeof slotValuesOf>[2];
interface Case {
  name: string;
  line: ScriptLine;
  fee: number | null;
  basis: Basis;
}

/** 마감일이 있는 줄과 없는 줄 가운데 실제로 생기는 것. */
const closings = (reason: string): boolean[] => {
  if (CLOSING.includes(reason)) return [true];
  return reason === "apply_open_ended" || reason === "turn" ? [false] : [false, true];
};
/** 정책과 이어진 줄(b1)과 이어지지 않은 줄. 성과는 정책과 안 이어져도 이름이 facts 에 있다. */
const links = (kind: string, reason: string): boolean[] => {
  if (reason === "turn" || !POLICY_KINDS.includes(kind)) return [false];
  return OUTCOME_KINDS.includes(kind) ? [true, false] : [true];
};
/** 청구일이나 정책 이름이 비어 있는 줄도 생긴다. */
const gaps = (kind: string, linked: boolean): { mark: string; facts: ScriptLine["facts"] }[] => {
  const none = { mark: "", facts: {} };
  if (kind === "paid") return [none, { mark: "청구일없음", facts: { claimedOn: null } }];
  return !linked && OUTCOME_KINDS.includes(kind) ? [none, { mark: "이름없음", facts: { policy: "" } }] : [none];
};
/** 신청할지 정하거나 마감이 가까워 하는 연락은 마감일을 글로도 남긴다. */
const APPLYING = ["first_guide", "guide", "answer", "apply"];
const tellsClose = ({ kind, reason }: Pick<ScriptLine, "kind" | "reason">): boolean =>
  reason === "materials_closing" || (APPLYING.includes(kind) && reason !== "apply_closed");
const moneys = (kind: string): { fee: number | null; basis: Basis }[] => {
  const none = { fee: null, basis: null };
  if (kind === "invoice" || kind === "paid") return [none, { fee: 1_100_000, basis: null }];
  return kind === "received" ? [none, { fee: null, basis: { grant: null, rate: 10 } }] : [none];
};

function* everyCase(): Generator<Case> {
  for (const { kind, reasons } of DUTY_KINDS) {
    for (const reason of reasons.filter((one) => hasScript(kind, one))) {
      for (const again of AGAIN_KINDS.includes(kind) ? [false, true] : [false]) {
        for (const closes of closings(reason)) {
          for (const wants of kind === "apply" ? [false, true] : [DOC_KINDS.includes(kind)]) {
            for (const linked of links(kind, reason)) {
              for (const { fee, basis } of moneys(kind)) {
                for (const gap of gaps(kind, linked)) {
                  const marks = [again && "다시", closes && "마감", wants && "서류", linked && "이어짐", fee && "금액", basis && "비율", gap.mark];
                  const unlinked = !linked && OUTCOME_KINDS.includes(kind);
                  yield {
                    name: [`${kind}.${reason}`, ...marks.filter(Boolean)].join(" "),
                    line: line({
                      kind,
                      reason,
                      facts: { ...FACTS[reason], ...(again && { askedOn: DAY }), ...(unlinked && { policy: "성장 자금" }), ...gap.facts },
                      applyEnd: closes ? "2026-12-30" : null,
                      bucketKey: linked ? "b1" : null,
                      policyTitle: linked ? "중소기업 혁신바우처 지원사업" : null,
                      asks: wants ? [ask("납세증명서", "납세증명서"), ask("재무제표", "재무제표")] : [],
                    }),
                    fee,
                    basis,
                  };
                }
              }
            }
          }
        }
      }
    }
  }
}
const cases = [...everyCase()];

describe("글 자료", () => {
  it.each(bodies)("$name — 쓰는 값만 주어지면 어기는 규칙이 없다", ({ name, body }) => {
    const [kind = "", reason = ""] = name.split(" ")[0]!.split(".");
    const slots = [...new Set([...usedBy(body), "상호", "담당자"])].sort().join(",");
    // 물음 후보가 넷이면 앞의 셋도 뒤의 셋도 규칙에 맞아야 한다.
    for (const asks of [body.asks.slice(0, 3), body.asks.slice(-3)]) {
      expect(scriptProblems({ ...body, asks }, { bucketKey: "", kind, reason, slots, again: false })).toEqual([]);
    }
  });

  it("미루는 답은 한 벌에 많아야 하나다", () => {
    const later = ({ asks }: ScriptBody) => asks.filter(({ a }) => /확인(?:한|하고|해|되는|이|\s*후)[^.]*드리겠/.test(a));
    expect(bodies.filter(({ body }) => later(body).length > 1).map(({ name }) => name)).toEqual([]);
    // 세어 보니 거의 모든 물음을 그 자리에서 답한다. 다시 늘면 알아챈다.
    expect(bodies.flatMap(({ body }) => later(body)).length).toBeLessThanOrEqual(5);
  });

  it("서류를 부탁하는 글은 어디서 받는지부터 답한다", () => {
    // 승인 문서(proof)는 기관마다 주는 곳이 달라 우리가 아는 곳이 없다.
    const asking = bodies.filter(({ name, body }) => body.sms.includes("{{받을 서류}}") && !name.startsWith("proof"));
    expect(asking.length).toBeGreaterThan(0);
    expect(asking.filter(({ body }) => !body.asks[0]!.a.includes("{{서류 받는 곳}}")).map(({ name }) => name)).toEqual([]);
  });

  it("입금 확인에서는 입금된 줄만 보이면 된다고 알린다", () => {
    const received = bodies.filter(({ name }) => name.startsWith("received"));
    expect(received).toHaveLength(3);
    for (const { body } of received) {
      expect(body.call.join(" ")).toContain("입금이 찍힌 통장 화면이나 거래 내역");
      expect(body.call.join(" ")).toContain("입금된 줄만 보이면 됩니다");
      expect(body.sms).toContain("입금된 줄만 보이면 됩니다");
    }
  });

  it("가는 길을 문자라고 말하지 않는다", () => {
    expect(bodies.filter(({ body }) => JSON.stringify(body).includes("문자")).map(({ name }) => name)).toEqual([]);
  });

  it("바탕 글은 상호와 담당자만 쓴다", () => {
    expect(SCRIPT_TEMPLATES.바탕!.flatMap(usedBy).filter((name) => name !== "상호" && name !== "담당자")).toEqual([]);
  });
});

describe("성공보수 계산 한 줄", () => {
  const duty = line({ kind: "invoice", reason: "not_claimed", facts: { receivedOn: DAY }, bucketKey: "b1", policyTitle: "혁신바우처" });
  const sms = (fee: number | null, basis: Parameters<typeof slotValuesOf>[2], over: Partial<ScriptLine> = {}) =>
    scriptViewOf({ ...duty, ...over }, slotValuesOf({ ...duty, ...over }, fee, basis), null)!.sms;

  it("지원금 × 비율이 청구 금액과 같으면 계산을 보인다", () => {
    const text = sms(2_400_000, { grant: 24_000_000, rate: 10 });
    expect(text).toContain("계약한 성공보수는 2,400,000원입니다.");
    expect(text).toContain("통장에 들어온 자금 24,000,000원의 10%로 계산한 금액입니다.");
    expect(sms(2_400_000, { grant: 24_000_000, rate: 10 }, { bucketKey: null, facts: {} })).toContain("24,000,000원의 10%로 계산한");
  });

  it.each([
    ["일 원 다름", 2_400_001, { grant: 24_000_000, rate: 10 }],
    ["비율 없음", 2_400_000, { grant: 24_000_000, rate: null }],
    ["지원금 없음", 2_400_000, { grant: null, rate: 10 }],
    ["둘 다 모름", 2_400_000, null],
  ])("%s — 계산 없이 금액만 적는다", (_, fee, basis) => {
    const text = sms(fee, basis);
    expect(text).toContain("원");
    expect(text).not.toContain("계산한 금액");
    expect(text).not.toContain("%");
  });
});

describe("첫 연락의 말", () => {
  const textOf = (reason: string) => {
    const duty = line({ kind: "first_contact", reason, facts: FACTS[reason] ?? {} });
    return JSON.stringify(templateOf(scriptKeyOf(duty, slotValuesOf(duty, null))));
  };
  it("새로 맡은 고객에게만 새로 맡았다고 인사한다", () => {
    expect(textOf("newly_assigned")).toContain("앞으로 대표님 회사를 맡아 돕게 된");
    // 전화를 안 받은 줄은 새 고객과 오래된 고객이 함께 쓴다.
    for (const reason of ["never_linked", "not_answered"]) {
      expect(textOf(reason), reason).toContain("맡고 있는 담당자");
      expect(textOf(reason), reason).not.toMatch(/처음|맡게 된|돕게 된|담당 인사|인사드리고|기록/);
    }
  });
});

describe("할 일마다 나오는 글", () => {
  it.each(cases)("$name", ({ line: duty, fee, basis }) => {
    const values = slotValuesOf(duty, fee, basis);
    const key = scriptKeyOf(duty, values);
    const body = templateOf(key);
    expect(SCRIPT_TEMPLATES.바탕!.map(({ call }) => call)).not.toContain(body.call);
    // 받을 문서를 말로 풀어 쓴 글은 서류 목록 자리표시가 없어도 된다.
    expect(scriptProblems(body, key).filter((problem) => problem !== "missing")).toEqual([]);
    if (values.has("지원금 이름")) expect(body.call.join(" ")).toContain("{{지원금 이름}}");
    if (basis) expect(body.asks.map(({ a }) => a).join(" ")).toContain("{{성공보수 비율}}");
    if (duty.asks.length > 0 && duty.reason !== "apply_closed") expect(body.sms).toContain("{{받을 서류}}");
    if (values.has("신청 마감일") && tellsClose(duty)) expect(body.sms).toContain("{{신청 마감일}}");
    // 다시 여쭐 때는 금액을 거듭 말하지 않는다.
    if (fee && !key.again) expect(body.sms).toContain("{{성공보수 금액}}");
    const view = scriptViewOf(duty, values, null);
    expect(view?.made).toBe(false);
    expect(JSON.stringify(view)).not.toContain("{{");
  });

  const openEnded = cases.filter(
    ({ line: { kind, reason, applyEnd } }) =>
      APPLYING.includes(kind) && reason !== "turn" && reason !== "apply_closed" && !applyEnd,
  );
  it("마감일이 없는 정책은 예산이 다 쓰이면 일찍 끝날 수 있다고 전화와 글에서 모두 알린다", () => {
    expect(openEnded.length).toBeGreaterThan(5);
    const silent = openEnded.filter(({ line: duty, fee, basis }) => {
      const { call, sms } = templateOf(scriptKeyOf(duty, slotValuesOf(duty, fee, basis)));
      return ![call.join(" "), sms].every((text) => /일찍 (?:끝|마감)/.test(text));
    });
    expect(silent.map(({ name }) => name)).toEqual([]);
  });

  it.each(cases)("$name — 이름과 서류가 길어도 글이 나온다", ({ line: duty, fee, basis }) => {
    const long = {
      ...duty,
      companyName: "주식회사 가나다라마바사아자차카타파하 농업회사법인",
      policyTitle: duty.policyTitle && "2027년 중소기업 디지털 전환 기술개발 및 스마트공장 고도화 지원사업 제1차 참여기업 모집",
      asks: duty.asks.length > 0 ? "가나다라마바사아자차카타".split("").map((x) => ask(x, `최근 3개년 표준재무제표증명 ${x}형 원본`)) : [],
    };
    expect(scriptViewOf(long, slotValuesOf(long, fee, basis), null)).toMatchObject({ made: false, call: { length: 4 } });
  });
});
