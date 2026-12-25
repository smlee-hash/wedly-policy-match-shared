/** 할 일 열쇠 — 네 마디를 `|` 로 잇는다. 고객 열쇠에 무엇이 들어 있어도 마디가 섞이지 않게 바꿔 넣는다. */
export const joinKey = (...parts: (string | number)[]): string =>
  parts.map((part) => String(part).replaceAll("%", "%25").replaceAll("|", "%7C")).join("|");

export const dutyId = (duty: { customerKey: string; kind: string; target: string; attempt: number }): string =>
  joinKey(duty.customerKey, duty.kind, duty.target, duty.attempt);

export const customerKeyOfDuty = (id: string): string => id.split("|")[0]!.replaceAll("%7C", "|").replaceAll("%25", "%");
