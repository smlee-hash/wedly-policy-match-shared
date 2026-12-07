#!/usr/bin/env node
// scripts/propagate/failure-report.mjs — 자동 반영 실패·배포 미확인 알림의 「칸(report)」을 만든다.
//
// 사용:
//   node failure-report.mjs failed <meta.json 경로> <errfile 경로>
//   node failure-report.mjs deploy
// 환경: APP_ID(필수 — erp·illua·lab) · PKG_SHA · PKG_SUBJECT · (deploy 만) APP_COMMIT
// 출력: ERP 알림 통로(`POST /api/internal/policy-lab/notify`)의 `report` 칸 JSON 한 개를 표준출력으로.
//   바깥 `kind`·`url` 은 notify.sh `--report` 가 씌운다. 종료 코드: 0 · APP_ID 가 틀리면 2.
//
// ★글은 여기서 만들지 않는다. ⚠️ 머리·무슨 일·영향·막힌 이유·할 일은 ERP 가 칸을 보고 만든다 —
//  이쪽은 정해진 칸만 보낸다(옛 판은 제목·줄 글을 이 저장소가 직접 지었다).
//
// ★ERP 계약(받는 쪽은 이미 운영 중 — 이 모양에서 벗어나면 400):
//   report = { app(필수: erp|illua|lab), stage?(prepare|push|artifact|deploy), step?(≤200자), error?(≤500자),
//              cause?(≤500자), commit?(16진수 7~40자), subject?(≤300자), appCommit?(16진수 7~40자) }
//   바깥·report 둘 다 `.strict()` 라 모르는 칸이 하나만 있어도 400 이다. 그래서
//   빈 값은 칸을 아예 빼고, 16진수가 아닌 commit 은 빼고, 4값 밖의 stage 도 뺀다.
//
// ★stage 는 「어디서 죽었나」다:
//   prepare  — 준비 단계가 죽어 meta.json{result:"failed"} 를 남겼다 → step·cause·error 를 meta 에서.
//   push     — 준비는 끝났는데(meta 가 failed 가 아님) 밀기 단계가 죽었다 → error 는 밀기 단계가 남긴 사유 파일에서.
//   artifact — meta.json 이 없거나 읽을 수 없다(산출물을 못 받았거나 못 풀었다) → error 는 사유 파일에서(있으면).
//   deploy   — 밀기는 성공했는데 30분 안에 배포본에 안 보였다 → commit(패키지)·subject·appCommit.
//
// ★입력은 전부 믿을 수 없는 글자다(meta.json 은 앱 코드가 돈 실행기에서 왔다). 파일은 lstat 으로 **보통 파일**
//  일 때만 읽고(FIFO 앞에서 멈추지 않게), 모든 글 칸은 제어문자(C0·DEL·C1)를 공백으로 바꾸고 공백을 접고
//  양끝을 다듬고 칸별 상한으로 자른다.
// ★어떤 입력에서도 예외로 죽지 않고 최소 `{"app":"<APP_ID>"}` 는 낸다 — 알림이 칸 하나 때문에 통째로 사라지지 않게.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export const APP_IDS = ["erp", "illua", "lab"];
export const STAGES = ["prepare", "push", "artifact", "deploy"];
/** 글 칸의 길이 상한 — ERP 스키마와 같다 */
export const LIMITS = { step: 200, error: 500, cause: 500, subject: 300 };
const HEX_COMMIT = /^[0-9a-f]{7,40}$/i;
const MERGE_PREFIX = "Merge pull request #";
const META_MAX_BYTES = 256 * 1024;
const ERRFILE_TAIL_BYTES = 8 * 1024;

/** 제어문자(C0·DEL·C1)를 공백으로 → 공백 접기 → 양끝 다듬기. 글자가 아니면 빈 문자열. */
export function collapse(value) {
  if (typeof value !== "string") return "";
  // ★정규식 안의 제어문자는 일부러 쓴 것이다 — 지우려는 대상이 바로 그 글자다.
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
}

// 짝 잃은 반쪽 글자(서로게이트) — `u` 깃발이 있으면 짝이 맞는 이모지는 한 글자로 읽혀 걸리지 않는다.
const LONE_SURROGATE = /[\uD800-\uDFFF]/gu;

/**
 * collapse 한 뒤 **UTF-16 길이**로 `max` 를 넘지 않게 자른다 — 자른 끝의 공백까지 다듬는다.
 * ★ERP 의 `z.string().max(n)` 은 `.length`(UTF-16 칸)를 센다. 글자(코드 포인트) 수로 자르면 이모지(2칸)가 섞인 글이
 *  상한을 넘어 400 으로 거절되고, 「실패 알림」은 `|| true` 라 알림이 조용히 사라진다. 이모지를 반으로 가르지는 않는다.
 * ★앞 단계(lib.sh 의 `.slice`)가 이모지를 반으로 잘라 남긴 짝 잃은 반쪽 글자는 지운다 — 슬랙에 깨진 글자로 가지 않게.
 */
export function cleanText(value, max) {
  const text = collapse(typeof value === "string" ? value.replace(LONE_SURROGATE, "") : value);
  if (text.length <= max) return text;
  let out = "";
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trim();
}

/** 합침 커밋의 제목인가(`Merge pull request #…`) */
export function isMergeSubject(subject) {
  return typeof subject === "string" && subject.trimStart().startsWith(MERGE_PREFIX);
}

/** 합침 커밋의 제목은 알림에서 쓸모가 없다 — 본문 첫 줄(PR 제목)로 바꾼다. 바꿀 것이 없으면 원래 제목 그대로 */
export function pickSubject(subject, body) {
  const original = typeof subject === "string" ? subject : "";
  if (!isMergeSubject(original)) return original;
  const first = String(body ?? "")
    .split(/\r\n|\r|\n/)
    .map(collapse)
    .find((line) => line !== "");
  return first ?? original;
}

/**
 * report 칸을 만든다. 순수 함수 — 파일·환경·git 은 건드리지 않는다(시험이 그대로 부른다).
 * @param {"failed"|"deploy"} mode
 * @param {{
 *   app?: string, pkgSha?: string, pkgSubject?: string, pkgBody?: string,
 *   meta?: unknown, errText?: string, appCommit?: string,
 * }} inputs  `meta` 는 읽어 낸 meta.json(개체가 아니면 「못 읽음」으로 본다), `errText` 는 밀기 단계의 사유 글.
 * @returns {Record<string, string>} 키 순서: app, stage, step, error, cause, commit, subject, appCommit
 */
export function buildReport(mode, inputs) {
  const i = inputs !== null && typeof inputs === "object" ? inputs : {};
  const report = { app: typeof i.app === "string" ? i.app : "" };
  const put = (key, value) => {
    if (value) report[key] = value;
  };
  const meta = i.meta !== null && typeof i.meta === "object" && !Array.isArray(i.meta) ? i.meta : null;

  if (mode === "deploy") {
    put("stage", "deploy");
  } else if (meta === null) {
    put("stage", "artifact");
    put("error", cleanText(i.errText, LIMITS.error));
  } else if (meta.result === "failed") {
    put("stage", "prepare");
    put("step", cleanText(meta.step, LIMITS.step));
    put("error", cleanText(meta.error, LIMITS.error));
    put("cause", cleanText(meta.cause, LIMITS.cause));
  } else {
    put("stage", "push");
    put("error", cleanText(i.errText, LIMITS.error));
  }

  const commit = collapse(i.pkgSha);
  if (HEX_COMMIT.test(commit)) put("commit", commit);
  put("subject", cleanText(pickSubject(i.pkgSubject, i.pkgBody), LIMITS.subject));
  if (mode === "deploy") {
    const appCommit = collapse(i.appCommit);
    if (HEX_COMMIT.test(appCommit)) put("appCommit", appCommit);
  }
  return report;
}

/**
 * 보통 파일의 끝 `maxBytes` 를 글로 읽는다(`wholeOnly` 면 그보다 크면 못 읽은 것으로 본다).
 * 보통 파일이 아니거나 못 읽으면 `null`. ★lstat 으로 종류를 보고, 열 때도 `O_NONBLOCK`·`O_NOFOLLOW` 를 줘서
 * 그 사이에 FIFO·링크로 바뀌어도 멈추지 않는다.
 */
function readPlainFile(file, maxBytes, wholeOnly) {
  try {
    if (typeof file !== "string" || file === "" || !fs.lstatSync(file).isFile()) return null;
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0) | (fs.constants.O_NOFOLLOW ?? 0);
    const fd = fs.openSync(file, flags);
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return null;
      if (wholeOnly && st.size > maxBytes) return null;
      const length = Math.min(st.size, maxBytes);
      const buf = Buffer.alloc(length);
      let done = 0;
      while (done < length) {
        const n = fs.readSync(fd, buf, done, length - done, st.size - length + done);
        if (n === 0) break;
        done += n;
      }
      const text = buf.toString("utf8", 0, done);
      return st.size > maxBytes ? text.replace(/^\uFFFD+/, "") : text;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** meta.json 을 읽는다. 없음·보통 파일 아님·너무 큼·JSON 아님·개체 아님 → null (= 「못 읽음」) */
export function readMeta(file) {
  const text = readPlainFile(file, META_MAX_BYTES, true);
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** 사유 파일의 끝 8KB. 없으면 빈 글 */
export function readErrFile(file) {
  return readPlainFile(file, ERRFILE_TAIL_BYTES, false) ?? "";
}

/** 합침 커밋 본문(`git log -1 --format=%b`) — 셸 없이 부르고, 무엇이든 틀리면 빈 글 */
function readCommitBody(sha) {
  if (!HEX_COMMIT.test(sha)) return "";
  try {
    return execFileSync("git", ["log", "-1", "--format=%b", sha, "--"], {
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return "";
  }
}

/** 환경·파일·git 에서 입력을 모아 report 를 만든다 — 직접 실행 경로에서만 부른다 */
function runCli(argv, env) {
  const app = env.APP_ID ?? "";
  if (!APP_IDS.includes(app)) {
    process.stderr.write(`failure-report: APP_ID 는 ${APP_IDS.join("·")} 중 하나여야 합니다(받은 값 ${app.length}글자)\n`);
    return 2;
  }
  const mode = argv[0] === "deploy" ? "deploy" : argv[0] === "failed" ? "failed" : "";
  let report = { app };
  try {
    if (mode === "") {
      process.stderr.write("failure-report: 사용법: failure-report.mjs failed <meta.json> <errfile> | deploy\n");
    } else {
      const pkgSha = env.PKG_SHA ?? "";
      const pkgSubject = env.PKG_SUBJECT ?? "";
      report = buildReport(mode, {
        app,
        pkgSha,
        pkgSubject,
        // 합침 커밋일 때만 git 을 부른다
        pkgBody: isMergeSubject(pkgSubject) ? readCommitBody(collapse(pkgSha)) : "",
        meta: mode === "failed" ? readMeta(argv[1]) : null,
        errText: mode === "failed" ? readErrFile(argv[2]) : "",
        appCommit: env.APP_COMMIT ?? "",
      });
    }
  } catch (err) {
    // 여기로 오면 코드 결함이다 — 그래도 알림은 최소 칸으로 나가야 한다.
    process.stderr.write(`failure-report: 칸을 만들다 예외가 났습니다(${err instanceof Error ? err.name : "?"}) — 앱 칸만 보냅니다\n`);
    report = { app };
  }
  process.stdout.write(`${JSON.stringify(report)}\n`);
  return 0;
}

// 직접 부른 경우에만 동작한다 — 시험은 위 함수를 그대로 가져다 쓴다.
const invokedAsCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsCli) {
  process.exitCode = runCli(process.argv.slice(2), process.env);
}
