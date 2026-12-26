// 할 일 한 줄에서 자리표시 값을 만든다. 값이 없는 자리표시는 아예 주지 않는다.
import { isValidDate } from "../../../customer-outcome/judgment";
import { dutyHelpOf } from "../../policy-case/duty-help";
import type { DutyLine } from "../types";
import { docSourceOf } from "./doc-source";
import { AGAIN_KINDS } from "./types";

export type SlotName =
  | "상호"
  | "담당자"
  | "지원금 이름"
  | "신청 마감일"
  | "받을 서류"
  | "서류 받는 곳"
  | "약속한 날"
  | "약속한 시각"
  | "약속한 일"
  | "지난 연락일"
  | "신청한 날"
  | "선정된 날"
  | "보증서 받은 날"
  | "입금된 날"
  | "청구한 날"
  | "성공보수 금액"
  | "입금된 금액"
  | "성공보수 비율";

export const SCRIPT_SLOTS: Record<SlotName, { mean: string; callOnly?: true }> = {
  상호: { mean: "고객 회사 이름" },
  담당자: { mean: "연락하는 우리 담당자 이름" },
  "지원금 이름": { mean: "안내하는 지원사업 이름" },
  "신청 마감일": { mean: "지원사업 접수 마감일" },
  "받을 서류": { mean: "고객에게 아직 받지 못한 서류 목록" },
  "서류 받는 곳": { mean: "아직 받지 못한 서류를 떼는 곳. 「□에서 받으실 수 있습니다」로 쓴다" },
  "약속한 날": { mean: "고객과 약속을 나눈 날" },
  "약속한 시각": { mean: "다시 연락하기로 한 시각" },
  "약속한 일": { mean: "직원이 적어 둔 약속 내용", callOnly: true },
  "지난 연락일": { mean: "지난번에 연락하거나 부탁한 날" },
  "신청한 날": { mean: "지원사업을 신청한 날" },
  "선정된 날": { mean: "지원사업에 선정된 날" },
  "보증서 받은 날": { mean: "보증서를 받은 날(돈이 들어온 날이 아니다)" },
  "입금된 날": { mean: "지원금이 통장에 들어온 날" },
  "청구한 날": { mean: "성공보수를 청구한 날" },
  "성공보수 금액": { mean: "성공보수 청구 금액" },
  "입금된 금액": { mean: "고객 통장에 들어온 자금의 금액" },
  "성공보수 비율": { mean: "계약한 성공보수 비율. 청구하는 일에서는 입금된 금액에 곱하면 청구 금액과 같다" },
};

/** call = 전화 말에 넣을 값, text = 글에 넣을 값(받을 서류만 서로 다르다). */
export type SlotValues = ReadonlyMap<SlotName, { call: string; text: string }>;

export type ScriptLine = Pick<
  DutyLine,
  "id" | "kind" | "reason" | "customerKey" | "companyName" | "ownerName" | "bucketKey" | "policyTitle" | "ref" | "facts" | "applyEnd" | "asks"
>;

const WEEKDAYS = "일월화수목금토";
// 줄에 적힌 서류만 부탁하는 일. 신청 일의 도움말에 있는 「접수 화면」은 신청한 뒤의 것이라 넣지 않는다.
const ASK_KINDS = ["basics", "docs", "apply"];
// 줄에 적힌 서류가 없어도 도움말의 문서를 받아야 끝나는 일.
const PAPER_KINDS = ["proof", "contract", "received"];
const FEE_KINDS = ["paid", "invoice"];
const SPOKEN_DOCS = 3;
const WRITTEN_DOCS = 10;
const PLACES_LIMIT = 100;
const LONG_NUMBER = /\p{Nd}(?:[-. ]?\p{Nd}){6}/u;

/** 값 속의 중괄호는 지운다 — 고객 자료가 자리표시처럼 풀리면 안 된다. */
export const cleanValue = (value: unknown): string =>
  typeof value === "string"
    ? value
        .replace(/[{}]/g, "")
        .replace(/[\s\u0085]+/g, " ")
        .trim()
    : "";

export function dayText(value: unknown): string | null {
  if (typeof value !== "string" || !isValidDate(value)) return null;
  const at = new Date(`${value}T00:00:00.000Z`);
  return `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일(${WEEKDAYS[at.getUTCDay()]})`;
}

function policyName(title: Parameters<typeof cleanValue>[0], unnamed = "안내드린 지원사업"): string {
  const name = cleanValue(title);
  return name && name.length <= 60 ? name : unnamed;
}

function wantedDocs({ kind, reason, asks }: ScriptLine): string[] {
  const isPaper = PAPER_KINDS.includes(kind);
  // 마감이 지난 신청은 마쳤는지만 묻는다. 신청에 쓰는 서류를 새로 부탁하지 않는다.
  if (reason === "apply_closed" || (!isPaper && !ASK_KINDS.includes(kind))) return [];
  const materials = isPaper ? (dutyHelpOf(kind, reason)?.materials ?? []) : [];
  const names =
    asks.length > 0
      ? asks.filter((ask) => !ask.got).map((ask) => cleanValue(ask.doc) || cleanValue(ask.label))
      : materials.map((material) => cleanValue(material.doc));
  return [...new Set(names.filter(Boolean))];
}

function docsSpoken(names: readonly string[]): string {
  const head = names.slice(0, SPOKEN_DOCS).join(", ");
  return names.length > SPOKEN_DOCS ? `${head} 외 ${names.length - SPOKEN_DOCS}가지` : head;
}

function docsWritten(names: readonly string[]): string {
  const lines = names.slice(0, WRITTEN_DOCS).map((name) => {
    const place = docSourceOf(name);
    return place ? `- ${name}\n  받는 곳: ${place}` : `- ${name}`;
  });
  if (names.length > WRITTEN_DOCS) lines.push(`- 그 밖에 ${names.length - WRITTEN_DOCS}가지`);
  return lines.join("\n");
}

/** 떼는 곳을 아는 서류만 곳별로 묶는다. 모르는 서류가 섞이면 어느 서류의 곳인지 함께 적는다. */
function placesOf(names: readonly string[]): string | null {
  const byPlace = new Map<string, string[]>();
  for (const name of names) {
    const place = docSourceOf(name);
    if (place) byPlace.set(place, [...(byPlace.get(place) ?? []), name]);
  }
  const [only] = byPlace.entries();
  const text =
    byPlace.size === 1 && only![1].length === names.length
      ? only![0]
      : [...byPlace].map(([place, docs]) => `${place}(${docs.join(", ")})`).join(", ");
  return text && text.length <= PLACES_LIMIT ? text : null;
}

/** 직원이 자유롭게 적은 글이라, 번호나 메일 주소가 섞였을 수 있으면 통째로 넣지 않는다. */
function safeWhat(value: unknown): string | null {
  const text = cleanValue(value);
  const probe = text.normalize("NFKC");
  return text.length > 80 || probe.includes("@") || LONG_NUMBER.test(probe) ? null : text;
}

function lastContactDay({ kind, reason, facts }: ScriptLine): string | null {
  const seen = [facts.missedOn, facts.calledOn, facts.answeredOn, facts.lastOn];
  const asked = AGAIN_KINDS.includes(kind) ? [facts.askedOn] : [];
  // 통화에서 읽은 서류는 처음 말이 나온 날보다 다시 부탁한 날이 더 가깝다.
  const order = reason === "call_docs" ? [...asked, ...seen] : [...seen, ...asked];
  return order.map(dayText).find((day) => day !== null) ?? null;
}

/** 부르는 쪽이 준 금액만 쓴다. 여기서 어림하지 않는다. */
function wonText(amount: number | null): string | null {
  if (amount === null || !Number.isInteger(amount) || amount <= 0 || amount >= 1_000_000_000_000) return null;
  return `${String(amount).replace(/\B(?=(\d{3})+$)/g, ",")}원`;
}

/** 청구 금액을 어떻게 셈했는지 보일 때 쓰는 값. 비율은 퍼센트 숫자다(10 = 10%). */
export interface FeeBasis {
  grant: number | null;
  rate: number | null;
}

/** 7.7 같은 비율도 어긋나지 않게 만분의 일 단위 정수로 센다. */
function scaledRate(rate: number | null): number | null {
  if (rate === null || !(rate > 0 && rate <= 100)) return null;
  const scaled = Math.round(rate * 10_000);
  return Math.abs(rate * 10_000 - scaled) > 1e-6 ? null : scaled;
}
const rateText = (scaled: number): string => `${scaled / 10_000}%`;

/** 입금된 금액 × 비율이 청구 금액과 원 단위까지 같을 때만 셈을 보인다. */
function basisText(feeAmount: number | null, basis: FeeBasis | null): { grant: string; rate: string } | null {
  const grant = wonText(basis?.grant ?? null);
  const scaled = scaledRate(basis?.rate ?? null);
  if (!wonText(feeAmount) || !grant || scaled === null) return null;
  const same = BigInt(basis!.grant!) * BigInt(scaled) === BigInt(feeAmount!) * BigInt(1_000_000);
  return same ? { grant, rate: rateText(scaled) } : null;
}

/** 정책과 이어지지 않은 성과의 이름. 다른 종류의 facts.policy 는 여러 정책 가운데 하나라 쓰지 않는다. */
const OUTCOME_KINDS = ["review", "contract", "received", "invoice"];
function policyOf({ kind, bucketKey, policyTitle, facts }: ScriptLine): string | null {
  if (bucketKey) return policyName(policyTitle);
  // 이름이 비어도 「신청하신 지원사업」처럼 무엇에 관한 연락인지는 말한다.
  return OUTCOME_KINDS.includes(kind) ? policyName(facts.policy, "지원사업") : null;
}

export function slotValuesOf(line: ScriptLine, feeAmount: number | null, basis: FeeBasis | null = null): SlotValues {
  const { facts, kind } = line;
  const values = new Map<SlotName, { call: string; text: string }>();
  const put = (name: SlotName, value: string | null): void => {
    if (value) values.set(name, { call: value, text: value });
  };

  put("상호", cleanValue(line.companyName) || "고객사");
  put("담당자", cleanValue(line.ownerName) || "담당자");
  put("지원금 이름", policyOf(line));
  put("신청 마감일", dayText(line.applyEnd) ?? dayText(facts.closesOn));
  const docs = wantedDocs(line);
  if (docs.length > 0) values.set("받을 서류", { call: docsSpoken(docs), text: docsWritten(docs) });
  put("서류 받는 곳", placesOf(docs));
  put("약속한 날", dayText(facts.madeOn));
  put("약속한 시각", cleanValue(facts.dueTime));
  put("약속한 일", safeWhat(facts.what));
  put("지난 연락일", lastContactDay(line));
  put("신청한 날", dayText(facts.appliedOn));
  put("선정된 날", dayText(facts.selectedOn));
  put("보증서 받은 날", dayText(facts.guaranteedOn));
  put("입금된 날", dayText(facts.receivedOn));
  if (kind === "paid") put("청구한 날", dayText(facts.claimedOn));
  if (FEE_KINDS.includes(kind)) put("성공보수 금액", wonText(feeAmount));
  const shown = kind === "invoice" ? basisText(feeAmount, basis) : null;
  put("입금된 금액", shown?.grant ?? null);
  const agreed = kind === "received" ? scaledRate(basis?.rate ?? null) : null;
  put("성공보수 비율", agreed === null ? (shown?.rate ?? null) : rateText(agreed));
  return values;
}
