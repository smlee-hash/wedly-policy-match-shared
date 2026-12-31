// 공통 서류 — 첨부함과 담당자의 표시를 함께 봐서, 고객마다 못 받은 서류의 이름을 하나씩 낸다.
import { describe, expect, it, vi } from "vitest";
import type { HeldFile } from "../../engine/required-docs";
import { COMMON_DOC_KEYS, commonDocReader } from "./common-docs";
import { CLOCK, isDayOff, TODAY } from "./every-state.fixture";
import type { DutyCompany, LoadContext } from "./load-context";
import type { CommonMarksReader } from "./read-contact";

const company = (key: string, name: string, keys: string[]): DutyCompany => ({ key, name, keys, row: { customerKey: key, companyName: name, aliases: [], owner: "", ownerHasAccount: false, region: "", industry: "" } }) as Partial<DutyCompany> as DutyCompany;
const CORP = company("c1", "(주)가나상사", ["c1", "b:1238145678"]);
const SOLE = company("c2", "다라상회", ["c2", "b:1234567890"]);
const NO_NUMBER = company("c3", "마바상사", ["c3"]);

const file = (name: string, over: Partial<HeldFile> = {}): HeldFile => ({ url: `https://files/${name}`, name, ...over });
const ctx = { companies: [CORP, SOLE, NO_NUMBER], today: TODAY, now: CLOCK.now, isDayOff } as Partial<LoadContext> as LoadContext;

async function read(held: Record<string, HeldFile[]> = {}, marks?: CommonMarksReader, docGuide?: Parameters<typeof commonDocReader>[1]) {
  const result = await commonDocReader(async () => new Map(Object.entries(held)), docGuide, marks)(ctx);
  return (key: string) => result.get(key) ?? [];
}
const left = (docs: readonly { name: string; got: boolean }[]) => docs.filter((doc) => !doc.got).map((doc) => doc.name);

describe("공통 서류", () => {
  it("법인은 일곱 가지, 개인사업자는 법인 등기부를 뺀 여섯 가지를 이름으로 낸다", async () => {
    const of = await read();
    expect(left(of("c1"))).toEqual([
      "사업자등록증",
      "법인 등기부등본",
      "중소기업(소상공인) 확인서",
      "국세 완납증명서",
      "지방세 완납증명서",
      "재무제표(최근 3년)",
      "4대보험 가입자 명부",
    ]);
    expect(of("c1").map((doc) => doc.key)).toEqual([...COMMON_DOC_KEYS]);
    expect(of("c2").map((doc) => doc.key)).toEqual(COMMON_DOC_KEYS.filter((key) => key !== "corpReg"));
  });

  it("첨부함에 있는 서류는 받은 것이고, 오래된 증명서도 받은 것으로 친다", async () => {
    const held = {
      "1238145678": [
        file("사업자등록증.pdf", { uploadedYmd: "20261201" }),
        file("국세 납세증명서.pdf", { docYmd: "20260101", uploadedYmd: "20260102" }),
      ],
    };
    const docs = (await read(held))("c1");
    expect(docs.filter((doc) => doc.got).map((doc) => doc.key)).toEqual(["bizReg", "taxNat"]);
  });

  it("발급한 지 오래된 대체 서류(사업자등록증명)도 사업자등록증을 받은 것으로 친다", async () => {
    const held = {
      "1238145678": [
        file("사업자등록증명.pdf", { docYmd: "20260101", uploadedYmd: "20260102" }),
        file("2025 종합소득세 신고서.pdf", { docYmd: "20240101", uploadedYmd: "20240102" }),
      ],
    };
    const docs = (await read(held))("c1");
    expect(docs.filter((doc) => doc.got).map((doc) => doc.key)).toEqual(["bizReg", "fin"]);
  });

  it("담당자가 「받음」으로 표시한 서류는 그 고객에서만 받은 것이다", async () => {
    const marks = vi.fn(async () => new Map([["c1", new Map([["smeCert", "2025-01-02"]])]]));
    const of = await read({}, marks);
    expect(of("c1").filter((doc) => doc.got).map((doc) => doc.key)).toEqual(["smeCert"]);
    expect(of("c2").some((doc) => doc.got)).toBe(false);
    expect(marks.mock.calls).toEqual([[ctx]]);
  });

  it("사업자번호를 모르는 고객도 서류 이름을 낸다", async () => {
    expect((await read())("c3").find((doc) => doc.key === "bizReg")).toMatchObject({ got: false });
  });

  it("떼는 곳을 아는 서류에는 적고, 앱이 안내를 꽂으면 그 글로 바꾼다", async () => {
    const plain = (await read())("c1");
    expect(plain.filter((doc) => !doc.source).map((doc) => doc.key)).toEqual(["bizReg"]);
    const guide = (key: string) => (key === "taxNat" ? { source: "홈택스", how: ["홈택스에 로그인합니다."] } : null);
    const guided = (await read({}, undefined, guide))("c1");
    expect(guided.find((doc) => doc.key === "taxNat")).toMatchObject({ source: "홈택스", how: ["홈택스에 로그인합니다."] });
    expect(guided.find((doc) => doc.key === "smeCert")).toEqual(plain.find((doc) => doc.key === "smeCert"));
  });
});
