/**
 * 단계를 읽고 쓰는 길은 하나다(NO.1092).
 * 규칙 밖에서 단계 이름을 견주면 자리가 늘 때 그곳만 옛 답을 내고, 쓰기 함수 밖에서 저장하면 그 변경만 기록에서 빠진다.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../", import.meta.url));

/** 「신청」은 성과 줄에도 있는 이름이라 뺀다. */
const COMPARES = /\bstage\s*[=!]==?\s*["'](?:found|guided|decided|closed)["']/;
const WRITES = /\bconsultingPolicyJourney(?:Event)?\s*\.\s*(?:create|update|upsert|delete)\w*\s*\(/;

const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && !/\.(?:test|fixture)\./.test(name));
const filesWith = (pattern: RegExp) => files.filter((name) => pattern.test(readFileSync(join(SRC, name), "utf8")));

describe("단계 규칙과 저장은 한 곳이다", () => {
  it("단계 이름은 규칙 파일에서만 견준다", () => {
    expect(filesWith(COMPARES)).toEqual(["serve/policy-journey/rules.ts"]);
  });

  it("단계 줄과 기록 줄은 쓰기 함수에서만 저장한다", () => {
    expect(filesWith(WRITES)).toEqual(["serve/policy-journey/write.ts"]);
  });
});
