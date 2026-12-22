/**
 * 무상지원금 지원 형태(NO.1061) — 자부담 없는 현금 / 자부담 있는 현금 / 입주·교육 등(현금 외) / 확인 필요.
 * 값·이름표·순위, AI 답 검증, 묶음 값 고르기, 줄 다시 세우기를 이 파일 한 곳에 둔다(정리·저장·읽기·화면이 같은 규칙을 쓴다).
 * 순수 함수 묶음이다. 대분류(`wedlyCategory`)는 바꾸지 않고, 무상지원금 안에서만 한 겹 더 나눈다.
 */

export type SupportType = "cashFree" | "cashShared" | "unknown" | "nonCash";

/** 보이는 순서이자 순위 — 자부담 없는 현금이 맨 앞, 입주·교육 등은 맨 뒤(2026-12-22 요청 글 순서 그대로). */
export const SUPPORT_TYPES: readonly SupportType[] = ["cashFree", "cashShared", "unknown", "nonCash"];

export const SUPPORT_TYPE_LABEL: Record<SupportType, string> = {
  cashFree: "자부담 없는 현금 지원",
  cashShared: "자부담 있는 현금 지원",
  unknown: "지원 방식 확인 필요",
  nonCash: "입주·교육 등 (현금 외)",
};

export const SUPPORT_TYPE_RANK: Record<SupportType, number> = { cashFree: 0, cashShared: 1, unknown: 2, nonCash: 3 };

/** 지원 형태를 나누는 단 하나의 분야. */
export const SUPPORT_TYPE_CATEGORY = "무상지원금";

export function isSupportType(value: unknown): value is SupportType {
  return (SUPPORT_TYPES as readonly unknown[]).includes(value);
}

/** 화면·정렬에 쓰는 값 — 무상지원금이 아니면 null(배지·열·순서 모두 손대지 않는다), 아직 정리 전이면 「확인 필요」. */
export function supportTypeOf(category: string | null | undefined, stored: unknown): SupportType | null {
  if (category !== SUPPORT_TYPE_CATEGORY) return null;
  return isSupportType(stored) ? stored : "unknown";
}

/**
 * 같은 공고 묶음의 지원 형태 — `values` 는 대표 공고를 맨 앞에 둔다.
 * 대표가 정리됐으면 대표 값(「확인 필요」도 정리된 값이다). 대표가 아직 정리 전이면 나머지 공고에서 확정된 값을 쓰되,
 * 서로 다르면 하나를 고르지 않고 「확인 필요」로 둔다. 정리된 공고가 하나도 없으면 빈 글.
 */
export function groupSupportType(values: readonly unknown[]): SupportType | "" {
  const known = values.filter(isSupportType);
  if (known.length === 0) return "";
  if (isSupportType(values[0])) return values[0];
  const confirmed = new Set(known.filter((v) => v !== "unknown"));
  return confirmed.size === 1 ? [...confirmed][0]! : "unknown";
}

/**
 * 무상지원금 줄만 지원 형태 순으로 다시 앉힌다 — **무상지원금이 앉아 있던 자리 안에서만** 바꾼다.
 * 다른 분야 줄의 자리는 한 칸도 바뀌지 않고, 같은 형태끼리는 들어온 순서를 지킨다. 여러 번 불러도 결과가 같다.
 * `tail` 은 뒤로 미룰 줄의 크기다(정리 전·해당 없음) — 지원 형태가 좋아도 앞으로 나오지 않는다.
 */
export function supportFirst<T>(
  rows: readonly T[],
  keyOf: (row: T) => { support: SupportType | null; tail?: number },
): T[] {
  const slots: number[] = [];
  const picked: { row: T; tail: number; rank: number; at: number }[] = [];
  rows.forEach((row, at) => {
    const { support, tail = 0 } = keyOf(row);
    // 새 칸을 모르는 옛 응답(undefined)도 자리를 지킨다.
    if (!support) return;
    slots.push(at);
    picked.push({ row, tail, rank: SUPPORT_TYPE_RANK[support], at });
  });
  picked.sort((a, b) => a.tail - b.tail || a.rank - b.rank || a.at - b.at);
  const out = [...rows];
  slots.forEach((slot, i) => {
    out[slot] = picked[i]!.row;
  });
  return out;
}

// ── AI 답 검증 ────────────────────────────────────────────────────────────────

/** 업체가 내는 몫을 부르는 말. 「비즈매칭·투자자 매칭」은 돈 얘기가 아니라 넣지 않고, 「전자담배·투자담당」 속 「자담」도 뺀다. */
const BURDEN =
  "(?:자\\s?부담|자기\\s?부담|자체\\s?부담|(?<!전)자담(?![배당보])|(?:기업|민간|업체|본인|사업자|신청인|신청자|수혜자|참여기업)\\s?부담|매칭\\s?(?:펀드|자금|투자|비율)|대응\\s?(?:자금|투자)|(?:현물|현금)\\s?(?:매칭|부담))";
const BURDEN_RE = new RegExp(BURDEN, "g");
/**
 * 부담이 없다는 말 — 「자부담 없음」「자부담금: 면제」「자부담 0%」「자부담금 필수 요건 아님」. 부르는 말 바로 뒤에서만 본다.
 * 「면제 불가」「면제 대상」「없는 경우 지원 불가」「미부담 시 취소」는 부담이 있다는 말이라 뺀다.
 */
const NO_BURDEN_TAIL_RE =
  /^(?:금|액|률|율|분|비율|비|\s|[:：()（）\-·,은는이가도을를])*(?:없(?!는\s?(?:경우|기업|업체|신청|자(?![금립]))|을\s?(?:경우|시|수)|으면|다면)|(?:전액\s?)?면제(?!\s?(?:불가|안|대상|사유|조건|여부|없|[가-힣]{0,3}\s?않))|불필요(?!하지)|해당\s?없|미부담(?!\s?(?:시|기업|업체|금|액))|필수\s?(?:요건|사항|조건)?\s?(?:이|가)?\s?아님|(?<!\d)0\s?(?:%|원))/;
/** 농림사업 재원표의 「융자 - 자부담 -」 — 줄표가 「없음」이다. */
const NO_BURDEN_TABLE_HEAD_RE = /융자\s?[-–—]\s?$/;
const NO_BURDEN_TABLE_TAIL_RE = /^\s?[-–—](?!\s?\d)/;
/**
 * 세금·사회보험·지원 한도를 넘는 돈 — 사업비를 나눠 내는 자부담이 아니라서 세지 않는다.
 * 「부가세 별도, 자부담 20%」「부가세 및 자부담 20%」처럼 **나란히 적힌** 자부담은 따로 있는 부담이라 여기에 들지 않는다.
 */
const SIDE_COST_HEAD_RE =
  /(?:(?:부가세|부가가치세|vat|세금|제세공과금|보험(?:료|의)|초과|추가\s?비용)(?:(?!별도)[^.\n,，;·및]){0,20}|보험\s?)(?<!(?:와|(?<!초)과)\s?)$/i;
/** 부담 몫의 크기 — 「자부담 50%」「자부담금 100만원」「자부담 비율: 20% 이상」. */
const BURDEN_SIZE_TAIL_RE = /^[^.\n%\d]{0,14}(?:[1-9]\d{0,2}(?:\.\d+)?\s?%|[1-9][\d,]*\s?(?:천|백|십)?\s?(?:만|억)?\s?원)/;
/** 「50% 자부담」처럼 크기가 앞에 오는 꼴. */
const BURDEN_SIZE_HEAD_RE = /(?<!\d)[1-9]\d?(?:\.\d+)?\s?%\s?(?:이상|이하|이내)?\s?(?:는|은|를|을)?\s?$/;

/** 「지원율 80%」「보조비율: 최대 70%」 */
const RATE_RE = /(?:지원|보조|국고보조|정부지원)\s?(?:금\s?)?(?:비율|율|률)[^.\n%\d]{0,14}(\d{1,3})(?:\.\d+)?\s?%/g;
/** 「사업비의 80% 이내 지원」「임차료 50% 지급」 — 비용의 일부만 준다. 「사업비 70% 지급 후 잔액 지급」은 나눠 주는 때라 뺀다. */
const COST_SHARE_RE =
  /(?:사업비|비용|경비|소요액|소요금액|공급가액?|구입가|구매가|계약금액|[가-힣]{1,6}(?:료|비))\s?(?:의|에\s?대해|을|를|은|는)?\s?(?:총액의)?\s?(?:최대|최고|약)?\s?(\d{1,3})(?:\.\d+)?\s?%\s?(?:이내|까지|한도|범위|수준|상당)?\s?(?:에서|내에서|의|를|을|로)?\s?(?:금액\s?)?(?:을|를)?\s?(?:지원|보조|환급|감면|지급(?!\s?(?:후|하고|[,·(]?\s?(?:잔액|잔금|나머지|정산))))/g;
/** 「보조 50%」 */
const SUBSIDY_SHARE_RE = /보조금?\s?(\d{1,3})(?:\.\d+)?\s?%/g;
/** 「참가비 10만원」 — 뒤에 지원·환급이 붙으면 도와주는 돈이라 뺀다. */
const FEE_RE = /(?:참가비|참여비|등록비|입주비|교육비|수강료)\s?[:：(]?\s?(?:업체당|기업당|1인당|인당|팀당)?\s?[1-9][\d,]*\s?(?:만|천)?\s?원(?![^.\n]{0,12}(?:지원|환급|보조|면제|감면))/;

/** 전액을 준다는 말 — 「전액 지원」「제작비용의 100%」「국고 100%」「전액(100%) 지원」 */
const FULL_SUPPORT_RE =
  /전액\s?(?:\(100\s?%\)\s?)?(?:국비|무상|정부|시비|도비)?\s?(?:으로|를|을)?\s?(?:지원|보조|환급|지급)|(?<!\d)100\s?%\s?(?:전액\s?)?(?:국비|무상|정부)?\s?(?:지원|보조|환급|지급)|(?:지원|보조)\s?(?:금\s?)?(?:비율|율|률)[^.\n%\d]{0,14}100\s?%|(?:비용|경비|사업비|임금|[가-힣]{1,6}(?:료|비))\s?의?\s?100\s?%|(?:국고|국비|보조|정부지원)\s?100\s?%|(?:부가세|vat)\s?(?:제외|별도)\s?100\s?%/i;
/** 이름만으로 「그대로 받는 돈」인 것 — 비용을 나눠 내는 사업비가 아니다. */
const NAMED_CASH_RE =
  /장려금|상금|포상금|수당|축하금|격려금|위로금|응원금|보상금|직불(?:금|제)|인센티브|정착\s?(?:지원)?금|전입\s?지원금|(?:성공|유지|재난|피해|소득)\s?지원금|양육비|면접비|(?:현금|계좌)\s?(?:으로|로)?\s?(?:직접\s?)?(?:지급|입금)|정액\s?(?:으로\s?)?(?:지급|지원)|매출액\s?의\s?\d+(?:\.\d+)?\s?%/;
const AMOUNT = "(?<![\\d,.])[1-9][\\d,]*(?:\\.\\d+)?\\s?[천백십]?\\s?[만억]?\\s?원";
const AMOUNT_RE = new RegExp(AMOUNT);
/** 한도 말이 붙지 않은 금액 — 「최대 500만원」「500만원 이내」는 쓴 만큼 주는 돈일 수 있어 근거로 치지 않는다. */
const FIXED = `(?<!(?:최대|최고|한도)[^.\\n]{0,12})${AMOUNT}(?!\\s?(?:이내|이하|한도|까지|범위|내외))`;
/** 정해진 돈을 그대로 — 「20만원 지급」「1인당 월 60만원」「1인 20만원」「매월 30만원」「지역화폐 … 20만원」 */
const FIXED_CASH_RE = new RegExp(
  [
    `${FIXED}(?:을|를|씩)?\\s?(?:일시\\s?|각\\s?)?지급`,
    `1인당[^.\\n]{0,24}?${FIXED}`,
    `1인\\s?(?:월|연|매월)?\\s?${FIXED}`,
    `매월\\s?${FIXED}`,
    `(?:지역화폐|상품권)[^.\\n]{0,16}?${FIXED}`,
    "(?:지역화폐|상품권)(?:으로|로|을|를)?\\s?지급",
  ].join("|"),
);
/** 사업에 써야 하는 돈·일한 값 — 금액이 정해져 있어도 부담이 없다는 근거가 못 된다. */
const WORK_MONEY_RE = /사업비|사업화|과제|연구개발|시제품|프로젝트|R&D|임\s?금|급여|월급|연봉|보수/i;
/** 근거 문구가 돈이 아니라 서비스를 말한다 */
const SERVICE_WORD_RE = /교육|훈련|강의|컨설팅|멘토링|코칭|상담|프로그램|부스|통역/;
/** 상을 주는 글 — 적힌 금액이 상금이다. */
const CONTEST_TITLE_RE = /경진대회|공모전/;
/** 업체가 실제로 돈을 받는다는 말 — 「컨설팅 비용 200만원 전액 지원」은 서비스를 받는 것이라 여기에 들지 않는다. */
const CASH_RECEIPT_RE = /지원금|보조금|장려금|상금|시상금|포상금|수당|현금|환급|사업화\s?(?:자금|비)|사업비|축하금|정착금/;
/** 제목이 공간 입주를 모집하는 글 — 딸린 지원금이 있어도 주는 것은 공간이다. */
const TENANT_TITLE_RE = /입주|보육센터/;
/** 제목이 서비스·교육·행사인 글 */
const SERVICE_TITLE_RE =
  /컨설팅|멘토링|코칭|교육|아카데미|강좌|특강|세미나|캠프|연수|부스|박람회|전시회|공동관|통역|상담회|설명회|장비|시설\s?이용|공간|대관/;

/** 띄어쓰기를 한 칸으로 줄이되 줄바꿈은 남긴다 — `flat` 과 글자 자리가 같다. */
const lined = (t: string) => t.normalize("NFKC").replace(/\s+/g, (gap) => (gap.includes("\n") ? "\n" : " ")).trim();
const flat = (t: string) => lined(t).replace(/\n/g, " ");
const squeezed = (t: string) => t.normalize("NFKC").replace(/[^\p{L}\p{N}%]/gu, "");

/**
 * 원문에서 읽은 부담 표현 — `sized`: 크기가 적힌 부담, `bare`: 말만 있는 부담, `denied`: 부담이 없다는 말.
 * 표에서 온 글은 「자부담」과 「20%」가 다른 줄에 있기도 해서 줄을 이어 읽고, 세금·보험료 얘기인지는 **같은 줄** 앞말로만 본다.
 */
function readBurden(source: string): { sized: boolean; bare: boolean; denied: boolean } {
  const text = source.replace(/\n/g, " ");
  const found = { sized: FEE_RE.test(text), bare: false, denied: false };
  for (const m of text.matchAll(BURDEN_RE)) {
    const at = m.index;
    const tail = text.slice(at + m[0].length, at + m[0].length + 40);
    const head = text.slice(Math.max(0, at - 40), at);
    if (NO_BURDEN_TAIL_RE.test(tail)) found.denied = true;
    else if (NO_BURDEN_TABLE_HEAD_RE.test(head) && NO_BURDEN_TABLE_TAIL_RE.test(tail)) found.denied = true;
    else if (SIDE_COST_HEAD_RE.test(source.slice(Math.max(0, at - 40), at))) continue;
    else if (BURDEN_SIZE_TAIL_RE.test(tail) || BURDEN_SIZE_HEAD_RE.test(head)) found.sized = true;
    else found.bare = true;
  }
  for (const re of [RATE_RE, COST_SHARE_RE, SUBSIDY_SHARE_RE]) {
    for (const m of text.matchAll(re)) {
      const share = Number(m[1]);
      if (share > 0 && share < 100) found.sized = true;
    }
  }
  return found;
}

/** 근거에 적힌 금액 바로 앞의 한도 말 — 표에서 온 글은 「지원한도」와 금액이 다른 줄에 있기도 하다. */
const LIMIT_HEAD_RE = /(?:최대|최고|한도|이내)\s?(?:액|금액)?\s?[:：]?\s?$/;

/**
 * 근거에 나온 정해진 금액이 **원문 그 자리에서도** 정해진 돈인가 — AI 가 앞뒤의 「최대·이내·연구개발비·바우처」를
 * 떼고 옮긴 근거를 막는다. `source` 는 줄바꿈이 남은 원문이고, 금액이 든 마디(쉼표·마침표·줄바꿈 사이)만 본다.
 */
function fixedInSource(evidence: string, pattern: RegExp, source: string, plain: (clause: string, around: string) => boolean): boolean {
  const hit = pattern.exec(evidence)?.[0];
  if (hit === undefined) return false;
  const needle = squeezed(hit);
  const at: number[] = [];
  let letters = "";
  for (const m of source.matchAll(/[\p{L}\p{N}%]/gu)) {
    for (let i = 0; i < m[0].length; i++) at.push(m.index + i);
    letters += m[0];
  }
  const every = new RegExp(pattern.source, "g");
  for (let i = letters.indexOf(needle); i >= 0; i = letters.indexOf(needle, i + 1)) {
    const start = at[i]!;
    const end = at[i + needle.length - 1]! + 1;
    const head = source.slice(Math.max(0, start - 40), start);
    if (LIMIT_HEAD_RE.test(head.replace(/\n/g, " "))) continue;
    const clause = /[^.\n,，;]*$/.exec(head)?.[0] ?? "";
    const around = clause + source.slice(start, end + 10).replace(/\n/g, " ");
    const fixed = [...around.matchAll(every)].some((m) => m.index + m[0].length > clause.length);
    if (fixed && plain(clause, around)) return true;
  }
  return false;
}

/**
 * 근거 문구가 「부담 없이 받는 돈」을 말하는가 — 근거가 된 말이 **원문에도 있어야** 한다(AI 가 지어낸 「자부담 없음」을 막는다).
 * 띄어쓰기·문장부호 차이는 봐준다.
 */
function freeCashGround(evidence: string, title: string, source: string): boolean {
  const text = flat(source);
  const letters = squeezed(text);
  const seen = (re: RegExp) => {
    const hit = re.exec(evidence)?.[0];
    return hit !== undefined && letters.includes(squeezed(hit));
  };
  if (readBurden(evidence).denied && readBurden(text).denied) return true;
  if (seen(FULL_SUPPORT_RE)) return true;
  const service = SERVICE_WORD_RE.test(evidence);
  if ((NAMED_CASH_RE.test(title) || seen(NAMED_CASH_RE)) && (!service || AMOUNT_RE.test(evidence))) return true;
  if (service || WORK_MONEY_RE.test(evidence)) return false;
  if (CONTEST_TITLE_RE.test(title)) return fixedInSource(evidence, new RegExp(FIXED), source, () => true);
  // 바우처는 쓴 만큼 빠지고 본인 몫이 따로 있는 일이 잦다 — 「○○만원 지급」이라고 적힌 때만 정해진 돈으로 본다.
  const given = /지역화폐|상품권|지급/;
  if (/바우처/.test(`${title} ${evidence}`) && !given.test(evidence)) return false;
  return fixedInSource(
    evidence,
    FIXED_CASH_RE,
    source,
    (clause, around) => !WORK_MONEY_RE.test(clause) && (!/바우처/.test(clause) || given.test(around)),
  );
}

export interface SupportTypeAnswer {
  supportType: SupportType;
  /** 판단 근거가 된 원문 문구(없으면 빈 글) */
  supportEvidence: string;
}

/** 저장하는 근거 문구 길이 — 문장 하나면 충분하다. */
const EVIDENCE_MAX = 200;

/**
 * AI 가 고른 지원 형태를 원문과 맞춰 본다 — 「자부담 없는 현금 지원」은 **근거가 분명할 때만** 남긴다.
 *  1. 근거 문구가 없으면 무엇을 골랐든 「확인 필요」.
 *  2. 「자부담 없는 현금 지원」 답만 다시 본다.
 *     · 제목이 입주 모집이거나, 서비스·교육 제목인데 근거에 받는 돈 얘기가 없으면 → 입주·교육 등.
 *     · 원문에 부담 비율·금액이 적혀 있으면 → 자부담 있는 현금(전액 지원 말과 섞여 있으면 확인 필요).
 *     · 부담이라는 말만 있고 크기가 없으면, 「자부담 없음」이 따로 적힌 때만 남긴다.
 *     · 「자부담 없음」·전액 지원·장려금류·정해진 금액 지급 가운데 하나도 근거에 없으면 → 확인 필요.
 *       「최대 500만원 지원」처럼 한도만 적힌 말은 근거가 아니다.
 * 다른 답을 「자부담 없는 현금 지원」으로 올리는 길은 없다.
 */
export function verifySupportType(input: {
  answer: unknown;
  evidence: unknown;
  title: string;
  /** 공고 원문(대상·요약·첨부 글자) */
  text: string;
}): SupportTypeAnswer {
  // 글자 단위로 자른다 — 두 칸짜리 글자가 반으로 잘리면 DB(jsonb)가 저장을 거절한다.
  const evidence = typeof input.evidence === "string" ? [...flat(input.evidence)].slice(0, EVIDENCE_MAX).join("") : "";
  const settle = (supportType: SupportType): SupportTypeAnswer => ({ supportType, supportEvidence: evidence });
  if (!isSupportType(input.answer) || input.answer === "unknown" || evidence === "") return settle("unknown");
  if (input.answer !== "cashFree") return settle(input.answer);

  const title = flat(input.title);
  if (TENANT_TITLE_RE.test(title)) return settle("nonCash");
  if (SERVICE_TITLE_RE.test(title) && !CASH_RECEIPT_RE.test(evidence)) return settle("nonCash");

  const source = lined(`${input.title}\n${input.text}`);
  const text = flat(source);
  const burden = readBurden(source);
  const claim = readBurden(evidence);
  if (burden.sized || claim.sized) return settle(burden.denied || FULL_SUPPORT_RE.test(text) ? "unknown" : "cashShared");
  if ((burden.bare || claim.bare) && !burden.denied) return settle("unknown");
  return settle(freeCashGround(evidence, title, source) ? "cashFree" : "unknown");
}
