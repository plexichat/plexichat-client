/**
 * SEC100 invariant: every direct Web-storage access is guarded.
 *
 * ``localStorage`` and ``sessionStorage`` throw on access when storage is
 * refused — private browsing, a policy-blocked origin, a zero quota, an
 * embedded webview. An unguarded read throws out of whatever function happens
 * to touch the key, leaving a half-initialised surface: an OAuth button that
 * redirects nowhere, a settings page whose later fields keep stale values.
 *
 * The client centralises safe access in ``src/js/storage.js`` and requires any
 * direct access elsewhere to sit inside a ``try`` that has a ``catch``, or to
 * be handed to a ``safeStorage*`` helper that guards on the caller's behalf.
 * This suite checks that invariant across ``src/js`` with acorn's AST: a
 * ``try/finally`` is *not* accepted because it rethrows, and accesses hidden in
 * comments or string literals are invisible. It is an independent
 * re-implementation of ``scripts/check-storage-access.mjs`` so the two cannot
 * be weakened together.
 *
 * The detector is exported and exercised against fixtures so it cannot drift
 * into an always-passing stub.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const ROOT = join(CLIENT, "src/js");
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const CODE = /\.(?:js|mjs|cjs)$/;
const PARSE_OPTIONS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

/** Fully-qualified names that denote the storage object itself. */
const STORAGE_OBJECTS = new Set([
  "localStorage", "sessionStorage", "window.localStorage", "window.sessionStorage",
]);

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

function dottedName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed
      && node.property.type === "Identifier") {
    const object = dottedName(node.object);
    return object ? `${object}.${node.property.name}` : node.property.name;
  }
  return "";
}

function bareName(node) {
  const name = dottedName(node);
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
}

/** True when `node` is a reference to a Web-storage object (not a key/label). */
function isStorageAccess(node, parent) {
  if (node.type === "MemberExpression" && STORAGE_OBJECTS.has(dottedName(node.object))) {
    return true;
  }
  if (node.type === "Identifier" && (node.name === "localStorage" || node.name === "sessionStorage")) {
    // Skip member property names (`window.localStorage`) and the object half
    // of a counted member access (`localStorage.getItem`) — the MemberExpression
    // is already counted. Also skip object-literal keys and declaration ids.
    if (parent && parent.type === "MemberExpression" && !parent.computed && parent.property === node) return false;
    if (parent && parent.type === "MemberExpression" && parent.object === node) return false;
    if (parent && parent.type === "Property" && !parent.computed && parent.key === node) return false;
    if (parent && parent.type === "VariableDeclarator" && parent.id === node) return false;
    return true;
  }
  return false;
}

/**
 * Pure detector. Returns every unguarded Web-storage access in `source` as
 * `{line, access}`, sorted by line. Accesses inside a `try` with a `catch`, or
 * passed to a `safeStorage*` helper, are considered guarded.
 */
export function findStorageViolations(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const parent = new Map();
  const build = [ast];
  while (build.length) {
    const node = build.pop();
    if (!node || typeof node !== "object") continue;
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) {
          if (child && typeof child === "object") {
            parent.set(child, node);
            build.push(child);
          }
        }
      } else if (value && typeof value === "object") {
        parent.set(value, node);
        build.push(value);
      }
    }
  }

  const violations = [];
  for (const [node] of parent) {
    if (!isStorageAccess(node, parent.get(node))) continue;

    let guarded = false;
    let current = node;
    while (parent.has(current)) {
      current = parent.get(current);
      if (current.type === "TryStatement" && current.handler) {
        guarded = true;
        break;
      }
      if (current.type === "CallExpression" && /^safeStorage[A-Za-z]*$/.test(bareName(current.callee))) {
        guarded = true;
        break;
      }
    }
    if (!guarded) {
      violations.push({
        line: node.loc.start.line,
        access: node.type === "Identifier" ? node.name : dottedName(node),
      });
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

test("every direct Web-storage access in src/js is guarded", () => {
  const files = walk(ROOT);
  assert.ok(files.length > 400, `expected a broad scan, only saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let violations;
    try {
      violations = findStorageViolations(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push({ file, line: 0, access: `parse-error: ${error.message}` });
      continue;
    }
    for (const violation of violations) offenders.push({ file, ...violation });
  }
  assert.deepEqual(offenders, [], `unguarded storage accesses:\n${offenders
    .map((o) => `  ${o.file}:${o.line} ${o.access}`)
    .join("\n")}`);
});

test("the detector flags raw reads, writes and removals", () => {
  const source = [
    "const a = localStorage.getItem('x');",
    "sessionStorage.setItem('k', v);",
    "localStorage.removeItem('k');",
    "const ref = sessionStorage;",
    "",
  ].join("\n");
  assert.deepEqual(findStorageViolations(source).map((v) => v.line), [1, 2, 3, 4]);
});

test("try/catch and safeStorage helpers are accepted", () => {
  const source = [
    "function read() {",
    "  try { return localStorage.getItem('x'); } catch { return null; }",
    "}",
    "safeStorageRemove(localStorage, 'k');",
    "safeStorageSet(sessionStorage, 'k', v);",
    "const example = 'localStorage.getItem(x)';",
    "// sessionStorage.setItem('k', v);",
    "",
  ].join("\n");
  assert.deepEqual(findStorageViolations(source), []);
});

test("a try/finally is not a guard because it rethrows", () => {
  const source = [
    "function read() {",
    "  try { return localStorage.getItem('x'); } finally { done(); }",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findStorageViolations(source).map((v) => v.line), [2]);
});
