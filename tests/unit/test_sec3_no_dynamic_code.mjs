/**
 * SEC3 invariant: no dynamic code execution primitives in the client bundle.
 *
 * `import(specifier)`, `eval(source)` and `Function(...args)` all turn a
 * runtime value into executable code. A computed `import()` is invisible to
 * vite (so the chunk ships as a dead runtime fetch), while `eval`/`Function`
 * on attacker-influenced text is a direct script-injection primitive. The
 * existing lint (`check-dynamic-import-specifiers.mjs`) only pins `import()`
 * with a regex: it cannot see `eval`/`Function`, and a regex mistakes a
 * commented-out or string-embedded call for a live one.
 *
 * This suite parses the source into an AST with acorn and inspects only real
 * call nodes. Comments, JSDoc `import('...')` types and the worker-source
 * strings that *contain* `new Function(...)` as text are therefore invisible
 * to it — exactly the cases a regex guard cannot distinguish.
 */
/* global process */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const ROOT = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const EXT = /\.(?:js|mjs|cjs)$/;
const PARSE_OPTIONS = { ecmaVersion: "latest", sourceType: "module", allowHashBang: true, locations: true };

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), out);
    } else if (EXT.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** A statically known argument: a string/number literal or a static template. */
function isLiteral(node) {
  if (!node) return false;
  if (node.type === "Literal") return true;
  return node.type === "TemplateLiteral" && node.expressions.length === 0;
}

function calleeName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const object = node.object.type === "Identifier" ? node.object.name : "";
    if (["globalThis", "window", "global", "self"].includes(object)) {
      return node.property.name;
    }
  }
  return "";
}

/**
 * Return every dynamic-code violation in `source` as {line, kind, snippet}.
 * Pure on its input so the fixtures below can prove the detector is not blind.
 */
export function findViolations(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const violations = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;

    if (node.type === "ImportExpression" && !isLiteral(node.source)) {
      violations.push({ line: node.loc.start.line, kind: "import", snippet: "import(...)" });
    }
    if (node.type === "CallExpression" || node.type === "NewExpression") {
      const name = calleeName(node.callee);
      if (name === "eval" && !(node.arguments[0] && isLiteral(node.arguments[0]))) {
        violations.push({ line: node.loc.start.line, kind: "eval", snippet: "eval(...)" });
      }
      if (name === "Function" && !node.arguments.every(isLiteral)) {
        const prefix = node.type === "NewExpression" ? "new " : "";
        violations.push({ line: node.loc.start.line, kind: "Function", snippet: `${prefix}Function(...)` });
      }
    }
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value === "object") stack.push(value);
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

test("the whole client source tree is free of dynamic code primitives", () => {
  const files = walk(ROOT);
  assert.ok(files.length > 400, `expected a broad scan, only saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let violations;
    try {
      violations = findViolations(readFileSync(file, "utf8"));
    } catch (error) {
      // A file that cannot be parsed cannot be proven safe.
      offenders.push({ file, line: 0, kind: "parse-error", snippet: error.message });
      continue;
    }
    for (const violation of violations) offenders.push({ file, ...violation });
  }
  assert.deepEqual(offenders, [], `dynamic code in src/js:\n${offenders
    .map((o) => `  ${o.file}:${o.line} ${o.kind} ${o.snippet}`)
    .join("\n")}`);
});

test("the detector flags computed import, eval and Function arguments", () => {
  const source = [
    "export const a = (p) => import(p);",
    "export const b = (s) => eval(s);",
    "export const c = (body) => new Function(body);",
    "export const d = (body) => Function('a', body);",
    "export const e = (s) => globalThis.eval(s);",
    "",
  ].join("\n");
  const found = findViolations(source);
  assert.deepEqual(found.map((v) => v.kind), ["import", "eval", "Function", "Function", "eval"]);
  assert.deepEqual(found.map((v) => v.line), [1, 2, 3, 4, 5]);
});

test("comments and string-embedded calls are not treated as executable code", () => {
  const source = [
    "// eval(userInput) and import(userPath) mentioned in a comment",
    "/** @type {import('./types.js').Thing} */",
    'const worker = "var __fn = new Function(\\"a\\", body);";',
    "const ok = () => import('./literal.js');",
    "const alsoOk = eval('1 + 1');",
    "",
  ].join("\n");
  // Only static import() and a literal eval() are present as real AST calls;
  // the rest are text. isLiteral accepts them, so nothing is a violation.
  assert.deepEqual(findViolations(source), []);
});

test("a computed specifier hidden in a template literal is still caught", () => {
  const source = "export const load = (lang) => import(`./locales/${lang}.js`);\n";
  assert.equal(findViolations(source).length, 1);
  assert.equal(findViolations(source)[0].kind, "import");
});
