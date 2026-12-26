// 서류 목록 시험이 함께 쓰는 꾸민 서류.
import type { DocStatus } from "../../../engine/required-docs";
import { trackDocs, type TrackedDoc } from "../../../serve/policy-deadline/docs-status";
import type { DocMark } from "../../../serve/policy-deadline/types";

export const doc = (docKey: string, label: string, state: DocStatus["state"] = "need", when = ""): DocStatus => ({ docKey, label, state, when, note: "" });

export const tracked = (items: readonly DocStatus[], marks: Record<string, DocMark> = {}): TrackedDoc[] =>
  trackDocs({ items, marks: new Map(Object.entries(marks)), from: "announcement" });
