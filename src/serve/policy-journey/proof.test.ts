// 「신청함」의 근거를 고르고 읽는 한 벌(NO.1092).
import { describe, expect, it } from "vitest";
import { isProofGone, newFileOf, pickProof, proofOf, type ProofFunding } from "./proof";

const FILES = [{ id: "f1", name: "접수증.pdf" }, { id: "f2", name: "보완 접수증.pdf" }];
const funding = (receiptNo: string): ProofFunding => ({ id: "fu1", outcomeId: "o1", receiptNo });

describe("pickProof", () => {
  it("파일만 있으면 파일 번호, 번호만 있으면 신청 줄을 가리킨다", () => {
    expect(pickProof({ files: [FILES[0]] }, null)).toBe("f1");
    expect(pickProof({ files: [] }, funding("2026-0001"))).toBe("funding:fu1");
  });

  it("둘 다 있으면 파일이고, 파일이 둘이면 먼저 올린 것이다", () => {
    expect(pickProof({ files: FILES }, funding("2026-0001"))).toBe("f1");
  });

  it("번호가 빈칸뿐이거나 아무것도 없으면 근거가 없다", () => {
    expect(pickProof({ files: [] }, funding("   "))).toBe(null);
    expect(pickProof({ files: null }, undefined)).toBe(null);
  });
});

describe("newFileOf", () => {
  const day = (on: string) => new Date(`2026-12-${on}T01:00:00.000Z`);
  const row = { appliedRef: "f1", suggestDismissed: "" };
  const outcome = { files: FILES, createdAt: day("01") };
  const uploads = (first: string, second: string) => new Map([["f1", day(first)], ["f2", day(second)]]);

  it("접수증보다 나중에 올린 파일이 있으면 그 파일이다", () => {
    expect(newFileOf(row, outcome, uploads("09", "19"))).toMatchObject({ name: "보완 접수증.pdf", at: day("19") });
    expect(newFileOf(row, outcome, uploads("09", "09"))).toBe(null);
  });

  it("접수증 파일이 없으면 성과 줄을 만든 때보다 나중이다", () => {
    const byNumber = { ...row, appliedRef: "funding:fu1" };
    expect(newFileOf(byNumber, outcome, uploads("01", "01"))).toBe(null);
    expect(newFileOf(byNumber, outcome, uploads("03", "02"))).toMatchObject({ name: "접수증.pdf" });
  });

  it("닫은 물음은 파일이 새로 붙을 때까지 다시 나오지 않는다", () => {
    const seen = newFileOf(row, outcome, uploads("09", "19"))!;
    const closed = { ...row, suggestDismissed: seen.key };
    expect(newFileOf(closed, outcome, uploads("09", "19"))).toBe(null);
    const more = { ...outcome, files: [...FILES, { id: "f3", name: "통보서.pdf" }] };
    expect(newFileOf(closed, more, uploads("09", "19").set("f3", day("21")))).toMatchObject({ name: "통보서.pdf" });
  });
});

describe("proofOf", () => {
  const outcomes = [{ files: [FILES[1]] }, { files: [FILES[0]] }];

  it("파일 번호는 파일 이름으로, 신청 줄은 지금의 접수 번호로 읽는다", () => {
    expect(proofOf("f1", outcomes, [])).toBe("접수증.pdf");
    expect(proofOf("funding:fu1", outcomes, [funding(" 2026-0002 ")])).toBe("2026-0002");
  });

  it("비었거나 가리키는 것이 없으면 null 이다", () => {
    expect(proofOf("", outcomes, [funding("2026-0001")])).toBe(null);
    expect(proofOf("f9", outcomes, [])).toBe(null);
    expect(proofOf("funding:fu9", outcomes, [funding("2026-0001")])).toBe(null);
    expect(proofOf("funding:fu1", outcomes, [funding(" ")])).toBe(null);
  });
});

describe("isProofGone", () => {
  const live = { files: [FILES[1]], deletedAt: null };
  const removed = { files: [FILES[0]], deletedAt: new Date("2026-03-01T00:00:00.000Z") };

  it("비었거나, 신청 줄이 없어졌거나, 지운 성과 줄에만 있는 파일이면 다시 찾는다", () => {
    expect(isProofGone("", [live], [])).toBe(true);
    expect(isProofGone("funding:fu9", [live], [funding("2026-0001")])).toBe(true);
    expect(isProofGone("f1", [live, removed], [])).toBe(true);
  });

  it("살아 있는 근거와 성과 줄 밖에서 올린 파일은 둔다", () => {
    expect(isProofGone("f2", [live, removed], [])).toBe(false);
    expect(isProofGone("funding:fu1", [live], [funding("2026-0001")])).toBe(false);
    expect(isProofGone("f9", [live, removed], [])).toBe(false);
  });
});
