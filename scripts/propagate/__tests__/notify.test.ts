import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";

/**
 * `scripts/propagate/notify.sh` 시험 — 계획서 Task 4(설계서 §6 D1·D2).
 *
 * ★이 조각이 하는 일: 자동 반영이 실패했을 때 ERP 내부 통로로 슬랙 알림을 부탁한다.
 *  (`POST {ERP주소}/api/internal/policy-lab/notify`, 헤더 `x-internal-key`, 본문 kind=status)
 *
 * ★계획서는 「curl 한 줄이라 단위 시험은 두지 않는다」고 했지만 시험을 뒀다. 이유:
 *  본문 모양이 어긋나면 ERP 가 400 으로 되돌려도 아무도 모른 채 알림만 영원히 사라진다.
 *  ERP 통로는 `.strict()` 스키마라 칸 하나만 틀려도 거절한다
 *  (2026-09-08 실측 — ERP `src/app/api/internal/policy-lab/notify/route.ts`:
 *   `kind` 3가지 · `title` 1~200자 · `lines` 10줄×500자 · `url` 은 http/https 만,
 *   모르는 칸이 하나라도 있으면 400).
 *  그래서 「보냈다고 찍혔나」가 아니라 **실제로 나간 주소·헤더·본문**을 재고, 재시도와 종료 코드도 잰다.
 *
 * ★종료 코드 규격이 2026-09-08 리뷰(R4)로 바뀌었다 — 아래 시험들의 기대값이 그 규격이다:
 *  **보냈으면 0, 못 보냈으면 1**(설정 없음·3회 실패·본문 실패). 옛 규격은 무조건 0 이었는데,
 *  그러면 「배포 확인 실패 + 알림 실패」가 겹칠 때 워크플로우가 **아무 표시 없이 초록**으로 끝났다.
 *  이제 무시할지는 부르는 쪽이 정한다(이미 빨간 job 의 실패 알림만 `|| true`).
 *
 * ★재는 방식: 진짜 스크립트를 돌리되 `curl` 만 PATH 앞의 shim 으로 바꾼다(네트워크 없음).
 *  shim 은 받은 인자를 그대로 적어 두고, 미리 정해 준 http 코드를 차례대로 돌려준다.
 *  재시도 간격은 `WEDLY_NOTIFY_RETRY_SLEEP=0` 으로 줄인다(기본값 30초는 마지막 시험이 지킨다).
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(HERE, "../notify.sh");

/** 시험에서만 쓰는 가짜 열쇠 — 진짜 열쇠는 이 저장소 어디에도 적지 않는다. */
const FAKE_KEY = "test-key-NEVER-A-REAL-SECRET-9f2a";
const ERP = "https://erp.example.test";

/** 호출 사이 구분자(RS, 0x1e) — curl 인자에는 나올 수 없는 글자 */
const CALL_SEP = "\u001e";

/**
 * 가짜 curl: 인자를 남기고, `FAKE_CURL_CODES`(공백으로 나눈 목록)의 n번째 코드를 돌려준다.
 * `boom` 이면 진짜 curl 이 연결 실패했을 때처럼 stdout 에 `000`, stderr 에 오류, 종료 코드 7.
 */
function fakeCurl(tmp: string) {
  const bin = join(tmp, "bin");
  mkdirSync(bin, { recursive: true });
  const curl = join(bin, "curl");
  writeFileSync(
    curl,
    [
      "#!/usr/bin/env bash",
      "set -u",
      `{ for a in "$@"; do printf '%s\\0' "$a"; done; printf '\\036'; } >> "$FAKE_CURL_ARGS"`,
      `n=$(( $(cat "$FAKE_CURL_COUNT") + 1 ))`,
      `printf '%s' "$n" > "$FAKE_CURL_COUNT"`,
      `code="$(printf '%s\\n' $FAKE_CURL_CODES | sed -n "$n"p)"`,
      `[ -n "$code" ] || code=200`,
      `if [ "$code" = "boom" ]; then`,
      `  printf '000'`,
      `  echo "curl: (7) Failed to connect to host" >&2`,
      `  exit 7`,
      `fi`,
      `printf '%s' "$code"`,
      "",
    ].join("\n"),
  );
  chmodSync(curl, 0o755);
  return bin;
}

interface RunOpts {
  args: string[];
  env?: Record<string, string>;
  /** 차례대로 돌려줄 http 코드. `boom` = 연결 실패 */
  codes?: string[];
}

function runNotify(tmp: string, opts: RunOpts) {
  const stamp = Math.random().toString(36).slice(2);
  const argsFile = join(tmp, `curl-args-${stamp}.bin`);
  const countFile = join(tmp, `curl-count-${stamp}.txt`);
  writeFileSync(argsFile, "");
  writeFileSync(countFile, "0");
  const r = spawnSync("bash", [SCRIPT, ...opts.args], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${fakeCurl(tmp)}:${process.env.PATH}`,
      FAKE_CURL_ARGS: argsFile,
      FAKE_CURL_COUNT: countFile,
      FAKE_CURL_CODES: (opts.codes ?? ["200"]).join(" "),
      WEDLY_NOTIFY_URL: ERP,
      WEDLY_NOTIFY_KEY: FAKE_KEY,
      WEDLY_NOTIFY_RETRY_SLEEP: "0",
      ...opts.env,
    },
  });
  // 호출별 인자 목록으로 되돌린다
  const calls = readFileSync(argsFile, "utf8")
    .split(CALL_SEP)
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => chunk.split("\0").filter((a) => a.length > 0));
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, calls };
}

/** curl 인자에서 `--data` 다음 값을 꺼낸다 */
function bodyOf(call: string[]) {
  const i = call.indexOf("--data");
  expect(i, `--data 인자가 없습니다: ${call.join(" ")}`).toBeGreaterThanOrEqual(0);
  return JSON.parse(call[i + 1]) as Record<string, unknown>;
}

/** curl 인자에서 `-H` 로 넘긴 헤더를 전부 꺼낸다 */
function headersOf(call: string[]) {
  return call.filter((a, i) => i > 0 && call[i - 1] === "-H");
}

describe("notify.sh", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "notify-"));
  });

  it("실행할 수 있는 파일로 있다", () => {
    expect(existsSync(SCRIPT)).toBe(true);
  });

  it("설정(WEDLY_NOTIFY_URL/KEY)이 없으면 부르지 않고 1 로 끝난다 — 못 보냈다는 사실을 알린다", () => {
    const 빠진경우: Record<string, string>[] = [
      { WEDLY_NOTIFY_URL: "" },
      { WEDLY_NOTIFY_KEY: "" },
      { WEDLY_NOTIFY_URL: "", WEDLY_NOTIFY_KEY: "" },
    ];
    for (const missing of 빠진경우) {
      const r = runNotify(tmp, { args: ["제목", "https://example.test/run/1", "줄1"], env: missing });
      expect(r.code).toBe(1);
      expect(r.stdout).toContain("설정 없음");
      expect(r.calls).toHaveLength(0);
    }
  });

  it("ERP 내부 통로 주소·헤더·본문 규격대로 한 번 보낸다", () => {
    const r = runNotify(tmp, {
      args: [
        "정책매칭 공용 자동 반영 실패: erp",
        "https://example.test/run/1",
        "패키지 SHA abc",
        "손으로 핀을 맞추세요",
      ],
    });
    expect(r.code, r.stderr).toBe(0);
    expect(r.calls).toHaveLength(1);
    const call = r.calls[0];
    expect(call).toContain(`${ERP}/api/internal/policy-lab/notify`);
    expect(call).toContain("POST");
    expect(headersOf(call)).toEqual(["content-type: application/json", `x-internal-key: ${FAKE_KEY}`]);
    expect(bodyOf(call)).toEqual({
      kind: "status",
      title: "정책매칭 공용 자동 반영 실패: erp",
      lines: ["패키지 SHA abc", "손으로 핀을 맞추세요"],
      url: "https://example.test/run/1",
    });
    expect(r.stdout).toMatch(/보냈습니다/);
  });

  it("ERP 주소 끝의 `/` 를 겹치지 않게 다듬는다", () => {
    const r = runNotify(tmp, {
      args: ["제목", "https://example.test/run/1"],
      env: { WEDLY_NOTIFY_URL: `${ERP}/` },
    });
    expect(r.calls[0]).toContain(`${ERP}/api/internal/policy-lab/notify`);
  });

  it("http/https 가 아닌 주소는 본문에 넣지 않는다 — ERP 가 거절하는 칸이다", () => {
    const r = runNotify(tmp, { args: ["제목", "javascript:alert(1)", "줄1"] });
    expect(r.code).toBe(0);
    const body = bodyOf(r.calls[0]);
    expect(body).not.toHaveProperty("url");
    expect(body.lines).toEqual(["줄1"]);
  });

  it("제목 200자·줄 10개·줄당 500자로 잘라 보낸다 — ERP 스키마 상한", () => {
    const lines = Array.from({ length: 14 }, (_, i) => `${i}`.padEnd(600, "x"));
    const r = runNotify(tmp, { args: ["가".repeat(300), "https://example.test/run/1", ...lines] });
    const body = bodyOf(r.calls[0]) as { title: string; lines: string[] };
    expect(body.title).toHaveLength(200);
    expect(body.lines).toHaveLength(10);
    expect(body.lines.every((l) => l.length === 500)).toBe(true);
  });

  it("제목이 비면 기본 제목을 넣는다 — 빈 제목은 ERP 가 400 으로 거절한다", () => {
    const r = runNotify(tmp, { args: ["", "https://example.test/run/1", "줄1"] });
    const body = bodyOf(r.calls[0]) as { title: string };
    expect(body.title.length).toBeGreaterThan(0);
  });

  it("줄 없이 제목·주소만 줘도 보낸다(줄은 빈 배열)", () => {
    const r = runNotify(tmp, { args: ["제목만", "https://example.test/run/1"] });
    expect(r.code, r.stderr).toBe(0);
    expect(bodyOf(r.calls[0])).toEqual({
      kind: "status",
      title: "제목만",
      lines: [],
      url: "https://example.test/run/1",
    });
  });

  it("제목 하나만 줘도 그 제목이 줄로 되풀이되지 않는다", () => {
    // `shift 2` 는 인자가 모자라면 실패하면서 인자를 **그대로 남긴다**(bash 3.2 실측).
    // 계획서 초안(`shift 2 || true`)을 그대로 쓰면 제목이 lines 에 한 번 더 들어간다.
    const r = runNotify(tmp, { args: ["제목 하나뿐"] });
    expect(r.code, r.stderr).toBe(0);
    expect(bodyOf(r.calls[0])).toEqual({ kind: "status", title: "제목 하나뿐", lines: [] });
  });

  it("실패하면 3회까지 다시 보내고, 도중에 200 이 오면 거기서 멈춘다", () => {
    const r = runNotify(tmp, { args: ["제목", "https://example.test/run/1"], codes: ["503", "200", "200"] });
    expect(r.code).toBe(0);
    expect(r.calls).toHaveLength(2);
    expect(r.stdout).toContain("http=503");
    expect(r.stdout).toMatch(/보냈습니다/);
  });

  it("3회 모두 실패하면 1 로 끝난다 — 알림이 안 갔다는 사실이 부르는 쪽에 전달된다", () => {
    // 리뷰 R4: 옛 규격(무조건 0)에서는 「배포 확인 실패 + 알림 실패」가 겹치면 초록으로 끝났다.
    const r = runNotify(tmp, { args: ["제목", "https://example.test/run/1"], codes: ["401", "401", "401"] });
    expect(r.code).toBe(1);
    expect(r.calls).toHaveLength(3);
    expect(r.stdout).toContain("http=401");
    expect(r.stderr).toMatch(/3회/);
  });

  it("연결 자체가 안 돼도(curl 종료 코드 7) 3회 시도하고 1 로 끝난다", () => {
    const r = runNotify(tmp, { args: ["제목", "https://example.test/run/1"], codes: ["boom", "boom", "boom"] });
    expect(r.code).toBe(1);
    expect(r.calls).toHaveLength(3);
    expect(r.stdout).toContain("http=000");
  });

  it("내부 열쇠를 화면(stdout·stderr)에 찍지 않는다", () => {
    const r = runNotify(tmp, { args: ["제목", "https://example.test/run/1"], codes: ["401", "401", "401"] });
    // ★먼저 「진짜로 열쇠를 쥐고 돌았다」를 확인한다 — 스크립트가 없어서 아무것도 안 한 것도
    //  「열쇠가 안 찍혔다」는 통과하기 때문이다(Task 2 에서 겪은 거짓 통과).
    expect(r.code).toBe(1); // 401 3회 = 못 보냄
    expect(r.calls).toHaveLength(3);
    expect(r.calls[0].join(" ")).toContain(FAKE_KEY);
    expect(r.stdout).not.toContain(FAKE_KEY);
    expect(r.stderr).not.toContain(FAKE_KEY);
  });

  it("보냈을 때만 0 이다 — 200 한 번이면 0", () => {
    const r = runNotify(tmp, { args: ["제목", "https://example.test/run/1"], codes: ["200"] });
    expect(r.code, r.stderr).toBe(0);
  });

  it("재시도 간격 기본값은 30초다(시험만 0 으로 줄인다)", () => {
    expect(readFileSync(SCRIPT, "utf8")).toMatch(/WEDLY_NOTIFY_RETRY_SLEEP:-30/);
  });

  it("옛 방식 인자의 첫 칸이 `--report` 가 아니면 `--report` 방식으로 들어가지 않는다", () => {
    // 제목이 우연히 `--report` 를 품은 경우(첫 칸이 정확히 `--report` 일 때만 새 방식이다).
    // (제목이 `-` 로 시작하면 옛 방식의 `node -e` 가 옵션으로 읽는 것은 원래 동작이라 건드리지 않는다.)
    const r = runNotify(tmp, { args: ["상태 --report 아님", "https://example.test/run/1", "줄1"] });
    expect(r.code, r.stderr).toBe(0);
    expect(bodyOf(r.calls[0])).toEqual({
      kind: "status",
      title: "상태 --report 아님",
      lines: ["줄1"],
      url: "https://example.test/run/1",
    });
  });
});

/**
 * `notify.sh --report <종류> <실행 주소> <report.json>` — 2026-12 ERP 계약.
 * 본문은 `{kind, report[, url]}` 뿐이다(title·lines 없음 — 글은 ERP 가 만든다).
 * 바깥·report 모두 `.strict()` 라 모르는 칸이 하나만 있어도 ERP 가 400 이므로, 실제로 나간 본문을 잰다.
 */
describe("notify.sh --report", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "notify-report-"));
  });

  /** 칸 파일을 만들고 --report 로 부른다 */
  function runReport(
    kind: string,
    report: unknown,
    opts: { url?: string; codes?: string[]; env?: Record<string, string>; raw?: string } = {},
  ) {
    const file = join(tmp, "report.json");
    writeFileSync(file, opts.raw ?? JSON.stringify(report));
    return runNotify(tmp, {
      args: ["--report", kind, opts.url ?? "https://example.test/run/1", file],
      codes: opts.codes,
      env: opts.env,
    });
  }

  const BIG_REPORT = {
    app: "erp",
    stage: "prepare",
    step: "npm run design:check",
    error: "[erp] 후처리 실패: npm run design:check",
    cause: "배포를 막습니다. 서버 영향 검토: 기준 커밋·자동 범위가 현재 변경과 다릅니다.",
    commit: "b12a0d5",
    subject: "perf(정책별 고객사): 연락 예정 탭 불러오기 줄이기",
    appCommit: "0123abc",
  };

  it("propagate-failed: 같은 주소·헤더로 `{kind, report, url}` 한 번 보낸다 — title·lines 는 없다", () => {
    const r = runReport("propagate-failed", BIG_REPORT);
    expect(r.code, r.stderr).toBe(0);
    expect(r.calls).toHaveLength(1);
    const call = r.calls[0];
    expect(call).toContain(`${ERP}/api/internal/policy-lab/notify`);
    expect(call).toContain("POST");
    expect(headersOf(call)).toEqual(["content-type: application/json", `x-internal-key: ${FAKE_KEY}`]);
    const body = bodyOf(call);
    expect(body).toEqual({ kind: "propagate-failed", report: BIG_REPORT, url: "https://example.test/run/1" });
    expect(body).not.toHaveProperty("title");
    expect(body).not.toHaveProperty("lines");
    // 바깥 칸은 kind·report·url 셋뿐(모르는 칸이 하나면 ERP 가 400)
    expect(Object.keys(body).sort()).toEqual(["kind", "report", "url"]);
  });

  it("deploy-unconfirmed 도 받는다", () => {
    const r = runReport("deploy-unconfirmed", { app: "illua", stage: "deploy", commit: "b12a0d5", appCommit: "abcdef1" });
    expect(r.code, r.stderr).toBe(0);
    expect(bodyOf(r.calls[0])).toEqual({
      kind: "deploy-unconfirmed",
      report: { app: "illua", stage: "deploy", commit: "b12a0d5", appCommit: "abcdef1" },
      url: "https://example.test/run/1",
    });
  });

  it("알 수 없는 종류는 보내지 않고 1 로 끝난다(옛 `status` 종류도 이 방식에서는 안 된다)", () => {
    for (const kind of ["status", "", "propagate-failed-x", "PROPAGATE-FAILED"]) {
      const r = runReport(kind, { app: "erp" });
      expect(r.code, kind).toBe(1);
      expect(r.calls, kind).toHaveLength(0);
      expect(r.stderr).toMatch(/본문을 만들지 못했습니다/);
    }
  });

  it("모르는 칸·빈 칸·틀린 칸은 뺀다 — ERP 의 `.strict()` 400 을 막는다", () => {
    const r = runReport("propagate-failed", {
      app: "erp",
      stage: "고쳐-보자", // 4값 밖
      step: "",
      error: "   ",
      cause: 123, // 글자가 아님
      commit: "zzz-not-hex",
      subject: "제목",
      appCommit: "ABCDEF1234", // 대문자 16진수는 통과
      title: "남이 끼워 넣은 칸",
      lines: ["x"],
      extra: { a: 1 },
    });
    expect(r.code, r.stderr).toBe(0);
    expect(bodyOf(r.calls[0])).toEqual({
      kind: "propagate-failed",
      report: { app: "erp", subject: "제목", appCommit: "ABCDEF1234" },
      url: "https://example.test/run/1",
    });
  });

  it("칸마다 상한으로 자른다(step 200·error 500·cause 500·subject 300)", () => {
    const r = runReport("propagate-failed", {
      app: "lab",
      stage: "push",
      step: "가".repeat(260),
      error: "나".repeat(700),
      cause: "다".repeat(700),
      subject: "라".repeat(400),
    });
    const report = (bodyOf(r.calls[0]) as { report: Record<string, string> }).report;
    expect([report.step.length, report.error.length, report.cause.length, report.subject.length]).toEqual([200, 500, 500, 300]);
  });

  it("상한은 ERP 가 세는 단위(UTF-16 길이)로 잰다 — 이모지가 섞여도 넘지 않고, 이모지를 반으로 가르지 않는다", () => {
    const r = runReport("propagate-failed", {
      app: "lab",
      stage: "push",
      step: "😀".repeat(260),
      error: `가${"😀".repeat(700)}`,
      cause: "😀".repeat(700),
      subject: "😀".repeat(400),
    });
    expect(r.code, r.stderr).toBe(0);
    const report = (bodyOf(r.calls[0]) as { report: Record<string, string> }).report;
    expect([report.step.length, report.error.length, report.cause.length, report.subject.length]).toEqual([200, 499, 500, 300]);
    expect(report.subject).toBe("😀".repeat(150));
    // 짝 잃은 반쪽 글자가 남지 않는다
    for (const v of Object.values(report)) expect(v).not.toMatch(/[\uD800-\uDFFF]/u);
  });

  it("짝 잃은 반쪽 글자는 지운다 — 앞 단계가 이모지를 반으로 자른 글이 그대로 슬랙으로 가지 않게", () => {
    const r = runReport("propagate-failed", { app: "erp", cause: "막힘 \uD83D", subject: "앞\uDE00뒤" });
    expect(r.code, r.stderr).toBe(0);
    expect((bodyOf(r.calls[0]) as { report: Record<string, string> }).report).toEqual({
      app: "erp",
      cause: "막힘",
      subject: "앞뒤",
    });
  });

  it("글 칸의 제어문자(ESC·BEL·줄바꿈)는 공백으로 바꾸고 공백을 접는다", () => {
    const r = runReport("propagate-failed", {
      app: "erp",
      error: "\u001b[31m빨강\u001b[0m\u0007  줄1\n줄2\t끝",
    });
    const report = (bodyOf(r.calls[0]) as { report: Record<string, string> }).report;
    expect(report.error).toBe("[31m빨강 [0m 줄1 줄2 끝");
    // eslint-disable-next-line no-control-regex
    expect(report.error).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  });

  it("app 이 없거나 erp·illua·lab 이 아니면 본문을 만들지 못한 것으로 보고 1 로 끝난다", () => {
    for (const report of [{}, { app: "" }, { app: "other" }, { app: 1 }, { stage: "push" }]) {
      const r = runReport("propagate-failed", report);
      expect(r.code, JSON.stringify(report)).toBe(1);
      expect(r.calls, JSON.stringify(report)).toHaveLength(0);
      expect(r.stderr).toMatch(/본문을 만들지 못했습니다/);
    }
  });

  it("칸 파일이 없거나 JSON 이 아니거나 개체가 아니면 1 로 끝난다", () => {
    const noFile = runNotify(tmp, { args: ["--report", "propagate-failed", "https://example.test/run/1", join(tmp, "없는-파일.json")] });
    expect(noFile.code).toBe(1);
    expect(noFile.calls).toHaveLength(0);
    for (const raw of ["이건 JSON 이 아님", "[1,2]", "null", '"문자열"', ""]) {
      const r = runReport("propagate-failed", null, { raw });
      expect(r.code, raw).toBe(1);
      expect(r.calls, raw).toHaveLength(0);
    }
  });

  it("보통 파일이 아니면(FIFO) 멈추지 않고 1 로 끝난다", () => {
    const fifo = join(tmp, "report.fifo");
    expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
    const t0 = Date.now();
    const r = runNotify(tmp, { args: ["--report", "propagate-failed", "https://example.test/run/1", fifo] });
    expect(r.code).toBe(1);
    expect(r.calls).toHaveLength(0);
    expect(Date.now() - t0).toBeLessThan(15_000);
  });

  it("64KB 를 넘는 칸 파일은 읽지 않고 1 로 끝난다", () => {
    const r = runReport("propagate-failed", { app: "erp", error: "x".repeat(70_000) });
    expect(r.code).toBe(1);
    expect(r.calls).toHaveLength(0);
  });

  it("http/https 가 아닌 실행 주소는 url 칸을 뺀다", () => {
    const r = runReport("propagate-failed", { app: "erp" }, { url: "javascript:alert(1)" });
    expect(r.code, r.stderr).toBe(0);
    expect(bodyOf(r.calls[0])).toEqual({ kind: "propagate-failed", report: { app: "erp" } });
  });

  it("종료 코드·재시도·설정 없음 처리는 옛 방식과 같다", () => {
    const retried = runReport("propagate-failed", { app: "erp" }, { codes: ["503", "200"] });
    expect(retried.code).toBe(0);
    expect(retried.calls).toHaveLength(2);
    const failed = runReport("deploy-unconfirmed", { app: "erp" }, { codes: ["400", "400", "400"] });
    expect(failed.code).toBe(1);
    expect(failed.calls).toHaveLength(3);
    expect(failed.stdout).toContain("http=400");
    const noConfig = runReport("propagate-failed", { app: "erp" }, { env: { WEDLY_NOTIFY_KEY: "" } });
    expect(noConfig.code).toBe(1);
    expect(noConfig.stdout).toContain("설정 없음");
    expect(noConfig.calls).toHaveLength(0);
  });

  it("열쇠를 화면에 찍지 않는다", () => {
    const r = runReport("propagate-failed", { app: "erp" }, { codes: ["401", "401", "401"] });
    expect(r.code).toBe(1);
    expect(r.calls).toHaveLength(3);
    expect(r.calls[0].join(" ")).toContain(FAKE_KEY);
    expect(r.stdout).not.toContain(FAKE_KEY);
    expect(r.stderr).not.toContain(FAKE_KEY);
  });
});
