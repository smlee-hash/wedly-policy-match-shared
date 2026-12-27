// 저장 통로와 화면이 함께 고르는 값. 화면이 값으로 가져오므로 다른 파일을 끌고 오지 않는다.

/** 통화 · 메일 · 카카오톡 읽기 한 건이 어디서 왔나. */
export const READING_KINDS = ["tiro", "channeltalk", "email", "linktalk"] as const;
export type ReadingKind = (typeof READING_KINDS)[number];

export const STUCK_REASONS = ["대표님과 연락이 안 됨", "서류를 기다리는 중", "기관 답을 기다리는 중", "방법을 모르겠음"] as const;
export type StuckReason = (typeof STUCK_REASONS)[number];

/** 할 일에서 「막혔어요」로 고른 까닭의 글. 작업판의 「막힘」 목록과 따로 두고, 단계 기록에는 이 글로 남는다. */
export const BLOCK_WHYS = {
  wrong_number: "번호가 틀림",
  no_docs: "서류를 못 구한다고 함",
  more_docs: "서류가 더 필요함",
  ask_lead: "팀장에게 물어봐 둠",
} as const;
export type BlockWhy = (typeof BLOCK_WHYS)[keyof typeof BLOCK_WHYS];

export const BLOCKER_KINDS = ["eligibility", "finance", "docs", "customer", "agency", "deadline", "budget", "other"] as const;
export type BlockerKind = (typeof BLOCKER_KINDS)[number];

/** 정책자금 · 보증 상품의 열쇠인가. 공고 묶음이 아니라 상품 표(`PolicyCanon`)에 있다. */
export const isProductKey = (bucketKey: string): boolean => bucketKey.startsWith("canon:");
