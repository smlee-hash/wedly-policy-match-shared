import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { runBlocks } from "./yaml-run-blocks";

/**
 * `propagate.yml` 안의 셸 토막을 **잘라 내어 실제로 돌리는** 시험 — 2026-09-08 2차 리뷰 F6·F1.
 * 두 자리를 잰다: 「무엇을 반영할지 정하는」 `resolve` 토막과 「실패를 알리는」 토막.
 *
 * ★이 토막이 하는 일: 「무엇을 반영할지」를 하나로 정한다. 그 판정이 틀리면 3앱이 통째로
 *  틀린 커밋으로 간다. 그런데 워크플로우는 여기서 실행해 볼 수 없어서(GitHub 안에서만 돈다)
 *  글자 대조만 하면 **논리가 뒤집혀도 초록**이다. 그래서 `run:` 토막을 그대로 잘라
 *  진짜 git 저장소와 가짜 `gh` 로 돌려 결과(`GITHUB_OUTPUT` 의 sha)를 잰다.
 *
 * ★F6 이 막는 사고: 같은 줄에서 대기 중인 실행은 GitHub 가 **최신 하나만** 남긴다.
 *  옛 커밋의 CI 가 늦게 끝나 뒤늦게 도착하면, 그 실행이 **최신 커밋의 대기 실행을 밀어내고**
 *  자기(옛) 커밋으로 핀을 올린다 → 최신 핀은 아무도 반영하지 않은 채 남는다.
 *  그래서 최신 커밋(TIP)도 CI 를 통과했으면 그쪽으로 올린다. 확인이 안 되면 원래대로 간다.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const YAML = readFileSync(resolve(HERE, "../../../.github/workflows/propagate.yml"), "utf8");

/** `resolve` job 의 `pick` 단계 셸 토막 */
const PICK = (() => {
  const found = runBlocks(YAML).filter((b) => b.includes("propagate: 반영 대상"));
  if (found.length !== 1) throw new Error(`resolve 의 pick 토막을 하나로 찾지 못했습니다(${found.length}개)`);
  return found[0];
})();

function sh(cmd: string, cwd: string) {
  const r = spawnSync("bash", ["-c", cmd], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
  if (r.status !== 0) throw new Error(`${cmd}\n${r.stdout}\n${r.stderr}`);
  return r.stdout.trim();
}

/** 가짜 패키지 저장소: A → B(=main 끝). `origin/main` 은 손으로 세운다(원격 없이) */
function repo(tmp: string) {
  const dir = join(tmp, "pkg");
  mkdirSync(dir, { recursive: true });
  sh("git init -q -b main && git config user.email t@t && git config user.name t", dir);
  const commit = (n: string) => {
    writeFileSync(join(dir, "f.txt"), n);
    sh(`git add . && git commit -qm "${n}"`, dir);
    return sh("git rev-parse HEAD", dir);
  };
  const a = commit("옛 커밋");
  const b = commit("최신 커밋");
  sh(`git update-ref refs/remotes/origin/main ${b}`, dir);
  return { dir, a, b, commit };
}

/**
 * 가짜 `gh`: 부른 인자를 적어 두고 `FAKE_GH_MODE` 를 그대로 돌려준다.
 * `boom` 이면 진짜 `gh` 가 인증·네트워크로 죽었을 때처럼 1 로 끝난다.
 * `map` 이면 인자의 `head_sha=` 를 뽑아 `FAKE_GH_OK` 목록에 있을 때만 1(성공 실행 있음)을 돌려준다 —
 * 커밋마다 CI 결과가 다른 상황(3차 리뷰 G3)을 재려면 커밋별 대답이 필요하다.
 */
function fakeGh(tmp: string) {
  const bin = join(tmp, "bin");
  mkdirSync(bin, { recursive: true });
  const gh = join(bin, "gh");
  writeFileSync(
    gh,
    [
      "#!/usr/bin/env bash",
      "set -u",
      `printf '%s\\n' "$*" >> "$FAKE_GH_LOG"`,
      `if [ "$FAKE_GH_MODE" = "boom" ]; then echo "gh: 물어보지 못했습니다" >&2; exit 1; fi`,
      `if [ "$FAKE_GH_MODE" = "map" ]; then`,
      `  sha="$(printf '%s\\n' "$*" | sed -n 's/.*head_sha=\\([0-9a-f]\\{40\\}\\).*/\\1/p')"`,
      `  case " \${FAKE_GH_OK:-} " in *" $sha "*) printf '1\\n' ;; *) printf '0\\n' ;; esac`,
      "  exit 0",
      "fi",
      `printf '%s\\n' "$FAKE_GH_MODE"`,
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  return bin;
}

interface PickRun {
  code: number | null;
  stdout: string;
  stderr: string;
  /** GITHUB_OUTPUT 에 적힌 key=value 를 풀어 놓은 것 */
  out: Record<string, string>;
  /** 가짜 gh 가 받은 호출(줄마다 하나) */
  ghCalls: string[];
}

function runPick(tmp: string, dir: string, env: Record<string, string>): PickRun {
  const outFile = join(tmp, `out-${Math.random().toString(36).slice(2)}.txt`);
  const ghLog = join(tmp, `gh-${Math.random().toString(36).slice(2)}.log`);
  writeFileSync(outFile, "");
  writeFileSync(ghLog, "");
  const r = spawnSync("bash", ["-c", PICK], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      PATH: `${fakeGh(tmp)}:${process.env.PATH}`,
      FAKE_GH_LOG: ghLog,
      FAKE_GH_MODE: "0",
      FAKE_GH_OK: "",
      GITHUB_OUTPUT: outFile,
      GITHUB_REPOSITORY: "smlee-hash/wedly-policy-match-shared",
      GITHUB_EVENT_NAME: "workflow_run",
      GH_TOKEN: "가짜-토큰",
      INPUT_SHA: "",
      INPUT_DRY_RUN: "",
      WORKFLOW_RUN_SHA: "",
      ...env,
    },
  });
  const out: Record<string, string> = {};
  for (const line of readFileSync(outFile, "utf8").split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) out[line.slice(0, at)] = line.slice(at + 1);
  }
  return {
    code: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
    out,
    ghCalls: readFileSync(ghLog, "utf8").split("\n").filter(Boolean),
  };
}

describe("propagate.yml — resolve(pick) 셸 토막", () => {
  let tmp: string;
  let pkg: ReturnType<typeof repo>;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "resolve-pick-"));
    pkg = repo(tmp);
  }, 30_000);

  it("최신 커밋의 CI 가 이미 통과했으면 그쪽으로 올린다 — 늦게 온 옛 반영이 최신 핀을 묻지 않게", () => {
    const r = runPick(tmp, pkg.dir, { WORKFLOW_RUN_SHA: pkg.a, FAKE_GH_MODE: "1" });
    expect(r.code, r.stderr).toBe(0);
    expect(r.out.sha).toBe(pkg.b);
    expect(r.out.subject).toBe("최신 커밋");
    expect(r.out.dry_run).toBe("false");
    expect(r.stdout).toContain("최신 커밋으로 올림");
    // 물어본 곳이 맞는지(ci.yml 의 그 커밋 성공 실행)
    expect(r.ghCalls.join("\n")).toContain(`actions/workflows/ci.yml/runs?head_sha=${pkg.b}&status=success`);
  }, 30_000);

  it("최신 커밋의 CI 성공 기록이 없으면 원래 커밋 그대로 간다", () => {
    const r = runPick(tmp, pkg.dir, { WORKFLOW_RUN_SHA: pkg.a, FAKE_GH_MODE: "0" });
    expect(r.code, r.stderr).toBe(0);
    expect(r.out.sha).toBe(pkg.a);
    expect(r.out.subject).toBe("옛 커밋");
    expect(r.stdout).toContain("찾지 못해");
  }, 30_000);

  it("물어보다 실패해도 막지 않는다 — 원래 커밋 그대로 간다", () => {
    const r = runPick(tmp, pkg.dir, { WORKFLOW_RUN_SHA: pkg.a, FAKE_GH_MODE: "boom" });
    expect(r.code, r.stderr).toBe(0);
    expect(r.out.sha).toBe(pkg.a);
    expect(r.ghCalls).toHaveLength(1);
  }, 30_000);

  it("이미 최신 커밋이면 아무것도 물어보지 않는다 — 쓸데없는 호출을 만들지 않는다", () => {
    const r = runPick(tmp, pkg.dir, { WORKFLOW_RUN_SHA: pkg.b, FAKE_GH_MODE: "1" });
    expect(r.code, r.stderr).toBe(0);
    expect(r.out.sha).toBe(pkg.b);
    expect(r.ghCalls).toEqual([]);
  }, 30_000);

  it("손으로 돌린 실행은 승격하지 않는다 — 사람이 고른 커밋을 바꾸지 않는다", () => {
    const r = runPick(tmp, pkg.dir, {
      GITHUB_EVENT_NAME: "workflow_dispatch",
      INPUT_SHA: pkg.a,
      INPUT_DRY_RUN: "true",
      FAKE_GH_MODE: "1",
    });
    expect(r.code, r.stderr).toBe(0);
    expect(r.out.sha).toBe(pkg.a);
    expect(r.out.dry_run).toBe("true");
    expect(r.ghCalls).toEqual([]);
  }, 30_000);

  it("main 에 없는 커밋은 1 로 막는다(승격 이전 판정이 그대로 산다)", () => {
    const orphan = "0".repeat(40);
    const r = runPick(tmp, pkg.dir, { WORKFLOW_RUN_SHA: orphan, FAKE_GH_MODE: "1" });
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/main 에 없습니다/);
    expect(r.out.sha).toBeUndefined();
  }, 30_000);

  // ── 2026-09-08 3차 리뷰 G3(P2): 끝 커밋 하나만 보면 중간의 성공 커밋을 잃는다 ──

  it("끝 커밋의 CI 가 빨갛고 그 앞 커밋이 통과했으면 **그 앞 커밋**으로 올린다", () => {
    // A(늦게 도착한 이번 실행) → B(CI 통과) → C(CI 실패, main 끝).
    // 옛 판은 C 만 물어보고 「기록 없음」으로 A 에 머물렀다 — 그러면 B 를 아무도 반영하지 않는다.
    const b = pkg.commit("B 커밋");
    const c = pkg.commit("C 커밋");
    sh(`git update-ref refs/remotes/origin/main ${c}`, pkg.dir);
    const r = runPick(tmp, pkg.dir, { WORKFLOW_RUN_SHA: pkg.a, FAKE_GH_MODE: "map", FAKE_GH_OK: b });
    expect(r.code, r.stderr).toBe(0);
    expect(r.out.sha).toBe(b);
    expect(r.out.subject).toBe("B 커밋");
    // 최신부터 훑는다: 먼저 C 를 묻고(0) 그다음 B 를 물어(1) 거기서 멈춘다
    expect(r.ghCalls).toHaveLength(2);
    expect(r.ghCalls[0]).toContain(`head_sha=${c}`);
    expect(r.ghCalls[1]).toContain(`head_sha=${b}`);
  }, 30_000);

  it("뒤 커밋이 전부 CI 실패면 원래 커밋 그대로 간다 — 승격은 막지 않는다", () => {
    const b = pkg.commit("B 커밋");
    const c = pkg.commit("C 커밋");
    sh(`git update-ref refs/remotes/origin/main ${c}`, pkg.dir);
    const r = runPick(tmp, pkg.dir, { WORKFLOW_RUN_SHA: pkg.a, FAKE_GH_MODE: "map", FAKE_GH_OK: "" });
    expect(r.code, r.stderr).toBe(0);
    expect(r.out.sha).toBe(pkg.a);
    expect(r.out.subject).toBe("옛 커밋");
    // A 뒤의 커밋 셋(원래 「최신 커밋」·B·C)을 하나씩 다 물어보고도 못 찾았다
    expect(r.ghCalls).toHaveLength(3);
    expect(r.ghCalls.join("\n")).toContain(`head_sha=${b}`);
    expect(r.stdout).toContain("찾지 못해");
  }, 30_000);

  it("30개 상한을 넘는 커밋은 묻지 않는다 — 그 너머에 성공 커밋이 있어도 원래 커밋 그대로", () => {
    // A 뒤로 32개를 쌓고, **가장 오래된 것(31번째·32번째 자리)** 만 CI 통과로 둔다.
    // 상한이 없으면 그걸 찾아 승격하겠지만, 호출 수를 지키려고 30개에서 멈춘다.
    const made: string[] = [];
    for (let i = 1; i <= 32; i += 1) made.push(pkg.commit(`c${i}`));
    const tip = made[made.length - 1];
    sh(`git update-ref refs/remotes/origin/main ${tip}`, pkg.dir);
    const beyondCap = made[0]; // A 바로 다음 커밋 = 최신에서 세면 32번째
    const r = runPick(tmp, pkg.dir, { WORKFLOW_RUN_SHA: pkg.a, FAKE_GH_MODE: "map", FAKE_GH_OK: beyondCap });
    expect(r.code, r.stderr).toBe(0);
    expect(r.out.sha).toBe(pkg.a);
    expect(r.ghCalls).toHaveLength(30);
    expect(r.ghCalls.join("\n")).not.toContain(`head_sha=${beyondCap}`);
  }, 60_000);
});

/**
 * 밀기 job 의 「실패 알림」·「배포 미확인 알림」 토막 — 2026-09-08 2차 리뷰 F1·F7, 2026-12 ERP 계약으로 칸 방식.
 *
 * ★이 토막이 하는 일: 준비 단계가 남긴 사유(`meta.json` 의 `error`·`step`·`cause`)와 밀기 단계가 남긴 사유 파일을
 *  **읽어** 정해진 칸(report)으로 만들어 ERP 에 알려 달라고 부탁한다(`notify.sh --report`). 글은 ERP 가 만든다.
 *  준비 job 에는 알림이 없으므로(앱 코드가 돈 자리에서 열쇠를 쓰지 않으려고), **이 자리가 유일한 알림**이다.
 *  그래서 여기서 칸이 안 실리면 사람은 「무엇이 실패했는지」를 로그를 파야만 안다.
 *
 * ★같이 재는 것: 커밋 제목처럼 **아무나 적을 수 있는 글자**가 셸 명령이 되지 않는지.
 *  `env:` 로 받아 `"$변수"` 로 읽으면 셸은 그것을 자료로 다룬다 — 그 성질을 실제 실행으로 잰다.
 */
const NOTIFY_FAILURE = (() => {
  const found = runBlocks(YAML).filter((b) => b.includes("notify.sh") && b.includes("meta.json"));
  if (found.length !== 1) throw new Error(`실패 알림 토막을 하나로 찾지 못했습니다(${found.length}개)`);
  return found[0];
})();

const NOTIFY_DEPLOY = (() => {
  const found = runBlocks(YAML).filter((b) => b.includes("--report deploy-unconfirmed"));
  if (found.length !== 1) throw new Error(`배포 미확인 알림 토막을 하나로 찾지 못했습니다(${found.length}개)`);
  return found[0];
})();

const REPO_ROOT = resolve(HERE, "../../..");

/** 가짜 curl: 받은 인자를 그대로 적어 두고 `FAKE_CURL_CODE`(기본 200)를 돌려준다(네트워크 없음) */
function fakeCurl(tmp: string) {
  const bin = join(tmp, "curl-bin");
  mkdirSync(bin, { recursive: true });
  const curl = join(bin, "curl");
  writeFileSync(
    curl,
    ["#!/usr/bin/env bash", "set -u", `printf '%s\n' "$*" >> "$FAKE_CURL_ARGS"`, `printf '%s' "\${FAKE_CURL_CODE:-200}"`, ""].join("\n"),
  );
  chmodSync(curl, 0o755);
  return bin;
}

/**
 * `node` 앞에 끼우는 가짜: `failure-report.mjs` 를 부르면 실패하고, 나머지는 진짜 node 로 넘긴다.
 * 「칸 만들기가 죽어도 앱 칸만이라도 보낸다」를 재려고 쓴다.
 */
function nodeThatFailsOnReport(tmp: string) {
  const bin = join(tmp, "node-bin");
  mkdirSync(bin, { recursive: true });
  const shim = join(bin, "node");
  writeFileSync(
    shim,
    [
      "#!/usr/bin/env bash",
      `case "\${1:-}" in *failure-report.mjs) echo "가짜: 칸 만들기 실패" >&2; exit 1 ;; esac`,
      `exec "${process.execPath}" "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(shim, 0o755);
  return bin;
}

/** curl 인자 줄에서 `--data` 뒤의 본문 JSON 을 꺼낸다 */
function sentBody(curlArgs: string): Record<string, unknown> {
  const idx = curlArgs.indexOf("--data ");
  expect(idx, `--data 가 없습니다: ${curlArgs}`).toBeGreaterThanOrEqual(0);
  return JSON.parse(curlArgs.slice(idx + "--data ".length).trim()) as Record<string, unknown>;
}

/** 본문에 실린 report 칸 */
function reportOf(curlArgs: string): Record<string, string> {
  return (sentBody(curlArgs).report ?? {}) as Record<string, string>;
}

describe("propagate.yml — 밀기 job 의 실패 알림 토막", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "notify-block-"));
  }, 30_000);

  interface BlockOpts {
    env?: Record<string, string>;
    /** 밀기 단계가 남긴 사유 파일의 내용(없으면 파일을 만들지 않는다) */
    errFile?: string;
    /** 앞에 끼울 PATH 폴더들 */
    pathFirst?: string[];
  }

  /**
   * `meta` 대신 `"fifo"` 를 주면 `meta.json` 자리를 **이름있는 통로(FIFO)** 로 만든다(4차 리뷰 H3).
   * ★`timeout` 을 5초로 둔 이유: 이 토막이 FIFO 앞에서 멈추면 시험이 **매달리는** 것이 아니라
   *  빨갛게 끝나야 한다(`signal` 로 「죽여서 끝났다」를 잰다).
   */
  function runNotifyBlock(meta: Record<string, unknown> | null | "fifo", opts: BlockOpts = {}) {
    const out = join(tmp, "propagate-out");
    rmSync(out, { recursive: true, force: true });
    // 산출물은 봉인돼 오고(F9) 밀기 단계가 `<산출물>/plain` 에 풀어 둔다 — 알림 토막은 거기서 사유를 읽는다.
    mkdirSync(join(out, "plain"), { recursive: true });
    const metaPath = join(out, "plain/meta.json");
    if (meta === "fifo") spawnSync("mkfifo", [metaPath]);
    else if (meta) writeFileSync(metaPath, JSON.stringify(meta, null, 2) + "\n");
    const errPath = join(tmp, "propagate-push-error.txt");
    rmSync(errPath, { force: true });
    if (opts.errFile !== undefined) writeFileSync(errPath, opts.errFile);
    const args = join(tmp, `curl-args-${Math.random().toString(36).slice(2)}.txt`);
    writeFileSync(args, "");
    const started = Date.now();
    const r = spawnSync("bash", ["-c", NOTIFY_FAILURE], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: 5_000,
      killSignal: "SIGKILL",
      env: {
        ...process.env,
        PATH: [...(opts.pathFirst ?? []), fakeCurl(tmp), process.env.PATH].join(":"),
        FAKE_CURL_ARGS: args,
        RUNNER_TEMP: tmp,
        PROPAGATE_OUT: out,
        PROPAGATE_ERROR_FILE: errPath,
        APP_ID: "erp",
        RUN_URL: "https://example.test/run/1",
        PKG_SHA: "b404b4b1f44d0ffb8213fff771a0bec090ca6257",
        PKG_SUBJECT: "feat: 보통 제목",
        WEDLY_NOTIFY_URL: "https://erp.example.test",
        WEDLY_NOTIFY_KEY: "시험용-가짜-열쇠",
        ...opts.env,
      },
    });
    return {
      code: r.status,
      signal: r.signal,
      elapsed: Date.now() - started,
      stdout: r.stdout,
      stderr: r.stderr,
      curlArgs: readFileSync(args, "utf8"),
    };
  }

  it("준비 단계가 남긴 단계·까닭·사유가 칸으로 실린다 — 글은 싣지 않는다", () => {
    const r = runNotifyBlock({
      app: "erp",
      result: "failed",
      error: "[erp] 후처리 실패: npm run design:check",
      step: "npm run design:check",
      cause: "배포를 막습니다. 서버 영향 검토: 기준 커밋·자동 범위가 현재 변경과 다릅니다.",
    });
    expect(r.code, r.stderr).toBe(0);
    const body = sentBody(r.curlArgs);
    expect(body).toEqual({
      kind: "propagate-failed",
      report: {
        app: "erp",
        stage: "prepare",
        step: "npm run design:check",
        error: "[erp] 후처리 실패: npm run design:check",
        cause: "배포를 막습니다. 서버 영향 검토: 기준 커밋·자동 범위가 현재 변경과 다릅니다.",
        commit: "b404b4b1f44d0ffb8213fff771a0bec090ca6257",
        subject: "feat: 보통 제목",
      },
      url: "https://example.test/run/1",
    });
    expect(body).not.toHaveProperty("title");
    expect(body).not.toHaveProperty("lines");
  }, 30_000);

  it("준비는 끝났고 밀기 단계가 죽었으면 stage=push 와 밀기 사유 파일의 글이 실린다", () => {
    const r = runNotifyBlock(
      { app: "erp", result: "updated", baseSha: "", pinFrom: "", pinTo: "", subject: "" },
      { errFile: "[erp] 앱 저장소 main 이 그사이 움직였습니다 — 푸시가 거절됐습니다\n" },
    );
    expect(r.code, r.stderr).toBe(0);
    const report = reportOf(r.curlArgs);
    expect(report.stage).toBe("push");
    expect(report.error).toBe("[erp] 앱 저장소 main 이 그사이 움직였습니다 — 푸시가 거절됐습니다");
    expect(report).not.toHaveProperty("step");
    expect(report).not.toHaveProperty("cause");
  }, 30_000);

  it("산출물을 못 받았거나 못 풀었으면 stage=artifact 로 알린다 — 조용히 넘어가지 않는다", () => {
    const r = runNotifyBlock(null);
    expect(r.code, r.stderr).toBe(0);
    expect(sentBody(r.curlArgs)).toEqual({
      kind: "propagate-failed",
      report: {
        app: "erp",
        stage: "artifact",
        commit: "b404b4b1f44d0ffb8213fff771a0bec090ca6257",
        subject: "feat: 보통 제목",
      },
      url: "https://example.test/run/1",
    });
  }, 30_000);

  it("산출물이 없고 밀기 사유 파일만 있으면 그 글을 error 로 싣는다", () => {
    const r = runNotifyBlock(null, { errFile: "[erp] 산출물이 없습니다(준비 job 이 올리지 못했습니다)\n여기서 막혔습니다" });
    expect(r.code, r.stderr).toBe(0);
    const report = reportOf(r.curlArgs);
    expect(report.stage).toBe("artifact");
    expect(report.error).toBe("[erp] 산출물이 없습니다(준비 job 이 올리지 못했습니다) 여기서 막혔습니다");
  }, 30_000);

  // ── 2026-09-08 4차 리뷰 H3(P2): meta.json 이 FIFO 여도 이 토막은 멈추지 않는다 ──

  it("meta.json 이 FIFO 여도 5초 안에 끝나고 stage=artifact 로 알린다 — 알림이 멈추지 않는다", () => {
    // ★막던 사고: `readFileSync` 는 이름있는 통로를 만나면 **쓰는 쪽이 열 때까지 기다린다**
    //  (실측: node 가 3초 넘게 안 돌아옴). 봉인 안에 FIFO `meta.json` 을 담아 보내면
    //  밀기가 exit 1 로 끝난 뒤 이 알림 단계가 그 앞에서 멈춰 **아무도 실패를 모른 채**
    //  job 이 제한 시간(65분)까지 매달린다. 그래서 읽기 전에 `lstat` 으로 종류부터 본다.
    // ★재는 방식: 「멈추지 않는다」를 실제 시간으로 잰다(`timeout` 에 죽지 않았는지 + 걸린 시간).
    const r = runNotifyBlock("fifo");
    expect(r.signal, "FIFO 앞에서 멈춰 죽여야 끝났습니다").toBe(null);
    expect(r.elapsed).toBeLessThan(5_000);
    expect(r.code, r.stderr).toBe(0);
    expect(reportOf(r.curlArgs).stage).toBe("artifact");
    expect(sentBody(r.curlArgs).kind).toBe("propagate-failed");
  }, 30_000);

  it("사유 파일이 FIFO 여도 멈추지 않는다", () => {
    const out = join(tmp, "propagate-out");
    rmSync(out, { recursive: true, force: true });
    mkdirSync(join(out, "plain"), { recursive: true });
    const errPath = join(tmp, "propagate-push-error.txt");
    rmSync(errPath, { force: true });
    spawnSync("mkfifo", [errPath]);
    const args = join(tmp, "curl-args-fifo-err.txt");
    writeFileSync(args, "");
    const started = Date.now();
    const r = spawnSync("bash", ["-c", NOTIFY_FAILURE], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: 5_000,
      killSignal: "SIGKILL",
      env: {
        ...process.env,
        PATH: `${fakeCurl(tmp)}:${process.env.PATH}`,
        FAKE_CURL_ARGS: args,
        RUNNER_TEMP: tmp,
        PROPAGATE_OUT: out,
        PROPAGATE_ERROR_FILE: errPath,
        APP_ID: "erp",
        RUN_URL: "https://example.test/run/1",
        PKG_SHA: "b404b4b1f44d0ffb8213fff771a0bec090ca6257",
        PKG_SUBJECT: "feat: 보통 제목",
        WEDLY_NOTIFY_URL: "https://erp.example.test",
        WEDLY_NOTIFY_KEY: "시험용-가짜-열쇠",
      },
    });
    expect(r.signal, "사유 파일 FIFO 앞에서 멈췄습니다").toBe(null);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(r.status, r.stderr).toBe(0);
    const report = reportOf(readFileSync(args, "utf8"));
    expect(report.stage).toBe("artifact");
    expect(report).not.toHaveProperty("error");
  }, 30_000);

  it("커밋 제목에 명령을 숨겨도 글자로만 실린다 — 셸에서 실행되지 않는다", () => {
    const canary = join(tmp, "카나리아.txt");
    const r = runNotifyBlock(
      { app: "erp", result: "failed", error: `사유에도 $(touch "${canary}") 숨겨 본다`, step: `npm run $(touch "${canary}")` },
      { env: { PKG_SUBJECT: `feat: $(touch "${canary}") 제목` } },
    );
    expect(r.code, r.stderr).toBe(0);
    expect(existsSync(canary), "커밋 제목·사유 안의 명령이 실행됐습니다").toBe(false);
    const report = reportOf(r.curlArgs);
    expect(report.subject).toContain("touch");
    expect(report.error).toContain("touch");
    expect(report.step).toContain("touch");
  }, 30_000);

  // ── 2026-09-08 5차 리뷰(P2): 알림 토막도 제어문자·이스케이프를 지우고 사유를 싣는다 ──

  it("사유·까닭·단계에 든 제어문자·이스케이프는 지워지고 글자만 실린다", () => {
    // ★막던 사고: 사유는 앱 코드가 돈 실행기에서 온 글자라(2차 리뷰 F1 에서 「사유는 공개로 나간다」를 감수했다)
    //  거기에 로그 색·커서를 조작하는 이스케이프나 줄 위조 글자를 심어 보낼 수 있고, 그러면 그것이
    //  그대로 슬랙 알림에 실린다. 칸 만들기(failure-report.mjs)와 알림 보내기(notify.sh)가 각각 한 번씩 지운다.
    // ★재는 방식: `notify.sh` 는 본문을 JSON 으로 만든다 — 통로에 실제로 실리는 모양은
    //  **JSON 이스케이프**(백슬래시 u 001b 여섯 글자)다. 그것이 없어야 ERP 가 풀었을 때도 제어문자가 없다.
    const r = runNotifyBlock({
      app: "erp",
      result: "failed",
      error: "후처리 실패\u001b[31m 빨강\u0007\n두 번째 줄",
      step: "npm run\u001b[2K design:check",
      cause: "막습니다\u0000\u009b조작\r끝",
    });
    expect(r.code, r.stderr).toBe(0);
    const report = reportOf(r.curlArgs);
    expect(report.error, "여러 줄 사유의 뒷부분이 사라졌습니다").toContain("두 번째 줄");
    expect(report.step).toBe("npm run [2K design:check");
    expect(report.cause).toBe("막습니다 조작 끝");
    // 본문(JSON)에 실린 모양 — 제어문자 이스케이프가 하나도 없다
    expect(r.curlArgs, "이스케이프(ESC)가 본문에 실렸습니다").not.toContain("\\u001b");
    expect(r.curlArgs, "제어문자(BEL)가 본문에 실렸습니다").not.toContain("\\u0007");
    expect(r.curlArgs, "제어문자(NUL)가 본문에 실렸습니다").not.toContain("\\u0000");
    // 날바이트로 새는 길도 함께 막아 둔다(본문을 JSON 으로 만들지 않게 바뀌는 날을 대비)
    expect(r.curlArgs, "이스케이프(ESC) 날바이트가 실렸습니다").not.toContain("\u001b");
    expect(r.curlArgs, "제어문자(BEL) 날바이트가 실렸습니다").not.toContain("\u0007");
  }, 30_000);

  it("칸 만들기(failure-report.mjs)가 죽어도 앱 칸만이라도 실어 보낸다 — 알림이 사라지지 않는다", () => {
    const r = runNotifyBlock({ app: "erp", result: "failed", error: "무엇인가 실패" }, { pathFirst: [nodeThatFailsOnReport(tmp)] });
    expect(r.code, r.stderr).toBe(0);
    expect(sentBody(r.curlArgs)).toEqual({
      kind: "propagate-failed",
      report: { app: "erp" },
      url: "https://example.test/run/1",
    });
  }, 30_000);

  it("알림 통로가 계속 거절해도 이 토막은 0 으로 끝난다(`|| true` — 이미 빨간 job 의 알림)", () => {
    const r = runNotifyBlock({ app: "erp", result: "failed", error: "x" }, { env: { FAKE_CURL_CODE: "400", WEDLY_NOTIFY_RETRY_SLEEP: "0" } });
    expect(r.code, r.stderr).toBe(0);
    // 3회 시도했다(재시도는 notify.sh 의 몫)
    expect(r.curlArgs.trim().split("\n")).toHaveLength(3);
  }, 30_000);
});

describe("propagate.yml — 밀기 job 의 배포 미확인 알림 토막", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "notify-deploy-block-"));
  }, 30_000);

  function runDeployBlock(env: Record<string, string> = {}, pathFirst: string[] = []) {
    const args = join(tmp, `curl-args-${Math.random().toString(36).slice(2)}.txt`);
    writeFileSync(args, "");
    const r = spawnSync("bash", ["-c", NOTIFY_DEPLOY], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: 10_000,
      killSignal: "SIGKILL",
      env: {
        ...process.env,
        PATH: [...pathFirst, fakeCurl(tmp), process.env.PATH].join(":"),
        FAKE_CURL_ARGS: args,
        RUNNER_TEMP: tmp,
        APP_ID: "illua",
        RUN_URL: "https://example.test/run/2",
        PKG_SHA: "b404b4b1f44d0ffb8213fff771a0bec090ca6257",
        PKG_SUBJECT: "feat: 배포가 늦은 제목",
        APP_COMMIT: "0123abcd",
        WEDLY_NOTIFY_URL: "https://erp.example.test",
        WEDLY_NOTIFY_KEY: "시험용-가짜-열쇠",
        WEDLY_NOTIFY_RETRY_SLEEP: "0",
        ...env,
      },
    });
    return { code: r.status, stderr: r.stderr, curlArgs: readFileSync(args, "utf8") };
  }

  it("`{kind: deploy-unconfirmed, report: {app, stage, commit, subject, appCommit}, url}` 을 보낸다", () => {
    const r = runDeployBlock();
    expect(r.code, r.stderr).toBe(0);
    expect(sentBody(r.curlArgs)).toEqual({
      kind: "deploy-unconfirmed",
      report: {
        app: "illua",
        stage: "deploy",
        commit: "b404b4b1f44d0ffb8213fff771a0bec090ca6257",
        subject: "feat: 배포가 늦은 제목",
        appCommit: "0123abcd",
      },
      url: "https://example.test/run/2",
    });
  }, 30_000);

  it("16진수가 아닌 앱 커밋·빈 제목은 칸을 뺀다 — ERP 가 400 으로 거절하는 모양을 보내지 않는다", () => {
    const r = runDeployBlock({ APP_COMMIT: "not-a-sha", PKG_SUBJECT: "" });
    expect(r.code, r.stderr).toBe(0);
    expect(reportOf(r.curlArgs)).toEqual({
      app: "illua",
      stage: "deploy",
      commit: "b404b4b1f44d0ffb8213fff771a0bec090ca6257",
    });
  }, 30_000);

  it("제목에 숨긴 명령은 실행되지 않는다", () => {
    const canary = join(tmp, "카나리아-배포.txt");
    const r = runDeployBlock({ PKG_SUBJECT: `feat: $(touch "${canary}") 제목` });
    expect(r.code, r.stderr).toBe(0);
    expect(existsSync(canary)).toBe(false);
    expect(reportOf(r.curlArgs).subject).toContain("touch");
  }, 30_000);

  it("칸 만들기가 죽어도 앱 칸만이라도 보낸다", () => {
    const r = runDeployBlock({}, [nodeThatFailsOnReport(tmp)]);
    expect(r.code, r.stderr).toBe(0);
    expect(sentBody(r.curlArgs)).toEqual({
      kind: "deploy-unconfirmed",
      report: { app: "illua" },
      url: "https://example.test/run/2",
    });
  }, 30_000);

  it("알림이 안 가면 이 토막이 0 이 아닌 코드로 끝난다 — `|| true` 없음, job 이 빨개져 메일이 간다", () => {
    const r = runDeployBlock({ FAKE_CURL_CODE: "503" });
    expect(r.code).not.toBe(0);
    expect(r.curlArgs.trim().split("\n")).toHaveLength(3);
  }, 30_000);
});
