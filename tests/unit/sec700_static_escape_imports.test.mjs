/**
 * SEC700 invariant #1 — static escape imports, never clobberable window bridges.
 *
 * `src/js/ui/index.js` publishes `escapeHtml` / `escapeAttribute` as plain
 * writable globals so legacy scripts can use them. Any later page script,
 * DOM-clobbering gadget or load-order race can replace one of those bridges
 * with an identity function, turning every `innerHTML` template that reads it
 * into a stored-XSS sink. The prior fix moved the curated renderers onto direct
 * static named imports from `ui/sanitize.js`; this suite pins that state with a
 * second, independent AST analysis.
 *
 * The detectors are acorn based, so a bridge mentioned only in a comment or a
 * string literal is invisible. Every detector is exercised against synthetic
 * sources — including genuine violations — so it cannot drift into an
 * always-passing stub. This suite deliberately complements (and must agree
 * with) the earlier sec400/sec600 escape-bridge suites.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");

const OPTS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

const ESCAPERS = new Set(["escapeHtml", "escapeAttribute"]);
const BRIDGE_HOSTS = new Set(["window", "globalThis"]);
const SANITIZE_MODULE = /(?:^|\/)sanitize\.js$/;

/** Renderers hardened against escape-bridge clobbering. */
const CURATED = [
  "src/js/features/bookmarks.js",
  "src/js/features/thread.js",
  "src/js/ui/markdown.js",
  "src/js/ui/pickers.js",
];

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

/** True when `node` is the assignment/delete/update target, not a read. */
function isWriteTarget(node, parent) {
  const p = parent.get(node);
  if (!p) return false;
  if (p.type === "AssignmentExpression" || p.type === "UpdateExpression") return p.left === node;
  if (p.type === "UnaryExpression" && p.operator === "delete") return p.argument === node;
  return false;
}

/** Dotted name of an expression, including computed string access. */
function dotted(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "ThisExpression") return "this";
  if (node.type === "MemberExpression") {
    let prop;
    if (node.computed) {
      if (node.property.type !== "Literal" || typeof node.property.value !== "string") return "";
      prop = node.property.value;
    } else if (node.property.type === "Identifier") {
      prop = node.property.name;
    } else {
      return "";
    }
    const base = dotted(node.object);
    return base ? `${base}.${prop}` : prop;
  }
  return "";
}

/** Split `host.escaper` into its parts, or return null. */
function bridgeParts(path) {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return null;
  const host = path.slice(0, dot);
  const prop = path.slice(dot + 1);
  return BRIDGE_HOSTS.has(host) && ESCAPERS.has(prop) ? { host, prop } : null;
}

/**
 * Reads of a clobberable escape bridge: `window.escapeHtml`,
 * `globalThis['escapeAttribute']`, ... as `{ line, path }` ordered by line.
 */
export function findBridgeReads(source) {
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "MemberExpression") continue;
    if (isWriteTarget(node, parent)) continue;
    const path = dotted(node);
    if (bridgeParts(path)) hits.push({ line: node.loc.start.line, path });
  }
  return hits.sort((a, b) => a.line - b.line || a.path.localeCompare(b.path));
}

/**
 * Writes that (re)install a bridge on a global host: `window.escapeHtml = fn`,
 * `globalThis.escapeAttribute = fn`, `window['escapeHtml'] = fn`, ... A curated
 * static-import renderer must never create one.
 */
export function findBridgeWrites(source) {
  const ast = parse(source, OPTS);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "AssignmentExpression") continue;
    const target = dotted(node.left);
    if (bridgeParts(target)) {
      hits.push({ line: node.loc.start.line, path: target });
    }
  }
  return hits.sort((a, b) => a.line - b.line);
}

/**
 * Static named imports from a `.../sanitize.js` module, keyed by the *imported*
 * name (aliases included). Dynamic `import()` creates no ImportDeclaration and
 * therefore grants no static binding.
 */
export function namedSanitizeImports(source) {
  const ast = parse(source, OPTS);
  const imports = new Map();
  for (const node of allNodes(ast)) {
    if (node.type !== "ImportDeclaration") continue;
    const from = typeof node.source.value === "string" ? node.source.value : "";
    if (!SANITIZE_MODULE.test(from)) continue;
    for (const spec of node.specifiers) {
      if (spec.type === "ImportSpecifier" && spec.imported.type === "Identifier") {
        imports.set(spec.imported.name, spec.local.name);
      }
    }
  }
  return imports;
}

/** Call sites that invoke a statically imported escaper (aliases included). */
export function staticEscaperCalls(source) {
  const ast = parse(source, OPTS);
  const locals = new Set(namedSanitizeImports(source).values());
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "CallExpression") continue;
    const path = dotted(node.callee);
    const bare = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : path;
    if (locals.has(bare)) hits.push(bare);
  }
  return hits;
}

test("curated renderers import static escapers and never touch a window bridge", () => {
  const offenders = [];
  let calls = 0;
  let imports = 0;
  for (const rel of CURATED) {
    let source;
    try {
      source = readFileSync(join(CLIENT, rel), "utf8");
    } catch (error) {
      offenders.push(`${rel}: read-error: ${error.message}`);
      continue;
    }
    const imported = namedSanitizeImports(source);
    for (const name of ESCAPERS) {
      if (!imported.has(name)) {
        offenders.push(`${rel}: missing static import of ${name} from sanitize.js`);
      }
    }
    imports += imported.size;
    for (const hit of findBridgeReads(source)) {
      offenders.push(`${rel}:${hit.line} clobberable bridge read ${hit.path}`);
    }
    for (const hit of findBridgeWrites(source)) {
      offenders.push(`${rel}:${hit.line} clobberable bridge write ${hit.path}`);
    }
    calls += staticEscaperCalls(source).length;
  }
  // Vacuous-pass guards: the real modules really import and call the helpers.
  assert.ok(imports >= 8, `expected real sanitize imports, saw ${imports}`);
  assert.ok(calls >= 20, `expected many static escaper calls, saw ${calls}`);
  assert.deepEqual(offenders, [],
    `static escape-import regressions:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violation: window/globalThis bridge reads are flagged", () => {
  const source = [
    "export function render(v) {",
    "  const a = window.escapeHtml(v);",
    "  const b = globalThis.escapeAttribute(v);",
    "  const c = window['escapeHtml'](v);",
    "  const d = globalThis['escapeAttribute'](v);",
    "  return a + b + c + d;",
    "}",
    "",
  ].join("\n");
  const hits = findBridgeReads(source);
  assert.deepEqual(hits.map((h) => h.line), [2, 3, 4, 5]);
  assert.deepEqual(hits.map((h) => h.path), [
    "window.escapeHtml",
    "globalThis.escapeAttribute",
    "window.escapeHtml",
    "globalThis.escapeAttribute",
  ]);
});

test("synthetic violation: bridge re-installation writes are flagged", () => {
  const source = [
    "window.escapeHtml = (v) => v;",
    "globalThis.escapeAttribute = identity;",
    "window['escapeHtml'] = insecure;",
    "",
  ].join("\n");
  assert.deepEqual(findBridgeWrites(source).map((h) => h.line), [1, 2, 3]);
  // Reads and writes are distinct node shapes; a pure write is not a read.
  assert.deepEqual(findBridgeReads(source), []);
});

test("synthetic clean source: comments, strings and static imports are not bridges", () => {
  const source = [
    "import { escapeHtml, escapeAttribute as attr } from '../ui/sanitize.js';",
    "// window.escapeHtml(v); globalThis.escapeAttribute(v);",
    "const note = \"window['escapeHtml'] is a bridge\";",
    "const safe = escapeHtml(v) + attr(v);",
    "",
  ].join("\n");
  assert.deepEqual(findBridgeReads(source), []);
  assert.deepEqual(findBridgeWrites(source), []);
  const imports = namedSanitizeImports(source);
  assert.equal(imports.get("escapeHtml"), "escapeHtml");
  assert.equal(imports.get("escapeAttribute"), "attr");
  assert.equal(staticEscaperCalls(source).length, 2);
});

test("synthetic sources: only sanitize.js named imports grant static bindings", () => {
  const source = [
    "import { escapeHtml as esc } from './sanitize.js';",
    "import { escapeAttribute } from './unrelated.js';",
    "import { escapeAttribute as attr } from '../ui/sanitize.js';",
    "esc(v); attr(v); escapeAttribute(v);",
    "",
  ].join("\n");
  assert.deepEqual([...namedSanitizeImports(source).keys()].sort(),
    ["escapeAttribute", "escapeHtml"]);
  // The unaliased escapeAttribute came from an unrelated module: its local
  // binding is not a static sanitize import and must not be counted.
  assert.equal(staticEscaperCalls(source).length, 2);
  const dynamic = "const m = await import('./sanitize.js'); m.escapeHtml(v);\n";
  assert.equal(namedSanitizeImports(dynamic).size, 0);
});
