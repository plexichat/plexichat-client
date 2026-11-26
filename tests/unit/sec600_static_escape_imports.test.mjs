/**
 * sec600 hardening invariant #1 — static escape imports.
 *
 * A second, independent line of defence for the escape-bridge fix: the
 * curated renderers that were moved off the clobberable `window.escapeHtml`
 * / `window.escapeAttribute` globals must keep importing the canonical
 * helpers from `ui/sanitize.js` as *static named imports*, and must never read
 * those mutable bridge globals again.
 *
 * `ui/index.js` installs the two helpers as plain writable globals for legacy
 * scripts. Any later page script, DOM-clobbering gadget, or load-order race can
 * replace a bridge with an identity function, turning every `innerHTML`
 * template that reads it into a stored-XSS sink. The fix moved the flagged
 * renderers onto direct, statically imported helpers so a clobbered global
 * cannot reach them.
 *
 * The analysis is AST based (acorn). A mention of `window.escapeHtml` inside a
 * comment or a string literal never becomes a MemberExpression node, so it is
 * invisible to the detector. Every detector is exported and exercised against
 * synthetic sources (including real violations) so it cannot drift into an
 * always-passing stub. This suite is deliberately separate from the earlier
 * sec400 escape-bridge suite: both must agree, and either one failing means a
 * regression.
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

/** Renderers explicitly hardened against escape-bridge clobbering. */
const CURATED = [
  "src/js/features/bookmarks.js",
  "src/js/features/thread.js",
  "src/js/ui/markdown.js",
  "src/js/ui/pickers.js",
];

function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  visit(node);
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) walk(child, visit);
    } else if (value && typeof value === "object") {
      walk(value, visit);
    }
  }
}

/** Dotted name of an expression (`window.escapeHtml`, `this.x['y']`, ...). */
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

/**
 * Every read of a clobberable escape bridge as `{ line, path }`, ordered by
 * line. Comments and string literals are not expression nodes and never show
 * up here. Computed string access (`window['escapeHtml']`) is included.
 */
export function findBridgeReads(source) {
  const ast = parse(source, OPTS);
  const hits = [];
  walk(ast, (node) => {
    if (node.type !== "MemberExpression") return;
    const path = dotted(node);
    const dot = path.lastIndexOf(".");
    if (dot < 0) return;
    const host = path.slice(0, dot);
    const prop = path.slice(dot + 1);
    if (BRIDGE_HOSTS.has(host) && ESCAPERS.has(prop)) {
      hits.push({ line: node.loc.start.line, path });
    }
  });
  return hits.sort((a, b) => a.line - b.line || a.path.localeCompare(b.path));
}

/**
 * Named imports coming from a `.../sanitize.js` module. Only static
 * `import { ... } from` declarations count; aliases are recorded by their
 * *imported* name, and dynamic `import()` never creates an ImportDeclaration.
 */
export function namedSanitizeImports(source) {
  const ast = parse(source, OPTS);
  const names = new Set();
  walk(ast, (node) => {
    if (node.type !== "ImportDeclaration") return;
    const from = typeof node.source.value === "string" ? node.source.value : "";
    if (!SANITIZE_MODULE.test(from)) return;
    for (const spec of node.specifiers) {
      if (spec.type === "ImportSpecifier" && spec.imported.type === "Identifier") {
        names.add(spec.imported.name);
      }
    }
  });
  return names;
}

/** Local bindings of the static escapers, keyed by their imported name. */
function escaperLocals(ast) {
  const locals = new Set();
  walk(ast, (node) => {
    if (node.type !== "ImportDeclaration") return;
    const from = typeof node.source.value === "string" ? node.source.value : "";
    if (!SANITIZE_MODULE.test(from)) return;
    for (const spec of node.specifiers) {
      if (spec.type === "ImportSpecifier" && spec.imported.type === "Identifier"
          && ESCAPERS.has(spec.imported.name)) {
        locals.add(spec.local.name);
      }
    }
  });
  return locals;
}

/** Call sites that invoke a statically imported escaper (aliases included). */
export function escaperCallCount(source) {
  const ast = parse(source, OPTS);
  const locals = escaperLocals(ast);
  let count = 0;
  walk(ast, (node) => {
    if (node.type !== "CallExpression") return;
    const path = dotted(node.callee);
    const bare = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : path;
    if (locals.has(bare) || ESCAPERS.has(bare)) count += 1;
  });
  return count;
}

test("curated renderers import static escapers and never read the clobberable bridge", () => {
  const offenders = [];
  let calls = 0;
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
    for (const hit of findBridgeReads(source)) {
      offenders.push(`${rel}:${hit.line} clobberable bridge read ${hit.path}`);
    }
    calls += escaperCallCount(source);
  }
  // Vacuous-pass guards: the modules exist, really call the static escapers,
  // and the import detector had real declarations to inspect.
  assert.ok(calls >= 20, `expected many static escaper calls, saw ${calls}`);
  assert.deepEqual(offenders, [],
    `static escape-import regressions:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violation: window/globalThis bridge reads are caught", () => {
  const source = [
    "export function render(v) {",
    "  const a = window.escapeHtml(v);",
    "  const b = globalThis.escapeAttribute(v);",
    "  const c = window['escapeHtml'](v);",
    "  return a + b + c;",
    "}",
    "",
  ].join("\n");
  const hits = findBridgeReads(source);
  assert.deepEqual(hits.map((h) => h.line), [2, 3, 4]);
  assert.deepEqual(hits.map((h) => h.path), [
    "window.escapeHtml", "globalThis.escapeAttribute", "window.escapeHtml",
  ]);
});

test("synthetic clean source: comments, strings and static imports are not bridge reads", () => {
  const source = [
    "import { escapeHtml, escapeAttribute } from './sanitize.js';",
    "// window.escapeHtml(v);",
    "const example = 'globalThis.escapeAttribute(v)';",
    "const safe = escapeHtml(v) + escapeAttribute(v);",
    "",
  ].join("\n");
  assert.deepEqual(findBridgeReads(source), []);
  assert.ok(namedSanitizeImports(source).has("escapeHtml"));
  assert.ok(namedSanitizeImports(source).has("escapeAttribute"));
  assert.equal(escaperCallCount(source), 2);
});

test("synthetic sources: only sanitize.js named imports count, aliases included", () => {
  const source = [
    "import { escapeHtml as esc } from './sanitize.js';",
    "import { escapeAttribute } from './unrelated.js';",
    "import { escapeAttribute as attr } from '../ui/sanitize.js';",
    "const local = 1;",
    "esc(v); attr(v);",
    "",
  ].join("\n");
  assert.deepEqual([...namedSanitizeImports(source)].sort(),
    ["escapeAttribute", "escapeHtml"]);
  assert.equal(escaperCallCount(source), 2);
  // A dynamic import is not an ImportDeclaration and grants no static binding.
  const dynamic = "const m = await import('./sanitize.js'); m.escapeHtml(v);\n";
  assert.deepEqual([...namedSanitizeImports(dynamic)], []);
});
