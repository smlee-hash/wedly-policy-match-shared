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
const DOC_KINDS = ["basics", "docs", "apply"];
const CLOSING = ["materials_closing", "guide_closing", "apply_before_close", "apply_closed"];

const bodies = Object.entries(SCRIPT_TEMPLATES).flatMap(([name, list]) => list.map((body, i) => ({ name: `${name} ${i + 1}`, body })));
const usedBy = (body: ScriptBody): string[] =>
  [...new Set([...JSON.stringify(body).matchAll(PLACEHOLDER)].map(([, name]) => name!))].sort();

interface Case {
  name: string;
  line: ScriptLine;
  fee: number | null;
}

const cases: Case[] = DUTY_KINDS.flatMap(({ kind, reasons }) =>
  reasons
    .filter((reason) => hasScript(kind, reason))
    .flatMap((reason) =>
      (AGAIN_KINDS.includes(kind) ? [false, true] : [false]).flatMap((again) =>
        (CLOSING.includes(reason) ? [true] : reason === "apply_open_ended" ? [false] : [false, true]).flatMap((closes) =>
          (kind === "apply" ? [false, true] : [DOC_KINDS.includes(kind)]).flatMap((wants) =>
            (kind === "invoice" || kind === "paid" ? [null, 1_100_000] : [null]).map((fee) => ({
              name: `${kind}.${reason}${again ? " 다시" : ""}${closes ? " 마감" : ""}${wants ? " 서류" : ""}${fee ? " 금액" : ""}`,
              line: line({
                kind,
                reason,
                facts: { ...FACTS[reason], ...(again && { askedOn: DAY }) },
                applyEnd: closes ? "2026-12-30" : null,
                bucketKey: POLICY_KINDS.includes(kind) ? "b1" : null,
                policyTitle: POLICY_KINDS.includes(kind) ? "중소기업 혁신바우처 지원사업" : null,
                asks: wants ? [ask("납세증명서", "납세증명서"), ask("재무제표", "재무제표")] : [],
              }),
              fee,
            })),
          ),
        ),
      ),
    ),
);

describe("글 자료", () => {
  it.each(bodies)("$name — 쓰는 값만 주어지면 어기는 규칙이 없다", ({ name, body }) => {
    const [kind = "", reason = ""] = name.split(" ")[0]!.split(".");
    const slots = [...new Set([...usedBy(body), "상호", "담당자"])].sort().join(",");
    expect(scriptProblems(body, { bucketKey: "", kind, reason, slots, again: false })).toEqual([]);
  });

  it("가는 길을 문자라고 말하지 않는다", () => {
    expect(bodies.filter(({ body }) => JSON.stringify(body).includes("문자")).map(({ name }) => name)).toEqual([]);
  });

  it("바탕 글은 상호와 담당자만 쓴다", () => {
    expect(SCRIPT_TEMPLATES.바탕!.flatMap(usedBy).filter((name) => name !== "상호" && name !== "담당자")).toEqual([]);
  });
});

describe("할 일마다 나오는 글", () => {
  it.each(cases)("$name", ({ line: duty, fee }) => {
    const values = slotValuesOf(duty, fee);
    const key = scriptKeyOf(duty, values);
    const body = templateOf(key);
    expect(SCRIPT_TEMPLATES.바탕).not.toContain(body);
    // 받을 문서를 말로 풀어 쓴 글은 서류 목록 자리표시가 없어도 된다.
    expect(scriptProblems(body, key).filter((problem) => problem !== "missing")).toEqual([]);
    if (duty.bucketKey) expect(body.call.join(" ")).toContain("{{지원금 이름}}");
    if (duty.asks.length > 0 && duty.reason !== "apply_closed") expect(body.sms).toContain("{{받을 서류}}");
    // 다시 여쭐 때는 금액을 거듭 말하지 않는다.
    if (fee && !key.again) expect(body.sms).toContain("{{성공보수 금액}}");
    const view = scriptViewOf(duty, values, null);
    expect(view?.made).toBe(false);
    expect(JSON.stringify(view)).not.toContain("{{");
  });

  it.each(cases)("$name — 이름과 서류가 길어도 글이 나온다", ({ line: duty, fee }) => {
    const long = {
      ...duty,
      companyName: "주식회사 가나다라마바사아자차카타파하 농업회사법인",
      policyTitle: duty.policyTitle && "2027년 중소기업 디지털 전환 기술개발 및 스마트공장 고도화 지원사업 제1차 참여기업 모집",
      asks: duty.asks.length > 0 ? "가나다라마바사아자차카타".split("").map((x) => ask(x, `최근 3개년 표준재무제표증명 ${x}형 원본`)) : [],
    };
    expect(scriptViewOf(long, slotValuesOf(long, fee), null)).toMatchObject({ made: false, call: { length: 4 } });
  });
});
