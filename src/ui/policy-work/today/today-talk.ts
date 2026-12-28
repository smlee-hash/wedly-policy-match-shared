// 고객에게 전할 말과 전화 전에 알아 둘 것. 서버가 써 둔 글이 없으면 할 일 도움 자료의 글로 대신한다.
import { isValidDate } from "../../../customer-outcome/judgment";
import { dutyHelpRows } from "../../../serve/policy-case/duty-help";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { CallLine } from "../../../serve/policy-journey/read";
import type { WorkCompany, WorkPolicy } from "../../../serve/policy-work/types";
import { sayText } from "../duty-say";
import { bucketOf } from "./today-plan";
import { dueLabel, longDayWeek, wonText } from "./today-text";

export interface Talk {
  call: { label: string; text: string }[];
  asks: { q: string; a: string }[];
  /** 글로 보낼 말. 없으면 빈 글. */
  sms: string;
  /** 전화를 안 받았을 때 남길 글. */
  missed: string;
  /** AI가 이 고객에 맞춰 쓴 글인가. 문장 틀이면 거짓. */
  made: boolean;
}

export const plainTalk = (line: DutyLine): Talk => ({
  call: dutyHelpRows(line.kind, line.reason).map(({ label, text }) => ({ label, text })),
  asks: [],
  sms: sayText(line) ?? "",
  missed: "",
  made: false,
});

/** 처음에 보일 연락 방법. 서류와 성공보수는 늦지 않았으면 글이 먼저다. */
export function firstWay(line: DutyLine, talk: Talk, today: string): "call" | "sms" {
  const bucket = bucketOf(line);
  return talk.sms && (bucket === "docs" || bucket === "fee") && !dueLabel(line, today).late ? "sms" : "call";
}

export interface Fact {
  label: string;
  text: string;
}
/** 고객사 기록에서 가져온 것. 통화한 적이 없으면 걸었던 기록이라도 둔다. */
export interface PastTalk {
  call: CallLine | null;
  /** 이 정책을 두고 고객이 한 말. */
  quote: string | null;
  receiptNo: string | null;
  failed: boolean;
}
export const NO_PAST: PastTalk = { call: null, quote: null, receiptNo: null, failed: false };

/** 저장할 때 붙인 앞말은 화면에서 되풀이하지 않는다. */
const storyOf = (line: string): string => line.trim().replace(/^통화 결과:\s*/, "");
const pastRows = ({ call, quote, failed }: PastTalk): [string, string | null][] => {
  if (failed) return [["지난 통화", "읽지 못했어요"]];
  const story = call ? storyOf(call.line) : "";
  return [
    ["지난 통화", call && isValidDate(call.on) ? `${longDayWeek(call.on)}${call.result === "통화함" ? "" : ` · ${call.result}`}` : null],
    ["그때 한 이야기", story],
    ["고객이 한 말", quote?.trim() && !story.includes(quote.trim()) ? `“${quote.trim()}”` : null],
  ];
};

const factDay = (line: DutyLine, key: string): string | null => {
  const value = (line.facts as Record<string, unknown>)[key];
  return typeof value === "string" && isValidDate(value) ? longDayWeek(value) : null;
};
const filled = (rows: [string, string | null | undefined][]): Fact[] => rows.flatMap(([label, text]) => (text?.trim() ? [{ label, text: text.trim() }] : []));

/** 전화하거나 찾아볼 때 볼 사실. 모르는 값은 줄을 만들지 않는다. `grant` 는 고객이 받을 지원금이다. */
export const factRows = (line: DutyLine, company: WorkCompany | null, policy: WorkPolicy | null, past: PastTalk = NO_PAST, grant: number | null = null): Fact[] =>
  filled([
    ...pastRows(past),
    ["지원금", policy?.title ?? line.policyTitle],
    ["맡은 기관", policy?.agency],
    ["지원 내용", policy?.amountText],
    ["신청 마감", isValidDate(line.applyEnd) ? longDayWeek(line.applyEnd) : null],
    ["신청한 날", factDay(line, "appliedOn")],
    ["뽑힌 날", factDay(line, "selectedOn") ?? factDay(line, "guaranteedOn")],
    ["받을 돈", grant ? wonText(grant) : null],
    ["지원금이 들어온 날", factDay(line, "receivedOn")],
    ["청구한 날", factDay(line, "claimedOn")],
    ["업종", company?.industry],
    ["지역", company?.region],
    ["마지막 연락", company && isValidDate(company.lastContactOn) && company.lastContactOn !== past.call?.on ? longDayWeek(company.lastContactOn) : null],
  ]);

const staffOf = (count: number | null | undefined): string | null => (typeof count === "number" ? `${count.toLocaleString("ko-KR")}명` : null);
/** 고객사를 한눈에 알려 주는 칩 — 「제조 · 직원 12명」. 모르는 것은 적지 않는다. */
export function aboutCompany(company: WorkCompany | undefined): string {
  const staff = staffOf(company?.employees);
  return [company?.industry, staff && `직원 ${staff}`].filter(Boolean).join(" · ");
}

/** 신청 사이트에 옮겨 적을 고객사 내용. */
export const siteRows = (line: DutyLine, company: WorkCompany | null, employees: number | null = null): Fact[] =>
  filled([
    ["상호", line.companyName],
    ["업종", company?.industry],
    ["지역", company?.region],
    ["전화번호", company?.phone],
    ["직원 수", staffOf(employees ?? company?.employees)],
  ]);
