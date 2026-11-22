/**
 * SEC300 invariant (popups): a blank `open('', '_blank')` popup in `src/js`
 * must go through the opener-severing helper, never be opened raw.
 *
 * Popups that start as `about:blank` and are then filled with
 * `document.write()` (the print / export flows) cannot use the `noopener`
 * feature: browsers return `null` for such popups, which breaks the
 * write/print handle. The client concentrates the one sanctioned blank popup
 * in `src/js/ui/safe-popup.js`, which checks the host origin with the shared
 * URL gate and then explicitly sets `popup.opener = null` on the returned
 * handle. Every other module must call `openSafePrintWindow()`; a raw blank
 * popup keeps a live `window.opener` back-reference that a crafted document
 * can abuse for reverse tabnabbing.
 *
 * This is an AST check (acorn): a `window.open('', '_blank')` appearing only in
 * a comment, JSDoc tag or string literal cannot produce a CallExpression node
 * and is therefore invisible. The detector is exported and exercised against
 * fixtures so it never drifts into an always-passing stub.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const ROOT = join(CLIENT, "src", "js");
const HELPER = join(ROOT, "ui", "safe-popup.js");
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const CODE = /\.(?:js|mjs|cjs)$/;
const OPTS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

function codeFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) codeFiles(join(dir, entry.name), out);
    } else if (CODE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function dotted(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.name}` : node.property.name;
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

/** True for an `open()` call whose first argument is the empty string. */
function isBlankOpen(node) {
  if (node.type !== "CallExpression") return false;
  const name = dotted(node.callee);
  if (name !== "open" && !name.endsWith(".open")) return false;
  const first = node.arguments[0];
  return Boolean(first && first.type === "Literal" && first.value === "");
}

/** Every raw blank-popup call in `source` as `{line, call}`, sorted by line. */
export function findBlankPopups(source) {
  const ast = parse(source, OPTS);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (isBlankOpen(node)) hits.push({ line: node.loc.start.line, call: dotted(node.callee) });
  }
  return hits.sort((a, b) => a.line - b.line);
}

/** True when `source` assigns a nullish value to some `.opener`. */
export function seversOpener(source) {
  const ast = parse(source, OPTS);
  return allNodes(ast).some((node) => {
    if (node.type !== "AssignmentExpression") return false;
    const left = node.left;
    if (left.type !== "MemberExpression" || left.computed
        || left.property.type !== "Identifier" || left.property.name !== "opener") return false;
    const right = node.right;
    return (right.type === "Literal" && (right.value === null || right.value === undefined))
      || (right.type === "Identifier" && right.name === "undefined");
  });
}

function exportsNamedFunction(source, name) {
  const ast = parse(source, OPTS);
  return allNodes(ast).some((node) => node.type === "ExportNamedDeclaration"
    && node.declaration && node.declaration.type === "FunctionDeclaration"
    && node.declaration.id && node.declaration.id.name === name);
}

test("the sanctioned helper exports openSafePrintWindow and severs opener", () => {
  const source = readFileSync(HELPER, "utf8");
  assert.ok(exportsNamedFunction(source, "openSafePrintWindow"),
    "openSafePrintWindow is not exported");
  assert.ok(seversOpener(source), "the helper never severs popup.opener");
  assert.equal(findBlankPopups(source).length, 1,
    "expected exactly one sanctioned blank popup in the helper");
});

test("no raw blank popup in src/js outside the sanctioned helper", () => {
  const files = codeFiles(ROOT);
  assert.ok(files.length > 300, `expected a broad scan, saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let hits;
    try {
      hits = findBlankPopups(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push(`${file}: parse-error: ${error.message}`);
      continue;
    }
    if (file === HELPER) continue;
    for (const hit of hits) offenders.push(`${file}:${hit.line} ${hit.call}`);
  }
  assert.deepEqual(offenders, [], `raw blank popups:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: raw blank popups are caught", () => {
  const source = [
    "export function print() {",
    "  const p = window.open('', '_blank');",
    "  const q = open(\"\", \"_blank\", 'width=400');",
    "  return p || q;",
    "}",
    "",
  ].join("\n");
  const found = findBlankPopups(source);
  assert.deepEqual(found.map((v) => v.line), [2, 3]);
  assert.deepEqual(found.map((v) => v.call), ["window.open", "open"]);
});

test("self-test: helper usage, non-blank and unrelated opens are accepted", () => {
  const source = [
    "openSafePrintWindow();",
    "window.open('https://example.test/page', '_blank');",
    "indexedDB.open('plexichat', 1);",
    "dialog.open();",
    "// window.open('', '_blank');",
    "const example = \"window.open('', '_blank')\";",
    "",
  ].join("\n");
  assert.deepEqual(findBlankPopups(source), []);
});

test("self-test: opener severing is recognised only for a null assignment", () => {
  assert.equal(seversOpener("const p = open('', '_blank'); p.opener = null;\n"), true);
  assert.equal(seversOpener("const p = open('', '_blank');\n"), false);
  assert.equal(seversOpener("p.opener = window;\n"), false);
});
