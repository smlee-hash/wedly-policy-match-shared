// 고른 결과 아래의 입력 칸 — 미리 채운 값, 아직 못 끝내는 까닭, 적은 값의 꼴, 눈에 보이는 이름표.
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buttonsWith, byTag, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import { DayFields, firstValues, missingField } from "./DayFields";
import type { DayField } from "./day-types";

const DAY: DayField = { id: "day", label: "날짜", kind: "day", value: "2027-01-04", min: "2026-12-29", max: "2027-01-28" };
const TIME: DayField = { id: "time", label: "시각", kind: "time", value: "10:00" };
const WON: DayField = { id: "won", label: "금액", kind: "won", value: "1500000" };
const MEMO: DayField = { id: "memo", label: "메모", kind: "text", value: "", placeholder: "달라진 것" };
const WHY: DayField = {
  id: "why",
  label: "이유",
  kind: "choice",
  value: "",
  choices: [
    { value: "money", label: "돈이 필요 없음" },
    { value: "later", label: "나중에" },
  ],
};
const ALL = [DAY, TIME, WON, MEMO, WHY];
const FILLED = { ...firstValues(ALL), memo: "직원이 늘었음", why: "later" };
const nothing = () => {};

interface Held {
  value?: string;
  onChange?: (value: string) => void;
}

const inputStub = {
  TextField: ({ value, onChange, children }: Held & { children?: ReactNode }) => (
    <div>{Children.map(children, (child) => (isValidElement(child) ? cloneElement(child as ReactElement<Held>, { value, onChange }) : child))}</div>
  ),
  Label: ({ children }: { children?: ReactNode }) => <label>{children}</label>,
  InputBase: ({ value, onChange, type }: Held & { type?: string }) => <input type={type} value={value} onChange={(event) => onChange?.(event.target.value)} />,
};

/** 누를 수 있는 대역으로 바꾼 DayFields. 진짜 부품으로 그리는 시험과 한 파일에 두려고 여기서만 바꾼다. */
async function stubbed() {
  vi.resetModules();
  vi.doMock("@wedly/ui-shared/design/input", () => inputStub);
  vi.doMock("@wedly/ui-shared/design/radio", async () => ({
    ...(await import("../kit/design.stub")).radio,
    Radio: ({ children, checked, pick }: { children: ReactNode; checked?: boolean; pick?: () => void }) => (
      <button type="button" role="radio" aria-checked={checked} onClick={pick}>
        {children}
      </button>
    ),
  }));
  return (await import("./DayFields")).DayFields;
}

afterEach(() => {
  vi.doUnmock("@wedly/ui-shared/design/input");
  vi.doUnmock("@wedly/ui-shared/design/radio");
  vi.resetModules();
});

describe("미리 채운 값과 못 끝내는 까닭", () => {
  it("칸마다 미리 채운 값을 칸 이름으로 담는다", () => {
    expect(firstValues([DAY, TIME, MEMO])).toEqual({ day: "2027-01-04", time: "10:00", memo: "" });
    expect(firstValues([])).toEqual({});
  });
  it("모두 채웠으면 까닭이 없고, 비었으면 첫 칸의 까닭을 적는다", () => {
    expect(missingField(ALL, FILLED)).toBe(null);
    expect(missingField([], {})).toBe(null);
    expect(missingField(ALL, {})).toBe("날짜를 적으세요.");
    expect(missingField(ALL, { ...FILLED, time: "", won: "" })).toBe("시각을 적으세요.");
    expect(missingField(ALL, { ...FILLED, won: "" })).toBe("금액을 적으세요.");
    expect(missingField(ALL, { ...FILLED, memo: "   " })).toBe("메모를 적으세요.");
    expect(missingField(ALL, { ...FILLED, why: "" })).toBe("이유를 고르세요.");
  });
  it("날짜는 처음과 끝 날을 받고 그 밖은 고를 수 있는 날을 알려 준다", () => {
    const range = "날짜는 2026년 12월 29일부터 2027년 1월 28일까지 고를 수 있습니다.";
    expect(["2026-12-28", "2026-12-29", "2027-01-28", "2027-01-29"].map((day) => missingField([DAY], { day }))).toEqual([range, null, null, range]);
    expect(missingField([DAY], { day: "2027-02-30" })).toBe("날짜를 적으세요.");
  });
  it("끝 날이 없으면 처음 날 뒤는 모두 받는다", () => {
    const open: DayField = { ...DAY, max: null };
    expect(missingField([open], { day: "2030-01-01" })).toBe(null);
    expect(missingField([open], { day: "2026-12-28" })).toBe("날짜는 12월 29일부터 고를 수 있습니다.");
  });
  it("금액은 0보다 큰 정수만, 시각은 24시간 꼴만, 고르기는 후보만 받는다", () => {
    expect(["0", "1.5", "-3", "1,000"].map((won) => missingField([WON], { won }))).toEqual(["금액은 0보다 커야 합니다.", "금액을 적으세요.", "금액을 적으세요.", "금액을 적으세요."]);
    expect(missingField([WON], { won: "1" })).toBe(null);
    expect(missingField([TIME], { time: "24:00" })).toBe("시각을 적으세요.");
    const free: DayField = { ...TIME, optional: true };
    expect(["", "9시", "09:30"].map((time) => missingField([free], { time }))).toEqual([null, "시각을 적으세요.", null]);
    expect(missingField([WHY], { why: "없는 것" })).toBe("이유를 고르세요.");
  });
  it("0을 받는 금액 칸은 0은 받고 빈칸은 받지 않는다", () => {
    const zero: DayField = { ...WON, zero: true };
    expect(["0", "1500000", ""].map((won) => missingField([zero], { won }))).toEqual([null, null, "금액을 적으세요."]);
  });
  it("비워도 되는 금액 칸은 빈칸을 받고, 적었으면 똑같이 살핀다 (check-10)", () => {
    const free: DayField = { ...WON, optional: true };
    expect(["", "1500000", "0", "1,000"].map((won) => missingField([free], { won }))).toEqual([null, null, "금액은 0보다 커야 합니다.", "금액을 적으세요."]);
  });
});

describe("진짜 부품으로 그린 모양", () => {
  const html = renderToStaticMarkup(<DayFields fields={ALL} values={FILLED} onChange={nothing} />);
  const inputOf = (value: string) => html.match(/<input[^>]*>/g)?.find((tag) => tag.includes(`value="${value}"`)) ?? "";

  it("날짜 · 시각 칸은 그 종류의 칸이고, 날짜는 고를 수 있는 처음과 끝을 건다", () => {
    expect(inputOf("2027-01-04")).toContain('type="date"');
    expect(inputOf("2027-01-04")).toContain('min="2026-12-29"');
    expect(inputOf("2027-01-04")).toContain('max="2027-01-28"');
    expect(inputOf("10:00")).toContain('type="time"');
    expect(inputOf("10:00")).not.toContain("min=");
  });
  it("금액은 쉼표를 붙여 보이고 숫자 자판을 띄운다", () => {
    expect(inputOf("1,500,000")).toMatch(/inputmode="numeric"/i);
    expect(html).toContain(">원</span>");
  });
  it("금액 칸의 안내 글은 빈칸에 보인다", () => {
    const hinted: DayField = { ...WON, value: "", placeholder: "돈이 아니면 0" };
    const drawn = renderToStaticMarkup(<DayFields fields={[hinted]} values={{ won: "" }} onChange={nothing} />);
    expect(drawn.match(/<input[^>]*>/)?.[0]).toContain('placeholder="돈이 아니면 0"');
  });
  it("모든 칸에 눈에 보이는 이름표가 이어져 있다", () => {
    const ids = [...html.matchAll(/<input[^>]*>/g)].filter(([tag]) => !tag.includes('type="radio"')).map(([tag]) => tag.match(/\sid="([^"]+)"/)?.[1]);
    const fors = [...html.matchAll(/<label[^>]*\sfor="([^"]+)"[^>]*>/g)].map((found) => found[1]);
    expect(ids).toHaveLength(4);
    expect(fors).toEqual(ids);
    const group = html.match(/<div[^>]*role="radiogroup"[^>]*>/)?.[0] ?? "";
    const by = group.match(/aria-labelledby="([^"]+)"/)?.[1] ?? "없음";
    expect(html.split(`id="${by}"`)[1]?.split("<")[0]).toMatch(/>이유$/);
  });
  it("칸이 없으면 아무것도 그리지 않는다", () => {
    expect(renderToStaticMarkup(<DayFields fields={[]} values={{}} onChange={nothing} />)).toBe("");
  });
});

describe("적은 값 넘기기", () => {
  type Target = { target: { value: string } };
  async function mounted(fields: DayField[], values: Record<string, string>) {
    const Fields = await stubbed();
    const onChange = vi.fn();
    const root = mountTree(<Fields fields={fields} values={values} onChange={onChange} />);
    const type = (value: string) => root.act(() => (propOf(byTag(root.tree, "input")[0], "onChange") as (event: Target) => void)({ target: { value } }));
    return { root, onChange, type };
  }

  it("금액은 쉼표와 「원」을 떼고 숫자만 넘긴다", async () => {
    const { root, onChange, type } = await mounted([WON], { won: "1500000" });
    expect(propOf(byTag(root.tree, "input")[0], "value")).toBe("1,500,000");
    for (const typed of ["1,500,0005", "2,000원", "007", ""]) await type(typed);
    expect(onChange.mock.calls).toEqual([["won", "15000005"], ["won", "2000"], ["won", "7"], ["won", ""]]);
  });
  it("금액에 소수점 · 부호 · 글자가 섞이면 받지 않는다", async () => {
    const { onChange, type } = await mounted([WON], { won: "15" });
    for (const typed of ["1.5", "-15", "15만"]) await type(typed);
    expect(onChange).not.toHaveBeenCalled();
  });
  it("날짜는 적은 꼴 그대로 넘긴다", async () => {
    const { onChange, type } = await mounted([DAY], { day: "2027-01-04" });
    await type("2027-01-05");
    expect(onChange.mock.calls).toEqual([["day", "2027-01-05"]]);
  });
  it("하나 고르기는 이름표 아래 후보를 모두 보이고 고른 것의 값을 넘긴다", async () => {
    const { root, onChange } = await mounted([WHY], { why: "later" });
    expect(textOf(root.tree)).toContain("이유");
    expect(propOf(buttonsWith(root.tree, "나중에")[0], "aria-checked")).toBe(true);
    await root.click(buttonsWith(root.tree, "돈이 필요 없음")[0]);
    expect(onChange.mock.calls).toEqual([["why", "money"]]);
  });
});
