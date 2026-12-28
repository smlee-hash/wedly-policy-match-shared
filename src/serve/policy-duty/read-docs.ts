/** 신청하기로 한 정책의 남은 서류(NO.1092) — 「오늘 안내」의 서류 목록과 같은 셈이다. */
import { UNLISTED_DOC, type TrackedDoc } from "../policy-deadline/docs-status";
import { loadPolicyDocs, wantsDocs } from "../policy-deadline/guide-docs";
import type { ReadSource } from "../policy-deadline/types";
import { openPlaceOf } from "../policy-journey/rules";
import type { PolicyDocsFact } from "./facts";
import type { PartReader } from "./load-context";
import type { NeedDoc } from "./today-types";

export type DocGuideOf = (docKey: string, label: string) => Partial<Omit<NeedDoc, "key" | "name" | "got">> | null | undefined;

/** 고객에게 부탁하는 서류인가. 우리가 쓰는 서류와 「공고 원문에서 확인」은 아니다. */
const fromCustomer = ({ docKey, state, counted }: TrackedDoc): boolean =>
  counted && docKey !== UNLISTED_DOC.docKey && (state === "have" || state === "check" || state === "need");

export function policyDocReader(read: ReadSource, docGuide?: DocGuideOf): PartReader<"policyDocs"> {
  return async (ctx) => {
    const wanted = ctx.companies.flatMap(({ key, row: { customerKey, companyName }, loaded }) =>
      loaded.company.matches
        .filter((match) => openPlaceOf(match.stage) === "go" && wantsDocs(match, ctx.today))
        .map(({ bucket }) => ({ key, target: { company: { customerKey, companyName }, bucket: loaded.buckets.get(bucket.bucketKey)! } })),
    );
    const docs = await loadPolicyDocs(wanted.map(({ target }) => target), read, ctx.now, ctx.isDayOff);
    const found = new Map(ctx.companies.map((company): [string, PolicyDocsFact[]] => [company.key, []]));
    wanted.forEach(({ key, target }, index) => {
      const { items, ready } = docs[index]!;
      found.get(key)!.push({
        bucketKey: target.bucket.bucketKey,
        left: ready.left,
        docs: items.filter(fromCustomer).map(({ docKey, label, done }) => ({
          key: docKey,
          name: label,
          got: done,
          ...(docGuide?.(docKey, label) ?? {}),
        })),
      });
    });
    return found;
  };
}
