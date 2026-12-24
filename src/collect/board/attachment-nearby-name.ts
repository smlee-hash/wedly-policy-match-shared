import type { HTMLElement, Node } from "node-html-parser";

/** 파일 이름의 끝. 뒤에 글자가 더 붙으면 이름이 아니다(`.docx` 를 `.doc` 로 자르지 않는다). */
const FILE_NAME = /^.*\.(?:pdf|hwpx?|hwpml|docx?|xlsx?|pptx?|zip|txt|md|jpe?g|png|gif)(?![A-Za-z0-9])/i;
/** 링크에서 몇 겹 위까지 보나. 실측: 중소벤처기업부 2겹(`div.link`→`li`), 중소기업중앙회·남양주 1겹. */
const MAX_CLIMB = 3;

function textNodesOf(el: HTMLElement, out: string[] = []): string[] {
  for (const child of el.childNodes as Node[]) {
    if (child.nodeType === 3) out.push(child.text);
    else if (child.nodeType === 1) textNodesOf(child as HTMLElement, out);
  }
  return out;
}

/**
 * 단추 글자가 「다운로드」뿐인 첨부의 **진짜 파일 이름**을 단추 옆 글자에서 찾는다(NO.1075).
 *
 * 이름이 없으면 주소 끝의 `download.do` 가 이름으로 저장된다 — 화면에 뜻 없는 이름이 보이고,
 * 「공고문」을 먼저 읽는 순서도 못 정한다. 2026-12-24 실측: 열린 공고의 첨부 약 180개가 그랬다.
 *
 * 가까운 상자부터 위로 올라가며 본다. 한 상자에 파일 이름이 둘 이상이면 어느 것이 이 링크의
 * 이름인지 알 수 없으므로 포기한다 — 틀린 이름을 붙이는 것보다 낫다.
 */
export function nearbyFileName(link: HTMLElement): string {
  let el = link.parentNode as HTMLElement | null;
  for (let i = 0; i < MAX_CLIMB && el; i += 1) {
    const names = new Set<string>();
    for (const t of textNodesOf(el)) {
      const name = t.replace(/\s+/g, " ").trim().match(FILE_NAME)?.[0];
      if (name) names.add(name);
    }
    if (names.size === 1) return [...names][0];
    if (names.size > 1) return "";
    el = el.parentNode as HTMLElement | null;
  }
  return "";
}
