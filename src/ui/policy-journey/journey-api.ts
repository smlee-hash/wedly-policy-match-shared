// 신청 · 결과 · 돌아보기 · 기록이 부르는 통로. 고객사 한 곳의 정책 줄은 통합 화면의 `readJourney` 로 읽는다.
import type { FailureCategory } from "../../customer-outcome/failure";
import type { OutcomeKind } from "../../customer-outcome/judgment";
import type { BlockerKind, ReadingKind } from "../../serve/policy-journey/codes";
import type { JourneyHistory } from "../../serve/policy-journey/history";
import type { WorkCase } from "../../serve/policy-work/types";
import { type JourneySaved, WorkRequestError } from "../policy-work/work-api";
import { COPY } from "./copy";

/** 조각이 보내는 저장. 서버가 읽는 이름(`action-body.ts`)과 같다. */
export type SlotAction =
  | { action: "apply"; uploadId: string | null; receiptNo: string; appliedOn: string; kind: OutcomeKind | null }
  | { action: "decide"; decision: "exclude"; dismissReason: string; memo?: string }
  | { action: "result"; result: "approved"; on: string; amount: string | null; uploadIds: string[] }
  | { action: "result"; result: "rejected"; on: string; reason: { category: FailureCategory; said: string }; uploadIds: string[] }
  | { action: "result"; result: "dropped"; on: string; reason: { said: string } | null; uploadIds: string[] }
  | { action: "review"; blockerKinds: BlockerKind[]; blockerNote: string; solvedNote: string; tip: string; reviewVersion: number | null }
  | { action: "retry"; reason: string }
  | { action: "reopen" }
  | { action: "link-outcome"; outcomeId: string }
  | { action: "dismiss-suggestion"; key: string; off?: true }
  | { action: "link" | "unlink"; sourceKind: ReadingKind; sourceId: string }
  | { action: "undo"; eventId: string };

type Answer<T> = { success: true; data: T } | { success: false; error?: string | { message?: string } };

async function call<T>(url: string, init: RequestInit, fallback: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new WorkRequestError(0, fallback);
  }
  const body = (await response.json().catch(() => null)) as Answer<T> | null;
  if (response.ok && body?.success) return body.data;
  // 파일 올리기는 까닭을 글로, 나머지는 `{ code, message }` 로 준다.
  const why = body && !body.success ? body.error : undefined;
  throw new WorkRequestError(response.status, (typeof why === "string" ? why : why?.message) || fallback);
}

export function saveSlot(url: string, item: Pick<WorkCase, "customerKey" | "bucketKey" | "version">, action: SlotAction): Promise<JourneySaved> {
  const { customerKey, bucketKey, version } = item;
  return call(
    url,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerKey, bucketKey, version, ...action }) },
    COPY.saveFailed,
  );
}

/** 이 건의 기록. */
export function readHistory(url: string, item: Pick<WorkCase, "customerKey" | "bucketKey">, signal?: AbortSignal): Promise<JourneyHistory> {
  return call(`${url}?${new URLSearchParams({ customer: item.customerKey, bucket: item.bucketKey, history: "1" })}`, { signal }, COPY.logFailed);
}

/** 고른 파일. 저장할 때 올리고, 올린 뒤에는 번호가 생겨 다시 올리지 않는다. */
export interface PickedFile {
  name: string;
  id: string | null;
  file: File | null;
}

const MAX_BYTES = 100 * 1024 * 1024;

/** 올리기 전에 알 수 있는 잘못. 없으면 빈 글. */
export const fileProblem = (file: Pick<File, "size">): string =>
  file.size === 0 ? "빈 파일입니다. 다른 파일을 골라 주세요." : file.size > MAX_BYTES ? "100MB가 넘는 파일은 올릴 수 없습니다." : "";

export async function uploadPicked(url: string, picked: PickedFile): Promise<PickedFile & { id: string }> {
  if (picked.id !== null) return { ...picked, id: picked.id };
  if (picked.file === null) throw new WorkRequestError(0, COPY.uploadFailed);
  const form = new FormData();
  form.append("file", picked.file);
  const saved = await call<{ id: string }>(url, { method: "POST", body: form }, COPY.uploadFailed);
  return { ...picked, id: saved.id };
}

/** 파일을 올린 뒤 그 번호로 본문을 만든다. 받은 번호를 적던 글에도 남겨 「다시 저장」이 같은 파일을 또 올리지 않는다. */
export function withUpload<Draft extends { file: PickedFile | null }>(
  url: string,
  picked: PickedFile,
  keep: (next: (now: Draft) => Draft) => void,
  body: (id: string) => SlotAction,
): () => Promise<SlotAction> {
  let file = picked;
  return async () => {
    const before = file;
    const uploaded = await uploadPicked(url, before);
    file = uploaded;
    keep((now) => (now.file === before ? { ...now, file: uploaded } : now));
    return body(uploaded.id);
  };
}

export const fileUrl = (upload: string, id: string): string => `${upload}/${encodeURIComponent(id)}`;
