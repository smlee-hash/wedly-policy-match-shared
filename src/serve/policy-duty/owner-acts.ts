/**
 * 대표님이 직접 하셔야 하는 일(NO.1092) — 담당자가 대신할 수 없는 것만 모은다. 화면도 부르는 순수 함수다.
 * 서명할 서류는 공고의 서류 목록에서, 나머지는 신청부터 받을 때까지의 단계(승인 시안의 「대표님이 할 일」)에서 온다.
 */
import { POLICY_STEPS, type PolicyBrief, type PolicyStep } from "./today-types";

export interface OwnerAct {
  key: string;
  /** 하는 때 — 「신청서를 내는 날」. */
  when: string;
  /** 「휴대폰으로 온 본인 확인 누르기」. */
  name: string;
}

/** 대표님의 서명이 있어야 하는 서류. 서류 이름이 곧 서명하는 글이다. */
const SIGNED = /(동의서|확약서|서약서|각서|위임장)/;
export const isSigned = (name: string): boolean => SIGNED.test(name.replace(/\s+/g, ""));

const AFTER_WIN: Record<PolicyBrief["pays"], string> = {
  loan: "신분증과 회사 도장을 들고 은행에 가서 약정서에 서명하기",
  hire: "뽑은 직원의 월급을 달마다 정해진 날에 회사 통장에서 보내기",
  grant: "기관 화면에서 협약서에 서명하기(지원금은 서명한 뒤에 쓰기)",
};

/** `from` 단계부터 남은 일. 지나간 단계의 일은 빼고, 하는 차례대로 준다. */
export function ownerActsOf({ pays, signs = [] }: Pick<PolicyBrief, "pays" | "signs">, from: PolicyStep): OwnerAct[] {
  const all: (OwnerAct & { step: PolicyStep })[] = [
    { step: "form", key: "cert", when: "신청하기 전", name: "신청 사이트에 로그인할 회사 인증서 준비하기" },
    ...signs.map((name) => ({ step: "form" as const, key: `sign:${name}`, when: "신청하기 전", name: `${name}에 서명하기` })),
    { step: "send", key: "verify", when: "신청서를 내는 날", name: "휴대폰으로 온 본인 확인 누르기" },
    { step: "wait", key: "answer", when: "심사하는 동안", name: "기관 전화를 받고, 서류를 더 달라고 하면 바로 알리기" },
    { step: "promise", key: "contract", when: "선정된 뒤", name: AFTER_WIN[pays] },
    { step: "cash", key: "cash", when: "돈이 들어오는 날", name: "회사 통장에서 들어온 금액 확인하기" },
  ];
  const start = POLICY_STEPS.indexOf(from);
  return all.flatMap(({ step, ...act }) => (POLICY_STEPS.indexOf(step) >= start ? [act] : []));
}
