// 고객에게 전할 말과 전화 전에 알아 둘 것. 서버가 써 둔 글이 없으면 할 일 도움 자료의 글로 대신한다.
import { isValidDate } from "../../../customer-outcome/judgment";
import { dutyHelpRows } from "../../../serve/policy-case/duty-help";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCompany, WorkPolicy } from "../../../serve/policy-work/types";
import { sayText } from "../duty-say";
import { bucketOf } from "./today-plan";
import { dueLabel, longDayWeek } from "./today-text";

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
const factDay = (line: DutyLine, key: string): string | null => {
  const value = (line.facts as Record<string, unknown>)[key];
  return typeof value === "string" && isValidDate(value) ? longDayWeek(value) : null;
};
const filled = (rows: [string, string | null | undefined][]): Fact[] => rows.flatMap(([label, text]) => (text?.trim() ? [{ label, text: text.trim() }] : []));

/** 전화하거나 찾아볼 때 볼 사실. 모르는 값은 줄을 만들지 않는다. */
export const factRows = (line: DutyLine, company: WorkCompany | null, policy: WorkPolicy | null): Fact[] =>
  filled([
    ["지원금", policy?.title ?? line.policyTitle],
    ["맡은 기관", policy?.agency],
    ["지원 내용", policy?.amountText],
    ["신청 마감", isValidDate(line.applyEnd) ? longDayWeek(line.applyEnd) : null],
    ["신청한 날", factDay(line, "appliedOn")],
    ["뽑힌 날", factDay(line, "selectedOn") ?? factDay(line, "guaranteedOn")],
    ["지원금이 들어온 날", factDay(line, "receivedOn")],
    ["청구한 날", factDay(line, "claimedOn")],
    ["업종", company?.industry],
    ["지역", company?.region],
    ["마지막 연락", company && isValidDate(company.lastContactOn) ? longDayWeek(company.lastContactOn) : null],
  ]);

/** 신청 사이트에 옮겨 적을 고객사 내용. */
export const siteRows = (line: DutyLine, company: WorkCompany | null, employees: number | null = null): Fact[] =>
  filled([
    ["상호", line.companyName],
    ["업종", company?.industry],
    ["지역", company?.region],
    ["전화번호", company?.phone],
    ["직원 수", employees === null ? null : `${employees.toLocaleString("ko-KR")}명`],
  ]);
