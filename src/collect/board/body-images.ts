/**
 * 본문을 **그림으로 붙인 공고**를 읽는다(NO.1075).
 *
 * 왜(2026-12-24 운영 실측): 열린 공고 중 본문도 첨부도 0인 줄의 원문을 열어 보니, 부산·전북·세종신보·
 * 메인비즈·한국디자인진흥원처럼 공고문을 그림으로 붙인 글이 많았다. 두 가지가 버려지고 있었다.
 * · 그림의 **설명 글자**(`alt`) — 공고문 전체를 옮겨 적은 곳이 있다(부산신보 674자·사회적기업진흥원 561자).
 * · 그림 **주소** — 아무 기록이 없어 「내용 없는 공고」로만 남고, 사람이 볼 자리도 없었다.
 * 글자를 지어내지 않는다. 사이트가 적어 둔 설명 글자만 옮기고, 그림은 주소만 남긴다.
 */
import { attachmentKindOf } from "../../engine/types";
import { allowedHostsOf } from "./engine";
import { absolutize, decodeHtmlEntities, parseHtml } from "./html";
import type { BoardConfig, PolicyAttachmentRequest } from "./types";

/** 이보다 짧은 본문은 「자세한 내용은 붙임 참조」 같은 표지문이라 공고 내용으로 세지 않는다. */
export const MIN_BODY_CHARS = 50;
/** 설명 글자가 이보다 짧으면 「공고 포스터」 같은 이름표다. */
const MIN_ALT_CHARS = 30;
/** 한 공고에 남기는 본문 그림 수. 실측 최대 7장(세종신보). */
const MAX_BODY_IMAGES = 10;

const IMAGE_FILE_NAME = /\.(?:jpe?g|png|gif|bmp|webp|svg|tiff?)$/i;
const KOREAN_WORDS = /[가-힣]+\s+[가-힣]+/;
/** 글머리표·단추·로고. 주소의 마지막 이름에만 건다. */
const DECORATION = /^(?:ico|icon|btn|button|bullet|blank|spacer|logo|loading|arrow|line|dot|emoticon|emoji)(?:[_\-.\d]|$)/i;

type Box = ReturnType<typeof parseHtml>;

/**
 * 본문 상자. 선택자를 적은 게시판은 그 상자만 본다.
 * 상세를 직접 조달하는 게시판(`detailFetch`)은 돌려준 글이 이미 본문이라, 선택자가 없으면 그 글 전체를 본다.
 */
export function bodyBoxesOf(cfg: BoardConfig, contentHtml: string): Box[] {
  if (cfg.detailContentSelector) return parseHtml(contentHtml).querySelectorAll(cfg.detailContentSelector);
  return cfg.detailFetch ? [parseHtml(contentHtml)] : [];
}

/** 그림 설명에 옮겨 적은 공고문. 파일 이름·이름표·본문에 이미 있는 글은 뺀다. */
export function bodyImageText(boxes: Box[], bodyText: string): string {
  const squeeze = (s: string) => s.replace(/\s+/g, "");
  const known = squeeze(bodyText);
  const out: string[] = [];
  for (const img of boxes.flatMap((b) => b.querySelectorAll("img"))) {
    const alt = decodeHtmlEntities(img.getAttribute("alt") ?? "").replace(/\s+/g, " ").trim();
    if (alt.length < MIN_ALT_CHARS || IMAGE_FILE_NAME.test(alt) || !KOREAN_WORDS.test(alt)) continue;
    if (out.includes(alt) || known.includes(squeeze(alt))) continue;
    out.push(alt);
  }
  return out.join("\n\n");
}

/** 주소의 마지막 이름. 주소로 못 읽으면 빈 글. */
function lastPathName(url: URL): string {
  return url.pathname.split("/").pop() ?? "";
}

/**
 * 본문 그림의 주소를 첨부로 만든다 — 상세 화면과 「사람 확인 목록」에서 열어 볼 수 있게.
 * 그 게시판이 허용한 호스트의 http(s) 주소만. 글에 박힌 그림(`data:`)과 단추·로고는 뺀다.
 */
export function bodyImageAttachments(cfg: BoardConfig, boxes: Box[], detailUrl: string): PolicyAttachmentRequest[] {
  const hosts = new Set(allowedHostsOf(cfg));
  const out: PolicyAttachmentRequest[] = [];
  const seen = new Set<string>();
  for (const img of boxes.flatMap((b) => b.querySelectorAll("img"))) {
    // 역슬래시 주소(메인비즈 `\upload_file\bbs\…`)는 URL 이 빗금으로 바꿔 읽는다.
    const src = decodeHtmlEntities(img.getAttribute("src") ?? "").trim();
    if (!src) continue;
    let url: URL;
    try {
      url = new URL(absolutize(src, detailUrl));
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || !hosts.has(url.host) || DECORATION.test(lastPathName(url))) continue;
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    const ext = lastPathName(url).match(IMAGE_FILE_NAME)?.[0].toLowerCase() ?? "";
    const name = `본문 그림 ${out.length + 1}${ext}`;
    out.push({ name, url: url.href, kind: attachmentKindOf(name) });
    if (out.length >= MAX_BODY_IMAGES) break;
  }
  return out;
}
