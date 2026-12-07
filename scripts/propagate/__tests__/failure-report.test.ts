import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import {
  APP_IDS,
  buildReport,
  cleanText,
  collapse,
  isMergeSubject,
  LIMITS,
  pickSubject,
  readErrFile,
  readMeta,
  STAGES,
} from "../failure-report.mjs";

/**
 * `scripts/propagate/failure-report.mjs` 시험 — 알림 통로(ERP `POST /api/internal/policy-lab/notify`)의 `report` 칸을 만든다.
 *
 * ★ERP 계약: report = { app(필수 erp|illua|lab), stage?(prepare|push|artifact|deploy), step?(≤200), error?(≤500),
 *   cause?(≤500), commit?(16진수 7~40), subject?(≤300), appCommit?(16진수 7~40) }.
 *   바깥·report 둘 다 `.strict()` 라 모르는 칸이 하나만 있어도 400 이므로, 이 도구는 **이 여덟 칸 말고는 절대 내지 않고**
 *   빈 값·틀린 16진수·4값 밖의 stage 는 칸째 뺀다.
 * ★입력은 전부 믿을 수 없는 글자다(meta.json 은 앱 코드가 돈 실행기에서 왔다) — 제어문자 정리·길이 상한·보통 파일만 읽기를 잰다.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = resolve(HERE, "../failure-report.mjs");
const ALLOWED_KEYS = ["app", "stage", "step", "error", "cause", "commit", "subject", "appCommit"];
const SHA = "0123456789abcdef0123456789abcdef01234567";

describe("buildReport — failed", () => {
  it("준비 단계가 죽었다(meta.result=failed) → stage=prepare + step·error·cause 를 meta 에서", () => {
    const r = buildReport("failed", {
      app: "erp",
      pkgSha: SHA,
      pkgSubject: "NO.516 알림 고침",
      meta: {
        app: "erp",
        result: "failed",
        step: "npm run design:check",
        error: "[erp] 후처리 실패: npm run design:check",
        cause: "배포를 막습니다. 서버 영향 검토: 기준 커밋이 다릅니다.",
      },
      errText: "밀기 단계가 남긴 글(쓰이지 않는다)",
    });
    expect(r).toEqual({
      app: "erp",
      stage: "prepare",
      step: "npm run design:check",
      error: "[erp] 후처리 실패: npm run design:check",
      cause: "배포를 막습니다. 서버 영향 검토: 기준 커밋이 다릅니다.",
      commit: SHA,
      subject: "NO.516 알림 고침",
    });
    // 키 순서 고정: app, stage, step, error, cause, commit, subject
    expect(Object.keys(r)).toEqual(["app", "stage", "step", "error", "cause", "commit", "subject"]);
  });

  it("준비 단계 실패인데 step·cause 가 없으면 그 칸은 빠진다", () => {
    const r = buildReport("failed", { app: "lab", meta: { result: "failed", error: "npm 설치 실패" } });
    expect(r).toEqual({ app: "lab", stage: "prepare", error: "npm 설치 실패" });
  });

  it("준비는 끝났는데(meta.result 가 failed 가 아님) 알림이 왔다 → stage=push + error 는 사유 파일에서", () => {
    for (const result of ["prepared", "updated", "unchanged", undefined]) {
      const r = buildReport("failed", {
        app: "illua",
        meta: { app: "illua", result, error: "meta 의 error 는 쓰이지 않는다", step: "x", cause: "y" },
        errText: "[illua] 3회 시도 후 푸시 실패",
      });
      expect(r, String(result)).toEqual({ app: "illua", stage: "push", error: "[illua] 3회 시도 후 푸시 실패" });
    }
  });

  it("meta.json 을 못 읽었다(null·개체 아님) → stage=artifact + error 는 사유 파일에서", () => {
    for (const meta of [null, undefined, "글자", 7, [], [{ result: "failed" }]]) {
      const r = buildReport("failed", { app: "erp", meta, errText: "산출물을 풀지 못했습니다" });
      expect(r, JSON.stringify(meta)).toEqual({ app: "erp", stage: "artifact", error: "산출물을 풀지 못했습니다" });
    }
    // 사유 파일도 없으면 stage 만
    expect(buildReport("failed", { app: "erp", meta: null })).toEqual({ app: "erp", stage: "artifact" });
  });

  it("commit 은 16진수 7~40자일 때만 싣는다 — 틀린 값은 칸째 뺀다(ERP 가 400 으로 돌려보낸다)", () => {
    const base = { app: "erp", meta: { result: "failed" } };
    expect(buildReport("failed", { ...base, pkgSha: "abcdef1" }).commit).toBe("abcdef1");
    expect(buildReport("failed", { ...base, pkgSha: "ABCDEF1234" }).commit).toBe("ABCDEF1234");
    for (const bad of ["abcdef", "g123456", "", "0123456789abcdef0123456789abcdef012345678", "abc def1", undefined, 123]) {
      expect(buildReport("failed", { ...base, pkgSha: bad as string }), String(bad)).not.toHaveProperty("commit");
    }
    // 끝의 줄바꿈은 정리한 뒤 판단한다(셸 변수에 개행이 붙어 와도 올바른 SHA 는 산다)
    expect(buildReport("failed", { ...base, pkgSha: "abcdef1\n" }).commit).toBe("abcdef1");
  });

  it("글 칸은 제어문자를 공백으로 바꾸고 공백을 접고 칸별 상한으로 자른다", () => {
    const r = buildReport("failed", {
      app: "erp",
      meta: {
        result: "failed",
        step: `단계\u0000\u0007  하나\n둘${"가".repeat(300)}`,
        error: `오류\u001b[31m 빨강\u0085${"나".repeat(600)}`,
        cause: `까닭\t\t${"다".repeat(600)}`,
      },
      pkgSubject: `제목\r\n두 줄${"라".repeat(400)}`,
    });
    expect(Array.from(r.step ?? "")).toHaveLength(LIMITS.step);
    expect(r.step?.startsWith("단계 하나 둘")).toBe(true);
    expect(Array.from(r.error ?? "")).toHaveLength(LIMITS.error);
    expect(r.error?.startsWith("오류 [31m 빨강 ")).toBe(true);
    expect(Array.from(r.cause ?? "")).toHaveLength(LIMITS.cause);
    expect(r.cause?.startsWith("까닭 ")).toBe(true);
    expect(Array.from(r.subject ?? "")).toHaveLength(LIMITS.subject);
    expect(r.subject?.startsWith("제목 두 줄")).toBe(true);
    // eslint-disable-next-line no-control-regex
    expect(JSON.stringify(r)).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  });

  it("글자가 아닌 칸(숫자·개체·null)은 그 칸을 뺀다 — 던지지 않는다", () => {
    const r = buildReport("failed", {
      app: "erp",
      meta: { result: "failed", step: 7, error: { a: 1 }, cause: null },
      pkgSubject: 5 as unknown as string,
    });
    expect(r).toEqual({ app: "erp", stage: "prepare" });
  });

  it("입력이 개체가 아니어도 던지지 않고 app 만 남긴다", () => {
    expect(buildReport("failed", undefined)).toEqual({ app: "", stage: "artifact" });
    expect(buildReport("failed", null as never)).toEqual({ app: "", stage: "artifact" });
    expect(buildReport("failed", { app: 5 as never })).toEqual({ app: "", stage: "artifact" });
  });

  it("어떤 입력에서도 허용된 여덟 칸 밖의 키를 내지 않는다 — 앞 단계가 건넨 모르는 칸이 새지 않는다", () => {
    const r = buildReport("failed", {
      app: "erp",
      meta: { result: "failed", step: "s", error: "e", cause: "c", title: "T", lines: ["x"], evil: "1", __proto__: { z: 1 } },
      errText: "x",
      pkgSha: SHA,
      pkgSubject: "s",
      appCommit: SHA,
      extra: "무시",
    } as never);
    for (const key of Object.keys(r)) expect(ALLOWED_KEYS, key).toContain(key);
    // failed 모드에서는 appCommit 이 나가지 않는다
    expect(r).not.toHaveProperty("appCommit");
  });
});

describe("buildReport — deploy", () => {
  it("배포 미확인 → stage=deploy + commit·subject·appCommit", () => {
    const r = buildReport("deploy", {
      app: "erp",
      pkgSha: SHA,
      pkgSubject: "NO.516 알림 고침",
      appCommit: "fedcba9876543210fedcba9876543210fedcba98",
    });
    expect(r).toEqual({
      app: "erp",
      stage: "deploy",
      commit: SHA,
      subject: "NO.516 알림 고침",
      appCommit: "fedcba9876543210fedcba9876543210fedcba98",
    });
    expect(Object.keys(r)).toEqual(["app", "stage", "commit", "subject", "appCommit"]);
  });

  it("deploy 에서는 meta·사유 파일을 쓰지 않는다 — step·error·cause 칸이 없다", () => {
    const r = buildReport("deploy", {
      app: "lab",
      pkgSha: SHA,
      meta: { result: "failed", step: "x", error: "e", cause: "c" },
      errText: "사유",
    });
    expect(r).not.toHaveProperty("step");
    expect(r).not.toHaveProperty("error");
    expect(r).not.toHaveProperty("cause");
    expect(r.stage).toBe("deploy");
  });

  it("appCommit 이 16진수가 아니거나 비면 그 칸을 뺀다", () => {
    for (const bad of ["", "zzzzzzz", "abc", "abcdef1; rm -rf /", undefined]) {
      expect(buildReport("deploy", { app: "erp", pkgSha: SHA, appCommit: bad }), String(bad)).not.toHaveProperty("appCommit");
    }
  });

  it("제목이 비면 subject 칸이 없다", () => {
    expect(buildReport("deploy", { app: "erp", pkgSha: SHA, pkgSubject: "  \n " })).not.toHaveProperty("subject");
  });

  it("합침 커밋 제목이면 본문 첫 줄(PR 제목)을 subject 로 쓴다", () => {
    const r = buildReport("deploy", {
      app: "erp",
      pkgSha: SHA,
      pkgSubject: "Merge pull request #401 from smlee-hash/loop/x",
      pkgBody: "\n\nNO.516 정책매칭 실패 알림 고침\n\n뒷줄",
    });
    expect(r.subject).toBe("NO.516 정책매칭 실패 알림 고침");
  });
});

describe("pickSubject · isMergeSubject", () => {
  it("합침 커밋 제목은 본문의 첫 비지 않은 줄로 바꾼다", () => {
    expect(isMergeSubject("Merge pull request #12 from a/b")).toBe(true);
    expect(isMergeSubject("  Merge pull request #12 from a/b")).toBe(true);
    expect(isMergeSubject("Merge branch 'main'")).toBe(false);
    expect(isMergeSubject("fix: merge pull request #3")).toBe(false);
    expect(isMergeSubject(undefined)).toBe(false);
    expect(pickSubject("Merge pull request #12 from a/b", "\r\n  \n  진짜 제목  \n둘째")).toBe("진짜 제목");
  });

  it("본문이 없거나 비면 원래 제목을 그대로 둔다", () => {
    expect(pickSubject("Merge pull request #12 from a/b", "")).toBe("Merge pull request #12 from a/b");
    expect(pickSubject("Merge pull request #12 from a/b", "  \n\n ")).toBe("Merge pull request #12 from a/b");
    expect(pickSubject("Merge pull request #12 from a/b", undefined)).toBe("Merge pull request #12 from a/b");
  });

  it("합침 커밋이 아니면 제목을 그대로 둔다(본문은 보지 않는다)", () => {
    expect(pickSubject("일반 커밋", "본문 첫 줄")).toBe("일반 커밋");
    expect(pickSubject(undefined, "본문")).toBe("");
    expect(pickSubject(5, "본문")).toBe("");
  });
});

describe("collapse · cleanText · 상수", () => {
  it("collapse: 제어문자(C0·DEL·C1)→공백, 공백 접기, 양끝 다듬기, 글자가 아니면 빈 문자열", () => {
    expect(collapse("  a\u0000\u0007b\t\tc\u007f\u009fd \n e  ")).toBe("a b c d e");
    expect(collapse(undefined)).toBe("");
    expect(collapse(12)).toBe("");
    expect(collapse(null)).toBe("");
  });

  it("cleanText: ERP 가 세는 단위(UTF-16 길이)로 자른다 — 이모지를 반으로 가르지 않고 끝 공백도 다듬는다", () => {
    // ERP 의 z.string().max(n) 은 `.length`(UTF-16 칸)를 센다 — 이모지 하나는 2칸이다.
    expect(cleanText("😀".repeat(10), 3)).toBe("😀");
    expect(cleanText("😀".repeat(10), 4)).toBe("😀😀");
    expect(cleanText("가나 다라", 3)).toBe("가나");
    expect(cleanText("짧다", 10)).toBe("짧다");
    expect(cleanText(undefined, 10)).toBe("");
  });

  it("cleanText: 짝 잃은 반쪽 글자(앞 단계가 이모지를 반으로 자른 것)는 지운다", () => {
    expect(cleanText("앞\uD83D뒤", 10)).toBe("앞뒤");
    expect(cleanText("끝 \uD83D", 10)).toBe("끝");
    expect(cleanText("\uDE00시작", 10)).toBe("시작");
    // 짝이 맞는 이모지는 그대로
    expect(cleanText("웃음😀", 10)).toBe("웃음😀");
  });

  it("buildReport: 이모지가 섞인 긴 커밋 제목도 ERP 상한(300 UTF-16 칸) 안으로 — 넘으면 ERP 가 400 으로 알림을 버린다", () => {
    const r = buildReport("deploy", { app: "erp", pkgSha: SHA, pkgSubject: "😀".repeat(300), appCommit: SHA });
    expect((r.subject ?? "").length).toBeLessThanOrEqual(LIMITS.subject);
    expect(r.subject).toBe("😀".repeat(150));
    const f = buildReport("failed", { app: "erp", meta: null, errText: `${"가".repeat(10)}${"😀".repeat(500)}` });
    expect((f.error ?? "").length).toBeLessThanOrEqual(LIMITS.error);
    const p = buildReport("failed", {
      app: "erp",
      meta: { result: "failed", step: "😀".repeat(200), error: "😀".repeat(500), cause: "😀".repeat(500) },
    });
    expect([p.step ?? "", p.error ?? "", p.cause ?? ""].map((v) => v.length)).toEqual([200, 500, 500]);
  });

  it("계약 상수가 ERP 스키마와 같다", () => {
    expect(APP_IDS).toEqual(["erp", "illua", "lab"]);
    expect(STAGES).toEqual(["prepare", "push", "artifact", "deploy"]);
    expect(LIMITS).toEqual({ step: 200, error: 500, cause: 500, subject: 300 });
  });
});

describe("readMeta · readErrFile — 보통 파일만 읽는다", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "failure-report-"));
  });

  it("readMeta: JSON 개체만 돌려준다", () => {
    const f = join(tmp, "meta.json");
    writeFileSync(f, JSON.stringify({ result: "failed", step: "x" }));
    expect(readMeta(f)).toEqual({ result: "failed", step: "x" });
  });

  it("readMeta: 없음·JSON 아님·배열·글자·숫자·빈 파일은 null 이다", () => {
    expect(readMeta(join(tmp, "없음.json"))).toBeNull();
    for (const [name, body] of [
      ["bad.json", "{깨짐"],
      ["arr.json", "[1,2]"],
      ["str.json", '"글자"'],
      ["num.json", "7"],
      ["null.json", "null"],
      ["empty.json", ""],
    ] as const) {
      const f = join(tmp, name);
      writeFileSync(f, body);
      expect(readMeta(f), name).toBeNull();
    }
    expect(readMeta("")).toBeNull();
    expect(readMeta(undefined as unknown as string)).toBeNull();
  });

  it("readMeta: 256KB 를 넘으면 null — 반쯤 읽은 JSON 을 믿지 않는다", () => {
    const f = join(tmp, "big.json");
    writeFileSync(f, JSON.stringify({ result: "failed", pad: "x".repeat(300 * 1024) }));
    expect(readMeta(f)).toBeNull();
  });

  it("readMeta·readErrFile: 폴더·링크·FIFO 는 읽지 않고 멈추지도 않는다", () => {
    const dir = join(tmp, "폴더");
    mkdirSync(dir);
    expect(readMeta(dir)).toBeNull();
    expect(readErrFile(dir)).toBe("");
    const real = join(tmp, "real.json");
    writeFileSync(real, '{"result":"failed"}');
    const link = join(tmp, "link.json");
    symlinkSync(real, link);
    expect(readMeta(link)).toBeNull();
    expect(readErrFile(link)).toBe("");
    const fifo = join(tmp, "x.fifo");
    expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
    const t0 = Date.now();
    expect(readMeta(fifo)).toBeNull();
    expect(readErrFile(fifo)).toBe("");
    expect(Date.now() - t0).toBeLessThan(2_000);
  });

  it("readErrFile: 끝 8KB 만 읽는다 — 까닭은 끝에 있다", () => {
    const f = join(tmp, "err.txt");
    writeFileSync(f, `앞 내용\n${"가나다\n".repeat(5_000)}마지막 사유\n`);
    const text = readErrFile(f);
    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(8 * 1024);
    expect(text).toContain("마지막 사유");
    expect(text).not.toContain("앞 내용");
    expect(text).not.toContain("\uFFFD");
  });

  it("readErrFile: 없는 파일은 빈 글", () => {
    expect(readErrFile(join(tmp, "없음.txt"))).toBe("");
    expect(readErrFile("")).toBe("");
  });
});

describe("failure-report.mjs 직접 실행", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "failure-report-cli-"));
  });

  function run(args: string[], env: Record<string, string>) {
    return spawnSync("node", [CLI, ...args], {
      encoding: "utf8",
      timeout: 15_000,
      // 사람의 환경값(APP_ID 등)이 섞이지 않게 필요한 것만 준다
      env: { PATH: process.env.PATH ?? "", HOME: tmp, ...env },
    });
  }

  it("failed: meta.json·사유 파일을 읽어 한 줄 JSON 을 찍는다", () => {
    const meta = join(tmp, "meta.json");
    const err = join(tmp, "err.txt");
    writeFileSync(meta, JSON.stringify({ result: "failed", step: "npm run design:check", error: "후처리 실패", cause: "배포를 막습니다" }));
    writeFileSync(err, "쓰이지 않음\n");
    const r = run(["failed", meta, err], { APP_ID: "erp", PKG_SHA: SHA, PKG_SUBJECT: "제목" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.endsWith("\n")).toBe(true);
    expect(r.stdout.trimEnd()).not.toContain("\n");
    expect(JSON.parse(r.stdout)).toEqual({
      app: "erp",
      stage: "prepare",
      step: "npm run design:check",
      error: "후처리 실패",
      cause: "배포를 막습니다",
      commit: SHA,
      subject: "제목",
    });
  });

  it("failed: meta.json 이 없으면 stage=artifact + 사유 파일의 글", () => {
    const err = join(tmp, "err.txt");
    writeFileSync(err, "[erp] 산출물을 못 풀었습니다\n");
    const r = run(["failed", join(tmp, "없음.json"), err], { APP_ID: "erp" });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ app: "erp", stage: "artifact", error: "[erp] 산출물을 못 풀었습니다" });
  });

  it("deploy: APP_COMMIT 을 appCommit 으로 싣는다", () => {
    const r = run(["deploy"], { APP_ID: "lab", PKG_SHA: SHA, PKG_SUBJECT: "제목", APP_COMMIT: "abcdef1" });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ app: "lab", stage: "deploy", commit: SHA, subject: "제목", appCommit: "abcdef1" });
  });

  it("APP_ID 가 erp·illua·lab 이 아니거나 없으면 종료 코드 2 로 아무것도 찍지 않는다", () => {
    const envs: Record<string, string>[] = [{}, { APP_ID: "" }, { APP_ID: "ERP" }, { APP_ID: "other" }, { APP_ID: "erp; rm -rf /" }];
    for (const env of envs) {
      const r = run(["deploy"], env);
      expect(r.status, JSON.stringify(env)).toBe(2);
      expect(r.stdout, JSON.stringify(env)).toBe("");
      expect(r.stderr).toContain("APP_ID");
    }
  });

  it("모드가 틀리면 앱 칸만 찍고 0 으로 끝난다 — 알림이 통째로 사라지지 않는다", () => {
    const r = run(["엉뚱"], { APP_ID: "illua" });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ app: "illua" });
    expect(r.stderr).toContain("사용법");
  });

  it("합침 커밋 제목이면 git 에서 본문 첫 줄을 읽어 subject 로 쓴다(셸 없이)", () => {
    const repo = join(tmp, "repo");
    mkdirSync(repo);
    const git = (args: string[]) =>
      spawnSync("git", args, {
        cwd: repo,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH ?? "",
          HOME: tmp,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_SYSTEM: "/dev/null",
          GIT_AUTHOR_NAME: "t",
          GIT_AUTHOR_EMAIL: "t@example.test",
          GIT_COMMITTER_NAME: "t",
          GIT_COMMITTER_EMAIL: "t@example.test",
        },
      });
    expect(git(["init", "-q", "-b", "main"]).status).toBe(0);
    writeFileSync(join(repo, "a.txt"), "a");
    expect(git(["add", "a.txt"]).status).toBe(0);
    const msg = "Merge pull request #401 from smlee-hash/loop/x\n\nNO.516 알림 고침\n\n뒷줄";
    expect(git(["commit", "-q", "-m", msg]).status).toBe(0);
    const sha = git(["rev-parse", "HEAD"]).stdout.trim();
    const r = spawnSync("node", [CLI, "deploy"], {
      cwd: repo,
      encoding: "utf8",
      timeout: 15_000,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: tmp,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        APP_ID: "erp",
        PKG_SHA: sha,
        PKG_SUBJECT: "Merge pull request #401 from smlee-hash/loop/x",
        APP_COMMIT: "abcdef1",
      },
    });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({
      app: "erp",
      stage: "deploy",
      commit: sha,
      subject: "NO.516 알림 고침",
      appCommit: "abcdef1",
    });
  });

  it("합침 커밋인데 git 이 못 읽어도(없는 SHA) 원래 제목으로 계속한다", () => {
    const r = run(["deploy"], {
      APP_ID: "erp",
      PKG_SHA: "deadbeefdeadbeef",
      PKG_SUBJECT: "Merge pull request #1 from a/b",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ app: "erp", stage: "deploy", subject: "Merge pull request #1 from a/b" });
  });

  it("출력 키는 허용된 여덟 칸 안이다 — 환경에 별난 값이 있어도", () => {
    const r = run(["deploy"], {
      APP_ID: "erp",
      PKG_SHA: SHA,
      PKG_SUBJECT: `\u001b[31m빨강\u0007 ${"가".repeat(500)}`,
      APP_COMMIT: "$(touch /tmp/pwned)",
    });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as Record<string, string>;
    for (const key of Object.keys(out)) expect(ALLOWED_KEYS, key).toContain(key);
    expect(out).not.toHaveProperty("appCommit");
    expect(Array.from(out.subject ?? "").length).toBeLessThanOrEqual(LIMITS.subject);
  });

  it("가져다 쓸 때는(import) 아무것도 찍지 않는다", () => {
    const r = spawnSync(
      "node",
      ["--input-type=module", "-e", `import ${JSON.stringify(CLI)}; process.stdout.write("조용")`],
      { encoding: "utf8", timeout: 15_000, env: { PATH: process.env.PATH ?? "", HOME: tmp } },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("조용");
  });
});
