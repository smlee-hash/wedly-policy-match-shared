/** 작업판이 보낸 본문을 읽는다(NO.1092). 두 앱의 통로가 함께 쓴다. 모양이 틀리면 400 이고, 지금 상태에 맞는지는 `steps/` 가 본다. */
import { isFailureCategory, type FailureChannel } from "../../customer-outcome/failure";
import { isValidDate, OUTCOME_KINDS } from "../../customer-outcome/judgment";
import { dismissReasonOf } from "../policy-deadline/types";
import { badInput, type JourneyAction, type JourneySaveRequest } from "./action-types";
import { BLOCKER_KINDS, READING_KINDS, STUCK_REASONS } from "./codes";

type Body = Record<string, unknown>;

const TEXT_LIMIT = 500;
const RECEIPT_NO_LIMIT = 100;
const MAX_FILES = 20;
const ID_LIMIT = 200;
/** 정책 열쇠는 공고 이름으로 만들어 다른 번호보다 길다. */
const BUCKET_KEY_LIMIT = 300;
/** 다시 볼 때는 오전(9시)이나 오후(1시)로만 고른다. 날짜만 오면 오전이다. */
const FOLLOW_UP = /^(\d{4}-\d{2}-\d{2})(?:T(09|13):00:00\+09:00)?$/;
const CHANNELS: readonly FailureChannel[] = ["phone", "text", "paper"];

const isBody = (value: unknown): value is Body => typeof value === "object" && value !== null && !Array.isArray(value);
const isBlank = (value: unknown): boolean => value === undefined || value === null || value === "";

function text(body: Body, key: string, label: string, limit = TEXT_LIMIT): string {
  const value = body[key];
  if (isBlank(value)) return "";
  if (typeof value !== "string") throw badInput(`${label} 형식이 올바르지 않습니다.`);
  const trimmed = value.trim();
  if (trimmed.length > limit) throw badInput(`${label}은(는) ${limit}자까지 적을 수 있습니다.`);
  return trimmed;
}

function id(body: Body, key: string, limit = ID_LIMIT): string {
  const value = body[key];
  if (typeof value !== "string" || value === "" || value.length > limit) throw badInput("요청 형식이 올바르지 않습니다.");
  return value;
}

function pick<Value extends string>(values: readonly Value[], value: unknown, message: string): Value {
  const found = values.find((one) => one === value);
  if (found === undefined) throw badInput(message);
  return found;
}

function date(body: Body, key: string): string | null {
  const value = body[key];
  if (isBlank(value)) return null;
  if (typeof value !== "string" || !isValidDate(value)) throw badInput("날짜 형식이 올바르지 않습니다.");
  return value;
}

function followUpAt(body: Body): Date | null {
  const value = body.followUpAt;
  if (isBlank(value)) return null;
  const found = typeof value === "string" ? FOLLOW_UP.exec(value) : null;
  if (!found || !isValidDate(found[1])) throw badInput("다시 볼 날짜 형식이 올바르지 않습니다.");
  return new Date(`${found[1]}T${found[2] ?? "09"}:00:00+09:00`);
}

function versionOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw badInput("요청 형식이 올바르지 않습니다.");
  return value;
}

function uploadIds(body: Body): string[] {
  const value = body.uploadIds;
  if (isBlank(value)) return [];
  if (!Array.isArray(value) || value.length > MAX_FILES || !value.every((one) => typeof one === "string" && one !== "")) {
    throw badInput(`파일은 ${MAX_FILES}개까지 붙일 수 있습니다.`);
  }
  return [...new Set<string>(value)];
}

/** 포기는 분류를 고르지 않아 기관이 한 말과 알려 준 방법만 읽는다. */
function failureReason(value: unknown, gaveUp: boolean): Extract<JourneyAction, { action: "result" }>["reason"] {
  if (isBlank(value)) return null;
  if (!isBody(value)) throw badInput("탈락한 이유를 골라 주세요.");
  const category = gaveUp ? "gaveup" : value.category;
  if (typeof category !== "string" || !isFailureCategory(category) || (!gaveUp && category === "gaveup")) throw badInput("탈락한 이유를 골라 주세요.");
  const channel = isBlank(value.channel) ? null : pick(CHANNELS, value.channel, "알려 준 방법을 골라 주세요.");
  return { category, said: text(value, "said", "기관이 한 말", 2000), channel };
}

function amount(value: unknown): string | null {
  if (isBlank(value)) return null;
  if (typeof value !== "string" && typeof value !== "number") throw badInput("금액 형식이 올바르지 않습니다.");
  return String(value);
}

function actionOf(body: Body): JourneyAction {
  switch (body.action) {
    case "guide":
      return { action: "guide", memo: text(body, "memo", "메모") };
    case "decide": {
      const decision = pick(["go", "hold", "exclude"], body.decision, "고객 답을 골라 주세요.");
      const dismissReason = decision === "exclude" ? dismissReasonOf(body.dismissReason) : null;
      if (decision === "exclude" && dismissReason === null) throw badInput("신청하지 않는 이유를 골라 주세요.");
      return { action: "decide", decision, dismissReason, followUpAt: decision === "hold" ? followUpAt(body) : null, memo: text(body, "memo", "메모") };
    }
    case "reopen":
      return { action: "reopen" };
    case "later": {
      const kind = pick(["delay", "stuck", "missed"], body.kind, "미루는 까닭을 골라 주세요.");
      const why = kind === "stuck" ? pick(STUCK_REASONS, body.why, "무엇에 막혔는지 골라 주세요.") : null;
      const at = followUpAt(body);
      if (kind === "delay" && at === null) throw badInput("다시 볼 날짜를 골라 주세요.");
      return { action: "later", kind, followUpAt: at, why, memo: text(body, "memo", "메모") };
    }
    case "apply": {
      const uploadId = isBlank(body.uploadId) ? null : id(body, "uploadId");
      const receiptNo = text(body, "receiptNo", "접수 번호", RECEIPT_NO_LIMIT);
      if (uploadId === null && receiptNo === "") throw badInput("접수증 파일이나 접수 번호를 넣어야 신청으로 바뀝니다.");
      const kind = isBlank(body.kind) ? null : pick(OUTCOME_KINDS, body.kind, "정책 종류를 골라 주세요.");
      return { action: "apply", uploadId, receiptNo, appliedOn: date(body, "appliedOn"), kind };
    }
    case "result": {
      const result = pick(["approved", "rejected", "dropped"], body.result, "결과를 골라 주세요.");
      const reason = result === "approved" ? null : failureReason(body.reason, result === "dropped");
      if (result === "rejected" && reason === null) throw badInput("탈락한 이유를 골라 주세요.");
      const outcomeId = isBlank(body.outcomeId) ? undefined : id(body, "outcomeId");
      return {
        action: "result",
        result,
        on: date(body, "on"),
        amount: amount(body.amount),
        uploadIds: uploadIds(body),
        reason,
        note: text(body, "note", "메모"),
        ...(outcomeId !== undefined && { outcomeId }),
      };
    }
    case "link-outcome":
      return { action: "link-outcome", outcomeId: id(body, "outcomeId") };
    case "retry":
      return { action: "retry", reason: text(body, "reason", "달라진 점") };
    case "rewind":
      return { action: "rewind", to: pick(["found", "guided", "decided"], body.to, "되돌릴 단계를 골라 주세요.") };
    case "undo":
      return { action: "undo", eventId: id(body, "eventId") };
    case "review": {
      const kinds = body.blockerKinds ?? [];
      if (!Array.isArray(kinds)) throw badInput("막힌 점을 다시 골라 주세요.");
      const tip = text(body, "tip", "다음에 쓸 요령");
      if (tip === "") throw badInput("다음에 쓸 요령을 한 줄 적어 주세요.");
      return {
        action: "review",
        blockerKinds: [...new Set(kinds.map((kind) => pick(BLOCKER_KINDS, kind, "막힌 점을 다시 골라 주세요.")))],
        blockerNote: text(body, "blockerNote", "막힌 점"),
        solvedNote: text(body, "solvedNote", "푼 방법"),
        tip,
        reviewVersion: isBlank(body.reviewVersion) ? null : versionOf(body.reviewVersion),
      };
    }
    case "link":
    case "unlink":
      return { action: body.action, sourceKind: pick(READING_KINDS, body.sourceKind, "요청 형식이 올바르지 않습니다."), sourceId: id(body, "sourceId") };
    case "dismiss-suggestion":
      if (body.off !== undefined && typeof body.off !== "boolean") throw badInput("요청 형식이 올바르지 않습니다.");
      return { action: "dismiss-suggestion", key: id(body, "key"), off: body.off === true };
    default:
      throw badInput("요청 형식이 올바르지 않습니다.");
  }
}

export function readJourneyBody(body: unknown): JourneySaveRequest {
  if (!isBody(body)) throw badInput("요청 형식이 올바르지 않습니다.");
  return { customerKey: id(body, "customerKey"), bucketKey: id(body, "bucketKey", BUCKET_KEY_LIMIT), version: versionOf(body.version), action: actionOf(body) };
}
