/** 「신청함」의 근거: 접수증 파일이나 접수 번호(NO.1092). 단계 줄의 `appliedRef` 를 읽는 곳은 이 파일뿐이다. */
import { createHash } from "node:crypto";
import type { OutcomeFile } from "../../customer-outcome/types";
import { isDismissed } from "./dismissed-keys";

/** 근거를 찾는 데 쓰는 신청 줄(`ConsultingFunding`)의 칸. */
export interface ProofFunding {
  id: string;
  outcomeId: string | null;
  receiptNo: string;
}

const FUNDING = "funding:";

/** 저장된 JSON 이라 목록이 아닐 수 있다. 차례는 올린 차례다. */
export const filesOf = (outcome: { files: unknown }): OutcomeFile[] => (Array.isArray(outcome.files) ? outcome.files : []);

/** 화면에 보일 근거 — 접수 번호나 파일 이름. 가리키는 것이 없으면 null. */
export function proofOf(appliedRef: string, outcomes: readonly { files: unknown }[], fundings: readonly ProofFunding[]): string | null {
  if (appliedRef.startsWith(FUNDING)) {
    const id = appliedRef.slice(FUNDING.length);
    return fundings.find((one) => one.id === id)?.receiptNo.trim() || null;
  }
  return outcomes.flatMap(filesOf).find((file) => file.id === appliedRef)?.name ?? null;
}

/** 「신청」 성과 줄에서 `appliedRef` 에 적을 값. 근거가 없으면 null. */
export function pickProof(outcome: { files: unknown }, funding: ProofFunding | null | undefined): string | null {
  const [first] = filesOf(outcome);
  if (first) return first.id;
  return funding?.receiptNo.trim() ? `${FUNDING}${funding.id}` : null;
}

/** 적어 둔 근거가 없나. */
export const lacksProof = (appliedRef: string): boolean => appliedRef === "";

/** 적어 둔 근거가 이 파일 가운데 하나면 그 파일. */
export const proofFile = (appliedRef: string, files: readonly OutcomeFile[]): OutcomeFile | undefined => files.find((file) => file.id === appliedRef);

/**
 * 접수증보다 나중에 올린 파일 가운데 가장 새것 — 선정 통보서일 수 있다. 접수증 파일이 없으면 성과 줄을 만든 때보다 나중이다.
 * 열쇠는 파일 묶음이라, 파일이 새로 붙으면 닫았던 물음도 다시 묻는다.
 */
export function newFileOf(
  row: { appliedRef: string; suggestDismissed: string },
  outcome: { files: unknown; createdAt: Date },
  uploadedAt: ReadonlyMap<string, Date>,
): { key: string; id: string; name: string; at: Date } | null {
  const files = filesOf(outcome);
  const receipt = proofFile(row.appliedRef, files);
  const since = (receipt && uploadedAt.get(receipt.id)) ?? outcome.createdAt;
  const [latest] = files
    .flatMap(({ id, name }) => {
      const at = uploadedAt.get(id);
      return at && at > since ? [{ id, name, at }] : [];
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  if (!latest) return null;
  // 정산 관문(`outcomeFilesHash`)과 같은 셈이다.
  const key = `files:${createHash("sha1").update([...new Set(files.map((file) => file.id))].sort().join("|")).digest("hex")}`;
  return isDismissed(row.suggestDismissed, key) ? null : { key, ...latest };
}

/** 적어 둔 근거를 다시 찾아야 하나. 성과 줄 밖에서 올린 파일은 그대로 근거다. */
export function isProofGone(appliedRef: string, outcomes: readonly { files: unknown; deletedAt: Date | null }[], fundings: readonly ProofFunding[]): boolean {
  if (appliedRef === "") return true;
  const live = outcomes.filter((one) => one.deletedAt === null);
  if (proofOf(appliedRef, live, fundings) !== null) return false;
  return appliedRef.startsWith(FUNDING) || proofOf(appliedRef, outcomes, fundings) !== null;
}
