import { describe, expect, it } from "vitest";
import { plainText, splitBody, type BodyPiece } from "./body";

const split = (...lines: string[]) => splitBody(lines.join("\n"));
const all = (...lines: string[]) => JSON.stringify(split(...lines));
const heading = (text: string): BodyPiece => ({ type: "heading", text });
const text = (value: string): BodyPiece => ({ type: "text", text: value });
const note = (value: string): BodyPiece => ({ type: "note", text: value });
const gap = (value: string): BodyPiece => ({ type: "gap", text: value });
const bullets = (...items: string[]): BodyPiece => ({ type: "list", ordered: false, items });
const numbers = (...items: string[]): BodyPiece => ({ type: "list", ordered: true, items });

const PENDING = gap("아직 확인하고 있는 내용이 한 곳 있어 뺐습니다.");
const TOOL = gap("눌러 보는 도구는 이 화면에 나오지 않습니다.");
const UNREADABLE = gap("이 화면에서 읽을 수 없는 내용이 한 곳 있습니다.");
const NO_ALT = gap("그림이 있는 자리입니다. 이 화면에는 나오지 않습니다.");

describe("문단", () => {
  it("빈 글과 빈칸뿐인 글은 아무것도 내지 않는다", () => {
    expect(splitBody("")).toEqual([]);
    expect(splitBody("  \n\n \r\n")).toEqual([]);
    expect(splitBody("**\n\n> \n\n- \n\n## ")).toEqual([]);
  });

  it("빈 줄이 문단을 가르고, 이어진 줄은 줄바꿈으로 잇는다", () => {
    expect(splitBody("첫 줄\r\n  둘째 줄\r\n\r\n\r\n셋째 줄")).toEqual([text("첫 줄\n둘째 줄"), text("셋째 줄")]);
  });
});

describe("소제목", () => {
  it.each(["**신청 자격**", "# 신청 자격", "###### 신청 자격", "  ## **신청 자격**"])("%s", (line) => {
    expect(splitBody(line)).toEqual([heading("신청 자격")]);
  });

  it.each([
    ["굵은 묶음이 둘", "**가** 그리고 **나**", "가 그리고 나"],
    ["굵은 글 뒤에 설명", "**가** — 설명", "가 — 설명"],
    ["빈칸 없는 샵", "#태그", "#태그"],
    ["샵 일곱 개", "####### 가", "####### 가"],
  ])("%s 은 문단이다", (_name, line, shown) => {
    expect(splitBody(line)).toEqual([text(shown)]);
  });
});

describe("목록", () => {
  it("점 표식은 한 목록으로 묶는다", () => {
    expect(split("- 가", "* 나", "• 다", "· 라", "☐ 마", "- [ ] 바", "- [x] 사")).toEqual([
      bullets("가", "나", "다", "라", "마", "바", "사"),
    ]);
  });

  it("번호 표식은 차례가 1부터가 아니어도 번호 목록이다", () => {
    expect(split("3. 가", "7) 나", "① 다")).toEqual([numbers("가", "나", "다")]);
  });

  it("종류가 바뀌면 목록을 가른다", () => {
    expect(split("앞 글", "- 가", "1. 나", "뒤 글")).toEqual([text("앞 글"), bullets("가"), numbers("나"), text("뒤 글")]);
  });

  it("들여 쓴 줄은 앞 항목에 붙인다 — ※ 로 시작해도 목록을 끊지 않는다", () => {
    expect(split("- 훈련 인원은", "  절반까지", "  ※ 대표는 뺀다", "- 다음")).toEqual([
      bullets("훈련 인원은 절반까지 ※ 대표는 뺀다", "다음"),
    ]);
  });

  it("한 칸만 들여 쓴 줄은 새 문단이다", () => {
    expect(split("- 가", " 나")).toEqual([bullets("가"), text("나")]);
  });

  it.each(["②임금체불·③산재다발은 뺍니다", "2026. 1. 1. 부터", "-5도", "*별표"])("「%s」 는 목록이 아니다", (line) => {
    expect(splitBody(line)).toEqual([text(line)]);
  });
});

describe("표", () => {
  it("머리와 몸을 나눈다", () => {
    expect(split("| 구분 | 금액 |", "|:---|---:|", "| 가 | **1억** |", "뒤 글")).toEqual([
      { type: "table", head: ["구분", "금액"], rows: [["가", "1억"]] },
      text("뒤 글"),
    ]);
  });

  it("칸이 모자라면 채우고, 넘치면 마지막 칸에 잇는다", () => {
    expect(split("| 가 | 나 |", "|---|---|", "| 1 |", "| 1 | 2 | 3 | 4")).toEqual([
      { type: "table", head: ["가", "나"], rows: [["1", ""], ["1", "2 | 3 | 4"]] },
    ]);
  });

  it("막은 세로줄과 자료 연결 안의 세로줄은 칸을 가르지 않는다", () => {
    expect(split("| 가 \\| 나 | [[잘린 이름|온전한 제목]] |", "| --- | --- |")).toEqual([
      { type: "table", head: ["가 | 나", "온전한 제목"], rows: [] },
    ]);
  });

  it("칸 안 링크 주소의 세로줄은 칸을 가르지 않는다", () => {
    expect(split("| 이름 | 곳 |", "|---|---|", "| [공고문](https://a.kr/?q=1|2|3) | 서울 |")).toEqual([
      { type: "table", head: ["이름", "곳"], rows: [["공고문", "서울"]] },
    ]);
  });

  it("붙어 있는 두 표를 가른다", () => {
    expect(split("|가|", "|---|", "|1|", "|나|", "|---|", "|2|")).toEqual([
      { type: "table", head: ["가"], rows: [["1"]] },
      { type: "table", head: ["나"], rows: [["2"]] },
    ]);
  });

  it("구분선이 없으면 표가 아니다", () => {
    expect(split("| 가 | 나 |", "| 다 |")).toEqual([text("| 가 | 나 |\n| 다 |")]);
  });
});

describe("알림 상자", () => {
  it.each(["⚠", "⚠️", "‼", "❗", "💡", "📌", "📍", "✅", "※", ">"])("%s 로 여는 줄", (mark) => {
    expect(split(`${mark} 조심`, "- 목록도 상자 안", "", "밖")).toEqual([note("조심\n- 목록도 상자 안"), text("밖")]);
  });

  it("인용 줄을 잇고, 상자 안의 새 표식은 떼기만 한다", () => {
    expect(split("> 첫째", ">", "> ⚠️ 둘째", "💡 셋째")).toEqual([note("첫째\n둘째\n셋째")]);
  });

  it("줄 가운데의 ※ 는 상자가 아니다", () => {
    expect(splitBody("240% ※ 다만")).toEqual([text("240% ※ 다만")]);
  });

  it("상자 안의 표와 그림은 따로 내고 상자를 이어 간다", () => {
    expect(split("※ 가", "![](/a.png)", "|머리|", "|---|", "나")).toEqual([
      note("가"),
      NO_ALT,
      { type: "table", head: ["머리"], rows: [] },
      note("나"),
    ]);
  });
});

describe("그림", () => {
  it("설명이 있으면 설명을 알린다", () => {
    expect(split("  ![신청 화면](/files/secret.png)  ")).toEqual([gap("그림 「신청 화면」은 이 화면에 나오지 않습니다.")]);
  });

  it("설명이 없으면 자리만 알린다", () => {
    expect(split("앞", "![](/files/secret.png)", "뒤")).toEqual([text("앞"), NO_ALT, text("뒤")]);
  });

  it("글 가운데 든 그림은 설명만 남긴다", () => {
    expect(splitBody("여기 ![단추](/files/secret.png) 를 누릅니다")).toEqual([text("여기 단추 를 누릅니다")]);
  });

  it.each([
    ["주소에 괄호", "![가](https://a.kr/secret_(1).png)"],
    ["제목이 붙은 주소", '![가](/secret.png "설명")'],
    ["닫는 괄호가 없음", "![가](https://a.kr/secret.png"],
    ["연결을 씌운 그림", "[![가](/secret.png)](/secret-page)"],
    ["설명 속 대괄호", "![가 [1]](/secret.png)"],
    ["목록", "- ![가](/secret.png)"],
    ["소제목", "## ![가](/secret.png)"],
    ["알림 상자", "> ![가](/secret.png)"],
    ["표 칸(주소에 세로줄)", "| ![가](/x|secret.png) |\n|---|"],
    ["꼬리표 없는 울타리", "```\n![가](/secret.png)\n```"],
    ["그림 덩어리 안의 글", '```그림-흐름\n{"줄":[[{"이름":"![가](/secret.png)"}]]}\n```'],
  ])("주소는 어디에도 넣지 않는다 — %s", (_name, body) => {
    expect(all(body)).not.toContain("secret");
    expect(all(body)).toContain("가");
  });
});

describe("울타리 — 그림과 도구", () => {
  it("흐름 그림", () => {
    const json = '{"제목":"흐름","줄":[[{"이름":"신청","곳":"공단"},{"이름":"심사"}],[{"이름":"입금"}]],"설명":"끝"}';
    expect(split("```그림-흐름", json, "```", "뒤")).toEqual([
      heading("흐름"),
      text("신청(공단) → 심사"),
      text("입금"),
      text("끝"),
      text("뒤"),
    ]);
  });

  it("관계 그림", () => {
    const json = '{"제목":"관계","줄":[{"보내는곳":"공단","무엇":"지원금","받는곳":"회사"}],"설명":"끝"}';
    expect(split("```그림-관계", json, "```")).toEqual([heading("관계"), bullets("공단 → 회사: 지원금"), text("끝")]);
  });

  it("골라 보기 — 제목이 없어도 읽는다", () => {
    expect(split("```도구-골라보기", '{"항목":[{"이름":"**가**","내용":"나"}]}', "```")).toEqual([bullets("가: 나")]);
  });

  it.each(["도구-판정", "도구-계산"])("%s 는 눌러 보는 도구라 알리기만 한다", (tag) => {
    expect(split(`\`\`\`${tag}`, '{"제목":"판정","질문":["secret"]}', "```")).toEqual([heading("판정"), TOOL]);
    expect(split(`\`\`\`${tag}`, '{"제목":3}', "```")).toEqual([TOOL]);
    expect(split(`\`\`\`${tag}`, '{"제목":"secret",', "```")).toEqual([TOOL]);
  });

  it("꼬리표 없는 울타리는 안의 줄을 글 하나로 낸다", () => {
    expect(split("```", "- 가", "", "  나", "```", "뒤")).toEqual([text("- 가\n\n  나"), text("뒤")]);
  });

  it("꼬리표 없는 울타리가 안 닫혔으면 글로 살린다", () => {
    expect(split("```", "가", "나")).toEqual([text("가\n나")]);
  });

  it("안 닫힌 덩어리는 끝까지를 그 덩어리로 읽는다", () => {
    expect(split("```그림-관계", '{"줄":[{"보내는곳":"가","무엇":"나","받는곳":"다"}]}')).toEqual([bullets("가 → 다: 나")]);
  });

  it("여는 것보다 짧은 백틱 줄은 닫는 줄이 아니다", () => {
    expect(split("````", "```", "가", "````", "뒤")).toEqual([text("```\n가"), text("뒤")]);
  });

  it.each([
    ["모르는 꼬리표", "js", '{"secret":1}'],
    ["깨진 JSON", "그림-흐름", '{"제목":"secret",'],
    ["줄이 없음", "그림-흐름", '{"제목":"secret"}'],
    ["빈 줄 목록", "그림-흐름", '{"제목":"secret","줄":[]}'],
    ["이름이 글이 아님", "그림-흐름", '{"줄":[[{"이름":1,"곳":"secret"}]]}'],
    ["받는곳이 없음", "그림-관계", '{"줄":[{"보내는곳":"secret","무엇":"나"}]}'],
    ["내용이 없음", "도구-골라보기", '{"항목":[{"이름":"secret"}]}'],
    ["제목이 글이 아님", "도구-골라보기", '{"제목":["secret"],"항목":[{"이름":"가","내용":"나"}]}'],
    ["JSON 이 목록", "그림-관계", '["secret"]'],
    ["JSON 이 null", "그림-관계", "null"],
  ])("읽을 수 없으면 원문 없이 알린다 — %s", (_name, tag, json) => {
    expect(split(`\`\`\`${tag}`, json, "```")).toEqual([UNREADABLE]);
  });

  it.each([
    ["인용 안", ["> ```그림-흐름", '> {"줄":[[{"이름":"신청"},{"이름":"심사"}]]}', "> ```"]],
    ["인용 안의 인용", ["> > ```그림-흐름", '> > {"줄":[[{"이름":"신청"},{"이름":"심사"}]]}', "> > ```"]],
    ["목록 표식 뒤", ["- ```그림-흐름", '  {"줄":[[{"이름":"신청"},{"이름":"심사"}]]}', "  ```"]],
  ])("%s에서 연 울타리도 읽는다", (_name, lines) => {
    expect(split("앞", "", ...lines, "", "뒤")).toEqual([text("앞"), text("신청 → 심사"), text("뒤")]);
  });

  it("한 줄짜리 백틱 세 개는 울타리가 아니다", () => {
    expect(split("```가```", "나")).toEqual([text("```가```\n나")]);
  });
});

describe("확인 대기 — 안의 글은 어디에도 넣지 않는다", () => {
  const SECRET = '{"질문":"secret 질문","근거와빈곳":"secret 근거"}';
  const NFD = "확인-대기".normalize("NFD");

  it.each([
    ["정상", ["```확인-대기", SECRET, "```"]],
    ["깨진 JSON", ["```확인-대기", '{"질문":"secret', "```"]],
    ["안 닫힘", ["```확인-대기", SECRET, "", "secret 뒤 글"]],
    ["풀린 한글 꼬리표", [`\`\`\`${NFD}`, SECRET, "```"]],
    ["물결 울타리", ["~~~확인-대기", SECRET, "~~~"]],
    ["백틱 네 개", ["````확인-대기", "```", "secret", "````"]],
    ["들여 쓴 울타리", ["    ```  확인-대기  ", `    ${SECRET}`, "    ```"]],
    ["꼬리표 뒤에 다른 말", ["```확인-대기 secret", SECRET, "```"]],
    ["한 줄에 다 씀", [`\`\`\`확인-대기 ${SECRET} \`\`\``]],
    ["인용 안", ["> ```확인-대기", `> ${SECRET}`, "> ```"]],
    ["목록 표식 뒤", ["- ```확인-대기", SECRET, "```"]],
    ["인용 안에서 꼬리표를 다음 줄에 적음", ["> ```", "> 확인-대기", `> ${SECRET}`, "> ```"]],
    ["목록 표식 뒤에서 꼬리표를 다음 줄에 적음", ["1. ```", "   확인-대기", `   ${SECRET}`, "   ```"]],
    ["여는 줄이 백틱으로 끝났지만 아직 안 닫힘", ['```확인-대기 {"질문":"```', '","근거와빈곳":"secret"}', "```"]],
    ["여는 줄이 백틱 넷으로 끝났지만 아직 안 닫힘", ['```확인-대기 {"질문":"````', '","근거와빈곳":"secret"}', "```"]],
    ["내용 뒤 표식이 여는 것보다 짧아 아직 안 닫힘", ['````확인-대기 {"질문":"가"} ```', SECRET, "````"]],
    ["꼬리표를 다음 줄에 적고 안 닫음", ["```", "확인-대기", SECRET]],
    ["인용 안에서 꼬리표를 다음 줄에 적고 안 닫음", ["> ```", "> 확인-대기", `> ${SECRET}`]],
    ["꼬리표를 빈 줄 뒤에 적고 안 닫음", ["```", "", NFD, SECRET, "", "secret 뒤 글"]],
    ["꼬리표를 다음 줄에 적고 안 닫은 채 확인 대기가 또 열림", ["```", "확인-대기", SECRET, "```확인-대기", SECRET, "```"]],
    ["줄바꿈이 CR 뿐", [`\`\`\`확인-대기\r${SECRET}\r\`\`\``]],
    ["여는 줄에 백틱이 더 있고 다음 줄로 이어짐", ['```확인-대기 {"질문":"``` 뒤",', '"근거와빈곳":"secret"}', "```"]],
  ])("%s", (_name, lines) => {
    expect(split(...lines)).toEqual([PENDING]);
  });

  it("앞뒤 글은 남는다", () => {
    expect(split("앞", "```확인-대기", SECRET, "```", "뒤")).toEqual([text("앞"), PENDING, text("뒤")]);
  });

  it.each([
    ["상자 안", ["※ 앞", "```확인-대기", SECRET, "```"]],
    ["표의 몸 줄에 붙음", ["| 가 |", "|---|", "| ```확인-대기", SECRET, "```"]],
    ["꼬리표 없는 울타리가 안 닫힌 뒤", ["```", "앞", "```확인-대기", SECRET, "```"]],
    ["더 긴 울타리 안에서 꼬리표를 다음 줄에 적음", ["````", "```", "확인-대기", SECRET, "```", "````"]],
    ["더 긴 울타리 안 인용에서 꼬리표를 다음 줄에 적음", ["````", "> ```", `> ${NFD}`, `> ${SECRET}`, "> ```", "````"]],
    ["더 긴 울타리를 안 닫음", ["````", "```", "확인-대기", SECRET, "```"]],
    ["더 긴 울타리로 감쌈", ["````", "```확인-대기", SECRET, "```", "````"]],
    ["꼬리표를 다음 줄에 적은 덩어리", ["```", "확인-대기", SECRET, "```"]],
    ["그림 덩어리가 안 닫힌 뒤", ["```그림-흐름", "{", "```확인-대기", SECRET, "```"]],
  ])("다른 덩어리에 섞이지 않는다 — %s", (_name, lines) => {
    expect(all(...lines)).not.toContain("secret");
  });

  it("꼬리표 없는 덩어리의 글 가운데에 그 낱말이 있을 뿐이면 그대로 읽힌다", () => {
    expect(split("```", "이 단계는 확인-대기 상태입니다", "```")).toEqual([text("이 단계는 확인-대기 상태입니다")]);
  });
});

describe("한 줄에 다 쓴 확인 대기 뒤에 이어진 글", () => {
  const SECRET = '{"질문":"secret 질문"}';

  it.each([
    ["바로 뒤", '```확인-대기 {"질문":"secret"}``` 뒤 글'],
    ["빈칸을 둠", '```확인-대기 {"질문":"secret } ``` 안"} ``` 뒤 글'],
    ["닫는 표식이 더 긺", '```확인-대기 {"질문":"secret \\" }"} ````` 뒤 글'],
  ])("그 줄의 뒤 글과 다음 줄을 살린다: %s", (_name, line) => {
    expect(split(line, "", "다음 글")).toEqual([PENDING, text("뒤 글"), text("다음 글")]);
  });

  it.each([
    ["같은 표식", '```확인-대기 {"질문":"가"}``` 뒤 ```확인-대기', "```"],
    ["다른 표식", '```확인-대기 {"질문":"가"}``` ~~~~확인-대기 {', "~~~~"],
    ["셋째에서 안 닫힘", '```확인-대기 {"가":1}``` ```확인-대기 {"나":2}``` ```확인-대기 {', "```"],
  ])("뒤 글에서 또 연 확인 대기가 안 닫혔으면 다음 줄도 감춘다: %s", (_name, line, close) => {
    expect(split(line, SECRET, close, "다음 글")).toEqual([PENDING, text("다음 글")]);
    expect(all(line, SECRET)).not.toContain("secret");
  });

  it.each([
    ["바로 다음 줄", ["```확인-대기 참고 ```", SECRET, "```", "다음 글"]],
    ["빈 줄 뒤", ["```확인-대기 참고 ```", "", SECRET, "```", "다음 글"]],
    ["인용 안", ["> ```확인-대기 참고 ```", `> ${SECRET}`, "> ```", "다음 글"]],
  ])("설명만 적고 닫은 줄 다음에 내용이 이어지면 함께 감춘다: %s", (_name, lines) => {
    expect(split(...lines)).toEqual([PENDING, text("다음 글")]);
  });

  it("뒤 글에 확인 대기가 또 있으면 그 줄은 더 보이지 않는다", () => {
    expect(split('```확인-대기 {"질문":"가"}``` 뒤 ```확인-대기 {"질문":"secret"}```', "", "다음 글")).toEqual([PENDING, text("다음 글")]);
  });
});

describe("한 줄 표식 걷기", () => {
  it.each([
    ["**굵게** 와 짝 없는 **별표", "굵게 와 짝 없는 별표"],
    ["[[잘린 이름|온전한 제목]] 과 [[제목]]", "온전한 제목 과 제목"],
    ["[[가리킬 곳\\|보일 글]]", "보일 글"],
    ["[공고문](https://a.kr/b_(1)) 을 봅니다", "공고문 을 봅니다"],
    ['[공고문](/a "설명")', "공고문"],
    ["[필수](재직증명서 1부)", "[필수](재직증명서 1부)"],
    ["[필수](재직증명서) 와 [메일](mailto:a@b.go.kr)", "[필수](재직증명서) 와 메일"],
    ["`코드` 와 ```셋```", "코드 와 ```셋```"],
    ["![단추](/a.png)", "단추"],
    ["가<br>나<BR/>다<br />라", "가\n나\n다\n라"],
    ["<b>가</b> <script>", "<b>가</b> <script>"],
    ["  [1] 가  ", "[1] 가"],
  ])("%s", (raw, shown) => {
    expect(plainText(raw)).toBe(shown);
  });

  it("모든 조각의 글에 걷는다", () => {
    expect(split("# `가`", "", "- [[나]]", "", "※ [다](/x)")).toEqual([heading("가"), bullets("나"), note("다")]);
  });
});

describe("아주 긴 줄 — 던지지 않고 1초 안에 끝난다", () => {
  const long = (unit: string) => unit.repeat(Math.ceil(200_000 / unit.length));

  it.each(["*", "[", "|", "`", "~", "(", "![", "](", "[[", "[a](", "![a](", "`a", "**a", "<br ", "> ", "- ", "#", "확인-대기", "가"])(
    "「%s」 되풀이",
    (unit) => {
      const line = long(unit);
      const started = performance.now();
      splitBody(line);
      splitBody(`|${line}\n|---|\n|${line}`);
      splitBody(`※ ${line}\n- ${line}\n  ${line}`);
      plainText(line);
      expect(performance.now() - started).toBeLessThan(1000);
    },
  );

  it("깊게 겹친 JSON 과 긴 덩어리도 던지지 않는다", () => {
    expect(split("```그림-흐름", long("["), "```")).toEqual([UNREADABLE]);
    const rows = JSON.stringify({ 줄: Array.from({ length: 200_000 }, () => [{ 이름: "가" }]) });
    expect(split("```그림-흐름", rows, "```")).toHaveLength(200_000);
  });
});
