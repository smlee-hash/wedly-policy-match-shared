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
  ])("%s", (_, source, want) => expect(read(source)).toEqual(want));

  it("줄 글의 번호·기호와 갈래 줄을 읽는다", () => {
    expect(read("○ 제출서류\n 1. 신청서 2. 사업자등록증 사본 1부\n근로자 융자:\n- 재직증명서\n- 임대차계약서(세부조건 ①, ② 해당 시)")).toEqual([
      "write:신청서", "customer:bizReg", "customer:재직증명서<근로자 융자>", "customer:lease<근로자 융자>",
    ]);
  });

  it("담당 기관이 직접 확인하는 서류는 고객에게 받지 않는다", () => {
    expect(read("신청서\n공무원 확인가능 서류(신청인 미제출 서류)\n사업자등록증")).toEqual(["write:신청서", "notice:사업자등록증<담당 기관이 직접 확인>"]);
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
    expect(one([doc(["bizRegCert"])], [file("사업자등록증.pdf")])).toMatchObject({ state: "check", note: "사업자등록증 있음 — 대신 낼 수 있는지 확인" });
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

describe("법인 판정과 기본 서류", () => {
  it.each([["123-81-12345", "가나", true], ["1238812345", "가나", true], ["123-01-12345", "주식회사 가나", false], ["", "주식회사 가나", true], ["", "가나", null]] as const)(
    "%s %s → %s", (bizno, name, want) => expect(isCorpCompany(bizno, name)).toBe(want),
  );
  it("정책자금은 매출·사업장 자료를 더 챙긴다", () => {
    expect(basicDocs("정책자금").map((d) => d.keys[0])).toEqual([...basicDocs("무상지원금").map((d) => d.keys[0]), "vatCert", "lease"]);
  });
});
