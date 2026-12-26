import { describe, expect, it } from "vitest";
import { workIndex } from "./work-rows";
import { fillSignals, signalCounts, workSignals, type WorkSignal, type WorkSignals } from "./work-signals";
import { company, duties, duty, state, work } from "./work.fixture";

const signal = (over: Partial<WorkSignal> = {}): WorkSignal => ({ level: "ok", reason: "", quick: [], workTypes: [], done: false, complaint: null, ...over });
const signals = (byCustomer: Record<string, WorkSignal>): WorkSignals => ({ byCustomer, quicks: [], workTypes: [] });

describe("신호 채우기", () => {
  it("첫 연락 전 · 담당 없음 · 아직 세지 않은 고객은 「확인 필요」이고, 전체와 세 칸의 합이 맞는다", () => {
    const data = work({
      companies: [
        company("새고객", "가나다식품", "김담당"),
        company("담당없음", "라마바테크", ""),
        company("신호없음", "사아자상사", "김담당"),
        company("정상", "차카타물산", "이담당"),
        company("위험", "파하거정밀", ""),
      ],
      duties: duties([duty("d1", { kind: "first_contact", customerKey: "새고객" })]),
    });
    const filled = fillSignals(data, signals({ 새고객: signal(), 담당없음: signal({ quick: ["none"] }), 정상: signal(), 위험: signal({ level: "risk", reason: "연락 끊김" }) }));
    expect(filled.byCustomer).toMatchObject({
      새고객: { level: "check", reason: "아직 첫 연락을 하지 않았습니다" },
      담당없음: { level: "check", reason: "담당이 없습니다", quick: ["none"] },
      신호없음: { level: "check", reason: "아직 신호를 세지 않았습니다" },
      정상: { level: "ok" },
      위험: { level: "risk", reason: "연락 끊김" },
    });
    const counts = signalCounts(workIndex(data), state({ tab: "company" }), filled);
    expect(counts).toMatchObject({ all: 5, levels: { ok: 1, check: 3, risk: 1 } });
  });

  it("할 일을 읽지 못했으면 앱이 준 신호를 바꾸지 않는다", () => {
    const data = work({ companies: [company("정상", "차카타물산", "이담당")], duties: null });
    expect(fillSignals(data, signals({ 정상: signal() })).byCustomer.정상.level).toBe("ok");
  });
});

describe("신호 자료가 없는 앱의 거르기", () => {
  const companies = [
    company("끊김", "가나다식품", "김담당", { lastContactOn: "2026-11-24" }),
    company("연락함", "라마바테크", "김담당", { lastContactOn: "2026-11-25" }),
    company("연락전", "사아자상사", "김담당"),
  ];
  const empty: WorkSignals = { byCustomer: {}, quicks: [], workTypes: [], quickOnly: true };
  const quickOf = (data: ReturnType<typeof work>) => Object.fromEntries(Object.entries(workSignals(data, empty).byCustomer).map(([key, item]) => [key, item.quick]));

  it("연락 · 정책 안내 · 밀린 할 일 · 약속을 고객사와 할 일에서 센다", () => {
    const data = work({
      companies,
      duties: duties([
        duty("d1", { kind: "first_guide", customerKey: "연락전", dueOn: "2026-12-24" }),
        duty("d2", { kind: "promise", customerKey: "연락함", dueOn: "2026-12-23" }),
        duty("d3", { kind: "promise", customerKey: "끊김", dueOn: "2026-12-24" }),
      ]),
    });
    expect(quickOf(data)).toEqual({ 끊김: ["cut"], 연락함: ["late", "broken"], 연락전: ["policy"] });
    expect(workSignals(data, empty)).toMatchObject({
      quickOnly: true,
      quicks: [
        { value: "cut", label: "연락 끊김" },
        { value: "policy", label: "정책 미안내" },
        { value: "late", label: "팔로업 지연" },
        { value: "broken", label: "약속 미이행" },
      ],
    });
  });

  it("할 일을 읽지 못했으면 할 일에서 세는 셋은 거르기도 만들지 않는다", () => {
    const data = work({ companies, duties: null });
    expect(workSignals(data, empty).quicks).toEqual([{ value: "cut", label: "연락 끊김" }]);
    expect(quickOf(data)).toEqual({ 끊김: ["cut"], 연락함: [], 연락전: [] });
  });
});
