// 「오늘 연락할 고객사」 화면의 순수 셈(NO.1061) — 까닭 문장·묶음·진행 문장·날짜·전체 진행 표 빈 값·다음 연락일 미리보기.
import { describe, expect, it } from "vitest";
import { UNLISTED_DOC, type DocsSummary, type TrackedDoc } from "../../serve/policy-deadline/docs-status";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { GuideDocsRow, GuidePolicyView, GuideRoundRow, GuideRoundView, GuideTodayRow, GuideTodayView } from "../../serve/policy-deadline/guide-types";
import { BRIEF_COPY, CARDS_COPY, DOCS_COPY, LIST_COPY, PROGRESS_COPY, RESULT_COPY, TASK_COPY, WHY_COPY } from "./guide-copy";
import {
  afterLabel,
  askablePolicies,
  askDocs,
  burdenText,
  chaseOf,
  closeNote,
  dayName,
  dayOffOf,
  dDayInk,
  deadlineText,
  docsBadge,
  docsDaysText,
  docsFilterOf,
  docsLeftText,
  docsOnlyDone,
  groupRows,
  firstPolicy,
  followNote,
  isClosing,
  leadFirst,
  leadPolicy,
  isSoon,
  lateText,
  missedToday,
  monthDay,
  nearestDDay,
  nextLabel,
  nextOpenKey,
  phoneText,
  previewNext,
  roundCells,
  roundWaitText,
  rowWithDocs,
  sortRoundRows,
  telHref,
  todayTask,
  unaskedKeys,
  weekdayName,
  whyText,
  withResult,
} from "./guide-view";

const TODAY = "2026-12-23";

const policy = (over: Partial<GuidePolicyView> = {}): GuidePolicyView => ({
  bucketKey: "b1",
  title: "시설 개선 지원",
  agency: "기관",
  category: "무상지원금",
  url: "https://example.test/a",
  applyEnd: "2027-01-09",
  dDay: 17,
  amountText: "최대 1,000만 원",
  supportType: "cashFree",
  tier: "mid",
  state: "new",
  stage: null,
  decision: null,
  version: 0,
  docs: null,
  applying: false,
  retry: null,
  ...over,
});

const summary = (over: Partial<DocsSummary> = {}): DocsSummary => ({ due: "2027-01-02", pace: "ok", total: 8, done: 5, left: 3, ...over });

const doc = (docKey: string, over: Partial<TrackedDoc> = {}): TrackedDoc => ({
  docKey,
  label: docKey,
  state: "need",
  when: "",
  note: "",
  mark: null,
  counted: true,
  done: false,
  ...over,
});

const state = (over: Partial<GuideTodayRow["state"]> = {}): GuideTodayRow["state"] => ({
  nextContact: null,
  lastContact: null,
  guidedOn: null,
  openSince: null,
  missed: 0,
  ...over,
});

const row = (over: Partial<GuideTodayRow> = {}): GuideTodayRow => ({
  customerKey: "cA",
  companyName: "가나상사",
  owner: "김하나",
  region: "서울",
  industry: "제조",
  phone: "01012345678",
  reason: "turn",
  state: state(),
  version: 0,
  handledToday: false,
  policies: [policy()],
  ...over,
});

const round = (over: Partial<GuideRoundView> = {}): GuideRoundView => ({
  startedOn: "2026-12-10",
  endsOn: "2027-01-08",
  total: 79,
  done: 36,
  waiting: 37,
  empty: 1,
  late: 0,
  lateDays: 0,
  ...over,
});

describe("날짜·마감·전화 글", () => {
  it("월·일과 요일", () => {
    expect(weekdayName("2026-12-24")).toBe("목요일");
    expect(weekdayName("2027-01-08")).toBe("금요일");
    expect(monthDay("2026-12-24")).toBe("12월 24일");
    expect(dayName("2026-12-24")).toBe("12월 24일 (목)");
    expect(dayName("2027-01-08")).toBe("1월 8일 (금)");
  });

  it("다음 연락일이 없으면 다음 연락 주기", () => {
    expect(nextLabel(null)).toBe("다음 연락 주기(약 4주 뒤)");
    expect(nextLabel("2026-12-29")).toBe("12월 29일 (화)");
  });

  it("마감이 3일 안(D-3 까지)이면 급한 것, 상시는 아니다", () => {
    expect(isSoon(0)).toBe(true);
    expect(isSoon(3)).toBe(true);
    expect(isSoon(4)).toBe(false);
    expect(isSoon(null)).toBe(false);
  });

  it("남은 날 글자색 — 3일 안은 빨강, 7일 안은 금색, 그 밖과 상시는 흐린 글자", () => {
    expect([0, 3].map(dDayInk)).toEqual(["text-wedly-red-ink", "text-wedly-red-ink"]);
    expect([4, 7].map(dDayInk)).toEqual(["text-wedly-gold-ink", "text-wedly-gold-ink"]);
    expect([8, null].map(dDayInk)).toEqual(["text-wedly-t2", "text-wedly-t2"]);
  });

  it("가장 이른 신청 마감 — 순서와 상관없이 가장 작은 남은 날, 모두 상시이거나 없으면 null", () => {
    expect(nearestDDay([{ dDay: 9 }, { dDay: null }, { dDay: 2 }, { dDay: 5 }])).toBe(2);
    expect(nearestDDay([{ dDay: 0 }, { dDay: 3 }])).toBe(0);
    expect(nearestDDay([{ dDay: null }, { dDay: null }])).toBeNull();
    expect(nearestDDay([])).toBeNull();
  });

  const closing = { applyEnd: "2026-12-29", applying: false, retry: null };

  it("다음 연락일이 신청 마감 당일이거나 그 뒤면 오늘 할 일을 말하고, 앞이면 말하지 않는다", () => {
    expect(closeNote(closing, "2026-12-28", undefined, false)).toBeNull();
    expect(closeNote(closing, "2026-12-29", undefined, false)).toBe(RESULT_COPY.close.ask);
    expect(closeNote(closing, "2026-12-30", "hold", false)).toBe(RESULT_COPY.close.ask);
  });

  it("마감 경고는 신청하기로 한 곳이면 도와주라고, 전화를 안 받았으면 한 번 더 걸라고 말한다", () => {
    expect(closeNote(closing, "2026-12-30", "go", false)).toBe(RESULT_COPY.close.go);
    expect(closeNote({ ...closing, applying: true }, "2026-12-30", undefined, false)).toBe(RESULT_COPY.close.go);
    expect(closeNote({ ...closing, applying: true }, "2026-12-30", undefined, true)).toBe(RESULT_COPY.close.missed);
  });

  it("담당자가 다시 도전하기로 한 정책은 고객 답이 아직 없으니 오늘 답을 받으라고 말한다", () => {
    const retried = { ...closing, applying: true, retry: { reason: "서류를 보완하면 됩니다", by: "김컨설" } };
    expect(closeNote(retried, "2026-12-30", undefined, false)).toBe(RESULT_COPY.close.ask);
    expect(closeNote(retried, "2026-12-30", "go", false)).toBe(RESULT_COPY.close.go);
  });

  it("신청 안 하기로 한 정책, 상시 정책, 날짜를 아직 모르면 마감 경고가 없다", () => {
    expect(closeNote(closing, "2026-12-30", "no", false)).toBeNull();
    expect(closeNote(closing, "2026-12-30", "no", true)).toBeNull();
    expect(closeNote({ ...closing, applyEnd: null }, "2026-12-30", undefined, false)).toBeNull();
    expect(closeNote(closing, "", undefined, false)).toBeNull();
  });

  it("신청 마감 — 날짜와 남은 날, 마감이 없으면 상시", () => {
    expect(deadlineText("2027-01-09", 17)).toBe("1월 9일 (D-17)");
    expect(deadlineText("2026-12-23", 0)).toBe("12월 23일 (오늘 마감)");
    expect(deadlineText(null, null)).toBe("상시");
  });

  it("전화번호는 읽기 좋게, 거는 주소는 숫자만", () => {
    expect(phoneText("01012345678")).toBe("010-1234-5678");
    expect(phoneText("0212345678")).toBe("02-1234-5678");
    expect(phoneText("021234567")).toBe("02-123-4567");
    expect(phoneText("0311234567")).toBe("031-123-4567");
    expect(telHref("01012345678")).toBe("tel:01012345678");
  });
});

describe("오늘 안내하는 까닭", () => {
  const promised = (over: Partial<GuidePolicyView>, on = "2026-12-18") =>
    row({ reason: "promise", state: state({ guidedOn: on, lastContact: on }), policies: [policy({ state: "follow", ...over })] });

  it("「생각해 보겠다」고 한 곳", () => {
    expect(whyText(promised({ decision: "hold" }))).toBe("12월 18일에 「생각해 보겠다」고 하셔서 오늘 다시 연락하기로 했습니다.");
  });

  it("신청하기로 한 곳", () => {
    expect(whyText(promised({ decision: "go" }))).toBe("12월 18일에 신청하기로 하셔서 오늘 서류를 받기로 했습니다.");
  });

  const retry = { reason: "서류를 보완하면 됩니다", by: "김컨설" };

  it("다시 도전한 곳 — 담당자가 정한 것이라 고객이 답한 것처럼 적지 않는다", () => {
    const retried = promised({ decision: "go", retry });
    expect(whyText(retried)).toBe("다시 도전하기로 함 · 서류를 보완하면 됩니다 · 김컨설");
    expect(todayTask(retried, TODAY).note).toBe(whyText(retried));
  });

  it("다시 도전 — 까닭이나 담당자가 비면 그 자리와 점을 뺀다", () => {
    const of = (reason: string, by: string) => whyText(promised({ decision: "go", retry: { reason, by } }));
    expect(of("", "김컨설")).toBe("다시 도전하기로 함 · 김컨설");
    expect(of("서류 보완", "")).toBe("다시 도전하기로 함 · 서류 보완");
    expect(of("", "")).toBe("다시 도전하기로 함");
  });

  it("다시 도전 — 통화한 날이 없어도, 다른 정책을 「생각해 보겠다」고 했어도 다시 도전이라고 적는다", () => {
    const retried = policy({ state: "follow", decision: "go", retry });
    const held = policy({ bucketKey: "b2", state: "follow", decision: "hold" });
    const of = (over: Partial<GuideTodayRow>) => whyText(row({ reason: "promise", policies: [held, retried], ...over }));
    expect(of({})).toBe("다시 도전하기로 함 · 서류를 보완하면 됩니다 · 김컨설");
    expect(of({ state: state({ guidedOn: "2026-12-18" }) })).toBe("다시 도전하기로 함 · 서류를 보완하면 됩니다 · 김컨설");
  });

  it("고객이 신청하기로 답한 정책이 함께 있으면 고객 답을 적는다", () => {
    const both = row({
      reason: "promise",
      state: state({ guidedOn: "2026-12-18" }),
      policies: [policy({ state: "follow", decision: "go", retry }), policy({ bucketKey: "b2", state: "follow", decision: "go" })],
    });
    expect(whyText(both)).toBe("12월 18일에 신청하기로 하셔서 오늘 서류를 받기로 했습니다.");
  });

  it("정책 이름 옆 상태 — 다시 도전은 「신청하기로 함」이라 하지 않는다", () => {
    expect(followNote(policy({ applying: true, retry }))).toBe("다시 도전하기로 함");
    expect(followNote(policy({ applying: true }))).toBe(CARDS_COPY.applying);
    expect(followNote(policy())).toBe(CARDS_COPY.waiting);
  });

  it("전화를 받지 않은 곳", () => {
    expect(whyText(row({ reason: "promise", state: state({ lastContact: "2026-12-22", missed: 1 }) }))).toBe(
      "12월 22일에 전화를 받지 않으셔서 오늘 다시 연락하기로 했습니다.",
    );
  });

  it("곧 마감되는 자부담 없는 지원금 — 가장 가까운 마감일", () => {
    const urgent = row({
      reason: "urgent",
      policies: [policy({ applyEnd: "2026-12-29", dDay: 6 }), policy({ bucketKey: "b2", supportType: null, category: "정책자금", applyEnd: "2026-12-24", dDay: 1 })],
    });
    expect(whyText(urgent)).toBe("자부담 없는 지원금이 12월 29일에 마감됩니다. 서류 준비 시간이 필요합니다.");
  });

  it("오늘 할 일 색 — 자부담 없는 지원금 마감이 3일 안이면 빨강, 4일부터 금색", () => {
    const of = (dDay: number) => todayTask(row({ reason: "urgent", policies: [policy({ dDay })] }), TODAY);
    expect(of(3)).toMatchObject({ tone: "red", title: TASK_COPY.urgent });
    expect(of(4)).toMatchObject({ tone: "gold", title: TASK_COPY.urgent });
  });

  it("약속한 까닭을 따로 모르면 오늘 할 일 줄에 같은 말을 두 번 적지 않는다", () => {
    const plain = row({ reason: "promise" });
    expect(whyText(plain)).toBe(WHY_COPY.promised);
    expect(todayTask(plain, TODAY)).toEqual({ tone: "blue", title: TASK_COPY.promise, note: "" });
    expect(todayTask(promised({ decision: "hold" }), TODAY).note).toBe(WHY_COPY.hold("12월 18일"));
  });

  it("오늘 연락할 차례 — 가장 빠른 신청 마감일, 모두 상시면 상시", () => {
    expect(whyText(row())).toBe("오늘 연락할 차례입니다. 가장 빠른 신청 마감은 1월 9일입니다.");
    expect(whyText(row({ policies: [policy({ applyEnd: null, dDay: null })] }))).toBe("오늘 연락할 차례입니다. 모두 상시 접수하는 정책입니다.");
    expect(whyText(row({ policies: [] }))).toBe("오늘 연락할 차례입니다.");
  });

  const docsRow = (over: Partial<DocsSummary> = {}) =>
    row({ reason: "docs", policies: [policy({ state: "follow", decision: "go", applyEnd: "2027-01-09", docs: summary(over), applying: true })] });

  // 서류를 챙길 곳은 할 일 줄이 언제까지인지 말하고, 어느 정책인지는 바로 아래 정책 줄이 말해 덧붙이는 말이 없다.
  it("서류를 챙길 곳 — 마감 전에는 할 일 줄에 서류 마감일", () => {
    expect(whyText(docsRow())).toBe("");
    expect(todayTask(docsRow(), TODAY)).toEqual({ tone: "gold", title: TASK_COPY.docsUntil("1월 2일"), note: "" });
    expect(todayTask(docsRow({ due: "2026-12-24" }), TODAY).title).toBe(TASK_COPY.docsUntil("12월 24일"));
    expect(todayTask(docsRow({ due: null, pace: "open" }), TODAY).title).toBe(TASK_COPY.docs);
  });

  it("서류를 챙길 곳 — 서류 마감이 오늘이면 날짜 대신 「오늘까지」라고 금색으로 말한다", () => {
    expect(todayTask(docsRow({ due: TODAY }), TODAY)).toEqual({ tone: "gold", title: TASK_COPY.docsToday, note: "" });
    expect(TASK_COPY.docsToday).toBe("오늘까지 남은 서류를 준비하세요");
  });

  it("서류를 챙길 곳 — 서류 마감이 지났으면 빨강으로 기한이 지났다고 말한다", () => {
    expect(todayTask(docsRow({ due: "2026-12-20", pace: "late" }), TODAY)).toEqual({ tone: "red", title: TASK_COPY.docsLate, note: "" });
  });

  it("서류를 다 모았거나 서류 요약이 없으면 그렇게 말한다", () => {
    expect(todayTask(docsRow({ left: 0, done: 8, pace: "ready" }), TODAY).title).toBe(TASK_COPY.docsReady);
    expect(todayTask(row({ reason: "docs", policies: [policy()] }), TODAY).title).toBe(TASK_COPY.docsUnknown);
  });

  it("함께 안내할 정책의 서류가 남아도, 할 일은 신청하기로 한 정책만 본다", () => {
    const mine = policy({ bucketKey: "go", title: "신청할 정책", state: "follow", decision: "go", docs: summary({ left: 0, done: 8, pace: "ready" }), applying: true });
    const other = policy({ bucketKey: "found", title: "함께 안내할 정책", docs: summary({ due: "2026-12-24" }) });
    const list = row({ reason: "docs", policies: [other, mine] });
    expect(chaseOf(list)?.bucketKey).toBe("go");
    expect(todayTask(list, TODAY).title).toBe(TASK_COPY.docsReady);
  });

  it("통화 없이 서류만 다 모아 끝난 곳은 다음 연락 주기라고 하지 않는다", () => {
    const done = { ...docsRow({ left: 0, done: 8, pace: "ready" }), handledToday: true };
    expect(docsOnlyDone(done, TODAY)).toBe(true);
    expect(afterLabel(done, TODAY)).toBe("서류 준비됨");
    expect(afterLabel({ ...done, state: state({ nextContact: "2026-12-29" }) }, TODAY)).toBe("12월 29일 (화)에 다시 연락");
    const called = { ...done, state: state({ lastContact: TODAY }) };
    expect(docsOnlyDone(called, TODAY)).toBe(false);
    expect(afterLabel(called, TODAY)).toBe("다음 연락 주기(약 4주 뒤)에 다시 연락");
  });
});

describe("업체 목록 묶음", () => {
  const rows = [
    row({ customerKey: "p1", reason: "promise" }),
    row({ customerKey: "t1", reason: "turn" }),
    row({ customerKey: "p2", reason: "promise" }),
  ];

  it("까닭별로 묶되 서버가 준 순서를 지키고, 빈 묶음은 뺀다", () => {
    const groups = groupRows(rows, 0);
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.customerKey)])).toEqual([
      [LIST_COPY.groups.promise, ["p1", "p2"]],
      [LIST_COPY.groups.turn, ["t1"]],
    ]);
  });

  it("약속·급한 묶음은 마감이 이른 고객사부터(상시만 있으면 맨 뒤), 서류·차례 묶음은 서버가 준 순서", () => {
    const at = (customerKey: string, reason: GuideTodayRow["reason"], dDay: number | null) =>
      row({ customerKey, reason, policies: [policy({ dDay, applyEnd: dDay === null ? null : "2027-01-09" })] });
    const list = [
      at("p-always", "promise", null), at("p9", "promise", 9), at("p2", "promise", 2),
      at("u5", "urgent", 5), at("u1", "urgent", 1),
      at("d9", "docs", 9), at("d2", "docs", 2),
      at("t9", "turn", 9), at("t2", "turn", 2),
    ];
    const order = groupRows(list, 0).flatMap((g) => g.rows.map((r) => r.customerKey));
    expect(order).toEqual(["u1", "u5", "p2", "p9", "p-always", "d9", "d2", "t9", "t2"]);
    expect(list[0].customerKey).toBe("p-always");
    expect(nextOpenKey(list, "p2")).toBe("p9");
    expect(nextOpenKey(list, "u1")).toBe("u5");
  });

  it("오늘·내일 신청이 끝나는 고객사는 까닭과 상관없이 맨 위 묶음에 모인다 — 순서대로 전화해도 놓치지 않게", () => {
    const at = (customerKey: string, reason: GuideTodayRow["reason"], dDay: number) => row({ customerKey, reason, policies: [policy({ dDay: 20 }), policy({ bucketKey: "b2", dDay })] });
    const list = [at("p3", "promise", 3), at("d1", "docs", 1), at("u4", "urgent", 4), at("t0", "turn", 0), at("t2", "turn", 2)];
    const groups = groupRows(list, 0);
    expect(groups.map((g) => [g.reason, g.rows.map((r) => r.customerKey)])).toEqual([
      ["urgent", ["t0", "d1", "u4"]],
      ["promise", ["p3"]],
      ["turn", ["t2"]],
    ]);
    expect(nextOpenKey(list, "")).toBe("t0");
    expect(list.map(isClosing)).toEqual([false, true, false, true, false]);
    expect(isClosing(row({ policies: [] }))).toBe(false);
    expect(todayTask(list[3], TODAY)).toEqual({ tone: "red", title: TASK_COPY.closing(true), note: "" });
    expect(todayTask(at("u1", "urgent", 1), TODAY).note).toBe("");
    const held = row({
      reason: "promise",
      state: { nextContact: TODAY, lastContact: "2026-12-04", guidedOn: "2026-12-04", openSince: null, missed: 0 },
      policies: [policy({ state: "follow", decision: "hold", dDay: 1 })],
    });
    expect(todayTask(held, TODAY)).toEqual({ tone: "red", title: TASK_COPY.closing(false), note: WHY_COPY.hold("12월 4일") });
    expect(todayTask(at("p1", "promise", 1), TODAY)).toMatchObject({ tone: "red", title: TASK_COPY.closing(false) });
  });

  it("처음 여는 정책을 맨 앞에 둔다 — 목록 줄에 적힌 정책과 눌렀을 때 열리는 정책이 같다", () => {
    const waiting = policy({ bucketKey: "b1", state: "follow", dDay: null, applyEnd: null });
    const soon = policy({ bucketKey: "b2", dDay: 3 });
    const both = row({ reason: "promise", policies: [waiting, soon] });
    expect(leadFirst(both).policies).toEqual([soon, waiting]);
    expect(both.policies).toEqual([waiting, soon]);
    const calm = row({ policies: [waiting, policy({ bucketKey: "b3", dDay: 9 })] });
    expect(leadFirst(calm)).toBe(calm);
    const none = row({ policies: [] });
    expect(leadFirst(none)).toBe(none);
  });

  it("서류를 챙기러 오른 곳은 그 서류의 정책이 먼저다 — 다른 정책이 오늘·내일 끝날 때만 바뀐다", () => {
    const chase = policy({ bucketKey: "b1", state: "follow", decision: "go", dDay: 17, applying: true, docs: { due: "2026-12-31", pace: "soon", total: 3, done: 1, left: 2 } });
    const other = (dDay: number) => policy({ bucketKey: "b9", dDay });
    const of = (dDay: number) => firstPolicy(row({ reason: "docs", policies: [other(dDay), chase] }));
    expect(of(3)).toBe(chase);
    expect(of(1)?.bucketKey).toBe("b9");
  });

  it("목록 줄의 정책 — 7일 안 마감이 있으면 가장 이른 정책, 없으면 맨 위 정책이라 이름과 날짜가 갈리지 않는다", () => {
    const first = policy({ bucketKey: "b1", title: "먼저 고른 정책", dDay: 20 });
    const soon = policy({ bucketKey: "b2", title: "곧 닫히는 정책", dDay: 3 });
    expect(leadPolicy([first, soon])).toBe(soon);
    expect(leadPolicy([first, policy({ dDay: 7 })])?.dDay).toBe(7);
    expect(leadPolicy([first, policy({ dDay: 8 })])).toBe(first);
    expect(leadPolicy([policy({ dDay: null, applyEnd: null }), first])?.dDay).toBeNull();
    expect(leadPolicy([])).toBeUndefined();
  });

  it("곧 마감 묶음 이름과 늦어진 곳이 있을 때의 차례 묶음 이름", () => {
    const groups = groupRows([row({ reason: "urgent" }), row({ customerKey: "t1" })], 2);
    expect(groups.map((g) => g.label)).toEqual([LIST_COPY.groups.urgent, LIST_COPY.groups.turnLate]);
  });

  it("급한 곳이 맨 위, 「서류 챙기기」는 다시 연락할 곳 다음이고 0곳이면 없다", () => {
    const groups = groupRows([row({ customerKey: "u", reason: "urgent" }), row({ customerKey: "d", reason: "docs" }), row({ customerKey: "p", reason: "promise" })], 0);
    expect(groups.map((g) => [g.label, g.rows.length])).toEqual([
      [LIST_COPY.groups.urgent, 1],
      [LIST_COPY.groups.promise, 1],
      [LIST_COPY.groups.docs, 1],
    ]);
    expect(groupRows([row()], 0).map((g) => g.label)).not.toContain(LIST_COPY.groups.docs);
  });

  it("저장한 뒤 다음 업체는 서버가 준 순서가 아니라 화면에 보이는 묶음 순서로 찾고, 끝낸 곳은 건너뛴다", () => {
    const rows = [
      row({ customerKey: "t1", reason: "turn" }),
      row({ customerKey: "p1", reason: "promise" }),
      row({ customerKey: "t2", reason: "turn" }),
      row({ customerKey: "p2", reason: "promise" }),
    ];
    expect(nextOpenKey(rows, "")).toBe("p1");
    expect(nextOpenKey(rows, "p1")).toBe("p2");
    expect(nextOpenKey(rows, "p2")).toBe("t1");
    expect(nextOpenKey(rows.map((r) => (r.customerKey === "p1" ? { ...r, handledToday: true } : r)), "t2")).toBe("p2");
    expect(nextOpenKey(rows.map((r) => ({ ...r, handledToday: true })), "p1")).toBe("");
  });
});

describe("진행 카드 문장", () => {
  it("남은 곳은 「전체 − 끝」이고 끝나는 날을 말한다", () => {
    expect(roundWaitText(round())).toBe(PROGRESS_COPY.waiting(43, "1월 8일"));
    expect(roundWaitText(round({ waiting: 0 }))).toBe(PROGRESS_COPY.waiting(43, "1월 8일"));
  });

  it("남은 곳이 없으면 모두 안내했다고 말한다", () => {
    expect(roundWaitText(round({ done: 79 }))).toBe(PROGRESS_COPY.noWaiting);
  });

  it("못 한 곳 — 늦어진 영업일이 있으면 함께 말하고, 0일이면 곳 수만", () => {
    expect(lateText(round({ late: 4, lateDays: 1 }))).toEqual([PROGRESS_COPY.lateDays(4, 1), PROGRESS_COPY.lateFirst]);
    expect(lateText(round({ late: 4 }))).toEqual([PROGRESS_COPY.late(4), PROGRESS_COPY.lateFirst]);
    expect(lateText(round({ lateDays: 2 }))).toBeNull();
    expect(lateText(round())).toBeNull();
  });
});

describe("전체 진행 표의 빈 값", () => {
  const line = (over: Partial<GuideRoundRow>): GuideRoundRow => ({
    customerKey: "cA",
    companyName: "가나상사",
    owner: "김하나",
    status: "waiting",
    nextOn: null,
    guidedOn: null,
    guided: [],
    ...over,
  });

  it("아직 없음·-", () => {
    expect(roundCells(line({}))).toEqual({ lastGuided: "아직 없음", guided: "-", next: "-" });
  });

  it("다음 연락일 — 오늘·다음 연락 주기·맞는 정책이 새로 나오면·날짜", () => {
    expect(roundCells(line({ status: "today", nextOn: "2026-12-23" })).next).toBe("오늘");
    expect(roundCells(line({ status: "done" })).next).toBe("다음 연락 주기(약 4주 뒤)");
    expect(roundCells(line({ status: "empty" })).next).toBe("맞는 정책이 새로 나오면");
    expect(roundCells(line({ status: "done", nextOn: "2026-12-29" })).next).toBe("12월 29일 (화)");
  });

  it("마지막 안내일과 안내한 정책", () => {
    const cells = roundCells(line({ guidedOn: "2026-12-18", guided: ["가 사업", "나 사업"] }));
    expect(cells.lastGuided).toBe("12월 18일");
    expect(cells.guided).toBe("가 사업, 나 사업");
  });

  it("순서 — 오늘 할 곳 → 안내 전 → 끝 → 정책 없음, 같은 상태는 다음 연락일이 이른 곳부터이고 날짜 없는 곳은 뒤", () => {
    const rows = [
      line({ customerKey: "empty", status: "empty" }),
      line({ customerKey: "done", status: "done" }),
      line({ customerKey: "wait-none" }),
      line({ customerKey: "wait-late", nextOn: "2027-01-05" }),
      line({ customerKey: "wait-soon", nextOn: "2026-12-29" }),
      line({ customerKey: "today", status: "today", nextOn: TODAY }),
    ];
    expect(sortRoundRows(rows).map((r) => r.customerKey)).toEqual(["today", "wait-soon", "wait-late", "wait-none", "done", "empty"]);
    expect(rows[0].customerKey).toBe("empty");
  });
});

describe("결과를 물을 정책", () => {
  it("끝났거나 마감이 지난 정책은 묻지 않는다", () => {
    const list = [
      policy({ bucketKey: "open" }),
      policy({ bucketKey: "always", applyEnd: null }),
      policy({ bucketKey: "closed", state: "closed" }),
      policy({ bucketKey: "past", applyEnd: "2026-12-22" }),
    ];
    expect(askablePolicies(list, TODAY).map((p) => p.bucketKey)).toEqual(["open", "always"]);
  });
});

describe("다음 연락일 미리보기(주말만 쉬는 날로 셈)", () => {
  const next = (over: Partial<Parameters<typeof previewNext>[0]>) =>
    previewNext({ today: TODAY, state: state(), policies: [policy()], reached: true, answers: [], isDayOff: dayOffOf([]), ...over });

  it("신청하기로 함·생각해 봄은 3영업일 뒤", () => {
    expect(next({ answers: [{ bucketKey: "b1", answer: "go" }] })).toBe("2026-12-28");
    expect(next({ answers: [{ bucketKey: "b1", answer: "hold" }] })).toBe("2026-12-28");
  });

  it("신청 안 함뿐이면 다음 연락 주기(날짜 없음)", () => {
    expect(next({ answers: [{ bucketKey: "b1", answer: "no" }] })).toBeNull();
  });

  it("묻지 않은 답 대기 정책이 있으면 「생각해 봄」으로 친다", () => {
    const policies = [policy(), policy({ bucketKey: "b2", state: "follow" })];
    expect(next({ policies, answers: [{ bucketKey: "b1", answer: "no" }] })).toBe("2026-12-28");
  });

  it("답을 기다리는 정책의 마감이 먼저 오면 마감 전 영업일로 당기고, 안 하기로 한 정책의 마감은 보지 않는다", () => {
    const policies = [policy({ applyEnd: "2026-12-28" }), policy({ bucketKey: "b2" })];
    expect(next({ policies, answers: [{ bucketKey: "b1", answer: "hold" }] })).toBe("2026-12-25");
    expect(next({ policies, answers: [{ bucketKey: "b1", answer: "no" }, { bucketKey: "b2", answer: "hold" }] })).toBe("2026-12-28");
  });

  it("전화를 안 받으면 1·2·5영업일 뒤, 같은 날 두 번은 한 번으로 센다", () => {
    expect(next({ reached: false })).toBe("2026-12-24");
    expect(next({ reached: false, state: state({ missed: 1, lastContact: "2026-12-22" }) })).toBe("2026-12-25");
    expect(next({ reached: false, state: state({ missed: 2, lastContact: TODAY }) })).toBe("2026-12-25");
  });
});

describe("기업 부담 — 모르는 비율은 지어내지 않는다", () => {
  const of = (category: string, supportType: GuidePolicyView["supportType"], burden = "") => burdenText({ category, supportType }, burden);

  it("자부담 없는 현금은 없음, 정책자금·현금 외 지원은 해당 없음", () => {
    expect(of("무상지원금", "cashFree", "총사업비의 20%는 자부담")).toBe(BRIEF_COPY.burdenNone);
    expect(of("정책자금", null)).toBe(BRIEF_COPY.burdenNa);
    expect(of("무상지원금", "nonCash")).toBe(BRIEF_COPY.burdenNa);
  });

  it("자부담 있는 현금은 서버가 준 문장, 비었으면 비율 확인 전", () => {
    expect(of("무상지원금", "cashShared", "총사업비의 20%는 자부담")).toBe("총사업비의 20%는 자부담");
    expect(of("무상지원금", "cashShared")).toBe(BRIEF_COPY.burdenShared);
  });

  it("지원 방식을 모르거나 다른 분야면 확인 전", () => {
    expect(of("무상지원금", "unknown", "총사업비의 20%는 자부담")).toBe(BRIEF_COPY.burdenCheck);
    expect(of("R&D·기술", null)).toBe(BRIEF_COPY.burdenCheck);
  });
});

describe("서류 준비 상태 글", () => {
  it("상태 다섯 가지 딱지 — 마감까지의 여유만 말한다", () => {
    const of = (pace: DocsSummary["pace"]) => docsBadge(summary({ pace }));
    expect(of("ready")).toEqual({ tone: "green", label: DOCS_COPY.paces.ready });
    expect(of("ok")).toEqual({ tone: "blue", label: DOCS_COPY.paces.ok });
    expect(of("soon")).toEqual({ tone: "yellow", label: DOCS_COPY.paces.soon });
    expect(of("late")).toEqual({ tone: "red", label: DOCS_COPY.paces.late });
    expect(of("open")).toEqual({ tone: "default", label: DOCS_COPY.noDueShort });
  });

  it("남은 수 한 줄", () => {
    expect(docsLeftText(summary())).toBe("서류 3건 남음");
    expect(docsLeftText(summary({ left: 0, done: 8, pace: "ready" }))).toBe("서류 준비됨");
  });

  it("서류 마감까지 남은 날·지난 날", () => {
    expect(docsDaysText("2026-12-25", TODAY)).toEqual({ text: "서류 D-2", past: false });
    expect(docsDaysText(TODAY, TODAY)).toEqual({ text: "서류 오늘 마감", past: false });
    expect(docsDaysText("2026-12-20", TODAY)).toEqual({ text: "서류 3일 지남", past: true });
  });

  it("거르기 — 상시는 여유에 넣는다", () => {
    expect(["late", "soon", "ok", "open", "ready"].map((pace) => docsFilterOf(pace as DocsSummary["pace"]))).toEqual(["late", "soon", "ok", "ok", "ready"]);
  });

  it("챙길 정책 — 마감이 있고 남은 것이 있는 첫 정책, 없으면 신청하기로 한 첫 정책", () => {
    const open = policy({ bucketKey: "open", applying: true, docs: summary({ due: null, pace: "open" }) });
    const done = policy({ bucketKey: "done", applying: true, docs: summary({ left: 0, done: 8, pace: "ready" }) });
    const due = policy({ bucketKey: "due", applying: true, docs: summary() });
    expect(chaseOf(row({ policies: [policy(), open, done, due] }))?.bucketKey).toBe("due");
    expect(chaseOf(row({ policies: [policy(), done] }))?.bucketKey).toBe("done");
    expect(chaseOf(row())).toBeUndefined();
  });
});

describe("받을 자료", () => {
  const items = [
    doc("need"),
    doc("asked", { mark: "asked" }),
    doc("check", { state: "check" }),
    doc("ready", { mark: "ready", done: true }),
    doc("skip", { mark: "skip", done: true }),
    doc("have", { state: "have", done: true }),
    doc("write", { state: "write" }),
    doc("notice", { state: "notice", counted: false }),
    { ...UNLISTED_DOC, mark: null, counted: true, done: false },
  ];

  it("받을 자료 — 없는 것과 다시 받을 것 가운데 안 끝난 것, 「공고 원문에서 확인」 줄은 뺀다", () => {
    expect(askDocs(items).map((i) => i.docKey)).toEqual(["need", "asked", "check"]);
  });

  it("모두 요청함 — 표시가 없는 받을 자료의 열쇠만", () => {
    expect(unaskedKeys(items)).toEqual(["need", "check"]);
  });
});

describe("서류 준비 표의 줄 갈아 끼우기", () => {
  const before: GuideDocsRow = {
    customerKey: "cA",
    companyName: "가나상사",
    owner: "김하나",
    phone: null,
    bucketKey: "b1",
    title: "시설 개선 지원",
    agency: "기관",
    category: "무상지원금",
    url: "",
    applyEnd: "2027-01-09",
    ready: summary({ total: 3, done: 1, left: 2 }),
    items: [doc("a"), doc("b")],
    files: "ok",
  };

  it("펼쳐 둔 줄의 자료는 새 값으로, 새로 안 끝난 것은 덧붙이고 끝난 것도 남긴다", () => {
    const docs: BriefCompanyDocs = {
      customerKey: "cA",
      companyName: "가나상사",
      files: "ok",
      unknownFiles: 0,
      items: [doc("a", { mark: "ready", done: true }), doc("b"), doc("c"), doc("d", { done: true }), doc("n", { state: "notice", counted: false })],
      ready: summary({ total: 3, done: 2, left: 1 }),
    };
    const next = rowWithDocs(before, docs);
    expect(next.items.map((i) => [i.docKey, i.done])).toEqual([
      ["a", true],
      ["b", false],
      ["c", false],
    ]);
    expect(next.ready).toEqual(docs.ready);
    expect(next.title).toBe("시설 개선 지원");
  });
});

describe("전화를 안 받은 곳 다시 입력", () => {
  const missedRow = (over: Partial<GuideTodayRow> = {}) =>
    row({ handledToday: true, state: state({ missed: 1, lastContact: TODAY }), ...over });

  it("오늘 안 받은 것으로 저장한 곳만 다시 입력", () => {
    expect(missedToday(missedRow(), TODAY)).toBe(true);
    expect(missedToday(missedRow({ handledToday: false }), TODAY)).toBe(false);
    expect(missedToday(missedRow({ state: state({ missed: 0, lastContact: TODAY, guidedOn: TODAY }) }), TODAY)).toBe(false);
    expect(missedToday(missedRow({ state: state({ missed: 1, lastContact: "2026-12-22" }) }), TODAY)).toBe(false);
  });

  const view = (rows: GuideTodayRow[]): GuideTodayView => ({
    dateKey: TODAY,
    dayOff: false,
    ready: true,
    nextListOn: "2026-12-24",
    owners: ["김하나"],
    offDays: [],
    rows,
    round: round({ done: 36, waiting: 38 }),
  });
  const saved = (guidedOn: string | null, missed: number) => ({
    customerKey: "cA",
    version: 2,
    progressFailed: [],
    state: { nextContact: null, lastContact: TODAY, guidedOn, openSince: null, missed },
  });

  it("다시 입력해 통화했으면 기다리는 곳에서 빼고 끝에 더한다", () => {
    const next = withResult(view([missedRow()]), saved(TODAY, 0), true);
    expect(next.round).toMatchObject({ done: 37, waiting: 37 });
  });

  it("다시 입력해도 또 안 받으면 수는 그대로", () => {
    const next = withResult(view([missedRow()]), saved(null, 1), false);
    expect(next.round).toMatchObject({ done: 36, waiting: 38 });
  });
});
