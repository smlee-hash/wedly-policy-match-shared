import { describe, expect, it } from "vitest";
import { workIndex } from "./work-rows";
import { fillSignals, signalCounts, type WorkSignal, type WorkSignals } from "./work-signals";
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
