import { RiAlarmWarningLine, RiCheckLine, RiQuestionLine } from "@remixicon/react";
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GuideRule, GuideSource } from "./guide-types";
import { RuleRow, Rules } from "./Rules";

const source = (over: Partial<GuideSource> & Pick<GuideSource, "key" | "kind" | "name">): GuideSource => ({ short: null, by: null, no: null, day: null, read: null, unread: 0, unreadFiles: 0, url: null, checkedOn: null, ...over });

const NOTICE = source({ key: "notice", kind: "공고", name: "2026년 4분기 운전자금 융자 지원 공고", short: "공고", by: "중소기업지원원", no: "공고 제2026-118호", day: "2026-12-01", read: "18쪽 모두", url: "https://example.com/notice", checkedOn: "2026-12-27" });
const GUIDE = source({ key: "guide", kind: "지침", name: "운전자금 융자 운영 지침", short: "융자 지침", by: "중소기업지원원", no: "지침 제41호", day: "2026-07-01", read: "32개 조 모두", url: "https://example.com/guide" });
const LAW = source({ key: "law", kind: "법", name: "중소기업 자금 지원에 관한 법률", short: "자금법", by: "중소기업부", no: "법률 제1201호", day: "2026-01-01", read: "제15조" });
const SOURCES = [NOTICE, GUIDE, LAW];

const rule = (over: Partial<GuideRule> & Pick<GuideRule, "id" | "q">): GuideRule => ({ plain: null, plainByAi: false, cite: null, state: "ok", value: null, valueFrom: null, ...over });

const SMALL = rule({ id: "small", q: "중소기업인가요?", plain: "직원 수와 매출이 정해진 크기보다 작은 회사여야 합니다.", cite: { source: "notice", at: "2쪽", quote: "신청일 현재 중소기업에 해당하는 기업" }, value: "직원 12명인 중소기업" });
const DUP = rule({ id: "dup", q: "같은 일로 다른 지원금을 받지 않았나요?", cite: { source: "guide", at: "제8조", quote: null }, state: "ask" });
const BAN = rule({ id: "ban", q: "신청이 막힌 회사가 아닌가요?", cite: { source: "law", at: "제15조", quote: "부정 수급으로 참여 제한 중인 기업은 제외" }, value: "막힌 기록 없음" });
const OVER = rule({ id: "debt", q: "빚이 너무 많지 않나요?", state: "no", value: "회사 돈의 7배" });
const RULES = [SMALL, DUP, BAN];

const draw = (sources: GuideSource[] = SOURCES, rules: GuideRule[] = RULES) => renderToStaticMarkup(<Rules sources={sources} rules={rules} />);
const row = (r: GuideRule, s: GuideSource | null, open = false) => renderToStaticMarkup(<RuleRow rule={r} source={s} open={open} onToggle={() => {}} />);
const text = (html: string) => html.replace(/<[^>]+>/g, "");
const count = (html: string, part: string) => html.split(part).length - 1;
const icon = (Icon: typeof RiCheckLine) => renderToStaticMarkup(<Icon className="size-4" />);
const chipClass = (html: string, label: string) => new RegExp(`<span class="([^"]*)">${label}</span>`).exec(html)?.[1];

type Clickable = { onClick?: () => void; children?: ReactNode };
function clickables(node: ReactNode): Clickable[] {
  if (Array.isArray(node)) return node.flatMap(clickables);
  if (!isValidElement<Clickable>(node)) return [];
  return [...(node.props.onClick ? [node.props] : []), ...clickables(node.props.children)];
}

describe("값을 확인한 곳", () => {
  it("rules-17 맞는 조건과 맞지 않는 조건의 값 아래에 확인한 곳을 적는다", () => {
    for (const base of [SMALL, OVER]) {
      for (const [valueFrom, words] of [["sheet", "기업상태표에서 확인"], ["paper", "받은 서류에서 확인"], ["call", "통화에서 확인"]] as const) {
        expect(text(row({ ...base, valueFrom }, NOTICE))).toContain(`${base.value}${words}`);
      }
    }
  });
  it("rules-17 값은 있는데 확인한 곳을 모르면 없다고 하고, 값이 없으면 그 줄을 그리지 않는다", () => {
    expect(text(row(SMALL, NOTICE))).toContain(`${SMALL.value}출처는 자료에 없음`);
    const blank = text(row({ ...SMALL, value: null, valueFrom: "sheet" }, NOTICE));
    expect(blank).not.toContain("출처는");
    expect(blank).not.toContain("에서 확인");
    expect(text(row({ ...DUP, value: "받은 적 없음", valueFrom: "call" }, GUIDE))).not.toContain("통화에서 확인");
  });
});

describe("읽은 문서", () => {
  it("rules-01 읽은 문서 수를 제목에 적는다", () => {
    expect(text(draw())).toContain("AI가 읽은 문서 3개");
    expect(text(draw([]))).toContain("읽은 문서가 아직 자료에 없습니다. AI가 읽기를 마치면 여기에 나옵니다.");
  });
  it("rules-02 처음부터 끝까지 읽었다는 말은 못 읽은 쪽이 0일 때만 적는다", () => {
    const all = "공고와 지침은 처음부터 끝까지 읽었습니다. 법은 이 정책과 이어진 조항을 읽었습니다.";
    expect(text(draw())).toContain(all);
    const some = text(draw([{ ...NOTICE, unread: 2 }, GUIDE]));
    expect(some).not.toContain("처음부터 끝까지");
    expect(some).toContain("아직 읽지 못한 쪽이 있어 AI가 다시 읽고 있습니다.");
    expect(text(draw([{ ...NOTICE, unread: null }]))).not.toContain("처음부터 끝까지");
  });
  it("rules-03 문서 종류마다 색이 다른 꼬리표를 붙인다", () => {
    const html = draw();
    expect(chipClass(html, "공고")).toContain("text-status-blue-text");
    expect(chipClass(html, "지침")).toContain("text-status-purple-text");
    expect(chipClass(html, "법")).toContain("bg-background-tertiary-default");
  });
  it("rules-04 문서 이름은 줄이지 않는다", () => {
    for (const s of SOURCES) expect(text(draw())).toContain(s.name);
  });
  it("rules-05 낸 곳을 적고 없으면 없다고 한다", () => {
    expect(text(draw())).toContain("낸 곳중소기업지원원");
    expect(text(draw([{ ...NOTICE, by: null }]))).toContain("낸 곳자료에 없음");
  });
  it("rules-06 공고·법령 번호를 적는다", () => {
    expect(text(draw())).toContain("번호공고 제2026-118호");
    expect(text(draw())).toContain("번호법률 제1201호");
    expect(text(draw([{ ...NOTICE, no: null }]))).toContain("번호자료에 없음");
  });
  it("rules-07 공고는 발표일, 지침과 법은 시행일이고 확인한 날이 있으면 함께 적는다", () => {
    const t = text(draw());
    expect(t).toContain("발표일2026년 12월 1일");
    expect(t).toContain("시행일2026년 7월 1일");
    expect(t).toContain("시행일2026년 1월 1일");
    expect(t).toContain("마지막으로 확인한 날2026년 12월 27일");
    expect(count(t, "마지막으로 확인한 날")).toBe(1);
    expect(text(draw([{ ...NOTICE, day: null }]))).toContain("발표일자료에 없음");
  });
  it("rules-08 읽은 곳을 적는다", () => {
    const t = text(draw());
    expect(t).toContain("읽은 곳18쪽 모두");
    expect(t).toContain("읽은 곳제15조");
    expect(text(draw([{ ...NOTICE, read: null }]))).toContain("읽은 곳자료에 없음");
  });
  it("rules-09 문서에서 나온 조건 수를 적는다", () => {
    expect(text(draw(SOURCES, [...RULES, { ...SMALL, id: "second" }]))).toContain("신청 조건 2가지가 이 문서에서 나왔습니다.");
  });
  it("rules-10 조건이 없는 문서는 걸리는 내용이 없다고 하고, 조건 자료가 아예 없으면 그 말도 하지 않는다", () => {
    const none = "이 문서에는 이 고객이 걸리는 내용이 없습니다.";
    expect(count(text(draw(SOURCES, [SMALL])), none)).toBe(2);
    expect(text(draw(SOURCES, []))).not.toContain(none);
  });
  it("rules-11 원문은 새 탭 링크고 웹 주소가 없으면 없다고 적는다", () => {
    const html = draw();
    expect(html).toContain('href="https://example.com/notice"');
    expect(count(html, 'target="_blank"')).toBe(2);
    expect(count(html, "원문 열기")).toBe(2);
    expect(count(html, "자료에 주소 없음")).toBe(1);
    expect(draw([{ ...NOTICE, url: "javascript:alert(1)" }])).not.toContain("href=");
  });
  it("rules-12 rules-26 못 읽은 쪽이 있으면 몇 쪽인지와 어느 문서인지 적고, 세지 못했으면 0이라고 하지 않는다", () => {
    expect(text(draw())).toContain("읽지 못한 쪽은 0쪽입니다. 못 읽은 쪽이 있으면 여기에 몇 쪽인지 나옵니다.");
    const some = draw([{ ...NOTICE, unread: 2 }, { ...GUIDE, unread: 1 }, LAW], []);
    expect(text(some)).toContain("읽지 못한 쪽은 3쪽입니다.");
    expect(text(some)).toContain(`${NOTICE.name} 2쪽, ${GUIDE.name} 1쪽`);
    expect(some).toContain("text-status-orange-text");
    const unknown = text(draw([{ ...NOTICE, unread: 2 }, { ...GUIDE, unread: null }]));
    expect(unknown).toContain("읽지 못한 쪽이 몇 쪽인지 아직 세지 못했습니다. AI가 다시 읽을 예정입니다.");
    expect(unknown).not.toContain("읽지 못한 쪽은");
    const files = draw([{ ...NOTICE, unread: null, unreadFiles: 1 }, { ...GUIDE, unread: null, unreadFiles: null }]);
    expect(text(files)).toContain("읽지 못한 첨부 파일이 1개 있습니다. AI가 다시 읽을 예정입니다.");
    expect(files).toContain("text-status-orange-text");
    const oneFile = text(draw([{ ...NOTICE, unreadFiles: 1 }]));
    expect(oneFile).not.toContain("처음부터 끝까지");
    expect(oneFile).not.toContain("0쪽");
    expect(oneFile).toContain("AI가 읽은 문서 1개공고");
    expect(text(draw([]))).not.toContain("읽지 못한 쪽");
  });
  it("rules-12 못 읽은 첨부 파일 수를 세지 못했으면 다 읽었다고 하지 않는다", () => {
    const t = text(draw([{ ...NOTICE, unreadFiles: null }]));
    expect(t).not.toContain("처음부터 끝까지");
    expect(t).not.toContain("0쪽");
    expect(t).toContain("읽지 못한 첨부 파일이 있는지 아직 확인하지 못했습니다. AI가 다시 읽을 예정입니다.");
  });
  it("rules-12 못 읽은 쪽과 못 읽은 첨부 파일이 함께 있으면 둘 다 적는다", () => {
    const t = text(draw([{ ...NOTICE, unread: 2, unreadFiles: 1 }]));
    expect(t).toContain("읽지 못한 쪽은 2쪽입니다.");
    expect(t).toContain("읽지 못한 첨부 파일이 1개 있습니다.");
  });
});

describe("신청 조건", () => {
  it("rules-13 조건 수를 제목에 적고, 없으면 0가지로 끝내지 않는다", () => {
    expect(text(draw())).toContain("신청 조건 3가지");
    const none = text(draw(SOURCES, []));
    expect(none).toContain("신청 조건이 아직 자료에 없습니다. AI가 읽기를 마치면 여기에 나옵니다.");
    expect(none).not.toContain("0가지");
  });
  it("rules-14 맞음은 맞는 것만 세고 모르는 것과 맞지 않는 것을 잇는다", () => {
    expect(text(draw())).toContain("맞음 2가지, 더 물어볼 것 1가지");
    const ok = text(draw(SOURCES, [SMALL, BAN]));
    expect(ok).toContain("맞음 2가지");
    expect(ok).not.toContain("더 물어볼 것");
    expect(ok).not.toContain("맞지 않음");
    expect(text(draw(SOURCES, [...RULES, OVER]))).toContain("맞음 2가지, 더 물어볼 것 1가지, 맞지 않음 1가지");
  });
  it("rules-15 누르는 법을 알린다", () => {
    expect(text(draw())).toContain("누르면 쉬운 뜻과 문서에 적힌 문장이 나옵니다.");
  });
  it("rules-16 모르는 조건이 맨 위, 맞지 않는 조건이 그다음이고 나머지는 받은 차례다", () => {
    const second = { ...DUP, id: "land", q: "수출할 나라를 정했나요?" };
    const html = draw(SOURCES, [SMALL, OVER, DUP, BAN, second]);
    const places = [DUP, second, OVER, SMALL, BAN].map((r) => html.indexOf(r.q));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places[0]).toBeGreaterThan(-1);
  });
  it("rules-17 맞는 조건은 체크, 질문, 근거, 고객의 값을 보인다", () => {
    const html = row(SMALL, NOTICE);
    expect(html).toContain(icon(RiCheckLine));
    expect(text(html)).toContain("중소기업인가요?근거: 공고 2쪽맞음: 직원 12명인 중소기업");
    expect(html).toContain('<span class="sr-only">맞음: </span>');
    expect(text(row({ ...SMALL, value: null }, NOTICE))).toContain("근거: 공고 2쪽맞음: 자료에 없음");
  });
  it("rules-18 모르는 조건은 주황 물음표와 물어보라는 말을 보인다", () => {
    const html = row(DUP, GUIDE);
    expect(html).toContain(icon(RiQuestionLine));
    expect(html).toContain("text-status-orange-text");
    expect(text(html)).toContain("대표님께 물어보세요");
  });
  it("rules-16 맞지 않는 조건은 빨간 경고와 고객의 값을 보인다", () => {
    const html = row(OVER, null);
    expect(html).toContain(icon(RiAlarmWarningLine));
    expect(html).toContain("text-status-rose-text");
    expect(text(html)).toContain("조건에 맞지 않습니다회사 돈의 7배");
    expect(html).not.toContain(icon(RiCheckLine));
  });
  it("rules-19 법 근거는 전체 이름, 근거를 모르면 없다고 적는다", () => {
    expect(text(row(BAN, LAW))).toContain("근거: 중소기업 자금 지원에 관한 법률 제15조");
    expect(text(row(SMALL, { ...NOTICE, short: null }))).toContain(`근거: ${NOTICE.name} 2쪽`);
    expect(text(draw(SOURCES, [{ ...SMALL, cite: null }]))).toContain("근거: 자료에 없음");
    expect(text(draw(SOURCES, [{ ...SMALL, cite: { source: "gone", at: "2쪽", quote: "문장" } }]))).toContain("근거: 자료에 없음");
  });
  it("rules-20 줄을 누르면 펼치고 화살표와 펼침 상태가 바뀐다", () => {
    expect(count(draw(), 'aria-expanded="false"')).toBe(3);
    const closed = row(SMALL, NOTICE);
    const open = row(SMALL, NOTICE, true);
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain("rotate-180");
    expect(text(closed)).not.toContain("적힌 곳");
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain("rotate-180");
    let pressed = 0;
    clickables(RuleRow({ rule: SMALL, source: NOTICE, open: false, onToggle: () => (pressed += 1) }))[0].onClick?.();
    expect(pressed).toBe(1);
  });
  it("rules-21 펼치면 쉬운 뜻이 근거보다 먼저 나온다", () => {
    const t = text(row(SMALL, NOTICE, true));
    expect(t.indexOf(SMALL.plain!)).toBeGreaterThan(-1);
    expect(t.indexOf(SMALL.plain!)).toBeLessThan(t.indexOf(NOTICE.name));
    // 쉬운 뜻이 없어도 원문이 아래 상자에 나오면 「자료에 없음」을 따로 적지 않는다.
    expect(row({ ...SMALL, plain: null }, NOTICE, true)).not.toContain(">자료에 없음</p>");
    expect(row({ ...SMALL, plain: null, cite: { ...SMALL.cite!, quote: null } }, NOTICE, true)).toContain(">자료에 없음</p>");
    expect(row({ ...SMALL, plain: null }, null, true)).toContain(">자료에 없음</p>");
  });
  it("rules-21 AI가 푼 쉬운 뜻에만 「AI가 쉽게 푼 글」을 붙인다", () => {
    expect(text(row({ ...SMALL, plainByAi: true }, NOTICE, true))).toContain(`${SMALL.plain}AI가 쉽게 푼 글`);
    for (const html of [row(SMALL, NOTICE, true), row({ ...SMALL, plain: null, plainByAi: true }, NOTICE, true)]) expect(html).not.toContain("AI가 쉽게 푼 글");
  });
  it("rules-22 근거 상자에 문서 이름, 낸 곳, 번호, 적힌 곳이 있다", () => {
    const t = text(row(SMALL, NOTICE, true));
    expect(t).toContain(`${NOTICE.name}낸 곳중소기업지원원번호공고 제2026-118호적힌 곳2쪽`);
    expect(text(row({ ...SMALL, cite: { ...SMALL.cite!, at: null } }, NOTICE, true))).toContain("적힌 곳자료에 없음");
  });
  it("rules-23 문서 문장은 그대로 감싸 보이고, 없으면 만들지 않는다", () => {
    expect(text(row(SMALL, NOTICE, true))).toContain("「신청일 현재 중소기업에 해당하는 기업」");
    const none = text(row(DUP, GUIDE, true));
    expect(none).toContain("문서에 적힌 문장은 아직 자료에 없음");
    expect(none).not.toContain("「");
  });
  it("rules-24 근거 상자에서 그 문서의 원문을 연다", () => {
    const html = row(SMALL, NOTICE, true);
    expect(html).toContain('href="https://example.com/notice"');
    expect(html).toContain('rel="noreferrer"');
    const none = row(BAN, LAW, true);
    expect(none).not.toContain("href=");
    expect(none).toContain("자료에 주소 없음");
  });
  it("rules-25 조건 하나에 질문, 쉬운 뜻, 근거 자리, 원문 문장, 고객의 값이 있다", () => {
    const t = text(row(SMALL, NOTICE, true));
    for (const part of [SMALL.q, SMALL.plain!, NOTICE.name, "적힌 곳2쪽", SMALL.cite!.quote!, SMALL.value!]) expect(t).toContain(part);
  });
});
