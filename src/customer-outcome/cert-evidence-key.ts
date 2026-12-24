/** 기업인증 근거 키 — 화면 묶음에 공용 꾸러미가 따라 들어가지 않게 따로 둔다. */
import type { CertEvidence } from "./types";

/**
 * 근거 한 건을 알아보는 키 — 같은 출처·날짜·글이면 같은 근거다.
 * 기업인증 탭 근거는 글에 차수 순번이 들어 있어 앞 차수를 지우면 글이 바뀐다 — 계약서 작성일로만 알아본다(NO.838 리뷰 2회차).
 */
export function certEvidenceKey(e: Pick<CertEvidence, "source" | "date" | "text">): string {
  if (e.source === "cert-tab") return `cert-tab|${e.date ?? ""}`;
  return `${e.source}|${e.date ?? ""}|${e.text}`;
}
