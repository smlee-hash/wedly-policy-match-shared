// 공고 요약 화면의 순수 셈 — 자료 묶기·복사 글·열어도 되는 주소(NO.1061). 화면 글자는 guide-copy 에 있다.
import type { DocStatus } from "../../engine/required-docs";
import type { BriefFilesState } from "../../serve/policy-deadline/brief-types";
import { DOCS_COPY } from "./guide-copy";

export { DOCS_FROM_COPY as DOCS_FROM_NOTE, FILES_COPY as FILES_NOTE } from "./guide-copy";

/** 새 창으로 여는 바깥 주소(원문·접수 사이트) — http(s) 가 아니면 "". */
export const webHref = (url: string): string => (/^https?:\/\//i.test(url) ? url : "");

/** 첨부·업체 파일 — 바깥 주소나 이 앱 안의 길(「/api/…」). 「//」로 시작하는 주소는 남의 집이라 뺀다. */
export const fileHref = (url: string): string => (/^\/(?![/\\\s])/.test(url) ? url : webHref(url));

export interface DocGroup<T extends DocStatus = DocStatus> {
  head: string;
  tone: "default" | "red" | "yellow" | "green";
  items: T[];
}

/** 업체 자료 묶음 — 빈 묶음은 뺀다. 가진 자료를 볼 수 없으면(files) 고객 서류는 가졌다·없다를 가르지 않는다. */
export function docGroups<T extends DocStatus>(items: readonly T[], files: BriefFilesState): DocGroup<T>[] {
  const of = (test: (item: T) => boolean) => items.filter(test);
  const heads = DOCS_COPY.groups;
  const customer: DocGroup<T>[] =
    files === "ok"
      ? [
          { head: heads.need, tone: "red", items: of((i) => i.state === "need" && !i.when) },
          { head: heads.maybe, tone: "default", items: of((i) => i.state === "need" && !!i.when) },
          { head: heads.check, tone: "yellow", items: of((i) => i.state === "check") },
          { head: heads.have, tone: "green", items: of((i) => i.state === "have") },
        ]
      : [{ head: heads.needUnknown, tone: "default", items: of((i) => i.state === "need" || i.state === "check" || i.state === "have") }];
  const rest: DocGroup<T>[] = [
    { head: heads.write, tone: "default", items: of((i) => i.state === "write") },
    { head: heads.notice, tone: "default", items: of((i) => i.state === "notice") },
  ];
  return [...customer, ...rest].filter((group) => group.items.length > 0);
}

/** 받을 서류의 복사 줄 — 조건이 붙은 서류는 조건을 함께 적어 뒤에 둔다. */
export function requestLines(items: readonly DocStatus[]): string[] {
  const need = items.filter((i) => i.state === "need");
  return [...need.filter((i) => !i.when), ...need.filter((i) => i.when)].map((i) => DOCS_COPY.copyLine(i.label, i.when));
}

/** 「받을 자료 목록 복사」 글 — 첫 줄은 업체·공고 이름. 받을 것이 없으면 "". */
export function requestText(companyName: string, policyTitle: string, items: readonly DocStatus[]): string {
  const lines = requestLines(items);
  return lines.length ? [DOCS_COPY.copyHead(companyName, policyTitle), ...lines].join("\n") : "";
}

/** 대략 여섯 줄을 넘는 글인가 — 한 줄을 40자로 본다. */
export const isLongText = (text: string): boolean =>
  text.split("\n").reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 40)), 0) > 6;
