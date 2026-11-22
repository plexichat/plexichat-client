/**
 * SEC200 invariant: a blank `window.open('', '_blank')` popup in src/js must go
 * through the opener-severing helper, never be opened raw.
 *
 * Popups that start as `about:blank` and are then filled with
 * `document.write()` (the print / export flows) cannot use the `noopener`
 * window feature: browsers return `null` for such popups, which breaks the
 * write/print handle. The client therefore concentrates the one sanctioned
 * blank-popup call in `src/js/ui/safe-popup.js`, which explicitly severs
 * `popup.opener = null` on the returned handle. Every other module must call
 * `openSafePrintWindow()`; a raw blank popup leaves a live `window.opener`
 * back-reference that a crafted document can use for reverse tabnabbing.
 *
 * This is an AST check (acorn), so a `window.open('', '_blank')` that appears
 * only in a comment, JSDoc tag or string literal is invisible to it. The
 * detector is exported and exercised against fixtures so it cannot drift into
 * an always-passing stub.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const ROOT = join(CLIENT, "src/js");
const SANCTIONED = join(ROOT, "ui/safe-popup.js");
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const CODE = /\.(?:js|mjs|cjs)$/;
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
    } else if (CODE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** Dotted name for an identifier-only / literal-member chain, else "". */
function dottedName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const object = dottedName(node.object);
    return object ? `${object}.${node.property.name}` : node.property.name;
  }
  return "";
}

function allNodes(ast) {
  const out = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    out.push(node);
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value === "object") stack.push(value);
    }
  }
  return out;
}

/** True when `node` is an `open()` call whose first argument is an empty string. */
function isBlankPopupCall(node) {
  if (node.type !== "CallExpression") return false;
  const name = dottedName(node.callee);
  if (name !== "open" && !name.endsWith(".open")) return false;
  const first = node.arguments[0];
  return Boolean(first && first.type === "Literal" && first.value === "");
}

/**
 * Return every raw blank-popup call in `source` as {line, call}, sorted by line.
 * Comments and string literals cannot produce CallExpression nodes.
 */
export function findBlankPopupSinks(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const violations = [];
  for (const node of allNodes(ast)) {
    if (isBlankPopupCall(node)) {
      violations.push({ line: node.loc.start.line, call: dottedName(node.callee) });
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

/** True when the source assigns `null` (or `undefined`) to some `.opener`. */
export function seversOpener(source) {
  const ast = parse(source, PARSE_OPTIONS);
  for (const node of allNodes(ast)) {
    if (node.type !== "AssignmentExpression") continue;
    const left = node.left;
    if (left.type !== "MemberExpression" || left.computed
        || left.property.type !== "Identifier" || left.property.name !== "opener") continue;
    const right = node.right;
    if ((right.type === "Literal" && (right.value === null || right.value === undefined))
        || (right.type === "Identifier" && right.name === "undefined")) return true;
  }
  return false;
}

/** True when `name` is exported as a named function declaration. */
function exportsFunction(source, name) {
  const ast = parse(source, PARSE_OPTIONS);
  return allNodes(ast).some((node) => node.type === "ExportNamedDeclaration"
    && node.declaration && node.declaration.type === "FunctionDeclaration"
    && node.declaration.id && node.declaration.id.name === name);
}

test("the sanctioned helper exports openSafePrintWindow and severs opener", () => {
  const source = readFileSync(SANCTIONED, "utf8");
  assert.ok(exportsFunction(source, "openSafePrintWindow"), "openSafePrintWindow is not exported");
  assert.ok(seversOpener(source), "the helper never severs popup.opener");
  // Its single blank popup is the sanctioned one; the detector must still see it.
  assert.equal(findBlankPopupSinks(source).length, 1, "expected exactly one sanctioned blank popup");
});

test("no raw blank popup in src/js outside the sanctioned helper", () => {
  const files = walk(ROOT);
  assert.ok(files.length > 300, `expected a broad scan, only saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let violations;
    try {
      violations = findBlankPopupSinks(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push(`${file}: parse-error: ${error.message}`);
      continue;
    }
    if (file === SANCTIONED) continue;
    for (const violation of violations) offenders.push(`${file}:${violation.line} ${violation.call}`);
  }
  assert.deepEqual(offenders, [], `raw blank popups:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violations: raw blank popups are caught", () => {
  const source = [
    "export function print() {",
    "  const p = window.open('', '_blank');",
    "  const q = open(\"\", \"_blank\", \"width=400\");",
    "  return p || q;",
    "}",
    "",
  ].join("\n");
  const found = findBlankPopupSinks(source);
  assert.deepEqual(found.map((v) => v.line), [2, 3]);
  assert.deepEqual(found.map((v) => v.call), ["window.open", "open"]);
});

test("helper usage and non-blank / non-window opens are accepted", () => {
  const source = [
    "openSafePrintWindow();",
    "window.open('https://example.test/page', '_blank');",
    "indexedDB.open('plexichat', 1);",
    "dialog.open();",
    "// window.open('', '_blank');",
    "const example = \"window.open('', '_blank')\";",
    "",
  ].join("\n");
  assert.deepEqual(findBlankPopupSinks(source), []);
});

test("opener severing is recognised only for a null assignment", () => {
  assert.equal(seversOpener("const p = window.open('', '_blank'); p.opener = null;\n"), true);
  assert.equal(seversOpener("const p = window.open('', '_blank');\n"), false);
  assert.equal(seversOpener("p.opener = window;\n"), false);
});
