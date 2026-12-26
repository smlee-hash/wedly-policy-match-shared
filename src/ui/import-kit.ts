// 시험에서만 쓰는 도구 — 화면 코드가 값으로 가져오는 경로를 뽑고 꾸러미 안 파일로 푼다.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";

export const SRC = resolve(__dirname, "..");
const ROOT = resolve(SRC, "..");
const PKG = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
  name: string;
  exports: Record<string, string | { default?: string; types?: string }>;
};

/**
 * 브라우저 코드에 남는 import 경로를 모두 뽑는다 — 글자 패턴이 아니라 TypeScript 가 직접 한다.
 * ① transpileModule 로 타입 전용 참조(import type·{ type X }·쓰지 않는 import)를 묶음 도구처럼 지우고
 * ② 남은 코드의 구문 나무에서 정적 import·export … from·import()·require() 를 읽는다.
 * import()·require() 인자가 글자 그대로가 아니면 어디로 가는지 모르므로 "?" 를 돌려 실패시킨다.
 */
export function valueImports(text: string, fileName = "x.tsx"): readonly string[] {
  // 화면 파일마다 같은 파일에 다시 닿는다 — 이름과 글이 같으면 답도 같으므로 한 번만 푼다.
  const key = `${fileName}\0${text}`;
  const known = solved.get(key);
  if (known) return known;
  const found = readImports(text, fileName);
  solved.set(key, found);
  return found;
}

const solved = new Map<string, readonly string[]>();

function readImports(text: string, fileName: string): string[] {
  const js = ts.transpileModule(text, {
    fileName,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.Preserve },
  }).outputText;
  const sf = ts.createSourceFile("out.js", js, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  const out: string[] = [];
  const literal = (e: ts.Expression | undefined) => {
    let x = e;
    while (x && ts.isParenthesizedExpression(x)) x = x.expression;
    return x && (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x)) ? x.text : "?";
  };
  const visit = (n: ts.Node): void => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) out.push(literal(n.moduleSpecifier));
    else if (ts.isCallExpression(n)) {
      let callee: ts.Expression = n.expression;
      while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
      const dyn = callee.kind === ts.SyntaxKind.ImportKeyword;
      const req = ts.isIdentifier(callee) && callee.text === "require";
      if (dyn || req) {
        out.push(literal(n.arguments[0]));
        n.arguments.forEach(visit);
        return;
      }
    } else if (ts.isIdentifier(n) && n.text === "require") {
      // 호출 말고 다른 식(별칭·넘기기)으로 쓰인 require 는 어디로 가는지 모른다 — 실패로 친다.
      out.push("?");
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function firstFile(base: string): string | null {
  const stripped = base.replace(/\.(m?js|jsx)$/, "");
  for (const c of [base, `${stripped}.ts`, `${stripped}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

function exportTarget(sub: string): string | null {
  const pick = (v: string | { default?: string; types?: string }) => (typeof v === "string" ? v : (v.default ?? v.types ?? null));
  if (PKG.exports[sub]) return pick(PKG.exports[sub]);
  for (const [key, v] of Object.entries(PKG.exports)) {
    if (!key.endsWith("/*")) continue;
    const head = key.slice(0, -1);
    const t = pick(v);
    if (t && sub.startsWith(head)) return t.replace("*", sub.slice(head.length));
  }
  return null;
}

/** 경로를 꾸러미 안 파일로 푼다. 바깥 꾸러미면 null. */
export function resolveSpec(from: string, spec: string): string | null {
  if (spec.startsWith(".")) return firstFile(resolve(dirname(from), spec));
  if (spec === PKG.name || spec.startsWith(`${PKG.name}/`)) {
    const sub = spec === PKG.name ? "." : `./${spec.slice(PKG.name.length + 1)}`;
    const t = exportTarget(sub);
    return t ? firstFile(resolve(ROOT, t)) : null;
  }
  return null;
}
