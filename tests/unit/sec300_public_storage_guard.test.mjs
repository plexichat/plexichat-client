/**
 * SEC300 invariant (storage): shipped `public/js` scripts may touch Web storage
 * only from inside a guarded helper.
 *
 * These scripts run on the standalone auth / error / settings pages, before the
 * main bundle is available. `localStorage` / `sessionStorage` throw outright in
 * Safari private mode and wherever storage is blocked by policy; a single bare
 * `getItem` aborts the whole IIFE and leaves the page half initialised. Each
 * shipped script therefore funnels its storage access through a tiny helper
 * (`readStored` / `writeStored`) that owns a `try { ... } catch { ... }`.
 *
 * The check is AST based (acorn). For every storage method call it walks the
 * ancestor chain and requires BOTH a `try` with a real `catch` handler AND an
 * enclosing function. A `try/finally` is rejected (it rethrows), and a guard
 * at the call site that is not inside a function is rejected too — the point is
 * that the guard lives in one reusable helper, not copy-pasted at each use.
 * Comments and string literals never become CallExpression nodes, so a mention
 * of a storage call in either is invisible to the detector. The detector is
 * exported and driven against fixtures so it cannot become an always-passing
 * stub.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const ROOT = join(CLIENT, "public", "js");
const CODE = /\.(?:js|mjs|cjs)$/;
const OPTS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

const STORAGE_HOSTS = new Set([
  "localStorage", "sessionStorage",
  "window.localStorage", "window.sessionStorage",
  "globalThis.localStorage", "globalThis.sessionStorage",
]);
const STORAGE_OPS = new Set(["getItem", "setItem", "removeItem", "clear", "key"]);
const FN_KINDS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

function jsFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") jsFiles(join(dir, entry.name), out);
    } else if (CODE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function memberName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed
      && node.property.type === "Identifier") {
    const left = memberName(node.object);
    return left ? `${left}.${node.property.name}` : node.property.name;
  }
  return "";
}

function parentIndex(ast) {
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

function isStorageOp(node) {
  if (node.type !== "CallExpression") return null;
  const callee = node.callee;
  if (callee.type !== "MemberExpression" || callee.computed
      || callee.property.type !== "Identifier") return null;
  const host = memberName(callee.object);
  const op = callee.property.name;
  if (!STORAGE_HOSTS.has(host) || !STORAGE_OPS.has(op)) return null;
  return `${host}.${op}`;
}

/**
 * Return every storage method call in `source` as
 * `{ line, access, guarded }`, ordered by source line.
 */
export function inspectStorageAccess(source) {
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  const calls = [];
  for (const node of parent.keys()) {
    const access = isStorageOp(node);
    if (!access) continue;
    let caught = false;
    let inFunction = false;
    let cursor = node;
    while (parent.has(cursor)) {
      cursor = parent.get(cursor);
      if (cursor.type === "TryStatement" && cursor.handler) caught = true;
      if (FN_KINDS.has(cursor.type)) inFunction = true;
    }
    calls.push({ line: node.loc.start.line, access, guarded: caught && inFunction });
  }
  return calls.sort((a, b) => a.line - b.line);
}

/** Only the calls that are not behind a guarded helper. */
export function unguardedStorageAccess(source) {
  return inspectStorageAccess(source).filter((call) => !call.guarded);
}

test("every raw Web-storage call in shipped public/js sits behind a guarded helper", () => {
  const files = jsFiles(ROOT);
  assert.ok(files.length >= 6, `expected the shipped scripts, saw ${files.length}`);
  const offenders = [];
  let total = 0;
  for (const file of files) {
    let calls;
    try {
      calls = inspectStorageAccess(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push(`${file}: parse-error: ${error.message}`);
      continue;
    }
    total += calls.length;
    for (const call of calls) {
      if (!call.guarded) offenders.push(`${file}:${call.line} ${call.access}`);
    }
  }
  assert.ok(total >= 5, `expected real storage calls to guard, saw ${total}`);
  assert.deepEqual(offenders, [], `unguarded storage calls:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: bare reads, writes, removals and clears are flagged", () => {
  const source = [
    "const a = localStorage.getItem('x');",
    "sessionStorage.setItem('k', v);",
    "window.localStorage.removeItem('k');",
    "globalThis.sessionStorage.clear();",
    "const k = localStorage.key(0);",
    "",
  ].join("\n");
  assert.deepEqual(unguardedStorageAccess(source).map((v) => v.line), [1, 2, 3, 4, 5]);
});

test("self-test: a guarded helper is accepted, a call-site guard is not", () => {
  const helper = [
    "function readStored(key) {",
    "  try { return localStorage.getItem(key); } catch { return null; }",
    "}",
    "const writeStored = (key, value) => {",
    "  try { sessionStorage.setItem(key, value); } catch { /* ignore */ }",
    "};",
    "",
  ].join("\n");
  const calls = inspectStorageAccess(helper);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => c.guarded), [true, true]);
  assert.deepEqual(unguardedStorageAccess(helper), []);

  // try/catch at top level is not inside a function: must still be flagged.
  const loose = "try { localStorage.getItem('x'); } catch { /* ignore */ }\n";
  assert.equal(unguardedStorageAccess(loose).length, 1);
});

test("self-test: try/finally is rejected because it rethrows", () => {
  const source = [
    "function read() {",
    "  try { return localStorage.getItem('x'); } finally { done(); }",
    "}",
    "",
  ].join("\n");
  assert.equal(unguardedStorageAccess(source).length, 1);
});

test("self-test: comments, strings and non-call property reads are invisible", () => {
  const source = [
    "// localStorage.getItem('x');",
    "const text = 'sessionStorage.setItem(k, v)';",
    "const ref = localStorage;",
    "const n = window.localStorage.length;",
    "",
  ].join("\n");
  assert.deepEqual(inspectStorageAccess(source), []);
});
