/**
 * SEC100B invariant: src/js contains no dynamic-code execution primitive.
 *
 * `eval(source)`, `Function(...args)` and computed `import(specifier)` turn a
 * runtime value into executable code. On attacker-influenced text each is a
 * direct script-injection primitive; a computed import is also invisible to
 * vite, so the chunk ships as a dead runtime fetch. Text-scanners cannot tell
 * a real call from a comment, a JSDoc `import('./types.js')` type or a worker
 * source string that merely *contains* the text `new Function(...)`.
 *
 * This suite parses every file in src/js with acorn and inspects only genuine
 * call/import nodes. It is pure on its input so the synthetic fixtures below
 * can prove the detector is neither blind nor vacuous.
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
const PARSE_OPTIONS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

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

/** A statically known argument: a primitive literal or a static template. */
function isLiteral(node) {
  if (!node) return false;
  if (node.type === "Literal") return true;
  return node.type === "TemplateLiteral" && node.expressions.length === 0;
}

/**
 * Normalise a callee to a dangerous primitive name, or "".
 * Handles direct calls, global-object members (`globalThis["eval"]`) and the
 * indirect form `(0, eval)(source)` where a SequenceExpression is the callee.
 */
function primitiveName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "SequenceExpression" && node.expressions.length) {
    return primitiveName(node.expressions[node.expressions.length - 1]);
  }
  if (node.type === "MemberExpression") {
    let object = "";
    if (node.object.type === "Identifier") object = node.object.name;
    if (!["globalThis", "window", "global", "self"].includes(object)) return "";
    if (!node.computed && node.property.type === "Identifier") return node.property.name;
    if (node.computed && node.property.type === "Literal"
        && typeof node.property.value === "string") return node.property.value;
  }
  return "";
}

/**
 * Return every dynamic-code violation in `source` as {line, kind}.
 * Pure: the same source always yields the same ordered list.
 */
export function findDynamicCode(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const violations = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;

    if (node.type === "ImportExpression" && !isLiteral(node.source)) {
      violations.push({ line: node.loc.start.line, kind: "import" });
    }
    if (node.type === "CallExpression" || node.type === "NewExpression") {
      const name = primitiveName(node.callee);
      if (name === "eval" && !(node.arguments[0] && isLiteral(node.arguments[0]))) {
        violations.push({ line: node.loc.start.line, kind: "eval" });
      }
      if (name === "Function" && !node.arguments.every(isLiteral)) {
        violations.push({ line: node.loc.start.line, kind: "Function" });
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

test("every file in src/js is free of dynamic code primitives", () => {
  const files = walk(ROOT);
  assert.ok(files.length > 400, `expected a broad AST scan, only saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let violations;
    try {
      violations = findDynamicCode(readFileSync(file, "utf8"));
    } catch (error) {
      // A file that cannot be parsed cannot be proven safe.
      offenders.push({ file, line: 0, kind: `parse-error: ${error.message}` });
      continue;
    }
    for (const violation of violations) {
      offenders.push(`${file}:${violation.line} ${violation.kind}`);
    }
  }
  assert.deepEqual(offenders, [], `dynamic code in src/js:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violations: computed import, eval and Function are all caught", () => {
  const source = [
    "export const a = (p) => import(p);",
    "export const b = (s) => eval(s);",
    "export const c = (body) => new Function(body);",
    "export const d = (body) => Function('a', body);",
    "export const e = (s) => globalThis.eval(s);",
    "",
  ].join("\n");
  const found = findDynamicCode(source);
  assert.deepEqual(found.map((v) => v.kind), ["import", "eval", "Function", "Function", "eval"]);
  assert.deepEqual(found.map((v) => v.line), [1, 2, 3, 4, 5]);
});

test("synthetic violations: indirect and computed eval forms are caught", () => {
  const source = [
    "const a = (s) => (0, eval)(s);",
    'const b = (s) => globalThis["eval"](s);',
    "const c = (s) => window.eval(s);",
    "",
  ].join("\n");
  assert.deepEqual(findDynamicCode(source).map((v) => v.kind), ["eval", "eval", "eval"]);
});

test("comments, JSDoc types and embedded worker strings are not executable calls", () => {
  const source = [
    "// eval(userInput) and import(userPath) mentioned in a comment",
    "/** @type {import('./types.js').Thing} */",
    'const worker = "var __fn = new Function(\\"a\\", body);";',
    "const ok = () => import('./literal.js');",
    "const alsoOk = eval('1 + 1');",
    "const fixed = new Function('return 1');",
    "",
  ].join("\n");
  assert.deepEqual(findDynamicCode(source), []);
});

test("a computed specifier hidden in a template literal is still caught", () => {
  const source = "export const load = (lang) => import(`./locales/${lang}.js`);\n";
  assert.deepEqual(findDynamicCode(source), [{ line: 1, kind: "import" }]);
});
