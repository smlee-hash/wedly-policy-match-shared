#!/usr/bin/env node
// scripts/propagate/cause-line.mjs <로그 파일> — 앱 후처리 단계의 로그에서 「실제 오류 문장」 한 줄을 뽑는다.
//
// 왜 있나(2026-10-07 실측, 실행 37555250224): ERP 의 `npm run design:check` 가 실패했을 때
//   슬랙 알림에는 「후처리 실패: npm run design:check」 한 줄뿐이었다. 정작 사람이 알아야 할 까닭
//   (「배포를 막습니다. 서버 영향 검토: 기준 커밋·자동 범위가 현재 변경과 다릅니다.」)은 로그 맨 끝줄에만 있었다.
//   그래서 propagate.sh 가 단계 출력을 임시 파일로도 받아 두고, 실패하면 이 도구로 까닭 한 줄을 뽑아
//   meta.json 의 `cause` 에 담는다 → 밀기 job 이 읽어 알림의 칸으로 보낸다.
//
// 사용: node cause-line.mjs <로그 파일>   → 표준출력에 한 줄(없으면 빈 출력). 어떤 경우에도 종료 코드는 0.
//
// 고르는 규칙(순서대로):
//   ① 색·커서 이스케이프(ANSI)를 지우고, 남은 제어문자는 공백으로 바꾼 뒤, 줄(`\n`·`\r`)로 나눈다.
//   ② 버리는 줄: 빈 줄 · npm 잡음(`npm ERR!`·`npm error`·`npm warn`·`npm notice`) ·
//      `> ` 로 시작하는 줄(npm 스크립트 머리·코드 조각) · `at ` 로 시작하는 스택 줄 · `Node.js v…` 줄.
//   ③ 남은 줄 중 `/막습니다|실패|오류|error|failed/i` 에 맞는 **마지막** 줄. 하나도 없으면 남은 줄의 마지막 줄.
//   ④ 공백을 접고 양끝을 다듬은 뒤 400자로 자른다.
//
// ★로그가 커도 멈추지 않게: 보통 파일일 때만(lstat) 열고 **끝 64KB** 만 읽는다.
//  이름있는 통로(FIFO)·링크·폴더는 열지 않고 빈 출력으로 끝난다(알림의 마지막 보루라 스스로 지킨다).
// ★이 글은 앱 코드가 돈 실행기의 출력에서 온 것이다 — 믿을 수 없는 글자라 여기서 제어문자를 지우고,
//  meta.json 에 담을 때(lib.sh)와 알림 칸을 만들 때(failure-report.mjs)도 같은 규칙을 한 번씩 더 적용한다.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const TAIL_BYTES = 64 * 1024;
const MAX_LEN = 400;

// 색·커서 이스케이프: CSI(`ESC [ … 끝글자`) · OSC(`ESC ] … BEL 또는 ESC \`) · 그 밖의 두 글자짜리 `ESC x`.
// ★정규식 안의 제어문자는 일부러 쓴 것이다 — 지우려는 대상이 바로 그 글자다.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\u001b[@-Z\\-_]/g;
// 줄바꿈(\n·\r)만 남기고 나머지 C0·DEL·C1 은 공백으로 — 줄 나누기가 그 뒤에 온다.
// eslint-disable-next-line no-control-regex
const CONTROL_KEEP_NEWLINE = /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

const NPM_NOISE = /^npm (?:ERR!|error|warn|notice)/;
const NODE_BANNER = /^Node\.js v/;
const STACK_LINE = /^\s*at /;
const CAUSE_WORDS = /막습니다|실패|오류|error|failed/i;

/** 글자 수(코드 포인트)로 자른다 — 이모지 한가운데를 가르지 않는다 */
function clip(text, max) {
  return text.length <= max ? text : Array.from(text).slice(0, max).join("");
}

/**
 * 로그 글에서 까닭 한 줄을 고른다. 순수 함수 — 시험이 이것을 그대로 부른다.
 * @param {string} text 로그 전체(또는 끝부분)
 * @returns {string} 까닭 한 줄(400자 이내). 고를 줄이 없으면 빈 문자열.
 */
export function causeLine(text) {
  if (typeof text !== "string" || text === "") return "";
  const lines = text
    .replace(ANSI, "")
    .replace(CONTROL_KEEP_NEWLINE, " ")
    .split(/\r\n|\r|\n/)
    .filter((raw) => {
      const trimmed = raw.trim();
      if (trimmed === "") return false;
      if (NPM_NOISE.test(trimmed)) return false;
      if (raw.startsWith("> ")) return false;
      if (STACK_LINE.test(raw)) return false;
      if (NODE_BANNER.test(trimmed)) return false;
      return true;
    })
    .map((raw) => raw.replace(/\s+/g, " ").trim());
  if (lines.length === 0) return "";
  let picked = lines[lines.length - 1];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (CAUSE_WORDS.test(lines[i])) {
      picked = lines[i];
      break;
    }
  }
  return clip(picked, MAX_LEN);
}

/**
 * 파일의 끝 `maxBytes` 만 읽는다. 보통 파일이 아니거나 못 읽으면 빈 문자열(던지지 않는다).
 * ★lstat 으로 종류를 보고, 열 때도 `O_NONBLOCK`·`O_NOFOLLOW` 를 줘서 그 사이에 FIFO·링크로 바뀌어도 멈추지 않는다.
 */
export function readTail(file, maxBytes = TAIL_BYTES) {
  try {
    if (!fs.lstatSync(file).isFile()) return "";
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0) | (fs.constants.O_NOFOLLOW ?? 0);
    const fd = fs.openSync(file, flags);
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return "";
      const length = Math.min(st.size, maxBytes);
      const buf = Buffer.alloc(length);
      let done = 0;
      while (done < length) {
        const n = fs.readSync(fd, buf, done, length - done, st.size - length + done);
        if (n === 0) break;
        done += n;
      }
      const text = buf.toString("utf8", 0, done);
      // 끝부분만 읽었다면 첫 글자가 한글 한가운데에서 잘렸을 수 있다 — 깨진 글자(U+FFFD)는 버린다.
      return st.size > maxBytes ? text.replace(/^\uFFFD+/, "") : text;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return "";
  }
}

// 직접 부른 경우에만 파일을 읽어 출력한다 — 시험은 위 함수를 그대로 가져다 쓴다.
const invokedAsCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsCli) {
  const file = process.argv[2];
  const line = file ? causeLine(readTail(file)) : "";
  if (line) process.stdout.write(`${line}\n`);
}
