import { describe, expect, it } from "vitest";
import {
  basicDocs, docCounts, docLabelOf, fileKeys, isCorpCompany, matchCompanyDocs, parseRequiredDocs, saysNoDocs,
  type HeldFile, type RequiredDoc,
} from "./required-docs";

const TODAY = "20261223";
/** 읽은 결과를 짧은 글로 — 「담당:종류」 뒤에 <조건>{법인·개인}. */
const read = (source: string[] | string): string[] =>
  parseRequiredDocs(source).map((d) => `${d.by}:${d.keys.join("/") || d.label}${d.when ? `<${d.when}>` : ""}${d.only ? `{${d.only}}` : ""}`);
const file = (name: string, more: Partial<HeldFile> = {}): HeldFile => ({ url: `/api/upload/${name}`, name, ...more });
const corp = { name: "주식회사 가나", bizno: "123-81-12345" };
const sole = { name: "가나상회", bizno: "123-01-12345" };
const doc = (keys: RequiredDoc["keys"], more: Partial<RequiredDoc> = {}): RequiredDoc => ({ label: keys.map(docLabelOf).join("·"), keys, by: "customer", when: "", ...more });

describe("parseRequiredDocs — 공고의 서류 글 읽기", () => {
  it.each<[string, string[] | string, string[]]>([
    ["하나의 끝말을 나눠 쓴 두 세금은 두 서류", ["국세·지방세 완납증명서 각 1부"], ["customer:taxNat", "customer:taxLocal"]],
    ["빗금으로 이은 두 세금도 둘 다", ["국세/지방세 완납증명서(한국 국적자)"], ["customer:taxNat", "customer:taxLocal"]],
    ["괄호 안의 두 세금도 둘 다", ["납세증명서(국세, 지방세)"], ["customer:taxNat", "customer:taxLocal"]],
    ["「사업자등록증명」은 「사업자등록증」이 아니다", ["사업자등록증명원 1부"], ["customer:bizRegCert"]],
    ["「또는」이면 한 줄에 함께", ["재무제표 또는 부가가치세과세표준증명원(2023년~2025년)"], ["customer:fin/vatCert"]],
    ["뭉뚱그린 이름의 괄호 안은 모두 대신 낼 수 있는 예시", ["매출액 증빙서류(재무제표 또는 부가세과세표준증명원)"], ["customer:vatCert/fin"]],
    ["쉼표로 이은 서류는 따로", ["공통: 신청서, 사업자등록증, 통장사본"], ["write:신청서", "customer:bizReg", "customer:bank"]],
    ["하나의 서류 이름 속 「및」은 나누지 않는다", ["개인정보 수집 및 이용 동의서"], ["write:개인정보 수집 및 이용 동의서"]],
    ["앞머리 갈래는 나눈 모든 서류에 붙는다", ["[태양광] 공장등록증, 건축물대장"], ["customer:factory<태양광>", "customer:building<태양광>"]],
    ["뜻 없는 앞머리는 조건이 아니다", ["[필수] 중소기업확인서", "(신청기업) 정관"], ["customer:smeCert", "customer:bylaws"]],
    ["법인·개인이 내는 서류가 다르다", ["법인등기부등본(개인사업자: 주민등록등본)(선정 후)"], ["customer:corpReg<선정 뒤 제출>{corp}", "customer:resident{sole}"]],
    ["「법인명」은 법인 갈래가 아니다", ["통장사본(법인명 또는 개인사업자 상호와 같은 수취인만)"], ["customer:bank"]],
    ["괄호가 그 서류를 바꾸지 않으면 조건이 아니다", ["국세 완납증명서(개인사업자의 경우 대표자에 관한 납부증명원)"], ["customer:taxNat"]],
    ["기간을 말하는 「경우」는 조건이 아니다", ["재무제표(갱신의 경우 3년)"], ["customer:fin"]],
    ["조건 괄호", ["벤처기업확인서(해당 시)", "여성기업확인서(대표자가 여성인 경우)"], ["customer:venture<해당 시>", "customer:여성기업확인서(대표자가 여성인 경우)<대표자가 여성인 경우>"]],
    ["건축물대장 곁의 등기는 부동산 등기", ["건축물대장 및 등기부등본"], ["customer:building", "customer:realReg"]],
    ["다른 회사 서류는 고객 파일과 맞추지 않는다", ["시공업체 사업자등록증"], ["customer:시공업체 사업자등록증"]],
    ["서류가 아닌 안내", ["그 밖에 도지사가 필요하다고 인정하는 서류", "지원 사업에 따라 상이"], ["notice:그 밖에 도지사가 필요하다고 인정하는 서류", "notice:지원 사업에 따라 상이"]],
    ["서식이 정해진 확인서는 함께 작성", ["대출상담확인서(서식 5)"], ["write:대출상담확인서(서식 5)"]],
    ["나눌 수 없는 줄도 못 알아본 것을 잃지 않는다", ["(생산자금) 공장등록증, 재무제표, 기대효과"], ["customer:factory<생산자금>", "customer:fin<생산자금>", "notice:기대효과<생산자금>"]],
    ["나눌 수 없는 줄의 짧은 서류 이름도 남긴다", ["공장등록증, 재무제표, 시방서, 배치도, 도면, 기대효과"], ["customer:factory", "customer:fin", "customer:시방서", "customer:배치도", "customer:도면", "notice:기대효과"]],
    ["알아본 서류가 하나뿐인 줄도 나머지 서류를 따로 적는다", ["재무제표 1부, 시방서, 기대효과"], ["customer:fin", "customer:시방서", "notice:기대효과"]],
    ["쉼표 뒤가 서류가 아니면 한 줄 그대로", ["재무제표 2023, 2024, 2025년"], ["customer:fin"]],
    ["빗금으로 이은 두 신고서는 두 서류", ["법인세/부가세 신고서"], ["customer:incomeTax", "customer:vatReturn"]],
    ["순서가 바뀌어도 두 신고서", ["부가가치세 및 종합소득세 신고서"], ["customer:vatReturn", "customer:incomeTax"]],
    ["「정관」이 든 다른 낱말은 정관이 아니다", ["공정관리 계획표", "규정 관련 자료"], ["customer:공정관리 계획표", "customer:규정 관련 자료"]],
  ])("%s", (_, source, want) => expect(read(source)).toEqual(want));

  it("줄 글의 번호·기호와 갈래 줄을 읽는다", () => {
    expect(read("○ 제출서류\n 1. 신청서 2. 사업자등록증 사본 1부\n근로자 융자:\n- 재직증명서\n- 임대차계약서(세부조건 ①, ② 해당 시)")).toEqual([
      "write:신청서", "customer:bizReg", "customer:재직증명서<근로자 융자>", "customer:lease<근로자 융자>",
    ]);
  });

  it("앞 서류를 번호로 가리키는 줄은 앞말을 잃지 않는다", () => {
    const labels = parseRequiredDocs("※ 연매출액 증빙자료\n ① 부가가치세 과세표준증명(25년분)\n ② ①이 없으면 카드매출내역 또는 현금영수증 매출내역").map((d) => d.label);
    expect(labels).toContain("위 서류가 없으면 카드매출내역 또는 현금영수증 매출내역");
    // 번호 뒤가 띄어져 있으면 줄 번호다.
    expect(parseRequiredDocs("① 이행보증보험증권").map((d) => d.label)).toEqual(["이행보증보험증권"]);
  });

  it("담당 기관이 직접 확인하는 서류는 고객에게 받지 않는다", () => {
    expect(read("신청서\n공무원 확인가능 서류(신청인 미제출 서류)\n사업자등록증")).toEqual(["write:신청서", "notice:사업자등록증<담당 기관이 직접 확인>"]);
  });

  it.each(["신청인 제출 서류(본인 확인 필요)", "본인 확인 필요 구비서류", "신청인 제출서류", "구비서류:"])("담당 기관 서류 뒤에 「%s」가 오면 다시 고객이 내는 서류다", (heading) => {
    expect(read(`공무원 확인가능 서류\n사업자등록증\n${heading}\n통장사본`)).toEqual(["notice:사업자등록증<담당 기관이 직접 확인>", "customer:bank"]);
  });

  it("머리글 한 줄뿐이면 적힌 대로 남기고, 제출 방법은 안내로 남긴다", () => {
    expect(read("신청서류(첨부양식 포함)")).toHaveLength(1);
    expect(parseRequiredDocs("신청서류 (팀별 압축 파일 하나로 제출)\n사업자등록증").map((d) => d.by)).toEqual(["notice", "customer"]);
    expect(parseRequiredDocs("신청서류 (신청서, 압축 파일 하나로 제출)").map((d) => [d.label, d.by])).toEqual([["신청서", "write"]]);
  });
  it("여러 서류를 묶은 증빙 줄은 앞에 같은 종류가 있어도 남긴다", () => {
    const docs = parseRequiredDocs("수출실적증명서\n우대기업 증빙서류(인증서 사본, 수출실적증명원, 창업기업확인서)");
    expect(docs.map((d) => d.label)).toEqual(["수출실적증명서", "우대기업 증빙서류(인증서 사본, 수출실적증명원, 창업기업확인서)"]);
    expect(parseRequiredDocs("주민등록등본\n주민등록등본(상세, 신청일 기준 7일 이내 발급)")).toHaveLength(1);
  });
  it("꺾쇠로 쓴 대상·서식 번호는 괄호처럼 읽는다", () => {
    expect(parseRequiredDocs("사실증명(총사업자등록내역) 1부 <초기창업자>").map((d) => d.by)).toEqual(["customer"]);
    expect(parseRequiredDocs("참가 확인 <서식 2>").map((d) => d.by)).toEqual(["write"]);
  });
  it("머리글 괄호에 서류 이름이 있으면 그 서류를 잃지 않는다", () => {
    expect(read("제출서류(사업자등록증, 통장사본)")).not.toEqual([]);
  });

  it("한국어 꺾쇠 글은 지우지 않고 HTML 태그만 지운다", () => {
    expect(read("<개인사업자>\n주민등록등본\n<p style=\"color:red\">통장사본</p><br/><b>정관</b>")).toEqual(["customer:resident{sole}", "customer:bank{sole}", "customer:bylaws{sole}"]);
    expect(parseRequiredDocs("<태양광> 공장등록증")).toMatchObject([{ keys: ["factory"], when: "태양광" }]);
  });

  it("같은 서류는 한 번만, 조건 없이도 나오면 늘 내는 서류", () => {
    expect(read(["사업자등록증(해당 시)", "사업자등록증 사본"])).toEqual(["customer:bizReg"]);
  });

  it("「없음」·머리글·빈 글은 서류가 아니다", () => {
    expect(read(["없음", "구비서류", "", "해당없음"])).toEqual([]);
    expect(saysNoDocs("해당없음")).toBe(true);
    expect(saysNoDocs("○ 없음")).toBe(true);
    expect(saysNoDocs("")).toBe(false);
    expect(saysNoDocs("없음(단, 신청서 제출)")).toBe(false);
  });

  it("글자가 아닌 값이 섞여도 멈추지 않는다", () => {
    expect(read([null, 3, "정관"] as unknown as string[])).toEqual(["customer:bylaws"]);
  });
});

describe("fileKeys — 첨부 이름 읽기", () => {
  it.each<[string, HeldFile, string[]]>([
    ["이름", file("가나_사업자등록증_20260701.pdf"), ["bizReg"]],
    ["풀어쓴 한글(NFD)", file("가나 임대차계약서.pdf".normalize("NFD")), ["lease"]],
    ["이름 정리가 읽어 둔 종류가 먼저", file("스캔001.pdf", { docType: "통장사본" }), ["bank"]],
    ["이름으로 모르면 첨부함 갈래", file("2025.pdf", { category: "재무제표" }), ["fin"]],
    ["우리가 만든 자료는 갈래가 재무제표여도 아니다", file("가나 고용산재신고서.pdf", { category: "재무제표" }), []],
    ["모르는 이름", file("IMG_0001.jpg"), []],
    ["통화 녹음은 이름에 서류가 있어도 아니다", file("통화녹음_사업자등록증.m4a"), []],
    ["검토 보고는 재무제표가 아니다", file("재무제표_검토보고_20261201.pdf"), []],
    ["체크리스트는 그 서류가 아니다", file("사업자등록증_체크리스트.pdf"), []],
    ["업무 이름이 붙어도 서류는 서류", file("경정청구_법인세신고서_2025.pdf"), ["incomeTax"]],
    ["공정관리표는 정관이 아니다", file("공정관리표.xlsx"), []],
    ["일정관리표는 정관이 아니다", file("일정관리표.pdf"), []],
    ["정관", file("가나 정관 사본.pdf"), ["bylaws"]],
    ["등기우편 영수증은 등기부가 아니다", file("등기우편영수증.pdf"), []],
    ["등기부", file("가나_법인등기_202612.pdf"), ["corpReg"]],
    ["부가세 고지서는 신고서가 아니다", file("부가세_고지서.pdf"), []],
    ["부가세 납부영수증은 신고서가 아니다", file("부가세 납부영수증.pdf"), []],
    ["부가세 신고서와 납부서를 묶은 파일은 신고서", file("부가세신고서_납부서.pdf"), ["vatReturn"]],
    ["법인세 고지서는 신고서가 아니다", file("법인세_고지서.pdf"), []],
    ["국세 납부고지서는 완납증명서가 아니다", file("국세 납부고지서.pdf"), []],
    ["국세 납부확인서", file("국세 납부확인서.pdf"), ["taxNat"]],
    ["보험료 납부고지서는 완납증명서가 아니다", file("고용보험료 납부고지서.pdf"), []],
    ["고용보험 완납증명서는 국세가 아니라 4대보험이다", file("고용보험료 완납증명서.pdf"), ["insPaid"]],
    ["빈 양식은 가진 자료가 아니다", file("근로계약서 양식.hwp"), []],
    ["읽어 둔 종류의 띄어쓰기가 달라도 읽는다", file("스캔002.pdf", { docType: "통장 사본" }), ["bank"]],
    ["표에 없는 읽어 둔 종류는 이름 규칙으로", file("스캔003.pdf", { docType: "국세 납세증명서" }), ["taxNat"]],
  ])("%s", (_, held, want) => expect(fileKeys(held, "주식회사 가나")).toEqual(want));

  it("상호에 든 낱말을 서류로 읽지 않는다", () => {
    expect(fileKeys(file("국세상사 메모.pdf"), "국세상사")).toEqual([]);
  });
});

describe("matchCompanyDocs — 가진 자료와 받을 자료", () => {
  const one = (docs: RequiredDoc[], files: HeldFile[], who = corp) => matchCompanyDocs(docs, files, who, TODAY).items[0];

  it("가진 파일은 가진 자료로, 없는 것은 받을 자료로", () => {
    const got = matchCompanyDocs([doc(["bizReg"]), doc(["bank"])], [file("사업자등록증.pdf")], corp, TODAY).items;
    expect(got.map((i) => [i.state, i.file?.name])).toEqual([["have", "사업자등록증.pdf"], ["need", undefined]]);
  });

  it("증명서는 발급일이 지나면 다시 받는다", () => {
    expect(one([doc(["taxNat"])], [file("국세완납증명서_20261210.pdf")])).toMatchObject({ state: "have", note: "2026-12-10 자료" });
    expect(one([doc(["taxNat"])], [file("국세완납증명서_20261101.pdf")])).toMatchObject({ state: "need", note: "2026-11-01 자료가 있지만 오래됨 — 새로 받기" });
  });

  it("올린 날만 알면 확인할 자료, 날짜를 모르면 열어 확인", () => {
    expect(one([doc(["taxNat"])], [file("국세완납증명서.pdf", { uploadedYmd: "20261220" })])).toMatchObject({ state: "check", note: "2026-12-20 올림 — 발급일 확인" });
    expect(one([doc(["taxNat"])], [file("국세완납증명서.pdf")]).state).toBe("check");
  });

  it("여러 파일이면 쓸 수 있는 것 가운데 가장 새 것", () => {
    const files = [file("국세완납증명서_20261001.pdf"), file("국세완납증명서_20261215.pdf"), file("국세완납증명서_20261201.pdf")];
    expect(one([doc(["taxNat"])], files).file?.name).toBe("국세완납증명서_20261215.pdf");
  });

  it("대신 낼 수도 있는 자료는 가졌다고 하지 않는다", () => {
    expect(one([doc(["bizRegCert"])], [file("사업자등록증.pdf")])).toMatchObject({ state: "check", note: "사업자등록증 있음 — 담당 기관에 대신 낼 수 있는지 확인" });
  });

  it("대체 자료가 오래되면 정책 서류에서는 세지 않고, 착수 공통 서류처럼 「나이 안 따짐」이면 센다", () => {
    const old = [file("사업자등록증명.pdf", { docYmd: "20260101" })];
    expect(one([doc(["bizReg"])], old)).toEqual({ docKey: "bizReg", label: "사업자등록증", state: "need", when: "", note: "" });
    expect(matchCompanyDocs([doc(["bizReg"])], old, corp, TODAY, { anyAgeStandIn: true }).items[0]).toMatchObject({ state: "check", file: { name: "사업자등록증명.pdf" } });
  });

  it("다른 회사 서류·시스템 파일은 맞추지 않는다", () => {
    const got = matchCompanyDocs([doc(["bizReg"])], [file("사업자등록증.pdf", { otherCompany: true }), file("사업자등록증2.pdf", { system: true })], corp, TODAY);
    expect(got.items[0].state).toBe("need");
    expect(got.unknownFiles).toBe(1);
  });

  it("개인사업자에게 법인 서류를 묻지 않고, 모르면 다 보인다", () => {
    const docs = [doc(["corpReg"]), doc(["resident"], { only: "sole" }), doc(["bizReg"])];
    const labels = (who: { name: string; bizno: string }) => matchCompanyDocs(docs, [], who, TODAY).items.map((i) => i.label);
    expect(labels(sole)).toEqual(["주민등록등본(초본)", "사업자등록증"]);
    expect(labels(corp)).toEqual(["법인 등기부등본", "사업자등록증"]);
    expect(labels({ name: "가나", bizno: "" })).toHaveLength(3);
  });

  it("법인인지 모르면 한쪽만 내는 서류를 「개인사업자만」으로 적고 꼭 받을 자료로 세지 않는다", () => {
    const docs = [doc(["resident"], { only: "sole" }), doc(["bizReg"])];
    const got = matchCompanyDocs(docs, [], { name: "가나", bizno: "" }, TODAY);
    expect(got.items.map((i) => i.when)).toEqual(["개인사업자만", ""]);
    expect(docCounts(got)).toMatchObject({ need: 1, needIf: 1 });
    expect(matchCompanyDocs(docs, [], sole, TODAY).items.map((i) => i.when)).toEqual(["", ""]);
  });

  it("작성 서류와 안내는 파일과 맞추지 않는다", () => {
    const got = matchCompanyDocs(parseRequiredDocs(["사업계획서", "기타 필요한 서류"]), [file("사업계획서.hwp")], corp, TODAY).items;
    expect(got.map((i) => i.state)).toEqual(["write", "notice"]);
  });

  it("조건이 붙은 서류는 받을 자료 수에 섞지 않는다", () => {
    const got = matchCompanyDocs(parseRequiredDocs(["사업자등록증", "정관", "벤처기업확인서(해당 시)", "신청서"]), [file("사업자등록증.pdf")], corp, TODAY);
    expect(docCounts(got)).toEqual({ have: 1, check: 0, need: 1, needIf: 1, write: 1 });
  });

  it("종류를 모르는 첨부 수에 통화 녹음과 우리 리포트는 넣지 않는다", () => {
    expect(matchCompanyDocs([], [file("IMG_1.jpg"), file("통화.m4a"), file("정책자금 리포트.pdf")], corp, TODAY).unknownFiles).toBe(1);
  });
});

describe("서류 이름표", () => {
  const keysOf = (docs: RequiredDoc[], files: HeldFile[], who = corp) => matchCompanyDocs(docs, files, who, TODAY).items.map((i) => i.docKey);

  it("같은 종류가 두 번 나오면 번호를 붙여 가른다", () => {
    expect(keysOf([doc(["bizReg"]), doc(["bank"]), doc(["bizReg"])], [])).toEqual(["bizReg", "bank", "bizReg#2"]);
  });

  it("종류를 모르는 서류는 이름으로, 여러 종류를 묶은 서류는 적힌 순서와 상관없이 같은 이름표를 쓴다", () => {
    const docs = parseRequiredDocs(["기술 소개 자료"]);
    expect(keysOf(docs, [])).toEqual(["기술소개자료"]);
    expect(keysOf([doc(["bank", "bizReg"])], [])).toEqual(keysOf([doc(["bizReg", "bank"])], []));
  });

  it("가진 자료가 바뀌어도, 이 업체에 안 맞아 빠진 서류가 있어도 이름표가 바뀌지 않는다", () => {
    const docs = [{ ...doc(["bizReg"]), only: "sole" as const }, doc(["bizReg"])];
    expect(keysOf(docs, [])).toEqual(["bizReg#2"]);
    expect(keysOf(docs, [file("사업자등록증.pdf")])).toEqual(["bizReg#2"]);
  });
});

describe("대신 낼 자료 안내", () => {
  it("여러 서류가 묶인 파일이면 대신할 서류의 이름을 알린다", () => {
    const { items } = matchCompanyDocs([doc(["fin"])], [file("사업자등록증_법인세신고서_20260401.pdf")], corp, TODAY);
    expect(items).toMatchObject([{ state: "check", note: "법인세·종합소득세 신고서 있음 — 담당 기관에 대신 낼 수 있는지 확인" }]);
  });

  it("택스봇에서 직접 수집한 고용산재신고서·사업자등록증명·법인세신고서·부가세신고서는 보유(have)로 인정하고, 일반 납부고지서는 제외한다", () => {
    expect(fileKeys(file("고용산재보험료 납부고지서.pdf"), "주식회사 가나")).toEqual([]);
    expect(fileKeys(file("고용산재보험 납부영수증.pdf"), "주식회사 가나")).toEqual([]);
    expect(fileKeys(file("고용산재신고서.xlsx", { fromTaxbot: true }), "주식회사 가나")).toEqual(["insList"]);
    const taxbotFiles = [
      file("고용산재신고서.xlsx", { docYmd: "20261210", fromTaxbot: true }),
      file("사업자등록증명.pdf", { docYmd: "20261210", fromTaxbot: true }),
      file("2025_법인세신고서.pdf", { docYmd: "20260331", fromTaxbot: true }),
      file("부가가치세신고서.pdf", { docYmd: "20261025", fromTaxbot: true }),
    ];
    const { items } = matchCompanyDocs([doc(["insList"]), doc(["bizReg"]), doc(["fin"]), doc(["vatCert"])], taxbotFiles, corp, TODAY);
    expect(items.map((i) => [i.docKey, i.state])).toEqual([
      ["insList", "have"],
      ["bizReg", "have"],
      ["fin", "have"],
      ["vatCert", "have"],
    ]);
  });
});

describe("법인 판정과 기본 서류", () => {
  it.each([["123-81-12345", "가나", true], ["1238812345", "가나", true], ["123-01-12345", "주식회사 가나", false], ["", "주식회사 가나", true], ["", "가나", null],
    // 80(단체)·89(종교 단체)·00 은 번호만으로 법인·개인을 못 가른다 — 이름을 보고, 그래도 모르면 모른다고 둔다.
    ["123-89-12345", "가나", null], ["123-80-12345", "가나", null], ["123-00-12345", "가나", null], ["123-80-12345", "주식회사 가나", true], ["123-99-12345", "가나", false]] as const)(
    "%s %s → %s", (bizno, name, want) => expect(isCorpCompany(bizno, name)).toBe(want),
  );
  it("정책자금은 매출·사업장 자료를 더 챙긴다", () => {
    expect(basicDocs("정책자금").map((d) => d.keys[0])).toEqual([...basicDocs("무상지원금").map((d) => d.keys[0]), "vatCert", "lease"]);
  });
});
