/**
 * SEC200 invariant: raw Web-storage calls in shipped `public/js` scripts must
 * live behind a guarded helper.
 *
 * These scripts run before the main bundle on the standalone auth / error /
 * settings pages. `localStorage` throws outright in Safari private mode and in
 * any context where storage is blocked by policy, so an unguarded
 * `localStorage.getItem(...)` aborts the whole IIFE and leaves the page half
 * initialised. Each shipped script therefore wraps its storage access in a
 * tiny helper (`readStored` / `writeStored`) that owns a `try { ... } catch`.
 *
 * The invariant, checked with acorn's AST: every `localStorage`/`sessionStorage`
 * `getItem`/`setItem`/`removeItem` call in `public/js` must be enclosed by a
 * `try` that has a real `catch` handler, and that guard must live inside a
 * function (the helper), not be a one-off at the call site. A `try/finally`
 * does not count because it rethrows. Comments and string literals cannot
 * produce CallExpression nodes, so mention of a storage call in either is
 * invisible. The detector is exported and exercised against fixtures.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const ROOT = join(CLIENT, "public/js");
const CODE = /\.(?:js|mjs|cjs)$/;
const PARSE_OPTIONS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

const STORAGE_OBJECTS = new Set([
  "localStorage", "sessionStorage", "window.localStorage", "window.sessionStorage",
]);
const STORAGE_METHODS = new Set(["getItem", "setItem", "removeItem"]);
const FUNCTION_TYPES = new Set([
  "FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression",
]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") walk(join(dir, entry.name), out);
    } else if (CODE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function dottedName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const object = dottedName(node.object);
    return object ? `${object}.${node.property.name}` : node.property.name;
  }
  return "";
}

/** True when `node` is a call like `localStorage.getItem(...)`. */
function storageCall(node) {
  if (node.type !== "CallExpression") return null;
  const callee = node.callee;
  if (callee.type !== "MemberExpression" || callee.computed
      || callee.property.type !== "Identifier") return null;
  const object = dottedName(callee.object);
  const method = callee.property.name;
  if (!STORAGE_OBJECTS.has(object) || !STORAGE_METHODS.has(method)) return null;
  return { access: `${object}.${method}` };
}

/** Build a child -> parent map for all object nodes of a tree. */
function parentMap(ast) {
  const parent = new Map();
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) {
          if (child && typeof child === "object") {
            parent.set(child, node);
            stack.push(child);
          }
        }
      } else if (value && typeof value === "object") {
        parent.set(value, node);
        stack.push(value);
      }
    }
  }
  return parent;
}

/**
 * Return every Web-storage method call in `source` as
 * `{line, access, guarded}`, sorted by line.
 */
export function findStorageCalls(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const parent = parentMap(ast);
  const calls = [];
  for (const [node] of parent) {
    const match = storageCall(node);
    if (!match) continue;
    let hasCatch = false;
    let hasFunction = false;
    let current = node;
    while (parent.has(current)) {
      current = parent.get(current);
      if (current.type === "TryStatement" && current.handler) hasCatch = true;
      if (FUNCTION_TYPES.has(current.type)) hasFunction = true;
    }
    calls.push({ line: node.loc.start.line, access: match.access, guarded: hasCatch && hasFunction });
  }
  return calls.sort((a, b) => a.line - b.line);
}

/** Convenience: only the unguarded calls. */
export function findUnguardedStorage(source) {
  return findStorageCalls(source).filter((call) => !call.guarded);
}

test("guarded helpers cover every raw storage call in shipped public/js scripts", () => {
  const files = walk(ROOT);
  assert.ok(files.length >= 6, `expected the shipped scripts, only saw ${files.length} files`);
  const offenders = [];
  let totalCalls = 0;
  for (const file of files) {
    let calls;
    try {
      calls = findStorageCalls(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push(`${file}: parse-error: ${error.message}`);
      continue;
    }
    totalCalls += calls.length;
    for (const call of calls) {
      if (!call.guarded) offenders.push(`${file}:${call.line} ${call.access}`);
    }
  }
  assert.ok(totalCalls >= 5, `expected real storage calls to guard, only saw ${totalCalls}`);
  assert.deepEqual(offenders, [], `unguarded storage calls:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violations: raw reads, writes and removals are caught", () => {
  const source = [
    "const a = localStorage.getItem('x');",
    "sessionStorage.setItem('k', v);",
    "window.localStorage.removeItem('k');",
    "",
  ].join("\n");
  assert.deepEqual(findUnguardedStorage(source).map((v) => v.line), [1, 2, 3]);
});

test("a guarded helper readStored/writeStored is accepted", () => {
  const source = [
    "function readStored(key) {",
    "  try { return localStorage.getItem(key); } catch { return null; }",
    "}",
    "function writeStored(key, value) {",
    "  try { sessionStorage.setItem(key, value); } catch { /* ignore */ }",
    "}",
    "",
  ].join("\n");
  const calls = findStorageCalls(source);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => c.guarded), [true, true]);
  assert.deepEqual(findUnguardedStorage(source), []);
});

test("a try/finally is not a guard because it rethrows", () => {
  const source = [
    "function read() {",
    "  try { return localStorage.getItem('x'); } finally { done(); }",
    "}",
    "",
  ].join("\n");
  assert.equal(findUnguardedStorage(source).length, 1);
});

test("comments, strings and non-call member access are not storage calls", () => {
  const source = [
    "// localStorage.getItem('x');",
    "const example = 'sessionStorage.setItem(k, v)';",
    "const ref = localStorage;",
    "const n = localStorage.length;",
    "",
  ].join("\n");
  assert.deepEqual(findStorageCalls(source), []);
});
