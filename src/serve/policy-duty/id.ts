/** 할 일 열쇠 — 네 마디를 `|` 로 잇는다. 고객 열쇠에 무엇이 들어 있어도 마디가 섞이지 않게 바꿔 넣는다. */
export const joinKey = (...parts: (string | number)[]): string =>
  parts.map((part) => String(part).replaceAll("%", "%25").replaceAll("|", "%7C")).join("|");

export const dutyId = (duty: { customerKey: string; kind: string; target: string; attempt: number }): string =>
  joinKey(duty.customerKey, duty.kind, duty.target, duty.attempt);

export const customerKeyOfDuty = (id: string): string => id.split("|")[0]!.replaceAll("%7C", "|").replaceAll("%25", "%");

const ID_MAX = 1000;
/** 고객 · 종류 · 대상 · 몇 번째. 주인 모르는 통화는 고객 마디가 비어 있다. */
const ID_SHAPE = /^[^|]*\|[a-z_]+\|[^|]*\|[1-9]\d*$/;

export const isDutyId = (value: unknown): value is string => typeof value === "string" && value.length <= ID_MAX && ID_SHAPE.test(value);
