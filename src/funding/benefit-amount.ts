/**
 * 「지원내용」 칸(보조금24 `지원내용`·K-스타트업 `support_ctnt`)에서 **한 곳이 받는 돈**과 대출 금리를 읽는다 — AI 0콜.
 *
 * 제목·요약용 규칙(`extractAmount`)은 「최대·한도」 바로 뒤 금액만 본다. 지원내용은 항목 글이라 「지원한도」 제목 아래
 * 줄에 금액만 있거나 「1억원 이내」「4백만원/농가당」처럼 뒤에 근거가 붙는다. 넓힌 규칙을 자격·사업개요 글에 쓰면
 * 자격 금액을 한도로 읽으므로 이 칸에만 쓴다. 근거가 약하면 빈칸으로 둔다 — 틀린 금액보다 「공고 확인」이 낫다.
 */
import { NOT_WON, PER_COMPANY_REQUIRED_WON, wonOf } from "./amount-rate-extract";

const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;
const UNIT = String.raw`(?:[천백십]?억|[천백십]?만|천|백(?=\s*\d[\d,.]*\s*십?만))`;
/** 「15천톤」「300만 개」 — 항목 글에는 물량 단위도 붙는다. */
const NOT_MONEY = String.raw`${NOT_WON}(?!\s*(?:여\s*)?(?:톤|개|건|㎡|kg|ha|주|본|마리|평|호|곳|회|부|권|매|장|포|병|리터|시간|점|필지))`;
/** 「1억 5천만원」 또는 단위 낱말 없이 쓴 「300,000원」. */
const AMOUNT_RE = new RegExp(String.raw`(?:${NUM}\s*${UNIT}(?:\s*${NUM}\s*${UNIT}){0,3}(?:\s*원|${NOT_MONEY})|(?:\d{1,3}(?:,\d{3})+|\d{4,})\s*원)`, "g");
/** 이보다 작은 값은 단가·수수료다(「포장재 3,300원」). */
const MIN_WON = 10_000;

/** 항목을 여는 기호 — 줄 가운데 있어도 새 항목이다. 「-」는 「3-5년」과 헷갈려 앞뒤가 빈칸일 때만 본다. */
const BULLET = String.raw`[○●□■◦ㅇ❍▶▷ㆍ∙•‣◇◆▪※☞]`;
const SPLIT_RE = new RegExp(String.raw`\r?\n|(?=${BULLET})|\s(?=[-–]\s)`);
const LEAD_RE = new RegExp(String.raw`^(?:\s|${BULLET}|[-–*·]|[①-⑳]|\d{1,2}[.)](?!\d)|[가-하][.)])+`);
/** 「라벨 :」·「(라벨)」. 라벨에는 숫자가 없다. */
const LABEL_RE = /^(?:[([【<〈]\s*([^\d)\]】>〉:：]{2,20}?)\s*[)\]】>〉]\s*[:：]?|([^\d:：,;()]{2,20}?)\s*(?:\([^)]*\)\s*)?[:：])/;
const HEADING_MAX = 16;
/** 항목 기호의 단계 — 작을수록 윗단계. 기호 없는 줄은 앞 항목에 이어진 글이다. */
const RANKS: readonly (readonly [RegExp, number])[] = [
  [/^[□■◆◇▶▷]/, 1],
  [/^[○●◦ㅇ❍]/, 2],
  [/^[-–•‣∙ㆍ·▪]/, 3],
  [/^[*※☞]/, 4],
];

type Zone = "limit" | "pay" | "scale" | "deny" | "";

function zoneOf(label: string): Zone {
  const t = label.replace(/\s+/g, "");
  if (/한도/.test(t)) return "limit";
  if (/규모|예산|사업비(?!지원)|재원|사업량|총액|^총/.test(t)) return "scale";
  if (/대상|자격|요건|기준|소득|매출|자산|제외|자부담|본인부담/.test(t)) return "deny";
  if (/^(?:지원|융자|대출|보증|보조|지급)(?:금액|액|금)$|^금액$|수당$|장려금$|보조금$|지원금$|자금$/.test(t)) return "pay";
  return "";
}

const PLACE = "기업|업체|사업체|사업자|사업주|사업장|차주|개소|개사|점포|농가|어가|임가|가구|세대|법인|단체|조합|과제|인|명|팀|건|호|회사|곳";
const PER_BEFORE_RE = new RegExp(String.raw`(${PLACE})\s*(당|별)`, "g");
const PER_AFTER_RE = new RegExp(String.raw`^\s*(?:이내|이하|한도)?\s*/\s*(?:1\s*)?(?:개\s*)?(${PLACE})(?:\s*당)?(?![가-힣])`);
/** 「2개 과제(최대 5천만원)」 — 몇 곳을 적고 괄호에 한 곳 몫을 적는 꼴. */
const PER_COUNT_RE = new RegExp(String.raw`\d\s*(?:개\s*)?(${PLACE})[^()\d]{0,6}\(\s*(?:각\s*)?최대\s*$`);
const HEAD_RE = /최대|최고|상한/;
/** 금액 바로 앞이 「장려금」「지원금」이면 그 이름의 돈이다. */
const NAMED_PAY_RE = /(?:장려금|지원금액?|지원액|지급액|보조금|수당|축하금|장학금|격려금|정착금|포상금)\s*[:：]?\s*$|자금\s*[:：]\s*$/;
const PERIOD_RE = /(매월|매달|(?<![\d개]\s?|[가-힣])월|연간|매년|(?<![가-힣])연|분기별|분기|1일)\s*(?:최대|최고)?\s*$/;
/** 「40만원/년 한도」 — 뒤에 붙은 기간. */
const PERIOD_AFTER_RE = /^\s*\/\s*(년|월)(?![가-힣])/;
const TAIL_RE = /^\s*\(?\s*(?:(?:을|를)\s*)?(이내|한도|범위|상한|까지(?!의))/;
const TAIL_BELOW_RE = /^\s*이하/;
/** 「3,000만원 이하 1년거치 5년상환」 — 갚는 조건이 붙으면 빌려주는 돈의 한도다. */
const LOAN_TERM_RE = /^\s*이하\s*[,(]?\s*\d+\s*(?:년|개월)\s*(?:거치|상환|분할|균등)/;
const PAID_RE = /^\s*(?:\([^)]*\)\s*)?(?:을|를|씩|의)?\s*(?:현금\s*|정액\s*|추가\s*|일시\s*)?(?:지원|지급|보조|융자|대출|적립)(?!\s*(?:대상|자격|요건|기준))/;

/** 금액 뒤가 이러면 문턱·구간이다. */
const THRESHOLD_TAIL_RE = /^\s*\(?\s*(?:이상|초과|미만|부터|을?\s*넘|(?:이내|이하|한도)인|기준|(?:의|중)\s*\d+\s*%)/;
/** 「/대」·「/ha」 — 물건·면적 하나 값이라 받는 돈의 한도가 아니다. */
const UNIT_PRICE_AFTER_RE = /^\s*\/\s*(?:\d+\s*)?(?:대|ha|㏊|㎡|m|평|kg|㎏|톤|t|병|롤|상자|박스|두|마리|수|군|포|주|본|시간|일|회|매|부|권|개(?!\s*(?:소|사)))/i;
/** 「세대당·점포당·사업주당」의 끝 글자는 단가가 아니다 — 앞에 한글이 붙지 않은 것만 본다. */
const UNIT_PRICE_BEFORE_RE = /(?<![가-힣])(?:ha|㏊|㎡|평|kg|㎏|톤|대|롤|두|마리|군|포|상자|일|회|주|본|매|권|개)\s*당\s*(?:최대|최고|약)?\s*$|시간\s*당[^\d]{0,8}$/i;
/** 금액 앞 절에 있으면 자격·기준 금액이다. 「임금 지원 월 20만원」처럼 사이에 주는 말이 있으면 살린다. */
const BASIS_RE = /소득|임금|급여|보수|월세|연봉|취득가|공급가|단가|부과액|거래금액|보증금(?!액)|매출|자본금|자산|부채|보험료|납입|납부|가입|수입|재산|시가|과세표준|평가액|가격|잔액/g;
/** 「가입 후 월 2만원씩」 — 이 낱말은 때를 말할 뿐이라 기간이 붙은 금액은 자격이 아니다. */
const DEED_RE = /납입|납부|가입/;
/** 다른 빚·투자까지 더한 한도 — 이번에 받는 돈이 아니다. */
const OWED_RE = /기(?:존)?\s*대출[^,.;]{0,8}포함|합산\s*(?:최대\s*)?$/;
const GIVES_RE = /한도|지원|지급|보조|융자|대출|최대|최고/;
const TOTAL_RE = /총\s*$/;
const SCALE_RE = /총|규모|예산|조성|펀드|기금|재원|출자|사업비(?!\s*(?:중|의))|평균/;
const SELF_PAY_RE = /자부담|자기부담|본인부담|자담/;
/** 「지원금 75,000,000원(94농가)」 — 여러 곳이 나눠 받은 합계다. */
const SHARED_BY_RE = /^\s*\(\s*(?!1\s*[^\d,\s])\d[\d,]*\s*(?:개\s*)?(?:기업|업체|개소|개사|점포|농가|어가|임가|가구|세대|곳|명|팀)\s*\)/;
/** 「US$ 3만」 — 앞에 외화 표시가 붙은 수. */
const FOREIGN_BEFORE_RE = /(?:[$€¥]|USD|미화)\s*$/;
const LEND_RE = /^[^\d]{0,6}(?:융자|대출|보증)/;
/** 「육성자금 30억원 융자 지원」 — 「지원」 말고 한 곳 몫이라는 근거가 없으면 이 값부터는 사업 전체 돈으로 본다. */
const TOTAL_FROM_WON = { lend: 100_000_000, give: 1_000_000_000 };
const TIMES_AFTER_RE = /^\s*[x×X*]\s*\d/;
const TIMES_BEFORE_RE = /[x×X*]\s*$/;
/** 「50만원 ~ 200만원」의 이음 — 뒤 금액은 앞 금액의 근거를 이어받는다. */
const RANGE_JOIN_RE = /^\s*(?:부터|에서)?\s*[~∼～]\s*(?:최대\s*)?$/;
const RANGE_START_RE = /^\s*(?:부터|에서)?\s*[~∼～]/;
/** 「운전자금 1억원, 시설자금 5억원」의 이음 — 나열이면 앞 금액의 근거를 이어받는다. */
const LIST_JOIN_RE = /^\s*(?:이내|한도|까지|이하)?\s*[,·/]\s*[^\d,;()]{0,14}$/;

/** 「신규 5천만원, 2차연도 3천만원 지원」의 이음 — 뒤 금액에 붙은 「지원」이 앞 금액에도 걸린다. */
const LIST_BACK_RE = /^\s*[,·/]\s*[^,;()]{0,16}$/;

export type BenefitAmount = { amountText: string; amountMaxWon: number | null };

type Found = { won: number; text: string };
type Piece = { zone: Zone; body: string };

const rankOf = (part: string): number | null => RANKS.find(([re]) => re.test(part.trimStart()))?.[1] ?? null;
const hasAmount = (line: string): boolean => line.search(AMOUNT_RE) >= 0;

/** 글을 항목으로 나누고 제목 줄(과 금액을 적은 예산 줄)의 뜻을 아랫단계 줄에 물려준다. */
function piecesOf(text: string): Piece[] {
  const out: Piece[] = [];
  let heading: { zone: Zone; rank: number | null } = { zone: "", rank: null };
  for (const part of text.replace(/\u00a0/g, " ").split(SPLIT_RE)) {
    const line = part.replace(LEAD_RE, "").trim();
    if (!line) continue;
    const rank = rankOf(part);
    if (rank !== null && heading.rank !== null && rank < heading.rank) heading = { zone: "", rank: null };
    const label = LABEL_RE.exec(line);
    const own = zoneOf(label ? (label[1] ?? label[2] ?? "") : "");
    const isHeading = !/\d/.test(line) && (label ? line.length === label[0].length : line.length <= HEADING_MAX);
    if (isHeading) {
      heading = { zone: own || zoneOf(line), rank };
      continue;
    }
    out.push({ zone: own || heading.zone, body: line });
    if (own === "scale" && rank !== null && hasAmount(line)) heading = { zone: own, rank: rank + 1 };
  }
  return out;
}

const lastOf = (re: RegExp, s: string): RegExpMatchArray | undefined => [...s.matchAll(re)].at(-1);

/** 금액 앞 절 — 가장 가까운 구두점까지. 숫자 안 쉼표·소수점은 구두점이 아니다. */
function clauseBefore(body: string, at: number): string {
  const before = body.slice(0, at);
  return before.slice((lastOf(/[;()/]|,(?!\d)|\.(?!\d)/g, before)?.index ?? -1) + 1);
}

const isBasis = (before: string, per: string, period: string): boolean => {
  const noun = lastOf(BASIS_RE, before);
  if (noun?.index === undefined || GIVES_RE.test(before.slice(noun.index + noun[0].length))) return false;
  if (NAMED_PAY_RE.test(before)) return false;
  return !(noun[0] === "단가" && per) && !(DEED_RE.test(noun[0]) && period);
};

function amountsOf({ zone, body }: Piece): Found[] {
  const found: Found[] = [];
  /** 바로 앞에서 받아들인 금액의 근거 — 나열·구간의 뒤 금액이 이어받는다. */
  let carried: { end: number; per: string } | null = null;
  /** 근거가 아직 없는 나열 금액 — 뒤 금액에 「지원」이 붙으면 함께 인정한다. */
  let waiting: { end: number; items: Found[] } = { end: 0, items: [] };
  /** 마지막 단가의 끝 — 「시간당 A형 1만원, B형 9천원」의 뒤 금액도 단가다. */
  let pricedEnd = -1;
  const inMoneyZone = zone === "limit" || zone === "pay";
  for (const m of body.matchAll(AMOUNT_RE)) {
    const end = m.index + m[0].length;
    const before = clauseBefore(body, m.index);
    const periodAfter = PERIOD_AFTER_RE.exec(body.slice(end));
    const after = body.slice(end + (periodAfter?.[0].length ?? 0));
    const between: string | null = carried ? body.slice(carried.end, m.index) : null;
    const joined: boolean = between !== null && (RANGE_JOIN_RE.test(between) || (LIST_JOIN_RE.test(between) && !SCALE_RE.test(between)));
    const won = wonOf(m[0]) ?? Number(m[0].replace(/[^\d]/g, ""));
    const perBefore = lastOf(PER_BEFORE_RE, before);
    const perOther = PER_AFTER_RE.exec(after) ?? PER_COUNT_RE.exec(body.slice(0, m.index));
    let per: string = joined && carried ? carried.per : "";
    if (perOther) per = `${perOther[1]}당`;
    if (perBefore) per = `${perBefore[1]}${perBefore[2]}`;
    const head = HEAD_RE.exec(before)?.[0] ?? (/한도/.test(before) ? "한도" : "");
    const period = PERIOD_RE.exec(before)?.[1] ?? (periodAfter ? { 년: "연간", 월: "월" }[periodAfter[1]] : "") ?? "";
    const tail = TAIL_RE.exec(after)?.[1] ?? "";
    const below = TAIL_BELOW_RE.test(after);
    const loanTerm = LOAN_TERM_RE.test(after);

    const paid = PAID_RE.test(after);
    const own = Boolean(per || head || period || tail || loanTerm || joined || inMoneyZone);
    const evident = own || NAMED_PAY_RE.test(before) || paid;
    const near = before.slice(-10);
    // 「총 15억원 한도」의 「총」은 규모가 아니라 나눠 받는 돈의 합이다.
    const scaled = SCALE_RE.test(tail || inMoneyZone ? near.replace(TOTAL_RE, "") : near);
    const priced =
      UNIT_PRICE_AFTER_RE.test(after) ||
      UNIT_PRICE_BEFORE_RE.test(before) ||
      (pricedEnd >= 0 && LIST_BACK_RE.test(body.slice(pricedEnd, m.index)));
    if (priced) pricedEnd = end;
    const largeOk = zone === "limit" ? tail || head === "최대" : tail === "이내" && zone !== "scale";
    const rejected =
      won < MIN_WON ||
      THRESHOLD_TAIL_RE.test(after) ||
      // 「3천만원 이하」는 한도 낱말·한 곳당 표시·한도 제목·갚는 조건이 함께 있을 때만 한도다.
      (below && !(per || head || inMoneyZone || loanTerm)) ||
      priced ||
      isBasis(before, per, period) ||
      OWED_RE.test(before) ||
      SELF_PAY_RE.test(before) ||
      FOREIGN_BEFORE_RE.test(before) ||
      SHARED_BY_RE.test(after) ||
      (!own && won >= (LEND_RE.test(after) ? TOTAL_FROM_WON.lend : TOTAL_FROM_WON.give)) ||
      (scaled && !per) ||
      (TIMES_AFTER_RE.test(after) && !period) ||
      TIMES_BEFORE_RE.test(before) ||
      ((zone === "scale" || zone === "deny") && !per) ||
      (zone === "deny" && below) ||
      (won >= PER_COMPANY_REQUIRED_WON && !per && !largeOk);
    const opensRange = RANGE_START_RE.test(after);
    const chained = waiting.items.length > 0 && LIST_BACK_RE.test(body.slice(waiting.end, m.index));
    const bare = !per && !tail && !below && !period;
    const word = head && head !== "한도" ? head : bare && (head || zone === "limit") ? "한도" : "";
    const money = m[0].replace(/\s+/g, "").replace(/원?$/, "원");
    const text = [per === "인당" ? "1인당" : per, period, word, tail === "까지" ? `${money}까지` : money, /범위|까지/.test(tail) ? "" : tail, below ? "이하" : ""].filter(Boolean).join(" ");
    if (!evident || rejected) {
      carried = null;
      waiting = rejected ? { end, items: [] } : { end, items: [...(chained ? waiting.items : []), { won, text }] };
      continue;
    }
    if (chained && paid) found.push(...waiting.items);
    waiting = { end, items: [] };
    carried = { end, per };
    if (!opensRange) found.push({ won, text });
  }
  return found;
}

/** 지원내용에서 한 곳이 받는 돈의 최댓값과 그 값을 낳은 표현. 근거가 없으면 빈칸. */
export function extractBenefitAmount(text: string): BenefitAmount {
  let best: Found | null = null;
  for (const found of piecesOf(text).flatMap(amountsOf)) if (!best || found.won > best.won) best = found;
  return best ? { amountText: best.text, amountMaxWon: best.won } : { amountText: "", amountMaxWon: null };
}

const PCT = String.raw`(\d+(?:\.\d+)?)`;
/** 「2.0%」·「0.3%~1.0%」·「2.0~3.0%」. 「%p」는 폭이라 이자 지원에서만 쓴다. */
const RATE_RE = new RegExp(String.raw`(?<![\d.])${PCT}\s*(?:%?\s*[~∼～]\s*(?:연\s*|최[고대]\s*)?${PCT}\s*)?%(\s*[pP])?`, "g");
/** 금리 앞에서 가장 가까운 이름 — 이것이 그 수의 뜻이다. */
const RATE_NAME_RE = /보증\s*(?:료|수수료)|수수료|(?:이차|이자(?:차액)?)\s*보전(?:\s*금리)?|이자\s*(?:차액|지원)|(?:우대|감면|인하|표면|만기\s*보장|지원)\s*(?:금리|이율|[율률])|발행\s*금리|가산(?:\s*금리)?|우대|감면|인하|부담|보조|비율|(?:대출|융자|고정|변동|연)?\s*금리|이자율|이율|연리|이자/g;
const CUT_AFTER_RE = /^\s*(?:이내|범위(?:\s*내)?)?\s*(?:에서|를|을|의)?\s*(?:\d+년간?\s*)?\(?\s*(?:(?:이차|이자|금리)\s*)?(?:보전|지원|감면|인하|우대|할인)/;
const LOANS_RE = /융자|대출|상환|거치|금리/;
const RATE_LOOKBACK = 24;
/** 보증료는 연 3%를 넘지 않는다 — 넘으면 시험·판매 수수료다. */
const FEE_MAX = 3;

/** 「이차보전율 3%」는 이자 지원, 「보증료율 0.5%」는 보증료, 「대출금리 2%」는 대출. 모르면 빈칸. */
function rateKind(before: string, after: string, loans: boolean): "loan" | "cut" | "fee" | "" {
  const name = lastOf(RATE_NAME_RE, before)?.[0].replace(/\s+/g, "") ?? "";
  if (/수수료|보증료/.test(name)) return "fee";
  if (/보전|차액|이자지원/.test(name)) return "cut";
  if (/우대|감면|인하|표면|만기|발행|가산|부담|보조|비율|지원/.test(name) || /[+＋]\s*$/.test(before)) return "";
  // 「연 10% 이상 성장한 기업」은 자격이다. 이름 없는 수의 「이상·초과·미만」도 문턱이다.
  if (/^\s*(?:이상|초과)?\s*(?:씩\s*)?(?:성장|증가|상승|감소|하락)/.test(after) || (!name && /^\s*(?:이상|초과|미만)/.test(after))) return "";
  // 「졸업 시 대출금리 0.4%p 인하」는 조건을 채운 뒤의 우대라 이 사업의 이자 지원이 아니다.
  if (/^\s*(?:중(?![가-힣])|(?:추가\s*)?(?:인하|우대|감면))/.test(after)) return "";
  const cut = CUT_AFTER_RE.test(after);
  if (name === "이자") return cut ? "cut" : "";
  if (name) return cut && !/^\s*지원/.test(after) ? "cut" : "loan";
  if (!/연\s*$/.test(before) || !loans) return cut && /^\s*\(?\s*(?:이차|이자)/.test(after) ? "cut" : "";
  return cut ? "cut" : "loan";
}

/**
 * 지원내용에서 대출 금리 — 수마다 가장 가까운 이름으로 뜻을 가른다. `rateMin` 은 빌리는 금리의 최솟값만 담는다.
 * 제목·요약용 `extractRate` 를 쓰지 않는 까닭: 항목 글의 「보증료율 : 연 0.5%」「연 2.0% 이차보전」을 대출 금리로 읽는다.
 */
export function extractBenefitRate(text: string): { rateText: string; rateMin: number | null } {
  const loans = LOANS_RE.test(text);
  const guarantees = /보증/.test(text);
  let loan: { low: number; text: string } | null = null;
  let cut = "";
  let fee = "";
  for (const m of text.matchAll(RATE_RE)) {
    const head = text.slice(Math.max(0, m.index - RATE_LOOKBACK), m.index);
    // 윗줄의 이름은 「대출금리 ⏎ - 연 2%」처럼 수로 시작하는 줄에만 물려준다.
    const own = head.slice(head.lastIndexOf("\n") + 1);
    const kind = rateKind(/^[^가-힣\w]*(?:연\s*)?$/.test(own) ? head : own, text.slice(m.index + m[0].length), loans);
    const low = Number(m[1]);
    const range = `${m[1]}%${m[2] ? `~${m[2]}%` : ""}`;
    if (kind === "cut") cut ||= `이자 ${range}p 지원`;
    else if (m[3] || low <= 0) continue;
    else if (kind === "fee" && guarantees && low <= FEE_MAX) fee ||= `보증료 연 ${range}`;
    else if (kind === "loan" && (!loan || low < loan.low)) loan = { low, text: `연 ${range}` };
  }
  if (loan) return { rateText: loan.text, rateMin: loan.low };
  return { rateText: cut || fee, rateMin: null };
}
