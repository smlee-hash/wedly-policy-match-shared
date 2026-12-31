/**
 * 공통 서류(NO.1092) — 어느 정책이든 함께 내는 서류라, 계약하고 일을 시작할 때 미리 받아 둔다.
 * 첨부함에 있거나 담당자가 「받음」으로 표시했으면 받은 것이다. 오래된 증명서는 신청할 정책의 서류에서 다시 받는다.
 */
import { basicDocs, matchCompanyDocs, type HeldFile } from "../../engine/required-docs";
import type { LoadContext, PartReader } from "./load-context";
import { biznosOf, type CommonMarksReader } from "./read-contact";
import type { DocGuideOf } from "./read-docs";
import { docSourceOf } from "./script/doc-source";
import type { NeedDoc } from "./today-types";

const COMMON = basicDocs("");
/** 표시를 저장할 수 있는 서류 종류. */
export const COMMON_DOC_KEYS: readonly string[] = COMMON.flatMap(({ keys }) => keys);

/** 볼 수 있는 고객의 첨부 — 사업자번호마다. */
export type HeldFilesReader = (ctx: LoadContext) => Promise<ReadonlyMap<string, HeldFile[]>>;

export function commonDocReader(files: HeldFilesReader, docGuide?: DocGuideOf, marks?: CommonMarksReader): PartReader<"commonDocs"> {
  return async (ctx) => {
    const [held, marked] = await Promise.all([files(ctx), marks?.(ctx)]);
    const day = ctx.today.replaceAll("-", "");
    return new Map(
      ctx.companies.map((company): [string, NeedDoc[]] => {
        const biznos = biznosOf(company);
        const { items } = matchCompanyDocs(COMMON, biznos.flatMap((bizno) => held.get(bizno) ?? []), { name: company.name, bizno: biznos[0] ?? "" }, day, { anyAgeStandIn: true });
        const done = marked?.get(company.key);
        return [
          company.key,
          items.map(({ docKey, label, file }) => ({
            key: docKey,
            name: label,
            got: file !== undefined || done?.has(docKey) === true,
            source: docSourceOf(label),
            how: [],
            look: [],
            tell: null,
            why: null,
            workdays: null,
            ...docGuide?.(docKey, label),
          })),
        ];
      }),
    );
  };
}
