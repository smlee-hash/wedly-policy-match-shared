import { describe, expect, it } from "vitest";
import { bodyBoxesOf, bodyImageAttachments, bodyImageText } from "./body-images";
import { readBoardDetail } from "./detail-fill";
import { parseHtml } from "./html";
import type { BoardConfig, PolicyAttachmentRequest } from "./types";
import { itpConfig } from "./sources/itp";

const ORIGIN = new URL(itpConfig.baseUrl).origin;
const DETAIL = `${ORIGIN}/view?no=1`;
const NOTICE = "2027년 소상공인 특례보증 안내입니다. 업력 6개월이 지난 사업자는 최대 5천만원까지 신청할 수 있습니다.";
const boxes = (html: string) => [parseHtml(html)];

describe("그림 설명에 옮겨 적은 공고문", () => {
  it("긴 한글 설명만 옮긴다 — 이름표·파일 이름은 넘긴다", () => {
    const html = `<img alt="공고 포스터"><img alt="2027년 상반기 소상공인 정책자금 안내 포스터 최종본.jpg"><img alt="${NOTICE}">`;
    expect(bodyImageText(boxes(html), "")).toBe(NOTICE);
  });

  it("본문에 이미 있는 글과 되풀이된 설명은 한 번만 남긴다", () => {
    expect(bodyImageText(boxes(`<img alt="${NOTICE}">`), `안내 ${NOTICE.replace(/ /g, "\n")}`)).toBe("");
    expect(bodyImageText(boxes(`<img alt="${NOTICE}"><img alt="${NOTICE}">`), "")).toBe(NOTICE);
  });
});

describe("본문 그림의 주소", () => {
  const urls = (html: string) => bodyImageAttachments(itpConfig, boxes(html), DETAIL).map((a) => a.url);

  it("이름은 차례대로, 주소는 상세 문서 기준으로 푼다", () => {
    const got = bodyImageAttachments(itpConfig, boxes(`<img src="/a/1.JPG"><img src="2.png"><img src="/image?id=3">`), DETAIL);
    expect(got.map((a) => [a.name, a.url])).toEqual([
      ["본문 그림 1.jpg", `${ORIGIN}/a/1.JPG`],
      ["본문 그림 2.png", `${ORIGIN}/2.png`],
      ["본문 그림 3", `${ORIGIN}/image?id=3`],
    ]);
  });

  it("역슬래시 주소도 읽는다", () => {
    expect(urls(`<img src="\\upload_file\\bbs\\n.jpg">`)).toEqual([`${ORIGIN}/upload_file/bbs/n.jpg`]);
  });

  it("바깥 호스트·글에 박힌 그림·단추·되풀이는 담지 않는다", () => {
    const html = `<img src="https://evil.example/x.jpg"><img src="data:image/png;base64,AAAA"><img src="javascript:alert(1)">
      <img src="/img/btn_down.gif"><img src="/img/icon-1.png"><img><img src="/line_notice.jpg"><img src="/n.jpg"><img src="/n.jpg">`;
    expect(urls(html)).toEqual([`${ORIGIN}/n.jpg`]);
  });

  it("한 공고에 열 장까지만 남긴다", () => {
    expect(urls(Array.from({ length: 14 }, (_, i) => `<img src="/p${i}.jpg">`).join(""))).toHaveLength(10);
  });
});

describe("상세 읽기에 이어 붙인다", () => {
  const file: PolicyAttachmentRequest = { name: "공고문.hwpx", url: `${ORIGIN}/a.hwpx`, kind: "hwpx" };
  const image: PolicyAttachmentRequest = { name: "포스터.jpg", url: `${ORIGIN}/p.jpg`, kind: "etc" };
  const read = async (html: string, over: Partial<BoardConfig>) => {
    const got = await readBoardDetail({ ...itpConfig, detailFetch: async () => html, ...over }, DETAIL);
    if (got.kind !== "ok") throw new Error(got.reason);
    return got;
  };
  const box = (inner: string) => `<div class="b">${inner}</div>`;
  const onlyWithout = { detailContentSelector: "div.b", detailContentOnlyWithoutAttachments: true } as const;

  it("첨부 공고문이 있으면 화면 글을 비운다 — 앱이 첨부에서 본문을 뽑게", async () => {
    const got = await read(box(NOTICE), { ...onlyWithout, detailAttachments: () => [file] });
    expect([got.text, got.attachments]).toEqual(["", { list: [file] }]);
  });

  it("첨부가 없거나 그림뿐이면 화면 글을 싣는다", async () => {
    expect((await read(box(NOTICE), { ...onlyWithout, detailAttachments: () => [] })).text).toBe(NOTICE);
    expect((await read(box(NOTICE), { ...onlyWithout, detailAttachments: () => [image] })).text).toBe(NOTICE);
  });

  it("첨부 확인이 실패하면 화면 글을 비운다 — 채우면 첨부 공고문을 다시 읽지 않는다", async () => {
    const got = await read(box(NOTICE), {
      ...onlyWithout,
      detailAttachmentsAsync: async () => {
        throw new Error("첨부 목록 시간 초과");
      },
    });
    expect([got.text, got.attachments]).toEqual(["", { error: "첨부 목록 시간 초과" }]);
  });

  it("그림 설명의 공고문을 본문 뒤에 잇는다", async () => {
    const got = await read(box(`안내드립니다. <img src="/n.jpg" alt="${NOTICE}">`), { detailContentSelector: "div.b", detailAttachments: () => [] });
    expect(got.text).toBe(`안내드립니다.\n\n${NOTICE}`);
    expect(got.attachments).toEqual({ list: [] });
  });

  it("글도 첨부도 없으면 본문 그림의 주소를 남긴다", async () => {
    const got = await read(box(`<img src="/n.jpg" alt="포스터">`), { detailContentSelector: "div.b", detailAttachments: () => [] });
    expect(got.attachments).toEqual({ list: [{ name: "본문 그림 1.jpg", url: `${ORIGIN}/n.jpg`, kind: expect.any(String) }] });
  });

  it("본문 0자에 첨부가 있으면 그림 설명도 싣지 않는다", async () => {
    const got = await read(box(`<img src="/n.jpg" alt="${NOTICE}">`), { detailContentSelector: "div.b", detailAttachments: () => [file] });
    expect(got.text).toBe("");
  });
});

it("본문 상자 — 선택자도 직접 조달도 없는 게시판은 화면 전체를 본문으로 보지 않는다", () => {
  const rest = { ...itpConfig, detailContentSelector: undefined, detailFetch: undefined };
  expect(bodyBoxesOf(rest, "<p>머리글</p>")).toEqual([]);
  expect(bodyBoxesOf({ ...rest, detailFetch: async () => "" }, "<p>본문</p>")).toHaveLength(1);
});
