// 신청에 필요한 자료를 알아보는 한 곳(NO.1061 후속) — 공고의 서류 글과 업체 첨부 파일 이름을 같은 종류 표로 읽어
// 「가진 자료 · 다시 확인할 자료 · 고객에게 받을 자료 · 함께 작성할 서류」로 나눈다.
// 순수 함수만 둔다(DB·AI 없음). 모르면 지어내지 않는다 — 못 알아본 서류는 「받을 자료」로 글자 그대로,
// 못 알아본 파일은 몇 개인지만 알린다.

/** 서류 종류 — 공고 글(doc)과 파일 이름(file)을 같은 열쇠로 맞춘다. */
export type DocKey =
  | "bizReg" | "bizRegCert" | "corpReg" | "realReg" | "smeCert" | "taxNat" | "taxLocal" | "insPaid" | "insList"
  | "fin" | "incomeTax" | "incomeCert" | "vatCert" | "vatReturn" | "idCard" | "resident" | "family" | "bank" | "balance"
  | "lease" | "sealCert" | "factory" | "bylaws" | "holders" | "patent" | "venture" | "innobiz" | "mainbiz" | "lab" | "iso"
  | "export" | "quote" | "payroll" | "labor" | "withhold" | "taxInvoice" | "farm" | "land" | "building" | "plan";

interface DocKind {
  key: DocKey;
  /** 한 줄에 여러 종류가 적혔을 때 나눠 쓰는 이름. */
  label: string;
  /** 공고 서류 글에서 알아보는 모양 — 띄어쓰기를 뺀 글에 댄다. */
  doc: RegExp;
  /** 첨부 파일 이름에서 알아보는 모양. 없으면 파일로는 알아보지 않는다(늘 받을 자료). */
  file?: RegExp;
  /** 발급일부터 이만큼(일) 지나면 다시 받는다 — 관공서 증명서와 해마다 바뀌는 자료만. */
  validDays?: number;
  /** 법인에만 있는 서류 — 개인사업자에게는 묻지 않는다. */
  corpOnly?: true;
  /** 고객에게 받는 것이 아니라 우리가 함께 쓰는 서류. */
  write?: true;
}

const REAL_ESTATE = "토지|건물|부동산|점포|주택|농지|대지|상가";
// 파일 이름에서 「냈다」는 증명만 읽는다 — 납부서·고지서·영수증은 완납증명이 아니다.
const PAID = "납세(?!고지|안내|자|의무)|완납|납부(?!서|고지|영수|할|안내|기한)";
const RETURN_OF = (tax: string, bare: string) => `(${tax}).{0,10}신고(?!.{0,4}(안내|납부영수))|(${bare})(?!.{0,10}(고지|납부|영수|안내|환급))`;
// 「공정관리」「규정 관련」「행정관청」은 정관이 아니다.
const BYLAWS = /정관(?!리|계|념|광|장|할|련|청|점|찰)/;
// 앞에 둔 종류가 먼저 읽고 그 글자를 지운다 — 「사업자등록증명」이 「사업자등록증」으로도 읽히지 않게.
const KINDS: readonly DocKind[] = [
  { key: "bizRegCert", label: "사업자등록증명", doc: /사업자?등록(사실)?증명원?|사업자등록(사실)?여부/, file: /사업자?등록(사실)?증명원?/, validDays: 90 },
  { key: "bizReg", label: "사업자등록증", doc: /사업자등록[증중]|사업자등록사본|사업자등록$|고유번호증/, file: /사업자등록[증중]|사업자등록(?!증명)|고유번호증/ },
  { key: "realReg", label: "부동산 등기부등본", doc: new RegExp(`(${REAL_ESTATE}).{0,14}등기|등기권리증`), file: new RegExp(`(${REAL_ESTATE}).{0,8}등기|등기.{0,8}(${REAL_ESTATE})|등기권리증`), validDays: 90 },
  { key: "corpReg", label: "법인 등기부등본", doc: /법인.{0,4}등기|등기사항(전부|일부)?증명|등기부|등기등본|법인등본/, file: /등기(?!우편|소포|번호|영수|발송|비용|수수료|신청|필|이전)/, validDays: 90, corpOnly: true },
  { key: "smeCert", label: "중소기업(소상공인) 확인서", doc: /중소·?(벤처)?·?(중견)?기업.{0,4}확인서|소상공인.{0,4}확인서|소기업.{0,4}확인서/, file: /중소기업.{0,6}확인서|소상공인.{0,4}확인서|소기업.{0,6}확인서/, validDays: 365 },
  { key: "insPaid", label: "4대보험 완납증명서", doc: /(4대|사회|건강|국민연금|연금|고용|산재|산업재해(보상)?)보험?료?.{0,14}(완납|납부|납입)/, file: new RegExp(`(4대|사회|건강|연금|고용|산재|산업재해(보상)?)보험?료?.{0,8}(${PAID}|납입(?!고지|영수))`), validDays: 30 },
  { key: "insList", label: "4대보험 가입자 명부", doc: /(4대|사회|건강|국민연금|고용|산재).{0,12}(가입자|명부|명단|가입(내역|증명|확인|사실)|피보험자)|가입자명부|피보험자.{0,6}(명부|목록|내역)|4대보험관련(자료|서류)/, file: /(4대|사회|건강|국민연금|고용).{0,8}(가입자|명부|가입내역|가입증명)|가입자명부|피보험자/, validDays: 90 },
  { key: "taxLocal", label: "지방세 완납증명서", doc: /지방세.{0,14}(납세|완납|납부|증명)/, file: new RegExp(`지방세.{0,8}(${PAID}|증명)|지방세$`), validDays: 30 },
  { key: "taxNat", label: "국세 완납증명서", doc: /국세.{0,14}(납세|완납|납부|증명)|납세증명|완납증명|납세사실|체납/, file: new RegExp(`국세.{0,10}(${PAID}|증명)|납세증명|완납증명|국세$`), validDays: 30 },
  { key: "vatCert", label: "부가가치세 과세표준증명", doc: /부가(가치)?세.{0,6}(과세|면세)?.{0,4}(표준|수입금액)?증명원?|과세표준.{0,4}증명원?|면세.{0,9}수입금액|매출액?.{0,4}(증명|증빙|확인)/, file: /과세표준.{0,4}증명원?|부가(가치)?세.{0,8}증명원?|면세.{0,9}수입금액/, validDays: 180 },
  { key: "vatReturn", label: "부가가치세 신고서", doc: /부가(가치)?세.{0,10}신고/, file: new RegExp(RETURN_OF("부가(가치)?세", "부가세")), validDays: 370 },
  { key: "incomeCert", label: "소득금액증명", doc: /소득금액.{0,4}증명|소득(확인)?증명/, file: /소득금액.{0,4}증명/, validDays: 180 },
  { key: "fin", label: "재무제표", doc: /재무제표|재무상태표|손익계산서|대차대조표|결산(서|보고|재무)|재무자료/, file: /재무제표|재무상태표|손익계산서|대차대조표|결산서/, validDays: 550 },
  { key: "incomeTax", label: "법인세·종합소득세 신고서", doc: /(법인세|종합소득세|종소세).{0,14}(신고|결의|과세표준)|세무조정/, file: new RegExp(`${RETURN_OF("법인세|종합소득세|종소세", "법인세|종합소득세")}|세무조정`), validDays: 550 },
  { key: "withhold", label: "원천징수이행상황신고서", doc: /원천(징수|세)|소득세징수/, file: /원천(징수|세)/, validDays: 90 },
  { key: "idCard", label: "신분증 사본", doc: /신분증|주민등록증|운전면허증/, file: /신분증|주민등록증|운전면허/ },
  { key: "resident", label: "주민등록등본(초본)", doc: /주민등록(표)?(등|초)·?초?본|주민등본|주민등록등/, file: /주민등록(표)?(등|초)·?초?본|주민등본/, validDays: 90 },
  { key: "family", label: "가족관계증명서", doc: /가족관계/, file: /가족관계/, validDays: 90 },
  { key: "bank", label: "통장 사본", doc: /통장(?!류)|계좌(개설)?(확인|사본)/, file: /통장(?!류)|계좌개설/ },
  { key: "balance", label: "잔고증명서", doc: /잔[고액]증명/, file: /잔[고액]증명/, validDays: 30 },
  { key: "lease", label: "임대차계약서", doc: /임대차|(임대|임차)계약|전대차/, file: /임대차|(임대|임차)계약|전대차/ },
  { key: "sealCert", label: "인감증명서", doc: /인감증명|본인서명사실/, file: /인감증명|본인서명사실/, validDays: 90 },
  { key: "factory", label: "공장등록증", doc: /공장등록/, file: /공장등록(?!신청)/ },
  { key: "bylaws", label: "정관", doc: BYLAWS, file: BYLAWS, corpOnly: true },
  { key: "holders", label: "주주명부", doc: /주주명부|주식등?변동상황|주주.{0,4}명세/, file: /주주명부|주식등?변동상황/, validDays: 370, corpOnly: true },
  { key: "venture", label: "벤처기업확인서", doc: /벤처(기업)?.{0,4}(확인|인증)/, file: /벤처(기업)?.{0,4}(확인|인증)/ },
  { key: "innobiz", label: "이노비즈 확인서", doc: /이노비즈|기술혁신형/, file: /이노비즈|기술혁신형|innobiz/i },
  { key: "mainbiz", label: "메인비즈 확인서", doc: /메인비즈|경영혁신형/, file: /메인비즈|경영혁신형|mainbiz/i },
  { key: "lab", label: "기업부설연구소 인정서", doc: /(부설)?연구소.{0,6}(인정|설립|등록|확인)|연구(개발)?전담부서/, file: /연구소.{0,6}(인정|설립|신고)|연구(개발)?전담부서/ },
  { key: "iso", label: "ISO 인증서", doc: /ISO/i, file: /ISO\d|ISO인증/i },
  { key: "patent", label: "특허·지식재산 등록증", doc: /특허(증|권|등록|원부|출원)|지식재산.{0,6}(증|등록|권)|실용신안|디자인등록|상표등록/, file: /특허(증|등록|원부|출원)|실용신안|디자인등록|상표등록/ },
  { key: "export", label: "수출실적증명서", doc: /수출실적|수출.{0,4}증명/, file: /수출실적/, validDays: 180 },
  { key: "quote", label: "견적서", doc: /견적/, file: /견적/ },
  { key: "taxInvoice", label: "세금계산서", doc: /세금계산서/, file: /세금계산서/ },
  { key: "payroll", label: "급여대장", doc: /(급여|임금)(대장|명세)/, file: /(급여|임금)(대장|명세)/ },
  { key: "labor", label: "근로계약서", doc: /근로계약/, file: /근로계약/ },
  { key: "farm", label: "농업경영체 등록확인서", doc: /농업경영체|농지(원부|대장)/, file: /농업경영체|농지(원부|대장)/ },
  { key: "land", label: "토지대장", doc: /토지대장|지적도|임야대장/, file: /토지대장|지적도/ },
  { key: "building", label: "건축물대장", doc: /건축물?대장/, file: /건축물?대장/ },
  { key: "plan", label: "사업계획서", doc: /(사업|연구개발|연구|수행|창업|추진|활용|실행|운영|투자|시설)계획서/, write: true },
];
const KIND = new Map(KINDS.map((kind) => [kind.key, kind]));

export const docLabelOf = (key: DocKey): string => KIND.get(key)?.label ?? key;

/** 첨부 이름 정리(ERP)가 AI 로 읽어 둔 종류 → 우리 종류. 목록에 없는 종류(기타·사진·계약서)는 이름으로 본다. */
const TYPED: Record<string, DocKey> = {
  사업자등록증: "bizReg", 사업자등록증명: "bizRegCert", 소상공인확인서: "smeCert", 중소기업확인서: "smeCert", 견적서: "quote",
  세금계산서: "taxInvoice", 부가세신고서: "vatReturn", 종합소득세신고서: "incomeTax", 법인세신고서: "incomeTax", 재무제표: "fin",
  "4대보험가입자명부": "insList", 근로계약서: "labor", 급여대장: "payroll", 신분증: "idCard", 통장사본: "bank",
  부가세과세표준증명: "vatCert", 임대차계약서: "lease",
};

/** 다른 서류를 대신할 수도 있는 자료 — 「대신 낼 수 있는지 확인」으로만 알린다(가졌다고 하지 않는다). */
const STAND_IN: Partial<Record<DocKey, readonly DocKey[]>> = {
  bizReg: ["bizRegCert"], bizRegCert: ["bizReg"], fin: ["incomeTax"], vatCert: ["vatReturn"], incomeCert: ["incomeTax"],
};

/** 비교용 글 — 한글을 붙여 쓴 꼴(NFC)로 맞추고 띄어쓰기를 뺀다. 가운뎃점 여러 모양은 「·」 하나로. */
const squash = (text: string): string => text.normalize("NFC").replace(/\s+/g, "").replace(/[ㆍ‧・․∙]/g, "·");

/** 끝말 하나를 나눠 쓴 두 서류 — 「국세·지방세 완납증명」「법인세/부가세 신고서」. tail 이 있어야 하고, 파일 이름이면 fileTail 을 본다. */
const JOINED = "(및|·|,|와|과|[/_+&])?";
const INCOME_TAX = "법인세|종합소득세|종소세";
const VAT = "부가(가치)?세";
const PAIRS: ReadonlyArray<{ side: RegExp; tail: RegExp; fileTail: RegExp; keys: ReadonlyArray<readonly [DocKey, RegExp]> }> = [
  {
    side: new RegExp(`국세${JOINED}지방세|지방세${JOINED}국세|국·지방세`), tail: /납세|완납|납부|증명|체납/, fileTail: new RegExp(`${PAID}|증명`),
    keys: [["taxNat", /국세/], ["taxLocal", /지방세/]],
  },
  {
    side: new RegExp(`(${INCOME_TAX})${JOINED}${VAT}.{0,8}신고|${VAT}${JOINED}(${INCOME_TAX}).{0,8}신고`), tail: /신고/, fileTail: /신고(?!.{0,4}(안내|납부영수))/,
    keys: [["incomeTax", new RegExp(INCOME_TAX)], ["vatReturn", new RegExp(VAT)]],
  },
];

/** 글에 든 종류 — 표 순서대로 읽고, 읽은 글자는 지워 겹쳐 읽지 않는다. 끝말 하나를 나눠 쓴 두 서류(PAIRS)는 둘 다. */
function kindsIn(text: string, side: "doc" | "file"): DocKey[] {
  let rest = squash(text);
  const whole = rest;
  const found: Array<{ key: DocKey; at: number }> = [];
  for (const kind of KINDS) {
    const re = kind[side];
    if (!re) continue;
    const hit = re.exec(rest);
    if (!hit) continue;
    found.push({ key: kind.key, at: hit.index });
    // 읽은 글자는 같은 길이의 빗금으로 덮는다 — 뒤 종류의 자리가 어긋나지 않는다.
    rest = `${rest.slice(0, hit.index)}${"|".repeat(hit[0].length)}${rest.slice(hit.index + hit[0].length)}`;
  }
  for (const pair of PAIRS) {
    if (!pair.side.test(whole) || !(side === "doc" ? pair.tail : pair.fileTail).test(whole)) continue;
    for (const [key, word] of pair.keys) {
      const at = Math.max(0, whole.search(word));
      const had = found.find((f) => f.key === key);
      if (had) had.at = at;
      else found.push({ key, at });
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.key);
}

/** 필요한 자료 한 줄. */
export interface RequiredDoc {
  label: string;
  /** 알아본 종류 — 비면 못 알아본 서류다(파일과 맞추지 않는다). 여럿이면 하나만 있어도 된다(「또는」). */
  keys: DocKey[];
  /** customer=고객에게 받는 자료, write=함께 작성할 서류, notice=공고에 적힌 제출 안내. */
  by: "customer" | "write" | "notice";
  /** 늘 내는 서류가 아닐 때의 조건(「해당할 때만」·「선정 뒤 제출」·「태양광」). 없으면 "". */
  when: string;
  /** 법인만·개인사업자만 내는 서류. */
  only?: "corp" | "sole";
}

// 고객이 아니라 다른 회사가 내는 서류 — 우리가 가진 고객 파일과 맞추면 안 된다.
const OTHER_PARTY = /시공(업체|사|기업)|공급(업체|기업|사)|수행(기관|업체)|판매(업체|처|사)|제조(업체|사)|도입업체|거래처|수입자|바이어|대리인|보증인|임대인|참여(기업|기관)|공동기관|컨소시엄|매도인|근로자|재직자|신규채용|채용자|청년|교육생|수혜/;
const OTHER_PERSON = /^(근로자|신규채용자?|채용자|참여자|교육생|거주자)(용|분)?$/;
const WRITE = /신청서|신청양식|동의서|확약서|서약서|각서|협약서|사용인감계|위임장|체크리스트|진단표|점검표|소개서|계획서|청구서|의향서|조사표|설문|별지|서식|양식|이력서|선언서|요약서|제안서|현황표|보고서|발표자료|명세표|내역표|신고서식|공문|기획안|이용(제공)?동의/;
const NOTICE = /^(그밖|그외|기타|※)|추가(로)?(필요)?(한)?서류|(필요하다고|필요로|인정하는|요구하는|요청하는).{0,12}(서류|자료)|홈페이지|누리집|참조|참고|문의|별도안내|공고문|공고(를|에)?확인/;
const FORM_REF = /^(별지|서식|양식|붙임|별첨|첨부|필수|공통|제출|사본|원본|pdf|택1|각\d+부|\d+부)|^\d+$/i;
const AFTER = /선정(후|이후|시|기업|자)|선정된(후|경우|기업|업체|자)|협약(후|시|체결)|사후제출|정산(서류|자료|시|때)|(완료|종료)(후|시|보고)|지급(신청|심사|청구|시)|청구시/;
/** 조건을 말하는 마디인가 — 「해당 시」「임차한 경우」「벤처기업에 한함」. 「갱신의 경우 3년」처럼 뒤에 다른 말이 오면 조건이 아니다. */
const COND_START = /^(해당(시|자|기업|업체|사항|하는|되는|될)|필요시|필요한경우|선택|희망|보유시|가점|우대)/;
const COND_END = /((?<![표도게제실개명고일즉동다역])시|경우|때|한함|한하여|한정|해당자?|(해당|있는|희망|보유)(기업|업체|자)|소지자|선택|가점|우대)(만|에만)?(필수)?(제출|첨부|작성)?$|(생략|불필요|불요|면제)(가능)?$/;
const GENERIC_HEAD = /^(공통|필수|선택|신청인|신청자|신청|기본|본인확인필요)?(제출|구비|필요|첨부|신청|준비)?(서류|자료)?(목록|안내|명)?$/;
/** 갈래 이름이지만 조건은 아닌 것 — 신청하는 기업이면 늘 낸다. */
const EVERYONE = /^(신청)?(기업|업체|사업자|기관|회사|사업주)$|공통/;
// 한 글자 끝말은 서류에 쓰는 꼴만 — 「공장」「직원」「내부」「기본」「대표」「연도」를 서류로 읽지 않는다.
const DOC_TAIL = new RegExp(
  "(" +
    [
      "(?<![부순])서", "(?<![검실])증", "(?:등|초|사|원|견|정|부)본", "(?:명|장|원|기|록|석|관리)부", "(?:증명|확인|신청|사실)원", "(?<![대목발])표",
      "(?:통|대|도|위임|임명|표창|상|위촉|추천|초청|송|훈|졸업)장", "인감계", "(?:지|치|감|약|계|면|조|통|적|로|직|공정)도", "서류", "자료",
      "증명", "증빙", "확인", "도면", "내역", "명세", "근거", "실적", "사진", "사진대지", "이력", "목록", "리스트", "명단", "현황", "고지", "결과", "허가",
      "필증", "증권", "공보", "규정", "회의록", "명함", "브로셔", "카탈로그", "카달로그", "포트폴리오", "홍보물", "HACCP",
    ].join("|") +
    ")$",
  "i",
);
/** 서류 이름 뒤에 붙는 말 — 떼고 끝말을 본다. */
const TAIL_WORDS = /(등|각?\d*부|각?\d+(매|장|통|개)|일체|첨부|포함|사본|원본|제출|필수)+$/;

/** 서류 이름처럼 끝나는 글인가(띄어쓰기를 뺀 글). */
const namesDoc = (flat: string): boolean => {
  const bare = flat.replace(/["'”’」』)\]]+$/, "").replace(TAIL_WORDS, "");
  return bare.length >= 2 && DOC_TAIL.test(bare);
};

const MAX_DOCS = 60;
const MAX_LABEL = 160;

/** 줄 앞 번호·기호와 끝의 부수(「1부」)를 뗀다. */
function trimMarks(line: string): string {
  return line
    .replace(/^[\s○●◦∙•·▪■□◆◇▶▷►☞✓✔※❍￭*\-–—~,\])）】>]+/, "")
    // 「①이 없으면 …」의 ①은 줄 번호가 아니라 앞 서류를 가리킨다.
    .replace(/^[①-⑳](?:이|가)\s+(?=(?:다\s*|모두\s*)?없)/, "위 서류가 ")
    .replace(/^(?:[①-⑳]|\(?\d{1,2}\s*[.)](?!\d)|\d{1,2}(?=[가-힣])(?!\d*(?:대|개|년|인|차|월|부|종))|\(?[가-하]\s*[.)])\s*/, "")
    .replace(/^[\s○◦∙•·\-–]+/, "")
    .replace(/[\s,;.]+$/, "")
    .replace(/\s*(?:각\s*)?\d{1,2}\s*부$/, "")
    .replace(/[\s,;.]+$/, "")
    .trim();
}

/** 괄호 안 글을 떼어 낸다 — 바깥 글(main)과 괄호 글들. */
function splitParens(text: string): { main: string; parens: string[] } {
  const parens: string[] = [];
  let main = text;
  for (let i = 0; i < 6; i += 1) {
    const next = main.replace(/[(（[<]([^()（）[\]<>]*)[)）\]>]/, (_, inner: string) => {
      parens.push(inner.trim());
      return " ";
    });
    if (next === main) break;
    main = next;
  }
  return { main: main.replace(/[(（[].*$/, (tail) => (parens.push(tail.slice(1).trim()), "")).replace(/\s+/g, " ").trim(), parens };
}

/** 조건 글 → 화면에 쓸 짧은 말. 조건이 아니면 "". */
function whenOf(text: string): string {
  const flat = squash(text);
  if (!flat || FORM_REF.test(flat)) return "";
  if (AFTER.test(flat)) return "선정 뒤 제출";
  if (flat.split(/[,，:：;]/).some((part) => COND_START.test(part) || COND_END.test(part))) return text.length <= 24 ? text : "해당할 때만";
  return "";
}

// 뒤에 가르는 말이 있어야 한다 — 「법인등기부등본」「법인명 통장」은 갈래가 아니다.
const SIDE = /^(법인|개인)(?:사업자|기업|회사)?(?:(?:만|의?경우|[인일]경우|은|는|에?한함|용|해당시?|[:：,])(?:[:：,]|해당시?|제출|필수)*|$)(.*)$/;

/** 「법인만」·「개인사업자의 경우 주민등록등본」 → 어느 쪽 사업자 이야기인지와 그 뒤 글. 아니면 null. */
function sideOf(text: string): { only: NonNullable<RequiredDoc["only"]>; rest: string } | null {
  const hit = SIDE.exec(squash(text));
  return hit ? { only: hit[1] === "법인" ? "corp" : "sole", rest: hit[2] } : null;
}

const onlyOf = (text: string): RequiredDoc["only"] => {
  const side = sideOf(text);
  return side && !side.rest ? side.only : undefined;
};

/** 쉼표·「및」으로 이어진 여러 서류를 나눈다 — 나눈 조각이 모두 서류 이름일 때만(「개인정보 수집 및 이용 동의서」는 그대로). */
function splitList(line: string): string[] {
  const joined = line.replace(/(등|초)\s*[,，/]\s*((?:등|초)본)/g, "$1·$2");
  return splitBy(joined, /^,\s*/).flatMap((part) => splitBy(part, /^(?:\s+및\s+|\s*\+\s*|\s+그리고\s+)/));
}

function splitBy(line: string, cutRe: RegExp): string[] {
  // 괄호 안은 나누지 않는다.
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if ("(（[".includes(ch)) depth += 1;
    else if (")）]".includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const cut = cutRe.exec(line.slice(i));
      if (cut) {
        parts.push(line.slice(from, i));
        i += cut[0].length - 1;
        from = i + 1;
      }
    }
  }
  parts.push(line.slice(from));
  const named = parts.map((p) => p.trim()).filter(Boolean);
  if (named.length < 2) return [line];
  const isDoc = (part: string) => {
    const main = squash(splitParens(trimMarks(part)).main);
    return main.length <= 40 && (kindsIn(main, "doc").length > 0 || namesDoc(main));
  };
  return named.every(isDoc) ? named : [line];
}

const HEAD = /^[[(（【<]\s*([^\])）】>]{1,20})\s*[\])）】>]\s*/;

/** 앞머리 갈래를 떼어 낸다 — 「[태양광] 공장등록증」·「(법인) 등기부등본」. 뜻 없는 앞머리(「[필수]」·「[서식 3]」)는 떼기만 한다. */
function takeHead(text: string): { text: string; group: string } {
  const head = HEAD.exec(text);
  if (!head || text.length <= head[0].length + 1) return { text, group: "" };
  const inner = head[1].trim();
  const flat = squash(inner);
  const rest = trimMarks(text.slice(head[0].length)) || text;
  return { text: rest, group: FORM_REF.test(flat) || GENERIC_HEAD.test(flat) || EVERYONE.test(flat) ? "" : inner };
}

/** 갈래 이름 → 조건 글. 법인·개인 갈래는 조건이 아니라 only 로 싣는다. */
const groupWhen = (group: string): string => (!group || onlyOf(group) ? "" : whenOf(group) || group);

/** 서류 글 한 조각 → 필요한 자료. 한 조각에 종류가 여럿이면 종류마다 한 줄(「또는」이면 한 줄에 함께). line 은 그 조각이 든 줄 전체. */
function docsOfPart(raw: string, group: string, line: string): RequiredDoc[] {
  const head = takeHead(trimMarks(raw));
  const text = head.text;
  if (!text) return [];
  let when = groupWhen(head.group) || groupWhen(group);
  let only = onlyOf(head.group) ?? onlyOf(group);
  const { main, parens } = splitParens(text);
  const out: RequiredDoc[] = [];
  const extras: RequiredDoc[] = [];
  for (const paren of parens) {
    const side = sideOf(paren);
    const keys = side ? kindsIn(side.rest, "doc") : [];
    if (side && keys.length) {
      // 「법인등기부등본(개인사업자: 주민등록등본)」 — 괄호 안이 다른 쪽 사업자가 낼 서류다.
      extras.push(...keys.map((key) => ({ label: docLabelOf(key), keys: [key], by: "customer" as const, when: AFTER.test(squash(paren)) ? "선정 뒤 제출" : "", only: side.only })));
    } else if (side) only = only ?? (side.rest ? undefined : side.only);
    else if (!when) when = whenOf(paren);
  }
  const flat = squash(main);
  const whole = squash(text);
  const label = text.replace(/\s+/g, " ").slice(0, MAX_LABEL);
  if (OTHER_PARTY.test(flat) || parens.some((p) => OTHER_PERSON.test(squash(p)))) {
    const by = WRITE.test(flat) ? "write" : "customer";
    out.push({ label, keys: [], by, when, only });
  } else {
    // 「납세증명서(국세·지방세)」 — 두 세금이 괄호 안에 있으면 함께 읽는다.
    const inMain = kindsIn(parens.some((p) => /국세/.test(p) && /지방세/.test(p)) ? text : main, "doc");
    // 「재무제표(또는 부가세 신고서)」 — 괄호 안이 대신 낼 서류다.
    // 「매출액 증빙서류(재무제표 또는 부가세 증명)」 — 바깥이 뭉뚱그린 이름이면 괄호 안이 모두 대신 낼 수 있는 예시다.
    const loose = /(증빙|입증|확인|증명)(서류|자료)$|증빙$/.test(flat);
    const instead = parens.filter((p) => loose || /^(또는|혹은)/.test(squash(p))).flatMap((p) => kindsIn(p, "doc"));
    // 바깥 글로 못 알아보면 괄호 안 예시(「소상공인 증빙(부가세 증명 또는 소득금액증명 등)」)로 — 예시는 하나만 있으면 된다.
    const inParens = inMain.length === 0 && !WRITE.test(flat) ? kindsIn(parens.filter((p) => !onlyOf(p)).join(" , "), "doc") : [];
    const nearPlace = !/법인/.test(flat) && (PLACE.test(flat) || BUILDING.test(squash(line)));
    const keys = [...new Set([...(inMain.length ? inMain : inParens), ...instead])].map((key) => (key === "corpReg" && nearPlace ? "realReg" : key));
    const either = inParens.length > 0 || instead.length > 0 || /택1|중1|중하나/.test(whole) || /또는|혹은|\//.test(flat.replace(BOTH, ""));
    const form = parens.some((p) => /별지|서식|양식/.test(squash(p)));
    const writes = keys.some((key) => KIND.get(key)?.write) || (WRITE.test(flat) && !DOC_FIRST.test(flat)) || (!keys.length && form);
    if (writes) out.push({ label, keys: [], by: "write", when, only });
    else if (!keys.length) out.push({ label, keys: [], by: NOTICE.test(whole) || flat.length > 70 || !namesDoc(flat) ? "notice" : "customer", when, only });
    else {
      // 종류로 나눠 적으면 못 알아본 것이 사라진다 — 쉼표 사이 나머지를 글자 그대로 남긴다.
      const parts = main.split(/[,，]/).map((part) => trimMarks(part));
      const rest = parts.filter((part) => (namesDoc(squash(part)) || squash(part).length >= 4) && !kindsIn(part, "doc").length);
      const split = !either && (keys.length > 1 || rest.some((part) => namesDoc(squash(part))));
      if (!split) out.push({ label, keys, by: "customer", when, only });
      else out.push(...keys.map((key) => ({ label: docLabelOf(key), keys: [key], by: "customer" as const, when, only })));
      if (split) out.push(...rest.map((part) => ({ label: part.slice(0, MAX_LABEL), keys: [], by: WRITE.test(squash(part)) ? ("write" as const) : namesDoc(squash(part)) ? ("customer" as const) : ("notice" as const), when, only })));
    }
  }
  // 바깥 서류가 법인용이고 괄호가 개인용이면 바깥은 법인만.
  if (extras.some((e) => e.only === "sole")) for (const doc of out) doc.only = doc.only ?? "corp";
  return [...out, ...extras];
}

// 작성 서류 낱말이 들어 있어도 관공서·세무 서류인 것 — 「법인세 신고서」「임대차계약서(별지)」.
const DOC_FIRST = /신고서|등록증|등록원부|증명서|확인서$|등기부|계약서$|성적서|시험성적|감사보고서|신용평가/;

// 이 말 곁의 「등기부등본」은 법인 등기가 아니라 부동산 등기다.
const PLACE = /점포|사업장|토지|건물|부동산|소유|권리|임차|부지/;
const BUILDING = /건축물?대장|토지대장|토지.{0,4}건물|부동산|매매계약|전세계약/;
/** 빗금으로 이었어도 「하나만」이 아니라 둘 다인 것. */
const BOTH = /국세\/지방세|지방세\/국세|(법인세|종합소득세|종소세)\/부가|부가(가치)?세\/(법인|종합소득|종소)세/g;

const BY_OFFICE = /공무원.{0,6}확인.{0,8}서류|신청인?미제출서류|담당자확인서류/;
const EMPTY_DOC = /^(없음|해당(사항)?없음|구비서류없음|제출서류없음|불필요|별도(서류)?없음|-)\.?$/;

/** 이 글이 「낼 서류가 없다」는 뜻인가. 빈 글은 아니다(모름). */
export const saysNoDocs = (text: string): boolean => EMPTY_DOC.test(squash(text).replace(/^[○◦·-]+/, ""));

const MARK_AT = /\s+(?=(?:[①-⑳]|\d{1,2}\.\s?(?=[가-힣(["「])|[○●◦∙•▪■□◆❍￭]\s?)\S)/g;

/** 줄 안의 번호·기호마다 나눈다 — 괄호 안 번호(「세부조건 ①, ② 해당 시」)로는 나누지 않는다. */
function splitMarks(line: string): string[] {
  const hidden = line.replace(/[(（[][^()（）[\]]*[)）\]]/g, (paren) => "#".repeat(paren.length));
  const out: string[] = [];
  let from = 0;
  for (const cut of hidden.matchAll(MARK_AT)) {
    out.push(line.slice(from, cut.index));
    from = cut.index + cut[0].length;
  }
  return [...out, line.slice(from)];
}

const TAG = /<!--[\s\S]*?-->|<\/?(?:a|abbr|b|big|blockquote|body|br|center|code|col|colgroup|dd|del|div|dl|dt|em|font|h[1-6]|hr|html|i|iframe|img|input|ins|label|li|ol|p|pre|s|script|small|span|strike|strong|style|sub|sup|table|tbody|td|tfoot|th|thead|tr|u|ul|[a-z]+:[a-z]+)(?:\s[^>]*)?\/?>/gi;

/** HTML 꾸밈만 걷는다 — 「<개인사업자>」처럼 꺾쇠로 쓴 우리말은 글이라 남긴다. */
export const dropHtmlTags = (text: string): string => text.replace(TAG, " ");

/** 줄 글(보조금24 구비서류) → 줄 목록. 한 줄에 번호가 여럿이면 번호마다 나눈다. */
function linesOf(text: string): string[] {
  return dropHtmlTags(text.replace(/<br\s*\/?>/gi, "\n"))
    .split(/\r?\n/)
    .flatMap(splitMarks)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** 「갈래: 서류, 서류」의 앞말 → 조건으로 보일 갈래 이름. 뜻 없는 앞말(「제출서류」)은 "", 앞말이 서류 이름이면 null(나누지 않는다). */
function groupOf(lead: string): string | null {
  const { main, parens } = splitParens(lead);
  const flat = squash(main);
  const when = parens.map(whenOf).find(Boolean) ?? "";
  if (GENERIC_HEAD.test(flat) || EVERYONE.test(flat) || /(서류|자료)$/.test(flat)) return when || whenOf(main);
  if (kindsIn(main, "doc").length) return null;
  return when || main;
}

/**
 * 공고의 서류 글(목록 또는 줄 글) → 필요한 자료 목록. 같은 종류·같은 이름은 한 번만, 공고에 적힌 순서대로.
 * 끝이 「:」인 짧은 줄은 그 아래 줄들의 갈래 이름이다(「근로자 융자:」).
 */
export function parseRequiredDocs(source: readonly string[] | string): RequiredDoc[] {
  const lines = typeof source === "string" ? linesOf(source) : source.flatMap((line) => (typeof line === "string" ? linesOf(line) : []));
  const out: RequiredDoc[] = [];
  const seen = new Set<string>();
  let group = "";
  let byOffice = false;
  const heads: string[] = [];
  const push = (found: RequiredDoc) => {
    const doc: RequiredDoc = byOffice ? { label: found.label, keys: [], by: "notice", when: "담당 기관이 직접 확인" } : found;
    // 「우대기업 증빙(수출실적증명, 창업기업확인서)」처럼 여러 서류를 묶은 줄은 앞에 같은 종류가 있어도 남긴다.
    const single = doc.keys.length === 1 && doc.label.split(/[,，:：()（）]/).filter((part) => kindsIn(part, "doc").length > 0 || namesDoc(squash(part))).length < 3;
    const mark = `${single ? doc.keys[0] : squash(doc.label)}|${doc.only ?? ""}`;
    if (!seen.has(mark)) {
      seen.add(mark);
      if (out.length < MAX_DOCS) out.push(doc);
    } else if (!doc.when) {
      // 같은 서류가 조건 없이도 나오면 늘 내는 서류다.
      for (const same of out) if (same.when && same.keys.length === 1 && same.keys[0] === doc.keys[0] && same.only === doc.only) same.when = "";
    }
  };
  for (const line of lines) {
    const bare = trimMarks(line);
    if (!bare || saysNoDocs(bare)) continue;
    if (/^\s*※/.test(line)) {
      push({ label: bare.replace(/\s+/g, " ").slice(0, MAX_LABEL), keys: [], by: "notice", when: "" });
      continue;
    }
    const heading = /^(.{1,30}?)\s*[:：]\s*$/.exec(bare)?.[1] ?? (/^[<[【(][^>\]】)]{1,20}[>\]】)]$/.test(bare) ? bare.slice(1, -1) : "");
    // 「공무원 확인가능 서류(신청인 미제출 서류)」 아래는 고객이 내지 않는 서류다.
    if (BY_OFFICE.test(squash(bare)) && squash(bare).length <= 40) {
      byOffice = true;
      group = "";
      continue;
    }
    // 「신청인 제출 서류(본인 확인 필요)」 — 괄호를 떼면 뜻 없는 머리글이다. 괄호에 서류가 적혀 있으면 그 서류를 읽는다.
    const titled = splitParens(bare);
    const listHead = titled.parens.length > 0 && /서류|자료/.test(titled.main) && GENERIC_HEAD.test(squash(titled.main));
    const inHead = listHead
      ? titled.parens.flatMap((p) => p.split(/[,，]/)).map((p) => p.trim()).filter((p) => kindsIn(p, "doc").length > 0 || namesDoc(squash(p)))
      : [];
    if (listHead && !inHead.length) {
      byOffice = false;
      group = titled.parens.find((p) => onlyOf(p) || whenOf(p)) ?? "";
      heads.push(bare);
      // 「신청서류(팀별 압축 파일 하나로 제출)」 — 서류는 아니지만 낼 때 지킬 말이다.
      const tip = titled.parens.some((p) => squash(p).length >= 8 && !FORM_REF.test(squash(p)) && !onlyOf(p) && !whenOf(p));
      if (tip) push({ label: bare.replace(/\s+/g, " ").slice(0, MAX_LABEL), keys: [], by: "notice", when: "" });
      continue;
    }
    if (heading || GENERIC_HEAD.test(squash(bare))) {
      const flat = squash(heading);
      byOffice = false;
      group = !heading || GENERIC_HEAD.test(flat) || EVERYONE.test(flat) || /서류$/.test(flat) ? "" : heading.trim();
      continue;
    }
    // 「공통: 신청서, 사업자등록증」 — 앞말은 갈래로 보고 뒤만 읽는다.
    const lead = /^((?:[^:：,()]|\([^()]*\)){1,40})(?<!\d)[:：](?!\/\/)\s*(\S.*)$/.exec(bare);
    const lineGroup = lead ? groupOf(lead[1]) : group;
    const body = inHead.length ? inHead.join(", ") : lead && lineGroup !== null ? lead[2] : bare;
    // 줄 앞머리 갈래는 쉼표로 나눈 모든 서류에 붙는다.
    const head = takeHead(trimMarks(body));
    for (const part of splitList(head.text)) {
      for (const doc of docsOfPart(part, head.group || (lineGroup ?? group), head.text)) push(doc);
    }
  }
  // 「신청서류(첨부양식 포함)」 한 줄뿐인 공고 — 머리글로 버리면 아무것도 안 남으니 적힌 대로 보인다.
  byOffice = false;
  if (!out.length) for (const head of heads) for (const doc of docsOfPart(head, "", head)) push(doc);
  return out;
}

const basic = (key: DocKey, label = docLabelOf(key)): RequiredDoc => ({ label, keys: [key], by: "customer", when: "" });

/** 공고에 서류 목록이 없을 때 먼저 챙길 기본 서류 — 화면은 「공고에 적힌 목록이 아님」을 함께 알려야 한다. */
export function basicDocs(category: string): RequiredDoc[] {
  const docs = [
    basic("bizReg"), basic("corpReg"), basic("smeCert"), basic("taxNat"), basic("taxLocal"),
    basic("fin", "재무제표(최근 3년)"), basic("insList"),
  ];
  return category === "정책자금" ? [...docs, basic("vatCert"), basic("lease", "사업장 임대차계약서")] : docs;
}

/* ───────── 업체 첨부 ───────── */

/** 업체 첨부 하나 — 이름은 필수, 나머지는 앱이 아는 만큼. */
export interface HeldFile {
  url: string;
  name: string;
  /** 첨부함 갈래(「재무제표」·「사업자등록증」·「리포트」). */
  category?: string;
  /** 첨부 이름 정리가 읽어 둔 종류. */
  docType?: string;
  /** 서류에 적힌 날짜 YYYYMMDD. */
  docYmd?: string;
  /** 올린 날 YYYYMMDD. */
  uploadedYmd?: string;
  /** 다른 회사 서류로 표시된 파일·시스템이 만든 파일 — 맞추지 않는다. */
  otherCompany?: boolean;
  system?: boolean;
  /** 택스봇이 국세청·공공기관에서 직접 수집한 원본 서류인가. */
  fromTaxbot?: boolean;
}

// 이름에 서류 이름이 있어도 그 서류가 아닌 파일 — 통화 녹음·영상·우리가 만든 리포트와 제안서.
const OUR_FILE = /\.(m4a|mp3|mp4|wav|mov|avi|part)$|리포트|검토(결과|보고|의견)|진단보고|제안서|체크리스트|통화녹음/i;
// 우리 업무 이름 — 「경정청구_법인세신고서」는 신고서이므로 서류 이름을 먼저 읽은 뒤에 본다.
const OUR_WORK = /환급금|경정청구|수수료|고용산재신고|보험요율/;
/** 고객 서류가 아닌 파일은 「종류를 모르는 파일」 수에도 넣지 않는다. */
const isOurs = (flatName: string): boolean => OUR_FILE.test(flatName) || OUR_WORK.test(flatName);
/** 채우지 않은 양식·작성 안내 — 가진 자료로 세지 않는다. */
const NOT_FILLED = /양식|서식|예시|샘플|견본|작성(법|요령|방법|안내)|안내(문|서)/;

export function fileKeys(file: HeldFile, company: string): DocKey[] {
  const own = squash(company).replace(/주식회사|유한회사|㈜|\(주\)|（주）|\(유\)/g, "");
  const full = own.length >= 2 ? squash(file.name).split(own).join("_") : squash(file.name);
  if (OUR_FILE.test(full) || NOT_FILLED.test(full)) return [];
  const docType = squash(file.docType ?? "");
  const typed = TYPED[docType] ? [TYPED[docType]] : kindsIn(docType, "file");
  if (typed.length) return typed;
  const bareName = full.replace(/\.[A-Za-z0-9]{1,8}$/, "");
  const byName = kindsIn(bareName, "file");
  if (byName.length) return byName;
  // 택스봇이 공단에서 직접 수집한 고용·산재보험 근로자 신고 자료(고지서·영수증 제외)는 4대보험 가입자 명부 원천으로 인정한다.
  if (file.fromTaxbot === true && /고용산재신고|고용·?산재보험/.test(bareName) && !/고지|영수|납부서/.test(bareName)) {
    return ["insList"];
  }
  // 우리가 만든 자료(고용산재신고서·리포트)는 첨부함 갈래가 「재무제표」여도 그 서류가 아니다.
  if (OUR_WORK.test(full)) return [];
  const byCategory = TYPED[squash(file.category ?? "")];
  return byCategory ? [byCategory] : [];
}

const YMD = /^(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/;

/** 이름에 든 날짜(YYYYMMDD) — 마지막 것. 오늘보다 뒤면 날짜로 보지 않는다. */
function ymdInName(name: string, today: string): string {
  const all = name.normalize("NFC").match(/(?<!\d)(?:20\d{6}|20\d{2}[.\-_]\d{2}[.\-_]\d{2})(?!\d)/g) ?? [];
  const days = all.map((d) => d.replace(/\D/g, "")).filter((d) => YMD.test(d) && d <= today);
  return days[days.length - 1] ?? "";
}

const dayNumber = (ymd: string): number => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))) / 86_400_000;
const pretty = (ymd: string): string => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;

/** have=가진 자료, check=가졌지만 확인할 것, need=고객에게 받을 것(오래돼 다시 받을 것 포함), write=함께 작성, notice=공고에서 확인. */
export type DocState = "have" | "check" | "need" | "write" | "notice";
export interface DocStatus {
  /** 준비 표시를 저장하는 이름 — 한 공고 안에서 서류마다 하나이고, 가진 자료나 업체가 바뀌어도 같다. */
  docKey: string;
  label: string;
  state: DocState;
  when: string;
  /** 왜 그 상태인지(「2026-07-01 발급 — 30일이 지나 다시 받기」). 없으면 "". */
  note: string;
  file?: { name: string; url: string };
}
export interface CompanyDocs {
  items: DocStatus[];
  /** 종류를 알아보지 못한 첨부 수 — 이 안에 필요한 자료가 있을 수 있다. */
  unknownFiles: number;
}

/** 사업자번호 가운데 두 자리로 법인·개인을 가른다(81~88 법인, 01~79·90~99 개인). 80·89 는 법인도 개인도 쓰는 단체 번호라 이름을 보고, 그래도 모르면 null. */
export function isCorpCompany(bizno: string, name: string): boolean | null {
  const digits = bizno.replace(/\D/g, "");
  if (digits.length === 10) {
    const middle = Number(digits.slice(3, 5));
    if (middle >= 81 && middle <= 88) return true;
    if (middle !== 0 && middle !== 80 && middle !== 89) return false;
  }
  return /주식회사|유한회사|유한책임|㈜|\(주\)|（주）|\(유\)|농업회사법인|영농조합/.test(name) ? true : null;
}

interface Read {
  file: HeldFile;
  keys: DocKey[];
  /** 서류 날짜 — exact 면 발급일로 보고, 아니면 「늦어도 이날」이다(올린 날). */
  ymd: string;
  exact: boolean;
}

const RANK: Record<"have" | "check" | "need", number> = { have: 0, check: 1, need: 2 };

const isTooOld = (ymd: string, days: number, today: string): boolean => dayNumber(today) - dayNumber(ymd) > days;

/** `ymd` 에 받은 서류를 `today` 에도 낼 수 있는가(둘 다 YYYYMMDD). 기한이 없는 서류는 늘 낼 수 있다. */
export function docStillValid(docKey: string, ymd: string, today: string): boolean {
  const days = KINDS.find(({ key }) => key === docKey)?.validDays;
  return !days || !isTooOld(ymd, days, today);
}

/** 파일 하나가 그 종류의 서류로 지금 쓸 수 있는가. */
function judgeFile(read: Read, key: DocKey, today: string): { state: "have" | "check" | "need"; note: string } {
  const days = KIND.get(key)?.validDays;
  if (!days) return { state: "have", note: "" };
  if (!read.ymd) return { state: "check", note: "발급일을 알 수 없음 — 파일을 열어 확인" };
  if (isTooOld(read.ymd, days, today)) return { state: "need", note: `${pretty(read.ymd)} ${read.exact ? "자료" : "올린 자료"}가 있지만 오래됨 — 새로 받기` };
  return read.exact ? { state: "have", note: `${pretty(read.ymd)} 자료` } : { state: "check", note: `${pretty(read.ymd)} 올림 — 발급일 확인` };
}

/** 화면에 보일 조건 — 법인·개인 한쪽만 내는 서류면 그 말을 앞에 붙인다. */
export const shownWhen = ({ only, when }: Pick<RequiredDoc, "only" | "when">): string =>
  [only === "corp" ? "법인만" : only === "sole" ? "개인사업자만" : "", when].filter(Boolean).join(" · ");

/**
 * 필요한 자료 × 업체 첨부 → 자료마다 상태. 여러 파일이 맞으면 지금 쓸 수 있는 것, 그중 가장 새 것을 고른다.
 * 법인·개인을 알면 다른 쪽만 내는 서류는 뺀다(모르면 다 보이고 어느 쪽 서류인지 조건으로 적는다).
 */
export function matchCompanyDocs(
  docs: readonly RequiredDoc[],
  files: readonly HeldFile[],
  company: { name: string; bizno: string },
  today: string,
  /** 착수 공통 서류는 일 시작에 받아 두는 것이라, 대신하는 자료의 발급 기한을 따지지 않는다. */
  { anyAgeStandIn = false }: { anyAgeStandIn?: boolean } = {},
): CompanyDocs {
  const corp = isCorpCompany(company.bizno, company.name);
  const reads: Read[] = [];
  let unknownFiles = 0;
  for (const file of files) {
    if (file.system) continue;
    const keys = file.otherCompany ? [] : fileKeys(file, company.name);
    if (!keys.length) {
      if (!isOurs(squash(file.name))) unknownFiles += 1;
      continue;
    }
    const inDoc = file.docYmd && YMD.test(file.docYmd) ? file.docYmd : ymdInName(file.name, today);
    const upload = file.uploadedYmd && YMD.test(file.uploadedYmd) ? file.uploadedYmd : "";
    reads.push({ file, keys, ymd: inDoc || upload, exact: !!inDoc });
  }
  const best = (keys: readonly DocKey[]) => {
    let top: { state: "have" | "check" | "need"; note: string; read: Read; key: DocKey } | null = null;
    for (const read of reads) {
      for (const key of keys) {
        if (!read.keys.includes(key)) continue;
        const judged = { ...judgeFile(read, key, today), read, key };
        if (!top || RANK[judged.state] < RANK[top.state] || (judged.state === top.state && judged.read.ymd > top.read.ymd)) top = judged;
      }
    }
    return top;
  };
  const items: DocStatus[] = [];
  const used = new Map<string, number>();
  for (const doc of docs) {
    // 업체에 안 맞아 빼는 서류도 번호를 쓴다 — 법인·개인 구분이 나중에 바뀌어도 저장한 표시가 다른 서류로 옮겨 가지 않는다.
    const kind = doc.keys.length > 0 ? [...doc.keys].sort().join("|") : squash(doc.label);
    const nth = (used.get(kind) ?? 0) + 1;
    used.set(kind, nth);
    if (corp !== null && doc.only && (doc.only === "corp") !== corp) continue;
    if (corp === false && doc.keys.length > 0 && doc.keys.every((key) => KIND.get(key)?.corpOnly)) continue;
    const base = { docKey: nth === 1 ? kind : `${kind}#${nth}`, label: doc.label, when: corp === null ? shownWhen(doc) : doc.when };
    if (doc.by !== "customer") {
      items.push({ ...base, state: doc.by, note: "" });
      continue;
    }
    const hit = best(doc.keys);
    if (hit && hit.state !== "need") {
      items.push({ ...base, state: hit.state, note: hit.note, file: { name: hit.read.file.name, url: hit.read.file.url } });
      continue;
    }
    const standIn = best(doc.keys.flatMap((key) => STAND_IN[key] ?? []));
    if (standIn && (standIn.state !== "need" || (anyAgeStandIn && !hit))) {
      // 택스봇이 국세청에서 직접 수집한 정식 상위 서류(사업자등록증명→사업자등록증, 법인세·종소세 신고서→재무제표, 부가세 신고서→부가세 과세표준증명)는 보유(have)로 인정한다.
      const taxbotDirect =
        standIn.read.file.fromTaxbot === true &&
        standIn.state === "have" &&
        ((doc.keys.includes("bizReg") && standIn.key === "bizRegCert") ||
          (doc.keys.includes("fin") && standIn.key === "incomeTax") ||
          (doc.keys.includes("vatCert") && standIn.key === "vatReturn"));
      items.push({
        ...base,
        state: taxbotDirect ? "have" : "check",
        note: taxbotDirect
          ? `${docLabelOf(standIn.key)}(택스봇) 보유${standIn.note ? ` · ${standIn.note}` : ""}`
          : `${docLabelOf(standIn.key)} 있음 — 담당 기관에 대신 낼 수 있는지 확인`,
        file: { name: standIn.read.file.name, url: standIn.read.file.url },
      });
      continue;
    }
    items.push(hit ? { ...base, state: "need", note: hit.note, file: { name: hit.read.file.name, url: hit.read.file.url } } : { ...base, state: "need", note: "" });
  }
  return { items, unknownFiles };
}

/** 업체 줄에 보일 수 — 조건이 붙은 서류(「해당할 때만」)는 따로 세어 「받을 자료」를 부풀리지 않는다. */
export function docCounts(docs: Pick<CompanyDocs, "items">): { have: number; check: number; need: number; needIf: number; write: number } {
  const count = (test: (item: DocStatus) => boolean) => docs.items.filter(test).length;
  return {
    have: count((i) => i.state === "have"),
    check: count((i) => i.state === "check"),
    need: count((i) => i.state === "need" && !i.when),
    needIf: count((i) => i.state === "need" && !!i.when),
    write: count((i) => i.state === "write"),
  };
}
