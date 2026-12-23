// 공고 요약 화면의 순수 셈 — 자료 묶기·복사 글·출처 안내·열어도 되는 주소(NO.1061).
import type { DocStatus } from "../../engine/required-docs";
import type { BriefDocsFrom, BriefFilesState } from "../../serve/policy-deadline/brief-types";

/** 새 창으로 여는 바깥 주소(원문·접수 사이트) — http(s) 가 아니면 "". */
export const webHref = (url: string): string => (/^https?:\/\//i.test(url) ? url : "");

/** 첨부·업체 파일 — 바깥 주소나 이 앱 안의 길(「/api/…」). 「//」로 시작하는 주소는 남의 집이라 뺀다. */
export const fileHref = (url: string): string => (/^\/(?![/\\\s])/.test(url) ? url : webHref(url));

export const DOCS_FROM_NOTE: Record<BriefDocsFrom, string> = {
  announcement: "",
  gov24: "정부24에 적힌 구비서류입니다",
  sibling: "같은 사업의 다른 공고에 적힌 서류입니다",
  "none-needed": "따로 낼 서류가 없다고 적혀 있습니다(정부24 표기)",
  basic: "공고에 서류 목록이 없어 보통 필요한 기본 서류를 보여 드립니다. 신청 전에 원문을 확인해 주세요",
};

export const FILES_NOTE: Record<Exclude<BriefFilesState, "ok">, string> = {
  "no-bizno": "사업자번호가 없어 가진 자료를 찾지 못했습니다",
  off: "이 화면에서는 가진 자료를 확인할 수 없습니다",
};

export interface DocGroup<T extends DocStatus = DocStatus> {
  head: string;
  tone: "default" | "red" | "yellow" | "green";
  items: T[];
}

/** 업체 자료 묶음 — 빈 묶음은 뺀다. 가진 자료를 볼 수 없으면(files) 고객 서류는 가졌다·없다를 가르지 않는다. */
export function docGroups<T extends DocStatus>(items: readonly T[], files: BriefFilesState): DocGroup<T>[] {
  const of = (test: (item: T) => boolean) => items.filter(test);
  const customer: DocGroup<T>[] =
    files === "ok"
      ? [
          { head: "고객에게 받을 자료", tone: "red", items: of((i) => i.state === "need" && !i.when) },
          { head: "해당하면 받기", tone: "default", items: of((i) => i.state === "need" && !!i.when) },
          { head: "다시 받아야 할 수 있는 자료", tone: "yellow", items: of((i) => i.state === "check") },
          { head: "가지고 있는 자료", tone: "green", items: of((i) => i.state === "have") },
        ]
      : [{ head: "필요한 자료", tone: "default", items: of((i) => i.state === "need" || i.state === "check" || i.state === "have") }];
  const rest: DocGroup<T>[] = [
    { head: "우리가 작성", tone: "default", items: of((i) => i.state === "write") },
    { head: "공고에서 직접 확인할 안내", tone: "default", items: of((i) => i.state === "notice") },
  ];
  return [...customer, ...rest].filter((group) => group.items.length > 0);
}

/** 「받을 자료 목록 복사」 글 — 첫 줄은 업체·공고 이름, 조건이 붙은 서류는 조건을 함께 적어 뒤에 둔다. 받을 것이 없으면 "". */
export function requestText(companyName: string, policyTitle: string, items: readonly DocStatus[]): string {
  const need = items.filter((i) => i.state === "need");
  const lines = [...need.filter((i) => !i.when), ...need.filter((i) => i.when)].map((i) => `- ${i.label}${i.when ? ` (${i.when})` : ""}`);
  return lines.length ? [`${companyName} · ${policyTitle}`, ...lines].join("\n") : "";
}

/** 대략 여섯 줄을 넘는 글인가 — 한 줄을 40자로 본다. */
export const isLongText = (text: string): boolean =>
  text.split("\n").reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 40)), 0) > 6;
