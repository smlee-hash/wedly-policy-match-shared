// 자격 본문·제목·요약·기관에서 **자금 갈래·한도·금리 칸**을 뽑는다.
//
// ERP `services/policy-match/store.ts` 의 `fundingFieldsOf` 를 **글자 그대로** 옮긴 것이다
// (P3-B2, 2026-09-06). 저장(`store.upsertAnnouncements`)과 상세 채움(`detail-fill.fillBoardDetail`)이
// **같은 규칙**으로 갈래·한도·금리를 뽑아야, 같은 공고가 자리마다 다른 갈래로 갈리지 않는다.
// 판정에 필요한 부품(갈래 분류·금액/금리 추출)이 이미 이 보관함(`../funding/*`)에 있어 인자로 받지
// 않고 여기서 바로 부른다 — ERP `store.ts` 는 이 함수를 다시 내보내 쓴다(로컬 정의 제거).
import { classifyFundingGroup } from "../funding/funding-group";
import { extractAmount, extractRate } from "../funding/amount-rate-extract";
import { extractBenefitAmount, extractBenefitRate } from "../funding/benefit-amount";

export type FundingFields = {
  fundingGroup: string;
  amountText: string;
  amountMaxWon: bigint | null;
  rateText: string;
  rateMin: number | null;
};

/**
 * 제목과 요약 첫 줄로만 갈래를 정하는 출처. 고용24는 요약에 본문을 통째로 담아, 본문에서 다른 제도를
 * 소개하는 낱말(긴급생계지원·신용보증…) 때문에 갈래가 어긋난다. 못 정하면 고용 지원 제도이므로 grant 다.
 */
const GROUP_BY_HEAD_SOURCES = new Set(["work24"]);

export function fundingFieldsOf(a: {
  title: string;
  summary: string;
  agency: string;
  targetText: string;
  wedlyCategory: string;
  /** 출처 — 넘기면 출처별 갈래 규칙(GROUP_BY_HEAD_SOURCES)을 쓴다. */
  source?: string;
  /**
   * 「지원내용」 칸의 글(raw-detail 의 benefit). 제목·요약·대상에서 못 읽은 한도·금리만 여기서 채운다 —
   * 이미 읽힌 값은 바꾸지 않고, 갈래도 이 글로 정하지 않는다(다른 제도를 함께 소개하는 글이 많다).
   */
  benefitText?: string;
}): FundingFields {
  const moneySource = `${a.title}\n${a.summary}\n${a.targetText}`;
  const rate = extractRate(moneySource);
  const byHead = GROUP_BY_HEAD_SOURCES.has(a.source ?? "");
  const fundingGroup =
    classifyFundingGroup({
      title: a.title,
      summary: byHead ? a.summary.split("\n", 1)[0] : a.summary,
      agency: a.agency,
      wedlyCategory: a.wedlyCategory,
      // 제목과 첫 줄로 정하는 출처는 본문에서 뽑은 금리로 갈래를 뒤집지 않는다.
      rateText: byHead ? undefined : rate.rateText,
    }) ?? (byHead ? "grant" : "");
  const benefit = a.benefitText?.trim() ?? "";
  const read = extractAmount(moneySource);
  const money = read.amountText || !benefit ? read : extractBenefitAmount(benefit);
  const shownRate = rate.rateText || !benefit ? rate : extractBenefitRate(benefit);
  return {
    fundingGroup,
    amountText: money.amountText,
    // Prisma BigInt 칸 — Number 로 넘기면 저장이 거부된다(응답에서는 Number 로 되돌린다).
    amountMaxWon: money.amountMaxWon === null ? null : BigInt(money.amountMaxWon),
    rateText: shownRate.rateText,
    rateMin: shownRate.rateMin,
  };
}
