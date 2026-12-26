import { describe, expect, it } from "vitest";
import type { HistoryLine } from "../../../serve/policy-journey/history";
import { aheadRows, headText, logEntries, logPage, suggestedRows, unsortedRows } from "./entries";
import { eventLine, when } from "./log.fixture";

const TODAY = "2026-12-24";

const titleAndSub = (line: HistoryLine) => {
  const [entry] = logEntries([line]);
  return [entry.title, entry.sub];
};

describe("단계 줄의 글", () => {
  it.each([
    ["안내", eventLine(), ["안내", ""]],
    ["안내(고객 답과 함께)", eventLine({ note: "안내함 · 고객 답과 함께 남겼습니다" }), ["안내", "고객 답과 함께 남겼습니다"]],
    [
      "고객 답 신청",
      eventLine({ action: "decide", decision: "go", note: "신청하기로 함" }),
      ["고객 답 · 신청하기로 함", "고객이 신청하기로 했습니다"],
    ],
    [
      "고객 답 생각해 봄",
      eventLine({ action: "decide", decision: "hold", note: "생각해 봄 · 다시 연락할 날 12/28", memo: "대표님 상의" }),
      ["고객 답 · 생각해 봄", "다시 연락할 날 12/28 · 대표님 상의"],
    ],
    [
      "고객 답 신청 안 함",
      eventLine({ action: "decide", decision: "exclude", note: "신청 안 함 · 자부담이 부담됨" }),
      ["고객 답 · 신청 안 함", "자부담이 부담됨"],
    ],
    ["다시 열기", eventLine({ action: "reopen", note: "다시 열기" }), ["다시 열기", ""]],
    // 「오늘 안내할 고객사」에서 저장한 줄.
    ["다른 화면의 안내", eventLine({ via: "guide", note: "전화로 알려 줌" }), ["안내", "전화로 알려 줌"]],
    ["다른 화면의 다시 열기", eventLine({ via: "guide", action: "reopen", note: "" }), ["다시 열기", ""]],
    ["다른 화면의 신청", eventLine({ via: "guide", action: "decide", decision: "go", note: "전화로 신청하기로 함" }), ["고객 답 · 신청하기로 함", "전화로 신청하기로 함"]],
    [
      "다른 화면의 생각해 봄",
      eventLine({ via: "guide", action: "decide", decision: "hold", note: "전화로 알려 주었고 고객이 생각해 보기로 함" }),
      ["고객 답 · 생각해 봄", "전화로 알려 주었고 고객이 생각해 보기로 함"],
    ],
    [
      "다른 화면의 신청 안 함",
      eventLine({ via: "guide", action: "decide", decision: "exclude", note: "자격이 안 됨: 전화로 확인" }),
      ["고객 답 · 신청 안 함", "자격이 안 됨: 전화로 확인"],
    ],
    ["글이 없는 고객 답", eventLine({ action: "decide", decision: "hold", note: "" }), ["고객 답 · 생각해 봄", ""]],
    ["모르는 고객 답", eventLine({ action: "decide", decision: null, note: "" }), ["고객 답", ""]],
    ["모르는 결과", eventLine({ action: "result", result: "pending", note: "" }), ["결과", ""]],
    ["모르는 단계로 되돌림", eventLine({ action: "settle", fromStage: "later", toStage: null, note: "" }), ["단계를 되돌림", ""]],
    ["글이 없는 그 밖의 이동", eventLine({ action: "rewind", fromStage: null, toStage: "found", note: "" }), ["단계가 바뀜", ""]],
    [
      "신청",
      eventLine({ action: "apply", note: "신청함", files: ["접수증_예시.pdf"], receiptNo: "A-1", appliedOn: "2026-12-15" }),
      ["신청함", "접수증 접수증_예시.pdf · 접수 번호 A-1 · 신청한 날 12/15"],
    ],
    [
      "신청 기록 이음",
      eventLine({ action: "link", note: "신청 기록 이음 · 「AI 피드백」에 적힌 신청 기록을 이 건에 이었습니다" }),
      ["신청 기록 이음", "「AI 피드백」에 적힌 신청 기록을 이 건에 이었습니다"],
    ],
    [
      "이어진 신청",
      eventLine({ action: "apply", note: "신청 기록 이음 · 이미 적혀 있던 신청 기록을 이 건에 이었습니다", appliedOn: "2026-12-18" }),
      ["신청함", "이미 적혀 있던 신청 기록을 이 건에 이었습니다 · 신청한 날 12/18"],
    ],
    [
      "옛 도전 기록이 바뀜",
      eventLine({ action: "link", note: "2번째 도전의 기록이 「선정」으로 바뀜" }),
      ["신청 기록 이음", "2번째 도전의 기록이 「선정」으로 바뀜"],
    ],
    [
      "선정",
      eventLine({ action: "result", result: "approved", note: "선정", files: ["승인서_예시.pdf"] }),
      ["결과 · 선정", "승인서 승인서_예시.pdf"],
    ],
    [
      "올라온 파일 확인",
      eventLine({ action: "result", result: "approved", note: "선정 · 올라온 파일을 확인하고 남김", files: ["파일.pdf"], confirmed: true }),
      ["결과 · 선정", "첨부 파일.pdf · 올라온 파일을 확인하고 남김"],
    ],
    [
      "탈락",
      eventLine({ action: "result", result: "rejected", note: "탈락 · 서류가 모자람", files: ["통보.pdf"], memo: "다음에 보완" }),
      ["결과 · 탈락", "첨부 통보.pdf · 서류가 모자람 · 다음에 보완"],
    ],
    ["포기", eventLine({ action: "result", result: "dropped", note: "포기" }), ["결과 · 포기", ""]],
    ["돌아보기", eventLine({ action: "review", note: "돌아보기 남김", blockerKinds: ["docs", "deadline"] }), ["돌아보기 남김", "서류가 늦거나 모자람 · 마감이 촉박함"]],
    ["돌아보기 고침", eventLine({ action: "review", note: "돌아보기 고침" }), ["돌아보기 고침", ""]],
    [
      "다시 도전",
      eventLine({ action: "retry", note: "다시 도전하기로 함", memo: "밀린 세금을 모두 냈습니다", attempt: 2 }),
      ["2번째 도전 · 다시 도전하기로 함", "밀린 세금을 모두 냈습니다"],
    ],
    ["미룸", eventLine({ action: "delay", note: "12/28 오전에 다시 봅니다" }), ["미룸", "12/28 오전에 다시 봅니다"]],
    [
      "막힘",
      eventLine({ action: "stuck", note: "서류를 기다리는 중 · 12/28에 다시 봅니다", why: "서류를 기다리는 중", memo: "재무제표" }),
      ["막힘", "서류를 기다리는 중 · 12/28에 다시 봅니다 · 재무제표"],
    ],
    [
      "방법을 모르겠음",
      eventLine({ action: "stuck", note: "방법을 모르겠음 · 12/28에 다시 봅니다", why: "방법을 모르겠음" }),
      ["강사 답을 기다리는 중", "방법을 모르겠음 · 12/28에 다시 봅니다"],
    ],
    [
      "전화를 안 받음",
      eventLine({ action: "missed", note: "전화를 안 받음 · 다시 걸 날 12/28", memo: "점심 뒤" }),
      ["전화를 안 받음", "다시 걸 날 12/28 · 점심 뒤"],
    ],
    [
      "단계 되돌림",
      eventLine({ action: "rewind", fromStage: "decided", toStage: "found", note: "「안내」 단계로 되돌림" }),
      ["「안내」 단계로 되돌림", "「신청」에서 되돌렸습니다"],
    ],
    [
      "성과 화면에서 신청을 지워 따라 돌아감",
      eventLine({ action: "settle", fromStage: "applied", toStage: "decided", note: "" }),
      ["「신청」 단계로 되돌림", "「결과」에서 되돌렸습니다"],
    ],
  ])("%s", (_name, line, expected) => {
    expect(titleAndSub(line)).toEqual(expected);
  });
});

describe("되돌림 줄", () => {
  it.each([
    ["안내 되돌림", eventLine({ id: "a" })],
    ["고객 답 · 신청하기로 함 되돌림", eventLine({ id: "a", action: "decide", decision: "go", note: "신청하기로 함" })],
    ["고객 답 · 신청 안 함 되돌림", eventLine({ id: "a", action: "decide", decision: "exclude", note: "신청 안 함 · 이유" })],
    ["신청함 되돌림", eventLine({ id: "a", action: "apply", note: "신청함" })],
    ["신청 기록 이음 되돌림", eventLine({ id: "a", action: "link", note: "신청 기록 이음 · 이어짐" })],
    ["결과 · 선정 되돌림", eventLine({ id: "a", action: "result", result: "approved", note: "선정" })],
    ["미룸 되돌림", eventLine({ id: "a", action: "delay", note: "12/28 오전에 다시 봅니다" })],
    ["막힘 되돌림", eventLine({ id: "a", action: "stuck", note: "12/28에 다시 봅니다" })],
    ["돌아보기 남김 되돌림", eventLine({ id: "a", action: "review", note: "돌아보기 남김" })],
    ["돌아보기 고침 되돌림", eventLine({ id: "a", action: "review", note: "돌아보기 고침" })],
  ])("%s", (expected, target) => {
    const undo = eventLine({ id: "b", action: "undo", note: "x 되돌림", undid: "a", at: when(TODAY, "11:00") });
    const [newest, original] = logEntries([target, undo]);
    expect(newest.title).toBe(expected);
    expect(original.id).toBe("a");
  });

  it("가리키는 줄이 목록에 없으면 저장된 글 그대로", () => {
    expect(logEntries([eventLine({ action: "undo", note: "저장한 것을 되돌림", undid: "gone" })])[0].title).toBe("저장한 것을 되돌림");
  });
});

describe("자동 기록과 사람 기록", () => {
  it("시스템이 남긴 줄만 자동 기록이다", () => {
    const lines: HistoryLine[] = [
      { kind: "found", id: "f", at: when("2026-12-02", "05:10"), byName: "", canUndo: false },
      eventLine({ id: "g", byName: "", via: "auto-call", at: when("2026-12-03") }),
      eventLine({ id: "x", byName: "", action: "gone", via: "auto-match", note: "맞는 정책 목록에서 빠짐", at: when("2026-12-04") }),
      eventLine({ id: "m", byName: "", via: "auto-mail", note: "메일로 안내", at: when("2026-12-04", "11:00") }),
      eventLine({ id: "a", byName: "", action: "apply", note: "신청함", receiptNo: "A-1", at: when("2026-12-04", "12:00") }),
      { kind: "file", id: "p", at: when("2026-12-04", "13:00"), byName: "", canUndo: false, outcomeId: "o1", name: "접수증.pdf" },
      { kind: "work", id: "w", at: when("2026-12-05"), byName: "김담당", canUndo: false, step: "신청서 작성", status: "완료", recordKind: "change", noteKind: null },
      { kind: "docs", id: "d", at: when("2026-12-06"), byName: "김담당", canUndo: false, total: 4, done: 4 },
    ];
    expect(logEntries(lines).map(({ auto, title, sub }) => [auto, title, sub])).toEqual([
      [false, "준비 서류 4개 가운데 4개 준비됨", "받을 서류가 모두 모였습니다"],
      [false, "신청서 작성 → 완료", ""],
      [true, "자동 · 파일 올림 · 접수증.pdf", ""],
      [true, "자동 · 신청함 · 접수 번호 A-1", ""],
      [true, "자동 · 메일로 이 정책을 안내했습니다", ""],
      [true, "자동 · 맞는 정책 목록에서 빠짐", ""],
      [true, "자동 · 통화에서 이 정책을 안내했습니다", ""],
      [true, "자동 · 조건에 맞는 정책으로 찾았습니다", ""],
    ]);
  });

  it("서류는 다 모이지 않으면 덧붙이지 않고, 몇 개 가운데인지 모르면 개수만 적는다", () => {
    const docs = (total: number | null, done: number): HistoryLine => ({ kind: "docs", id: `d${done}`, at: when(TODAY), byName: "김담당", canUndo: false, total, done });
    expect(titleAndSub(docs(4, 2))).toEqual(["준비 서류 4개 가운데 2개 준비됨", ""]);
    expect(titleAndSub(docs(null, 3))).toEqual(["준비 서류 3개 준비됨", ""]);
  });

  it("업무 현황의 메모 줄은 단계 이름과 메모", () => {
    const memo: HistoryLine = { kind: "work", id: "m", at: when(TODAY), byName: "김담당", canUndo: false, step: "신청서 작성", recordKind: "memo", noteKind: null, body: "초안 완료" };
    expect(titleAndSub(memo)).toEqual(["신청서 작성", "초안 완료"]);
  });

  it("지워진 단계의 기록은 화살표 앞을 비우지 않는다", () => {
    const work = (over: { status?: string; body?: string }): HistoryLine => ({ kind: "work", id: "m", at: when(TODAY), byName: "김담당", canUndo: false, step: "", recordKind: "change", noteKind: null, ...over });
    expect(titleAndSub(work({ status: "완료" }))).toEqual(["업무 현황 → 완료", ""]);
    expect(titleAndSub(work({ body: "초안 완료" }))).toEqual(["업무 현황", "초안 완료"]);
  });
});

describe("그 밖의 줄", () => {
  const base = { at: when(TODAY), byName: "김담당", canUndo: false };

  it("통화 · 메일 · 카카오톡", () => {
    const reading = (sourceKind: string, seconds?: number, quote?: string): HistoryLine => ({
      ...base,
      kind: "reading",
      id: sourceKind,
      sourceKind,
      sourceId: "s",
      calledOn: TODAY,
      shows: { sourceKind, sourceId: "s" },
      ...(seconds !== undefined && { seconds }),
      ...(quote && { quote }),
    });
    expect(titleAndSub(reading("tiro", 240, "접수 일정 이야기가 나옵니다"))).toEqual(["통화 4분", "접수 일정 이야기가 나옵니다"]);
    expect(titleAndSub(reading("channeltalk"))).toEqual(["통화", ""]);
    expect(titleAndSub(reading("email"))).toEqual(["메일", ""]);
    expect(titleAndSub(reading("linktalk"))).toEqual(["카카오톡 대화", ""]);
  });

  it("파일 올림과 성과 고침 — 모르는 칸은 빼고, 남는 칸이 없으면 줄이 없다", () => {
    expect(titleAndSub({ ...base, kind: "file", id: "f", outcomeId: "o", name: "접수증.pdf" })).toEqual(["파일 올림", "접수증.pdf"]);
    const outcome = (changes: Record<string, { from: unknown; to: unknown }>, id: string): HistoryLine => ({ ...base, kind: "outcome", id, outcomeId: "o", action: "update", changes });
    const change = { from: 1, to: 2 };
    expect(titleAndSub(outcome({ amount: change, stage: change, odd: change }, "a"))).toEqual(["성과 고침 · 금액, 단계", ""]);
    expect(logEntries([outcome({ odd: change }, "b"), outcome({}, "c")])).toEqual([]);
  });

  it("혼자 남은 돌아보기", () => {
    expect(titleAndSub({ ...base, kind: "review", id: "r", attempt: 1, blockerKinds: ["budget", "other"] })).toEqual(["돌아보기 남김", "예산이 먼저 끝남 · 기타"]);
  });

  it("앞사람 이름이 그대로 남고 새것부터 한 줄기로 쌓인다(통신을 지나 날짜가 글이어도)", () => {
    const lines: HistoryLine[] = [
      eventLine({ id: "a", byName: "이담당", at: when("2026-11-28", "15:02") }),
      eventLine({ id: "b", byName: "김담당", action: "apply", note: "신청함", at: when("2026-12-23", "09:05") }),
      eventLine({ id: "c", action: "missed", note: "전화를 안 받음 · 다시 걸 날 12/28", at: when(TODAY, "09:00"), canUndo: true }),
    ];
    const entries = logEntries(JSON.parse(JSON.stringify(lines)));
    expect(entries.map(({ id, byName, day, time, canUndo }) => [id, byName, day, time, canUndo])).toEqual([
      ["c", "김담당", "2026-12-24", "09:00", true],
      ["b", "김담당", "2026-12-23", "09:05", false],
      ["a", "이담당", "2026-11-28", "15:02", false],
    ]);
    expect(logPage(entries, TODAY, { peopleOnly: false, all: true }).days.map((day) => day.name)).toEqual(["오늘", "어제", "11/28"]);
  });
});

describe("접힌 머리", () => {
  const entries = logEntries([eventLine({ at: when("2026-12-18") }), eventLine({ id: "b", at: when("2026-12-23") })]);

  it("건수와 마지막 날 · 이름", () => {
    expect(headText(entries)).toBe("이 건의 기록 2건 · 마지막 12/23 김담당");
    expect(headText([])).toBe("이 건의 기록 0건");
    expect(headText(null)).toBe("이 건의 기록");
  });

  it("마지막 줄이 자동이면 이름 없이", () => {
    expect(headText(logEntries([{ kind: "found", id: "f", at: when("2026-12-02"), byName: "", canUndo: false }]))).toBe("이 건의 기록 1건 · 마지막 12/2");
  });
});

describe("처음 5건", () => {
  const person = (n: number, day: string) => eventLine({ id: `p${n}`, at: when(day, `10:0${n}`) });
  const auto = (n: number, day: string) => eventLine({ id: `a${n}`, byName: "", action: "gone", note: "맞는 정책 목록에서 빠짐", at: when(day, `09:0${n}`) });
  // 새것부터: p6 p5 p4 p3 a2 a1 p0
  const entries = logEntries([person(0, "2026-12-01"), auto(1, "2026-12-20"), auto(2, "2026-12-20"), person(3, "2026-12-21"), person(4, "2026-12-22"), person(5, "2026-12-23"), person(6, TODAY)]);
  const ids = (page: ReturnType<typeof logPage>) => page.days.flatMap((day) => [...day.people, ...day.autos].map((entry) => entry.id));

  it("같은 날의 자동 묶음은 가르지 않는다", () => {
    const page = logPage(entries, TODAY, { peopleOnly: false, all: false });
    expect(ids(page)).toEqual(["p6", "p5", "p4", "p3", "a2", "a1"]);
    expect(page.rest).toBe(1);
  });

  it("모두 펼치기와 사람 기록만", () => {
    expect(logPage(entries, TODAY, { peopleOnly: false, all: true }).rest).toBe(0);
    expect(ids(logPage(entries, TODAY, { peopleOnly: true, all: false }))).toEqual(["p6", "p5", "p4", "p3", "p0"]);
  });
});

describe("앞으로 · 붙여 줄 것 · 정책 모를 것", () => {
  it("늦은 것만 빨강, 다시 연락할 날과 약속", () => {
    const rows = aheadRows(
      [
        { kind: "promise", id: "p1", on: "2026-12-22", what: "고객이 보완 서류를 보내기로 함", by: "customer", sourceKind: "tiro", madeOn: "2026-12-19", byName: "" },
        { kind: "follow", id: "follow", on: "2026-12-28", byName: "김담당" },
      ],
      TODAY,
    );
    expect(rows.map(({ title, due, small }) => [title, due.text, due.tone, small])).toEqual([
      ["고객이 보완 서류를 보내기로 함", "2일 지남", "red", "12/19 통화"],
      ["다시 연락할 날", "12/28까지", "gray", "김담당"],
    ]);
  });

  it("붙여 줄 것은 까닭 한 줄과, 붙인 뒤의 글(받침에 따라 을 · 를)", () => {
    const [call, mail, kakao] = suggestedRows([
      { sourceKind: "tiro", sourceId: "1", at: when("2026-12-10", "16:02"), calledOn: "2026-12-10", seconds: 240, quote: "접수 일정 이야기가 나옵니다" },
      { sourceKind: "email", sourceId: "2", at: when("2026-12-11", "09:15"), calledOn: "2026-12-11" },
      { sourceKind: "linktalk", sourceId: "3", at: when("2026-12-12"), calledOn: "2026-12-12" },
    ]);
    expect([call.title, call.at, call.reason, call.done]).toEqual(["통화 4분", "12/10 16:02", "접수 일정 이야기가 나옵니다", "통화 4분을 이 건의 기록에 붙였습니다."]);
    expect([mail.reason, mail.done]).toEqual(["", "메일을 이 건의 기록에 붙였습니다."]);
    expect(kakao.done).toBe("카카오톡 대화를 이 건의 기록에 붙였습니다.");
  });

  it("정책을 모르는 연락", () => {
    const rows = unsortedRows([
      { kind: "contact", id: "c", at: when("2026-12-12", "10:05"), text: "안내 알림톡 보냄" },
      { kind: "promise", id: "p", at: when("2026-12-09", "15:41"), what: "서류 보내기로 함" },
      { kind: "reading", id: "r", at: when("2026-12-08"), sourceKind: "tiro", seconds: 420 },
    ]);
    expect(rows.map(({ title, at }) => [title, at])).toEqual([
      ["안내 알림톡 보냄", "12/12 10:05"],
      ["서류 보내기로 함(약속)", "12/9 15:41"],
      ["통화 7분", "12/8 10:00"],
    ]);
  });
});
