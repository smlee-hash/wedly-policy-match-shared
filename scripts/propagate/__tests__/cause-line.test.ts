import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { causeLine, readTail } from "../cause-line.mjs";

/**
 * `scripts/propagate/cause-line.mjs` 시험 — 앱 후처리 로그에서 「실제 오류 문장」 한 줄을 뽑는다.
 *
 * ★왜 있나(2026-10-07 실측, 실행 37555250224): ERP 의 `npm run design:check` 가 막았을 때 알림에는
 *  「후처리 실패: npm run design:check」 한 줄뿐이었다. 정작 사람이 알아야 할 까닭
 *  (「배포를 막습니다. 서버 영향 검토: 기준 커밋·자동 범위가 현재 변경과 다릅니다.」)은 로그 맨 끝줄에만 있었다.
 *  그래서 propagate.sh 가 단계 출력을 임시 파일로도 받아 두고, 실패하면 이 도구로 까닭 한 줄을 뽑는다.
 *
 * ★재는 것: 순수 함수(`causeLine`)가 줄을 올바르게 고르는지 · 파일 읽기(`readTail`)가 멈추지 않는지 ·
 *  직접 실행(CLI)이 어떤 입력에서도 0 으로 끝나는지.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = resolve(HERE, "../cause-line.mjs");

describe("causeLine — 로그에서 까닭 한 줄 고르기", () => {
  it("실측 사례: npm 머리·잡음 사이에서 「배포를 막습니다…」 줄을 고른다", () => {
    const log = [
      "",
      "> wedly-erp@0.1.0 design:check",
      "> node scripts/design-system/release-gate.mjs",
      "",
      "[release-gate] 영향 범위를 계산합니다",
      "배포를 막습니다. 서버 영향 검토: 기준 커밋·자동 범위가 현재 변경과 다릅니다.",
      "npm error code 1",
      "npm error path /home/runner/work/app",
      "npm error command failed",
      "",
    ].join("\n");
    expect(causeLine(log)).toBe("배포를 막습니다. 서버 영향 검토: 기준 커밋·자동 범위가 현재 변경과 다릅니다.");
  });

  it("까닭 낱말(막습니다·실패·오류·error·failed)에 맞는 줄이 여럿이면 마지막 줄을 고른다", () => {
    expect(causeLine("첫 오류 어쩌구\n중간 줄\n마지막 실패 어쩌구\n뒷말 없는 줄")).toBe("마지막 실패 어쩌구");
    expect(causeLine("Error: first\nplain\nbuild FAILED here\nthe end")).toBe("build FAILED here");
    expect(causeLine("ERROR one\nerror two")).toBe("error two");
  });

  it("까닭 낱말에 맞는 줄이 없으면 남은 줄의 마지막 줄을 고른다", () => {
    expect(causeLine("그냥 줄 하나\n또 다른 줄\n마지막 줄")).toBe("마지막 줄");
  });

  it("버리는 줄: 빈 줄 · npm 잡음 · `> ` 머리 · 스택(`at …`) · `Node.js v…`", () => {
    const log = [
      "실제 오류가 여기 있습니다",
      "npm ERR! code ELIFECYCLE",
      "npm ERR! errno 1",
      "npm error failed at the end",
      "npm warn deprecated something error",
      "npm notice New major version failed",
      "> node scripts/x.mjs --error",
      "    at Object.<anonymous> (/app/x.js:1:1)",
      "at main (/app/y.js:2:2)",
      "Node.js v22.1.0",
      "",
      "   ",
    ].join("\n");
    expect(causeLine(log)).toBe("실제 오류가 여기 있습니다");
  });

  it("버릴 줄만 있으면 빈 문자열이다", () => {
    expect(causeLine("npm ERR! code 1\n> 머리\n   at x (y)\nNode.js v22\n\n")).toBe("");
    expect(causeLine("")).toBe("");
    expect(causeLine("   \n\t\n")).toBe("");
  });

  it("글자가 아닌 입력에도 던지지 않는다", () => {
    for (const bad of [undefined, null, 1, {}, []]) {
      expect(causeLine(bad as unknown as string)).toBe("");
    }
  });

  it("색·커서 이스케이프(ANSI)를 지운다", () => {
    expect(causeLine("\u001b[31m오류: 빨강\u001b[0m")).toBe("오류: 빨강");
    expect(causeLine("\u001b[2K\u001b[1G실패했습니다\u001b[0m")).toBe("실패했습니다");
    // OSC(제목 바꾸기) — BEL 로 끝나는 것·ESC \ 로 끝나는 것
    expect(causeLine("\u001b]0;창 제목\u0007오류 A")).toBe("오류 A");
    expect(causeLine("\u001b]0;창 제목\u001b\\오류 B")).toBe("오류 B");
  });

  it("남은 제어문자(NUL·BEL·DEL·C1)는 공백으로 바꾸고 공백을 접는다", () => {
    expect(causeLine("막습니다\u0000\u0007\u007f\u009b끝")).toBe("막습니다 끝");
    // eslint-disable-next-line no-control-regex
    expect(causeLine("a\u0001b\u0002c 오류")).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  });

  it("줄바꿈은 `\\n`·`\\r\\n`·`\\r` 모두 줄 경계다 — 진행 막대(`\\r`)가 앞 줄을 덮지 못한다", () => {
    expect(causeLine("진행 10%\r진행 50%\r오류: 끝났습니다\r\n뒤 줄")).toBe("오류: 끝났습니다");
  });

  it("줄 안의 연속 공백·탭은 한 칸으로 접고 양끝을 다듬는다", () => {
    expect(causeLine("   오류:\t\t여기가   문제   ")).toBe("오류: 여기가 문제");
  });

  it("400자로 자른다 — 이모지 한가운데를 가르지 않는다", () => {
    const long = `오류: ${"가".repeat(600)}`;
    expect(Array.from(causeLine(long))).toHaveLength(400);
    const emoji = `오류 ${"😀".repeat(500)}`;
    const cut = causeLine(emoji);
    expect(Array.from(cut)).toHaveLength(400);
    // 쪼개진 서로게이트가 없다(= 깨진 글자 U+FFFD 도 없고, 짝이 안 맞는 반쪽도 없다)
    expect(cut).not.toContain("\uFFFD");
    expect(Buffer.from(cut, "utf8").toString("utf8")).toBe(cut);
  });
});

describe("readTail — 파일 끝부분 읽기", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "cause-line-"));
  });

  it("보통 파일은 읽는다", () => {
    const f = join(tmp, "a.log");
    writeFileSync(f, "첫 줄\n오류: 끝\n");
    expect(readTail(f)).toBe("첫 줄\n오류: 끝\n");
  });

  it("커도 **끝** 64KB 만 읽는다 — 까닭은 맨 끝에 있다", () => {
    const f = join(tmp, "big.log");
    writeFileSync(f, `앞쪽 오류 아님\n${"가나다라\n".repeat(40_000)}배포를 막습니다. 끝줄입니다\n`);
    const tail = readTail(f);
    expect(Buffer.byteLength(tail, "utf8")).toBeLessThanOrEqual(64 * 1024);
    expect(tail).toContain("배포를 막습니다. 끝줄입니다");
    expect(tail).not.toContain("앞쪽 오류 아님");
    // 잘린 첫 글자(깨진 한글)가 남지 않는다
    expect(tail).not.toContain("\uFFFD");
    expect(causeLine(tail)).toBe("배포를 막습니다. 끝줄입니다");
  });

  it("없는 파일·폴더·링크·FIFO 는 빈 문자열이다 — 던지지도 멈추지도 않는다", () => {
    expect(readTail(join(tmp, "없음.log"))).toBe("");
    const dir = join(tmp, "폴더");
    mkdirSync(dir);
    expect(readTail(dir)).toBe("");
    const real = join(tmp, "real.log");
    writeFileSync(real, "오류: 진짜");
    const link = join(tmp, "link.log");
    symlinkSync(real, link);
    expect(readTail(link)).toBe("");
    const fifo = join(tmp, "fifo.log");
    expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
    const t0 = Date.now();
    expect(readTail(fifo)).toBe("");
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
});

describe("cause-line.mjs 직접 실행", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "cause-line-cli-"));
  });

  function run(...args: string[]) {
    return spawnSync("node", [CLI, ...args], { encoding: "utf8", timeout: 10_000 });
  }

  it("로그 파일에서 까닭 한 줄을 찍는다", () => {
    const f = join(tmp, "step.log");
    writeFileSync(f, "> 머리\n설계 등록부가 핀과 다릅니다\nnpm ERR! code 1\n");
    const r = run(f);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("설계 등록부가 핀과 다릅니다\n");
  });

  it("까닭이 없거나 파일이 없거나 인자가 없어도 빈 출력으로 0 이다", () => {
    const f = join(tmp, "empty.log");
    writeFileSync(f, "");
    for (const args of [[f], [join(tmp, "없음.log")], [], [""]]) {
      const r = run(...args);
      expect(r.status, args.join(" ")).toBe(0);
      expect(r.stdout, args.join(" ")).toBe("");
    }
  });

  it("FIFO 를 줘도 멈추지 않고 빈 출력으로 끝난다", () => {
    const fifo = join(tmp, "x.fifo");
    expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
    const r = spawnSync("node", [CLI, fifo], { encoding: "utf8", timeout: 5_000, killSignal: "SIGKILL" });
    expect(r.signal).toBe(null);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });

  it("가져다 쓸 때는(import) 아무것도 찍지 않는다", () => {
    const r = spawnSync(
      "node",
      ["--input-type=module", "-e", `import ${JSON.stringify(CLI)}; process.stdout.write("조용")`],
      { encoding: "utf8", timeout: 10_000 },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("조용");
  });
});
