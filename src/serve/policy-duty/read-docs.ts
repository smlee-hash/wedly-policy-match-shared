/** 신청하기로 한 정책의 남은 서류(NO.1092) — 「오늘 안내」의 서류 목록과 같은 셈이다. */
import { UNLISTED_DOC, type TrackedDoc } from "../policy-deadline/docs-status";
import { loadPolicyDocs, tracksDocs, wantsDocs } from "../policy-deadline/guide-docs";
import { kstDateKey } from "../policy-deadline/kst";
import type { ReadSource } from "../policy-deadline/types";
import { openPlaceOf } from "../policy-journey/rules";
import type { PolicyDocsFact } from "./facts";
import type { LoadContext, PartReader } from "./load-context";
import { isSigned } from "./owner-acts";
import type { NeedDoc } from "./today-types";

export type DocGuideOf = (docKey: string, label: string) => Partial<Omit<NeedDoc, "key" | "name" | "got">> | null | undefined;
/** 신청 결정 전이라도 「할 일로 만들기」로 올라온 정책 등 서류를 함께 읽을 정책 열쇠. */
export type ExtraDocKeys = (ctx: LoadContext) => Promise<ReadonlyMap<string, ReadonlySet<string>>> | ReadonlyMap<string, ReadonlySet<string>>;

/** 고객에게 부탁하는 서류인가. 우리가 쓰는 서류와 「공고 원문에서 확인」은 아니다. */
const fromCustomer = ({ docKey, state, counted }: TrackedDoc): boolean =>
  counted && docKey !== UNLISTED_DOC.docKey && (state === "have" || state === "check" || state === "need");

export function policyDocReader(read: ReadSource, docGuide?: DocGuideOf, extraKeys?: ExtraDocKeys): PartReader<"policyDocs"> {
  return async (ctx) => {
    const extra = extraKeys ? await extraKeys(ctx) : null;
    const wanted = ctx.companies.flatMap(({ key, row: { customerKey, companyName }, loaded }) => {
      const addedKeys = extra?.get(key);
      return loaded.company.matches
        .filter((match) => {
          if (openPlaceOf(match.stage) === "go") return wantsDocs(match, ctx.today);
          const stageAdded = Boolean((match.stage as { addedOn?: string | null } | null)?.addedOn);
          if (!stageAdded && !addedKeys?.has(match.bucket.bucketKey)) return false;
          return tracksDocs(match) && (match.bucket.applyEnd === null || kstDateKey(match.bucket.applyEnd) >= ctx.today);
        })
        .map(({ bucket }) => ({ key, target: { company: { customerKey, companyName }, bucket: loaded.buckets.get(bucket.bucketKey)! } }));
    });
    const docs = await loadPolicyDocs(wanted.map(({ target }) => target), read, ctx.now, ctx.isDayOff);
    const found = new Map(ctx.companies.map((company): [string, PolicyDocsFact[]] => [company.key, []]));
    wanted.forEach(({ key, target }, index) => {
      const { items, ready } = docs[index]!;
      const signs = items.filter(({ counted, state, done, label }) => counted && state === "write" && !done && isSigned(label)).map(({ label }) => label);
      const unneeded = items.filter((doc) => fromCustomer(doc) && doc.mark === "skip" && doc.state !== "have").map(({ docKey }) => docKey);
      found.get(key)!.push({
        bucketKey: target.bucket.bucketKey,
        left: ready.left,
        docs: items.filter(fromCustomer).map(({ docKey, label, done }) => ({
          key: docKey,
          name: label,
          got: done,
          ...(docGuide?.(docKey, label) ?? {}),
        })),
        ...(unneeded.length > 0 && { unneeded }),
        ...(signs.length > 0 && { signs }),
      });
    });
    return found;
  };
}
