import { describe, expect, it } from "vitest";
import { rawDetailOf } from "./raw-detail";

const EMPTY = { benefit: "", criteria: "", documents: "", applyMethod: "", contact: "", applySiteUrl: "" };

describe("rawDetailOf — 원 응답에만 있는 글", () => {
  it("보조금24: 지원내용·선정기준·구비서류를 줄을 살려 읽는다", () => {
    const d = rawDetailOf({
      지원내용: "○ 융자한도 : 5천만원<br>○ 금리 : 연 2%&nbsp;\r\n\r\n - 매출 < 1억원",
      선정기준: "○ 서류심사\r\n○ 현장평가",
      구비서류: "사업자등록증\r\n신청서",
    });
    expect(d.benefit).toBe("○ 융자한도 : 5천만원\n○ 금리 : 연 2%\n- 매출 < 1억원");
    expect(d.criteria).toBe("○ 서류심사\n○ 현장평가");
    expect(d.documents).toBe("사업자등록증\n신청서");
  });

  it("보조금24: 세로줄로 이어 붙인 신청방법·문의처를 사람이 읽는 글로 푼다", () => {
    const d = rawDetailOf({
      신청방법: "정부24온라인신청||기타 온라인신청||방문신청||직접입력",
      문의처: "월배차량기지/053-640-2515||해당지역 시군구청/0442016908||읍면동 행정복지센터/-",
      온라인신청사이트URL: "www.gosims.go.kr",
    });
    expect(d.applyMethod).toBe("정부24 온라인 신청, 온라인 신청, 방문 신청");
    expect(d.contact).toBe("월배차량기지 053-640-2515\n해당지역 시군구청 044-201-6908\n읍면동 행정복지센터");
    expect(d.applySiteUrl).toBe("https://www.gosims.go.kr");
  });

  it("보조금24: 신청방법이 「직접입력」뿐이면 모르는 것으로 둔다", () => {
    expect(rawDetailOf({ 신청방법: "직접입력" }).applyMethod).toBe("");
    expect(rawDetailOf({ 신청방법: "신청불필요" }).applyMethod).toBe("신청 불필요");
  });

  it("K-스타트업: 지원내용·평가방법과 칸마다 나뉜 신청방법·담당 부서를 읽는다", () => {
    const d = rawDetailOf({
      support_ctnt: "사업화 자금\n- 최대 1억원",
      eval_method: "서류심사\n발표평가",
      aply_mthd_onli_rcpt_istc: "https://ggbaro.kr/apply/biz.do?bizId=1&bizType=01",
      aply_mthd_eml_rcpt_istc: "a@b.kr",
      aply_mthd_etc_istc: "없음",
      biz_prch_dprt_nm: "창업지원팀",
      prch_cnpl_no: "025158809",
      biz_gdnc_url: "www.anyang.ac.kr/start2.do",
    });
    expect(d.benefit).toBe("사업화 자금\n- 최대 1억원");
    expect(d.criteria).toBe("서류심사\n발표평가");
    expect(d.applyMethod).toBe("온라인: https://ggbaro.kr/apply/biz.do?bizId=1&bizType=01\n이메일: a@b.kr\n기타: 없음");
    expect(d.contact).toBe("창업지원팀 02-515-8809");
    // 안내 주소(biz_gdnc_url)는 신청하는 곳이 아니라 접수 사이트로 보이지 않게 한다.
    expect(d.applySiteUrl).toBe("https://ggbaro.kr/apply/biz.do?bizId=1&bizType=01");
  });

  it("기업마당·고용24 값은 예전과 같게 읽는다", () => {
    expect(rawDetailOf({ reqstMthPapersCn: "<p>온라인&nbsp;신청</p>", refrncNm: "담당팀 02-1", rceptEngnHmpgUrl: "https://x.kr" }))
      .toEqual({ ...EMPTY, applyMethod: "온라인 신청", contact: "담당팀 02-1", applySiteUrl: "https://x.kr" });
    expect(rawDetailOf({ applyMethod: "고용센터, 온라인신청", applyUrl: "https://work.kr" }))
      .toEqual({ ...EMPTY, applyMethod: "고용센터, 온라인신청", applySiteUrl: "https://work.kr" });
  });

  it("주소가 아닌 글·위험한 주소는 신청 사이트로 쓰지 않는다", () => {
    expect(rawDetailOf({ applyUrl: "javascript:alert(1)" }).applySiteUrl).toBe("");
    expect(rawDetailOf({ 온라인신청사이트URL: "해당 없음" }).applySiteUrl).toBe("");
    expect(rawDetailOf({ aply_mthd_onli_rcpt_istc: "홈페이지(https://a.kr/b)에서 접수" }).applySiteUrl).toBe("https://a.kr/b");
  });

  it("원 응답이 없거나 모양이 다르면 모두 빈 글이다", () => {
    for (const raw of [null, undefined, "글", [], {}, { 지원내용: 3 }]) expect(rawDetailOf(raw)).toEqual(EMPTY);
  });
});
