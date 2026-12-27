/** 확인 띠에서 닫은 물음. 단계 줄의 `suggestDismissed` 에 열쇠를 빈칸으로 이어 적는다. */

const KEPT = 20;

/** 「이 신청 기록이 이 정책의 것인가요?」 물음의 열쇠. */
export const linkKeyOf = (outcomeId: string): string => `outcome:${outcomeId}`;

const keysIn = (value: string): string[] => value.split(" ").filter(Boolean);

export const isDismissed = (value: string, key: string): boolean => keysIn(value).includes(key);

export const withoutDismissed = (value: string, key: string): string =>
  keysIn(value)
    .filter((one) => one !== key)
    .join(" ");

/** 오래된 것부터 버려 줄이 끝없이 길어지지 않게 한다. */
export const withDismissed = (value: string, key: string): string =>
  [...keysIn(withoutDismissed(value, key)), key].slice(-KEPT).join(" ");
