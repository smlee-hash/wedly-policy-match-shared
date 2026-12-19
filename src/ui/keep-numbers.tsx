// 숫자 덩어리 한 줄 묶기(아이폰 Safari WebKit 의 keep-all 숫자 가운데 줄바꿈 방지).
//
// 쓰는 곳: 휴대폰에서 word-break: keep-all 이 걸린 글 줄이나 표 칸에 쉼표·점·쌍점·빗금·줄표가 든
// 숫자(예: 「2,680건」「5,000만원」「2026-12-19 08:00」)를 넣을 때 쓴다.
// 불러오기: `import { keepNumbers } from "../keep-numbers";`
// 사용 예: `<p>{keepNumbers("정책자금·보증 5,000만원")}</p>`
// 쓰면 안 되는 곳: flex·grid 컨테이너의 바로 안쪽(조각마다 따로 줄 세워진다)에는 쓰지 말고, 그 안의 글 요소에 쓴다.
// 실제 모양은 소비 앱(ERP 등)의 `.keep-number` CSS 규칙이 정한다(규칙이 없는 앱에서는 글 모양이 그대로다).
import { createElement, type ReactNode } from "react";

/**
 * 쉼표·점·쌍점·빗금·붙임표로 이어진 숫자 + 앞뒤에 띄어쓰기 없이 붙은 글자(한글·영문 등 낱자와 %).
 * 조각 끝이 줄바꿈 자리가 되어 「5,000만|원」처럼 낱말 가운데가 갈리지 않도록 붙은 글자를 함께 품는다.
 */
const NUMBER_RUN = /[\p{L}\p{M}]*\d+(?:[,.:/-]\d+)+[\p{L}\p{M}\p{N}%]*/gu;

export const KEEP_NUMBER_CLASS = "keep-number";

export interface NumberRunPiece {
  text: string;
  /** true 면 한 줄로 묶을 숫자 덩어리다. */
  number: boolean;
}

/** 글을 「숫자 덩어리」와 「나머지」 조각으로 나눈다. 조각을 이어 붙이면 원래 글과 같다. */
export function splitNumberRuns(text: string): NumberRunPiece[] {
  const pieces: NumberRunPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(NUMBER_RUN)) {
    const start = m.index ?? 0;
    if (start > last) pieces.push({ text: text.slice(last, start), number: false });
    pieces.push({ text: m[0], number: true });
    last = start + m[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last), number: false });
  return pieces;
}

/** React 글자용 — 숫자 덩어리만 `.keep-number` 조각으로 감싼다. 감쌀 게 없으면 글을 그대로 돌려준다. */
export function keepNumbers(text: string): ReactNode {
  const pieces = splitNumberRuns(text);
  if (!pieces.some((p) => p.number)) return text;
  return pieces.map((p, i) =>
    p.number ? createElement("span", { key: i, className: KEEP_NUMBER_CLASS }, p.text) : p.text,
  );
}
