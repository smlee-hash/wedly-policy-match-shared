// 목록에서 받은 정책 값과 길잡이를 열 때 따로 읽은 값을 한 장으로 합친다.
import { POLICY_STEPS, type PolicyAt } from "../../../serve/policy-duty/today-types";
import type { GuidePathRead } from "./guide-read";
import type { GuideLack, GuidePath, GuidePolicy } from "./guide-types";
import { readAll } from "./verdict";

/** 심사 결과가 나오는 날. 길잡이로 읽은 날이 먼저이고, 단계 그림과 부탁 말이 같은 날을 말한다. */
const resultDay = (at: PolicyAt, read: GuidePathRead) => read.facts.resultDay ?? at.resultOn;

/** 아직 손대지 않은 정책은 목록이 조건과 서류를 모른다. 길잡이로 읽은 것으로 채운다. 목록이 아는 건과 이미 신청한 건은 그대로다. */
export function filledAt(at: PolicyAt, read: GuidePathRead): PolicyAt {
  if (at.conds !== null || at.papers !== null || at.answers.length || at.docs.length || POLICY_STEPS.indexOf(at.step) >= 4) return at;
  return { ...at, conds: read.rules.length, papers: read.docs.length, answers: read.answers, docs: read.docs, allRead: read.allRead ?? at.allRead };
}

/** 모자란 것의 차례와 수는 목록 값 그대로 둔다. 그래야 정책 줄과 길잡이가 같은 수를 보인다. */
export function guidePathOf(policy: GuidePolicy, at: PolicyAt, read: GuidePathRead): GuidePath {
  const lacks = policy.lacks.map((lack): GuideLack => {
    if (lack.kind === "ask") {
      const found = read.answers.find((answer) => answer.key === lack.id);
      if (!found) return lack;
      const { q, more, good, bad } = lack.ask;
      return { ...lack, why: found.why ?? lack.why, ask: { q: found.ask || q, more: found.more ?? more, good: found.good ?? good, bad: found.bad ?? bad } };
    }
    const doc = read.docs.find((d) => d.key === lack.id);
    if (!doc) return lack;
    const paper = {
      from: doc.source ?? lack.paper?.from ?? null,
      how: doc.how.length ? doc.how : (lack.paper?.how ?? []),
      look: doc.look.length ? doc.look : (lack.paper?.look ?? []),
    };
    return { ...lack, why: doc.why ?? lack.why, paper };
  });
  return {
    policy: { ...policy, lacks },
    sources: read.sources,
    rules: read.rules,
    facts: {
      ...read.facts,
      resultDay: resultDay(at, read),
      customerName: policy.customerName,
      close: policy.close,
      group: at.pays === "grant" ? "spend" : at.pays,
      papers: read.docs.map((d) => d.name),
      allRead: readAll(policy),
      // 목록에 없어 기본 날수로 센 값은 적지 않는다.
      docsWorkdays: at.prep && !at.prep.guessed ? at.prep.docsWorkdays : null,
    },
  };
}

/** 부탁 말을 만들 재료. 차례와 받음 표시는 목록 값이고, 묻는 말 · 받는 곳 · 받는 법은 길잡이로 읽은 것이다. */
export function wordsPolicy(at: PolicyAt, read: GuidePathRead): PolicyAt {
  return {
    ...at,
    resultOn: resultDay(at, read),
    // 읽은 것에 없는 것은 뺀다 — 어디서 · 어떻게가 빠진 부탁이 되지 않게.
    answers: at.answers.flatMap((listed) => {
      const found = read.answers.find((answer) => answer.key === listed.key);
      return found ? [{ ...listed, ask: found.ask || listed.ask, more: found.more ?? listed.more }] : [];
    }),
    docs: at.docs.flatMap((listed) => {
      const found = read.docs.find((doc) => doc.key === listed.key);
      return found ? [{ ...listed, source: found.source, how: found.how, tell: found.tell }] : [];
    }),
  };
}
