// 함께 쓰는 부품의 모양 — 진짜 디자인 부품으로 그려서 글자와 상태를 잰다. 누르는 동작은 kit-tell.test.tsx.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RiPhoneLine } from "@remixicon/react";
import {
  byClose,
  type CallWords,
  CheckList,
  CloseChip,
  closeTone,
  dayText,
  Empty,
  josa,
  Kakao,
  KIND_LOOK,
  KIND_NAME,
  KIND_ORDER,
  KindTile,
  LastTalk,
  leftText,
  Panel,
  Phone,
  Pick,
  Save,
  Stages,
  STAGES,
  talkDayText,
  type TalkNote,
  Talks,
} from "./index";

const TODAY = "2026-12-28";
const nothing = () => {};
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const TALKS: TalkNote[] = [
  { id: "3", day: TODAY, how: "phone", text: "전화를 걸었지만 받지 않았습니다.", missed: true },
  { id: "2", day: "2026-12-24", how: "talk", text: "직원 명단을 부탁했습니다." },
  { id: "1", day: "2026-12-20", how: "phone", text: "정책을 안내했습니다." },
];
const WORDS: CallWords = {
  say: ["안녕하세요, 대표님.", "오늘은 서류를 부탁드리려고 전화드렸습니다."],
  needs: [
    { name: "4대보험 가입자 명부", say: "4대보험 사이트에서 받으실 수 있습니다." },
    { name: "수출 실적", say: "지난해 수출 금액을 알려 주시면 됩니다." },
  ],
  end: "12월 30일까지 부탁드립니다.",
  talk: { after: "대표님, 통화 감사해요.\n아래 두 가지를 부탁드려요.", missed: "대표님, 언제 통화가 편하세요?" },
};

describe("날짜와 토씨", () => {
  it("요일을 붙이고, 오늘 나눈 이야기는 「오늘」이라고 적는다", () => {
    expect([dayText(TODAY), dayText("2027-01-04")]).toEqual(["12월 28일(월)", "1월 4일(월)"]);
    expect([talkDayText(TODAY, TODAY), talkDayText("2026-12-24", TODAY)]).toEqual(["오늘", "12월 24일"]);
  });
  it("남은 날은 해를 넘겨도 맞고, 지난 날은 지났다고 적는다", () => {
    expect([leftText(TODAY, TODAY), leftText("2027-01-02", TODAY), leftText("2026-12-26", TODAY)]).toEqual(["오늘", "5일 남음", "2일 지남"]);
  });
  it("마감 색은 3일과 10일에서 갈린다", () => {
    expect(["2026-12-20", "2026-12-31", "2027-01-01", "2027-01-07", "2027-01-08"].map((day) => closeTone(day, TODAY))).toEqual(["rose", "rose", "yellow", "yellow", "neutral"]);
  });
  it("마감이 가까운 차례로 세우고, 날짜가 없거나 틀리면 맨 뒤이며 받은 목록은 그대로 둔다", () => {
    const given = [{ id: "none", close: null }, { id: "far", close: "2027-02-01" }, { id: "bad", close: "상시" }, { id: "near", close: "2027-01-02" }];
    expect(byClose(given).map((one) => one.id)).toEqual(["near", "far", "none", "bad"]);
    expect(given.map((one) => one.id)).toEqual(["none", "far", "bad", "near"]);
  });
  it("토씨는 받침을 따르고, 소리를 모르면 받침이 없는 쪽이다", () => {
    expect([josa("지원금", "을", "를"), josa("융자", "을", "를"), josa("ISO ", "을", "를"), josa("", "을", "를")]).toEqual(["을", "를", "를", "를"]);
    // 숫자와 괄호로 끝난 말도 읽는 소리를 따른다.
    expect([josa("서류 3", "을", "를"), josa("서류 2", "을", "를"), josa("정책(1차)", "을", "를")]).toEqual(["을", "를", "을"]);
  });
});

describe("모양", () => {
  it("일 종류는 여섯 가지고 이름·색이 모두 다르며, 그림은 화면 낭독에서 뺀다", () => {
    expect(new Set(KIND_ORDER.map((kind) => KIND_LOOK[kind].tile)).size).toBe(6);
    expect(KIND_ORDER.map((kind) => KIND_NAME[kind])).toEqual(["연락 끊긴 고객", "인터뷰·피드백", "고객 연락", "서류 받기", "정책 신청", "심사·입금"]);
    expect(renderToStaticMarkup(<KindTile kind="docs" />)).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<KindTile kind="docs" big />)).toContain("size-10");
  });
  it("고객 단계는 일곱 칸이고 지금 자리만 하나이며, 지난 단계에는 끝났다는 말이 붙는다", () => {
    const html = renderToStaticMarkup(<Stages now={5} />);
    expect(html.match(/<li/g)).toHaveLength(7);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html.match(/aria-label="끝남"/g)).toHaveLength(4);
    expect(plain(html)).toContain("서류·신청 5/7단계");
    expect(plain(renderToStaticMarkup(<Stages now={99} />))).toContain(`${STAGES[6]} 7/7단계`);
  });
  it("마감 꼬리표는 날짜가 없으면 그리지 않는다", () => {
    expect(plain(renderToStaticMarkup(<CloseChip day="2026-12-31" today={TODAY} />))).toBe("3일 남음");
    expect([null, "상시"].map((day) => renderToStaticMarkup(<CloseChip day={day} today={TODAY} />))).toEqual(["", ""]);
  });
  it("누를 수 없으면 잠그고 까닭을 적으며, 저장하는 동안에도 잠근다", () => {
    const locked = renderToStaticMarkup(<Save label="모두 받았어요" why="카톡을 보내고 「보냈어요」를 누르세요." onClick={nothing} />);
    expect(locked).toMatch(/<button[^>]* disabled=""/);
    expect(plain(locked)).toBe("모두 받았어요 카톡을 보내고 「보냈어요」를 누르세요.");
    const busy = renderToStaticMarkup(<Save label="모두 받았어요" busy onClick={nothing} />);
    expect(busy).toMatch(/<button[^>]* disabled=""/);
    expect(plain(busy)).toBe("저장하는 중");
    expect(renderToStaticMarkup(<Save label="모두 받았어요" onClick={nothing} />)).not.toMatch(/<button[^>]* disabled=""/);
  });
  it("구역은 제목으로 불리고, 빈 칸은 까닭과 다음 일을 함께 적는다", () => {
    const html = renderToStaticMarkup(
      <Panel title="지금까지 나눈 이야기" note="최근 것이 위에 있습니다.">
        <Empty icon={RiPhoneLine} title="없습니다" text="내일 다시 확인합니다." />
      </Panel>,
    );
    expect(html).toContain('aria-label="지금까지 나눈 이야기"');
    expect(plain(html)).toBe("지금까지 나눈 이야기 최근 것이 위에 있습니다. 없습니다 내일 다시 확인합니다.");
  });
  it("고르는 칸은 긴 글을 자르지 않고, 고르기 전에는 아무것도 고르지 않은 것으로 읽힌다", () => {
    const choices = [{ id: "go", title: "신청하기로 함", desc: "서류를 부탁합니다." }, { id: "no", title: "안 하기로 함", desc: "이 정책을 끝냅니다." }];
    const html = renderToStaticMarkup(<Pick choices={choices} at="" onPick={nothing} />);
    expect(html).toContain("whitespace-normal");
    expect(html).not.toMatch(/<input[^>]*checked/);
    expect(renderToStaticMarkup(<Pick choices={choices} at="no" onPick={nothing} />)).toMatch(/<input[^>]*checked/);
  });
  it("표시한 수는 지금 있는 것만 센다", () => {
    const html = renderToStaticMarkup(<CheckList title="받은 것을 표시하세요" n={3} items={[{ id: "a", name: "명부" }, { id: "b", name: "실적" }]} on={["a", "gone"]} onFlip={nothing} />);
    expect(plain(html)).toContain("1/2");
    expect(plain(html)).toMatch(/^3\. 받은 것을 표시하세요/);
  });
});

describe("나눈 이야기와 할 말", () => {
  it("지난번 이야기는 받지 않은 전화를 건너뛴다", () => {
    const text = plain(renderToStaticMarkup(<LastTalk talks={TALKS} promise="12월 30일까지 명단을 주시기로 함" today={TODAY} />));
    expect(text).toBe("지난번 이야기 12월 24일 카톡 직원 명단을 부탁했습니다. 고객과 한 약속 12월 30일까지 명단을 주시기로 함");
  });
  it("이야기가 없을 때와 못 읽었을 때를 다르게 적는다", () => {
    expect(plain(renderToStaticMarkup(<LastTalk talks={[]} promise={null} today={TODAY} />))).toBe("지난번 이야기 아직 나눈 이야기가 없습니다. 이번이 첫 연락입니다.");
    expect(plain(renderToStaticMarkup(<LastTalk talks={TALKS} promise={null} today={TODAY} blank="failed" />))).toBe("지난번 이야기 연락 기록을 읽지 못했습니다. 화면을 새로 고쳐 주세요.");
  });
  it("이야기 전체에는 받지 않은 전화도 적고, 약속이 맨 위다", () => {
    const text = plain(renderToStaticMarkup(<Talks talks={TALKS} promise="금요일에 다시 통화" today={TODAY} />));
    expect(text).toMatch(/^지금까지 나눈 이야기 최근 것이 위에 있습니다\. 고객과 한 약속 금요일에 다시 통화 오늘 못 받음/);
    expect(plain(renderToStaticMarkup(<Talks talks={[]} promise={null} today={TODAY} />))).toBe("지금까지 나눈 이야기 아직 나눈 이야기가 없습니다.");
  });
  it("전화 말은 부탁할 것에 번호를 달고, 번호가 없으면 단추 대신 까닭을 적는다", () => {
    const html = renderToStaticMarkup(<Phone words={WORDS} phone="010-1234-5678" n={1} />);
    expect(html).toContain('href="tel:01012345678"');
    expect(html.match(/<li/g)).toHaveLength(2);
    expect(plain(html)).toMatch(/^1\. 전화로 이렇게 말하세요 안녕하세요, 대표님\./);
    const none = renderToStaticMarkup(<Phone words={{ ...WORDS, needs: [], end: null }} phone={null} />);
    expect(none).not.toMatch(/<li|href=/);
    expect(plain(none)).toContain("고객사 정보에 전화번호가 없습니다.");
  });
  it("카톡 글은 줄을 나눈 그대로 보이고, 보낼 글이 없으면 복사 단추도 없다", () => {
    const html = renderToStaticMarkup(<Kakao name="서울상사" words={WORDS} way="after" onWay={vi.fn()} />);
    expect(html).toContain("통화 감사해요.\n아래 두 가지를");
    expect(plain(html)).toContain("카톡 글 복사하기");
    const none = plain(renderToStaticMarkup(<Kakao name="서울상사" words={{ talk: { ...WORDS.talk, after: null } }} way="after" onWay={vi.fn()} none="결과를 고르면 글이 나옵니다." />));
    expect(none).toContain("결과를 고르면 글이 나옵니다.");
    expect(none).not.toContain("복사");
  });
});
