import { describe, expect, it } from "vitest";
import { BOARD_SOURCES } from "./source-list";
import type { BoardConfig } from "./types";

/**
 * NO.1148 — 직접 읽기(`customParse`)를 쓰는 수집원이 최소 행 기준(`expectMinRows`)을 **거르개를 지난 줄**로
 * 재면, 1쪽에 채용·입찰·평가 결과 글이 몰린 날 목록이 멀쩡한데도 게시판 전체 수집이 멈춘다
 * (2026-12-31 인천신보: 원본 10건, 거르개 뒤 4건, 기준 5). 거르개 전 원본 줄을 주는 `validationParse` 를
 * 켜면 원본 줄로 재므로 멈추지 않는다.
 *
 * 이 시험은 **새 수집원이 같은 구멍을 갖고 들어오는 것**을 막는다.
 */
function lacksRawCheck(cfg: Pick<BoardConfig, "customParse" | "validationParse" | "expectMinRows">): boolean {
  return !!cfg.customParse && !cfg.validationParse && (cfg.expectMinRows ?? 0) > 1;
}

/**
 * 2026-12-31 전수 점검 때 이미 있던 곳. 그날 실제 1쪽을 읽어 거르개 뒤 줄 수가 기준보다 넉넉했거나
 * 거르개가 없어서 그대로 두었다. **여기에 새 이름을 더하지 않는다** — 새 수집원은 `validationParse` 를 켠다.
 * 켠 곳은 이 목록에서 지운다.
 */
const KNOWN_BEFORE_NO1148 = new Set(
  `aca atkorea bepa bizbc bizok bssinbo cba cbf cbsinbo ccei cwip dapa dgsinbo dgtp djbea exportvoucher gbia
   gbsa gepa geri gipa gjtp gmsbdc gnsinbo gopa gwsinbo gwtp hanam hespa hrdk hsbiz innobiz ipet iris itp jba
   jbba jbio jcgf jejutp jepa jica kbiz keit ketep kfme khidi kiat kibo kicox kidp kimst kiria kita knrec kocca
   kocca-finance kodma koreaexim kosmes kotra krit kwbiz moel motie mss nipa nyj paju pipa pomia ptp semas seoultp
   sida sjsinbo sjtp smartfactory smes24 smtech snip suncheon touraz tp-gyeongbuk tp-gyeongnam uesc ulsan ulsinbo
   wbiz wfi ypa`.split(/\s+/),
);

describe("거르개 전 원본 줄 검증(validationParse) 계약", () => {
  it("★새 수집원은 최소 행 기준을 거르개 전 원본 줄로 잰다", () => {
    const missing = BOARD_SOURCES.filter((c) => lacksRawCheck(c) && !KNOWN_BEFORE_NO1148.has(c.id)).map((c) => c.id);
    expect(
      missing,
      `${missing.join(", ")}: customParse 와 expectMinRows 를 쓰면 validationParse(거르개 전 원본 행)도 켜야 합니다. ` +
        "본보기는 sources/icsinbo.ts(JSON 목록)·sources/gbsinbo.ts(HTML 목록)입니다.",
    ).toEqual([]);
  });

  it("이번에 멈췄거나 멈추기 직전이던 곳은 원본 줄로 잰다", () => {
    const byId = new Map(BOARD_SOURCES.map((c) => [c.id, c]));
    for (const id of ["icsinbo", "ansan", "gjsinbo", "djsinbo", "cnsinbo", "koreg"]) {
      expect(byId.get(id)?.validationParse, id).toBeTypeOf("function");
      expect(KNOWN_BEFORE_NO1148.has(id), id).toBe(false);
    }
  });

  it("판정이 실제로 갈린다 — 원본 검증이 빠진 설정만 걸린다", () => {
    const parse = () => [];
    expect(lacksRawCheck({ customParse: parse, expectMinRows: 5 })).toBe(true);
    expect(lacksRawCheck({ customParse: parse, expectMinRows: 5, validationParse: parse })).toBe(false);
    // 기준 1 은 「한 줄도 없음」만 잡으므로 거르개 때문에 멈출 틈이 없다(gtp·kofic·kead·sese).
    expect(lacksRawCheck({ customParse: parse, expectMinRows: 1 })).toBe(false);
    expect(lacksRawCheck({ expectMinRows: 5 })).toBe(false);
  });
});
